import { randomUUID } from "node:crypto";

import { expect, test, type Locator } from "@playwright/test";

import { openStudioBg3dProfessionalMode } from "../scripts/lib/studio-bg3d-ui-interactions";

import { selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { createStudioStageJourney, PREPARE } from "./helpers/studio-stage-journey";

async function checkStageFooter(dialog: Locator) {
  const footer = dialog.locator("[data-studio-bg3d-action-footer-root] footer:visible");
  await expect(footer).toBeVisible();
  await footer.scrollIntoViewIfNeeded();
  const measured = await footer.evaluate(async root => {
    await document.fonts.ready;
    const frame = root.getBoundingClientRect();
    let end = frame.left;
    const actions = Array.from(root.querySelectorAll("button"), button => {
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const stats = {
        gap: box.left - end, width: box.width, height: box.height,
        over: Math.max(button.scrollWidth - button.clientWidth, button.scrollHeight - button.clientHeight, box.right - frame.right),
        visible: button.contains(hit),
      };
      end = box.right;
      return stats;
    });
    return { actions, overflow: Math.max(root.scrollWidth - root.clientWidth, document.documentElement.scrollWidth - innerWidth) };
  });
  expect(measured.overflow).toBe(0);
  expect(measured.actions).toHaveLength(3);
  for (const action of measured.actions) {
    expect(action.width).toBeGreaterThanOrEqual(44);
    expect(action.height).toBeGreaterThanOrEqual(44);
    expect(action.gap).toBeGreaterThanOrEqual(0);
    expect(action.over).toBeLessThanOrEqual(0);
    expect(action.visible).toBe(true);
  }
}

for (const [width, height] of [[1440, 900], [375, 812], [812, 375]] as const) {
  const mobile = width < 1024;
  test.describe(`${width}px 정밀 편집`, () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });
    test("작은 속성 패널에서도 세부 도구와 세 가지 저장·종료 동작을 가리지 않는다", async ({ page, baseURL }, info) => {
      test.setTimeout(240_000);
      const { prepare, openTool, assertClean } = createStudioStageJourney(baseURL, mobile);
      await prepare(page, "/studio/draft/studio-stage-side-" + randomUUID() + "?workspace=draw");
      await openTool(page, "bg3d");
      const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
      await openStudioBg3dProfessionalMode(dialog, PREPARE);
      const cuts = dialog.getByTestId("scene3d-cut-panel");
      if (await cuts.count()) await expect(cuts).toHaveJSProperty("open", false);
      await checkStageFooter(dialog);
      await selectBg3dUiTask(dialog, "layers");
      await checkStageFooter(dialog);
      if (!mobile) {
        const separator = dialog.getByRole("separator", { name: "속성 패널 너비" });
        await separator.press("Home");
        await expect(separator).toHaveAttribute("aria-valuenow", "320");
        await checkStageFooter(dialog);
        await page.screenshot({ path: info.outputPath("narrow.png") });
        await dialog.getByRole("button", { name: /태그와 장면 정보/u }).click();
        await separator.press("End");
        await checkStageFooter(dialog);
      }
      for (const title of ["오브젝트 복사·붙여넣기", "이미지·LT 출력 객체"]) {
        const summary = dialog.locator("summary").filter({ hasText: title });
        await summary.scrollIntoViewIfNeeded();
        await summary.click();
      }
      await checkStageFooter(dialog);
      await page.screenshot({ path: info.outputPath("tools.png") });
      assertClean();
    });
  });
}
