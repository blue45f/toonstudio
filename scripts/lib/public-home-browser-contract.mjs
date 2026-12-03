import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { assertPublicSiteNavigation } from "./public-navigation-browser-contract.mjs";

const hrefsOf = (locator) => locator.evaluateAll((links) => links.map((link) => link.getAttribute("href")));

/** 히어로 아래 밴드 순서. 히어로 장면 릴 → 시작 → 10초 체험 → 증거 → 마지막 한 번 더. */
export const PUBLIC_HOME_BANDS = ["hero", "start", "try", "proof", "finale"];
/** 히어로 아래(푸터 제외)에 보이는 조작 요소 상한. 로그인한 사람의 "이어서 하기" 한 줄을 포함한다. */
export const PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET = 12;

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

/**
 * 영상 계약. 홈 배경은 직접 그린 인라인 SVG 원고 무대이고 시작 카드는 정적 SVG다.
 * 그래서 홈의 <video>는 움직임 설정과 상관없이 늘 0개다(mp4 요청은 호출한 쪽이 센다).
 */
export async function assertPublicHomeVideoBudget(page) {
  assert.equal(await page.locator("video").count(), 0, "홈에는 영상 요소를 만들지 않는다");
}

/**
 * 히어로 무대 계약: 지금 장면 SVG 하나, 장식(aria-hidden), 무대 안 영상·이미지 0.
 * 움직임 줄이기에서는 무대 애니메이션 0(끝 그림)이다.
 */
export async function assertPublicHomeStage(page) {
  const stage = page.locator(".home-reel__stage");
  await expect(stage).toHaveAttribute("aria-hidden", "true");
  await expect(stage.locator('.home-reel-scene[data-state="active"], .home-reel-scene[data-state="backdrop"]').first()).toBeAttached();
  assert(await stage.locator('.home-reel-scene[data-state="active"]').count() <= 1, "지금 장면 SVG는 하나다");
  assert.equal(await stage.locator("img, picture, video").count(), 0, "무대에는 이미지·영상을 쓰지 않는다");
  const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (reduced) {
    const running = await page.evaluate(() => document.getAnimations()
      .filter((animation) => animation.effect?.target?.closest?.(".home-reel-scene")).length);
    assert.equal(running, 0, "움직임 줄이기에서는 무대 애니메이션이 없다");
  }
}

/**
 * 멈춤 계약(움직임을 켠 방문자 전용): 멈춤을 누르면 진행 막대와 무대가 그 자리에 서고, 장면 하나 길이보다
 * 오래 기다려도 장면이 넘어가지 않는다. 다시 누르면 이어서 돈다. 진행 막대의 animation 단축 속성이
 * 멈춤 규칙을 덮어 장면이 몰래 넘어가던 회귀를 막는다.
 */
export async function assertPublicHomeReelPause(page, { holdMs = 7000 } = {}) {
  const reel = page.locator(".home-reel");
  await expect(reel).toHaveAttribute("data-reel-auto", "true");
  await expect(reel).toHaveAttribute("data-reel-running", "true", { timeout: 15000 });
  const snapshot = () => page.evaluate(() => {
    const root = document.querySelector(".home-reel");
    const fill = document.querySelector('.home-reel__scene[data-state="active"] .home-reel__fill')?.getAnimations()[0];
    const stage = [...document.querySelectorAll('.home-reel-scene[data-state="active"] *')].flatMap((element) => element.getAnimations());
    return {
      scene: root?.getAttribute("data-reel-scene"),
      fill: fill?.playState ?? "none",
      fillTime: Math.round(Number(fill?.currentTime ?? -1)),
      stageRunning: stage.filter((animation) => animation.playState === "running").length,
    };
  });
  const pause = page.locator(".home-reel__pause");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await expect(reel).toHaveAttribute("data-reel-running", "false");
  const before = await snapshot();
  await page.waitForTimeout(holdMs);
  const after = await snapshot();
  assert.equal(after.scene, before.scene, `멈춘 뒤 장면이 넘어가면 안 된다: ${before.scene} → ${after.scene}`);
  assert.equal(after.fill, "paused", "멈춘 동안 진행 막대는 paused다");
  assert.equal(after.fillTime, before.fillTime, "멈춘 동안 진행 막대가 차오르지 않는다");
  assert.equal(after.stageRunning, 0, "멈춘 동안 무대 애니메이션은 돌지 않는다");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(reel).toHaveAttribute("data-reel-running", "true");
}

/**
 * 공개 홈은 히어로 아래 밴드 넷(시작 · 10초 체험 · 증거 · 마지막 한 번 더)만 보여 준다.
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
  await assertPublicSiteNavigation(page, "/");
  assert.deepEqual(await dashboard.locator("[data-home-band]").evaluateAll((bands) => bands.map((band) => band.getAttribute("data-home-band"))),
    PUBLIC_HOME_BANDS, "홈은 히어로·시작·10초 체험·증거·마지막 밴드 순서다");
  await expect(dashboard.locator("details")).toHaveCount(0);

  const heroStart = dashboard.locator(".home-reel__start");
  await expect(heroStart).toHaveAttribute("href", "/create");
  await assertHomeTouchTarget(heroStart);

  const start = dashboard.locator('[data-home-band="start"]').getByRole("link");
  assert.deepEqual(await hrefsOf(start), ["/create", "/create?intent=my-story", "/production"]);
  for (const link of await start.all()) {
    await assertHomeTouchTarget(link);
    await link.focus();
    await expect(link).toBeFocused();
  }

  const finale = dashboard.locator('[data-home-band="finale"]');
  await expect(finale.locator(".hb-finale-start")).toHaveAttribute("href", "/create");
  await expect(finale.locator('[data-service-flow-next="home"]')).toHaveAttribute("href", "/about");
  for (const link of await finale.getByRole("link").all()) await assertHomeTouchTarget(link);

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
  assert(belowHero <= PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET, `히어로 아래 조작 요소는 ${PUBLIC_HOME_BELOW_HERO_CONTROL_BUDGET}개 이하여야 한다: ${belowHero}`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Public home must not overflow horizontally");
}
