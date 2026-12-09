import { describe, expect, it } from "vitest";

import { studioBundleCreditFixture } from "../catalog/studio-bundle-source-credit.test-fixture";
import { hasContiguousLayerGroups, type LayerGroup } from "../studio-layers";

import {
  dilateStudioFreeLayerMask,
  mergeStudioFreeLayerEditProvenance,
  planStudioFreeLayerEditCommit,
  planStudioFreeLayerEditNewLayer,
  planStudioFreeLayerExpandFrame,
  planStudioFreeLayerExpandPadding,
  remapStudioFreeLayerSelection,
  STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX,
  studioFreeLayerExpandPresets,
  studioFreeLayerMaskDilationRadius,
  type StudioFreeLayerExpandContext,
  type StudioFreeLayerMaskRaster,
} from "./studio-free-image-layer-edit-plan";

import type { El } from "../studio-element-model";
import type { StudioLivingInkDocumentReceipt } from "../studio-living-ink-document";
import type { PixelSelection } from "../studio-selection-tools";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

type ImageLayer = Extract<El, { type: "image" }>;

const BASE: ImageLayer = {
  id: "art",
  type: "image",
  src: "data:image/png;base64,b3JpZ2luYWw=",
  x: 100,
  y: 200,
  width: 400,
  height: 300,
  rotation: 0,
  groupId: "g1",
};
const image = (overrides: Partial<ImageLayer> = {}): ImageLayer => ({ ...BASE, ...overrides });
/** 자연 크기 800×600(표시 배율 0.5). */
const NATURAL = { width: 800, height: 600 } as const;
const CONTEXT: StudioFreeLayerExpandContext = { frame: null, pageWidth: 720, pixelLimit: 4096 * 4096 };
const sides = (picked: Partial<Record<"top" | "bottom" | "left" | "right", boolean>>) =>
  ({ top: false, bottom: false, left: false, right: false, ...picked });

const EDIT: StudioAiGeneratedAssetProvenance = {
  action: "edited",
  provider: "cloudflare",
  model: "@cf/black-forest-labs/flux-2-klein-4b",
  transport: "server",
  promptVersion: 1,
  createdAt: "2026-12-01T00:00:00.000Z",
};

describe("넓히기 여백", () => {
  it("화면 방향과 양을 자연 px 여백으로 바꾸고, 반전된 그림은 반대쪽 원본 여백이 된다", () => {
    const down = planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "sides", sides: sides({ bottom: true }), ratio: 0.5 }, CONTEXT);
    expect(down).toEqual({ ok: true, padding: { left: 0, right: 0, top: 0, bottom: 300 }, width: 800, height: 900 });
    const leftQuarter = planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "sides", sides: sides({ left: true }), ratio: 0.25 }, CONTEXT);
    expect(leftQuarter).toMatchObject({ ok: true, padding: { left: 200, right: 0, top: 0, bottom: 0 } });
    const flipped = planStudioFreeLayerExpandPadding(image({ flipped: true, flippedY: true }), NATURAL, { kind: "sides", sides: sides({ left: true, top: true }), ratio: 1 }, CONTEXT);
    expect(flipped).toMatchObject({ ok: true, padding: { left: 0, right: 800, top: 0, bottom: 600 } });
  });

  it("컷 테두리까지는 컷 안쪽 빈 곳만 넓히고, 컷보다 큰 쪽은 넓히지 않는다(회전 0만)", () => {
    const frame = { x: 60, y: 150, width: 500, height: 330 };
    const plan = planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "frame" }, { ...CONTEXT, frame });
    // 왼쪽 40, 오른쪽 60, 위 50 캔버스 px → 배율 0.5로 자연 80·120·100. 아래는 그림이 컷을 넘어 0이다.
    expect(plan).toEqual({ ok: true, padding: { left: 80, right: 120, top: 100, bottom: 0 }, width: 1000, height: 700 });
    expect(planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "frame" }, CONTEXT)).toEqual({ ok: false, reason: "noFrame" });
    expect(planStudioFreeLayerExpandPadding(image({ rotation: 90 }), NATURAL, { kind: "frame" }, { ...CONTEXT, frame })).toEqual({ ok: false, reason: "rotated" });
    expect(planStudioFreeLayerExpandPadding(image({ x: 0, y: 0, width: 800, height: 600 }), { width: 800, height: 600 }, { kind: "frame" }, { ...CONTEXT, frame }))
      .toEqual({ ok: false, reason: "none" });
  });

  it("페이지 폭까지는 좌우만 넓히고, 이미 페이지보다 넓으면 넓힐 곳이 없다", () => {
    const plan = planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "page" }, CONTEXT);
    // 왼쪽 100, 오른쪽 720 − 500 = 220 캔버스 px.
    expect(plan).toMatchObject({ ok: true, padding: { left: 200, right: 440, top: 0, bottom: 0 } });
    expect(planStudioFreeLayerExpandPadding(image({ x: -10, width: 800 }), NATURAL, { kind: "page" }, CONTEXT)).toEqual({ ok: false, reason: "none" });
    expect(studioFreeLayerExpandPresets(image(), null, 720)).toEqual({ frame: false, page: true, sides: true });
    expect(studioFreeLayerExpandPresets(image({ rotation: 15 }), { x: 0, y: 0, width: 10, height: 10 }, 720)).toEqual({ frame: false, page: false, sides: false });
  });

  it("돌린 그림은 화면 방향과 레이어의 변이 달라 방향 버튼으로도 넓히지 않는다", () => {
    const request = { kind: "sides", sides: sides({ left: true }), ratio: 0.5 } as const;
    expect(planStudioFreeLayerExpandPadding(image({ rotation: 90 }), NATURAL, request, CONTEXT)).toEqual({ ok: false, reason: "rotated" });
    expect(planStudioFreeLayerExpandPadding(image({ rotation: 360 }), NATURAL, request, CONTEXT)).toMatchObject({ ok: true });
  });

  it("방향을 고르지 않았으면 none, 넓힌 사각형을 담는 정사각형이 상한을 넘으면 tooLarge(정사각형 한 변 기준)", () => {
    expect(planStudioFreeLayerExpandPadding(image(), NATURAL, { kind: "sides", sides: sides({}), ratio: 1 }, CONTEXT)).toEqual({ ok: false, reason: "none" });
    const tall = { width: 1000, height: 3000 };
    expect(planStudioFreeLayerExpandPadding(image(), tall, { kind: "sides", sides: sides({ bottom: true }), ratio: 0.25 }, CONTEXT))
      .toMatchObject({ ok: true, height: 3750 });
    expect(planStudioFreeLayerExpandPadding(image(), tall, { kind: "sides", sides: sides({ bottom: true }), ratio: 0.5 }, CONTEXT))
      .toEqual({ ok: false, reason: "tooLarge", limit: 4096 });
    // 휴대 기기 상한(8,388,608)에서는 한 변이 2,896px를 넘으면 막는다.
    expect(planStudioFreeLayerExpandPadding(image(), { width: 2000, height: 2000 }, { kind: "sides", sides: sides({ right: true }), ratio: 0.5 }, { ...CONTEXT, pixelLimit: 8_388_608 }))
      .toEqual({ ok: false, reason: "tooLarge", limit: 2896 });
  });
});

function toCanvas(frame: { x: number; y: number; rotation: number }, localX: number, localY: number) {
  const theta = (frame.rotation * Math.PI) / 180;
  return { x: frame.x + localX * Math.cos(theta) - localY * Math.sin(theta), y: frame.y + localX * Math.sin(theta) + localY * Math.cos(theta) };
}

describe("넓힌 뒤 프레임과 저장된 선택", () => {
  it.each([
    [0, false, false],
    [0, true, false],
    [90, false, true],
    [37, true, true],
    [-128, false, false],
  ])("회전 %i°·반전(%s, %s)에서도 원래 그림의 네 꼭짓점이 캔버스 제자리에 남는다", (rotation, flipped, flippedY) => {
    const el = image({ rotation, flipped, flippedY });
    const padding = { left: 120, right: 40, top: 60, bottom: 200 };
    const { frame } = planStudioFreeLayerExpandFrame(el, NATURAL, padding);
    // 자연 px당 표시 배율(0.5)을 유지한다.
    expect(frame.width).toBeCloseTo(400 + 160 * 0.5, 2);
    expect(frame.height).toBeCloseTo(300 + 260 * 0.5, 2);
    const shownLeft = (flipped ? padding.right : padding.left) * 0.5;
    const shownTop = (flippedY ? padding.bottom : padding.top) * 0.5;
    for (const [cornerX, cornerY] of [[0, 0], [400, 0], [0, 300], [400, 300]] as const) {
      const before = toCanvas(el, cornerX, cornerY);
      const after = toCanvas({ ...frame, rotation }, shownLeft + cornerX, shownTop + cornerY);
      expect(after.x).toBeCloseTo(before.x, 1);
      expect(after.y).toBeCloseTo(before.y, 1);
    }
    for (const value of Object.values(frame)) expect(Math.round(value * 100) / 100).toBe(value);
  });

  it("저장된 선택은 점·붓 반경을 넓힌 요소 좌표로 옮기고 페더는 그대로 둔다", () => {
    const { selectionMap } = planStudioFreeLayerExpandFrame(image(), NATURAL, { left: 200, right: 0, top: 0, bottom: 300 });
    const selection: PixelSelection = {
      featherPx: 6,
      invert: false,
      subpaths: [
        { mode: "add", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] },
        { mode: "subtract", kind: "brush", points: [{ x: 0.5, y: 0.5 }], radius: 0.1 },
      ],
    };
    const moved = remapStudioFreeLayerSelection(selection, selectionMap);
    // 넓힌 요소는 500×450이고 원래 그림은 (100, 0)부터 400×300을 차지한다.
    expect(moved.subpaths[0]?.points).toEqual([{ x: 0.2, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 300 / 450 }]);
    const brush = moved.subpaths[1];
    expect(brush?.kind).toBe("brush");
    expect(brush?.kind === "brush" ? brush.radius : 0).toBeCloseTo(0.08, 10);
    expect(brush?.points[0]?.x).toBeCloseTo(0.6, 10);
    expect(brush?.points[0]?.y).toBeCloseTo(150 / 450, 10);
    expect(moved.featherPx).toBe(6);
  });
});

function maskRaster(width: number, height: number, painted: (x: number, y: number) => boolean): StudioFreeLayerMaskRaster {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels.set(painted(x, y) ? [255, 255, 255, 255] : [7, 8, 9, 0], (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

describe("지우기 마스크 넓히기", () => {
  it("반경은 긴 변 ÷ 400을 2~6으로 자른다", () => {
    expect(studioFreeLayerMaskDilationRadius(100, 50)).toBe(2);
    expect(studioFreeLayerMaskDilationRadius(1600, 900)).toBe(4);
    expect(studioFreeLayerMaskDilationRadius(4096, 4096)).toBe(6);
  });

  it("칠한 사각형 ± 반경 안에서만 넓히고 그 밖 픽셀은 바이트까지 그대로 둔다", () => {
    const mask = maskRaster(20, 12, (x, y) => x === 10 && y === 6);
    const out = dilateStudioFreeLayerMask(mask, 2);
    const alphaAt = (x: number, y: number) => out.pixels[(y * 20 + x) * 4 + 3];
    expect(alphaAt(8, 4)).toBe(255);
    expect(alphaAt(12, 8)).toBe(255);
    expect(alphaAt(7, 6)).toBe(0);
    expect(alphaAt(10, 9)).toBe(0);
    for (let y = 0; y < 12; y += 1) {
      for (let x = 0; x < 20; x += 1) {
        if (x >= 8 && x <= 12 && y >= 4 && y <= 8) continue;
        const offset = (y * 20 + x) * 4;
        expect([...out.pixels.slice(offset, offset + 4)]).toEqual([7, 8, 9, 0]);
      }
    }
    const empty = maskRaster(4, 4, () => false);
    expect(dilateStudioFreeLayerMask(empty, 3)).toBe(empty);
  });
});

describe("출처 병합", () => {
  it("원래 AI 생성 그림이면 generated를 유지하고, 아니면 이번 편집 기록이다", () => {
    expect(mergeStudioFreeLayerEditProvenance(undefined, EDIT)).toEqual(EDIT);
    expect(mergeStudioFreeLayerEditProvenance({ action: "edited", provider: "old" }, EDIT)).toEqual(EDIT);
    expect(mergeStudioFreeLayerEditProvenance({ action: "generated", provider: "openai", model: "old", assetId: "a1" }, EDIT))
      .toEqual({ ...EDIT, action: "generated", assetId: "a1" });
  });
});

const RECEIPT = { version: 1 } as unknown as StudioLivingInkDocumentReceipt;

function commitInput(elements: El[], overrides: Partial<Parameters<typeof planStudioFreeLayerEditCommit>[0]> = {}) {
  return {
    elements,
    groups: [] as LayerGroup[],
    targetId: "art",
    expectedSrc: BASE.src,
    nextSrc: "data:image/png;base64,ZWRpdGVk",
    keepBackup: true,
    backupName: "AI 편집 전 원본",
    ...overrides,
  };
}

describe("한 번의 커밋 계획", () => {
  const below: El = { ...BASE, id: "below", src: "data:image/png;base64,YmVsb3c=" };
  const above: El = { id: "note", type: "text", text: "대사", x: 0, y: 0, width: 10, fontSize: 12, fill: "#000000", rotation: 0 };

  it("src를 바꾸고 숨김·잠금 백업을 바로 아래(같은 그룹)에 한 번만 넣으며 Living Ink 영수증은 백업에서 뺀다", () => {
    const target = image({ livingInkReceipt: RECEIPT, aiProvenance: { action: "generated", provider: "openai" } });
    const plan = planStudioFreeLayerEditCommit(commitInput([below, target, above], { provenance: EDIT }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.elements.map((el) => el.id)).toEqual(["below", `art${STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX}`, "art", "note"]);
    const backup = plan.elements[1];
    expect(backup).toMatchObject({ type: "image", src: BASE.src, hidden: true, locked: true, groupId: "g1", name: "AI 편집 전 원본" });
    expect(backup && "livingInkReceipt" in backup).toBe(false);
    expect(plan.elements[2]).toMatchObject({ id: "art", src: "data:image/png;base64,ZWRpdGVk", aiProvenance: { action: "generated", model: EDIT.model } });
    // 두 번째 편집은 처음 원본 백업을 그대로 두고 하나 더 만들지 않는다.
    const again = planStudioFreeLayerEditCommit(commitInput(plan.elements, { expectedSrc: "data:image/png;base64,ZWRpdGVk", nextSrc: "data:image/png;base64,YWdhaW4=" }));
    expect(again.ok && again.elements.filter((el) => el.id.endsWith(STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX))).toHaveLength(1);
    expect(again.ok && again.backupAdded).toBe(false);
  });

  it("새 ID의 백업·독립 결과는 채색 관계를 떼고 같은 ID 편집은 관계를 보존한다", () => {
    const pair = { kind: "studio-auto-color-layer-pair" as const, version: 1 as const,
      sourceLayerId: "source", baseLayerId: "art", lineartLayerId: "line", role: "color" as const };
    const target = image({ autoColorLayerPair: pair });
    const before = structuredClone(target);
    const committed = planStudioFreeLayerEditCommit(commitInput([target]));
    expect(committed.ok).toBe(true);
    if (!committed.ok) throw new Error("편집 계획 없음");
    const backup = committed.elements.find(element => element.id === "art" + STUDIO_FREE_LAYER_EDIT_BACKUP_SUFFIX);
    expect(backup).toBeDefined();
    expect(backup).not.toHaveProperty("autoColorLayerPair");
    expect(committed.elements.find(element => element.id === "art")).toHaveProperty("autoColorLayerPair", pair);
    const independent = planStudioFreeLayerEditNewLayer({ elements: [target], groups: [], targetId: "art",
      snapshot: target, src: "data:image/png;base64,cmVzdWx0", id: "independent", name: "별도 편집" });
    expect(independent.find(element => element.id === "independent")).not.toHaveProperty("autoColorLayerPair");
    expect(target).toEqual(before);
  });

  it("기기 지우기(출처 없음)는 aiProvenance를 바꾸지 않고, 백업을 끄면 넣지 않는다", () => {
    const target = image({ aiProvenance: { action: "edited", provider: "x" } });
    const plan = planStudioFreeLayerEditCommit(commitInput([target], { keepBackup: false }));
    expect(plan).toMatchObject({ ok: true, backupAdded: false });
    expect(plan.ok && plan.elements).toEqual([{ ...target, src: "data:image/png;base64,ZWRpdGVk" }]);
  });

  it("대상이 없거나 그림이 바뀌었거나 잠겼거나 백업할 클리핑 그림이면 거절한다", () => {
    expect(planStudioFreeLayerEditCommit(commitInput([below]))).toEqual({ ok: false, reason: "missing" });
    expect(planStudioFreeLayerEditCommit(commitInput([image({ src: "data:image/png;base64,b3RoZXI=" })]))).toEqual({ ok: false, reason: "changed" });
    expect(planStudioFreeLayerEditCommit(commitInput([image({ locked: true })]))).toEqual({ ok: false, reason: "locked" });
    const groups: LayerGroup[] = [{ id: "g1", name: "그룹", locked: true }];
    expect(planStudioFreeLayerEditCommit(commitInput([image()], { groups }))).toEqual({ ok: false, reason: "locked" });
    expect(planStudioFreeLayerEditCommit(commitInput([image({ clipBelow: true })]))).toEqual({ ok: false, reason: "clipped" });
    expect(planStudioFreeLayerEditCommit(commitInput([image({ clipBelow: true })], { keepBackup: false }))).toMatchObject({ ok: true });
  });

  it("번들 크레딧이 있으면 백업을 꺼도 원본을 남긴다", () => {
    const credited = image({ bundleSourceCredit: studioBundleCreditFixture() });
    const plan = planStudioFreeLayerEditCommit(commitInput([credited], { keepBackup: false }));
    expect(plan).toMatchObject({ ok: true, backupAdded: true });
    expect(plan.ok && plan.elements[0]).toMatchObject({ hidden: true, locked: true, src: BASE.src, bundleSourceCredit: credited.bundleSourceCredit });
  });

  it("넓히기는 프레임과 저장된 선택을 함께 바꾼다", () => {
    const selection: PixelSelection = { featherPx: 0, invert: false, subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] }] };
    const target = image({ savedSelections: { version: 1, items: [{ id: "s1", name: "하늘", selection, createdAt: 1, updatedAt: 1 }] } });
    const expand = { natural: NATURAL, padding: { left: 200, right: 0, top: 0, bottom: 0 } };
    const plan = planStudioFreeLayerEditCommit(commitInput([target], { expand, provenance: EDIT, keepBackup: false }));
    expect(plan.ok && plan.elements[0]).toMatchObject({ x: 0, y: 200, width: 500, height: 300, aiProvenance: EDIT });
    const updated = plan.ok ? plan.elements[0] : undefined;
    const moved = updated?.type === "image" ? updated.savedSelections?.items[0]?.selection.subpaths[0]?.points : null;
    expect(moved).toEqual([{ x: 0.2, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]);
  });

  it("넓히기 프레임은 반영할 때의 요소로 다시 계산한다(그 사이 옮기거나 키우거나 뒤집어도 원래 그림이 제자리에 남는다)", () => {
    const expand = { natural: NATURAL, padding: { left: 200, right: 0, top: 0, bottom: 300 } };
    // 요청은 (100, 200) 400×300(배율 0.5)일 때 했고, 반영 전에 (150, 260) 800×600(배율 1)으로 옮기고 키웠다.
    const movedAndScaled = image({ x: 150, y: 260, width: 800, height: 600 });
    const plan = planStudioFreeLayerEditCommit(commitInput([movedAndScaled], { expand, keepBackup: false }));
    expect(plan.ok && plan.elements[0]).toMatchObject({ x: -50, y: 260, width: 1000, height: 900 });
    expect(plan.ok ? plan.elements[0] : undefined).toEqual(expect.objectContaining({ ...planStudioFreeLayerExpandFrame(movedAndScaled, NATURAL, expand.padding).frame }));
    // 좌우로 뒤집었으면 원본 왼쪽 여백이 화면 오른쪽에 붙으므로 왼쪽 위는 그대로다.
    const flipped = image({ flipped: true });
    const flippedPlan = planStudioFreeLayerEditCommit(commitInput([flipped], { expand, keepBackup: false }));
    expect(flippedPlan.ok && flippedPlan.elements[0]).toMatchObject({ x: 100, y: 200, width: 500, height: 450 });
  });

  it("새 레이어로 넣을 때는 요청 때 사본을 지금 대상 바로 위에, 대상이 없으면 맨 위에 넣고 클리핑·획 기록은 옮기지 않는다", () => {
    const snapshot = image({ hidden: true, locked: true, clipBelow: true, livingInkReceipt: RECEIPT });
    const groups: LayerGroup[] = [{ id: "g1", name: "그룹" }];
    const inserted = planStudioFreeLayerEditNewLayer({
      elements: [below, image({ src: "data:image/png;base64,Y2hhbmdlZA==" }), above],
      groups,
      targetId: "art",
      snapshot,
      src: "data:image/png;base64,cmVzdWx0",
      id: "new-layer",
      name: "AI 편집 결과",
      provenance: EDIT,
    });
    expect(inserted.map((el) => el.id)).toEqual(["below", "art", "new-layer", "note"]);
    expect(inserted[2]).toMatchObject({ src: "data:image/png;base64,cmVzdWx0", name: "AI 편집 결과", hidden: false, locked: false, aiProvenance: EDIT, groupId: "g1" });
    expect(inserted[2] && ("livingInkReceipt" in inserted[2] || "clipBelow" in inserted[2])).toBe(false);
    const orphan = planStudioFreeLayerEditNewLayer({ elements: [below], groups, targetId: "art", snapshot, src: "data:image/png;base64,cmVzdWx0", id: "n2", name: "AI 편집 결과" });
    expect(orphan.map((el) => el.id)).toEqual(["below", "n2"]);
  });

  it("대상 그룹이 잠겼거나 숨었으면 그룹 밖, 그 그룹 구간 바로 위에 넣는다", () => {
    const first = image({ id: "first", src: "data:image/png;base64,Zmlyc3Q=" });
    const target = image();
    const last = image({ id: "last", src: "data:image/png;base64,bGFzdA==" });
    const outside = { ...above, id: "outside" };
    for (const group of [{ id: "g1", name: "잠금", locked: true }, { id: "g1", name: "숨김", hidden: true }]) {
      const inserted = planStudioFreeLayerEditNewLayer({
        elements: [first, target, last, outside],
        groups: [group],
        targetId: "art",
        snapshot: image(),
        src: "data:image/png;base64,cmVzdWx0",
        id: "new-layer",
        name: "AI 편집 결과",
      });
      expect(inserted.map((el) => el.id)).toEqual(["first", "art", "last", "new-layer", "outside"]);
      expect(inserted[3] && "groupId" in inserted[3]).toBe(false);
      expect(hasContiguousLayerGroups(inserted)).toBe(true);
    }
  });
});
