/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { converter, interpolate, parse, wcagContrast, type Color } from "culori";
import { describe, expect, it } from "vitest";

import { DEFAULT_APPEARANCE, THEME_IDS, THEME_PRESETS, getThemePreset, normalizeAppearance, parseAppearance, resolveDesignTheme } from "./theme-presets";

const toOklch = converter("oklch");

function requireColor(value: string): Color {
  const parsed = parse(value);
  if (!parsed) throw new Error(`색상 파싱 실패: ${value}`);
  return parsed;
}

function mixColor(base: Color, other: Color, ratio: number, space: "rgb" | "oklch"): Color {
  return interpolate([base, other], space)(ratio);
}

const bootstrap = readFileSync(new URL("../../../public/bootstrap-theme.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../../app/styles/design-themes.css", import.meta.url), "utf8");

function resolvePaletteTokens(raw: ReadonlyMap<string, string>): Record<string, string> {
  const resolve = (name: string, trail: readonly string[] = []): string => {
    if (trail.includes(name)) throw new Error(`팔레트 변수 순환: ${[...trail, name].join(" → ")}`);
    const value = raw.get(name);
    if (!value?.trim()) throw new Error(`필수 팔레트 변수 누락: ${name}`);
    const resolved = value.replace(/var\((--[\w-]+)\)/gu, (_, target: string) => resolve(target, [...trail, name]));
    if (resolved.includes("var(")) throw new Error(`해석하지 못한 팔레트 별칭: ${name}`);
    return resolved;
  };
  return Object.fromEntries([...raw.keys()].filter((name) => name.startsWith("--color-"))
    .map((name) => [name.slice("--color-".length), resolve(name)]));
}

function paletteTokens(themeId: string): Record<string, string> {
  const marker = `[data-appearance-preview="${themeId}"]`;
  const raw = new Map<string, string>();
  const source = css.replace(/\/\*[\s\S]*?\*\//gu, "");
  for (const [, selector, declarations] of source.matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
    if (!selector.includes(marker)) continue;
    for (const [, name, value] of declarations.matchAll(/(--(?:color|ui-palette)-[\w-]+):\s*([^;]+);/gu)) {
      raw.set(name, value.trim());
    }
  }
  if (!raw.size) throw new Error(`검증할 미리보기 팔레트가 없습니다: ${themeId}`);
  return resolvePaletteTokens(raw);
}

function bootstrapFromStorage(serialized: string | null, pathname: string, dark: boolean, blocked = false, contrast = false) {
  const attributes: Record<string, string> = {};
  runInNewContext(bootstrap, {
    localStorage: { getItem: () => { if (blocked) throw new Error("blocked"); return serialized; } },
    location: { pathname }, window: { matchMedia: (query: string) => ({ matches: query.includes("color-scheme") ? dark : contrast }) },
    document: {
      documentElement: { setAttribute: (key: string, value: string) => { attributes[key] = value; }, style: {} },
      querySelector: (selector: string) => selector === 'meta[name="theme-color"]'
        ? { setAttribute: (_key: string, value: string) => { attributes["theme-color"] = value; } }
        : null,
    },
  });
  return attributes;
}

function bootstrapResult(state: unknown, pathname: string, dark: boolean, blocked = false, contrast = false) {
  return bootstrapFromStorage(JSON.stringify({ state }), pathname, dark, blocked, contrast);
}

describe("appearance preferences and first paint", () => {
  it("첫 방문은 다크 잉크(dark)이고 스튜디오는 사이트 테마를 상속한다", () => {
    expect(DEFAULT_APPEARANCE).toEqual({ preference: "dark", studioPreference: "inherit" });
    expect(html.match(/<meta name="theme-color"[^>]*>/gu)).toEqual([
      `<meta name="theme-color" content="${getThemePreset("dark").chrome}" />`,
    ]);
  });
  it.each([null, "not-json", "{}", '{"state":null}', '{"state":false}', '{"state":{"preference":"invalid"}}'])(
    "저장값 %s가 없거나 손상되어도 첫 화면과 런타임 모두 다크 잉크를 표시한다",
    (serialized) => {
      expect(parseAppearance(serialized)).toEqual({ preference: "dark", studioPreference: "inherit" });
      for (const [pathname, scope, source] of [["/", "site", "manual"], ["/studio/draft/guest", "studio", "inherit"]]) {
        for (const systemDark of [false, true]) {
          expect(bootstrapFromStorage(serialized, pathname, systemDark)).toMatchObject({
            "data-design-theme": "dark",
            "data-theme": "dark",
            "data-theme-scope": scope,
            "data-theme-source": source,
            "theme-color": getThemePreset("dark").chrome,
          });
        }
      }
    },
  );
  it.each(["dark", "light"] as const)("기존 %s 저장값을 첫 화면과 런타임에서 보존한다", (theme) => {
    const serialized = JSON.stringify({ state: { theme } });
    expect(parseAppearance(serialized).preference).toBe(theme);
    expect(bootstrapFromStorage(serialized, "/studio", true)["data-design-theme"]).toBe(theme);
  });
  it.each(["light", "dark", "starlight", "contrast", "blossom"] as const)("명시적으로 저장한 %s 선택을 첫 화면에서도 보존한다", (preference) => {
    const serialized = JSON.stringify({ state: { preference, studioPreference: "inherit" } });
    const boot = bootstrapFromStorage(serialized, "/", true);
    expect(boot["data-design-theme"]).toBe(preference);
    expect(boot["theme-color"]).toBe(getThemePreset(preference).chrome);
  });
  it("ships three signature themes alongside the classic and accessibility palettes", () => {
    expect(THEME_IDS).toHaveLength(9);
    expect(THEME_PRESETS.filter((preset) => preset.group === "signature").map((preset) => preset.id)).toEqual(["aurora", "blossom", "starlight"]);
    expect(THEME_PRESETS.filter((preset) => preset.group === "accessibility").map((preset) => preset.id)).toEqual(["contrast"]);
  });
  it.each([null, undefined, false, 7, "sepia", [], {}])("normalizes untrusted values %s", (value) => {
    expect(normalizeAppearance(value)).toEqual(DEFAULT_APPEARANCE);
  });
  it("migrates dark/light without accepting arbitrary CSS or actions", () => {
    expect(normalizeAppearance({ theme: "light", studioPreference: "url(evil)", setTheme: "bad" })).toEqual({ preference: "light", studioPreference: "inherit" });
    expect(parseAppearance("not-json")).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearance('{"state":null}')).toEqual(DEFAULT_APPEARANCE);
  });
  it.each([...THEME_IDS, "system"] as const)("keeps bootstrap and runtime in parity for %s", (preference) => {
    for (const studioPreference of ["inherit", ...THEME_IDS, "system"] as const) {
      for (const dark of [false, true]) {
        for (const scope of ["site", "studio"] as const) {
          const state = { preference, studioPreference };
          const resolved = resolveDesignTheme(state, scope, dark);
          const boot = bootstrapResult(state, scope === "studio" ? "/studio/project/123" : "/settings", dark);
          expect(boot["data-design-theme"]).toBe(resolved);
          expect(boot["data-theme"]).toBe(getThemePreset(resolved).mode);
        }
      }
    }
  });
  it("does not mistake look-alike routes for Studio", () => {
    expect(bootstrapResult({ preference: "light", studioPreference: "midnight" }, "/studio-guide", true)["data-design-theme"]).toBe("light");
  });
  it("boots safely with unavailable storage", () => {
    expect(bootstrapResult(null, "/studio", true, true)["data-design-theme"]).toBe("dark");
  });
  it("lets system appearance prioritize OS high contrast at first paint and runtime", () => {
    const state = { preference: "system", studioPreference: "inherit" } as const;
    expect(resolveDesignTheme(state, "site", false, true)).toBe("contrast");
    const boot = bootstrapResult(state, "/settings", false, false, true);
    expect(boot["data-design-theme"]).toBe("contrast");
    expect(boot["data-contrast"]).toBe("more");
    expect(boot["data-theme-source"]).toBe("system");
  });
  it("preserves Studio inheritance metadata when the site follows the system", () => {
    const boot = bootstrapResult(
      { preference: "system", studioPreference: "inherit" },
      "/studio",
      true,
    );
    expect(boot["data-design-theme"]).toBe("dark");
    expect(boot["data-theme-preference"]).toBe("system");
    expect(boot["data-theme-source"]).toBe("inherit");
    expect(boot["data-theme-scope"]).toBe("studio");
  });
});

describe("palette text contrast", () => {
  it("대비 검증에서 누락·순환 별칭을 임의의 색으로 대체하지 않는다", () => {
    expect(() => resolvePaletteTokens(new Map([["--color-fg", "var(--ui-palette-fg)"]]))).toThrow(/변수 누락/u);
    expect(() => resolvePaletteTokens(new Map([
      ["--color-fg", "var(--ui-palette-fg)"],
      ["--ui-palette-fg", "var(--color-fg)"],
    ]))).toThrow(/변수 순환/u);
  });

  it.each(THEME_PRESETS)("$id text, secondary accents and buttons meet 4.5:1 on surfaces and accent-soft/control-fill", ({ id }) => {
    const tokens = paletteTokens(id);
    const accent = requireColor(tokens.accent);
    const accentAlpha = requireColor(tokens["accent-soft"]).alpha ?? 1;
    const controlFill = mixColor(requireColor(tokens.panel), requireColor(tokens.fg), 0.08, "oklch");
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      const base = requireColor(tokens[surface]);
      const accentTinted = mixColor(base, accent, accentAlpha, "rgb");
      for (const foreground of ["fg", "fg-2", "fg-3", "accent", "accent-2", "cool", "good", "warn", "bad"]) {
        const fgColor = requireColor(tokens[foreground]);
        expect(wcagContrast(fgColor, base), `${id}: ${foreground}/${surface}`).toBeGreaterThanOrEqual(4.5);
        expect(wcagContrast(fgColor, accentTinted), `${id}: ${foreground}/${surface}+accent-soft`).toBeGreaterThanOrEqual(4.5);
        expect(wcagContrast(fgColor, controlFill), `${id}: ${foreground}/control-fill`).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const accentName of ["accent", "accent-2"]) {
      expect(wcagContrast(requireColor(tokens["on-accent"]), requireColor(tokens[accentName])), `${id}: button ${accentName}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it.each(THEME_PRESETS)("$id semantic error text remains legible on tinted surfaces", ({ id }) => {
    const tokens = paletteTokens(id);
    const error = requireColor(tokens.bad);
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      const base = requireColor(tokens[surface]);
      const tinted = mixColor(base, error, 0.1, "rgb");
      expect(wcagContrast(error, tinted), `${id}: bad/${surface}+bad-10`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it.each(THEME_PRESETS)("$id warning text remains legible on accent-tinted surfaces", ({ id }) => {
    const tokens = paletteTokens(id);
    const warning = requireColor(tokens.warn);
    const accent = requireColor(tokens.accent);
    const accentAlpha = requireColor(tokens["accent-soft"]).alpha ?? 1;
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      const tinted = mixColor(requireColor(tokens[surface]), accent, accentAlpha, "rgb");
      expect(wcagContrast(warning, tinted), `${id}: warn/${surface}+accent-soft`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it.each(THEME_PRESETS)("$id essential control boundaries and line-strong meet 3:1", ({ id }) => {
    const tokens = paletteTokens(id);
    const boundary = mixColor(requireColor(tokens.fg), requireColor(tokens.card), 0.45, "oklch");
    const lineStrong = requireColor(tokens["line-strong"]);
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      const bg = requireColor(tokens[surface]);
      expect(wcagContrast(boundary, bg), `${id}: control/${surface}`).toBeGreaterThanOrEqual(3);
      expect(wcagContrast(lineStrong, bg), `${id}: line-strong/${surface}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps maximum-contrast text (>= 10:1 primary) and strong boundaries above 10:1", () => {
    const tokens = paletteTokens("contrast");
    const accent = requireColor(tokens.accent);
    const accentAlpha = requireColor(tokens["accent-soft"]).alpha ?? 1;
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      const bg = requireColor(tokens[surface]);
      const accentTinted = mixColor(bg, accent, accentAlpha, "rgb");
      expect(wcagContrast(requireColor(tokens.fg), bg)).toBeGreaterThanOrEqual(10);
      expect(wcagContrast(requireColor(tokens["fg-2"]), bg)).toBeGreaterThanOrEqual(10);
      expect(wcagContrast(requireColor(tokens["fg-3"]), bg)).toBeGreaterThanOrEqual(10);
      expect(wcagContrast(requireColor(tokens["line-strong"]), bg)).toBeGreaterThanOrEqual(10);
      expect(wcagContrast(requireColor(tokens.fg), accentTinted)).toBeGreaterThanOrEqual(10);
      expect(wcagContrast(requireColor(tokens["fg-2"]), accentTinted)).toBeGreaterThanOrEqual(10);
    }
  });

  it("keeps starlight signature fg and secondary ink at crisp 7:1+ contrast", () => {
    const tokens = paletteTokens("starlight");
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      expect(wcagContrast(requireColor(tokens.fg), requireColor(tokens[surface]))).toBeGreaterThanOrEqual(7);
      expect(wcagContrast(requireColor(tokens["fg-2"]), requireColor(tokens[surface]))).toBeGreaterThanOrEqual(7);
    }
  });

  it("gives aurora multi-pigment complementary accents with >= 4.5:1 surface contrast", () => {
    const tokens = paletteTokens("aurora");
    const accentHue = toOklch(requireColor(tokens.accent))?.h ?? 0;
    const accent2Hue = toOklch(requireColor(tokens["accent-2"]))?.h ?? 0;
    const rawDiff = Math.abs(accentHue - accent2Hue);
    const circularDiff = Math.min(rawDiff, 360 - rawDiff);
    expect(circularDiff).toBeGreaterThanOrEqual(90);
    for (const surface of ["canvas", "panel", "card", "raised"]) {
      expect(wcagContrast(requireColor(tokens["accent-2"]), requireColor(tokens[surface]))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
