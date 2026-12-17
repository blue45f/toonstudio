import { describe, expect, it } from "vitest";

import {
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkDocument,
  type CharacterSurfaceInkPartScope,
  type CharacterSurfaceInkStroke,
} from "../surface-ink/character-surface-ink";
import { createEmptyCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";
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

function document(layers: readonly {
  readonly id: string; readonly locked?: boolean; readonly visible?: boolean; readonly strokes: readonly CharacterSurfaceInkStroke[];
}[]): CharacterSurfaceInkDocument {
  return validateCharacterSurfaceInkDocument({ version: 1, layers: layers.map((layer) => ({
    layerId: layer.id, name: layer.id, visible: layer.visible ?? true, locked: layer.locked ?? false, opacity: 1, blendMode: "normal", strokes: layer.strokes,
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

  it("더할 레이어가 잠겼거나 숨겨졌으면 교체도 하지 않고 문서를 그대로 두며 그 까닭을 돌려준다", () => {
    const lockedDefault = document([{ id: "default", locked: true, strokes: [stroke("mine-eye", eyes)] }, { id: "open", strokes: [stroke("open-eye", eyes)] }]);
    for (const choice of ["replace", "both"] as const) {
      const result = mergeCharacterPresetInk(lockedDefault, incoming, parts, choice);
      expect(result).toMatchObject({ removed: 0, added: 0, blocked: "locked" });
      expect(result.document).toBe(lockedDefault);
    }
    const hiddenDefault = document([{ id: "default", visible: false, strokes: [] }, { id: "open", strokes: [stroke("open-eye", eyes)] }]);
    const hidden = mergeCharacterPresetInk(hiddenDefault, incoming, parts, "replace");
    expect(hidden).toMatchObject({ removed: 0, added: 0, blocked: "hidden" });
    expect(hidden.document).toBe(hiddenDefault);
    expect(mergeCharacterPresetInk(current, incoming, parts, "both").blocked).toBeNull();
  });

  it("교체는 숨긴 레이어의 획을 지우지 않는다(보이지 않는 획을 지우지 않게)", () => {
    const withHidden = document([
      { id: "default", strokes: [stroke("mine-eye", eyes)] },
      { id: "hidden", visible: false, strokes: [stroke("hidden-crease", crease)] },
    ]);
    const result = mergeCharacterPresetInk(withHidden, incoming, parts, "replace");
    expect(result).toMatchObject({ removed: 1, added: 2, blocked: null });
    expect(result.document.layers[0]?.strokes.map((item) => item.strokeId)).toEqual(["preset:0", "preset:1"]);
    expect(result.document.layers[1]).toBe(withHidden.layers[1]);
  });

  it("고른 레이어에 더하고, 기본 레이어가 없으면 맨 위 레이어에 더하며 레이어를 새로 만들지 않는다", () => {
    const layered = document([{ id: "default", strokes: [] }, { id: "layer:2", strokes: [] }]);
    const chosen = mergeCharacterPresetInk(layered, incoming, parts, "both", { layerId: "layer:2" });
    expect(chosen.document.layers.map((layer) => layer.strokes.length)).toEqual([0, 2]);
    const noDefault = document([{ id: "layer:a", strokes: [] }, { id: "layer:b", strokes: [] }]);
    const fallback = mergeCharacterPresetInk(noDefault, incoming, parts, "both");
    expect(fallback.document.layers.map((layer) => layer.layerId)).toEqual(["layer:a", "layer:b"]);
    expect(fallback.document.layers[1]?.strokes.map((item) => item.strokeId)).toEqual(["preset:0", "preset:1"]);
    // 빈 문서에는 그리기와 같은 기본 레이어를 적는다.
    const fresh = mergeCharacterPresetInk(createEmptyCharacterSurfaceInkDocument(), incoming, parts, "both");
    expect(fresh.document.layers).toMatchObject([{ layerId: "default", name: "3D 펜선", visible: true, locked: false }]);
    expect(validateCharacterSurfaceInkDocument(fresh.document)).toEqual(fresh.document);
  });

  it("획 수 안전 한도는 교체로 지운 뒤에 보고, 넘기면 아무것도 바꾸지 않는다", () => {
    const strokes = [...Array.from({ length: 1_998 }, (_, index) => stroke(`s${index}`)), stroke("mine-eye", eyes), stroke("mine-crease", crease)];
    const full = document([{ id: "default", strokes }]);
    const both = mergeCharacterPresetInk(full, incoming, parts, "both");
    expect(both).toMatchObject({ removed: 0, added: 0, blocked: "limit" });
    expect(both.document).toBe(full);
    const replace = mergeCharacterPresetInk(full, incoming, parts, "replace");
    expect(replace).toMatchObject({ removed: 2, added: 2, blocked: null });
    expect(replace.document.layers[0]?.strokes).toHaveLength(2_000);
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

  it("색 출처는 문서 검증과 같은 방식으로 정리하고, 틀린 값 때문에 블록을 거부하지 않는다", () => {
    const base = { partScope: eyes, mesh: { path: "Head/Face", topology: "conn:10:30:abc" }, anchors: [[1, 0.2, 0.3, 0.5, 1], [2, 0.1, 0.1, 0.5, 1]] };
    const parsed = parseCharacterPartPresetInk({ parts: ["face:eyes"], strokes: [
      { ...base, style: { ...style, colorSource: "outline" } },
      { ...base, style: { ...style, colorSource: "neon" } },
      { ...base, style },
    ] });
    expect(parsed.strokes[0]?.style.colorSource).toBe("outline");
    expect(parsed.strokes[1]?.style).not.toHaveProperty("colorSource");
    expect(parsed.strokes[1]?.style).toEqual(style);
    expect(parsed.strokes[2]?.style).not.toHaveProperty("colorSource");
    expect(Object.isFrozen(parsed.strokes[0]?.style)).toBe(true);
  });

  it("대칭 짝은 형식이 맞고 두 획 이하일 때만 남긴다", () => {
    const base = { partScope: eyes, style, mesh: { path: "Head/Face", topology: "conn:10:30:abc" }, anchors: [[1, 0.2, 0.3, 0.5, 1], [2, 0.1, 0.1, 0.5, 1]] };
    const parsed = parseCharacterPartPresetInk({ parts: ["face:eyes"], strokes: [
      { ...base, pairId: "pair:a" }, { ...base, pairId: "pair:a" },
      { ...base, pairId: "pair:b" }, { ...base, pairId: "pair:b" }, { ...base, pairId: "pair:b" },
      { ...base, pairId: "not valid" }, { ...base, pairId: 4 }, base,
    ] });
    expect(parsed.strokes.map((item) => item.pairId)).toEqual(["pair:a", "pair:a", undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(parsed.strokes[2]).not.toHaveProperty("pairId");
    expect(parsed.strokes[7]).not.toHaveProperty("pairId");
  });
});
