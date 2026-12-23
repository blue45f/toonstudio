import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

import { chromium, expect } from "@playwright/test";
import { assertFolioAccount, assertFolioJourney, assertMobileShell } from "./lib/ink-tide-browser-contract.mjs";
import { assertStudioWorkspaceHome } from "./lib/studio-workspace-browser-contract.mjs";
import { assertHomeStoryJourney, assertPublicCreatorHome, assertPublicHomeCoverLayout, assertPublicHomeStage } from "./lib/public-home-browser-contract.mjs";
import { assertPublicMobileNavigation } from "./lib/public-navigation-browser-contract.mjs";
import { installBetaEventDismissal } from "./lib/public-page-event-gate.mjs";

const origin = process.env.PUBLIC_WEBTOON_ORIGIN || "http://127.0.0.1:5281";
assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Interactive fault-injection checks only run against a local candidate');
const output = 'artifacts/public-site-experience';
await mkdir(output, { recursive: true });
const results = [];
const browser = await chromium.launch();

async function check(name, run) {
  try {
    await run();
    results.push({ name, status: 'passed' });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, status: 'failed', error: String(error) });
    console.error(`FAIL ${name}: ${error}`);
  }
}

try {
  for (const width of [1440, 390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 960 }, locale: 'ko-KR', reducedMotion: 'reduce', serviceWorkers: 'block' });
    await context.addInitScript(() => localStorage.setItem('toonstudio-lang', JSON.stringify({ state: { lang: 'ko' }, version: 0 })));
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    await check(`connected journey and history ${width}`, async () => {
      await page.goto(`${origin}/learn`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main h1')).toHaveCount(1);
      // 본문 아래에 '다음 작업' 줄을 덧붙이지 않는다. 다음 걸음은 강의 목록의 카드다.
      await expect(page.getByRole('navigation', { name: '다음 작업', exact: true })).toHaveCount(0);
      const next = page.getByRole('group', { name: '강의 목록', exact: true }).getByRole('link').last();
      await expect(next).toHaveAttribute('href', /^\/learn\/lessons\/[a-z-]+/u);
      await next.scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
      const position = await page.evaluate(() => window.scrollY);
      assert(position > 100, 'History test must start away from the top');
      await page.screenshot({ path: `${output}/next-steps-${width}.png`, animations: 'disabled', timeout: 20000 });
      await next.click();
      await expect(page).toHaveURL(/\/learn\/lessons\/[a-z-]+/u);
      await expect(page.locator('main h1')).toHaveCount(1);
      await page.goBack();
      await expect(page).toHaveURL(/\/learn$/u);
      await expect.poll(async () => Math.abs(await page.evaluate(() => window.scrollY) - position), { timeout: 8000 }).toBeLessThan(25);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    });
    await check(`세부 화면을 직접 열면 선택한 도구와 본문을 표시 ${width}`, async () => {
      // 전체 순회에서 간헐적으로 본문을 찾지 못한 주소를 입력이나 제출 없이 별도로 확인한다.
      await page.goto(`${origin}/fortune/compatibility`, { waitUntil: 'domcontentloaded' });
      const main = page.locator('#main-content');
      await expect(main).toBeVisible({ timeout: 15000 });
      await expect(main.getByRole('heading', { name: '인연 궁합', exact: true }).first()).toBeVisible({ timeout: 15000 });
      assert.equal(new URL(page.url()).pathname, '/fortune/compatibility');
      await page.evaluate(() => document.fonts.ready);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    });
    await check(`single current navigation stays visible ${width}`, async () => {
      if (width < 768) {
        await page.goto(`${origin}/community`, { waitUntil: 'domcontentloaded' });
        await assertPublicMobileNavigation(page, '/community');
        await page.screenshot({ path: `${output}/community-${width}.png`, animations: 'disabled', timeout: 20000 });
        return;
      }
      await page.goto(`${origin}/learn`, { waitUntil: 'domcontentloaded' });
      const primary = page.getByRole('navigation', { name: '주요 메뉴', exact: true });
      const active = primary.locator('.site-header__primary-link[aria-current]');
      await expect(active).toHaveCount(1);
      await expect(active).toHaveAttribute('href', '/learn');

      // 전체 메뉴의 '커뮤니티 · 쉬어가기' 묶음에서도 커뮤니티에 들어간다.
      const trigger = page.getByRole('banner').getByRole('button', { name: '전체 메뉴', exact: true });
      const dialog = page.getByRole('dialog', { name: '전체 메뉴', exact: true });
      const menu = dialog.getByRole('navigation', { name: '전체 서비스 메뉴', exact: true });
      const group = menu.locator('[data-menu-group="connect"]');
      const tile = menu.locator('[data-menu-opener="connect"]').getByRole('button');
      const community = group.getByRole('link', { name: '커뮤니티', exact: true });
      await trigger.press('Enter');
      await expect(dialog).toBeVisible();
      await expect(group).toBeHidden();
      await expect(tile).toHaveAccessibleName(/커뮤니티 · 쉬어가기/u);
      await tile.press('Enter');
      await expect(community).toBeVisible();
      await expect(community).toHaveAttribute('href', '/community');
      await community.press('Enter');
      await expect(page).toHaveURL(`${origin}/community`);
      await expect(dialog).toHaveCount(0);

      // 현재 위치는 주 메뉴와 다시 연 전체 메뉴의 각 영역에서 한 번씩 표시된다.
      await expect(page.locator('.public-site-journey')).toHaveCount(0);
      await expect(primary).toBeVisible();
      await expect(active).toHaveCount(1);
      await expect(active).toHaveAttribute('href', '/community');
      await expect(active).toHaveAttribute('aria-current', 'page');
      await trigger.press('Enter');
      await expect(dialog).toBeVisible();
      await expect(menu.locator('[data-current-group="true"]')).toHaveCount(1);
      await expect(group).toHaveAttribute('data-current-group', 'true');
      // 첫 화면에서는 타일 하나, 묶음 안에서는 링크 하나만 현재로 보인다.
      await expect(menu.locator('[aria-current]:visible')).toHaveCount(1);
      await expect(menu.locator('[data-menu-opener="connect"]')).toHaveAttribute('aria-current', 'true');
      await tile.press('Enter');
      await expect(community).toBeVisible();
      await expect(menu.locator('a[aria-current]')).toHaveCount(1);
      await expect(community).toHaveAttribute('aria-current', 'page');
      await page.screenshot({ path: `${output}/community-${width}-all-menu.png`, animations: 'disabled', timeout: 20000 });
      // 묶음 안의 Escape는 한 단계 뒤(타일)로, 다시 누르면 메뉴를 닫고 단추로 돌아온다.
      await page.keyboard.press('Escape');
      await expect(group).toBeHidden();
      await expect(tile).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await page.screenshot({ path: `${output}/community-${width}.png`, animations: 'disabled', timeout: 20000 });
    });
    await check(`search filter focus and 404 recovery ${width}`, async () => {
      await page.goto(`${origin}/__public-experience-not-found__`, { waitUntil: 'domcontentloaded' });
      // 길을 잃은 화면에는 돌아갈 길 하나만 둔다.
      await expect(page.locator('main h1')).toHaveText('없는 쪽이에요');
      const home = page.getByRole('main').getByRole('link', { name: '홈으로', exact: true });
      await expect(home).toHaveAttribute('href', '/');
      const homeBox = await home.boundingBox();
      assert(homeBox && Math.min(homeBox.width, homeBox.height) >= 44, '홈으로 돌아가는 단추는 44px 이상');
      await home.press('Enter');
      await expect(page).toHaveURL(`${origin}/`);
      await expect(page.locator('[data-reference-dashboard="true"]')).toBeVisible({ timeout: 30000 });
      const query = '마법';
      await page.goto(`${origin}/search?q=${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: '작품 검색', level: 1, exact: true })).toBeVisible({ timeout: 20000 });
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('#search-explorer-query')).toHaveValue(query);
      // 검색 조건으로 건너뛰는 길은 그림 머리의 ⋯ 안에 있다.
      const more = page.locator('main .scene-head__more');
      await expect(more).toHaveAccessibleName('더보기');
      await more.press('Enter');
      const menu = page.locator('.more-menu__popover[role="menu"], .more-menu__sheet[role="dialog"]');
      const filters = menu.locator('a[href$="#toonstudio-search-explorer-top"]');
      await expect(filters).toBeVisible();
      await filters.focus();
      await expect(filters).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#toonstudio-search-explorer-top')).toBeFocused();
      const top = await page.locator('#toonstudio-search-explorer-top').evaluate((element) => element.getBoundingClientRect().top);
      assert(top >= 0, 'Filter destination must not be above the viewport');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    });
    await check(`decorations stay out of account and legal workflows ${width}`, async () => {
      for (const route of ['/settings', '/library', '/privacy', '/terms']) {
        await page.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('#main-content')).toBeVisible();
        // 정책 문서는 공개 GNB·푸터를 공유하지만 홍보/다음 작업 패널은 주입하지 않는다.
        await expect(page.locator('[data-public-experience="atelier"]')).toHaveCount(['/privacy', '/terms'].includes(route) ? 1 : 0);
        await expect(page.locator('[data-testid="public-site-next"], .public-site-demo, .site-creation-compass')).toHaveCount(0);
        await expect(page.locator('main h1')).toHaveCount(1);
      }
    });
    await check(`home color treatment and footer availability ${width}`, async () => {
      await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
      await assertPublicCreatorHome(page);
      // 홈의 1차 행동은 첫 컷의 그리기 단추다. 이 버튼만 강조색 면을 갖는다(색이나 이미지 중 하나는 있어야 한다).
      const surface = await page.locator('.home-cover__start').evaluate((element) => {
        const style = getComputedStyle(element);
        return { color: style.backgroundColor, image: style.backgroundImage };
      });
      assert((surface.color !== 'rgba(0, 0, 0, 0)' && surface.color !== 'transparent') || surface.image !== 'none',
        'The primary action must retain its theme surface');
      await expect(page.locator('footer')).toBeAttached({ timeout: 5000 });
      await page.screenshot({ path: `${output}/home-${width}.png`, animations: 'disabled', timeout: 20000 });
      // Theme fixture verifies contrast/layout without claiming the preference UI was tested.
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await page.goto(`${origin}/research`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main h1')).toHaveCount(1);
      await page.screenshot({ path: `${output}/research-${width}.png`, animations: 'disabled', timeout: 20000 });
    });
    await check(`home panel selection and captions ${width}`, async () => {
      const media = [];
      const observe = (request) => { if (/\.mp4(?:\?|$)/u.test(request.url())) media.push(request.url()); };
      page.on("request", observe);
      try {
        await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
        await expect(page.locator(".home-cover__art")).toBeVisible({ timeout: 30000 });
        await assertHomeStoryJourney(page, { name: String(width), output, videoRequests: media });
      } finally {
        page.off("request", observe);
      }
    });
    await check(`home start choices lead to drawing, story and team work ${width}`, async () => {
      await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
      const dashboard = page.locator('[data-reference-dashboard="true"]');
      await expect(dashboard).toBeVisible({ timeout: 30000 });
      // 첫 컷 아래 장면 컷 셋이 그리기·이야기·함께 만들기로 이어진다.
      const start = dashboard.locator('[data-home-band="start"]');
      await expect(start).toBeVisible();
      await expect(start.locator('a[href^="/create?intent=my-story"]')).toHaveCount(1);
      await expect(start.locator('a[href="#home-try"]')).toHaveCount(1);
      await expect(start.locator('a[href="/production/projects/sample-project/overview"]')).toHaveCount(1);
      // 그리기 단추는 스크립트가 꺼져 있어도 시작 화면으로 가는 주소를 갖는다.
      await expect(dashboard.locator('.home-cover__start')).toHaveAttribute('href', '/create');
      await expect(page.locator('main h1')).toHaveCount(1);
    });
    await check(`personal workspace remains distinct from the public home ${width}`, async () => {
      // 개인 작업공간은 게스트 신원이 있어야 열리고(없으면 계정 안내가 먼저 뜬다), 처음 여는 작업 투어·만화 인트로는
      // 닫기 후 초점을 가져가므로 목록형(classic) 작업공간으로 연다(verify-purpose-first-home과 같은 조건).
      // 다른 공개 검사에 영향이 없도록 이 검사 안에서만 심고 끝나면 지운다.
      const seeds = {
        'toonstudio-guest-session-v1': { id: 'guest_e2e-public-site', createdAt: Date.now() },
        'toonstudio-creator-experience-mode-v1': { mode: 'classic' },
      };
      await page.goto(`${origin}/about`, { waitUntil: 'domcontentloaded' });
      await page.evaluate((entries) => { for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, JSON.stringify(value)); }, seeds);
      try {
        await page.goto(`${origin}/home`, { waitUntil: 'domcontentloaded' });
        await assertStudioWorkspaceHome(page);
      } finally {
        await page.evaluate((keys) => { for (const key of keys) localStorage.removeItem(key); }, Object.keys(seeds));
      }
    });
    await check(`no studio preview or creation band below public pages ${width}`, async () => {
      // 작업실 체험 데모는 홈의 도구 소개 칸에만 둔다. 다른 공개 화면 아래에는 그리지 않는다.
      await page.goto(`${origin}/about`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.locator('details.public-site-demo, [data-testid="atelier-workbench"], .site-creation-compass')).toHaveCount(0);
    });
    await context.close();
  }
  await check("tablet navigation, home, task search and start artwork", async () => {
    const context = await browser.newContext({ locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block" });
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    try {
      await page.setViewportSize({ width: 820, height: 1024 });
      await page.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
      await expect(page.locator(".home-cover__art")).toBeVisible({ timeout: 30000 });
      await page.evaluate(() => document.fonts.ready);
      for (const width of [820, 1023, 1024, 1179, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const header = page.locator('[data-site-chrome="header"][data-site-home="true"]');
        const primary = header.locator(".site-header__primary");
        const mobile = page.locator('nav.site-bottom-tabs button[data-mobile-tab="all-menu"]');
        if (width < 1024) {
          await expect(mobile).toBeVisible();
          await expect(primary).toBeHidden();
          await expect(header.locator(".site-header__search")).toBeHidden();
        } else {
          await expect(primary).toBeVisible();
          await expect(header.locator(".site-header__search")).toBeVisible();
          await expect(mobile).toBeHidden();
        }
        await assertPublicHomeStage(page);
        await assertPublicHomeCoverLayout(page);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `가로 넘침 ${width}`);
        await page.screenshot({ path: `${output}/navigation-${width}.png`, animations: "disabled" });
      }
      await page.setViewportSize({ width: 820, height: 1024 });
      await page.locator('nav.site-bottom-tabs button[data-mobile-tab="all-menu"]').click();
      const menu = page.getByRole("dialog", { name: "전체 메뉴" });
      const search = menu.getByRole("searchbox");
      await search.fill("ㄴㅂㄴㄱ");
      await expect(menu.locator('a[href="/studio/publish"]')).toBeVisible();
      await expect(menu.locator('a[href="/studio/export"]')).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.goto(`${origin}/create`, { waitUntil: "domcontentloaded" });
      const choices = page.getByTestId("create-start-persona-guide");
      await expect(choices).toBeVisible({ timeout: 30000 });
      const draw = choices.getByRole("button", { name: "그리기", exact: true });
      const story = choices.getByRole("link", { name: "이야기부터 쓰기", exact: true });
      await expect(story).toHaveAttribute("href", "/create?intent=my-story");
      await expect(draw).toBeEnabled();
      await expect.poll(() => choices.locator("img").evaluateAll((images) =>
        images.filter((image) => image.complete && image.naturalWidth > 0).length)).toBe(2);
      for (const width of [1440, 820, 390, 320]) {
        await page.setViewportSize({ width, height: width >= 820 ? 900 : 812 });
        await expect(draw).toBeVisible();
        await expect(story).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `새 작품 가로 넘침 ${width}`);
        await page.screenshot({ path: `${output}/create-${width}.png`, animations: "disabled" });
      }
    } finally {
      await context.close();
    }
  });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    await assertFolioJourney({ browser, origin, output, check, ...viewport });
    await assertFolioAccount({ browser, origin, output, check, ...viewport });
  }
  // 공개 화면 관찰에서는 작업실 경로를 차단한다. 합성 방문자로 연 로컬 빌드에서는
  // 옛 북마크가 작업실로 넘어가는 첫 주소와 유지해야 하는 작업 조건을 따로 확인한다.
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: width > 480 ? 1000 : 844 }, locale: "ko-KR",
      reducedMotion: "reduce", serviceWorkers: "block",
    });
    try {
      for (const [path, target, suffix] of [
        ["/ai", "/studio/ai-lab", "?view=local#guide"],
        ["/canvas", "/studio/canvas", "?uiMode=focus&startTool=draw#page-2"],
        ["/manual", "/studio/manual", "?q=pen#brush"],
        ["/motion-webtoon", "/studio/motion-webtoon", ""],
        ["/draw-app", "/studio", ""],
      ]) {
        await check(`옛 북마크 ${path}에서 작업실로 이동 ${width}`, async () => {
          const page = await context.newPage();
          try {
            const destinations = [];
            page.on("framenavigated", (frame) => {
              if (frame !== page.mainFrame()) return;
              const url = new URL(frame.url());
              if (url.origin === new URL(origin).origin && (url.pathname === "/studio" || url.pathname.startsWith("/studio/"))) {
                destinations.push(url.pathname + url.search + url.hash);
              }
            });
            await page.goto(origin + path + suffix, { waitUntil: "commit" });
            if (path === "/draw-app") {
              await expect.poll(() => destinations.length, { timeout: 20000 }).toBeGreaterThan(0);
              const first = new URL(destinations[0], origin);
              assert.equal(first.pathname, target);
              assert.deepEqual(Object.fromEntries(first.searchParams), {
                drawingShell: "app", uiMode: "focus", startTool: "draw", source: "pwa",
              });
            } else {
              await expect.poll(() => destinations[0], { timeout: 20000 }).toBe(target + suffix);
            }
            const main = page.locator("#main-content");
            await expect(main).toBeVisible({ timeout: 40000 });
            await expect.poll(() => main.evaluate((node) =>
              (node.textContent ?? "").trim().length > 0 || Boolean(node.querySelector("canvas"))), { timeout: 25000 }).toBe(true);
            await expect(main).not.toContainText(/페이지를 찾을 수 없|Page not found/iu);
          } finally {
            await page.close();
          }
        });
      }
    } finally {
      await context.close();
    }
  }
  await assertMobileShell({ browser, output, check });
  await check("휴대폰에서 데이터 절약을 켜고 꺼도 현재 컷과 키보드 초점 유지", async () => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 }, deviceScaleFactor: 3,
      locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
    });
    try {
      await context.addInitScript(() => {
        const connection = Object.assign(new EventTarget(), { saveData: true, effectiveType: "4g" });
        Object.defineProperty(navigator, "connection", { value: connection, configurable: true });
        localStorage.setItem("toonstudio:site-experience:v1", "vivid");
        localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
      });
      const page = await context.newPage();
      await installBetaEventDismissal(page);
      const decoration = [];
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        // 첫 컷과 장면 컷 그림은 본문이다. 그 밖의 원화와 배경 장식만 센다.
        if (/^\/(?:brand\/ink-tide\/(?!scenes\/)|assets\/(?:SiteThemeAmbientArt|RouteAmbientBackdropLayer)-)/u.test(path)) decoration.push(path);
      });
      const save = (enabled) => page.evaluate((value) => {
        navigator.connection.saveData = value;
        navigator.connection.dispatchEvent(new Event("change"));
      }, enabled);
      await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
      const start = page.locator(".home-cover__start");
      await expect(start).toBeVisible({ timeout: 30000 });
      await assertPublicHomeStage(page);
      await expect(page.locator("link[data-first-page]")).toHaveCount(0);
      await expect(page.locator(".site-experience-ambient")).toHaveCount(0);
      const cut = page.locator('[data-home-band="start"]').getByRole("link").nth(1);
      await cut.focus();
      await expect(cut).toBeFocused();
      assert.deepEqual(decoration, [], "데이터 절약 중 장식 요청이 없어야 한다");
      await save(false);
      await expect(page.locator(".site-experience-ambient")).toBeAttached({ timeout: 15000 });
      await assertPublicHomeStage(page);
      await expect(cut).toBeFocused();
      await save(true);
      await expect(page.locator(".site-experience-ambient")).toHaveCount(0);
      await assertPublicHomeStage(page);
      await expect(cut).toBeFocused();
      await page.screenshot({ path: `${output}/mobile-save-data.png`, animations: "disabled", scale: "css" });
    } finally { await context.close(); }
  });
  await check('optional background chunk failure does not erase the public route', async () => {
    const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    let attempts = 0;
    await context.route(/\/StudioBg3dRetainedOwnerHost(?:-[\w-]+\.js|\.tsx)(?:\?|$)/u, (route) => {
      attempts++;
      return route.abort('failed');
    });
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    try {
      await page.goto(`${origin}/market/compare`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('main h1')).toHaveCount(1, { timeout: 30000 });
      await page.waitForTimeout(1500);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.locator('header').first()).toBeVisible();
      await page.screenshot({ path: `${output}/isolated-chunk-recovery.png`, animations: 'disabled', timeout: 20000 });
      assert.equal(attempts, 0, "소재 비교에서 작업실 파일을 먼저 요청하지 않음");
      // /studio는 목록을 그리는 독립 화면이다. 캔버스가 열릴 때만 3D 호스트의 복구 경로를 확인한다.
      await page.goto(`${origin}/studio/canvas`, { waitUntil: "domcontentloaded" });
      await expect.poll(() => attempts, { timeout: 30000 }).toBeGreaterThan(0);
      await expect(page.locator("#main-content")).toBeVisible({ timeout: 30000 });
      // 3D 호스트를 못 받아도 캔버스는 새 원고를 만들어 주소를 바꾼다. 그 이동이 끝난 뒤에 되돌아간다.
      await expect(page).toHaveURL(/[?&]room=/u, { timeout: 30000 });
      await page.goBack();
      await expect.poll(() => new URL(page.url()).pathname).toBe("/market/compare");
      await expect(page.locator("main h1")).toBeVisible({ timeout: 30000 });
    } finally { await context.close(); }
  });
} finally {
  await browser.close();
  await writeFile(`${output}/report.json`, JSON.stringify({ origin, mode: 'candidate Chromium UI interaction and fault-injection tests; not authenticated feature or embedded-WebView coverage', results }, null, 2));
}
assert(results.length > 0 && results.every((result) => result.status === 'passed'), 'Public-site candidate interaction regression failed; inspect artifacts');
