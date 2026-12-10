// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { installInputModalityTracking, readInputModality } from "./command-palette-input-modality";

function read(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");
}

const paletteCss = read("./command-palette-motion.css");
const paletteUi = read("./command-palette-competitor-ui.tsx");
const paletteTsx = read("./command-palette.tsx");
const atelierCss = read("../../app/styles/atelier-motion.css");
const globalsCss = read("../../app/styles/globals.css");

function keyframeBody(css: string, name: string): string {
  const start = css.indexOf(`@keyframes ${name}`);
  if (start === -1) return "";
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    else if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, index);
    }
  }
  return "";
}

describe("input modality tracking", () => {
  let uninstall: (() => void) | null = null;

  afterEach(() => {
    uninstall?.();
    uninstall = null;
    delete document.documentElement.dataset.inputModality;
  });

  it("marks keyboard on keydown and pointer on pointerdown, and stops after uninstall", () => {
    uninstall = installInputModalityTracking();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
    expect(document.documentElement.dataset.inputModality).toBe("keyboard");
    expect(readInputModality()).toBe("keyboard");

    document.dispatchEvent(new Event("pointerdown"));
    expect(readInputModality()).toBe("pointer");

    uninstall();
    uninstall = null;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "F1" }));
    expect(readInputModality()).toBe("pointer");
  });

  it("holds entries the keyboard collapsed at their end frame when a pointer comes in", () => {
    // 키보드 규칙처럼: 입력 방식이 keyboard면 길이 0, pointer로 돌아오면 원래 길이(300ms).
    const keyboard = () => document.documentElement.dataset.inputModality === "keyboard";
    let held = false;
    const fakeAnimation = (animationName: string, fullDuration: number, collapsesOnKeyboard: boolean) => {
      const animation = {
        animationName,
        effect: {
          getTiming: () => ({ duration: collapsesOnKeyboard && keyboard() ? 0 : fullDuration }),
          // 연 지 120ms: 길이가 300ms로 돌아오면 진행도 0.4로 되돌아간다(붙잡으면 1).
          getComputedTiming: () => ({ progress: keyboard() || held ? 1 : 120 / fullDuration }),
        },
        finish: vi.fn(() => {
          held = true;
        }),
      };
      return animation;
    };
    const sheet = fakeAnimation("sheet-rise", 300, true);
    const hover = fakeAnimation("card-sheen", 600, false);
    Object.defineProperty(document, "getAnimations", { configurable: true, value: () => [sheet, hover] });
    try {
      uninstall = installInputModalityTracking();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
      expect(sheet.finish).not.toHaveBeenCalled();

      document.dispatchEvent(new Event("pointerdown"));
      expect(readInputModality()).toBe("pointer");
      expect(sheet.finish).toHaveBeenCalledTimes(1);
      expect(hover.finish).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, "getAnimations");
    }
  });
});

describe("command palette motion", () => {
  it("opens instantly from the keyboard and without overshoot from a pointer", () => {
    expect(paletteCss).toMatch(/:root\[data-input-modality="keyboard"\]\s*:is\(\.command-palette-surface,\s*\.command-palette-scrim\)\s*\{\s*animation-duration:\s*0s;\s*\}/u);
    const enter = keyframeBody(paletteCss, "command-palette-enter");
    expect(enter).toContain("scale(0.98)");
    expect(enter).not.toMatch(/scale\(1\.\d+\)/u);
    expect(enter).not.toMatch(/translate/u);
    expect(paletteCss).toMatch(/\.command-palette-surface\s*\{[^}]*animation:\s*command-palette-enter\s+var\(--motion-fast/u);
  });

  it("has no looping ribbon, chip shimmer or moving scrim", () => {
    for (const source of [paletteCss, paletteUi, paletteTsx]) {
      expect(source).not.toMatch(/\binfinite\b/u);
      expect(source).not.toContain("command-spectrum-shift");
      expect(source).not.toContain("command-alias-shimmer");
      expect(source).not.toContain("command-palette-spring");
    }
    expect(paletteTsx).not.toContain("SpectrumRibbon");
    expect(paletteTsx).not.toContain("fade-up");
    expect(keyframeBody(paletteCss, "command-palette-scrim-enter")).not.toMatch(/transform|translate/u);
  });
});

describe("shared dialog, tab and route motion", () => {
  it("defines one canonical set of motion names", () => {
    for (const token of [
      "--motion-press: 110ms",
      "--motion-fast: 140ms",
      "--motion-base: 200ms",
      "--motion-sheet: 300ms",
      "--ease-out: cubic-bezier(0.23, 1, 0.32, 1)",
      "--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)",
    ]) {
      expect(atelierCss).toContain(token);
    }
  });

  it("keeps tab selection still inside the editor and instant from the keyboard", () => {
    expect(atelierCss).not.toContain("atelier-tab-settle");
    expect(atelierCss).not.toContain("atelier-tab-icon-pop");
    expect(atelierCss).toContain('[role="tab"]:active:not(:disabled):not([aria-disabled="true"]):not([data-studio-editor="true"] *)');
    expect(atelierCss).toMatch(/:root\[data-input-modality="keyboard"\] \[role="tab"\]\s*\{\s*transition-duration:\s*0ms !important;/u);
  });

  it("enters dialogs and popovers without overshoot and skips motion when opened by keyboard", () => {
    const dialogRule = atelierCss.slice(atelierCss.indexOf(":root dialog[open],"), atelierCss.indexOf("@starting-style", atelierCss.indexOf(":root dialog[open],")));
    expect(dialogRule).toContain("scale var(--motion-base) var(--ease-out)");
    expect(dialogRule).not.toContain("--ease-spring-snappy");
    expect(dialogRule).toContain("transform-origin: var(--popover-origin, top center)");
    expect(atelierCss).toMatch(/:root\[data-input-modality="keyboard"\] :is\(dialog\[open\]/u);
    expect(globalsCss).toMatch(/:root\[data-input-modality="keyboard"\] :is\(\[role="dialog"\]\[aria-modal="true"\], \.route-stage\)\s*\{\s*animation-duration:\s*0s;\s*\}/u);
  });

  it("never attaches or detaches an animation name by input modality, so a later click does not replay an open entry", () => {
    // 이름을 떼었다 붙이면(animation: none ↔ 원래 값) 키보드 다음 포인터 입력에서 떠 있는 팔레트·창·시트·라우트가
    // 진입을 처음부터 다시 재생한다. 입력 방식으로는 길이(animation-duration)와 전이(transition)만 바꾼다.
    const rules = [paletteCss, globalsCss, atelierCss].flatMap((css) =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map((match) => ({ selector: match[1] ?? "", body: match[2] ?? "" })),
    );
    const modalityRules = rules.filter((rule) => rule.selector.includes("data-input-modality"));
    expect(modalityRules.length).toBeGreaterThanOrEqual(4);
    for (const rule of modalityRules) {
      expect(rule.body, rule.selector.trim()).not.toMatch(/(?:^|[;\s])animation(?:-name)?\s*:/u);
    }
  });

  it("drops keyframes nothing references any more", () => {
    for (const name of ["dot-in", "hero-bloom", "kenburns-drift", "line-reveal", "rank-medal-pulse", "spectrum-grow", "spectrum-sheen"]) {
      expect(globalsCss).not.toContain(`@keyframes ${name} `);
    }
  });

  it("raises sheets from off-screen on the drawer curve and settles routes from 0.6 opacity", () => {
    expect(keyframeBody(globalsCss, "sheet-rise")).toContain("translate3d(0, 100%, 0)");
    expect(globalsCss).toContain("animation-duration: var(--motion-sheet, 300ms)");
    expect(globalsCss).toContain("animation-timing-function: var(--ease-drawer");
    const route = keyframeBody(globalsCss, "route-stage-in");
    expect(route).toContain("opacity: 0.6");
    expect(route).toContain("translateY(4px)");
    expect(keyframeBody(globalsCss, "dialog-materialize")).not.toMatch(/translate/u);
  });
});
