import { describe, expect, it } from "vitest";

import {
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkPartScope,
  type CharacterSurfaceInkStroke,
} from "../surface-ink/character-surface-ink";
import { characterPresetInkCovers, mergeCharacterPresetInk, parseCharacterPartPresetInk } from "./character-part-preset-ink";

const style = {
  color: "#111111", widthMode: "surface" as const, baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0,
  pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round" as const, join: "round" as const, frontFacesOnly: true,
};

function stroke(strokeId: string, partScope?: CharacterSurfaceInkPartScope): CharacterSurfaceInkStroke {
  const anchor = {
    meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 1,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
  };
  return { strokeId, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid", style,
    anchors: [anchor, { ...anchor, triangleIndex: 2 }], ...(partScope ? { partScope } : {}) };
}

function document(layers: readonly { readonly id: string; readonly locked?: boolean; readonly strokes: readonly CharacterSurfaceInkStroke[] }[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers: layers.map((layer) => ({
    layerId: layer.id, name: layer.id, visible: true, locked: layer.locked ?? false, opacity: 1, blendMode: "normal", strokes: layer.strokes,
  })) });
}

const eyes: CharacterSurfaceInkPartScope = { kind: "face", region: "eyes", side: "left" };
const crease: CharacterSurfaceInkPartScope = { kind: "face", region: "eye-creases", side: "right" };
const mouth: CharacterSurfaceInkPartScope = { kind: "face", region: "mouth" };
const parts = ["face:eyes", "face:eye-creases", "face:brows"];

describe("프리셋 펜선 블록", () => {
  const current = document([
    { id: "default", strokes: [stroke("mine-eye", eyes), stroke("mine-mouth", mouth), stroke("legacy-unscoped")] },
    { id: "locked", locked: true, strokes: [stroke("locked-crease", crease)] },
  ]);
  const incoming = [stroke("preset:0", eyes), stroke("preset:1", crease)];

  it("「프리셋 펜선 사용(기존 교체)」은 그 파츠의 내 펜선만 지우고 프리셋 펜선을 넣는다", () => {
    const result = mergeCharacterPresetInk(current, incoming, parts, "replace");
    const ids = result.document.layers.flatMap((layer) => layer.strokes.map((item) => item.strokeId));
    // 다른 파츠(입) · 범위 없는 예전 획 · 잠긴 레이어의 획은 남는다.
    expect(ids).toEqual(["mine-mouth", "legacy-unscoped", "preset:0", "preset:1", "locked-crease"]);
    expect(result).toMatchObject({ removed: 1, added: 2 });
    expect(validateCharacterSurfaceInkDocument(result.document)).toEqual(result.document);
  });

  it("「내 펜선 유지」는 문서를 그대로, 「둘 다」는 내 펜선 위에 더한다", () => {
    const keep = mergeCharacterPresetInk(current, incoming, parts, "keep");
    expect(keep.document).toBe(current);
    expect(keep).toMatchObject({ removed: 0, added: 0 });
    const both = mergeCharacterPresetInk(current, incoming, parts, "both");
    expect(both.document.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["mine-eye", "mine-mouth", "legacy-unscoped", "preset:0", "preset:1"]);
    expect(both).toMatchObject({ removed: 0, added: 2 });
  });

  it("액세서리 파츠는 인스턴스와 상관없이 덮고, 범위가 없으면 덮지 않는다", () => {
    expect(characterPresetInkCovers(new Set(["accessory:*"]), { kind: "accessory", instanceId: "prop:ribbon" })).toBe(true);
    expect(characterPresetInkCovers(new Set(["face:eyes"]), undefined)).toBe(false);
    expect(characterPresetInkCovers(new Set(["face:eyes"]), { kind: "face", region: "eyes", side: "right" })).toBe(true);
  });

  it("형식이 틀린 블록은 거부한다", () => {
    const valid = {
      parts: ["face:eyes"],
      strokes: [{ partScope: eyes, style, mesh: { path: "Head/Face", topology: "conn:10:30:abc" }, anchors: [[1, 0.2, 0.3, 0.5, 1], [2, 0.1, 0.1, 0.5, 1]], canonical: [[0.1, 1.2], [0.2, 1.3]] }],
    };
    expect(parseCharacterPartPresetInk(valid).strokes[0]?.canonical).toEqual([[0.1, 1.2], [0.2, 1.3]]);
    const broken = [
      { ...valid, strokes: [{ ...valid.strokes[0], partScope: { kind: "face", region: "chin" } }] },
      { ...valid, strokes: [{ ...valid.strokes[0], anchors: [[1, 0.8, 0.8, 0.5, 1], [2, 0, 0, 0.5, 1]] }] },
      { ...valid, strokes: [{ ...valid.strokes[0], anchors: [[1, 0.2, 0.3, 0.5, 1]] }] },
      { ...valid, strokes: [{ ...valid.strokes[0], canonical: [[0.1, 1.2]] }] },
      { ...valid, strokes: [{ ...valid.strokes[0], mesh: { path: "", topology: "x" } }] },
      { ...valid, parts: "face:eyes" },
      { ...valid, strokes: Array.from({ length: 241 }, () => valid.strokes[0]) },
    ];
    for (const value of broken) expect(() => parseCharacterPartPresetInk(value)).toThrow();
  });
});
