#!/usr/bin/env node
/** GPU 강제 허용 없이 실제 브라우저의 캐릭터 진입·픽셀·정적 모델 요청을 관측한다. */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { experienceAuditApiFixture } from "./lib/experience-audit-fixtures.mjs";
import { experienceAuditSource } from "./lib/experience-audit-source.mjs";
import { inspectExperienceCharacterRecovery } from "./lib/experience-graphics-recovery.mjs";

const root = path.resolve(process.env.AUDIT_REPOSITORY || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const output = path.resolve(process.env.AUDIT_OUTPUT || path.join(root, ".qa/character-graphics-entry"));
const base = new URL(process.env.AUDIT_BASE_URL || "http://127.0.0.1:5291");
if (!["localhost", "127.0.0.1"].includes(base.hostname) || base.username || base.password) throw new Error("GPU 진입 확인은 자격증명이 없는 격리 로컬 서버에서 실행하세요.");
const sourceEvidence = await experienceAuditSource(root);
const driverSha256 = createHash("sha256").update(await readFile(fileURLToPath(import.meta.url))).digest("hex");
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
const entryRoute = process.env.AUDIT_GRAPHICS_ROUTE || "/studio/character";
if (!["/studio/character", "/studio/canvas/poser", "/studio/remix/visual-audit/poser", "/studio/work/visual-audit/poser"].includes(entryRoute)) throw new Error("AUDIT_GRAPHICS_ROUTE는 정본 캐릭터·포즈 진입 경로로 지정하세요.");
const nativePoser = entryRoute.endsWith("/poser");
const viewportSelector = nativePoser ? "[data-studio-vrm-dialog='true']" : "[data-character-shaper-viewport='true']";
const result = { sourceEvidence, driverSha256, route: entryRoute, viewport: { width: 1440, height: 900 }, conditions: { auth: "fresh-guest-fixture", api: "503-except-guest-session", external: "blocked", mutations: "blocked", gpuFlags: [], gpuForceEnabled: false, functionalScope: "initial-3D-entry-observation; no generation or export" }, actions: [], pageErrors: [], console: [], staticModels: [], staticFailures: [], blockedExternal: [], status: "started" };
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ ...(process.env.AUDIT_CHROME ? { executablePath: process.env.AUDIT_CHROME } : {}) });
try {
  const context = await browser.newContext({ viewport: result.viewport, colorScheme: "light", locale: "ko-KR", reducedMotion: "reduce", serviceWorkers: "block" });
  await context.addInitScript(() => {
    localStorage.setItem("toonstudio-theme", JSON.stringify({ state: { preference: "light", studioPreference: "light" }, version: 0 }));
    localStorage.setItem("toonstudio-lang", JSON.stringify({ state: { lang: "ko" }, version: 0 }));
    localStorage.setItem("toonstudio:site-experience:v1", "vivid");
    sessionStorage.setItem("toonstudio-compat-dismissed", "true");
  });
  await context.route("**/*", (route) => {
    const request = route.request(), url = new URL(request.url());
    if (!["GET", "HEAD"].includes(request.method())) return route.abort();
    if (url.origin !== base.origin) { result.blockedExternal.push({ pathname: url.pathname, hostname: url.hostname }); return route.abort(); }
    const fixture = experienceAuditApiFixture(url.pathname);
    return fixture ? route.fulfill(fixture) : route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => result.pageErrors.push(error.message.slice(0, 1000)));
  page.on("console", (message) => { if (["warning", "error"].includes(message.type())) result.console.push({ type: message.type(), text: message.text().slice(0, 1000) }); });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (/\.(?:glb|gltf|vrm)$/u.test(url.pathname)) result.staticModels.push({ path: url.pathname, status: response.status(), contentType: response.headers()["content-type"] });
    if (response.status() >= 400 && !url.pathname.startsWith("/api/")) result.staticFailures.push({ path: url.pathname, status: response.status() });
  });
  await page.goto(new URL(result.route, base).href, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction((selector) => Boolean(document.querySelector(`[data-studio-character-graphics-recovery='true'] [role='alertdialog'], ${selector} [role='group'][aria-label='3D 캐릭터 편집 뷰포트'] canvas`)), viewportSelector, { timeout: 45000 }).catch((error) => { result.entryWaitError = error.message; });
  result.webgl2 = await page.evaluate(() => {
    const probe = document.createElement("canvas");
    try {
      const gl = probe.getContext("webgl2");
      if (!gl) return { available: false };
      const observed = { available: true, version: gl.getParameter(gl.VERSION), renderer: gl.getParameter(gl.RENDERER) };
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return observed;
    } catch (error) { return { available: false, reason: String(error) }; }
  });
  result.recovery = await page.evaluate(inspectExperienceCharacterRecovery, result.route);
  const viewport = page.locator(viewportSelector).first();
  const canvas = viewport.getByRole("group", { name: "3D 캐릭터 편집 뷰포트", exact: true }).locator("canvas").first();
  if (result.recovery.visible || !result.webgl2.available) {
    result.status = "blocked-graphics-unavailable";
  } else if (await canvas.isVisible()) {
    const sample = page.getByRole("button", { name: "샘플 캐릭터 불러오기", exact: true });
    if (await sample.isVisible() && await sample.isEnabled()) {
      await sample.click();
      result.actions.push({ kind: "click", target: "샘플 캐릭터 불러오기", expectedStaticModel: "/vrm/sample.vrm" });
    }
    await page.waitForFunction(({ selector, native }) => {
      const host = document.querySelector(selector);
      if (native) return [...(host?.querySelectorAll("button") || [])].some((element) => element.textContent?.trim() === "이 포즈로 추가" && !element.disabled);
      const status = host?.querySelector("[data-character-hud-status='true'] [role='status']")?.textContent || "";
      const ready = [...(host?.querySelectorAll("button") || [])].find((element) => (element.getAttribute("aria-label") || element.textContent?.trim()) === "시점 초기화");
      return ready && !ready.disabled && !/모델 없음|불러오는|불러오기 중|불러오기 실패|loading/iu.test(status);
    }, { selector: viewportSelector, native: nativePoser }, { timeout: 20000 }).catch((error) => { result.modelReadyWaitError = error.message; });
    result.modelLabel = await (nativePoser ? viewport.locator("header p") : page.locator("[data-character-shaper-model-name='true']")).allTextContents();
    result.modelStatus = await viewport.locator(nativePoser ? "[role='status']" : "[data-character-hud-status='true'] [role='status']").allTextContents();
    if (nativePoser) result.nativeModelReadyControl = { label: "이 포즈로 추가", enabled: await viewport.getByRole("button", { name: "이 포즈로 추가", exact: true }).isEnabled(), action: "not-executed" };
    result.controls = await viewport.getByRole("button").evaluateAll((elements) => elements.filter((element) => ["확대", "시점 초기화"].includes(element.getAttribute("aria-label") || element.textContent?.trim())).map((element) => ({ label: element.getAttribute("aria-label") || element.textContent?.trim(), enabled: !element.disabled })));
    result.canvas = await canvas.evaluate(async (element) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = element.getBoundingClientRect();
      const value = { backingWidth: element.width, backingHeight: element.height, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
      try {
        const gl = element.getContext("webgl2");
        if (!gl) return { ...value, context: "not-webgl2" };
        const bytes = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        const colors = new Set(); let nonTransparent = 0;
        for (let index = 0; index < bytes.length; index += 4) { if (bytes[index + 3]) nonTransparent += 1; if (index % 64 === 0) colors.add(`${bytes[index]},${bytes[index + 1]},${bytes[index + 2]},${bytes[index + 3]}`); }
        return { ...value, context: "webgl2", lost: gl.isContextLost(), readError: gl.getError(), nonTransparentPixels: nonTransparent, sampledColors: colors.size, pixelLimit: "보존하지 않는 drawing buffer는 이미 지워졌을 수 있으므로 화면 PNG와 함께 검토한다." };
      } catch (error) { return { ...value, pixelReadError: String(error) }; }
    });
    await canvas.screenshot({ path: path.join(output, "actual-canvas.png"), animations: "disabled" });
    result.status = "canvas-observed-requires-visual-review";
  } else result.status = "incomplete-entry";
  result.finalUrl = page.url();
  await page.screenshot({ path: path.join(output, "character-desktop-light.png"), animations: "disabled", timeout: 20000 });
  await context.close();
} catch (error) { result.status = "failed"; result.error = error.message; }
finally { await browser.close(); await writeFile(path.join(output, "summary.json"), JSON.stringify(result, null, 2)); }
console.log(JSON.stringify(result));
if (["failed", "incomplete-entry"].includes(result.status)) process.exitCode = 1;
