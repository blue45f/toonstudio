import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";

const ownRoot = fileURLToPath(new URL("../", import.meta.url));
const sourceRoot = path.resolve(process.env.STUDIO_BG3D_UI_SOURCE_ROOT ?? ownRoot);
const output = path.resolve(process.env.STUDIO_BG3D_CAPTURE_INTERACTION_OUTPUT ?? "/tmp/toonstudio-bg3d-capture-interaction-probe");
const timeoutMs = Number(process.env.STUDIO_BG3D_CAPTURE_INTERACTION_TIMEOUT_MS ?? "120000");
if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000) throw new Error("검사 제한 시간은 1초 이상의 정수여야 해요.");
const route = "/studio/bg3d-capture-interaction-probe";
const entryUrl = "/src/__studio-bg3d-capture-interaction-probe.tsx";
const entryId = path.join(sourceRoot, "apps/web/src/__studio-bg3d-capture-interaction-probe.tsx");
const fixture = path.join(ownRoot, "e2e/fixtures/studio-bg3d-capture-interaction-probe.tsx");
const boundaryFile = path.join(sourceRoot, "apps/web/src/domains/creator/bg3d/StudioBg3dCaptureInteractionBoundary.tsx");
const runnerFile = fileURLToPath(import.meta.url);
const git = (...args) => execFileSync("git", ["-C", sourceRoot, ...args], { encoding: "utf8",
  env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" } }).trim();
const hashFile = async file => createHash("sha256").update(await readFile(file)).digest("hex");
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS ??= "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH ??= "1";
process.env.TOONSTUDIO_VITE_STUDIO_HEADER_WARMUP = "0";

const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>촬영 입력 경계 검증</title><link rel="icon" href="data:,"></head><body style="margin:0;background:#f6f8fb">
<div id="root"></div><script type="module" src="${entryUrl}"></script></body></html>`;
const plugin = {
  name: "studio-bg3d-capture-interaction-probe",
  resolveId(id) { return id === entryUrl || id === entryId ? entryId : undefined; },
  load(id) { return id === entryId ? readFile(fixture, "utf8") : undefined; },
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      if (new URL(request.url ?? "/", "http://127.0.0.1").pathname !== route) return next();
      if (request.method !== "GET" && request.method !== "HEAD") { response.statusCode = 405; response.end(); return; }
      void server.transformIndexHtml(request.url ?? route, html).then(transformed => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(request.method === "HEAD" ? undefined : transformed);
      }).catch(next);
    });
  },
};
const report = {
  kind: "bg3d-capture-interaction-boundary", startedAt: new Date().toISOString(), sourceRoot,
  sourceHead: git("rev-parse", "HEAD"), sourceStatus: git("status", "--short"),
  sourceHash: await hashFile(boundaryFile), fixtureHash: await hashFile(fixture), runnerHash: await hashFile(runnerFile), timeoutMs,
  scope: "실제 제품 CaptureInteractionBoundary와 Chromium native inert·초점·Tab·신뢰된 입력 이벤트",
  lifecycle: "presentationBusy·previewOwner·marker 개수는 명시적 fixture 입력이다. busy는 현재 Modal과 같은 OR 계약으로 전달한다.",
  excluded: ["실제 GPU 제출·완료", "실제 lease hook의 소유권 수명", "Modal 연결 자체", "ProductionPassSelector 명령 가드와 focus 반환",
    "제품 전체 CSS·레이아웃·접근성", "전체 BG3D 편집기", "원고 host", "모델·재질·SQLite·OPFS", "로그인·서버", "전체 타입·빌드·CI·배포"],
  devices: [], errors: [], completed: false, boundaryUiComplete: false, componentUiComplete: false,
  fullUiGateComplete: false, gpuRenderComplete: false,
};
await mkdir(output, { recursive: true });
const flush = () => writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
await flush();
let server, browser;

async function readState(page) {
  const text = await page.locator("#probe-state").textContent();
  if (!text) throw new Error("실제 fixture 상태가 없어요.");
  return JSON.parse(text);
}

async function snapshot(page) {
  return { input: await readState(page), dom: await page.evaluate(() => {
    const boundary = document.querySelector("[data-bg3d-capture-boundary]");
    return { active: document.activeElement?.id ?? "", nativeInert: "inert" in HTMLElement.prototype,
      boundaryInert: boundary?.hasAttribute("inert") ?? null, ariaBusy: boundary?.getAttribute("aria-busy") ?? null,
      markers: boundary?.querySelectorAll('[data-bg3d-output-preview-interactive="true"]').length ?? null,
      controls: Array.from(document.querySelectorAll("button")).map(button => ({ id: button.id, disabled: button.disabled,
        inertAncestor: button.closest("[inert]")?.id || (button.closest("[inert]")?.hasAttribute("data-bg3d-capture-boundary") ? "capture-boundary" : null) })) };
  }) };
}

async function pointClick(page, id, mobile) {
  const control = page.locator(`#${id}`);
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) throw new Error(`${id}의 실제 클릭 위치가 없어요.`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (mobile) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
  return { id, ...point, input: mobile ? "native-touch" : "native-mouse" };
}

async function assertBlocked(page, ids, mobile) {
  const before = await readState(page), attempts = [];
  for (const id of ids) {
    const control = page.locator(`#${id}`);
    await expect.poll(() => control.evaluate(element => element.closest("[inert]") !== null)).toBe(true);
    await control.focus();
    await expect(control).not.toBeFocused();
    attempts.push(await pointClick(page, id, mobile));
    await expect(control).not.toBeFocused();
  }
  const after = await readState(page);
  expect({ scene: after.sceneCount, preview: after.previewCount, existing: after.existingCount })
    .toEqual({ scene: before.sceneCount, preview: before.previewCount, existing: before.existingCount });
  return { before, attempts, after };
}

async function pressAndKeepFocus(page, id, expectedPhase) {
  const control = page.locator(`#${id}`), node = await control.elementHandle();
  if (!node) throw new Error(`${id} DOM을 확인하지 못했어요.`);
  try {
    await control.focus();
    const before = await snapshot(page);
    await page.keyboard.press("Enter");
    await expect(page.locator("#probe-state")).toHaveAttribute("data-phase", expectedPhase);
    await expect(control).toBeFocused();
    const identity = await node.evaluate(element => ({ connected: element.isConnected,
      sameNode: document.getElementById(element.id) === element, focused: document.activeElement === element,
      inert: element.closest("[inert]") !== null }));
    expect(identity).toEqual({ connected: true, sameNode: true, focused: true, inert: false });
    return { before, identity, after: await snapshot(page) };
  } finally { await node.dispose(); }
}

async function assertTabPath(page, start, keys, expected) {
  await page.locator(`#${start}`).focus();
  const observed = [];
  for (let index = 0; index < keys.length; index += 1) {
    await page.keyboard.press(keys[index]);
    await expect(page.locator(`#${expected[index]}`)).toBeFocused();
    observed.push(await page.evaluate(() => document.activeElement?.id ?? ""));
  }
  return { start, keys, expected, observed };
}

try {
  server = await createServer({ configFile: path.join(sourceRoot, "apps/web/vite.config.ts"),
    appType: "custom", clearScreen: false, plugins: [plugin],
    server: { host: "127.0.0.1", port: 0, strictPort: true, preTransformRequests: false } });
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === "string") throw new Error("로컬 Vite 주소가 없어요.");
  report.url = `http://127.0.0.1:${address.port}${route}`;
  report.configuration = { configFile: server.config.configFile, publicDir: server.config.publicDir,
    preTransformRequests: server.config.server.preTransformRequests,
    plugins: server.config.plugins.map(item => item.name),
    projectReactCompiler: server.config.plugins.some(item => item.name === "@rolldown/plugin-babel"),
    globalStyles: "fixture inline geometry only; 전체 제품 CSS 검증 제외" };
  expect(report.configuration.projectReactCompiler).toBe(true);
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/tmp/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=2", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  report.browser = browser.version();
  for (const device of [{ name: "desktop", width: 1440, height: 900, mobile: false }, { name: "mobile", width: 375, height: 812, mobile: true }]) {
    const record = { ...device, steps: [], moduleRequests: [], pageErrors: [], consoleErrors: [], httpErrors: [], requestFailures: [], completed: false };
    report.devices.push(record); await flush();
    const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, locale: "ko-KR",
      isMobile: device.mobile, hasTouch: device.mobile, deviceScaleFactor: 1, serviceWorkers: "block" });
    const page = await context.newPage(); page.setDefaultTimeout(8000); page.setDefaultNavigationTimeout(timeoutMs);
    page.on("pageerror", error => record.pageErrors.push(error.message));
    page.on("console", message => { if (message.type() === "error") record.consoleErrors.push(message.text()); });
    page.on("response", response => { if (response.status() >= 400) record.httpErrors.push({ status: response.status(), url: response.url() }); });
    page.on("requestfailed", request => record.requestFailures.push({ url: request.url(), failure: request.failure()?.errorText }));
    page.on("request", request => { if (request.resourceType() === "script") record.moduleRequests.push(request.url()); });
    const boundary = page.locator("[data-bg3d-capture-boundary]"), state = page.locator("#probe-state");
    const deadline = setTimeout(() => {
      record.deadlineReached = true;
      void page.screenshot({ path: path.join(output, `${device.name}-deadline.png`), fullPage: true, timeout: 3000 })
        .catch(error => { record.screenshotError = String(error); })
        .finally(() => page.close().catch(error => { record.closeError = String(error); }));
    }, timeoutMs);
    const step = async (name, action) => {
      const entry = { name, status: "running", startedAt: new Date().toISOString() }; record.steps.push(entry); await flush();
      console.log(`${device.name}/capture-boundary: ${name}`);
      try { entry.result = await action(); entry.snapshot = await snapshot(page); entry.status = "passed"; }
      catch (error) { entry.status = "failed"; entry.error = error instanceof Error ? error.stack : String(error); throw error; }
      finally { entry.finishedAt = new Date().toISOString(); await flush(); }
    };
    try {
      await step("actual-component-and-native-inert", async () => {
        await page.goto(report.url, { waitUntil: "load" });
        await page.getByTestId("capture-interaction-probe").waitFor();
        expect(await page.evaluate(() => "inert" in HTMLElement.prototype)).toBe(true);
        expect(record.moduleRequests.some(url => new URL(url).pathname.endsWith("/StudioBg3dCaptureInteractionBoundary.tsx"))).toBe(true);
        return { nativeInert: true, actualProductBoundaryRequested: true };
      });
      await step("unlocked-click-positive-control", async () => {
        const clicked = await pointClick(page, "scene-before", device.mobile);
        await expect(state).toHaveAttribute("data-scene-count", "1");
        await page.locator("#scene-before").focus(); await expect(page.locator("#scene-before")).toBeFocused();
        await assertBlocked(page, ["existing-locked"], device.mobile); return clicked;
      });
      await step("preview-focus-survives-busy", async () => {
        await page.locator("#fixture-reset").click();
        const result = await pressAndKeepFocus(page, "preview-start", "preview");
        await expect(state).toHaveAttribute("data-preview-owner", "true"); await expect(boundary).toHaveAttribute("aria-busy", "true");
        await expect(boundary).not.toHaveAttribute("inert");
        await page.screenshot({ path: path.join(output, `${device.name}-preview-owner.png`), fullPage: true }); return result;
      });
      await step("native-click-and-focus-blocked-outside-preview", async () => {
        const result = await assertBlocked(page, ["scene-before", "nested-scene-before", "nested-scene-after", "scene-after", "existing-locked"], device.mobile);
        await page.locator("#preview-action").click(); await expect(state).toHaveAttribute("data-preview-count", "1"); return result;
      });
      await step("native-tab-skips-locked-controls", () => assertTabPath(page, "outside-before",
        ["Tab", "Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"],
        ["preview-start", "preview-action", "preview-drain", "preview-close", "outside-after", "preview-close", "preview-drain", "preview-action", "preview-start", "outside-before"]));
      await step("draining-owner-input-keeps-boundary-busy", async () => {
        const result = await pressAndKeepFocus(page, "preview-drain", "draining");
        await expect(state).toHaveAttribute("data-presentation-busy", "false"); await expect(state).toHaveAttribute("data-preview-owner", "true");
        await expect(boundary).toHaveAttribute("aria-busy", "true"); await expect(boundary).not.toHaveAttribute("inert");
        await assertBlocked(page, ["scene-before"], device.mobile); return result;
      });
      await step("mutation-observer-locks-late-sibling", async () => {
        await page.locator("#fixture-add-sibling").click();
        return assertBlocked(page, ["late-scene"], device.mobile);
      });
      for (const markers of [0, 2]) await step(`marker-${markers}-fails-closed-and-recovers`, async () => {
        const before = await readState(page);
        await page.locator(`#fixture-markers-${markers}`).click(); await expect(boundary).toHaveAttribute("inert");
        const blocked = await assertBlocked(page, ["scene-before", "preview-action", ...(markers === 2 ? ["duplicate-preview"] : [])], device.mobile);
        const closed = await snapshot(page);
        expect(closed.input.presentationBusy).toBe(false); expect(closed.input.previewOwner).toBe(true);
        await page.locator("#fixture-markers-1").click(); await expect(boundary).not.toHaveAttribute("inert");
        await page.locator("#preview-action").click(); await expect(state).toHaveAttribute("data-preview-count", String(before.previewCount + 1));
        return { blocked, closed, recovered: await snapshot(page) };
      });
      await step("closed-preview-stays-busy-until-owner-release-input", async () => {
        await page.locator("#preview-close").click(); await expect(boundary).toHaveAttribute("inert");
        await expect(state).toHaveAttribute("data-presentation-busy", "false"); await expect(state).toHaveAttribute("data-preview-owner", "true");
        const blocked = await assertBlocked(page, ["scene-before", "preview-action"], device.mobile);
        await page.locator("#fixture-release").click(); await expect(boundary).not.toHaveAttribute("inert");
        await expect(state).toHaveAttribute("data-busy", "false"); await pointClick(page, "scene-before", device.mobile);
        await expect(state).toHaveAttribute("data-scene-count", "1"); await expect(page.locator("#existing-inert")).toHaveAttribute("inert");
        return blocked;
      });
      await step("preview-to-ordinary-lock-and-native-tab", async () => {
        await page.locator("#fixture-reset").click(); await pressAndKeepFocus(page, "preview-start", "preview");
        await page.locator("#fixture-ordinary").click(); await expect(boundary).toHaveAttribute("inert");
        await expect(state).toHaveAttribute("data-preview-owner", "false");
        const blocked = await assertBlocked(page, ["scene-before", "preview-action"], device.mobile);
        const tab = await assertTabPath(page, "outside-before", ["Tab", "Shift+Tab"], ["outside-after", "outside-before"]);
        return { blocked, tab };
      });
      await step("release-restores-owned-locks-only", async () => {
        await page.locator("#fixture-release").click(); await expect(boundary).not.toHaveAttribute("inert");
        await expect(boundary).not.toHaveAttribute("aria-busy", "true");
        await expect(page.locator("#existing-inert")).toHaveAttribute("inert");
        const tab = await assertTabPath(page, "outside-before", ["Tab"], ["scene-before"]);
        await pointClick(page, "scene-before", device.mobile); await expect(state).toHaveAttribute("data-scene-count", "1");
        await assertBlocked(page, ["existing-locked"], device.mobile);
        const final = await readState(page); expect(final.events.length).toBeGreaterThan(0);
        expect(final.events.every(event => event.trusted === true)).toBe(true);
        await page.screenshot({ path: path.join(output, `${device.name}-released.png`), fullPage: true }); return { tab, final };
      });
      expect(record.pageErrors).toEqual([]); expect(record.consoleErrors).toEqual([]);
      expect(record.httpErrors).toEqual([]); expect(record.requestFailures).toEqual([]);
      record.completed = true;
    } catch (error) {
      record.error = error instanceof Error ? error.stack : String(error);
      try { await page.screenshot({ path: path.join(output, `${device.name}-failure.png`), fullPage: true, timeout: 5000 }); }
      catch (failure) { record.screenshotError = String(failure); }
    } finally { clearTimeout(deadline); await context.close(); record.finishedAt = new Date().toISOString(); await flush(); }
  }
} catch (error) {
  report.errors.push(error instanceof Error ? error.stack : String(error));
} finally {
  try { await browser?.close(); } catch (error) { report.errors.push(`브라우저 종료: ${String(error)}`); }
  try { await server?.close(); } catch (error) { report.errors.push(`서버 종료: ${String(error)}`); }
  report.sourceHeadAfter = git("rev-parse", "HEAD");
  report.sourceUnchanged = report.sourceHeadAfter === report.sourceHead && git("status", "--short") === report.sourceStatus
    && await hashFile(boundaryFile) === report.sourceHash && await hashFile(fixture) === report.fixtureHash
    && await hashFile(runnerFile) === report.runnerHash;
  report.unexpectedEditorModules = report.devices.flatMap(device => device.moduleRequests.filter(url =>
    /\/(?:StudioCuttoonEditorHost|StudioBg3dEditorModal|StudioBackground3D)\.tsx(?:[?#]|$)/u.test(url)));
  report.completed = true;
  report.boundaryUiComplete = report.errors.length === 0 && report.sourceUnchanged && report.unexpectedEditorModules.length === 0
    && report.devices.length === 2 && report.devices.every(device => device.completed && !device.error && !device.deadlineReached
      && device.steps.length === 12 && device.steps.every(step => step.status === "passed"));
  report.finishedAt = new Date().toISOString(); await flush();
  console.log(JSON.stringify({ report: path.join(output, "report.json"), boundaryUiComplete: report.boundaryUiComplete,
    componentUiComplete: false, fullUiGateComplete: false, gpuRenderComplete: false, devices: report.devices.map(device => ({
      name: device.name, completed: device.completed, steps: device.steps.length, error: device.error ?? null })) }, null, 2));
  if (!report.boundaryUiComplete) process.exitCode = 1;
}
