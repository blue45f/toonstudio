import { describe, expect, it } from "vitest";

import {
  CHARACTER_SURFACE_INK_MAX_ANCHORS,
  CHARACTER_SURFACE_INK_MAX_LAYERS,
  createEmptyCharacterSurfaceInkDocument,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkLayer,
  type CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";

import {
  CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID,
  CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME,
  addCharacterSurfaceInkLayer,
  addCharacterSurfaceInkStrokesToLayer,
  characterSurfaceInkLayerEditBlock,
  characterSurfaceInkLayerRemoveBlock,
  characterSurfaceInkLayerViews,
  characterSurfaceInkStrokeAddBlock,
  clearCharacterSurfaceInkLayer,
  moveCharacterSurfaceInkLayer,
  nextCharacterSurfaceInkLayerName,
  normalizeCharacterSurfaceInkLayerName,
  removeCharacterSurfaceInkLayer,
  renameCharacterSurfaceInkLayer,
  resolveCharacterSurfaceInkActiveLayer,
  updateCharacterSurfaceInkLayer,
} from "./character-surface-ink-layers";

const anchor = {
  meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 0,
  barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
  skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
};

function stroke(strokeId: string, status: CharacterSurfaceInkStroke["status"] = "valid"): CharacterSurfaceInkStroke {
  return {
    strokeId, meshAssetId: "Head/Face", topologyRevision: "rev", status,
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
      pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
    anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
  };
}

function layer(layerId: string, extra: Partial<CharacterSurfaceInkLayer> = {}): CharacterSurfaceInkLayer {
  return { layerId, name: layerId, visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [], ...extra };
}

function documentOf(...layers: readonly CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers });
}

const empty = createEmptyCharacterSurfaceInkDocument();

describe("3D 펜선 레이어 목록", () => {
  it("레이어가 없는 문서는 기본 레이어 자리 하나를 보여 주되 문서는 고치지 않는다", () => {
    expect(characterSurfaceInkLayerViews(empty)).toEqual([{
      layerId: CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID, name: CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME, visible: true, locked: false,
      opacity: 1, strokeCount: 0, pendingCount: 0, placeholder: true, index: 0,
    }]);
    expect(CHARACTER_SURFACE_INK_DEFAULT_LAYER_ID).toBe("default");
    expect(CHARACTER_SURFACE_INK_DEFAULT_LAYER_NAME).toBe("3D 펜선");
    expect(resolveCharacterSurfaceInkActiveLayer(empty, null)).toBe("default");
    expect(characterSurfaceInkLayerEditBlock(empty, "default")).toBeNull();
    expect(empty.layers).toHaveLength(0);
  });

  it("목록은 위가 먼저이고, 문서 안 위치와 표시하지 않는 획 수를 함께 준다", () => {
    const document = documentOf(
      layer("default", { name: "3D 펜선", strokes: [stroke("a"), stroke("b", "needs-reprojection")] }),
      layer("layer:2", { name: "주름", locked: true, opacity: 0.5 }),
      layer("layer:3", { name: "속눈썹", visible: false, strokes: [stroke("c")] }),
    );
    const views = characterSurfaceInkLayerViews(document);
    expect(views.map((view) => [view.layerId, view.index, view.strokeCount, view.pendingCount])).toEqual([
      ["layer:3", 2, 1, 0], ["layer:2", 1, 0, 0], ["default", 0, 2, 1],
    ]);
    expect(views[1]).toMatchObject({ name: "주름", locked: true, opacity: 0.5, placeholder: false });
    expect(views[0]).toMatchObject({ visible: false });
  });

  it("고른 레이어가 없어지면 맨 위 레이어로 돌아간다", () => {
    const document = documentOf(layer("default"), layer("layer:2"));
    expect(resolveCharacterSurfaceInkActiveLayer(document, "default")).toBe("default");
    expect(resolveCharacterSurfaceInkActiveLayer(document, "layer:gone")).toBe("layer:2");
    expect(resolveCharacterSurfaceInkActiveLayer(document, null)).toBe("layer:2");
  });
});

describe("3D 펜선 레이어 더하기·이름·속성·순서", () => {
  it("빈 문서에 레이어를 더하면 기본 레이어를 먼저 적고 그 위에 더한다", () => {
    expect(nextCharacterSurfaceInkLayerName(empty)).toBe("펜선 레이어 2");
    const added = addCharacterSurfaceInkLayer(empty, "layer:2", nextCharacterSurfaceInkLayerName(empty));
    expect(added.layers.map((item) => [item.layerId, item.name])).toEqual([["default", "3D 펜선"], ["layer:2", "펜선 레이어 2"]]);
    expect(validateCharacterSurfaceInkDocument(added)).toEqual(added);
    expect(nextCharacterSurfaceInkLayerName(added)).toBe("펜선 레이어 3");
    const taken = documentOf(layer("default"), layer("layer:x", { name: "펜선 레이어 3" }));
    expect(nextCharacterSurfaceInkLayerName(taken)).toBe("펜선 레이어 4");
  });

  it("상한·빈 이름·겹치는 식별자는 받지 않는다", () => {
    const full = documentOf(...Array.from({ length: CHARACTER_SURFACE_INK_MAX_LAYERS }, (_, index) => layer(`layer:${index}`)));
    expect(CHARACTER_SURFACE_INK_MAX_LAYERS).toBe(32);
    expect(addCharacterSurfaceInkLayer(full, "layer:extra", "하나 더")).toBe(full);
    expect(() => validateCharacterSurfaceInkDocument({ version: 1, layers: [...full.layers, layer("layer:extra")] })).toThrow();
    const document = documentOf(layer("default"));
    expect(addCharacterSurfaceInkLayer(document, "layer:2", "   ")).toBe(document);
    expect(addCharacterSurfaceInkLayer(document, "default", "같은 식별자")).toBe(document);
    expect(addCharacterSurfaceInkLayer(document, " ", "이름")).toBe(document);
  });

  it("이름은 제어 문자와 겹친 공백을 정리하고 40자에서 자른다", () => {
    expect(normalizeCharacterSurfaceInkLayerName("  눈\u0000가\n  주름 ")).toBe("눈 가 주름");
    expect(normalizeCharacterSurfaceInkLayerName(" \u0007 ")).toBeNull();
    expect(Array.from(normalizeCharacterSurfaceInkLayerName("가".repeat(50)) ?? "")).toHaveLength(40);
    const document = documentOf(layer("default", { locked: true }));
    const renamed = renameCharacterSurfaceInkLayer(document, "default", "  얼굴  선 ");
    expect(renamed.layers[0]?.name).toBe("얼굴 선");
    expect(renameCharacterSurfaceInkLayer(renamed, "default", "얼굴 선")).toBe(renamed);
    expect(renameCharacterSurfaceInkLayer(renamed, "default", "")).toBe(renamed);
    expect(renameCharacterSurfaceInkLayer(renamed, "layer:gone", "없음")).toBe(renamed);
  });

  it("보이기·잠그기·불투명도를 바꾸고, 불투명도는 0.01 단위로 맞춘다", () => {
    const document = documentOf(layer("default"));
    const changed = updateCharacterSurfaceInkLayer(document, "default", { visible: false, locked: true, opacity: 0.374 });
    expect(changed.layers[0]).toMatchObject({ visible: false, locked: true, opacity: 0.37 });
    expect(updateCharacterSurfaceInkLayer(changed, "default", { opacity: 1.5 }).layers[0]?.opacity).toBe(1);
    expect(updateCharacterSurfaceInkLayer(changed, "default", { opacity: -2 }).layers[0]?.opacity).toBe(0);
    expect(updateCharacterSurfaceInkLayer(changed, "default", { opacity: Number.NaN })).toBe(changed);
    expect(updateCharacterSurfaceInkLayer(changed, "default", { visible: false, opacity: 0.371 })).toBe(changed);
    // 잠긴 레이어도 잠금을 풀 수 있다.
    expect(updateCharacterSurfaceInkLayer(changed, "default", { locked: false }).layers[0]?.locked).toBe(false);
  });

  it("기본 레이어 자리는 실제로 바뀔 때만 문서에 적는다", () => {
    expect(updateCharacterSurfaceInkLayer(empty, "default", { visible: true, opacity: 1 })).toBe(empty);
    expect(renameCharacterSurfaceInkLayer(empty, "default", "3D 펜선")).toBe(empty);
    const hidden = updateCharacterSurfaceInkLayer(empty, "default", { visible: false });
    expect(hidden.layers).toEqual([{ layerId: "default", name: "3D 펜선", visible: false, locked: false, opacity: 1, blendMode: "normal", strokes: [] }]);
    expect(moveCharacterSurfaceInkLayer(empty, "default", "up")).toBe(empty);
    expect(clearCharacterSurfaceInkLayer(empty, "default")).toBe(empty);
    expect(removeCharacterSurfaceInkLayer(empty, "default", { confirmed: true })).toBe(empty);
  });

  it("한 칸씩 위아래로 옮기고, 끝에서는 그대로 둔다", () => {
    const document = documentOf(layer("a"), layer("b"), layer("c"));
    const up = moveCharacterSurfaceInkLayer(document, "a", "up");
    expect(up.layers.map((item) => item.layerId)).toEqual(["b", "a", "c"]);
    expect(moveCharacterSurfaceInkLayer(document, "c", "down").layers.map((item) => item.layerId)).toEqual(["a", "c", "b"]);
    expect(moveCharacterSurfaceInkLayer(document, "c", "up")).toBe(document);
    expect(moveCharacterSurfaceInkLayer(document, "a", "down")).toBe(document);
    expect(moveCharacterSurfaceInkLayer(document, "gone", "up")).toBe(document);
  });
});

describe("3D 펜선 레이어의 획 편집 거절", () => {
  const document = documentOf(
    layer("default", { strokes: [stroke("a")] }),
    layer("locked", { locked: true, strokes: [stroke("b")] }),
    layer("hidden", { visible: false, strokes: [stroke("c")] }),
    layer("both", { locked: true, visible: false }),
  );

  it("잠긴 레이어와 숨긴 레이어는 획을 받지 않고, 이유를 따로 알려 준다", () => {
    expect(characterSurfaceInkLayerEditBlock(document, "default")).toBeNull();
    expect(characterSurfaceInkLayerEditBlock(document, "locked")).toBe("locked");
    expect(characterSurfaceInkLayerEditBlock(document, "hidden")).toBe("hidden");
    expect(characterSurfaceInkLayerEditBlock(document, "both")).toBe("locked");
    expect(addCharacterSurfaceInkStrokesToLayer(document, "locked", [stroke("new")])).toBe(document);
    expect(addCharacterSurfaceInkStrokesToLayer(document, "hidden", [stroke("new")])).toBe(document);
    expect(addCharacterSurfaceInkStrokesToLayer(document, "gone", [stroke("new")])).toBe(document);
    expect(addCharacterSurfaceInkStrokesToLayer(document, "default", [])).toBe(document);
  });

  it("편집할 수 있는 레이어에는 여러 획을 한 번에 더한다", () => {
    const added = addCharacterSurfaceInkStrokesToLayer(document, "default", [stroke("source"), stroke("mirror")]);
    expect(added.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["a", "source", "mirror"]);
    expect(added.layers[1]).toBe(document.layers[1]);
    expect(validateCharacterSurfaceInkDocument(added)).toEqual(added);
    const first = addCharacterSurfaceInkStrokesToLayer(empty, "default", [stroke("first")]);
    expect(first.layers).toHaveLength(1);
    expect(first.layers[0]).toMatchObject({ layerId: "default", name: "3D 펜선", visible: true, locked: false });
    expect(addCharacterSurfaceInkStrokesToLayer(empty, "layer:2", [stroke("first")])).toBe(empty);
  });

  it("획을 더하지 못하는 이유를 하나로 알려 주고, 문서 검사가 거부할 겹친 식별자는 받지 않는다", () => {
    expect(characterSurfaceInkStrokeAddBlock(document, "default", [stroke("new")])).toBeNull();
    expect(characterSurfaceInkStrokeAddBlock(empty, "default", [stroke("new")])).toBeNull();
    expect(characterSurfaceInkStrokeAddBlock(document, "default", [])).toBeNull();
    expect(characterSurfaceInkStrokeAddBlock(document, "locked", [stroke("new")])).toBe("locked");
    expect(characterSurfaceInkStrokeAddBlock(document, "hidden", [stroke("new")])).toBe("hidden");
    expect(characterSurfaceInkStrokeAddBlock(document, "gone", [stroke("new")])).toBe("missing");
    expect(characterSurfaceInkStrokeAddBlock(empty, "layer:2", [stroke("new")])).toBe("missing");
    // 다른 레이어(잠긴 레이어 포함)에 이미 있는 식별자, 한 번에 더하는 획끼리 겹친 식별자.
    expect(characterSurfaceInkStrokeAddBlock(document, "default", [stroke("b")])).toBe("duplicate-id");
    expect(characterSurfaceInkStrokeAddBlock(document, "default", [stroke("twin"), stroke("twin")])).toBe("duplicate-id");
    expect(addCharacterSurfaceInkStrokesToLayer(document, "default", [stroke("b")])).toBe(document);
    expect(addCharacterSurfaceInkStrokesToLayer(document, "default", [stroke("twin"), stroke("twin")])).toBe(document);
    const many = documentOf(layer("default", { strokes: Array.from({ length: 2_000 }, (_, index) => stroke(`s${index}`)) }));
    expect(characterSurfaceInkStrokeAddBlock(many, "default", [stroke("over")])).toBe("limit");
  });

  it("획 수 · 표면점 수 안전 한도를 넘기면 더하지 않는다", () => {
    const many = documentOf(layer("default", { strokes: Array.from({ length: 2_000 }, (_, index) => stroke(`s${index}`)) }));
    expect(addCharacterSurfaceInkStrokesToLayer(many, "default", [stroke("over")])).toBe(many);
    expect(CHARACTER_SURFACE_INK_MAX_ANCHORS).toBe(100_000);
    const long = (strokeId: string, count: number): CharacterSurfaceInkStroke => ({ ...stroke(strokeId), anchors: Array.from({ length: count }, () => anchor) });
    // 1,000 획 × 100 표면점 = 한도 그대로(문서 검사도 통과하는 크기)라 2 표면점짜리 획 하나도 더 받지 않는다.
    const dense = documentOf(layer("default", { strokes: Array.from({ length: 1_000 }, (_, index) => long(`d${index}`, 100)) }));
    expect(addCharacterSurfaceInkStrokesToLayer(dense, "default", [stroke("over")])).toBe(dense);
    const roomy = documentOf(layer("default", { strokes: Array.from({ length: 999 }, (_, index) => long(`d${index}`, 100)) }));
    expect(addCharacterSurfaceInkStrokesToLayer(roomy, "default", [long("fits", 100)]).layers[0]?.strokes).toHaveLength(1_000);
    expect(addCharacterSurfaceInkStrokesToLayer(roomy, "default", [long("over", 101)])).toBe(roomy);
  });

  it("한 레이어의 획만 비우고, 잠기거나 숨긴 레이어는 비우지 않는다", () => {
    const cleared = clearCharacterSurfaceInkLayer(document, "default");
    expect(cleared.layers[0]?.strokes).toHaveLength(0);
    expect(cleared.layers.slice(1)).toEqual(document.layers.slice(1));
    expect(clearCharacterSurfaceInkLayer(cleared, "default")).toBe(cleared);
    expect(clearCharacterSurfaceInkLayer(document, "locked")).toBe(document);
    expect(clearCharacterSurfaceInkLayer(document, "hidden")).toBe(document);
    expect(clearCharacterSurfaceInkLayer(document, "gone")).toBe(document);
  });

  it("마지막 레이어·잠긴 레이어는 지우지 않고, 획이 있는 레이어는 확인을 받아야 지운다", () => {
    expect(characterSurfaceInkLayerRemoveBlock(document, "default")).toBe("not-empty");
    expect(removeCharacterSurfaceInkLayer(document, "default")).toBe(document);
    const removed = removeCharacterSurfaceInkLayer(document, "default", { confirmed: true });
    expect(removed.layers.map((item) => item.layerId)).toEqual(["locked", "hidden", "both"]);
    expect(characterSurfaceInkLayerRemoveBlock(document, "locked", { confirmed: true })).toBe("locked");
    expect(removeCharacterSurfaceInkLayer(document, "locked", { confirmed: true })).toBe(document);
    expect(characterSurfaceInkLayerRemoveBlock(document, "gone")).toBe("missing");
    // 숨긴 레이어는 그리거나 비울 수 없지만, 확인을 받으면 지울 수는 있다.
    expect(removeCharacterSurfaceInkLayer(document, "hidden", { confirmed: true }).layers.map((item) => item.layerId)).toEqual(["default", "locked", "both"]);
    const last = documentOf(layer("default"));
    expect(characterSurfaceInkLayerRemoveBlock(last, "default", { confirmed: true })).toBe("last");
    expect(removeCharacterSurfaceInkLayer(last, "default", { confirmed: true })).toBe(last);
    const two = documentOf(layer("default"), layer("layer:2"));
    expect(characterSurfaceInkLayerRemoveBlock(two, "layer:2")).toBeNull();
    expect(removeCharacterSurfaceInkLayer(two, "layer:2").layers.map((item) => item.layerId)).toEqual(["default"]);
  });
});
