import { expect, test } from "@playwright/test";

import {
  changedArea, checkStageAssistantLayout, checkStagePanelEdges, createStudioStageJourney, placeActorByLighthouse,
  PREPARE, settledStageFrame,
} from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(`${width}px 인물과 배경의 환경광`, () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("등대 앞 인물에 밤 조명을 비추고 밝기와 환경을 각각 되돌린다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const journey = createStudioStageJourney(baseURL, mobile);
      const { activate, assertClean, diagnostics } = journey;
      try {
        const { assistant } = await placeActorByLighthouse(page, mobile, journey);
        await activate(assistant.getByRole("button", { name: "3. 구도 잡기" }));
        const canvas = assistant.getByTestId("studio-bg3d-viewport").locator("canvas:visible").first();
        const controls = assistant.getByTestId("bg3d-hdri-environment-controls");
        const sky = controls.getByTestId("bg3d-hdri-map-procedural");
        const night = controls.getByTestId("bg3d-hdri-map-cobblestone-street-night");
        const portrait = controls.getByTestId("bg3d-hdri-portrait-intensity");
        const slider = controls.locator('input[id$="-hdri-env-intensity"]');
        const undo = assistant.getByRole("button", { name: "장면 실행 취소", exact: true });
        const redo = assistant.getByRole("button", { name: "장면 다시 실행", exact: true });
        await expect(sky).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
        await night.scrollIntoViewIfNeeded();
        await expect.poll(() => controls.locator("img").evaluateAll(images =>
          images.filter(image => image instanceof HTMLImageElement && image.naturalWidth === 800 && image.naturalHeight === 800).length)).toBe(4);
        if (mobile) {
          const cards = controls.locator("button[data-testid^='bg3d-hdri-map-']");
          await expect(cards).toHaveCount(4);
          const rows = await cards.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
          expect(new Set(rows).size).toBe(1);
        }
        await checkStagePanelEdges(assistant);
        await controls.getByRole("group", { name: "하늘과 반사광", exact: true }).evaluate(node => node.scrollIntoView({ block: "center" }));
        await checkStageAssistantLayout(page, info, "lighting-gallery");
        await page.screenshot({ path: info.outputPath("lighting-gallery.png") });
        const start = await settledStageFrame(canvas, { timeout: PREPARE });
        const initial = await slider.inputValue();
        const hdr = page.waitForResponse(response =>
          /\/hdri\/cobblestone_street_night_[12]k\.hdr$/u.test(new URL(response.url()).pathname), { timeout: PREPARE });
        await activate(night);
        expect((await hdr).ok()).toBe(true);
        await expect(night).toHaveAttribute("aria-pressed", "true");
        await expect(slider).toHaveValue(initial);
        await expect(portrait).toBeEnabled({ timeout: PREPARE });
        await activate(portrait);
        await expect(slider).toHaveValue("0.25");
        await expect(portrait).toBeDisabled();
        await portrait.evaluate(control => control.scrollIntoView({ block: "center" }));
        await checkStageAssistantLayout(page, info, "lighting-portrait");
        await page.screenshot({ path: info.outputPath("lighting-portrait.png") });
        const lit = await settledStageFrame(canvas, { timeout: PREPARE });
        const changed = changedArea(start.full, lit.full);
        expect(changed).toBeGreaterThan(0.005);

        await activate(undo);
        await expect(slider).toHaveValue(initial);
        await expect(night).toHaveAttribute("aria-pressed", "true");
        await activate(undo);
        await expect(sky).toHaveAttribute("aria-pressed", "true");
        await expect(portrait).toHaveCount(0);
        await activate(redo);
        await expect(night).toHaveAttribute("aria-pressed", "true");
        await activate(redo);
        await expect(slider).toHaveValue("0.25");
        await expect(portrait).toBeDisabled();
        await info.attach("lighting-frame", { body: JSON.stringify({ changed, initial }), contentType: "application/json" });
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
