import { describe, expect, it } from "vitest";

import {
  CHARACTER_SURFACE_INK_PAIR_ID_PATTERN,
  characterSurfaceInkPairIssue,
  isCharacterSurfaceInkPairId,
  sanitizeCharacterSurfaceInkStyle,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkLayer,
  type CharacterSurfaceInkStroke,
  type CharacterSurfaceInkStyle,
} from "./character-surface-ink-schema";

const anchor = {
  meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 0,
  barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
  skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
};
const style: CharacterSurfaceInkStyle = {
  color: "#111111", widthMode: "surface", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true,
};

function stroke(strokeId: string, extra: Record<string, unknown> = {}): CharacterSurfaceInkStroke {
  const base: CharacterSurfaceInkStroke = {
    strokeId, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid", style,
    anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
  };
  // 저장 데이터에는 형식이 틀린 값이 섞일 수 있어 일부러 넓은 값을 넣는다(시험 전용 변환).
  return { ...base, ...extra } as unknown as CharacterSurfaceInkStroke;
}

function layer(layerId: string, strokes: readonly CharacterSurfaceInkStroke[]): CharacterSurfaceInkLayer {
  return { layerId, name: layerId === "default" ? "3D 펜선" : layerId, visible: true, locked: false, opacity: 1, blendMode: "normal", strokes };
}

function documentOf(...layers: readonly CharacterSurfaceInkLayer[]): CharacterSurfaceInkDocument {
  return { version: 1, layers };
}

describe("3D 펜선 문서 계약 — 색 출처·대칭 짝·식별자", () => {
  it("직접 검증한 불변 레이어만 다시 쓰고 겉만 동결된 입력은 매번 확인한다", () => {
    const mutable = { ...anchor, skinWeights: [1, 0, 0, 0] as [number, number, number, number] };
    const raw = Object.freeze(documentOf(layer("ink", [stroke("line", { anchors: [mutable, anchor] })])));
    Object.freeze(raw.layers);
    const first = validateCharacterSurfaceInkDocument(raw);
    const second = validateCharacterSurfaceInkDocument(first);
    expect(second).not.toBe(first);
    expect(second.layers).toBe(first.layers);
    expect(second.layers).not.toBe(raw.layers);
    const saved = first.layers[0].strokes[0].anchors[0];
    expect(Object.isFrozen(saved.skinWeights)).toBe(true);
    mutable.skinWeights[0] = -1;
    expect(saved.skinWeights[0]).toBe(1);
    expect(() => validateCharacterSurfaceInkDocument(raw)).toThrow("표면점");
    expect(() => validateCharacterSurfaceInkDocument({ ...first, layers: [...first.layers, ...first.layers] })).toThrow("식별자");
    const reopened: CharacterSurfaceInkDocument = JSON.parse(JSON.stringify(first));
    expect(validateCharacterSurfaceInkDocument(reopened).layers).not.toBe(first.layers);
  });

  it("원본 부가 객체가 남은 레이어와 빠진 좌표는 검증을 건너뛰지 않는다", () => {
    const raw = documentOf(layer("ink", [stroke("line", { metadata: { note: "memo" } })]));
    const first = validateCharacterSurfaceInkDocument(raw);
    expect(validateCharacterSurfaceInkDocument(first).layers).not.toBe(first.layers);
    const sparse = { ...anchor, localNormal: Array<number>(3) };
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("ink", [
      stroke("line", { anchors: [anchor, sparse] }),
    ])))).toThrow("표면점");
  });

  it("새 필드가 없는 예전 문서(기본 레이어 하나)는 그대로 읽힌다", () => {
    const legacy = documentOf(layer("default", [stroke("s1"), stroke("s2")]));
    const validated = validateCharacterSurfaceInkDocument(legacy);
    expect(validated).toEqual(legacy);
    for (const item of validated.layers[0]?.strokes ?? []) {
      expect(item).not.toHaveProperty("pairId");
      expect(item.style).not.toHaveProperty("colorSource");
    }
    expect(validateCharacterSurfaceInkDocument(validated)).toEqual(validated);
  });

  it("색 출처는 fixed·outline 만 남기고, 잘못된 값은 버리며 color 는 그대로 둔다", () => {
    const outline = sanitizeCharacterSurfaceInkStyle({ ...style, colorSource: "outline" });
    expect(outline).toEqual({ ...style, colorSource: "outline" });
    expect(Object.isFrozen(outline)).toBe(true);
    expect(sanitizeCharacterSurfaceInkStyle({ ...style, colorSource: "fixed" }).colorSource).toBe("fixed");
    expect(sanitizeCharacterSurfaceInkStyle(style)).not.toHaveProperty("colorSource");
    for (const invalid of ["rainbow", 3, null, "", "OUTLINE"]) {
      const sanitized = sanitizeCharacterSurfaceInkStyle({ ...style, colorSource: invalid } as unknown as CharacterSurfaceInkStyle);
      expect(sanitized).not.toHaveProperty("colorSource");
      expect(sanitized.color).toBe("#111111");
    }
    const validated = validateCharacterSurfaceInkDocument(documentOf(layer("default", [
      stroke("s1", { style: { ...style, colorSource: "outline" } }),
      stroke("s2", { style: { ...style, colorSource: "neon" } }),
    ])));
    expect(validated.layers[0]?.strokes[0]?.style.colorSource).toBe("outline");
    expect(validated.layers[0]?.strokes[1]?.style).not.toHaveProperty("colorSource");
    expect(validated.layers[0]?.strokes[1]?.style).toEqual(style);
  });

  it("대칭 짝 식별자는 정해진 형식만 받는다", () => {
    expect(CHARACTER_SURFACE_INK_PAIR_ID_PATTERN.test("ink:pair-1")).toBe(true);
    for (const valid of ["a", "ink:0b9f", "preset-ink:ab12cd34:pair:0", "A.b_c-d", "x".repeat(128)]) {
      expect(isCharacterSurfaceInkPairId(valid)).toBe(true);
    }
    for (const invalid of ["", " ", ":lead", "-lead", "has space", "x".repeat(129), "한글", 7, null, undefined, {}]) {
      expect(isCharacterSurfaceInkPairId(invalid)).toBe(false);
    }
  });

  it("올바른 짝은 남기고, 형식이 틀린 짝은 획을 지우지 않고 짝만 버린다", () => {
    const validated = validateCharacterSurfaceInkDocument(documentOf(layer("default", [
      stroke("s1", { pairId: "pair:a" }),
      stroke("s2", { pairId: "pair:a" }),
      stroke("s3", { pairId: "bad pair" }),
      stroke("s4", { pairId: 12 }),
    ])));
    const strokes = validated.layers[0]?.strokes ?? [];
    expect(strokes.map((item) => item.pairId)).toEqual(["pair:a", "pair:a", undefined, undefined]);
    expect(strokes[2]).not.toHaveProperty("pairId");
    expect(strokes[3]).not.toHaveProperty("pairId");
    expect(strokes).toHaveLength(4);
    expect(validateCharacterSurfaceInkDocument(validated)).toEqual(validated);
  });

  it("짝 하나에 획이 셋 이상이면 그 짝의 모든 획에서 짝을 버린다(레이어를 넘어서도 센다)", () => {
    const crowded = documentOf(
      layer("default", [stroke("s1", { pairId: "pair:x" }), stroke("s2", { pairId: "pair:x" }), stroke("s3", { pairId: "pair:y" })]),
      layer("layer:2", [stroke("s4", { pairId: "pair:x" }), stroke("s5", { pairId: "pair:y" })]),
    );
    expect(characterSurfaceInkPairIssue(crowded)).toEqual(expect.any(String));
    const validated = validateCharacterSurfaceInkDocument(crowded);
    const pairs = validated.layers.flatMap((item) => item.strokes.map((entry) => [entry.strokeId, entry.pairId]));
    expect(pairs).toEqual([["s1", undefined], ["s2", undefined], ["s3", "pair:y"], ["s4", undefined], ["s5", "pair:y"]]);
    expect(validated.layers.flatMap((item) => item.strokes)).toHaveLength(5);
    expect(characterSurfaceInkPairIssue(validated)).toBeNull();
    expect(Object.isFrozen(validated.layers[0]?.strokes[0])).toBe(true);
  });

  it("짝 문제를 따로 물으면 짝이 두 획 이하일 때 null 을 준다", () => {
    expect(characterSurfaceInkPairIssue(documentOf())).toBeNull();
    expect(characterSurfaceInkPairIssue(documentOf(layer("default", [stroke("s1", { pairId: "p" }), stroke("s2", { pairId: "p" }), stroke("s3")])))).toBeNull();
  });

  it("레이어나 획 식별자가 겹치면 손상된 문서로 보고 읽지 않는다", () => {
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("default", []), layer("default", []))))
      .toThrow("3D 펜선 레이어 식별자가 겹쳐요.");
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("default", [stroke("s1"), stroke("s1")]))))
      .toThrow("3D 펜선 획 식별자가 겹쳐요.");
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("default", [stroke("s1")]), layer("layer:2", [stroke("s1")]))))
      .toThrow("3D 펜선 획 식별자가 겹쳐요.");
  });

  it("다른 검사는 예전과 같다 — 형식이 틀린 획은 여전히 거절한다", () => {
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("default", [stroke("s1", { anchors: [anchor] })]))))
      .toThrow("3D 펜선 획이 올바르지 않아요.");
    expect(() => validateCharacterSurfaceInkDocument(documentOf(layer("default", [stroke("s1", { style: { ...style, baseWidth: 0 } })]))))
      .toThrow("3D 펜선 획이 올바르지 않아요.");
  });
});
