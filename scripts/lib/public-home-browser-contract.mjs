import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { assertPublicSiteNavigation } from "./public-navigation-browser-contract.mjs";

const hrefsOf = (locator) => locator.evaluateAll((links) => links.map((link) => link.getAttribute("href")));

/** 홈은 한 편의 짧은 웹툰이다. 첫 컷 → 장면 컷 셋 → 해보기 → 노을. */
export const PUBLIC_HOME_BANDS = ["hero", "start", "try", "finale"];
/** 장면 컷이 여는 곳. 첫 컷은 같은 쪽의 해보기 칸으로 내려간다. */
const HOME_CUT_HREFS = ["#home-try", "/create?intent=my-story", "/production/projects/sample-project/overview"];
/** 마지막 컷의 ⋯ 안에 있는 둘째 길. */
const HOME_MORE_HREFS = ["/about", "/product-tour", "/production", "/discover"];
/** 첫 컷 아래(푸터 제외)에 보이는 조작 요소 상한. */
export const PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET = 12;
const HOME_COVER_FILE = /^\/brand\/ink-tide\/scenes\/courier-cover-(?:portrait-)?\d+\.webp$/u;

async function assertHomeTouchTarget(control) {
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeVisible();
  await expect.poll(async () => {
    const box = await control.boundingBox();
    return box ? Math.min(box.height, box.width) : 0;
  }).toBeGreaterThanOrEqual(44);
}

/** 문서를 천천히 끝까지 내려 지연 마운트·등장 연출을 깨운 뒤 맨 위로 돌아온다. */
async function scrollThroughHome(page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = await page.evaluate(() => Math.round(innerHeight * 0.6));
  for (let y = step; y < height + step; y += step) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** 움직임을 줄인 방문자에게는 영상 요소를 만들지 않는다. 장면은 정지 그림 그대로 보인다. */
export async function assertPublicHomeVideoBudget(page) {
  assert.equal(await page.locator("video").count(), 0, "움직임 줄이기에서는 영상 요소를 만들지 않는다");
}

/** 첫 컷에는 화면 비율에 맞는 자체 원화 한 장만 놓는다. 움직임 줄이기에서는 애니메이션이 없다. */
export async function assertPublicHomeStage(page) {
  const hero = page.locator('[data-reference-dashboard="true"] [data-home-band="hero"]');
  assert.equal(await hero.locator("video").count(), 0, "첫 컷에 영상을 넣지 않는다");
  await expect(hero.locator("picture")).toHaveCount(1);
  await expect(hero.locator("picture > source")).toHaveCount(2);
  const cover = hero.locator("picture > img.home-cover__art");
  await expect(cover).toHaveCount(1);
  await expect(cover).toHaveAttribute("alt", "");
  await expect(cover).toHaveAttribute("aria-hidden", "true");
  await expect.poll(() => cover.evaluate((image) => image.complete && image.naturalWidth > 100)).toBe(true);
  // 폭을 바꾼 직후에는 이전 후보가 잠시 남으므로 새 후보로 바뀔 때까지 기다린다.
  await expect.poll(() => cover.evaluate((image) => {
    const url = new URL(image.currentSrc);
    const upright = url.pathname.includes("-portrait-");
    return url.origin === location.origin && upright === matchMedia("(width < 768px)").matches ? url.pathname : "";
  }), { message: "화면 비율에 맞는 자체 원화만 불러온다" }).toMatch(HOME_COVER_FILE);
  if (await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)) {
    const running = await page.evaluate(() => document.getAnimations()
      .filter((animation) => animation.effect?.target?.closest?.('[data-home-band="hero"]')).length);
    assert.equal(running, 0, "움직임 줄이기에서는 첫 컷 애니메이션이 없다");
  }
}

/**
 * 첫 컷 배치 계약: 제목은 알아볼 크기로 잘리지 않고, 내레이션 칸과 단추 묶음이 겹치지 않으며,
 * 주 행동은 스크롤하지 않고 누를 수 있다(하단 탭이 있으면 그 위).
 */
export async function assertPublicHomeCoverLayout(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const layout = await page.evaluate(() => {
    const box = (selector) => document.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null;
    const title = document.querySelector(".home-cover__title");
    const tabs = document.querySelector("nav.site-bottom-tabs");
    return {
      title: box(".home-cover__title"), narration: box(".home-cover__narration"), dock: box(".home-cover__dock"), start: box(".home-cover__start"),
      fontSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      clipped: title ? title.scrollWidth > title.clientWidth + 1 : true,
      floor: tabs?.checkVisibility() ? tabs.getBoundingClientRect().top : innerHeight,
      width: innerWidth,
    };
  });
  assert(layout.title && layout.narration && layout.dock && layout.start, "제목·내레이션 칸·단추 묶음이 모두 있다");
  assert(layout.fontSize >= 26, `화면에 맞는 제목 크기: ${layout.fontSize}px`);
  assert(!layout.clipped && layout.title.left >= 0 && layout.title.right <= layout.width + 1, "제목이 잘리지 않는다");
  assert(layout.narration.bottom <= layout.dock.top, "내레이션 칸이 단추를 덮지 않는다");
  assert(layout.start.bottom <= layout.floor + 1, `주 행동이 첫 화면에 다 보인다: ${Math.round(layout.start.bottom)} ≤ ${Math.round(layout.floor)}`);
}

/**
 * 쉼 계약(움직임을 켠 방문자 전용): 장면은 5초 안에 한 번만 움직이고 첫 그림에서 쉰다(WCAG 2.2.2).
 * 동시에 움직이는 장면은 둘까지이고, 화면 밖으로 나간 장면은 멈춘다.
 */
export async function assertPublicHomeSceneRest(page) {
  const finale = page.locator('[data-home-band="finale"] .scene-panel');
  await finale.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const clip = finale.locator("video");
  await expect(clip).toHaveCount(1, { timeout: 15000 });
  await expect(finale).toHaveAttribute("data-running", "true", { timeout: 15000 });
  const facts = await clip.evaluate((video) => ({ loop: video.loop, muted: video.muted, autoplay: video.autoplay, duration: video.duration }));
  assert(facts.duration > 0 && facts.duration < 5, `장면은 5초를 넘기지 않는다: ${facts.duration}s`);
  assert.deepEqual([facts.loop, facts.muted, facts.autoplay], [false, true, false], "장면은 소리 없이 한 번만 돈다");
  const running = await page.locator('.scene-panel[data-running="true"]').count();
  assert(running <= 2, `동시에 움직이는 장면은 둘까지다: ${running}`);
  await expect(finale).toHaveAttribute("data-running", "false", { timeout: 15000 });
  await page.waitForTimeout(1500);
  await expect(finale).toHaveAttribute("data-running", "false");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.locator("video").evaluateAll((videos) => videos.filter((video) => {
    const box = video.getBoundingClientRect();
    return !video.paused && (box.bottom < 0 || box.top > innerHeight);
  }).length), { message: "화면 밖 장면은 멈춘다" }).toBe(0);
}

/**
 * 공개 홈은 첫 컷 아래로 장면 컷·해보기·노을만 보여 준다.
 * 개인 작업공간(/home)과 다른 실제 동선을 검증하며, 이 함수는 홈을 벗어나는 이동을 하지 않는다.
 */
export async function assertPublicCreatorHome(page) {
  const home = page.locator('[data-home-view="dashboard"]');
  const dashboard = home.locator('[data-reference-dashboard="true"]');
  await expect(dashboard).toBeVisible({ timeout: 30000 });
  await expect(page.locator("main h1")).toHaveCount(1);
  await expect(dashboard.locator("#creator-hero-title")).toBeVisible();
  await expect(page.locator('[data-workspace-surface="home"]')).toHaveCount(0);
  await assertPublicHomeVideoBudget(page);
  await assertPublicHomeStage(page);
  await assertPublicHomeCoverLayout(page);
  await assertPublicSiteNavigation(page, "/");
  assert.deepEqual(await dashboard.locator("[data-home-band]").evaluateAll((bands) => bands.map((band) => band.getAttribute("data-home-band"))),
    PUBLIC_HOME_BANDS, "홈은 첫 컷·장면·해보기·노을 순서다");
  await expect(dashboard.locator("details")).toHaveCount(0);

  const heroLinks = dashboard.locator(".home-cover__dock").getByRole("link");
  assert.deepEqual(await hrefsOf(heroLinks), ["/create", "/production"]);
  for (const link of await heroLinks.all()) await assertHomeTouchTarget(link);

  const cuts = dashboard.locator('[data-home-band="start"]').getByRole("link");
  assert.deepEqual(await hrefsOf(cuts), HOME_CUT_HREFS);
  for (const link of await cuts.all()) {
    await assertHomeTouchTarget(link);
    await link.focus();
    await expect(link).toBeFocused();
  }

  const finale = dashboard.locator('[data-home-band="finale"]');
  await expect(finale.locator(".home-finale__start")).toHaveAttribute("href", "/create");
  for (const control of await finale.locator("a, button").all()) await assertHomeTouchTarget(control);

  await scrollThroughHome(page);
  await expect(dashboard.locator('[data-home-try-pad="mounted"] canvas')).toHaveCount(1, { timeout: 15000 });
  await assertPublicHomeVideoBudget(page);
  const belowHero = await page.evaluate(() => {
    const hero = document.querySelector('[data-home-band="hero"]');
    const heroBottom = hero ? hero.getBoundingClientRect().bottom + scrollY : 0;
    const visible = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 1 && rect.height > 1 && style.visibility !== "hidden" && style.display !== "none";
    };
    return [...document.querySelectorAll('[data-reference-dashboard] :is(a[href], button, input, select, textarea, summary)')]
      .filter((element) => visible(element) && element.getBoundingClientRect().top + scrollY >= heroBottom).length;
  });
  assert(belowHero <= PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET, `첫 컷 아래 조작 요소는 ${PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET}개 이하여야 한다: ${belowHero}`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Public home must not overflow horizontally");
}

/**
 * 키보드만으로 장면 컷에서 해보기까지 내려가고, 노을의 ⋯에서 둘째 길을 확인한 뒤 Escape로 돌아온다.
 * 시연 영상과 자막은 제품 투어 화면이 맡으므로 tour가 켜져 있으면 그 화면까지 들어가 확인하고 돌아온다.
 */
export async function assertHomeStoryJourney(page, { name, output, tour = true, videoRequests }) {
  const cuts = page.locator('[data-home-band="start"]').getByRole("link");
  await cuts.first().focus();
  await page.keyboard.press("Tab");
  await expect(cuts.nth(1)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(cuts.nth(2)).toBeFocused();
  const address = page.url();
  await cuts.first().focus();
  await page.keyboard.press("Enter");
  const pad = page.locator("#home-try");
  await expect(pad).toBeInViewport();
  assert.equal(page.url(), address, "같은 쪽 안의 이동은 주소를 바꾸지 않는다");
  await expect.poll(() => pad.evaluate((element) => element.contains(document.activeElement)),
    { message: "내려간 칸으로 초점도 따라간다" }).toBe(true);
  await page.locator('[data-home-band="start"]').screenshot({ path: `${output}/cuts-${name}.png`, animations: "disabled" });

  const more = page.locator('[data-home-band="finale"] .more-menu__trigger');
  await more.focus();
  await more.press("Enter");
  const menu = page.locator('.more-menu__popover[role="menu"], .more-menu__sheet[role="dialog"]');
  await expect(menu).toBeVisible();
  assert.deepEqual(await hrefsOf(menu.locator("a[href]")), HOME_MORE_HREFS);
  for (const link of await menu.locator("a[href]").all()) await assertHomeTouchTarget(link);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  if (videoRequests) assert.equal(videoRequests.length, 0, "홈을 읽는 동안 영상을 받지 않는다");
  if (!tour) return;

  await more.press("Enter");
  await menu.locator('a[href="/product-tour"]').press("Enter");
  await expect(page).toHaveURL(/\/product-tour$/u);
  await expect(page.locator("main h1")).toBeVisible({ timeout: 30000 });
  await expect(page.locator("video")).toHaveCount(0);
  if (videoRequests) assert.equal(videoRequests.length, 0, "투어도 재생을 누르기 전에는 영상을 받지 않는다");
  // 머리의 재생 하나가 접어 둔 재생 상자를 열고 바로 튼다.
  await expect(page.locator("#product-tour-video")).toHaveCount(0);
  await page.locator('main a[href="#product-tour-video"]').first().press("Enter");
  const player = page.locator("#product-tour-video");
  await expect(player).toHaveAttribute("data-player-started", "true", { timeout: 15000 });
  await expect(player.getByRole("button", { name: /^(?:자막|Captions)$/u })).toHaveAttribute("aria-pressed", "true");
  // 기본 재생은 화면에서 직접 그린다. 호환 재생으로 바꾸면 자막 둘이 붙은 영상이 나온다.
  await player.locator("summary").filter({ hasText: /소리·음성 설정|Sound and voice/u }).press("Enter");
  await player.getByRole("button", { name: /^(?:호환 재생|Compatibility playback)$/u }).press("Enter");
  const film = player.locator("video").first();
  await expect(film).toBeAttached({ timeout: 15000 });
  await expect(film.locator("track[kind=captions]")).toHaveCount(2);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `제품 투어 가로 넘침: ${name}`);
  await page.goBack();
  await expect(page.locator('[data-home-band="finale"]')).toBeAttached({ timeout: 30000 });
}
