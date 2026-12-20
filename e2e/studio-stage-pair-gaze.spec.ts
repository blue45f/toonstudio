import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  checkStageAssistantLayout, createStudioStageJourney, PREPARE, waitForStageAssistant,
} from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 두 인물 시선", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("대화 상대에게 고개를 돌리고 다시 적용해도 한 번에 취소·재실행한다", async ({ page, baseURL }, info) => {
      test.setTimeout(360_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      try {
        await prepare(page, "/studio/draft/dialogue-" + randomUUID() + "?workspace=draw");
        await openTool(page, "bg3d");
        const dialog = page.getByTestId("studio-bg3d-dialog").filter({ visible: true });
        const editor = await waitForStageAssistant(dialog, activate);
        const library = editor.getByTestId("webtoon-stage-library");
        await activate(library.getByTestId("webtoon-stage-add-last-bus"));
        await expect(editor).toHaveAttribute("data-step", "arrange", { timeout: PREPARE });

        const pair = editor.getByRole("region", { name: "대화 배치" });
        const gaze = pair.getByRole("button", { name: "두 사람 시선 맞추기", exact: true });
        const ready = "자세는 유지하고 고개만 상대 얼굴 쪽으로 돌려요.";
        const unchanged = "이미 서로를 바라보고 있어요.";
        await expect(gaze).toBeEnabled({ timeout: PREPARE });
        await expect(gaze).toHaveAccessibleDescription(ready);
        await gaze.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("before.png") });
        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription("두 사람의 고개를 서로에게 돌렸어요.");
        await checkStageAssistantLayout(page, info, "looking");
        await page.screenshot({ path: info.outputPath("looking.png") });

        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription(unchanged);
        await activate(editor.getByRole("button", { name: "장면 실행 취소" }));
        await expect(gaze).toHaveAccessibleDescription(ready);
        const redo = editor.getByRole("button", { name: "장면 다시 실행" });
        await expect(redo).toBeEnabled();
        await activate(redo);
        await activate(gaze);
        await expect(gaze).toHaveAccessibleDescription(unchanged);
        await checkStageAssistantLayout(page, info, "restored");
        assertClean();
      } finally {
        await info.attach("stage-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
