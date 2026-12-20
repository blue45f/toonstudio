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
        if (slot === "hand-pose") {
          await expect(close).toHaveAccessibleName("원래 구도로 돌아가기", { timeout: PREPARE });
          await expect(close).toBeInViewport({ ratio: 0.97 });
          return;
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
        const beforeFace = await inspect("얼굴 줌", "face");
        const face = await frameSample(canvas);
        const leftAngle = camera("왼쪽 사선");
        await activate(leftAngle);
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(face, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
        await page.screenshot({ path: info.outputPath("face-left.png") });
        await activate(editor.locator('[data-character-category="hair"]'));
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        await activate(editor.locator('[data-character-category="face"]'));
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="expression"]'));
        await expect(leftAngle).toHaveAttribute("aria-pressed", "true");
        const fromLeft = await frameSample(canvas);
        await activate(camera("오른쪽 사선"));
        await expect(camera("오른쪽 사선")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(fromLeft, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.04);
        await page.screenshot({ path: info.outputPath("face-right.png") });
        await checkStageAssistantLayout(page, info, "detail-face", "character");
        await restore(beforeFace);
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
        const detailBar = editor.locator("[data-character-shaper-camera-pill-bar][data-detail-camera]");
        await expect(detailBar).toBeVisible();
        const handControls = detailBar.getByRole("button").filter({ visible: true });
        await expect.poll(() => handControls.count()).toBeGreaterThanOrEqual(5);
        for (const control of await handControls.all()) {
          await expect(control).toBeInViewport({ ratio: 0.97 });
          const rect = await control.boundingBox();
          expect(rect?.width).toBeGreaterThanOrEqual(44);
          expect(rect?.height).toBeGreaterThanOrEqual(44);
        }
        const sides = editor.getByRole("group", { name: "적용할 손" });
        await activate(sides.getByRole("button", { name: "왼손" }));
        const peace = editor.locator('[data-character-slot-card="hand-pose:peace"]');
        await activate(peace);
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await expect(camera("왼손 확대")).toHaveAttribute("aria-pressed", "true");
        const automatic = await frameSample(canvas);
        await page.screenshot({ path: info.outputPath("auto-hand.png") });
        await activate(close);
        await expect(open).toHaveAccessibleName("손 잠깐 확대");
        await expect(camera("전신")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(automatic, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.08);
        const beforeHand = await inspect("왼손 확대", "peace");
        const left = await frameSample(canvas);
        await activate(sides.getByRole("button", { name: "오른손" }));
        await expect(camera("오른손 확대")).toHaveAttribute("aria-pressed", "true");
        await expect.poll(async () => changedArea(left, await frameSample(canvas)), { timeout: 25_000 }).toBeGreaterThan(0.06);
        await page.screenshot({ path: info.outputPath("other-hand.png") });
        await checkStageAssistantLayout(page, info, "detail-hand", "character");
        await restore(beforeHand);
        await page.screenshot({ path: info.outputPath("restored.png") });
        await activate(sides.getByRole("button", { name: "왼손" }));
        const tabs = editor.getByRole("tablist", { name: "시트 내용" });
        await activate(tabs.getByRole("tab", { name: "정밀 조절" }));
        const section = (title: string) => editor.locator("details > summary").filter({ hasText: title });
        await activate(section("왼손 손가락 하나씩"));
        const curl = editor.getByRole("textbox", { name: "왼손 검지 값 입력", exact: true });
        const beforeCurl = await curl.inputValue();
        await activate(section("손가락 벌림"));
        const finger = editor.getByRole("combobox", { name: "벌림을 조절할 손가락" });
        await finger.selectOption("index");
        const spread = editor.getByRole("textbox", { name: "왼손 검지 벌림 값 입력", exact: true });
        await expect(spread).toBeEnabled();
        const previous = await spread.inputValue();
        const changed = Number(previous) === 0 ? "7" : "0";
        await spread.fill(changed);
        await spread.press("Enter");
        await expect(spread).toHaveValue(changed);
        await expect(curl).toHaveValue(beforeCurl);
        await activate(editor.getByRole("button", { name: "실행 취소", exact: true }));
        await expect(spread).toHaveValue(previous);
        await expect(curl).toHaveValue(beforeCurl);
        await activate(editor.getByRole("button", { name: "다시 실행", exact: true }));
        await expect(spread).toHaveValue(changed);
        await expect(curl).toHaveValue(beforeCurl);
        await spread.scrollIntoViewIfNeeded();
        await page.screenshot({ path: info.outputPath("spread.png") });
        await checkStageAssistantLayout(page, info, "detail-spread", "character");
        assertClean();
      } finally {
        await info.attach("detail-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
