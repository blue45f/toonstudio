import { describe, expect, it } from "vitest";

import { STUDIO_POSTERIZE_MAX_LEVELS } from "./filter-primitives";
import { STUDIO_LOOKS } from "../workspace/looks";

import { studioLookPatchAtStrength } from "./studio-look-strength";
import { STUDIO_LOOK_STRENGTH_I18N_EN, STUDIO_LOOK_STRENGTH_I18N_KO } from "./studio-look-strength-i18n";

const AMOUNT_KEYS = {
  glow: "strength",
  halftone: "strength",
  grain: "amount",
  inkWash: "strength",
  light: "intensity",
  photoFilter: "density",
  sketch: "strength",
  stylize: "strength",
} as const;

describe("원클릭 룩 강도(퀵 필터 강도)", () => {
  it("강도 1 은 룩 그대로, 0 은 빈 패치다", () => {
    for (const look of STUDIO_LOOKS) {
      expect(studioLookPatchAtStrength(look.patch, 1)).toBe(look.patch);
      expect(studioLookPatchAtStrength(look.patch, 0)).toEqual({});
    }
  });

  it("모든 룩에서 50% 는 각 필드를 중립값 쪽으로 반만 옮기고, 세기가 없는 필드는 그대로 둔다", () => {
    for (const look of STUDIO_LOOKS) {
      const half = studioLookPatchAtStrength(look.patch, 0.5);
      const source = look.patch;
      for (const key of ["brightness", "contrast", "saturation", "hue", "temperature"] as const) {
        if (typeof source[key] === "number") expect(half[key]).toBeCloseTo(source[key]! / 2, 3);
      }
      for (const [field, amountKey] of Object.entries(AMOUNT_KEYS)) {
        const before = (source as Record<string, Record<string, number> | undefined>)[field];
        const after = (half as Record<string, Record<string, number> | undefined>)[field];
        if (before) expect(after?.[amountKey]).toBeCloseTo(before[amountKey]! / 2, 3);
      }
      if (source.curve) {
        source.curve.forEach((point, index) => {
          expect(half.curve?.[index]?.y).toBeCloseTo(point.x + (point.y - point.x) / 2, 3);
        });
      }
      if (typeof source.posterize === "number") {
        expect(half.posterize).toBeGreaterThanOrEqual(source.posterize);
        expect(half.posterize).toBeLessThanOrEqual(STUDIO_POSTERIZE_MAX_LEVELS);
      }
      if (source.grayscale) {
        expect(half.grayscale).toBeUndefined();
        expect(half.vibrance?.saturation).toBeCloseTo((source.vibrance?.saturation ?? 0) / 2 - 50, 3);
      }
      for (const key of ["sepia", "lineart", "gradientMap"] as const) {
        expect(half[key]).toEqual(source[key]);
      }
    }
  });

  it("클래식 만화 룩을 30% 로 낮추면 대비·망점·입자가 줄고 흑백은 채도 −30 이 된다", () => {
    const look = STUDIO_LOOKS.find((entry) => entry.id === "classic-manga")!;
    expect(studioLookPatchAtStrength(look.patch, 0.3)).toEqual({
      contrast: 6.6,
      halftone: { dotSize: 4, angle: 45, mode: "mono", strength: 25.5 },
      grain: { type: "film", amount: 5.4, size: 1, seed: 7 },
      vibrance: { vibrance: 0, saturation: -30 },
    });
  });

  it("문구는 한국어·영어 키가 같다", () => {
    expect(Object.keys(STUDIO_LOOK_STRENGTH_I18N_EN).sort()).toEqual(Object.keys(STUDIO_LOOK_STRENGTH_I18N_KO).sort());
  });
});
