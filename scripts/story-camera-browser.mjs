#!/usr/bin/env node
/** 콘티 링크와 3D 카메라 안내는 제품 코드다. WebGL 뷰포트 대신 렌즈 명령의 전후 값을 기록한다. */
import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect as playwrightExpect } from "@playwright/test";
import { createServer } from "vite";

const expect = playwrightExpect.configure({ timeout: 20_000 });
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const web = join(root, "apps/web");
const output = resolve(process.env.STORY_CAMERA_BROWSER_OUTPUT || join(root, "artifacts/story-camera-browser"));
const entry = "/__story-camera-browser";
const modulePath = "/__story-camera-fixture.mjs";
const fixture = `
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { useTheme } from "/src/shared/lib/theme";
import { useI18n } from "/src/shared/lib/i18n-core";
import { StoryThreeDBlockingStrip } from "/src/domains/creator/planning/story-beats/StoryThreeDBlockingStrip";
import { StudioBg3dStoryCamera } from "/src/domains/creator/bg3d/StudioBg3dStoryCamera";

useI18n.getState().setLang("ko");
useTheme.getState().setPreference(new URLSearchParams(location.search).get("theme"));
const mount = document.getElementById("root");
const root = createRoot(mount);
const lens = window.lens = {
  calls: 0, view: { position: [1,2,13], target: [1,2,3], projection: "perspective", fovDegrees: 45, zoom: 1.25 },
};
function updateCameraLens(patch) {
  lens.calls++;
  lens.view = { ...lens.view, ...patch(lens.view) };
  return true;
}
function Receiver() {
  const route = useLocation();
  return h("div", { id: "receiver", "data-url": route.pathname + route.search + route.hash },
    h(StudioBg3dStoryCamera, { disabled: false, updateCameraLens }));
}
// 제품의 일반 앵커가 만든 실제 href를 라우터로 넘기고, 함께 전달한 단계와 해시의 보존도 검사한다.
mount.addEventListener("click", (event) => {
  const link = event.target.closest('[data-testid="story-handoff-bg3d-link"]');
  if (!link) return;
  event.preventDefault();
  mount.dataset.studioBg3dWorkspace = "scene-assistant-v1";
  root.render(h(MemoryRouter, { initialEntries: [link.getAttribute("href") + "&stage=shot#camera"] }, h(Receiver)));
});
root.render(h(StoryThreeDBlockingStrip, { activeCut: null, actorALabel: "주인공", actorBLabel: "친구", onApplyBlocking() {} }));
`;
const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>콘티 카메라 연동 확인</title>
<link rel="icon" href="data:,"><link rel="stylesheet" href="/fonts/pretendard/v1.3.9/pretendardvariable-dynamic-subset.css">
<link rel="stylesheet" href="/src/app/styles/globals.css">
<link rel="stylesheet" href="/src/app/styles/design-themes.css">
<link rel="stylesheet" href="/src/app/styles/unified-theme-contract.css">
<link rel="stylesheet" href="/src/domains/creator/bg3d/studio-bg3d-mobile-workspace.css">
<link rel="stylesheet" href="/src/domains/creator/scene-3d/viewport-ui/studio-3d-illustrated-chrome.css">
</head><body class="bg-canvas text-fg"><main id="root" class="p-3"></main>
<script type="module" src="`+modulePath+`"></script></body></html>`;

const report = { scope: "제품 콘티 링크·3D 카메라 안내·CSS, MemoryRouter 및 렌즈 명령 대역. 실제 WebGL 렌더링은 제외.", profiles: [], errors: [] };
async function capture(page, result, state) {
  const box = await page.locator("#receiver section").evaluate(async (section) => {
    await document.fonts.ready;
    const targets = [...section.querySelectorAll("button")].map((button) => {
      const { width, height, left, right, top, bottom } = button.getBoundingClientRect();
      return { width, height, visible: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight };
    });
    return { theme: document.documentElement.dataset.designTheme, targets, wordBreak: getComputedStyle(section).wordBreak,
      overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth, section.scrollWidth - section.clientWidth) };
  });
  const screenshot = result.key + "-" + state + ".png";
  await page.screenshot({ path: join(output, screenshot) });
  const axe = await new AxeBuilder({ page }).include("#receiver").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const issues = [...axe.violations, ...axe.incomplete].map(({ id, nodes }) =>
    ({ id, nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }));
  result.states.push({ state, screenshot, ...box, issues, lens: await page.evaluate(() => window.lens) });
  assert.equal(box.theme, result.theme);
  assert.equal(box.overflow, 0);
  assert.equal(box.wordBreak, "keep-all");
  assert.equal(box.targets.length, 2);
  assert.ok(box.targets.every(({ width, height, visible }) => visible && width >= 44 && height >= 44));
  assert.deepEqual(issues, []);
}

function assertStoryboardCameraRoute(href, origin, params, hash = "") {
  assert.ok(href, "Storyboard camera href is missing");
  const route = new URL(href, origin);
  assert.equal(route.origin, origin);
  assert.equal(route.pathname, "/studio/bg3d");
  assert.deepEqual([...route.searchParams.entries()].sort(), Object.entries(params).sort());
  assert.equal(route.hash, hash);
}

async function verify(browser, origin, theme, width, height) {
  const mobile = width === 375;
  const result = { key: (mobile ? "mobile-" : "desktop-") + theme, theme, width, height, states: [], errors: [] };
  report.profiles.push(result);
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    locale: "ko-KR", colorScheme: theme === "light" ? "light" : "dark", reducedMotion: "reduce", serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => result.errors.push(error.stack || String(error)));
  page.on("console", (message) => { if (message.type() === "error") result.errors.push(message.text()); });
  page.on("requestfailed", (request) => result.errors.push(request.url() + " " + request.failure()?.errorText));
  page.on("response", (response) => { if (response.status() >= 400) result.errors.push(response.status() + " " + response.url()); });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return /^https?:$/.test(url.protocol) && url.origin !== origin ? route.abort("blockedbyclient") : route.continue();
  });
  try {
    await page.goto(origin + entry + "?theme=" + theme, { waitUntil: "domcontentloaded", timeout: 120_000 });
    const click = (locator) => mobile ? locator.tap() : locator.click();
    await page.getByTestId("story-3d-focal-slider").press("Home");
    await page.getByTestId("story-3d-azimuth-slider").press("End");
    await page.getByTestId("story-3d-elevation-slider").press("End");
    const link = page.getByTestId("story-handoff-bg3d-link");
    const guestCamera = { focalMm: "24", azimuth: "160", elevation: "60", room: "none" };
    assertStoryboardCameraRoute(await link.getAttribute("href"), origin, guestCamera);
    await click(link);
    const receiver = page.locator("#receiver");
    assertStoryboardCameraRoute(await receiver.getAttribute("data-url"), origin, { ...guestCamera, stage: "shot" }, "#camera");
    await expect(receiver).toContainText(/24\s*mm.*160°.*60°/);
    const apply = page.getByRole("button", { name: "콘티 카메라 적용", exact: true });
    await capture(page, result, "ready");
    assert.equal(result.states[0].lens.calls, 0);
    await click(apply);
    await expect(receiver.getByRole("status")).toContainText("적용");
    await capture(page, result, "applied");
    const { calls, view } = result.states[1].lens;
    assert.equal(calls, 1);
    assert.deepEqual(view.target, [1, 2, 3]);
    assert.equal(view.zoom, 1.25);
    [2.71010072, 10.66025404, -1.6984631, 53.13010235].forEach((value, i) =>
      assert.ok(Math.abs([...view.position, view.fovDegrees][i] - value) < 0.00001));
    const before = await page.evaluate(() => { window.lens.view.projection = "orthographic"; return window.lens.view; });
    await click(apply);
    await expect(receiver.getByRole("alert")).toContainText("원근");
    await capture(page, result, "orthographic");
    assert.deepEqual(result.states[2].lens.view, before);
    await click(page.getByRole("button", { name: "콘티 카메라 안내 닫기" }));
    await expect(receiver.locator("section")).toHaveCount(0);
    await expect.poll(() => receiver.getAttribute("data-url")).not.toContain("focalMm");
    assertStoryboardCameraRoute(await receiver.getAttribute("data-url"), origin, { room: "none", stage: "shot" }, "#camera");
    assert.deepEqual(await page.evaluate(() => window.lens), result.states[2].lens);
    result.dismissed = true;
  } catch (error) {
    result.errors.push(error.stack || String(error));
    await page.screenshot({ path: join(output, result.key + "-failure.png") }).catch((e) => result.errors.push(String(e)));
  } finally {
    await context.close();
    console.log(result.key, result.errors[0] || "PASS");
  }
}

let server, browser;
try {
  await mkdir(output, { recursive: true });
  process.env.NEST_API_URL = "http://127.0.0.1:1";
  server = await createServer({ root: web, configFile: join(web, "vite.config.ts"), logLevel: "warn",
    cacheDir: join(web, "node_modules/.vite-story-camera-browser"), define: { "import.meta.env.VITE_API_BASE": JSON.stringify("") },
    server: { host: "127.0.0.1", port: Number(process.env.STORY_CAMERA_BROWSER_PORT || 0), strictPort: true,
      watch: null, hmr: false, fs: { allow: [root, await realpath(join(root, "node_modules"))] } },
    plugins: [{ name: "story-camera-browser", enforce: "pre",
      config(config) { config.optimizeDeps = { ...config.optimizeDeps, noDiscovery: true,
        include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime",
          "react-router-dom", "lucide-react", "zustand", "three", "@toonstudio/react-compiler-runtime-cjs"] }; },
      resolveId(id) { if (id === modulePath) return join(web, modulePath); },
      load(id) { if (id === join(web, modulePath)) return fixture; },
      configureServer(vite) { vite.middlewares.use(async (request, response, next) => {
        if (request.url?.split("?")[0] !== entry) return next();
        try {
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          response.end(await vite.transformIndexHtml(entry, html));
        } catch (error) { next(error); }
      }); },
    }],
  });
  await server.listen();
  const address = server.httpServer.address();
  const origin = "http://127.0.0.1:" + address.port;
  const executablePath = process.env.CHROME_EXECUTABLE_PATH || process.env.PLAYWRIGHT_EXECUTABLE_PATH
    || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: "chrome" }), args: ["--no-sandbox"] });
  report.browserVersion = browser.version();
  for (const [width, height] of [[1440, 900], [375, 812]]) {
    for (const theme of ["light", "dark", "contrast"]) await verify(browser, origin, theme, width, height);
  }
} catch (error) { report.errors.push(error.stack || String(error)); console.error(error); }
finally {
  await browser?.close();
  await server?.close();
  report.passed = !report.errors.length && report.profiles.length === 6
    && report.profiles.every((profile) => profile.dismissed && profile.states.length === 3 && !profile.errors.length);
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(report.passed ? "PASS" : "FAIL", join(output, "report.json"));
  if (!report.passed) process.exitCode = 1;
}
