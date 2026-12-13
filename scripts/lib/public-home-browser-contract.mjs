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
 * 실제 편집 예시는 재생 요청을 받기 전까지 동영상 파일과 플레이어를 전혀 읽지 않는다.
 */
export async function assertPublicHomeVideoBudget(page) {
  assert.equal(await page.locator("video").count(), 0, "시연을 열기 전에는 영상 요소를 만들지 않는다");
}

/**
 * 히어로에는 직접 제공하는 현재 컷 한 장만 놓는다. 데이터 절약 시에는 인라인 원고 한 장을 쓴다.
 * 움직임 줄이기에서는 무대 애니메이션 0(끝 그림)이다.
 */
export async function assertPublicHomeStage(page) {
  const stage = page.locator(".home-reel__stage");
  await expect(stage).toHaveAttribute("aria-hidden", "true");
  assert.equal(await stage.locator("video").count(), 0, "무대에 별도 영상을 넣지 않는다");
  if (await page.evaluate(() => navigator.connection?.saveData === true)) {
    await expect(stage.locator(".home-reel-desk")).toHaveCount(1);
    await expect(stage.locator("img, picture, source")).toHaveCount(0);
    await expect(stage.locator('.home-reel-scene[data-state="active"], .home-reel-scene[data-state="backdrop"]').first()).toBeAttached();
    assert(await stage.locator('.home-reel-scene[data-state="active"]').count() <= 1, "데이터 절약 무대는 한 장씩 그린다");
  } else {
    await expect(stage.locator("picture")).toHaveCount(1);
    await expect(stage.locator("picture > source")).toHaveCount(1);
    await expect(stage.locator("picture > source")).toHaveAttribute("media", "(max-width: 480px)");
    await expect(stage.locator("img")).toHaveCount(1);
    await expect(stage.locator("picture > img.comic-plate__art")).toHaveCount(1);
    const cover = stage.locator("img.comic-plate__art");
    await expect(cover).toHaveAttribute("alt", "");
    await expect(cover).toHaveAttribute("srcset", /-small\.jpg 768w, .*\.jpg 1536w/u);
    await expect.poll(() => cover.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
    assert(await cover.evaluate((image) => {
      const url = new URL(image.currentSrc);
      if (matchMedia("(max-width: 480px)").matches && !url.pathname.endsWith("-small.jpg")) return false;
      return url.origin === location.origin && /^\/brand\/ink-tide\/(?:courier|chase|storyboard|sunset)(?:-small)?\.jpg$/u.test(url.pathname);
    }), "화면 크기에 맞는 자체 원화만 불러온다");
    await expect(stage.locator(".home-reel-desk")).toHaveCount(0);
  }
  const reduced = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  if (reduced) {
    const running = await page.evaluate(() => document.getAnimations()
      .filter((animation) => animation.effect?.target?.closest?.(".home-reel__stage")).length);
    assert.equal(running, 0, "움직임 줄이기에서는 무대 애니메이션이 없다");
  }
}

/**
 * 넓은 화면(1024px 이상) 제목 계약: 제목 글자는 크게 두되, 줄마다 글자 끝이 원고(맨 위 종이의 왼쪽 모서리)
 * 시작선보다 2rem 넘게 앞에서 끝난다. 제목이 원고에 닿지 않게 하려고 글자를 줄이던 회귀(85px → 56~63px)를 막는다.
 */
export async function assertPublicHomeTitleClearsSheet(page) {
  const layout = await page.evaluate(() => {
    const title = document.querySelector(".home-reel__title");
    const lines = [...(title?.querySelectorAll(".home-reel__line > span") ?? [])].map((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      return range.getBoundingClientRect().right;
    });
    const papers = [...document.querySelectorAll(".comic-plate__paper, .home-reel-desk > use")]
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 100);
    return {
      wide: innerWidth >= 1024,
      hangul: title?.getAttribute("data-script") === "hangul",
      fontSize: title ? Number.parseFloat(getComputedStyle(title).fontSize) : 0,
      lineEnd: Math.max(...lines),
      sheetStart: Math.min(...papers.map((box) => box.left)),
    };
  });
  if (!layout.wide) return;
  assert(Number.isFinite(layout.sheetStart), "원고의 왼쪽 경계가 존재한다");
  assert(layout.fontSize >= (layout.hangul ? 68 : 42), `화면 및 문자에 맞는 제목 크기: ${layout.fontSize}px`);
  assert(layout.sheetStart - layout.lineEnd >= 32,
    `제목 줄 끝(${Math.round(layout.lineEnd)})이 원고 시작선(${Math.round(layout.sheetStart)})보다 2rem 넘게 앞에서 끝나야 한다`);
}

/**
 * 멈춤 계약(움직임을 켠 방문자 전용): 첫 방문에는 정지 화면만 표시한다.
 * 재생을 눌러야 장면이 이어서 돌고, 다시 누르면 진행 막대와 무대가 그 자리에 서서 장면 하나 길이보다
 * 오래 기다려도 넘어가지 않는다. 또 누르면 이어서 돈다. 진행 막대의 animation 단축 속성이
 * 멈춤 규칙을 덮어 장면이 몰래 넘어가던 회귀를 막는다.
 */
export async function assertPublicHomeReelPause(page, { holdMs = 7000 } = {}) {
  const reel = page.locator(".home-reel");
  const snapshot = () => page.evaluate(() => {
    const root = document.querySelector(".home-reel");
    const fill = document.querySelector('.home-reel__scene[data-state="active"] .home-reel__fill')?.getAnimations()[0];
    const stage = [...document.querySelectorAll('.comic-plate__paper, .home-reel-scene[data-state="active"] *')].flatMap((element) => element.getAnimations());
    return {
      scene: root?.getAttribute("data-reel-scene"),
      fill: fill?.playState ?? "none",
      fillTime: Math.round(Number(fill?.currentTime ?? -1)),
      stageRunning: stage.filter((animation) => animation.playState === "running").length,
    };
  });
  const toggle = page.locator(".home-reel__pause");
  await expect(reel).toHaveAttribute("data-reel-playback", "still");
  await expect(reel).toHaveAttribute("data-reel-auto", "false");
  await expect(reel).toHaveAttribute("data-reel-running", "false");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(reel).toHaveAttribute("data-reel-auto", "true");
  await expect(reel).toHaveAttribute("data-reel-running", "true", { timeout: 15000 });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(reel).toHaveAttribute("data-reel-running", "false");
  // 속성이 바뀐 뒤 멈춤 규칙이 스타일에 반영될 한 프레임을 기다린 다음 잰다.
  await page.waitForTimeout(150);
  const before = await snapshot();
  await page.waitForTimeout(holdMs);
  const after = await snapshot();
  assert.equal(after.scene, before.scene, `멈춘 뒤 장면이 넘어가면 안 된다: ${before.scene} → ${after.scene}`);
  assert.equal(after.fill, "paused", "멈춘 동안 진행 막대는 paused다");
  assert.equal(after.fillTime, before.fillTime, "멈춘 동안 진행 막대가 차오르지 않는다");
  assert.equal(after.stageRunning, 0, "멈춘 동안 무대 애니메이션은 돌지 않는다");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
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
  await assertPublicHomeTitleClearsSheet(page);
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

/** 방향키·Enter로 장면을 선택하고, 시연을 요청한 뒤 Escape로 원래 위치까지 복귀한다. */
export async function assertHomeIllustratedTour(page, { name, output, tour = true, videoRequests }) {
  const sceneRail = page.getByRole("toolbar").filter({ has: page.locator("[data-scene-tab]") });
  const first = sceneRail.locator('[data-scene-tab="draw"]');
  await first.focus();
  await first.press("ArrowRight");
  const panels = sceneRail.locator('[data-scene-tab="panel"]');
  await expect(panels).toBeFocused();
  await panels.press("Enter");
  await expect(panels).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".comic-plate__art")).toHaveAttribute("src", "/brand/ink-tide/chase.jpg");
  await assertPublicHomeStage(page);
  await page.locator(".home-reel").screenshot({ path: `${output}/panels-${name}.png`, animations: "disabled" });
  if (videoRequests) assert.equal(videoRequests.length, 0, "장면 이동은 영상을 받지 않는다");
  if (tour) {
    const tourTrigger = page.locator(".hb-tour-trigger");
    await tourTrigger.focus();
    await tourTrigger.press("Enter");
    const demo = page.locator(".hb-tour[open]");
    await expect(demo).toBeVisible();
    await expect(demo.locator("video[autoplay]")).toHaveCount(0);
    await expect(demo.locator("video track[kind=captions]")).toHaveCount(2);
    await expect(demo.locator(".hb-tour-scenes button")).toHaveCount(6);
    await expect(demo.locator(".hb-tour-try")).toHaveAttribute("href", "/create?section=pipeline");
    assert.equal(await demo.evaluate((element) => element.scrollWidth > element.clientWidth + 1), false, `영상 창 너비: ${name}`);
    await page.keyboard.press("Escape");
    await expect(tourTrigger).toBeFocused();
    await expect(page.locator("video")).toHaveCount(0);
    const gallery = page.locator("[data-home-product-steps]");
    await expect(gallery).toHaveAccessibleDescription(/예제 원고|sample pages/iu);
    const scenes = gallery.getByRole("button");
    await expect(scenes).toHaveCount(3);
    await tourTrigger.press("Tab");
    await expect(scenes.first()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(scenes.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(scenes.last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(scenes.first()).toBeFocused();
    for (const [item, index, href] of [
      ["draw", 1, "/studio/canvas"],
      ["review", 4, "/production/projects/sample-project/review"],
      ["export", 5, "/studio/publish"],
    ]) {
      const clip = gallery.locator(`[data-home-product-step="${item}"] button[aria-haspopup="dialog"]`);
      await clip.focus();
      await clip.press("Enter");
      await expect(demo).toBeVisible();
      await expect(demo.locator(".hb-tour-scenes button").nth(index)).toHaveAttribute("aria-pressed", "true");
      const action = demo.locator(".hb-tour-try");
      await expect(action).toHaveAttribute("href", href);
      await action.focus();
      await expect(action).toBeFocused();
      if (item === "export") {
        await page.keyboard.press("Tab");
        await expect(demo.locator('a[href="/production"]')).toBeFocused();
      } else {
        await expect(demo.locator(".hb-tour-series")).toHaveCount(0);
      }
      assert.equal(await demo.evaluate((element) => element.scrollWidth > element.clientWidth + 1), false, name);
      await page.keyboard.press("Escape");
      await expect(clip).toBeFocused();
      await expect(page.locator("video")).toHaveCount(0);
    }
  }
}
