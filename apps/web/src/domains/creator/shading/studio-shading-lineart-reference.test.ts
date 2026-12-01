import { describe, expect, it } from "vitest";

import {
  collectStudioShadingLineArtCandidates,
  pickDefaultStudioShadingLineArt,
  sameStudioShadingLineArtKey,
  studioShadingLineArtKey,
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

  it("src·변형이 바뀌면 다른 키이고 같은 값이면 같은 키다", () => {
    const target = toStudioFillReferenceLayer(TARGET, []);
    const line = toStudioFillReferenceLayer(LINE_NEAR, []);
    const key = studioShadingLineArtKey(target, line);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...target }, { ...line }))).toBe(true);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(target, { ...line, src: "data:new" }))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey(target, { ...line, rotation: 5 }))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, studioShadingLineArtKey({ ...target, flipped: true }, line))).toBe(false);
    expect(sameStudioShadingLineArtKey(key, null)).toBe(false);
  });
});
