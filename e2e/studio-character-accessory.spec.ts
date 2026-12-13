import { randomUUID } from "node:crypto";

import { expect, test, type Locator } from "@playwright/test";

import { checkStageAssistantLayout, createStudioStageJourney, PREPARE } from "./helpers/studio-stage-journey";

for (const [width, height] of [[1440, 900], [375, 812]] as const) {
  const mobile = width === 375;
  test.describe(width + "px 머리와 장식 조합", () => {
    test.use({
      viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile,
      serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
    });

    test("다른 머리에 동백핀을 달고 저장한 헤어만 다시 입힌다", async ({ page, baseURL }, info) => {
      test.setTimeout(540_000);
      const { prepare, diagnostics, openTool, activate, assertClean } = createStudioStageJourney(baseURL, mobile);
      const editor = page.locator('[data-character-shaper="true"]');
      const tabs = editor.getByRole("tablist", { name: "시트 내용" });
      const place = editor.locator('[data-character-dock-action="place-bg3d"]');
      const category = (id: string) => activate(editor.locator('[data-character-category="' + id + '"]'));
      const card = (id: string) => editor.locator('[data-character-slot-card="' + id + '"]');
      const apply = async (id: string) => {
        await activate(card(id));
        await expect(card(id)).toHaveAttribute("aria-pressed", "true");
        await expect(place).toBeEnabled({ timeout: PREPARE });
      };
      const summary = editor.locator("[data-character-shaper-summary]");
      const variants = summary.locator("[data-character-shaper-popover]");
      const showSaved = summary.getByRole("button", { name: mobile ? "더 보기" : "변형 저장", exact: true });
      const outputTrigger = editor.locator('[data-character-dock-action="export"]');
      const checkSheet = async (sheet: Locator) => {
        await expect(sheet).toBeInViewport({ ratio: 0.99 });
        await expect.poll(() => sheet.evaluate(element => {
          if (!element.matches(":modal") || !element.contains(document.activeElement)) return false;
          const box = element.getBoundingClientRect();
          for (const x of [0.1, 0.5, 0.9]) {
            for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) {
              const hit = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y);
              if (!element.contains(hit)) return false;
            }
          }
          return element.scrollWidth <= element.clientWidth;
        })).toBe(true);
      };
      const openLooks = async () => {
        await activate(showSaved);
        await checkSheet(variants);
      };
      const undo = editor.getByRole("button", { name: "실행 취소", exact: true });
      const redo = editor.getByRole("button", { name: "다시 실행", exact: true });
      const inspector = tabs.getByRole("tab", { name: "정밀 조절" });
      const presets = tabs.getByRole("tab", { name: "프리셋" });
      const right = editor.getByRole("button", { name: "동백 머리핀 오른쪽 관자놀이" });
      const left = editor.getByRole("button", { name: "동백 머리핀 왼쪽 관자놀이" });
      const color = editor.getByRole("textbox", { name: "동백 머리핀 꽃잎 색 HEX 값" });
      const scale = editor.getByRole("textbox", { name: "동백 머리핀 크기 값 입력" });
      const inspect = async (name: string) => {
        await page.screenshot({ path: info.outputPath(name + ".png") });
        await checkStageAssistantLayout(page, info, name, "character");
      };
      try {
        await prepare(page, "/studio/draft/look-" + randomUUID() + "?workspace=draw");
        await openTool(page, "vrm3d");
        await expect(editor.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
        await expect(place).toBeEnabled({ timeout: PREPARE });
        await category("hair");
        await apply("hair:short");
        await activate(editor.getByRole("button", { name: "헤어 정면", exact: true }));
        if (mobile) {
          // ‘더 보기’ 뒤의 작업실 닫기 버튼을 건드려도 한 번의 탭은 바깥 창을 닫는 데만 쓴다.
          const closeBox = await summary.getByRole("button", { name: "닫기", exact: true }).boundingBox();
          if (!closeBox) throw new Error("닫기 버튼이 보이지 않아요.");
          await openLooks();
          const box = await variants.boundingBox();
          if (!box) throw new Error("변형 패널이 보이지 않아요.");
          const middle = closeBox.y + closeBox.height / 2;
          expect(middle).toBeLessThan(box.y);
          await page.touchscreen.tap(closeBox.x + closeBox.width / 2, middle);
          await expect(variants).toBeHidden();
          await expect(showSaved).toBeFocused();
          await expect(outputTrigger).toHaveAttribute("aria-expanded", "false");
          await activate(outputTrigger);
          const output = editor.locator('[data-character-editor-sheet="output"]');
          await checkSheet(output);
          await inspect("output-sheet");
          await page.keyboard.press("Escape");
          await expect(output).toBeHidden();
          await expect(outputTrigger).toBeFocused();
          await expect(editor).toBeVisible();
        }
        await openLooks();
        const name = "숏 커트";
        await variants.getByRole("textbox", { name: "변형 이름" }).fill(name);
        await activate(variants.getByRole("button", { name: "저장", exact: true }));
        await expect(variants).toBeHidden();
        await expect(summary.getByText("저장됨 · " + name)).toBeVisible({ timeout: PREPARE });
        await apply("hair:bob");
        await category("props");
        await apply("accessory:petalHairClip");
        await activate(inspector);
        await expect(left).toHaveAttribute("aria-pressed", "true");
        await color.fill("#3E68BD");
        await color.press("Enter");
        await scale.fill("1.3");
        await scale.press("Enter");
        await activate(right);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        await activate(undo);
        await expect(left).toHaveAttribute("aria-pressed", "true");
        await expect(color).toHaveValue("#3E68BD");
        await expect(scale).toHaveValue(/^1\.30?$/u);
        await activate(redo);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        await inspect("petal");
        await activate(presets);
        await category("hair");
        await openLooks();
        const choice = variants.getByRole("combobox", { name: "저장한 변형 열기" });
        await activate(variants.getByRole("button", { name: "헤어만", exact: true }));
        await expect(choice).toBeEnabled({ timeout: PREPARE });
        await inspect("looks");
        await choice.selectOption(name);
        await expect(variants).toBeHidden();
        await expect(card("hair:short")).toHaveAttribute("aria-pressed", "true");
        await activate(undo);
        await expect(card("hair:bob")).toHaveAttribute("aria-pressed", "true");
        await activate(redo);
        await expect(card("hair:short")).toHaveAttribute("aria-pressed", "true");
        await activate(editor.getByRole("button", { name: "헤어 정면", exact: true }));
        await inspect("restored-hair");
        await category("props");
        await expect(card("accessory:petalHairClip")).toHaveAttribute("aria-pressed", "true");
        await activate(inspector);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        await expect(color).toHaveValue("#3E68BD");
        await expect(scale).toHaveValue(/^1\.30?$/u);
        await inspect("restored-clip");

        // 왼쪽 장식만 바꾼다. 오른쪽에는 직접 칠하고 크기를 조절한 동백이 남아야 한다.
        await activate(presets);
        await apply("accessory:lunarHairClip");
        await activate(inspector);
        const moon = editor.getByRole("textbox", { name: "별달 머리핀 초승달 유약 색 HEX 값" });
        const ribbon = editor.getByRole("textbox", { name: "교복 리본핀 리본 천 색 HEX 값" });
        await expect(moon).toHaveValue(/^#414b9b$/iu);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        await expect(color).toHaveValue("#3E68BD");
        await inspect("moon");
        await activate(presets);
        await apply("accessory:ribbonHairClip");
        await activate(inspector);
        await expect(ribbon).toHaveValue(/^#a53047$/iu);
        await expect(moon).toHaveCount(0);
        await inspect("ribbon");
        await activate(undo);
        await expect(ribbon).toHaveCount(0);
        await expect(moon).toHaveValue(/^#414b9b$/iu);
        await activate(redo);
        await expect(ribbon).toHaveValue(/^#a53047$/iu);
        await expect(moon).toHaveCount(0);
        await expect(right).toHaveAttribute("aria-pressed", "true");
        await expect(color).toHaveValue("#3E68BD");
        await expect(scale).toHaveValue(/^1\.30?$/u);
        assertClean();
      } finally {
        await info.attach("look-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
      }
    });
  });
}
