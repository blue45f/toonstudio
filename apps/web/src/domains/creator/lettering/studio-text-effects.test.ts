import { describe, expect, it } from "vitest";

import { validateStudioCrdtSceneElementPayload } from "../live/studio-crdt-scene-schema";
import {
  studioTextFxPatch,
  TEXT_FX_PRESETS,
  textFxResetPatch,
  type TextFxPatch,
} from "./studio-text-effects";

// textFxResetPatch가 빠짐없이 지워야 하는 키들. 글자색(fill)은 글자에 꼭 있어야 해서 지우지 않는다.
const ALL_PATCH_KEYS = [
  "stroke",
  "strokeWidth",
  "fontStyle",
  "shadowColor",
  "shadowBlur",
  "shadowOffsetX",
  "shadowOffsetY",
  "shadowOpacity",
  "fillType",
  "gradientColorStart",
  "gradientColorEnd",
  "gradientDirection",
];

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const FONT_STYLES = new Set(["normal", "bold", "italic", "bold italic"]);
const COLOR_KEYS = new Set(["fill", "stroke", "shadowColor", "gradientColorStart", "gradientColorEnd"]);

// 수치 키별 허용 범위(인스펙터 슬라이더/엔진 한계와 동일).
const NUMERIC_RANGES: Record<string, { min: number; max: number }> = {
  strokeWidth: { min: 0, max: 20 },
  shadowBlur: { min: 0, max: 40 },
  shadowOffsetX: { min: -20, max: 20 },
  shadowOffsetY: { min: -20, max: 20 },
  shadowOpacity: { min: 0, max: 1 },
};

describe("textFxResetPatch", () => {
  it("explicitly lists every patch key with an undefined value", () => {
    const patch = textFxResetPatch();
    expect(Object.keys(patch).sort()).toEqual([...ALL_PATCH_KEYS].sort());
    expect(Object.keys(patch)).toHaveLength(ALL_PATCH_KEYS.length);
    for (const value of Object.values(patch)) expect(value).toBeUndefined();
  });

  it("returns a fresh object each call", () => {
    expect(textFxResetPatch()).not.toBe(textFxResetPatch());
    expect(textFxResetPatch()).toEqual(textFxResetPatch());
  });
});

describe("TEXT_FX_PRESETS", () => {
  const PRESET_KEYS = new Set(["fill", ...ALL_PATCH_KEYS]);

  it("has unique ids and the plain reset preset first", () => {
    const ids = TEXT_FX_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TEXT_FX_PRESETS[0]!.id).toBe("plain");
    expect(TEXT_FX_PRESETS[0]!.label).toBe("기본");
    expect(TEXT_FX_PRESETS[0]!.patch).toEqual(textFxResetPatch());
    expect(TEXT_FX_PRESETS.length).toBeGreaterThanOrEqual(12);
  });

  it("has non-empty labels and tips", () => {
    for (const preset of TEXT_FX_PRESETS) {
      expect(preset.label.trim().length).toBeGreaterThan(0);
      expect(preset.tip.trim().length).toBeGreaterThan(0);
    }
  });

  it("only uses known patch keys with in-range, well-typed values", () => {
    for (const preset of TEXT_FX_PRESETS.slice(1)) {
      const entries = Object.entries(preset.patch) as [keyof TextFxPatch, unknown][];
      expect(entries.length).toBeGreaterThan(0);
      for (const [key, value] of entries) {
        expect(PRESET_KEYS.has(key)).toBe(true);
        if (value === undefined) continue;
        if (key === "fontStyle") {
          expect(FONT_STYLES.has(value as string)).toBe(true);
        } else if (key === "fillType") {
          expect(value === "solid" || value === "gradient").toBe(true);
        } else if (key === "gradientDirection") {
          expect(value === "vertical" || value === "horizontal").toBe(true);
        } else if (COLOR_KEYS.has(key)) {
          expect(typeof value).toBe("string");
          // 색은 유효 #rrggbb/#rgb 헥스여야 한다.
          expect(HEX_RE.test(value as string)).toBe(true);
        } else {
          const range = NUMERIC_RANGES[key];
          expect(range).toBeDefined();
          expect(typeof value).toBe("number");
          expect(value as number).toBeGreaterThanOrEqual(range!.min);
          expect(value as number).toBeLessThanOrEqual(range!.max);
        }
      }
    }
  });

  it("pairs gradient fills with both gradient stop colors", () => {
    for (const preset of TEXT_FX_PRESETS) {
      if (preset.patch.fillType !== "gradient") continue;
      expect(typeof preset.patch.gradientColorStart).toBe("string");
      expect(typeof preset.patch.gradientColorEnd).toBe("string");
      expect(HEX_RE.test(preset.patch.gradientColorStart!)).toBe(true);
      expect(HEX_RE.test(preset.patch.gradientColorEnd!)).toBe(true);
    }
  });
});

describe("글자에 효과 얹기", () => {
  type Styled = TextFxPatch & { fill: string };
  const plain: Styled = { fill: "#16100c" };
  const wear = (style: Styled, preset: TextFxPatch): Styled =>
    Object.fromEntries(Object.entries({ ...style, ...studioTextFxPatch(preset, style) }).filter(([, value]) => value !== undefined)) as Styled;
  const preset = (id: string) => TEXT_FX_PRESETS.find((candidate) => candidate.id === id)!.patch;

  it.each(TEXT_FX_PRESETS.map(({ label, patch }) => [label, patch] as const))("«%s»은 저장할 수 있는 글자를 만든다", (_label, patch) => {
    const props = { text: "쾅", x: 0, y: 0, width: 100, fontSize: 40, rotation: 0, ...wear(plain, patch) };
    expect(() => validateStudioCrdtSceneElementPayload({ version: 1, type: "text", props })).not.toThrow();
  });

  it("«기본»은 효과를 지우고, 작가가 고른 색은 남긴다", () => {
    const neon = wear(plain, preset("neon"));
    expect(wear(neon, {})).toEqual({ fill: neon.fill });
    expect(wear(wear({ fill: "#1144aa" }, preset("metal")), {})).toEqual({ fill: "#1144aa" });
    // 사용자가 효과와 똑같은 색/외곽선을 직접 정했어도 색은 추정해서 바꾸지 않는다.
    expect(wear({ ...wear(plain, preset("neon")) }, {})).toEqual({ fill: neon.fill });
    // 효과 없이 흰색을 고른 글자는 효과에서 온 흰색이 아니다.
    expect(wear({ fill: "#ffffff" }, {})).toEqual({ fill: "#ffffff" });
  });

  it("그라디언트를 고르면 앞선 효과의 외곽선과 그림자가 남지 않는다", () => {
    const neon = wear(plain, preset("neon"));
    expect(wear(neon, preset("sunset"))).toEqual({ fill: neon.fill, ...preset("sunset") });
    expect(wear(wear(neon, preset("sunset")), {})).toEqual({ fill: neon.fill });
  });
});
