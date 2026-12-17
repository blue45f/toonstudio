import { describe, expect, it } from "vitest";

import { characterSurfaceInkWidthFactor } from "../../contracts/character-document/character-surface-ink";
import {
  sanitizeCharacterSurfaceInkStyle,
  validateCharacterSurfaceInkDocument,
  type CharacterSurfaceInkStyle,
} from "../../contracts/character-document/character-surface-ink-schema";

import {
  CHARACTER_SURFACE_INK_BRUSH_STYLES,
  applyCharacterSurfaceInkBrushStyle,
  type CharacterSurfaceInkBrushStyleId,
} from "./character-surface-ink-brush-styles";

/** 런타임 기본 스타일과 같은 값에 사용자가 고른 색만 다르다. */
const BASE: CharacterSurfaceInkStyle = Object.freeze({
  color: "#3a1f5c", widthMode: "surface", baseWidth: 0.008, opacity: 1, taperStart: 0.08, taperEnd: 0.12, pressureWidth: 0.65,
  pressureOpacity: 0, smoothing: 0.35, surfaceOffset: 0.0008, cap: "round", join: "round", frontFacesOnly: true,
});

/** 리본이 실제로 읽는 스타일 값. */
const RIBBON_FIELDS = new Set(["baseWidth", "taperStart", "taperEnd", "pressureWidth", "opacity", "color", "colorSource", "surfaceOffset"]);

function styleOf(id: CharacterSurfaceInkBrushStyleId): CharacterSurfaceInkStyle {
  return applyCharacterSurfaceInkBrushStyle(BASE, id);
}

function widthFactor(id: CharacterSurfaceInkBrushStyleId, progress: number, pressure = 0.5): number {
  return characterSurfaceInkWidthFactor(styleOf(id), progress, pressure);
}

describe("3D 펜선 붓 스타일 목록", () => {
  it("주름 · 해칭 · 속눈썹 · 윤곽 보강을 한국어 이름과 번역 키로 고정해 둔다", () => {
    expect(CHARACTER_SURFACE_INK_BRUSH_STYLES.map((entry) => [entry.id, entry.label, entry.labelKey])).toEqual([
      ["wrinkle", "주름", "studio.character.ink.brush.wrinkle"],
      ["hatching", "해칭", "studio.character.ink.brush.hatching"],
      ["eyelash", "속눈썹", "studio.character.ink.brush.eyelash"],
      ["contour", "윤곽 보강", "studio.character.ink.brush.contour"],
    ]);
    expect(Object.isFrozen(CHARACTER_SURFACE_INK_BRUSH_STYLES)).toBe(true);
    for (const entry of CHARACTER_SURFACE_INK_BRUSH_STYLES) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.style)).toBe(true);
      expect(entry.label).not.toMatch(/[Vv][1-9]/u);
    }
  });

  it("리본이 읽는 값만 담고, 사용자가 고른 색은 건드리지 않는다", () => {
    for (const entry of CHARACTER_SURFACE_INK_BRUSH_STYLES) {
      for (const key of Object.keys(entry.style)) expect(RIBBON_FIELDS.has(key)).toBe(true);
      expect(entry.style).not.toHaveProperty("color");
      expect(styleOf(entry.id).color).toBe(BASE.color);
    }
  });

  it("어느 스타일을 골라도 문서 검사를 그대로 통과한다", () => {
    for (const entry of CHARACTER_SURFACE_INK_BRUSH_STYLES) {
      const style = styleOf(entry.id);
      expect(sanitizeCharacterSurfaceInkStyle(style)).toEqual(style);
      const anchor = {
        meshAssetId: "Head/Face", topologyRevision: "rev", primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const,
        localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const,
        skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
      };
      const document = validateCharacterSurfaceInkDocument({
        version: 1,
        layers: [{ layerId: "default", name: "3D 펜선", visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [
          { strokeId: entry.id, meshAssetId: "Head/Face", topologyRevision: "rev", status: "valid", style, anchors: [anchor, { ...anchor, triangleIndex: 1 }] },
        ] }],
      });
      expect(document.layers[0]?.strokes[0]?.style).toEqual(style);
    }
  });

  it("앞서 고른 스타일과 상관없이 같은 모양이 된다", () => {
    const ids = CHARACTER_SURFACE_INK_BRUSH_STYLES.map((entry) => entry.id);
    for (const before of ids) {
      for (const after of ids) {
        expect(applyCharacterSurfaceInkBrushStyle(applyCharacterSurfaceInkBrushStyle(BASE, before), after)).toEqual(styleOf(after));
      }
    }
  });

  it("폭 함수로 본 모양: 속눈썹은 뿌리가 굵고 끝이 가늘며, 주름은 양끝이 가늘다", () => {
    expect(widthFactor("eyelash", 0.05)).toBeGreaterThan(widthFactor("eyelash", 0.95) * 3);
    expect(widthFactor("eyelash", 0.03)).toBeCloseTo(1, 12);
    expect(widthFactor("wrinkle", 0)).toBe(0);
    expect(widthFactor("wrinkle", 1)).toBe(0);
    expect(widthFactor("wrinkle", 0.5)).toBeCloseTo(1, 12);
    expect(widthFactor("wrinkle", 0.1)).toBeLessThan(widthFactor("wrinkle", 0.5));
    expect(widthFactor("wrinkle", 0.5, 0.9)).toBeGreaterThan(widthFactor("wrinkle", 0.5, 0.22) * 2);
  });

  it("해칭은 옅고 가늘며, 윤곽 보강은 가장 굵고 고르게 외곽선 색을 따른다", () => {
    const hatching = styleOf("hatching");
    const contour = styleOf("contour");
    expect(hatching.opacity).toBeLessThan(1);
    expect(hatching.baseWidth).toBeLessThan(BASE.baseWidth);
    expect(Math.max(...CHARACTER_SURFACE_INK_BRUSH_STYLES.map((entry) => styleOf(entry.id).baseWidth))).toBe(contour.baseWidth);
    expect(widthFactor("contour", 0.1)).toBeCloseTo(widthFactor("contour", 0.9), 12);
    expect(widthFactor("contour", 0.5, 0.22) / widthFactor("contour", 0.5, 0.9)).toBeGreaterThanOrEqual(0.7);
    expect(contour.colorSource).toBe("outline");
    for (const id of ["wrinkle", "hatching", "eyelash"] as const) expect(styleOf(id).colorSource).toBe("fixed");
    for (const entry of CHARACTER_SURFACE_INK_BRUSH_STYLES) {
      const style = styleOf(entry.id);
      // 작업대의 굵기 슬라이더(0.002 ~ 0.03) 안에 있어야 고른 뒤에도 슬라이더가 값을 보여 준다.
      expect(style.baseWidth).toBeGreaterThanOrEqual(0.002);
      expect(style.baseWidth).toBeLessThanOrEqual(0.03);
      expect(widthFactor(entry.id, 0.5, 0.22)).toBeGreaterThan(0);
    }
  });
});
