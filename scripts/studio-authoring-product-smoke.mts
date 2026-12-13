/** 빌드된 제품의 게스트 제작 동선 검사. 지정한 로컬 preview를 사용하고 원시 오류를 보존한다. */
import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Browser, Page } from "playwright";

const projectRoot = path.resolve(process.env.STUDIO_SMOKE_PROJECT_ROOT
  ?? path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const base = new URL(process.env.STUDIO_SMOKE_BASE_URL ?? "http://127.0.0.1:4173");
assert(base.protocol === "http:" && base.hostname === "127.0.0.1" && base.port
  && !base.username && !base.password, "API 없는 로컬 production preview의 http://127.0.0.1:포트를 지정하세요.");
const configuredEvidence = process.env.STUDIO_SMOKE_EVIDENCE_DIR;
const evidenceRoot = path.resolve(configuredEvidence ?? tmpdir());
const relativeEvidence = path.relative(projectRoot, evidenceRoot);
assert(relativeEvidence === ".." || relativeEvidence.startsWith(`..${path.sep}`), "증거 폴더는 저장소 밖에 지정하세요.");
const evidence = configuredEvidence === undefined
  ? await mkdtemp(path.join(evidenceRoot, "toonstudio-production-routes-"))
  : evidenceRoot;
if (configuredEvidence !== undefined) await mkdir(evidence, { recursive: true });
const chrome = process.env.STUDIO_BROWSER_EXECUTABLE ?? process.env.STUDIO_CHROME_PATH;
const args = ["--disable-dev-shm-usage", ...(process.env.STUDIO_SMOKE_SWIFTSHADER === "1"
  ? ["--enable-unsafe-swiftshader", "--use-gl=swiftshader"] : [])];
const profiles = [{ id: "desktop", width: 1440, height: 900 }, { id: "mobile", width: 375, height: 812 }];
type Facts = Record<string, unknown>;
type Layout = { overflowPx: number; brokenVisibleImages: string[]; scriptSources: string[] };
type Step = { id: string; status: "passed" | "failed" | "not-exercised"; facts?: Facts; error?: string; screenshot?: string };
type Case = { profile: string; route: string; steps: Step[]; runtimeErrors: unknown[]; unavailablePreviewApis: string[];
  rawConsoleErrors: string[]; rawHttpFailures: Facts[]; rawRequestFailures: Facts[]; droppedDiagnostics: number; fatal?: string; finalScreenshot?: string;
  staticPreviewOnlyErrors?: unknown[]; frontendRuntimeErrors?: unknown[] };
const cases: Case[] = [];
const report: Facts = {
  startedAt: new Date().toISOString(), projectRoot, baseUrl: base.origin,
  expectedBuildSha: process.env.STUDIO_EXPECTED_BUILD_SHA ?? null, expectedBuildShaVerified: false,
  chromiumExecutable: chrome ?? "Playwright 관리 Chromium", chromiumArgs: args,
  scope: {
    actualAppRoutes: ["/studio/stories", "/studio/canvas", "/studio/bg3d"],
    mockedResponses: ["GET /api/auth/session → { authenticated: false, user: null }"],
    guestLocalStorage: true, serviceWorker: "blocked", softwareGpuRequested: process.env.STUDIO_SMOKE_SWIFTSHADER === "1",
    serverSave: "not-exercised", publicPublish: "not-exercised", aiGeneration: "not-exercised",
    pixelCorrectness: "not-exercised", sourceInspector: "not-exercised: 새 빈 게스트 원고에 기존 생성 이미지가 없음",
  }, cases,
};
const errorText = (error: unknown) => error instanceof Error ? `${error.name}: ${error.message}` : String(error);
let browser: Browser | undefined;
let interrupted = false;
const stop = () => { interrupted = true; void browser?.close(); };
process.once("SIGINT", stop); process.once("SIGTERM", stop);

try {
  const require = createRequire(path.join(projectRoot, "package.json"));
  const { chromium, expect } = require("@playwright/test") as typeof import("@playwright/test");
  const {
    installStudioInAppGuestBoundary, installStudioInAppFirstRunState, collectStudioInAppRuntimeErrors,
  } = await import(pathToFileURL(path.join(projectRoot, "scripts/lib/studio-inapp-sweep-harness.mts")).href);
  browser = await chromium.launch({ headless: true, args, ...(chrome ? { executablePath: chrome } : {}) });

  async function layout(page: Page): Promise<Layout> {
    return page.evaluate(() => ({
      overflowPx: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      brokenVisibleImages: [...document.images].filter(image => {
        const rect = image.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(image).visibility !== "hidden"
          && image.complete && image.naturalWidth === 0;
      }).map(image => image.currentSrc || image.src),
      scriptSources: [...document.scripts].map(script => script.src).filter(Boolean).slice(0, 15),
    }));
  }

  for (const profile of profiles) for (const route of ["stories", "canvas", "bg3d"]) {
    if (interrupted) throw new Error("사용자 중단");
    const result: Case = { profile: profile.id, route: `/studio/${route}`, steps: [], runtimeErrors: [],
      unavailablePreviewApis: [], rawConsoleErrors: [], rawHttpFailures: [], rawRequestFailures: [], droppedDiagnostics: 0 };
    cases.push(result);
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height },
      locale: "ko-KR", isMobile: profile.id === "mobile", hasTouch: profile.id === "mobile",
      deviceScaleFactor: 1, reducedMotion: "reduce", acceptDownloads: true, serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000); page.setDefaultNavigationTimeout(90_000);
    let currentStep = "boot";
    const record = <T,>(target: T[], value: T) => {
      if (target.length < 2000) target.push(value); else result.droppedDiagnostics++;
    };
    page.on("console", message => { if (message.type() === "error") record(result.rawConsoleErrors, `${currentStep}: ${message.text()} @ ${message.location().url}`); });
    page.on("response", response => { if (response.status() >= 400) record(result.rawHttpFailures,
      { step: currentStep, method: response.request().method(), url: response.url(), status: response.status() }); });
    page.on("requestfailed", request => record(result.rawRequestFailures,
      { step: currentStep, method: request.method(), url: request.url(), error: request.failure()?.errorText }));
    const collector = await collectStudioInAppRuntimeErrors(page, { staticPreviewUrl: base.origin });
    async function screenshot(id: string): Promise<string> {
      const file = path.join(evidence, `${profile.id}-${route}-${id}.png`);
      await page.screenshot({ path: file, fullPage: false, timeout: 15_000 }); return file;
    }
    async function step(id: string, action: () => Promise<Facts | void>): Promise<void> {
      currentStep = id; collector.setStep(id);
      const outcome: Step = { id, status: "passed" };
      result.steps.push(outcome);
      try {
        const facts = await action();
        if (facts) { outcome.facts = facts; if (facts.notExercised === true) outcome.status = "not-exercised"; }
      } catch (error) { outcome.status = "failed"; outcome.error = errorText(error); throw error; }
      finally {
        try { outcome.screenshot = await screenshot(id); }
        catch (error) { outcome.facts = { ...outcome.facts, screenshotError: errorText(error) }; }
        await appendFile(path.join(evidence, "steps.jsonl"), JSON.stringify({ profile: profile.id, route, ...outcome }) + "\n");
      }
    }
    try {
      await installStudioInAppFirstRunState(page);
      await installStudioInAppGuestBoundary(page);
      await step("route-open", async () => {
        const response = await page.goto(new URL(result.route, base).href, { waitUntil: "domcontentloaded" });
        assert(response && response.status() < 400, `문서 응답 ${response?.status() ?? "없음"}`);
        if (route === "stories") await expect(page.getByTestId("tooning-pillar-tg").getByLabel("작품 제목", { exact: true })).toBeVisible({ timeout: 90_000 });
        else if (route === "canvas") {
          await expect(page.locator('[data-studio-editor="true"]')).toBeVisible({ timeout: 90_000 });
          await expect(page.locator("[data-studio-canvas-viewport]").first()).toBeVisible({ timeout: 90_000 });
          await expect(page.locator("[data-studio-canvas-viewport] canvas").first()).toBeVisible({ timeout: 90_000 });
          await expect(page.locator("[data-studio-canvas-input-notice]")).toHaveCount(0, { timeout: 90_000 });
        } else await expect(page.getByTestId("studio-bg3d-dialog")).toBeVisible({ timeout: 90_000 });
        const snapshot = await layout(page);
        assert(!snapshot.scriptSources.some(src => src.includes("/@vite/client")), "개발 서버의 Vite client가 보입니다.");
        return { responseStatus: response.status(), currentUrl: page.url(), ...snapshot };
      });

      if (route === "stories") {
        const scope = page.getByTestId("tooning-pillar-tg");
        const title = `프리뷰 원고 ${profile.id}`;
        const body = "첫 번째 장면. 주인공이 창문을 연다.\n\n두 번째 장면. 노을 아래 약속을 떠올린다.";
        await step("story-local-save", async () => {
          await scope.getByLabel("작품 제목", { exact: true }).fill(title);
          await scope.getByLabel("스토리 본문", { exact: true }).fill(body);
          await scope.getByRole("button", { name: "지금 저장", exact: true }).click();
          await expect(scope.getByRole("status").filter({ hasText: /^이 브라우저에 저장됨$/u })).toBeVisible();
          await expect(scope.getByRole("button", { name: "서버에 초안 저장", exact: true })).toBeDisabled();
          return { localSave: true, serverSave: "disabled for guest" };
        });
        await step("story-reload", async () => {
          await page.reload({ waitUntil: "domcontentloaded" });
          await expect(scope.getByLabel("작품 제목", { exact: true })).toHaveValue(title, { timeout: 90_000 });
          await expect(scope.getByLabel("스토리 본문", { exact: true })).toHaveValue(body);
          return { titleRetained: true, bodyRetained: true, scope: "same-context local browser storage" };
        });
        await step("story-backup", async () => {
          const pending = page.waitForEvent("download");
          await scope.getByRole("button", { name: "스토리 백업", exact: true }).click();
          const download = await pending;
          const file = path.join(evidence, `${profile.id}-story.toonstory.json`);
          await download.saveAs(file);
          const backup = JSON.parse(await readFile(file, "utf8"));
          assert.equal(backup.format, "toonstudio.story"); assert.equal(backup.version, 2);
          assert.equal(backup.title, title); assert.equal(backup.canvasText, body);
          assert.equal(backup.cloudBinding, null);
          return { file, suggestedFilename: download.suggestedFilename(), bodyVerified: true, serverBinding: null };
        });
      } else if (route === "canvas") {
        await step("canvas-artboard", async () => {
          const attempted: string[] = [];
          const intro = page.getByRole("button", { name: "시작 안내 닫기", exact: true });
          if (await intro.isVisible()) await intro.click();
          if (profile.id === "desktop") {
            await page.getByRole("button", { name: "레이어", exact: true }).click();
            attempted.push("레이어");
          } else {
            await page.locator('[data-studio-clarity-more-trigger="true"]').filter({ visible: true }).click();
            await page.getByRole("button", { name: "레이어·속성 보기", exact: true }).click();
            attempted.push("더보기 → 레이어·속성 보기");
          }
          await page.locator('[data-studio-inspector-primary-tab="document"]').filter({ visible: true }).click();
          await page.getByRole("tablist", { name: "페이지 설정", exact: true }).getByRole("tab", { name: "페이지", exact: true }).click();
          const section = page.locator('[data-inspector-control-id="section.canvas.surface"]').filter({ visible: true });
          if (await section.getAttribute("aria-expanded") !== "true") await section.click();
          await page.getByRole("button", { name: "배경 편집기 · 리사이저 열기", exact: true }).click();
          attempted.push("페이지 → 배경·종이 질감 → 배경 편집기 · 리사이저");
          const background = page.locator('[data-studio-background-panel="true"]').filter({ visible: true });
          await expect(background.first()).toBeVisible();
          await background.first().getByRole("tab", { name: "크기", exact: true }).click();
          const form = page.getByRole("form", { name: "대지 실제 크기", exact: true });
          await expect(form).toBeVisible();
          await form.getByLabel("대지 폭 (px)", { exact: true }).fill("1920");
          await form.getByLabel("대지 높이 (px)", { exact: true }).fill("1080");
          await form.getByRole("button", { name: "현재 페이지 크기 적용", exact: true }).click();
          const summary = page.locator('[data-studio-canvas-resizer="true"] .tabular-nums').first();
          await expect(summary).toHaveText(/1,?920\s*×\s*1,?080/u);
          return { attempted, hostSummary: await summary.innerText(), scope: "actual Host callback + reactive page size summary" };
        });
      } else {
        await step("bg3d-ready-or-fallback", async () => {
          const dialog = page.getByTestId("studio-bg3d-dialog");
          await expect(dialog.getByTestId("studio-bg3d-viewport")).toBeVisible();
          await page.waitForFunction(() => {
            const dialog = document.querySelector('[data-testid="studio-bg3d-dialog"]');
            const fallback = dialog?.querySelector('[data-testid="studio-bg3d-engine-unavailable"]');
            const state = dialog?.querySelector('[data-testid="studio-bg3d-active-engine-badge"]')?.getAttribute("data-readiness");
            return Boolean(fallback?.getClientRects().length) || state === "ready" || state === "error";
          }, undefined, { timeout: 90_000 });
          const badge = dialog.getByTestId("studio-bg3d-active-engine-badge");
          const readiness = await badge.getAttribute("data-readiness");
          const unavailable = dialog.getByTestId("studio-bg3d-engine-unavailable");
          const fallbackVisible = await unavailable.isVisible();
          const info = { readiness, selectedEngine: await badge.getAttribute("data-selected-engine"),
            activeEngine: await badge.getAttribute("data-active-engine"), workspace: await dialog.getAttribute("data-studio-bg3d-workspace"),
            fallbackVisible, notice: fallbackVisible ? await unavailable.innerText() : await badge.innerText() };
          if (fallbackVisible) {
            await expect(dialog.getByTestId("studio-bg3d-header-return-2d")).toBeEnabled();
            return { ...info, outcome: "fallback-ui-observed", renderingVerified: false };
          }
          assert.equal(readiness, "ready", "3D 오류 상태이며 명시적 엔진 폴백도 보이지 않습니다.");
          const surface = dialog.getByTestId("studio-bg3d-viewport").locator("canvas").first();
          await expect(surface).toBeVisible();
          const dimensions = await surface.evaluate(canvas => {
            if (!(canvas instanceof HTMLCanvasElement)) throw new Error("3D canvas 요소가 아닙니다.");
            return { width: canvas.width, height: canvas.height };
          });
          assert(dimensions.width > 0 && dimensions.height > 0, "3D canvas backing 크기가 비어 있습니다.");
          return { ...info, outcome: "ready-with-canvas", dimensions, pixelCorrectnessVerified: false };
        });
      }
      await step("layout", async () => {
        const snapshot = await layout(page);
        assert.equal(snapshot.overflowPx, 0, "가로 넘침");
        assert.deepEqual(snapshot.brokenVisibleImages, [], "깨진 표시 이미지");
        return snapshot;
      });
    } catch (error) { result.fatal = errorText(error); }
    finally {
      try { result.finalScreenshot = await screenshot("final"); } catch (error) { result.fatal ??= errorText(error); }
      await context.close();
      result.runtimeErrors = [...collector.errors];
      // 원시 오류를 보존하고, 서버 없는 이 localhost 프리뷰에서 실제 404 응답으로
      // 확인한 두 API의 브라우저 리소스 오류만 프런트엔드 기능 판정과 구별한다.
      const expectedUnavailable = new Set(result.rawHttpFailures.filter(failure =>
        failure.status === 404 && ((failure.method === "GET" && failure.url === `${base.origin}/api/health/capabilities`)
          || (failure.method === "POST" && failure.url === `${base.origin}/api/studio-realtime/tickets`)))
        .map(failure => `Failed to load resource: the server responded with a status of 404 (Not Found) @ ${failure.url}:0`));
      const isPreviewOnly = (error: unknown) => typeof error === "object" && error !== null
        && "channel" in error && error.channel === "console" && "text" in error && expectedUnavailable.has(String(error.text));
      result.staticPreviewOnlyErrors = result.runtimeErrors.filter(isPreviewOnly);
      result.frontendRuntimeErrors = result.runtimeErrors.filter(error => !isPreviewOnly(error));
      result.unavailablePreviewApis = [...collector.unavailablePreviewApis];
      await writeFile(path.join(evidence, "result.json"), JSON.stringify(report, null, 2) + "\n");
    }
  }
} catch (error) { report.fatal = errorText(error); }
finally {
  try { await browser?.close(); report.ownedBrowserClosed = true; }
  catch (error) { report.ownedBrowserClosed = false; report.closeError = errorText(error); }
  process.removeListener("SIGINT", stop); process.removeListener("SIGTERM", stop);
  const failures = cases.filter(result => result.fatal || result.frontendRuntimeErrors?.length || result.droppedDiagnostics || result.steps.some(step => step.status === "failed"));
  const partial = cases.some(result => result.steps.some(step => step.status === "not-exercised" || step.facts?.outcome === "fallback-ui-observed"));
  report.finishedAt = new Date().toISOString(); report.interrupted = interrupted;
  report.frontendOutcome = report.fatal || failures.length || interrupted ? "failed" : partial ? "partial" : "passed-limited-smoke";
  report.serverOutcome = "not-verified";
  await writeFile(path.join(evidence, "result.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ result: path.join(evidence, "result.json"), frontendOutcome: report.frontendOutcome, serverOutcome: report.serverOutcome }));
  process.exitCode = report.frontendOutcome === "failed" ? 1 : report.frontendOutcome === "partial" ? 2 : 0;
}
