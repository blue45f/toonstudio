import { describe, expect, it } from "vitest";

import { validateCharacterSurfaceInkDocument, type CharacterSurfaceInkDocument } from "./character-surface-ink";
import { characterInkPartKey, sanitizeCharacterSurfaceInkPartScope } from "./character-surface-ink-part-scope";

const anchor = {
  meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 0,
  barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
  skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
};
const style = {
  color: "#111111", widthMode: "surface" as const, baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round" as const, join: "round" as const, frontFacesOnly: true,
};

function document(partScope?: unknown): CharacterSurfaceInkDocument {
  const stroke = { strokeId: "s1", meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid" as const, style, anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] as const }] };
  return { version: 1, layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [partScope === undefined ? stroke : { ...stroke, partScope } as typeof stroke] }] };
}

describe("3D 펜선 파츠 범위 계약", () => {
  it("범위 종류마다 파츠 키를 만든다(좌우는 키에 넣지 않는다)", () => {
    expect(characterInkPartKey({ kind: "face", region: "eyes", side: "left" })).toBe("face:eyes");
    expect(characterInkPartKey({ kind: "face", region: "eye-creases" })).toBe("face:eye-creases");
    expect(characterInkPartKey({ kind: "hair" })).toBe("hair");
    expect(characterInkPartKey({ kind: "garment", slot: "top" })).toBe("garment:top");
    expect(characterInkPartKey({ kind: "accessory", instanceId: "prop:glasses" })).toBe("accessory:prop:glasses");
    expect(characterInkPartKey({ kind: "body" })).toBe("body");
  });

  it("형식이 맞는 범위만 읽고, 좌우가 없는 영역의 side 는 버린다", () => {
    expect(sanitizeCharacterSurfaceInkPartScope({ kind: "face", region: "brows", side: "right" })).toEqual({ kind: "face", region: "brows", side: "right" });
    expect(sanitizeCharacterSurfaceInkPartScope({ kind: "face", region: "nose", side: "left" })).toEqual({ kind: "face", region: "nose" });
    expect(sanitizeCharacterSurfaceInkPartScope({ kind: "garment", slot: "shoes" })).toEqual({ kind: "garment", slot: "shoes" });
    for (const invalid of [null, "face", { kind: "face", region: "chin" }, { kind: "garment", slot: "hat" },
      { kind: "accessory", instanceId: " " }, { kind: "accessory", instanceId: "x".repeat(200) }, { kind: "tail" }]) {
      expect(sanitizeCharacterSurfaceInkPartScope(invalid)).toBeUndefined();
    }
  });

  it("범위가 없는 예전 획은 그대로 읽히고, 잘못된 범위는 범위 없음으로 읽는다", () => {
    const legacy = validateCharacterSurfaceInkDocument(document());
    expect(legacy.layers[0]?.strokes[0]).not.toHaveProperty("partScope");
    const scoped = validateCharacterSurfaceInkDocument(document({ kind: "face", region: "eyes", side: "left" }));
    expect(scoped.layers[0]?.strokes[0]?.partScope).toEqual({ kind: "face", region: "eyes", side: "left" });
    const broken = validateCharacterSurfaceInkDocument(document({ kind: "face", region: "teeth" }));
    expect(broken.layers[0]?.strokes[0]).not.toHaveProperty("partScope");
    expect(broken.layers[0]?.strokes[0]?.anchors).toHaveLength(2);
  });
});
