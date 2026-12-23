import { describe, expect, it, vi } from "vitest";

import { studioElementClipTree } from "../layer/studio-clip-base";
import {
  applyStudioShadingCommit,
  composeStudioShadingBake,
  mergeStudioShadingProvenance,
  planStudioShadingCommit,
  studioShadingBackupId,
  type StudioShadingCommitRequest,
} from "./studio-shading-layer-commit-plan";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";

type ImageLayer = Extract<El, { type: "image" }>;

const TARGET: ImageLayer = {
  id: "art",
  type: "image",
  src: "data:image/png;base64,ART",
  x: 10,
  y: 20,
  width: 300,
  height: 400,
  rotation: 12,
  flipped: true,
  flippedY: true,
  skewX: 8,
  skewY: -4,
  groupId: "g1",
  frameClipId: "frame-1",
  opacity: 0.8,
  name: "주인공 밑색",
};

const BELOW: El = { id: "bg", type: "image", src: "data:image/png;base64,BG", x: 0, y: 0, width: 10, height: 10, rotation: 0 };
const ABOVE: El = { id: "text", type: "image", src: "data:image/png;base64,T", x: 0, y: 0, width: 10, height: 10, rotation: 0 };

const AI_PROVENANCE: StudioPublishAiProvenance = {
  action: "edited",
  provider: "toonstudio-on-device",
  model: "depth-anything-v2-small-q4f16",
  createdAt: "2026-12-01T00:00:00.000Z",
};

function ids(): () => string {
  let next = 0;
  return () => `new-${(next += 1)}`;
}

/** 그림 레이어의 AI 출처(그림이 아니면 undefined). */
function provenanceOf(el: El | undefined): StudioPublishAiProvenance | undefined {
  return el?.type === "image" ? el.aiProvenance : undefined;
}

function layers(overrides: Partial<Extract<StudioShadingCommitRequest, { kind: "layers" }>> = {}): StudioShadingCommitRequest {
  return {
    kind: "layers",
    targetId: "art",
    expectedSrc: TARGET.src,
    shadow: { dataUrl: "data:image/png;base64,SHADOW", blendMode: "multiply", name: "주인공 밑색 자동 명암 · 그림자" },
    light: { dataUrl: "data:image/png;base64,LIGHT", name: "주인공 밑색 자동 명암 · 빛" },
    ...overrides,
  };
}

const CONTEXT = { masterEditMode: false, groups: [] as LayerGroup[] };

describe("자동 명암 레이어 두 장 계획", () => {
  it("그림자는 바로 위·클리핑·곱하기, 빛은 그 위·스크린·클리핑 없음이고 반전·기울이기·회전·그룹·컷 클립을 복사한다", () => {
    const plan = planStudioShadingCommit([BELOW, TARGET, ABOVE], layers(), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.elements.map((el) => el.id)).toEqual(["bg", "art", "new-1", "new-2", "text"]);
    // 의도한 변경(검토 반영): 넣은 뒤에도 대상을 선택한 채로 둬 패널과 결과 문구가 남는다.
    expect(plan.selectId).toBe("art");
    const [shadow, light] = [plan.elements[2], plan.elements[3]];
    const transform = { x: 10, y: 20, width: 300, height: 400, rotation: 12, flipped: true, flippedY: true, skewX: 8, skewY: -4, groupId: "g1", frameClipId: "frame-1" };
    expect(shadow).toEqual({
      id: "new-1", type: "image", src: "data:image/png;base64,SHADOW", ...transform, opacity: 1,
      name: "주인공 밑색 자동 명암 · 그림자", blendMode: "multiply", clipBelow: true,
    });
    expect(light).toEqual({
      id: "new-2", type: "image", src: "data:image/png;base64,LIGHT", ...transform, opacity: 1,
      name: "주인공 밑색 자동 명암 · 빛", blendMode: "screen",
    });
    expect(light && "clipBelow" in light).toBe(false);
  });

  it("대상에 이미 클리핑된 레이어가 있으면 그 묶음 위에 넣고, 그림자도 묶음에 넣어 대상을 기준으로 자른다", () => {
    const base: El = { ...TARGET, flipped: undefined, flippedY: undefined };
    const detail: El = { id: "detail", type: "image", src: "data:d", x: 10, y: 20, width: 300, height: 400, rotation: 0, groupId: base.groupId, clipBelow: true };
    const detail2: El = { ...detail, id: "detail2" };
    const plan = planStudioShadingCommit([BELOW, base, detail, detail2, ABOVE], layers(), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.elements.map((el) => el.id)).toEqual(["bg", "art", "detail", "detail2", "new-1", "new-2", "text"]);
    const target = plan.elements.findIndex((el) => el.id === "art");
    expect(studioElementClipTree(plan.elements, []).items.map(({ base }) => (base?.kind === "item" ? base.index : base)))
      .toEqual([null, null, target, target, target, null, null]);
    expect(plan.elements.find((el) => el.id === "new-2")?.clipBelow).toBeUndefined();
  });

  it("묶음에 다른 그룹의 레이어가 끼어 있으면 그림자를 클리핑하지 않는다", () => {
    const other: El = { id: "other", type: "image", src: "data:o", x: 10, y: 20, width: 300, height: 400, rotation: 0, clipBelow: true };
    const plan = planStudioShadingCommit([TARGET, other, ABOVE], layers(), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    // 묶음은 그룹 경계를 넘지 않는다. 그림자를 클리핑하면 대상이 아니라 끼어 있는 레이어로 잘린다.
    expect(plan.elements.map((el) => el.id)).toEqual(["art", "other", "new-1", "new-2", "text"]);
    expect(plan.elements[2]?.clipBelow).toBeUndefined();
  });

  it("아래로 클리핑된 대상에는 두 레이어를 넣지 않고(clippedTarget), 대상의 레이어 마스크는 두 레이어에 복사한다", () => {
    expect(planStudioShadingCommit([BELOW, { ...TARGET, clipBelow: true }], layers(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "clippedTarget" });
    const masked = planStudioShadingCommit([{ ...TARGET, maskSrc: "data:mask", maskEnabled: false }], layers(), { ...CONTEXT, newId: ids() });
    if (!masked.ok) throw new Error(masked.reason);
    for (const el of masked.elements.slice(1)) expect(el).toMatchObject({ maskSrc: "data:mask", maskEnabled: false });
  });

  it("빛이 없으면 그림자 한 장이고, 일반 혼합은 source-over다", () => {
    const plan = planStudioShadingCommit([TARGET], layers({ light: null, shadow: { dataUrl: "s", blendMode: "source-over", name: "그림자" } }), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.elements).toHaveLength(2);
    expect(plan.elements[1]).toMatchObject({ blendMode: "source-over", clipBelow: true });
  });

  it("AI 입체일 때만 두 레이어에 출처를 남긴다", () => {
    const withAi = planStudioShadingCommit([TARGET], layers({ provenance: AI_PROVENANCE }), { ...CONTEXT, newId: ids() });
    const withoutAi = planStudioShadingCommit([TARGET], layers(), { ...CONTEXT, newId: ids() });
    if (!withAi.ok || !withoutAi.ok) throw new Error("계획 실패");
    expect(withAi.elements.slice(1).map(provenanceOf)).toEqual([AI_PROVENANCE, AI_PROVENANCE]);
    expect(withoutAi.elements.slice(1).every((el) => provenanceOf(el) === undefined)).toBe(true);
  });

  it("대상이 없거나 그림이 아니거나 src가 바뀌었거나 마스터 편집이면 거절한다", () => {
    expect(planStudioShadingCommit([BELOW], layers(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "missing" });
    const text = { id: "art", type: "text", text: "가", x: 0, y: 0, width: 1, height: 1, rotation: 0 } as unknown as El;
    expect(planStudioShadingCommit([text], layers(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "notImage" });
    expect(planStudioShadingCommit([{ ...TARGET, src: "data:image/png;base64,EDITED" }], layers(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "changed" });
    expect(planStudioShadingCommit([TARGET], layers(), { ...CONTEXT, masterEditMode: true, newId: ids() })).toEqual({ ok: false, reason: "masterEdit" });
  });

  it("잠긴 레이어에도 새 레이어를 얹을 수 있다(바로 합성만 막는다)", () => {
    expect(planStudioShadingCommit([{ ...TARGET, locked: true }], layers(), { ...CONTEXT, newId: ids() }).ok).toBe(true);
  });
});

describe("자동 명암 바로 합성 계획", () => {
  const bake = (overrides: Partial<Extract<StudioShadingCommitRequest, { kind: "bake" }>> = {}): StudioShadingCommitRequest => ({
    kind: "bake", targetId: "art", expectedSrc: TARGET.src, bakedSrc: "data:image/png;base64,BAKED", backupName: "자동 명암 전 원본", ...overrides,
  });

  it("src를 바꾸고 원본을 바로 아래 숨김·잠금 백업으로 한 번만 넣는다(같은 그룹, 리빙 잉크 영수증 제외)", () => {
    const original = { ...TARGET, livingInkReceipt: { version: 1 } } as unknown as ImageLayer;
    const plan = planStudioShadingCommit([BELOW, original, ABOVE], bake(), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.backupAdded).toBe(true);
    expect(plan.elements.map((el) => el.id)).toEqual(["bg", studioShadingBackupId("art"), "art", "text"]);
    const backup = plan.elements[1];
    expect(backup).toMatchObject({ src: TARGET.src, hidden: true, locked: true, name: "자동 명암 전 원본", groupId: "g1", flipped: true });
    expect(backup && "livingInkReceipt" in backup).toBe(false);
    expect(plan.elements[2]).toMatchObject({ id: "art", src: "data:image/png;base64,BAKED", livingInkReceipt: { version: 1 } });
    expect(plan.selectId).toBe("art");

    const again = planStudioShadingCommit(plan.elements, bake({ expectedSrc: "data:image/png;base64,BAKED", bakedSrc: "data:image/png;base64,TWICE" }), { ...CONTEXT, newId: ids() });
    if (!again.ok) throw new Error(again.reason);
    expect(again.backupAdded).toBe(false);
    expect(again.elements.filter((el) => el.id === studioShadingBackupId("art"))).toHaveLength(1);
    expect(again.elements.find((el) => el.id === studioShadingBackupId("art"))).toMatchObject({ src: TARGET.src });
  });

  it("명암 백업의 새 ID에는 채색 관계를 복사하지 않고 같은 ID 합성은 유지한다", () => {
    const pair = { kind: "studio-auto-color-layer-pair" as const, version: 1 as const,
      sourceLayerId: "source", baseLayerId: TARGET.id, lineartLayerId: "line", role: "color" as const };
    const original = { ...TARGET, autoColorLayerPair: pair };
    const plan = planStudioShadingCommit([original], bake(), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(plan.elements.find(element => element.id === studioShadingBackupId(TARGET.id))).not.toHaveProperty("autoColorLayerPair");
    expect(plan.elements.find(element => element.id === TARGET.id)).toHaveProperty("autoColorLayerPair", pair);
    expect(original.autoColorLayerPair).toEqual(pair);
  });

  it("아래로 클리핑된 그림·잠긴 그림·마스터 편집은 거절한다", () => {
    expect(planStudioShadingCommit([{ ...TARGET, clipBelow: true }], bake(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "clipped" });
    expect(planStudioShadingCommit([{ ...TARGET, locked: true }], bake(), { ...CONTEXT, newId: ids() })).toEqual({ ok: false, reason: "locked" });
    expect(planStudioShadingCommit([TARGET], bake(), { ...CONTEXT, masterEditMode: true, newId: ids() })).toEqual({ ok: false, reason: "masterEdit" });
  });

  it("AI 입체 출처를 병합하되 원래 AI 생성 그림의 generated는 낮추지 않는다", () => {
    const generated: StudioPublishAiProvenance = { action: "generated", provider: "cloudflare", model: "flux", assetId: "asset-1" };
    const plan = planStudioShadingCommit([{ ...TARGET, aiProvenance: generated }], bake({ provenance: AI_PROVENANCE }), { ...CONTEXT, newId: ids() });
    if (!plan.ok) throw new Error(plan.reason);
    expect(provenanceOf(plan.elements.find((el) => el.id === "art"))).toEqual({ ...AI_PROVENANCE, action: "generated", assetId: "asset-1" });
    expect(mergeStudioShadingProvenance(undefined, AI_PROVENANCE)).toEqual(AI_PROVENANCE);
    const plain = planStudioShadingCommit([TARGET], bake(), { ...CONTEXT, newId: ids() });
    if (!plain.ok) throw new Error(plain.reason);
    expect(provenanceOf(plain.elements.find((el) => el.id === "art"))).toBeUndefined();
  });
});

describe("적용과 합성 픽셀", () => {
  it("commit 한 번으로 반영하고 대상을 고른 채로 둔다(결과 문구가 남는다). commit이 거절하면 refused다", () => {
    const commit = vi.fn(() => true);
    const setSelectedId = vi.fn();
    const outcome = applyStudioShadingCommit({ elements: [TARGET], groups: [], masterEditMode: false, commit, setSelectedId }, layers(), ids());
    expect(outcome).toEqual({ ok: true, kind: "layers" });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(setSelectedId).toHaveBeenCalledWith("art");
    const refused = applyStudioShadingCommit({ elements: [TARGET], groups: [], masterEditMode: false, commit: () => false, setSelectedId }, layers(), ids());
    expect(refused).toEqual({ ok: false, reason: "refused" });
    expect(applyStudioShadingCommit({ elements: [], groups: [], masterEditMode: false, commit, setSelectedId }, layers(), ids())).toEqual({ ok: false, reason: "missing" });
  });

  it("곱하기 → 스크린 순서로 합성하고 알파는 그대로다", () => {
    const source = { width: 2, height: 1, data: new Uint8ClampedArray([200, 100, 50, 255, 10, 20, 30, 128]) };
    const shadow = { width: 2, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255, 0, 0, 0, 0]) };
    const light = { width: 2, height: 1, data: new Uint8ClampedArray([255, 255, 255, 51, 255, 0, 0, 255]) };
    const out = composeStudioShadingBake(source, shadow, light, "multiply");
    // 첫 픽셀: c1 = c × 128/255, c2 = c1 + 1·0.2 − c1·0.2.
    const expected = [200, 100, 50].map((value) => {
      const c1 = (value / 255) * (128 / 255);
      return Math.round((c1 + 0.2 - c1 * 0.2) * 255);
    });
    expect(Array.from(out.data.slice(0, 4))).toEqual([...expected, 255]);
    // 둘째 픽셀: 그림자 없음, 빛(빨강) 알파 1 → 빨강 채널 1, 나머지는 그대로.
    expect(Array.from(out.data.slice(4, 8))).toEqual([255, 20, 30, 128]);
    const burn = composeStudioShadingBake(source, shadow, null, "linear-burn");
    expect(Array.from(burn.data.slice(0, 3))).toEqual([73, 0, 0]);
    const normal = composeStudioShadingBake(source, shadow, null, "normal");
    expect(Array.from(normal.data.slice(0, 4))).toEqual([128, 128, 128, 255]);
  });
});
