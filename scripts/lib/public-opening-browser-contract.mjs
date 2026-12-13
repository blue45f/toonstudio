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
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith("/brand/ink-tide/courier")) seen.add(path);
      });
      await page.route(/\/assets\/index-[\w-]+\.js(?:\?|$)/u, async (route) => {
        held = true;
        await paused;
        await route.continue().catch(() => undefined);
      });
      try {
        await page.goto(origin + (home ? "/" : "/discover"), { waitUntil: "commit" });
        const early = page.locator(`#public-opening[data-surface="${surface}"]`);
        await expect(early).toBeVisible({ timeout: 15000 });
        assert(held || await page.locator('script[type="module"][src*="/assets/index-"]').count(), "실제 앱 진입 파일");
        await expect(early.getByRole("heading", { level: 1 })).toHaveCount(1);
        await expect(early.locator('a[href="/studio"]')).toBeVisible();
        await expect(early.getByRole("link", { name: "연재 관리" })).toHaveAttribute("href", "/production");
        const pending = early.locator('input[type="search"]');
        if (home) {
          await expect(early.getByRole("link", { name: "바로 그리기" })).toHaveAttribute("href", "/create");
          const browse = early.getByRole("link", { name: "작품 둘러보기" });
          await expect(browse).toHaveAttribute("href", "/discover");
          await expect.poll(() => early.locator(".opening-art").evaluate((art) => art.naturalWidth)).toBeGreaterThan(0);
          await browse.focus();
          await expect(browse).toBeFocused();
        } else {
          await expect(early.getByRole("search")).toHaveAttribute("action", "/search");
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
          await expect(page.locator(".home-reel__browse")).toBeFocused({ timeout: 25000 });
          await expect(page.locator(".comic-plate__art")).toBeVisible();
          assert.equal(seen.size, 1, "같은 첫 원화를 재사용");
        } else {
          const search = page.locator("#root .discover-hub-search-form input");
          await expect(search).toBeAttached({ timeout: 25000 });
          await expect(pending).toBeFocused();
          await pending.evaluate((field) => field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })));
          await expect(search).toHaveValue("항구의 갈매기");
          await expect(search).toBeFocused();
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
}

/** 공개 화면에서 마감표까지 클릭 한 번. 펼친 메뉴를 닫아도 그 링크로 돌아간다. */
async function checkSeriesNavigation({ browser, origin, output, width, height }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: width < 480 ? 3 : 1,
    locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    await installBetaEventDismissal(page);
    await page.goto(origin + "/", { waitUntil: "domcontentloaded" });
    const cover = page.locator(".comic-plate__art");
    await expect(cover).toBeVisible({ timeout: 25000 });
    await expect.poll(() => cover.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
    await dismissBetaEvent(page);
    await page.evaluate(() => document.fonts.ready);
    const mobile = width < 1180;
    const menu = page.getByRole("navigation", { name: mobile ? "빠른 이동" : "주요 메뉴", exact: true });
    const links = menu.locator(mobile ? "a[data-mobile-tab]" : "a.site-header__primary-link");
    await expect(links).toHaveCount(mobile ? 4 : 5);
    const destinations = await links.evaluateAll((rows) => rows.map((entry) => entry.getAttribute("href")));
    assert.deepEqual(destinations, mobile
      ? ["/", "/create", "/studio", "/production"]
      : ["/studio", "/production", "/studio/space", "/discover", "/learn"]);
    const series = menu.getByRole("link", { name: "연재 관리", exact: true });
    await expect(series).toBeVisible();
    await expect(series).toHaveAttribute("href", "/production");
    await expect(series).toBeInViewport();
    const mark = page.locator(".site-header__brand .toonstudio-wordmark__ink");
    await expect(mark).toBeVisible();
    await expect.poll(() => mark.evaluate((svg) => {
      const { width, height } = svg.getBoundingClientRect();
      return width >= 80 && height >= 16 && Math.abs(width / height - 5) < 0.05;
    })).toBe(true);
    await reviewPublicSample(page, `first-${width}`, await page.screenshot({ scale: "css", path: `${output}/first-${width}.png`, animations: "disabled" }));
    if (!mobile) {
      await series.focus();
      await expect(series).toBeFocused();
      await page.keyboard.press("ArrowDown");
      const preview = menu.locator('.site-header__panel a[href="/studio/publish"]');
      await expect(series).toHaveAttribute("aria-expanded", "true");
      await expect(preview).toBeVisible();
      await expect(preview).toBeFocused();
      await expect(preview).toBeInViewport();
      await expect(menu.locator('.site-header__panel a[href="/publish"]')).toBeVisible();
      await reviewPublicSample(page, `management-${width}`, await page.screenshot({ scale: "css", path: `${output}/management-${width}.png`, animations: "disabled" }));
      await page.keyboard.press("Escape");
      await expect(series).toBeFocused();
      await expect(series).toHaveAttribute("aria-expanded", "false");
    }
    await series.press("Enter");
    await expect(page).toHaveURL(origin + "/production");
    await expect(page.locator(".production-front-intro .series-week")).toBeVisible({ timeout: 30000 });
    await expect(page.locator(".series-week__open")).toHaveAttribute("href", "/production/projects/sample-project/episodes/episode-12");
    await page.goBack();
    await expect(cover).toBeVisible({ timeout: 25000 });
    await expect(series).toBeVisible();
  } finally {
    await context.close();
  }
}

// 검토 중인 브랜치의 사용자 정보가 없는 공개 첫 화면과 합성 예시의 고정된 제작 순서 영역만 기록한다.
export async function reviewPublicSample(page, label, png) {
  if (process.env.GITHUB_ACTIONS !== "true" || process.env.GITHUB_EVENT_NAME !== "pull_request" ||
      process.env.GITHUB_REPOSITORY !== "blue45f/toonstudio" || process.env.GITHUB_HEAD_REF !== "codex/series-at-a-glance") return;
  const isSteps = /^steps-(?:375|1440)$/u.test(label);
  if (!isSteps && !/^(?:first-(?:375|1440)|management-1440)$/u.test(label)) return;
  if (page.url() !== (isSteps ? "http://127.0.0.1:5281/create?section=pipeline" : "http://127.0.0.1:5281/")) return;
  if (!await page.evaluate((steps) => {
    if (document.querySelector("input[type=password], [data-account-id], [data-user-id]")) return false;
    const visitor = localStorage.getItem("toonstudio-guest-session-v1");
    return steps
      ? visitor && JSON.parse(visitor).id === "guest_folio" && document.querySelectorAll("[data-handoff-stage-link]").length === 7
      : !!document.querySelector(".home-reel") && !visitor;
  }, isSteps)) return;
  const image = await page.evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 920 / bitmap.width, 1260 / bitmap.height);
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL("image/webp", .82);
  }, png.toString("base64"));
  if (image.length > 178000) return;
  console.log(`::group::로컬 예시 화면 ${label}`);
  for (let i = 0; i < image.length; i += 3072) console.log(`SAMPLE ${label} ${image.slice(i, i + 3072)}`);
  console.log("::endgroup::");
}
