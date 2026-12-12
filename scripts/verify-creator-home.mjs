import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { chromium, expect } from "@playwright/test";

import { assertPublicHomeReelPause, assertPublicHomeStage, assertPublicHomeTitleClearsSheet } from "./lib/public-home-browser-contract.mjs";

const origin = process.env.CREATOR_HOME_ORIGIN || "http://127.0.0.1:4173";
const output = "artifacts/creator-home";
mkdirSync(output, { recursive: true });
const results = [];
const manifest = JSON.parse(readFileSync("apps/web/public/brand/film-manifest.json", "utf8"));
assert.deepEqual(
  [manifest.routeHeader?.width, manifest.routeHeader?.height],
  [1920, 768],
  "Route-header film must keep its high-resolution wide composition",
);
for (const startSeconds of [0, 6, 12, 18]) {
  const poster = manifest.routeHeaderPosters?.[String(startSeconds)];
  assert(poster, `Missing route-header poster for ${startSeconds}s`);
  const posterPath = `apps/web/public${poster.src}`;
  assert.equal(createHash("sha256").update(readFileSync(posterPath)).digest("hex"), poster.sha256);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", posterPath], { encoding: "utf8" }));
  const image = probe.streams.find((stream) => stream.codec_type === "video");
  assert.deepEqual([image.width, image.height], [1920, 768]);
}
const renderedFilms = { ...manifest.assets, header: manifest.routeHeader };
for (const [format, entry] of Object.entries(renderedFilms)) {
  const path = `apps/web/public${entry.src}`;
  assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"), entry.sha256);
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path], { encoding: "utf8" }));
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  assert.equal(video.width, entry.width);
  assert.equal(video.height, entry.height);
  assert.equal(video.codec_name, "h264");
  if (format === "header") {
    assert.equal(probe.streams.some((stream) => stream.codec_type === "audio"), false, "Route-header film must not waste bitrate on a silent audio track");
    assert(Number(video.bit_rate) >= 1_500_000, `Route-header bitrate regressed: ${video.bit_rate}`);
  }
  assert(Math.abs(Number(probe.format.duration) - 24) < 0.1);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "20", "-i", path, "-frames:v", "1", `${output}/film-${format}-20s.png`]);
  results.push({ check: `render-${format}`, dimensions: [video.width, video.height], duration: probe.format.duration, sha256: entry.sha256 });
}
for (let attempt = 0; attempt < 60; attempt += 1) {
  try {
    const response = await fetch(origin);
    if (response.ok) break;
  } catch { /* Preview server is starting. */ }
  if (attempt === 59) throw new Error("Preview server did not become ready");
  await new Promise((resolve) => setTimeout(resolve, 500));
}
const viewports = [
  ["desktop", 1440, 1000, "ko", "light"],
  ["laptop", 1440, 900, "ko", "light"],
  ["compact", 1024, 768, "ko", "light"],
  ["contrast", 1180, 820, "ko", "contrast"],
  ["english-desktop", 1280, 900, "en", "dark"],
  ["phone", 375, 812, "ko", "light"],
  ["tablet", 820, 1180, "ko", "light"],
  ["mobile", 390, 844, "ko", "light"],
  ["small-mobile", 320, 740, "ko", "light"],
  ["dark", 1440, 1000, "ko", "dark"],
  ["english-mobile", 390, 844, "en", "light"],
  ["english-small-mobile", 320, 740, "en", "light"],
];
const browser = await chromium.launch({ headless: true });
let currentPage;
let currentName;
let failure;
try {
  for (const [name, width, height, locale, theme] of viewports) {
    currentName = name;
    const context = await browser.newContext({ viewport: { width, height }, locale: locale === "ko" ? "ko-KR" : "en-US", reducedMotion: "reduce" });
    await context.addInitScript(({ locale, theme }) => {
      localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: locale }, version: 0 }));
      localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { theme }, version: 0 }));
    }, { locale, theme });
    const page = await context.newPage();
    currentPage = page;
    const errors = [];
    const videoRequests = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => { if (/\.mp4(?:\?|$)|\/brand\/home-scene-reel\//.test(request.url())) videoRequests.push(request.url()); });
    await page.goto(`${origin}/about/studio`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator('[data-creator-home="production-first"]').waitFor({ timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator("h1").count(), 1);
    assert.equal(await page.locator("video").count(), 0, "Video must not mount before a user gesture");
    assert.equal(videoRequests.length, 0, "Video must not download before a user gesture");
    const brand = locale === "ko" ? "툰스튜디오" : "ToonStudio";
    await page.waitForFunction((brandName) => document.title.includes(brandName), brand);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Horizontal page overflow: ${name}`);
    const headlineBounds = await page.locator("#creator-hero-title").boundingBox();
    assert(
      headlineBounds && headlineBounds.x >= 0 && headlineBounds.x + headlineBounds.width <= width + 1,
      `Clipped headline: ${name}`,
    );
    // 소개(/about/studio)는 눌러서 보는 작업실 둘러보기: 히어로 행동 둘 + 세 탭(화면 구성·바로 시작·재료·협업·도움).
    await expect(page.locator('.cf-hero a[href="/studio/new"]')).toBeVisible();
    await expect(page.locator('.cf-hero a[href="/studio"]')).toBeVisible();
    const tourTabs = page.locator('[role="tablist"]').first().getByRole("tab");
    await expect(tourTabs).toHaveCount(3);
    await expect(page.locator(".isw")).toBeVisible();
    await tourTabs.nth(1).click();
    await expect(page.locator("#creator-start .cf-intent-visual-nav a")).toHaveCount(6);
    await tourTabs.nth(2).click();
    await expect(page.locator("#creator-support a[href]").first()).toBeVisible();
    await expect(page.locator('a[rel="next"][href="/about/workflow"]')).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const footer = page.locator('footer[data-site-chrome="footer"]');
    await footer.waitFor({ state: "visible", timeout: 30000 });
    // 푸터는 공용 부품이 소유한다. 이 검증은 소개 화면이 푸터까지 넘침 없이 이어지는지만 본다.
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
      false,
      `Footer overflow: ${name}`,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${output}/${name}.png`, fullPage: true, animations: "disabled" });

    // 공개 홈(/): 움직임 줄이기에서는 영상 요소도 mp4 요청도 없고, 밴드는 등장 연출 없이 끝 상태로 그린다.
    await page.goto(`${origin}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator('[data-reference-dashboard="true"]').waitFor({ timeout: 60000 });
    assert.equal(await page.locator("h1").count(), 1, `Home must keep one h1: ${name}`);
    assert.deepEqual(
      await page.locator("[data-home-band]").evaluateAll((bands) => bands.map((band) => band.getAttribute("data-home-band"))),
      ["hero", "start", "try", "proof", "finale"],
      `Home bands: ${name}`,
    );
    for (let y = 0; y < await page.evaluate(() => document.documentElement.scrollHeight); y += height) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(120);
    }
    assert.equal(await page.locator("video").count(), 0, `Reduced-motion home must not mount video: ${name}`);
    assert.equal(videoRequests.length, 0, `Reduced-motion home must not download video: ${name}`);
    await page.evaluate(() => document.fonts.ready);
    await assertPublicHomeStage(page);
    await assertPublicHomeTitleClearsSheet(page);
    await expect(page.locator(".home-reel__pause")).toHaveCount(0);
    assert.deepEqual(
      [...new Set(await page.locator("[data-reveal]").evaluateAll((bands) => bands.map((band) => band.getAttribute("data-reveal"))))],
      ["static"],
      `Reduced-motion home bands must render their end state: ${name}`,
    );
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `Home overflow: ${name}`);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${output}/home-${name}.png`, fullPage: true, animations: "disabled" });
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
    assert.equal(videoRequests.length, 0, "장면 이동은 영상을 받지 않는다");
    if (name === "desktop" || name === "phone" || name === "english-mobile") {
      const tourTrigger = page.locator(".hb-tour-trigger");
      await tourTrigger.focus();
      await tourTrigger.press("Enter");
      const demo = page.locator(".hb-tour[open]");
      await expect(demo).toBeVisible();
      await expect(demo.locator("video[autoplay]")).toHaveCount(0);
      await expect(demo.locator("video track[kind=captions]")).toHaveCount(2);
      await expect(demo.locator(".hb-tour-scenes button")).toHaveCount(6);
      assert.equal(await demo.evaluate((element) => element.scrollWidth > element.clientWidth + 1), false, `영상 창 너비: ${name}`);
      await page.keyboard.press("Escape");
      await expect(tourTrigger).toBeFocused();
      await expect(page.locator("video")).toHaveCount(0);
    }
    assert.deepEqual(errors, [], `Uncaught page errors: ${name}`);
    results.push({ check: name, viewport: [width, height], locale, theme, noHorizontalOverflow: true, headlineWithinViewport: true, footerBrandVerified: true, uncaughtErrors: errors });
    await context.close();
    currentPage = undefined;
  }
  // 움직임을 켠 방문자: 멈춤을 누르면 장면 하나 길이보다 오래 기다려도 장면이 넘어가지 않는다.
  currentName = "motion-pause";
  const motionContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", reducedMotion: "no-preference" });
  const motionPage = await motionContext.newPage();
  currentPage = motionPage;
  await motionPage.goto(`${origin}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await motionPage.locator(".home-reel__stage").waitFor({ state: "attached", timeout: 60000 });
  await assertPublicHomeStage(motionPage);
  await assertPublicHomeReelPause(motionPage);
  results.push({ check: "motion-pause", viewport: [1440, 900], pausedSceneHeld: true });
  await motionContext.close();
  currentPage = undefined;
} catch (error) {
  failure = String(error);
  if (currentPage && !currentPage.isClosed()) {
    await currentPage.screenshot({ path: `${output}/failure-${currentName}.png`, fullPage: true, animations: "disabled" }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
  writeFileSync(`${output}/report.json`, JSON.stringify({ status: failure ? "failed" : "passed", failure, sourceCommit: process.env.GITHUB_SHA || "local", origin, results }, null, 2) + "\n");
}
console.log(JSON.stringify({ status: "passed", results }, null, 2));
