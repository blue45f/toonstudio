import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { dismissBetaEvent, installBetaEventDismissal } from "./public-page-event-gate.mjs";

/** 첫 앱 모듈이 아직 오지 않은 동안 실제 링크와 검색이 준비되는지 확인한다. */
export async function checkPublicOpening({ browser, origin, output, check, width, height }) {
  for (const home of [true, false]) {
    const surface = home ? "home" : "discover";
    const label = home ? "첫 원화와 바로 가기" : "한글 검색과 입력 위치";
    await check(`프로그램을 내려받는 동안 ${label} 유지 ${width}`, async () => {
      const context = await browser.newContext({
        viewport: { width, height }, deviceScaleFactor: width < 480 ? 3 : 1,
        locale: "ko-KR", serviceWorkers: "block", reducedMotion: "reduce",
      });
      const page = await context.newPage();
      await installBetaEventDismissal(page);
      let release;
      let held = false;
      const paused = new Promise((resolve) => { release = resolve; });
      const seen = new Set();
      const unused = new Set();
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/brand/ink-tide/scenes/courier-cover-")) seen.add(path);
        if (/\/assets\/(?:FloatingControls|public-site-wayfinder|DiscoverMoreTools)-[^/]+\.js$/u.test(path)) unused.add(path);
      });
      // 빌드에서는 진입 묶음, 개발 서버에서는 진입 원본이 앱의 시작이다.
      await page.route(/\/(?:assets\/index-[\w-]+\.js|src\/app\/main\.tsx)(?:\?|$)/u, async (route) => {
        held = true;
        await paused;
        await route.continue().catch(() => undefined);
      });
      try {
        await page.goto(origin + (home ? "/" : "/discover"), { waitUntil: "commit" });
        const early = page.locator(`#public-opening[data-surface="${surface}"]`);
        await expect(early).toBeVisible({ timeout: 15000 });
        await expect.poll(() => held, { timeout: 5000, message: "실제 앱 진입 파일 요청" }).toBe(true);
        await expect(early.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(early.locator('a[href="/studio"]')).toBeVisible();
        if (!home) await expect(early.getByRole("link", { name: "연재 관리" })).toHaveAttribute("href", "/production");
        const pending = early.locator('input[type="search"]');
        const boxes = async (surface) => surface.locator(".home-cover__narration, .home-cover__dock").evaluateAll((nodes) =>
          nodes.map((node) => { const { x, y, width, height } = node.getBoundingClientRect(); return [x, y, width, height]; }));
        let openingBoxes;
        if (home) {
          const draw = early.getByRole("link", { name: "그리기", exact: true });
          await expect(draw).toHaveAttribute("href", "/create");
          await expect(early.getByRole("link", { name: "팀 협업·승인 시작" })).toHaveAttribute("href", "/production");
          await expect(early.getByRole("link", { name: "작품 찾기" })).toHaveAttribute("href", "/discover");
          await expect.poll(() => early.locator(".opening-art").evaluate((art) => art.naturalWidth)).toBeGreaterThan(100);
          openingBoxes = await boxes(early);
          await draw.focus();
          await expect(draw).toBeFocused();
        } else {
          await expect(early.getByRole("search")).toHaveAttribute("action", "/search");
          const destinations = early.getByRole("navigation", { name: "작품 탐색 목적" }).locator("a");
          assert.deepEqual(await destinations.evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("href"))),
            ["/discover", "/explore", "/ranking", "/calendar", "/search"]);
          assert(await destinations.evaluateAll((tabs) => tabs.every((tab) => tab.offsetWidth >= 44 && tab.offsetHeight >= 44)),
            "데이터를 받기 전에도 탐색 메뉴가 손가락으로 누를 크기");
          // 카탈로그가 포함된 빌드에서는 앱 전환 때 같은 그림이 더 크게 그려지지 않아야 한다.
          const cover = early.locator(".opening-cover");
          if (await cover.count()) {
            await expect.poll(() => cover.locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
            assert(await cover.evaluate((frame) => {
              const image = frame.querySelector("img");
              return image.offsetWidth === frame.clientWidth && image.offsetHeight === frame.clientHeight;
            }), "첫 추천작의 표지가 처음부터 전체 영역을 채움");
          }
          await pending.fill("항구의 갈매기");
          await pending.evaluate((field) => {
            field.setSelectionRange(4, 6);
            field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
          });
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "준비 화면 가로 넘침");
        await page.screenshot({ path: `${output}/opening-${surface}-${width}.png`, animations: "disabled", scale: "css" });
        assert(held, "앱을 내려받기 전에 화면 사용");
        release();
        if (home) {
          const hero = page.locator('#root [data-home-band="hero"]');
          await expect(hero.locator('[data-home-action="draw"]')).toBeFocused({ timeout: 25000 });
          await expect(hero.locator(".home-cover__art")).toBeVisible();
          const mountedBoxes = await boxes(hero);
          assert.equal(mountedBoxes.length, 2);
          assert(mountedBoxes.every((box, index) => box.every((value, dimension) =>
            Math.abs(value - openingBoxes[index][dimension]) <= 2)), "첫 화면에서 제목과 동작 영역의 위치·크기가 유지됨");
          assert.equal(unused.size, 0, "숨겨진 설정과 접힌 도구는 첫 화면에서 내려받지 않음");
          assert.equal(seen.size, 1, "같은 첫 원화를 재사용");
        } else {
          const search = page.locator("#root .discover-hub-search-form input");
          await expect(search).toBeAttached({ timeout: 25000 });
          await expect(pending).toBeFocused();
          await pending.evaluate((field) => field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
          await expect(search).toHaveValue("항구의 갈매기");
          await expect(search).toBeFocused();
          assert.equal(unused.size, 0, "숨겨진 설정과 접힌 도구는 첫 화면에서 내려받지 않음");
          await expect.poll(() => search.evaluate((field) => [field.selectionStart, field.selectionEnd])).toEqual([4, 6]);
          assert.equal(seen.size, 0, "탐색에서는 홈 원화를 받지 않음");
          assert.equal(new URL(page.url()).search, "", "입력 중인 검색어를 주소로 보내지 않음");
          await search.press("Enter");
          await expect.poll(() => new URL(page.url()).pathname).toBe("/search");
          assert.equal(new URL(page.url()).searchParams.get("q"), "항구의 갈매기");
        }
        await expect(page.locator("#public-opening")).toHaveCount(0);
      } finally {
        release();
        await context.close();
      }
    });
  }
  await check(`내 작업에서 연재 관리까지 한 번에 이동 ${width}`, () =>
    checkSeriesNavigation({ browser, origin, output, width, height }));
  if (width < 1024) {
    await check("모바일 메뉴와 화면 폭 전환 후 PC 메뉴·밑줄·키보드 복원", () =>
      checkResponsivePrimaryNavigation({ browser, origin, width, height }));
  }
}

/** CSS로 숨겼던 PC 메뉴는 모바일에서 만들지 않고, 다시 필요한 폭에서 동작까지 복원한다. */
async function checkResponsivePrimaryNavigation({ browser, origin, width, height }) {
  const context = await browser.newContext({
    viewport: { width, height }, locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    await page.goto(origin + "/discover", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#root .discover-hub-search-form input")).toBeVisible({ timeout: 30000 });
    await expect(page.locator("#public-opening")).toHaveCount(0);
    await dismissBetaEvent(page);
    const primary = page.locator(".site-header__primary");
    await expect(primary).toHaveCount(0);
    await page.setViewportSize({ width: 1023, height });
    await expect(primary).toHaveCount(0);
    await page.setViewportSize({ width: 1024, height });
    await expect(primary).toBeVisible();
    await expect(primary.locator("a.site-header__primary-link")).toHaveCount(5);
    await expect(primary.locator('svg.site-header__primary-icon[aria-hidden="true"]')).toHaveCount(5);
    await expect(page.locator(".site-bottom-tabs")).toHaveCount(0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "1024px 상단 탐색 가로 넘침");
    await expect(primary.locator('[data-navigation-entry="explore"]')).toHaveAttribute("aria-current", "page");
    await expect.poll(() => primary.locator(".site-header__ink").evaluate((ink) =>
      Number(ink.style.getPropertyValue("--ink-w")) > 0 && getComputedStyle(ink).opacity === "1"),
    { message: "PC 메뉴를 처음 마운트한 뒤 현재 구역의 밑줄을 측정함" }).toBe(true);
    assert.deepEqual(await primary.locator("[data-navigation-entry]").evaluateAll((links) =>
      links.map((link) => link.dataset.navigationEntry)), ["studio", "market", "explore", "community", "learn"]);
    const studio = primary.locator('[data-navigation-entry="studio"]');
    await studio.focus();
    await studio.press("ArrowDown");
    await expect(primary.locator('.site-header__panel a[href="/production#review-inbox"]')).toBeFocused();
    await expect(primary.locator('.site-header__panel a[href="/production"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(studio).toBeFocused();
    await expect(studio).toHaveAttribute("aria-expanded", "false");
    await page.setViewportSize({ width, height });
    await expect(primary).toHaveCount(0);
    const menu = page.locator('.site-bottom-tabs [data-mobile-tab="all-menu"]');
    await expect(menu).toBeVisible();
    await menu.focus();
    await menu.press("Enter");
    await expect(page.locator('[data-site-menu-panel="true"][role="dialog"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "화면 폭 전환 후 가로 넘침");
  } finally {
    await context.close();
  }
}

/** 공개 화면에서 연재 관리로 이동하고, 펼친 메뉴를 닫으면 원래 머리 링크로 돌아간다. */
async function checkSeriesNavigation({ browser, origin, output, width, height }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: width < 480 ? 3 : 1,
    locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    const cover = page.locator(".home-cover__art");
    await expect(cover).toBeVisible({ timeout: 25000 });
    await expect.poll(() => cover.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    await dismissBetaEvent(page);
    await page.evaluate(() => document.fonts.ready);
    const mobile = width < 1024;
    const menu = page.getByRole("navigation", { name: mobile ? "빠른 이동" : "주요 메뉴", exact: true });
    const links = menu.locator(mobile ? "a[data-mobile-tab]" : "a.site-header__primary-link");
    await expect(links).toHaveCount(mobile ? 4 : 5);
    const destinations = await links.evaluateAll((rows) => rows.map((entry) => entry.getAttribute("href")));
    assert.deepEqual(destinations, mobile
      ? ["/", "/create", "/studio", "/production"]
      : ["/studio", "/market", "/discover", "/community", "/learn"]);
    const mark = page.locator(".site-header__brand .toonstudio-wordmark__ink");
    await expect(mark).toBeVisible();
    await expect.poll(() => mark.evaluate((svg) => {
      const { width, height } = svg.getBoundingClientRect();
      return width >= 80 && height >= 16 && Math.abs(width / height - 5) < 0.05;
    })).toBe(true);
    await page.screenshot({ scale: "css", path: `${output}/first-${width}.png`, animations: "disabled" });
    if (!mobile) {
      const studio = menu.getByRole("link", { name: "내 작업", exact: true });
      await expect(studio).toBeVisible();
      await expect(studio).toBeInViewport();
      await studio.focus();
      await expect(studio).toBeFocused();
      // 제목, 사용자 데이터나 주소를 남기지 않고 실제 초점 순서만 기록한다.
      await menu.evaluate((root) => {
        const describe = (element) => element?.matches(".site-header__primary-link") ? "trigger"
          : element?.matches(".site-header__panel-link") ? "child" : "other";
        for (const name of ["focusin", "focusout", "keydown"]) {
          root.addEventListener(name, (event) => {
            const next = (root.dataset.checkFocus ?? "") + "/" + name + "-" + describe(event.target);
            root.dataset.checkFocus = next.slice(-180);
          }, true);
        }
      });
      await page.keyboard.press("ArrowDown");
      const firstChild = menu.locator('.site-header__panel a[href="/production#review-inbox"]');
      await expect(studio).toHaveAttribute("aria-expanded", "true");
      await expect(firstChild).toBeVisible();
      await expect(firstChild.locator('xpath=ancestor::*[@data-keyboard-open="true"]')).toHaveCount(1);
      await expect(firstChild).toBeFocused();
      await expect(firstChild).toBeInViewport();
      const series = menu.locator('.site-header__panel a[href="/production"]');
      await expect(series).toBeVisible();
      await expect(menu.locator('.site-header__panel a[href="/studio/publish"]')).toBeVisible();
      await expect(menu.locator('.site-header__panel a[href="/publish"]')).toBeVisible();
      await page.screenshot({ scale: "css", path: `${output}/management-${width}.png`, animations: "disabled" });
      await page.keyboard.press("Escape");
      await expect(studio).toBeFocused();
      await expect(studio).toHaveAttribute("aria-expanded", "false");
      await page.keyboard.press("ArrowDown");
      await expect(series).toBeVisible();
      await series.click();
    } else {
      const series = menu.getByRole("link", { name: "연재 관리", exact: true });
      await expect(series).toBeVisible();
      await expect(series).toHaveAttribute("href", "/production");
      await expect(series).toBeInViewport();
      await series.press("Enter");
    }
    await expect(page).toHaveURL(origin + "/production");
    const wall = page.getByRole("region", { name: "이번 주 원고 벽", exact: true });
    await expect(wall.locator('a[href="/production/projects/sample-project/episodes/episode-12"]')).toBeVisible({ timeout: 30000 });
    await page.goBack();
    await expect(cover).toBeVisible({ timeout: 25000 });
  } finally {
    await context.close();
  }
}
