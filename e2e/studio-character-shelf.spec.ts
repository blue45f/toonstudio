import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { prepareDrawingGuest } from "./fixtures/studio-drawing-guest";
import { checkStageAssistantLayout, createStudioStageJourney, PREPARE } from "./helpers/studio-stage-journey";

test.use({
  viewport: { width: 375, height: 812 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true,
  serviceWorkers: "block", locale: "ko-KR", reducedMotion: "reduce",
});

test.describe("짧은 화면에서 캐릭터 만들기", () => {
  test.use({ viewport: { width: 320, height: 568 }, locale: "en-US", colorScheme: "dark", forcedColors: "active" });
  test.beforeEach(prepareDrawingGuest);

  test("두 줄짜리 헤어 이름을 골라도 설정과 만들기를 모두 누를 수 있다", async ({ page }, info) => {
    test.setTimeout(300_000);
    await page.addInitScript(() => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "en" }, version: 0 }));
      localStorage.setItem("toonstudio-studio-quick-start-dismissed", "1");
      localStorage.setItem("toonstudio-studio-mobile-hint-dismissed", "1");
      sessionStorage.setItem("toonstudio-compat-dismissed", "true");
    });
    await page.goto("/studio/character", { waitUntil: "domcontentloaded" });
    const studio = page.locator('[data-character-shaper="true"]:visible').first();
    await expect(studio.locator('[data-character-category="hair"]:visible').first()).toBeEnabled({ timeout: 220_000 });
    await studio.locator("[data-character-library-shortcut]").tap();
    await studio.locator("[data-character-library]").getByRole("button", { name: "Create character", exact: true }).tap();
    const drawer = page.locator("[data-character-creation-controls]");
    await drawer.locator("select").first().selectOption("gold-pony");
    const selected = drawer.locator('[data-character-style="gold-pony"]');
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => selected.locator("img").evaluate(img =>
      img instanceof HTMLImageElement ? img.naturalWidth : 0)).toBe(288);
    const settings = drawer.locator("[data-studio-vrm-generate] summary").first();
    const create = drawer.locator("[data-studio-vrm-generate-submit]");
    for (const button of [settings, create]) {
      await expect(button).toBeInViewport({ ratio: 0.99 });
      expect(await button.evaluate(node => {
        const r = node.getBoundingClientRect();
        return r.height >= 44 && [r.top + 2, r.bottom - 2].every(y =>
          node.contains(document.elementFromPoint(r.x + r.width / 2, y)));
      })).toBe(true);
    }
    await page.screenshot({ path: info.outputPath("character-style-compact.png") });
    await settings.tap();
    await expect(drawer.locator("[data-studio-vrm-generate-preview]")).toBeVisible();
  });
});

for (const [width, height] of [[375, 812], [320, 568]] as const) {
  test(width + "px 좁은 화면에서 얼굴·헤어·손·의상 후보를 찾고 적용할 대상을 바꾼다", async ({ page, baseURL }, info) => {
    test.setTimeout(420_000);
    const { prepare, diagnostics, openTool, assertClean } = createStudioStageJourney(baseURL, true);
    const studio = page.locator('[data-character-shaper="true"]');
    const presets = studio.locator("[data-character-phone-presets]");
    const list = presets.locator("[data-character-shelf-list]");
    const cards = list.locator("[data-character-slot-card]");
    const cameras = studio.getByRole("group", { name: "카메라 프리셋" });
    const zoom = async (name: string) => {
      const button = cameras.getByRole("button", { name, exact: true });
      await button.tap();
      await expect(button).toHaveAttribute("aria-pressed", "true");
    };
    const category = (id: string) => studio.locator('[data-character-category="' + id + '"]').tap();
    const examine = async (name: string) => {
      await page.screenshot({ path: info.outputPath(name + ".png") });
      await checkStageAssistantLayout(page, info, name, "character");
    };
    try {
      await prepare(page, "/studio/draft/character-shelf-" + randomUUID() + "?workspace=draw");
      await openTool(page, "vrm3d");
      await expect(studio.locator("[data-character-shaper-stage] canvas").first()).toBeVisible({ timeout: PREPARE });
      await expect(studio.locator('[data-character-dock-action="place-bg3d"]')).toBeEnabled({ timeout: PREPARE });

      await page.setViewportSize({ width, height });
      await category("face");
      await studio.locator('[data-character-subslot-tabs] [data-character-slot="face-shape"]').tap();
      await expect(presets).toBeVisible();
      await zoom("얼굴 줌");
      await examine("faces-" + width);
      const geometry = await studio.locator("[data-character-shaper-viewport]").evaluate(root => {
        const box = (selector: string) => {
          const element = root.querySelector(selector);
          if (!element) throw new Error("보기 버튼을 찾지 못했어요.");
          const { left, top, width, height, right, bottom } = element.getBoundingClientRect();
          return { left, top, width, height, right, bottom, exposed: element.contains(document.elementFromPoint(left + width / 2, top + height / 2)) };
        };
        return { stage: box("[data-character-shaper-stage]"), tools: box("[data-character-hud-tools-toggle]"),
          help: box("[data-character-gesture-guide-trigger]"), focus: box("[data-character-viewport-focus]") };
      });
      await info.attach("camera-tools-" + width, { contentType: "application/json", body: JSON.stringify(geometry) });
      expect(geometry.stage.height).toBeGreaterThan(94);
      for (const button of [geometry.tools, geometry.help]) {
        expect(button.exposed).toBe(true);
        expect(button.top).toBeGreaterThanOrEqual(geometry.focus.bottom);
        expect(button.left).toBeGreaterThan(geometry.stage.left + geometry.stage.width * 0.65);
      }
      if (width === 320) {
        const trigger = studio.locator("[data-character-gesture-guide-trigger]");
        await expect(trigger).toBeInViewport({ ratio: 0.99 });
        await trigger.tap();
        const tips = studio.locator("[data-character-gesture-guide]:not([data-brief])");
        await expect(tips).toBeInViewport({ ratio: 0.99 });
        await expect(tips).toBeVisible();
        expect((await tips.boundingBox())?.height).toBeGreaterThan(92);
        expect(await tips.evaluate(panel => panel.scrollHeight - panel.clientHeight)).toBe(0);
        await expect(tips.locator("li").last()).toBeInViewport({ ratio: 0.99 });
        await page.screenshot({ path: info.outputPath("gestures.png") });
        await tips.getByRole("button", { name: "확인" }).tap();
        await expect(tips).toHaveCount(0);
      }
      for (let index = 0; index < 3; index++) {
        await expect.soft(cards.nth(index)).toBeInViewport({ ratio: 0.97 });
      }
      const cameraRow = studio.locator("[data-character-shaper-camera-pill-bar]");
      const scrolled = await cameraRow.evaluate(row => {
        row.scrollLeft = row.scrollWidth;
        return row.scrollLeft;
      });
      expect(scrolled).toBeGreaterThan(0);
      await category("hair");
      await expect(cards.first()).toBeVisible();
      for (const name of ["헤어 정면", "헤어 측면", "헤어 후면"]) {
        await expect(cameras.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 0.98 });
      }
      await zoom("헤어 정면");
      const style = list.locator('[data-character-slot-card="hair:short"]');
      const sample = style.locator('[data-character-performance-render="hair:short"]');
      const angle = async (view: string) => {
        await expect(sample).toBeVisible({ timeout: PREPARE });
        await expect(sample).toHaveCSS("background-image", new RegExp("-hair-" + view + "[.]webp", "u"));
        await expect(sample).toBeInViewport();
      };
      await angle("front");
      await expect(cards.first().locator('[data-character-performance-render="hair:original"]')).toBeVisible();
      await expect(list.locator("[data-character-hair-render]")).toHaveCount(0);
      await examine("hair-" + width);
      await style.tap({ position: { x: 22, y: 22 } });
      await expect(style).toHaveAttribute("aria-pressed", "true", { timeout: PREPARE });
      await zoom("헤어 측면");
      await angle("profile");
      await examine("profile-" + width);
      await zoom("헤어 후면");
      await angle("back");
      await examine("hair-back-" + width);
      const compare = studio.locator("[data-character-shaper-compare]");
      await expect(compare).toBeEnabled({ timeout: PREPARE });
      await expect(compare).toContainText("비교");
      await compare.focus();
      await page.keyboard.down("Space");
      try {
        await expect(compare).toHaveAttribute("aria-pressed", "true");
        await expect(cameras.getByRole("button", { name: "헤어 후면" })).toHaveAttribute("aria-pressed", "true");
      } finally {
        await page.keyboard.up("Space");
      }
      await expect(compare).toHaveAttribute("aria-pressed", "false");
      await expect(style).toHaveAttribute("aria-pressed", "true");
      await studio.getByRole("button", { name: "실행 취소", exact: true }).tap();
      await expect(style).toHaveAttribute("aria-pressed", "false");
      await expect(cards.first()).toHaveAttribute("aria-pressed", "true");
      const star = list.locator("[data-character-favorite]").first();
      await star.tap();
      await expect(star).toHaveAttribute("aria-pressed", "true");
      await star.tap();
      await expect(star).toHaveAttribute("aria-pressed", "false");
      const search = presets.getByRole("searchbox");
      await search.tap();
      await expect(search).toBeFocused();
      await search.fill("찾을수없는헤어");
      await expect(cards).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("search-" + width + ".png") });
      await search.fill("");
      await search.blur();
      await expect(cards.first()).toBeVisible();
      const filters = presets.getByRole("button", { name: "필터", exact: true });
      await filters.tap();
      await expect(filters).toHaveAttribute("aria-expanded", "true");
      await examine("filters-" + width);
      await filters.tap();
      await expect(filters).toHaveAttribute("aria-expanded", "false");
      await category("pose");
      await presets.locator('[data-character-slot="pose"]').tap();
      await expect(cards.nth(1)).toHaveAttribute("data-character-slot-card", "pose:xp_wave_greeting");
      await examine("poses-" + width);
      await filters.tap();
      const poseGroup = presets.getByRole("combobox", { name: "포즈 종류" });
      await poseGroup.selectOption("sitting");
      await presets.getByRole("button", { name: /^필터/u }).tap();
      await expect(cards.first()).toHaveAttribute("data-character-slot-card", "pose:xp_chair_sit");
      await expect(cards.first()).toBeInViewport({ ratio: 0.99 });
      await examine("seated-" + width);
      await presets.locator('[data-character-slot="hand-pose"]').tap();
      const side = presets.getByRole("group", { name: "적용할 손" });
      await expect(side).toBeInViewport({ ratio: 0.99 });
      await expect(cards.first()).toBeInViewport({ ratio: 0.99 });
      await expect(cards.nth(2)).toBeInViewport({ ratio: 0.99 });
      const row = presets.locator("[data-character-hand-strip]");
      expect(await row.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
      for (const name of ["왼손", "오른손", "양손"]) {
        const button = side.getByRole("button", { name, exact: true });
        await button.tap();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        const example = list.locator('[data-character-performance-render="hand-pose:fist"]');
        const sheet = name === "오른손" ? "hand-right" : "hand-left";
        await expect(example).toHaveCSS("background-image", new RegExp("-" + sheet + "[.]webp"));
      }
      const both = side.getByRole("button", { name: "양손", exact: true });
      await both.press("ArrowLeft");
      await expect(side.getByRole("button", { name: "오른손" })).toBeFocused();
      await page.keyboard.press("End");
      await expect(both).toBeFocused();
      await zoom("왼손 확대");
      await examine("hands-" + width);
      if (width === 375) {
        const fist = list.locator('[data-character-slot-card="hand-pose:fist"]');
        const peace = list.locator('[data-character-slot-card="hand-pose:peace"]');
        const apply = async (name: string, card: typeof fist) => {
          await side.getByRole("button", { name, exact: true }).tap();
          await card.tap({ position: { x: 18, y: 18 } });
          await expect(card).toHaveAttribute("aria-pressed", "true");
        };
        await apply("왼손", fist);
        await apply("오른손", peace);
        await expect(cameras.getByRole("button", { name: "오른손 확대" })).toHaveAttribute("aria-pressed", "true");
        await expect(side).toBeInViewport({ ratio: 0.99 });
        await examine("right-hand-" + width);
        await side.getByRole("button", { name: "양손" }).tap();
        await expect(list.locator('[data-character-slot-card][aria-pressed="true"]')).toHaveCount(0);
        await apply("양손", fist);
        await studio.getByRole("button", { name: "실행 취소", exact: true }).tap();
        await expect(fist).toHaveAttribute("aria-pressed", "false");
        await side.getByRole("button", { name: "오른손" }).tap();
        await expect(peace).toHaveAttribute("aria-pressed", "true");
        await side.getByRole("button", { name: "왼손" }).tap();
        await expect(fist).toHaveAttribute("aria-pressed", "true");
        await expect(cameras.getByRole("button", { name: "왼손 확대" })).toHaveAttribute("aria-pressed", "true");
      }
      await zoom("전신");
      await category("outfit");
      await expect(presets.locator("[data-character-outfit-warning]")).toHaveCount(0);
      await examine("outfit-" + width);
      const show = presets.getByRole("button", { name: "실험 의상 표시" });
      await expect(show).toHaveCount(1);
      if (width === 320) {
        await show.tap();
        await expect(presets.locator("[data-character-outfit-warning]")).toHaveCount(1);
        await examine("garments-" + width);
      }
      assertClean();
    } finally {
      await info.attach("shelf-diagnostics", { body: JSON.stringify(diagnostics, null, 2), contentType: "application/json" });
    }
  });
}
