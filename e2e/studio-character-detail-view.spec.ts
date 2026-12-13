import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { changedArea, checkStageAssistantLayout, createStudioStageJourney, frameSample, PREPARE } from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 캐릭터의 세부 모습", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("얼굴과 헤어 각도, 양손을 확대해 확인하고 원래 전신 구도로 돌아간다", async ({ page, baseURL }, info) => {
      test.setTimeout(480_000);
      const { prepare, openTool, activate, diagnostics, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const canvas = editor.locator("[data-character-shaper-stage] canvas").first();
      const cameras = editor.getByRole("group", { name: "카메라 프리셋" });
      const camera = (name: string) => cameras.getByRole("button", { name, exact: true });
      const close = editor.locator('[data-character-detail-view="return"]');
      const open = editor.locator('[data-character-detail-view="inspect"]');
      const show = async (category: string, slot: string, label: string) => {
        const tab = editor.locator('[data-character-category="' + category + '"]');
        await activate(tab);
        await expect(tab).toHaveAttribute("aria-pressed", "true");
        if (category === "hair") {
          // 헤어는 세부 부위가 하나여서 별도의 하위 탭을 띄우지 않는다.
          await expect(editor.locator('[data-character-subslot-tabs="hair"]')).toHaveCount(0);
        } else {
          await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="' + slot + '"]'));
        }
        await expect(open).toHaveAccessibleName(label + " 잠깐 확대");
        await expect(open).toBeEnabled({ timeout: PREPARE });
        await expect(open).toBeInViewport({ ratio: 0.97 });
      };
      const inspect = async (button: string, name: string) => {
        const before = await frameSample(canvas);
        await activate(open);
        await expect(close).toHaveAccessibleName("원래 구도로 돌아가기");
        await expect(camera(button)).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.08);
        await page.screenshot({ path: info.outputPath(name + ".png") });
        return before;
      };
      const restore = async (before: number[]) => {
        await activate(close);
        await expect(open).toBeEnabled();
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(before, await frameSample(canvas)), { timeout: 25_000 }).toBeLessThan(0.045);
      };
      try {
        await prepare(page, "/studio/draft/details-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(canvas).toBeVisible({ timeout: PREPARE });
        await expect(editor.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });
        const guide = editor.locator("[data-character-gesture-guide]");
        if (await guide.isVisible()) await activate(guide.getByRole("button", { name: "확인" }));
        await show("face", "face-shape", "얼굴");
        await activate(camera("전신"));
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        await restore(await inspect("얼굴 줌", "face"));
        await show("hair", "hair", "헤어");
        const beforeHair = await inspect("헤어 정면", "front");
        for (const [label, view] of [["헤어 측면", "profile"], ["헤어 후면", "back"]]) {
          await activate(camera(label));
          await expect(camera(label)).toHaveAttribute("aria-pressed", "true");
          await expect(close).toBeInViewport({ ratio: 0.97 });
          await expect(editor.locator('[data-character-performance-render="hair:short"]')).toHaveCSS(
            "background-image", new RegExp("-hair-" + view + "[.]webp", "u"), { timeout: PREPARE },
          );
          await page.screenshot({ path: info.outputPath(view + ".png") });
        }
        await checkStageAssistantLayout(page, info, "detail-hair", "character");
        await restore(beforeHair);
        await show("pose", "hand-pose", "손");
        const sides = editor.getByRole("group", { name: "적용할 손" });
        await activate(sides.getByRole("button", { name: "왼손" }));
        const peace = editor.locator('[data-character-slot-card="hand-pose:peace"]');
        await activate(peace);
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        const beforeHand = await inspect("왼손 확대", "peace");
        const left = await frameSample(canvas);
        await activate(sides.getByRole("button", { name: "오른손" }));
        await expect(camera("오른손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(left, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.06);
        await page.screenshot({ path: info.outputPath("other-hand.png") });
        await checkStageAssistantLayout(page, info, "detail-hand", "character");
        await restore(beforeHand);
        await page.screenshot({ path: info.outputPath("restored.png") });
        assertClean();
      } finally {
        await info.attach("detail-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
