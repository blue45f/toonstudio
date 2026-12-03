import { describe, expect, it } from "vitest";

import {
  collectStudioShadingLineArtCandidates,
  pickDefaultStudioShadingLineArt,
  sameStudioShadingLineArtKey,
  studioShadingLineArtKey,
  studioShadingLineArtTargetBlock,
  toStudioFillReferenceLayer,
  type StudioShadingImageElement,
} from "./studio-shading-lineart-reference";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "../studio-layers";

function image(id: string, patch: Partial<StudioShadingImageElement> = {}): StudioShadingImageElement {
  return { id, type: "image", src: `data:image/png;base64,${id}`, x: 0, y: 0, width: 100, height: 100, rotation: 0, ...patch };
}

const GROUPS: LayerGroup[] = [{ id: "hidden-group", name: "숨긴 폴더", hidden: true }];
// 문서 배열은 뒤가 위다: 배경 → 밑색(대상) → 선화 역할 → 먼 선화 역할 → 겹치지 않는 그림.
const BACKGROUND = image("bg");
const TARGET = image("color", { name: "밑색" });
const LINE_NEAR = image("line-near", { layerRole: "lineart", name: "선화" });
const LINE_FAR = image("line-far", { layerRole: "lineart" });
const AWAY = image("away", { x: 500, y: 500 });
const HIDDEN = image("hidden", { hidden: true });
const IN_HIDDEN_GROUP = image("grouped", { groupId: "hidden-group" });
const ANIMATED = image("anim", { isAnimatedGif: true });
const TEXT: El = { id: "text", type: "text", text: "대사", x: 0, y: 0, width: 50, rotation: 0, fontSize: 16, fill: "#000" };

describe("자동 명암 선화 참조 — 후보", () => {
  const elements: El[] = [BACKGROUND, TARGET, LINE_NEAR, LINE_FAR, AWAY, HIDDEN, IN_HIDDEN_GROUP, ANIMATED, TEXT];

  it("겹치는 표시 그림 레이어만 위에서 아래 순으로 모으고 대상·숨김·그룹 숨김·움직이는 그림은 뺀다", () => {
    const candidates = collectStudioShadingLineArtCandidates({ elements, groups: GROUPS }, TARGET.id);
    expect(candidates.map((candidate) => candidate.id)).toEqual(["line-far", "line-near", "bg"]);
    expect(candidates.map((candidate) => candidate.above)).toEqual([true, true, false]);
    expect(candidates[1]).toMatchObject({ name: "선화", lineartRole: true, reference: false });
  });

  it("마스터 편집 중이거나 대상이 없으면 후보가 없다", () => {
    expect(collectStudioShadingLineArtCandidates({ elements, groups: GROUPS, masterEditMode: true }, TARGET.id)).toEqual([]);
    expect(collectStudioShadingLineArtCandidates({ elements, groups: GROUPS }, "missing")).toEqual([]);
    expect(collectStudioShadingLineArtCandidates(null, TARGET.id)).toEqual([]);
  });

  it("기본값은 참조 플래그 → 대상 바로 위 가장 가까운 선화 역할 → 없음이다", () => {
    const withReference = collectStudioShadingLineArtCandidates({ elements: [...elements, image("ref-below", { fillReference: true })], groups: GROUPS }, TARGET.id);
    expect(pickDefaultStudioShadingLineArt(withReference)).toBe("ref-below");
    expect(pickDefaultStudioShadingLineArt(collectStudioShadingLineArtCandidates({ elements, groups: GROUPS }, TARGET.id))).toBe("line-near");
    expect(pickDefaultStudioShadingLineArt(collectStudioShadingLineArtCandidates({ elements: [BACKGROUND, TARGET], groups: [] }, TARGET.id))).toBeNull();
    // 대상 아래의 선화 역할은 기본으로 고르지 않는다(사용자가 목록에서 고를 수 있다).
    expect(pickDefaultStudioShadingLineArt(collectStudioShadingLineArtCandidates({ elements: [LINE_NEAR, TARGET], groups: [] }, TARGET.id))).toBeNull();
  });
});

describe("자동 명암 선화 참조 — 매핑과 키", () => {
  it("호스트 고급 채우기 참조 목록과 같은 필드(회전·반전·불투명도·그룹 숨김)를 만든다", () => {
    const layer = toStudioFillReferenceLayer(image("x", { x: 4, y: 6, rotation: 30, flipped: true, flippedY: true, opacity: 0.5, fillReference: true, groupId: "hidden-group" }), GROUPS);
    expect(layer).toEqual({
      id: "x", name: "🖼️ 이미지", src: "data:image/png;base64,x", x: 4, y: 6, width: 100, height: 100,
      rotation: 30, flipped: true, flippedY: true, opacity: 0.5, hidden: true, fillReference: true,
    });
  });

  it("대상은 변형·자연 크기·기울임만, 선화는 src·변형·기울임을 키에 담는다(대상 src·선화 불투명도는 담지 않는다)", () => {
    const natural = { width: 400, height: 400 };
    const key = studioShadingLineArtKey(TARGET, natural, LINE_NEAR);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...TARGET }, { ...natural }, { ...LINE_NEAR }))).toBe(true);
    // 대상에 획을 그어 src만 바뀌면 합성 키는 같다(마스크 단계만 다시 한다).
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...TARGET, src: "data:stroked" }, natural, LINE_NEAR))).toBe(true);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(TARGET, { width: 800, height: 800 }, LINE_NEAR))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(TARGET, natural, { ...LINE_NEAR, src: "data:new" }))).toBe(false);
    // 불투명도는 합성에 굽지 않으므로 바꿔도 다시 합성하지 않는다.
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(TARGET, natural, { ...LINE_NEAR, opacity: 0.4 }))).toBe(true);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(TARGET, natural, { ...LINE_NEAR, rotation: 5 }))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(TARGET, natural, { ...LINE_NEAR, skewY: 4 }))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...TARGET, flipped: true }, natural, LINE_NEAR))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...TARGET, skewX: 3 }, natural, LINE_NEAR))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, null)).toBe(false);
  });
});

describe("자동 명암 선화 참조 — 쓸 수 없는 후보", () => {
  it("기울임·켜진 레이어 마스크·아래 클리핑·팀 소재/3D 원본은 이유와 함께 남고 기본값이 되지 않는다", () => {
    const skewed = image("skewed", { fillReference: true, skewX: 8 });
    const masked = image("masked", { layerRole: "lineart", maskSrc: "data:image/png;base64,MASK" });
    const maskOff = image("mask-off", { layerRole: "lineart", maskSrc: "data:image/png;base64,MASK", maskEnabled: false });
    const clipped = image("clipped", { layerRole: "lineart", clipBelow: true });
    const team = image("team", { layerRole: "lineart", src: "work-asset://work/asset-1" });
    const opfs = image("opfs", { layerRole: "lineart", src: "studio-opfs-cas:sha256:abc" });
    const candidates = collectStudioShadingLineArtCandidates({ elements: [TARGET, maskOff, team, opfs, clipped, masked, skewed], groups: [] }, TARGET.id);
    expect(candidates.map((candidate) => [candidate.id, candidate.unavailable])).toEqual([
      ["skewed", "skewed"], ["masked", "masked"], ["clipped", "clipped"], ["opfs", "unreadable"], ["team", "unreadable"], ["mask-off", null],
    ]);
    // 참조 플래그가 켜진 기울인 레이어는 건너뛰고 대상 위 가장 가까운 쓸 수 있는 선화 역할을 고른다.
    expect(pickDefaultStudioShadingLineArt(candidates)).toBe("mask-off");
  });

  it("기울인 대상은 선화와 맞출 수 없어 후보를 만들지 않는다", () => {
    const skewedTarget = { ...TARGET, skewY: -10 };
    expect(studioShadingLineArtTargetBlock(skewedTarget)).toBe("skewed");
    expect(studioShadingLineArtTargetBlock(TARGET)).toBeNull();
    expect(collectStudioShadingLineArtCandidates({ elements: [skewedTarget, LINE_NEAR], groups: [] }, TARGET.id)).toEqual([]);
  });
});
