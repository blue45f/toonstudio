import AxeBuilder from "@axe-core/playwright";

import { THEME_STORAGE_KEY } from "../apps/web/src/shared/lib/theme-presets";

import { expect, test } from "./fixtures/non-studio-test";

import type { Page } from "@playwright/test";

async function ready(page: Page, path: string, title: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => [...document.querySelectorAll("h1")].some((heading) => heading.getBoundingClientRect().height >= 16 && heading.getBoundingClientRect().width >= 40));
  await expect(page.getByRole("heading", { name: title, level: 1, exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function bounded(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

async function bodyPalette(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("계산된 UI 색상 검증에 필요한 Canvas2D를 열지 못했습니다.");
    const rgba = (color: string) => {
      if (!CSS.supports("color", color)) throw new Error(`해석할 수 없는 UI 색상: ${color}`);
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    };
    const luminance = (color: readonly number[]) => color.slice(0, 3).reduce((sum, value, index) => {
      const channel = value / 255;
      return sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
    }, 0);
    const root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
    const background = rgba(body.backgroundColor), foreground = rgba(body.color);
    const paletteBackground = rgba(root.getPropertyValue("--color-canvas").trim());
    const paletteForeground = rgba(root.getPropertyValue("--color-fg").trim());
    const backgroundLuminance = luminance(background), foregroundLuminance = luminance(foreground);
    return {
      background, foreground, backgroundLuminance, foregroundLuminance,
      followsPalette: background.every((value, index) => value === paletteBackground[index])
        && foreground.every((value, index) => value === paletteForeground[index]),
      contrast: (Math.max(backgroundLuminance, foregroundLuminance) + 0.05) / (Math.min(backgroundLuminance, foregroundLuminance) + 0.05),
    };
  });
}

test("설정 타일은 주소·새로고침과 키보드 초점을 유지한다", async ({ page }) => {
  await ready(page, "/settings?project=keep", "설정");
  const choices = page.getByRole("tablist");
  await expect(choices.getByRole("tab")).toHaveText(["화면", "소리", "언어", "데이터", "계정"]);
  const appearance = choices.getByRole("tab", { name: "화면", exact: true });
  const data = choices.getByRole("tab", { name: "데이터", exact: true });
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await data.click();
  await expect(page).toHaveURL(/project=keep&view=data/u);
  await expect(data).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveCount(1);
  await page.keyboard.press("Home");
  await expect(appearance).toBeFocused();
  await expect(page).toHaveURL(/project=keep&view=display/u);
  await page.goBack();
  await expect(data).toHaveAttribute("aria-selected", "true");
  await expect(data).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("데이터");
  await expect(page).toHaveURL(/project=keep&view=data/u);
  await page.goForward();
  await expect(appearance).toBeFocused();
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(appearance).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toHaveAccessibleName("화면");
  await bounded(page);
});

test("API 키는 고른 서비스만 편집하고 미저장 입력과 복귀 문맥을 유지한다", async ({ page }) => {
  await ready(page, "/settings/api-keys?project=keep", "API 키");
  await expect(page.locator('input[type="password"]:visible')).toHaveCount(0);
  await page.getByRole("link", { name: /Unsplash 키.*미연결/u }).click();
  const input = page.getByLabel("Access Key 붙여넣기");
  await input.fill("draft-placeholder-only");
  await expect(page.locator('input[type="password"]:visible')).toHaveCount(1);
  await page.getByRole("link", { name: "다른 서비스 선택" }).click();
  await page.goBack();
  await expect(input).toHaveValue("draft-placeholder-only");
  expect(new URL(page.url()).searchParams.get("project")).toBe("keep");
  await bounded(page);
});

test("전 페이지 공통 목적 화면은 세 테마에서 읽기·초점·접근성을 유지한다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "none", contrast: "no-preference" });
  for (const [path, title] of [["/settings", "설정"], ["/settings/api-keys", "API 키"], ["/developers", "개발자"], ["/about/technology/story", "제작 스토리"]]) {
    await ready(page, path, title);
    const palettes = new Set<string>();
    for (const mode of ["dark", "light", "contrast"]) {
      await page.evaluate(({ key, mode }) => {
        const oldValue = localStorage.getItem(key);
        const newValue = JSON.stringify({ state: { preference: mode, studioPreference: "inherit" }, version: 0 });
        localStorage.setItem(key, newValue);
        window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue, storageArea: localStorage }));
      }, { key: THEME_STORAGE_KEY, mode });
      await expect(page.locator("html")).toHaveAttribute("data-design-theme", mode);
      await expect(page.locator("html")).toHaveAttribute("data-theme", mode === "light" ? "light" : "dark");
      await expect(page.locator("html")).toHaveAttribute("data-contrast", mode === "contrast" ? "more" : "standard");
      await expect.poll(async () => (await bodyPalette(page)).followsPalette).toBe(true);
      const palette = await bodyPalette(page);
      expect(palette.background[3]).toBe(255);
      expect(palette.foreground[3]).toBe(255);
      expect(palette.contrast, `${path} ${mode} 본문 전경/배경 대비`).toBeGreaterThanOrEqual(mode === "contrast" ? 7 : 4.5);
      expect(palette.backgroundLuminance > palette.foregroundLuminance).toBe(mode === "light");
      palettes.add(JSON.stringify([palette.background, palette.foreground]));
      const result = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(result.violations, `${path} ${mode}`).toEqual([]);
      await bounded(page);
    }
    expect(palettes.size, `${path}의 세 테마가 서로 다른 실제 팔레트인지`).toBe(3);
  }
});

test("좁은 발표 화면에서는 진행 표시와 키보드 목차를 분리한다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/ir/present", { waitUntil: "domcontentloaded" });
  const progress = page.getByRole("progressbar", { name: "발표 진행" });
  await expect(progress).toBeVisible();
  await expect(page.getByRole("button", { name: /번 씬 —/u })).toHaveCount(0);

  const tools = page.getByRole("button", { name: "발표 도구", exact: true });
  await tools.focus();
  await page.keyboard.press("Enter");
  const chapters = page.getByRole("button", { name: "목차", exact: true });
  await chapters.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "발표 목차" });
  const nextScene = dialog.getByRole("button", { name: /예비 창업 도전자 소개/u });
  await expect(nextScene).toBeVisible();
  expect((await nextScene.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await nextScene.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(progress).toHaveAttribute("value", "2");
  // 도구 모음은 닫히고, 초점은 그것을 연 단추로 돌아온다.
  await expect(chapters).toBeHidden();
  await expect(tools).toBeFocused();
  await bounded(page);
});

test("모바일에서 이벤트 문구를 즉시 읽고 한 글자 검색어도 누를 수 있다", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/events", { waitUntil: "domcontentloaded" });
  const card = page.locator("article").filter({ has: page.getByRole("heading", { name: /6개월 무료/u }) }).first();
  await expect(card).toBeVisible();
  expect(await card.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");

  // 그림 타일은 짧은 검색어를 품고 있고, 누르면 그 말이 곧 검색어가 된다.
  for (const [label, query] of [[/^하루 드로잉/u, "꽃"], [/^도자기 도시/u, "도자기"]] as const) {
    await page.goto("/research/open-creation", { waitUntil: "domcontentloaded" });
    const topic = page.getByRole("group", { name: "바로 시작하는 콘텐츠 기획", exact: true }).getByRole("button", { name: label });
    await expect(topic).toBeVisible();
    const hitArea = await topic.boundingBox();
    expect(hitArea?.width).toBeGreaterThanOrEqual(44);
    expect(hitArea?.height).toBeGreaterThanOrEqual(44);
    await topic.click();
    await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(query);
  }
  await page.getByRole("searchbox", { name: "찾을 소재", exact: true }).fill("용");
  const submit = page.getByRole("button", { name: "무료 자료 검색", exact: true });
  const submitArea = await submit.boundingBox();
  expect(submitArea?.width).toBeGreaterThanOrEqual(44);
  expect(submitArea?.height).toBeGreaterThanOrEqual(44);
  await submit.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe("용");
});

test("더보기 계열 메뉴는 화면 폭 전환 뒤에도 열림 상태와 닫기 초점을 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/learn", { waitUntil: "domcontentloaded" });
  const filter = page.getByRole("button", { name: "거르기", exact: true });
  await expect(filter).toBeVisible();
  await filter.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  const sheet = page.getByRole("dialog", { name: "거르기" });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(filter).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(filter).toBeVisible();
});
