import { setStudioPrimaryColorThroughUi } from "./studio-primary-color-interactions";
import { visibleStudioControl } from "./studio-shell-interactions";

import type { Page } from "playwright";

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** High-contrast evidence colour, deliberately distinct from white paper and editor chrome. */
const EVIDENCE_STROKE_COLOR = "#0b9b6d";
/** Transient editor chrome is not raster evidence and must never satisfy an ink assertion. */
const EVIDENCE_CHROME_SELECTOR = [
  '[data-studio-tool-hint="true"]',
  '[data-studio-brush-hud="true"]',
].join(",");

/**
 * Evidence screenshots intentionally exclude transient tooltip/HUD chrome and use a
 * deterministic, high-contrast paint colour. The previous gate captured a rich tooltip in
 * 00-blank and then counted its disappearance as committed ink while all three ink frames
 * were actually white.
 */
export async function prepareEvidenceFixture(page: Page): Promise<Readonly<{
  strokeColor: string;
  transparentColorDisabled: boolean;
  hiddenChromeSelector: string;
}>> {
  await page.addStyleTag({
    content: `${EVIDENCE_CHROME_SELECTOR} { display: none !important; }`,
  });
  await page.keyboard.press("Escape").catch(() => undefined);

  const zoomReset = page.getByRole("button", { name: /100% 실제 크기로 맞추기/u }).first();
  if (await zoomReset.isVisible().catch(() => false)) {
    const pressed = await zoomReset.getAttribute("aria-pressed").catch(() => null);
    if (pressed === "false") {
      await zoomReset.click().catch(() => undefined);
      await page.waitForTimeout(120);
    }
  }

  const pressedTransparent = page.locator(
    '[data-studio-transparent-color-well="true"][aria-pressed="true"]',
  );
  for (let index = 0; index < await pressedTransparent.count(); index += 1) {
    const toggle = pressedTransparent.nth(index);
    if (await toggle.isVisible().catch(() => false)) await toggle.click();
  }

  const nativeSelector = '[data-studio-draw-options="true"] input[type="color"][aria-label^="주 색 선택"]';
  const wellSelector = '[data-studio-draw-options="true"] [data-studio-dual-color-well="true"]';
  const native = page.locator(nativeSelector).filter({ visible: true });
  const well = page.locator(wellSelector).filter({ visible: true });
  await visibleStudioControl(native.or(well), "장획 증거 주 색 입력", 5_000);
  if (await native.count() === 1) {
    await native.fill(EVIDENCE_STROKE_COLOR);
    await page.waitForFunction(({ color, selector }) => {
      const visibleInputs = Array.from(document.querySelectorAll<HTMLInputElement>(selector))
        .filter((input) => input.getClientRects().length > 0 && getComputedStyle(input).visibility !== "hidden");
      return visibleInputs.length === 1 && visibleInputs[0]?.value.toLowerCase() === color;
    }, { color: EVIDENCE_STROKE_COLOR, selector: nativeSelector }, { timeout: 5_000 });
  } else {
    await setStudioPrimaryColorThroughUi(page, EVIDENCE_STROKE_COLOR);
  }
  const state = await page.evaluate(({ chromeSelector, color, nativeSelector, wellSelector }) => {
    const chromeVisible = Array.from(document.querySelectorAll(chromeSelector)).some((node) => {
      const style = getComputedStyle(node);
      const rect = node.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden"
        && rect.width > 0 && rect.height > 0;
    });
    const transparentColorEnabled = Array.from(document.querySelectorAll(
      '[data-studio-transparent-color-well="true"]',
    )).some((node) => node.getAttribute("aria-pressed") === "true");
    const visibleInputs = Array.from(document.querySelectorAll<HTMLInputElement>(nativeSelector))
      .filter((input) => input.getClientRects().length > 0 && getComputedStyle(input).visibility !== "hidden");
    const visibleWells = Array.from(document.querySelectorAll<HTMLElement>(wellSelector))
      .filter((well) => well.getClientRects().length > 0 && getComputedStyle(well).visibility !== "hidden");
    const visibleColorMatches = visibleInputs.length + visibleWells.length === 1
      && (visibleInputs[0]?.value.toLowerCase() === color
        || visibleWells[0]?.getAttribute("data-studio-primary-color")?.toLowerCase() === color);
    return { chromeVisible, transparentColorEnabled, visibleColorMatches };
  }, { chromeSelector: EVIDENCE_CHROME_SELECTOR, color: EVIDENCE_STROKE_COLOR, nativeSelector, wellSelector });
  invariant(!state.chromeVisible, "transient tooltip/HUD chrome remained in raster evidence");
  invariant(!state.transparentColorEnabled, "transparent-colour drawing stayed enabled");
  invariant(state.visibleColorMatches,
    `evidence stroke colour did not settle to ${EVIDENCE_STROKE_COLOR}`);
  return Object.freeze({
    strokeColor: EVIDENCE_STROKE_COLOR,
    transparentColorDisabled: true,
    hiddenChromeSelector: EVIDENCE_CHROME_SELECTOR,
  });
}

