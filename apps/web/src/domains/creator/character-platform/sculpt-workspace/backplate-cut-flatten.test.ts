import { describe, expect, it, onTestFinished } from "vitest";

import {
  refreshStudioRasterPresentationCaches,
  registerStudioRasterCapturePreparation,
  registerStudioRasterPresentationCache,
} from "../../render/studio-raster-presentation-cache";
import { createStudioCutBackplateStagePort } from "../../studio-cuttoon-editor/studio-cut-backplate-stage-port";
import { flattenCutBackplate } from "./backplate-cut-flatten";

import type { StudioNodeLike } from "../../canvas/studio-stage-handle-types";

/** 1024×512 PNG 의 서명 + IHDR(크기만 읽는다). */
const PNG_1024x512 = `data:image/png;base64,${btoa(String.fromCharCode(
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0, 0, 0x04, 0x00, 0, 0, 0x02, 0x00, 8, 6, 0, 0,
))}`;

interface FakeNode {
  readonly attrs: Record<string, unknown>;
  readonly children: readonly FakeNode[];
  parent: FakeNode | null;
  stage: object | null;
  shown: boolean;
  /** 캐시된 그룹이 마지막으로 구운 잎 레이어 id. null 이면 캐시가 없어 자식을 그대로 그린다. */
  bitmap: readonly string[] | null;
  getAttr(key: string): unknown;
  getParent(): FakeNode | null;
  getStage(): object | null;
  visible(value?: boolean): boolean;
  isVisible(): boolean;
  isCached(): boolean;
}

function node(attrs: Record<string, unknown>, children: FakeNode[] = []): FakeNode {
  const created: FakeNode = {
    attrs, children, parent: null, stage: null, shown: true, bitmap: null,
    getAttr(key) { return this.attrs[key]; },
    getParent() { return this.parent; },
    getStage() { return this.stage; },
    visible(value?: boolean) { if (value !== undefined) this.shown = value; return this.shown; },
    isVisible() { return this.shown && (this.parent?.isVisible() ?? true); },
    isCached() { return this.bitmap !== null; },
  };
  for (const child of children) child.parent = created;
  return created;
}

function descendants(entry: FakeNode): FakeNode[] {
  return [entry, ...entry.children.flatMap(descendants)];
}

/** Konva 처럼 그린다: 숨은 노드는 건너뛰고, 캐시된 그룹은 자식 대신 마지막에 구운 캐시를 그린다. */
function drawn(entry: FakeNode): string[] {
  if (!entry.shown) return [];
  if (entry.bitmap) return [...entry.bitmap];
  if (entry.children.length === 0) return [String(entry.attrs.studioElementId ?? entry.attrs.name)];
  return entry.children.flatMap(drawn);
}

/**
 * 캐시 주인(보정 레이어 · 레이어 마스크 그룹 · 합성 그룹)을 흉내 낸다. 다시 캐시하면 그 순간 자식이 그려지는 대로
 * 굽고, 합성 그룹처럼 내용이 비면 캐시가 풀린다. 출력 준비는 배율이 다르면 다시 굽고, 되돌릴 때 또 굽는다.
 */
function cacheOwner(owner: FakeNode, options: { readonly dropWhenEmpty: boolean; readonly capture: "rebuild" | "same-density" }) {
  const target = owner as unknown as StudioNodeLike;
  const recache = () => {
    const pixels = owner.children.flatMap(drawn);
    owner.bitmap = pixels.length > 0 || !options.dropWhenEmpty ? pixels : null;
    return owner.bitmap !== null;
  };
  recache();
  const releaseCache = registerStudioRasterPresentationCache(target, recache);
  const releaseCapture = registerStudioRasterCapturePreparation(target, () => {
    if (options.capture === "same-density") return () => undefined;
    if (!owner.isCached() && owner.children.flatMap(drawn).length === 0) return () => undefined;
    if (!recache()) throw new Error("출력 준비와 화면 캐시 복원에 실패해 출력하지 않았어요.");
    return () => {
      if (!recache() || !refreshStudioRasterPresentationCaches(target)) throw new Error("화면 캐시를 복원하지 못했어요.");
    };
  });
  onTestFinished(() => { releaseCapture(); releaseCache(); });
}

function fakeStage(roots: FakeNode[], selection: Record<string, FakeNode[]>) {
  const nodes = roots.flatMap(descendants);
  const layout = { width: 300, height: 200, x: -40, y: 10, rotation: 90, scaleX: -2, scaleY: 2 };
  const reads: Array<{ visible: Record<string, boolean>; drawn: string[]; layout: typeof layout; pixelRatio: number }> = [];
  const stage = {
    width: () => layout.width, height: () => layout.height, x: () => layout.x, y: () => layout.y,
    scaleX: () => layout.scaleX, scaleY: () => layout.scaleY,
    rotation: (angle?: number) => { if (angle !== undefined) layout.rotation = angle; return layout.rotation; },
    size: (box: { width: number; height: number }) => { layout.width = box.width; layout.height = box.height; },
    position: (point: { x: number; y: number }) => { layout.x = point.x; layout.y = point.y; },
    scale: (value: { x: number; y: number }) => { layout.scaleX = value.x; layout.scaleY = value.y; },
    draw: () => undefined,
    findOne: (selector: (candidate: FakeNode) => boolean) => nodes.find(selector) ?? null,
    find: (selector: string) => selection[selector] ?? [],
    toCanvas: ({ pixelRatio }: { pixelRatio: number }) => {
      const visible = Object.fromEntries([...nodes, ...Object.values(selection).flat()]
        .map((entry) => [String(entry.attrs.name ?? entry.attrs.studioElementId), entry.shown]));
      reads.push({ visible, drawn: roots.flatMap(drawn), layout: { ...layout }, pixelRatio });
      return { width: Math.round(layout.width * pixelRatio), height: Math.round(layout.height * pixelRatio) } as HTMLCanvasElement;
    },
  };
  for (const entry of [...nodes, ...Object.values(selection).flat()]) entry.stage = stage;
  return { stage, reads, layout };
}

/** 문서 x 100 · y 200 · 400×200 컷(PNG 1024×512)을 배율 0.5 화면에서 연 포트. */
function cutPort(stage: object) {
  return createStudioCutBackplateStagePort(() => ({
    stageRef: { current: stage },
    activePage: {},
    canvasH: 1280,
    effScale: 0.5,
    poserInitialElementId: "cut-1",
    elementById: new Map([["cut-1", { type: "image", x: 100, y: 200, width: 400, height: 200, rotation: 0, src: PNG_1024x512 }]]),
  }));
}

describe("컷 백플레이트 평탄화", () => {
  it("연결 캐릭터 레이어와 선택 표시만 빼고 컷 사각형을 원래 PNG 크기로 읽은 뒤 되돌린다", () => {
    const character = node({ studioElementId: "cut-1" });
    const background = node({ studioElementId: "bg" });
    const bubble = node({ studioElementId: "bubble" });
    const transformer = node({ name: "transformer" });
    const { stage, reads, layout } = fakeStage([background, character, bubble], { Transformer: [transformer] });
    const result = flattenCutBackplate(cutPort(stage));
    expect(result).toMatchObject({ ok: true, width: 1024, height: 512, elementId: "cut-1", characterExcluded: true });
    expect(reads).toHaveLength(1);
    const [read] = reads;
    expect(read!.visible).toEqual({ bg: true, "cut-1": false, bubble: true, transformer: false });
    // 문서 보기: 회전·반전 없이 컷 사각형(문서 × 배율)이 스테이지 원점에 오도록 옮긴다.
    expect(read!.layout).toMatchObject({ width: 200, height: 100, rotation: 0, scaleX: 0.5, scaleY: 0.5 });
    expect(read!.layout.x).toBeCloseTo(-50, 9);
    expect(read!.layout.y).toBeCloseTo(-100, 9);
    // 출력 픽셀 = 컷 PNG 픽셀(1024 / (400 × 0.5)).
    expect(read!.pixelRatio).toBeCloseTo(1024 / 200, 9);
    // 읽은 뒤 화면 배치와 표시 상태를 되돌린다.
    expect(layout).toMatchObject({ width: 300, height: 200, x: -40, y: 10, rotation: 90, scaleX: -2, scaleY: 2 });
    expect([character.shown, transformer.shown, background.shown]).toEqual([true, true, true]);
  });

  it("원고에서 연 컷이 아니거나 회전한 컷이면 이유를 돌려준다", () => {
    const { stage } = fakeStage([], {});
    const base = { stageRef: { current: stage }, activePage: {}, canvasH: 1280, effScale: 1 };
    expect(flattenCutBackplate(createStudioCutBackplateStagePort(() => ({ ...base, elementById: new Map() }))))
      .toMatchObject({ ok: false });
    const rotated = createStudioCutBackplateStagePort(() => ({
      ...base, poserInitialElementId: "c", elementById: new Map([["c", { type: "image", x: 0, y: 0, width: 10, height: 10, rotation: 15 }]]),
    }));
    expect(flattenCutBackplate(rotated)).toMatchObject({ ok: false, message: expect.stringContaining("회전") });
    const noStage = createStudioCutBackplateStagePort(() => ({
      ...base, stageRef: { current: null }, poserInitialElementId: "c", elementById: new Map([["c", { type: "image", x: 0, y: 0, width: 10, height: 10 }]]),
    }));
    expect(flattenCutBackplate(noStage)).toMatchObject({ ok: false });
  });

  it("읽기가 실패해도 숨긴 노드를 다시 보이게 한다", () => {
    const character = node({ studioElementId: "cut-1" });
    const { stage } = fakeStage([character], {});
    const broken = { ...stage, toCanvas: () => { throw new Error("canvas lost"); } };
    const port = createStudioCutBackplateStagePort(() => ({
      activePage: {}, stageRef: { current: broken }, canvasH: 800, effScale: 1, poserInitialElementId: "cut-1",
      elementById: new Map([["cut-1", { type: "image", x: 0, y: 0, width: 100, height: 50 }]]),
    }));
    expect(flattenCutBackplate(port)).toMatchObject({ ok: false, message: expect.stringContaining("canvas lost") });
    expect(character.shown).toBe(true);
  });
});

describe("캐시된 그룹 안의 연결 캐릭터", () => {
  it.each(["rebuild", "same-density"] as const)(
    "레이어 마스크가 있는 캐릭터는 마스크째 빼고 읽고, 읽은 뒤 원고에 다시 보인다(보정 레이어 출력 준비: %s)",
    (capture) => {
      // 보정 레이어 > [배경, 마스크 그룹(자기 마스크) > [마스크, 합성 그룹(source-in) > 캐릭터]]
      const character = node({ studioElementId: "cut-1" });
      const content = node({ name: "content" }, [character]);
      const mask = node({ studioElementId: "cut-1__mask" });
      const masked = node({ name: "masked", studioLayerMaskOwnerId: "cut-1" }, [mask, content]);
      const adjustment = node({ name: "adjustment" }, [node({ studioElementId: "bg" }), masked]);
      const { stage, reads } = fakeStage([adjustment], {});
      cacheOwner(content, { dropWhenEmpty: true, capture: "rebuild" });
      cacheOwner(masked, { dropWhenEmpty: true, capture: "rebuild" });
      cacheOwner(adjustment, { dropWhenEmpty: false, capture });
      expect(drawn(adjustment)).toEqual(["bg", "cut-1__mask", "cut-1"]);

      expect(flattenCutBackplate(cutPort(stage))).toMatchObject({ ok: true, characterExcluded: true });
      // 배경 판에는 캐릭터도 그 마스크 픽셀도 없다.
      expect(reads.map((read) => read.drawn)).toEqual([["bg"]]);
      // 원고: 숨긴 그룹을 되돌렸고 바깥 캐시도 다시 구워 캐릭터가 그대로 보인다.
      expect(adjustment.children.concat(masked.children).every((entry) => entry.shown)).toBe(true);
      expect(drawn(adjustment)).toEqual(["bg", "cut-1__mask", "cut-1"]);
    },
  );

  it.each(["rebuild", "same-density"] as const)(
    "캐시된 바깥 그룹 아래 캐릭터는 읽기에서 빠지고 읽은 뒤 원고에 남는다(출력 준비: %s)",
    (capture) => {
      const character = node({ studioElementId: "cut-1" });
      const adjustment = node({ name: "adjustment" }, [node({ studioElementId: "bg" }), character]);
      const { stage, reads } = fakeStage([adjustment], {});
      cacheOwner(adjustment, { dropWhenEmpty: false, capture });

      expect(flattenCutBackplate(cutPort(stage))).toMatchObject({ ok: true, characterExcluded: true });
      expect(reads.map((read) => read.drawn)).toEqual([["bg"]]);
      expect(character.shown).toBe(true);
      expect(drawn(adjustment)).toEqual(["bg", "cut-1"]);
    },
  );

  it("합성 모드 캐릭터(합성 그룹에 혼자 든 레이어)도 읽기를 막지 않고 읽은 뒤 다시 굽는다", () => {
    const character = node({ studioElementId: "cut-1" });
    const blend = node({ name: "blend" }, [character]);
    const { stage, reads } = fakeStage([node({ studioElementId: "bg" }), blend], {});
    cacheOwner(blend, { dropWhenEmpty: true, capture: "rebuild" });

    expect(flattenCutBackplate(cutPort(stage))).toMatchObject({ ok: true, characterExcluded: true });
    expect(reads.map((read) => read.drawn)).toEqual([["bg"]]);
    expect(blend.bitmap).toEqual(["cut-1"]);
  });
});
