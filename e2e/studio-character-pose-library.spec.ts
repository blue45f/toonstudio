import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { GREETING_POSE } from "./helpers/studio-linked-stage";
import { checkStageAssistantLayout, createStudioStageJourney, PREPARE } from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 캐릭터 작업실 포즈 재사용", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("손과 인사를 저장하고 다른 자세에 부위별로 적용한 뒤 개별 실행 취소와 다시 실행을 확인한다", async ({ page, baseURL }, info) => {
      test.setTimeout(420_000);
      const { prepare, diagnostics, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const tabs = editor.getByRole("tablist", { name: "시트 내용" });
      const place = editor.locator('[data-character-dock-action="place-bg3d"]');
      const slot = async (id: string) => {
        await activate(editor.locator('[data-character-subslot-tabs] [data-character-slot="' + id + '"]'));
      };
      const apply = async (id: string) => {
        const card = editor.locator('[data-character-slot-card="' + id + '"]');
        await activate(card);
        await expect(card).toHaveAttribute("aria-pressed", "true");
        await expect(place).toBeEnabled({ timeout: PREPARE });
      };
      const inspect = async (name: string) => {
        await page.screenshot({ path: info.outputPath(name + ".png") });
        await checkStageAssistantLayout(page, info, name, "character");
      };
      try {
        await prepare(page, "/studio/draft/poses-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(editor.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await activate(editor.locator('[data-character-category="pose"]'));
        await slot("pose");
        if (!mobile) {
          const group = editor.getByRole("combobox", { name: "포즈 종류" });
          await group.selectOption("reaction");
          await expect(editor.locator('[data-character-slot-card="pose:' + GREETING_POSE + '"]')).toHaveCount(0);
          await group.selectOption("");
        }
        await apply("pose:" + GREETING_POSE);
        await inspect("greeting");
        await slot("hand-pose");
        await apply("hand-pose:fist");
        await slot("pose");
        const panel = tabs.getByRole("tab", { name: "정밀 조절" });
        const presets = tabs.getByRole("tab", { name: "프리셋" });
        await activate(panel);
        const strength = editor.getByRole("slider", { name: "포즈 강도" });
        await expect(strength).toBeEnabled();
        await strength.press("ArrowLeft");
        await strength.press("Tab");
        await expect(strength).toHaveValue("99");
        const start = editor.getByRole("button", { name: "현재 포즈 저장" });
        await activate(start);
        const input = editor.getByRole("textbox", { name: "포즈 이름" });
        await expect(input).toBeFocused();
        await input.press("Escape");
        await expect(input).toHaveCount(0);
        await expect(start).toBeFocused();
        await activate(start);
        await input.fill("  반가운    인사  ");
        await inspect("name");
        await activate(editor.getByRole("button", { name: "이 이름으로 저장" }));
        const search = editor.getByRole("searchbox", { name: "내 포즈 검색" });
        await expect(search).toBeEnabled({ timeout: PREPARE });
        await search.fill("없는 자세");
        await expect(editor.getByText("일치하는 포즈가 없어요.")).toBeVisible();
        await search.press("Escape");
        await expect(search).toHaveValue("");
        await expect(panel).toHaveAttribute("aria-selected", "true");
        await activate(presets);
        await apply("pose:ni_weight_left");
        await slot("hand-pose");
        await apply("hand-pose:peace");
        await slot("pose");
        await activate(panel);
        await search.fill("반가운");
        const scope = editor.getByRole("combobox", { name: "적용 부위" });
        const undo = editor.getByRole("button", { name: "실행 취소", exact: true });
        const redo = editor.getByRole("button", { name: "다시 실행", exact: true });
        for (const [part, label] of [["upper", "상체"], ["left-hand", "왼손"]] as const) {
          await scope.selectOption(part);
          const useSavedPose = editor.getByRole("button", { name: "반가운 인사 " + label + " 적용" });
          if (part === "left-hand") {
            // 상체를 다시 실행하면 왼손이 이미 같다. 중복 기록을 만들지 않고 상체만 한 번 되돌린다.
            await activate(useSavedPose);
            await expect(editor.getByText("반가운 인사 · 왼손 · 이미 같은 포즈예요.")).toBeVisible();
            await expect(undo).toHaveAttribute("title", /반가운 인사 · 상체/u);
            await activate(undo);
            await expect(redo).toHaveAttribute("title", /반가운 인사 · 상체/u);
          }
          await activate(useSavedPose);
          await expect(redo).toBeDisabled();
          await expect(editor.getByText(new RegExp("반가운 인사 · " + label + " · 적용 완료", "u"))).toBeVisible();
          await expect(undo).toHaveAttribute("title", new RegExp("반가운 인사 · " + label, "u"));
          await inspect("applied-" + part);
          await activate(undo);
          await expect(redo).toBeEnabled();
          await activate(redo);
          await expect(redo).toBeDisabled();
        }
        assertClean();
      } finally {
        await info.attach("pose-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
