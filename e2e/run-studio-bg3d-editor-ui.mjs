import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { BG3D_UI_AUTH_MODE, attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment, summarizeBg3dEditorUiDiagnostics } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { captureBg3dEditorViewport, inspectBg3dEditorContrast, inspectBg3dEditorGpu, inspectBg3dEditorUi } from "./helpers/studio-bg3d-editor-ui-audit.mjs";
import { BG3D_DIALOG, addBg3dUiPrimitive, exerciseBg3dUiEffects, exerciseBg3dUiPersonalMaterials,
  exerciseBg3dUiSections, importBg3dUiImageCharacter, openBg3dUiCamera, openBg3dUiEditor } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { copyBg3dUiSelection, exerciseBg3dUiDuplicate, pasteBg3dUiSelection } from "./helpers/studio-bg3d-editor-ui-clipboard.mjs";

// 서버는 실행자가 따로 시작한다. 기본값으로 외부 서비스에 접근하거나 프로덕션 빌드를 만들지 않는다.
const baseUrl = new URL(process.env.STUDIO_BG3D_UI_URL ?? "http://127.0.0.1:5261");
if (!["127.0.0.1", "localhost", "[::1]"].includes(baseUrl.hostname)) throw new Error("검증 주소는 로컬 편집기여야 해요.");
const ownRoot = fileURLToPath(new URL("../", import.meta.url));
const sourceRoot = path.resolve(process.env.STUDIO_BG3D_UI_SOURCE_ROOT ?? ownRoot);
const output = path.resolve(process.env.STUDIO_BG3D_UI_OUTPUT ?? "/tmp/toonstudio-background-editor-ui");
const mode = process.env.STUDIO_BG3D_UI_SCOPE ?? "full";
if (!["start", "full"].includes(mode)) throw new Error("검증 범위는 start 또는 full이어야 해요.");
const timeoutMs = Number(process.env.STUDIO_BG3D_UI_TIMEOUT_MS ?? (mode === "start" ? "90000" : "600000"));
if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("화면 검증 제한 시간을 확인해 주세요.");
const devices = [
  { name: "desktop", width: 1440, height: 900, mobile: false },
  { name: "mobile", width: 375, height: 812, mobile: true },
].filter(device => !process.env.STUDIO_BG3D_UI_DEVICE || device.name === process.env.STUDIO_BG3D_UI_DEVICE);
if (!devices.length) throw new Error("검증 화면 크기를 확인해 주세요.");
const git = (...args) => execFileSync("git", ["-C", sourceRoot, ...args], { encoding: "utf8", env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } }).trim();
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), sourceRoot, sourceHead: git("rev-parse", "HEAD"), sourceStatus: git("status", "--short"),
  url: baseUrl.href, mode, auth: BG3D_UI_AUTH_MODE,
  api: "Local explicit fixtures; unknown APIs respond 503 and remain in diagnostics. No signed-in account or server persistence is certified.",
  browser: null, devices: [], completed: false };
const flush = () => writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
await flush();
const readyUntil = Date.now() + 30_000;
let serverReady = false;
while (Date.now() < readyUntil) {
  try {
    const response = await fetch(new URL("/studio/bg3d", baseUrl), { signal: AbortSignal.timeout(2_000) });
    if (response.ok && response.headers.get("content-type")?.includes("text/html")) { serverReady = true; await response.body?.cancel(); break; }
    await response.body?.cancel();
  } catch (error) { report.lastReadinessError = String(error); }
  await new Promise(resolve => setTimeout(resolve, 250));
}
if (!serverReady) { report.readinessFailed = true; await flush(); throw new Error("30초 안에 로컬 편집기 서비스가 준비되지 않았어요."); }
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/tmp/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--renderer-process-limit=2"] });
report.browser = browser.version();
try {
  for (const device of devices) {
    const record = { name: device.name, viewport: { width: device.width, height: device.height }, steps: [], audits: [], diagnostics: [], failed: false };
    report.devices.push(record);
    const context = await browser.newContext({ viewport: record.viewport, locale: "ko-KR", timezoneId: "Asia/Seoul",
      reducedMotion: "reduce", isMobile: device.mobile, hasTouch: device.mobile, deviceScaleFactor: 1, serviceWorkers: "block" });
    let page = await context.newPage();
    const deadline = setTimeout(() => {
      record.deadlineReached = timeoutMs;
      record.deadlineUrl = page.url();
      void Promise.all([
        page.screenshot({ path: path.join(output, `${device.name}-deadline.png`), animations: "disabled", timeout: 5_000 })
          .catch(error => { record.deadlineScreenshotError = String(error); }),
        page.locator("body").innerText({ timeout: 5_000 }).then(value => { record.deadlineVisibleText = value.slice(0, 12_000); })
          .catch(error => { record.deadlineTextError = String(error); }),
      ])
        .finally(() => page.close().catch(error => { record.closeError = String(error); }));
    }, timeoutMs);
    const prepare = async current => {
      current.setDefaultTimeout(30_000);
      const diagnostics = attachBg3dEditorUiDiagnostics(current); record.diagnostics.push(diagnostics);
      await prepareBg3dEditorUiEnvironment(current, baseUrl.origin, diagnostics);
    };
    const step = async (name, action) => {
      const entry = { name, startedAt: new Date().toISOString(), status: "running" }; record.steps.push(entry); await flush();
      console.log(`${device.name}: ${name}`);
      try { entry.result = await action(); entry.status = "passed"; }
      catch (error) { entry.status = "failed"; entry.error = error instanceof Error ? error.stack : String(error); throw error; }
      finally { entry.finishedAt = new Date().toISOString(); await flush(); }
    };
    const checkpoint = async (name, selector = BG3D_DIALOG, contrast = true) => {
      const screenshot = path.join(output, `${device.name}-${name}.png`);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: screenshot, animations: "disabled", timeout: 30_000 });
      const geometry = await inspectBg3dEditorUi(page, selector);
      const audit = { name, selector, screenshot, geometry, contrast: null };
      record.audits.push(audit); await flush();
      if (contrast) { audit.contrast = await inspectBg3dEditorContrast(page, selector); await flush(); }
      return { screenshot, controls: geometry.controls.length, smallTargets: geometry.smallTargets.length,
        overflow: geometry.pageOverflowPx, brokenImages: geometry.brokenImages.length,
        contrastViolations: audit.contrast?.violations.length ?? null };
    };
    try {
      await prepare(page);
      let dialog;
      await step("open-editor-and-select-webgl2", async () => {
        dialog = await openBg3dUiEditor(page, baseUrl); record.gpu = await inspectBg3dEditorGpu(page);
        return { url: page.url(), gpu: record.gpu };
      });
      await step("initial-editor-layout", () => checkpoint("initial-editor", BG3D_DIALOG, false));
      await step("header-accessibility", () => checkpoint("header", "[data-bg3d-workspace-header]"));
      await step("add-real-primitive", () => addBg3dUiPrimitive(dialog));
      await step("actual-viewport-pixels", async () => {
        const pixels = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-viewport.png`));
        expect(pixels.width).toBeGreaterThan(200); expect(pixels.distinctColors).toBeGreaterThan(1); return pixels;
      });
      if (mode === "full") {
        await step("duplicate-preview-confirm-and-one-undo", () => exerciseBg3dUiDuplicate(page, dialog, device.mobile, checkpoint));
        await step("import-image-character", () => importBg3dUiImageCharacter(page, dialog));
        let imageFrame;
        await step("image-character-viewport-pixels", async () => {
          imageFrame = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-image-viewport.png`));
          expect(imageFrame.distinctColors).toBeGreaterThan(1); return imageFrame;
        });
        await step("image-character-accessibility", async () => {
          const id = await dialog.getByRole("region", { name: "이미지 캐릭터", exact: true }).getAttribute("aria-labelledby");
          if (!id) throw new Error("이미지 캐릭터 영역에 접근성 이름 연결이 없어요.");
          return checkpoint("image-character", `section[aria-labelledby="${id}"]`);
        });
        await step("save-rename-apply-personal-material", () => exerciseBg3dUiPersonalMaterials(dialog));
        await step("material-edit-changes-viewport-pixels", async () => {
          if (!imageFrame) throw new Error("재질 변경 전 실제 프레임이 없어요.");
          let frame, peakColorDelta = 0;
          await expect.poll(async () => {
            frame = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-material-viewport.png`));
            peakColorDelta = Math.max(...frame.colorTiles.map((value, index) => Math.abs(value - imageFrame.colorTiles[index])));
            return peakColorDelta;
          }, { timeout: 20_000, intervals: [250, 500, 1_000] }).toBeGreaterThan(3);
          return { ...frame, peakColorDelta };
        });
        await step("materials-accessibility", () => checkpoint("materials", 'section[aria-label="모델 재질"]'));
        await step("enable-depth-bloom-color", () => exerciseBg3dUiEffects(dialog));
        await step("effects-accessibility", () => checkpoint("effects", '[data-testid="bg3d-render-effects-panel"]'));
        await step("create-filled-section", () => exerciseBg3dUiSections(dialog));
        await step("section-accessibility", () => checkpoint("sections", '[data-testid="bg3d-section-panel"]'));
        await step("capture-real-shot-thumbnail", async () => {
          await openBg3dUiCamera(dialog);
          const camera = dialog.locator("#bg3d-view-section-camera");
          await camera.getByLabel("컷 이름", { exact: true }).fill("실제 장면 검증 컷");
          await camera.getByRole("button", { name: "현재 컷 기록", exact: true }).click();
          await camera.getByRole("button", { name: "실제 장면 검증 컷 · 미리보기 다시 촬영", exact: true }).click();
          const image = camera.getByRole("img", { name: "실제 장면 검증 컷 · 실제 장면 미리보기", exact: true });
          await expect(image).toBeVisible({ timeout: 90_000 });
          await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
          return image.evaluate(element => ({ width: element.naturalWidth, height: element.naturalHeight, sourceKind: element.src.split(":")[0] }));
        });
        await step("shot-preview-accessibility", () => checkpoint("shot-preview", "#bg3d-view-section-camera"));
        await step("turn-off-effects-and-remove-section", async () => {
          await dialog.getByTestId("bg3d-render-effects-panel").getByRole("button", { name: "화면 효과 모두 끄기", exact: true }).click();
          await dialog.getByTestId("bg3d-section-panel").getByRole("button", { name: "단면 삭제", exact: true }).click();
          return { removed: true };
        });
        await step("copy-through-native-os-clipboard", async () => {
          await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseUrl.origin });
          return copyBg3dUiSelection(page, dialog);
        });
        // 동시에 두 개의 거대한 렌더러를 띄우지 않는다. 원본을 닫고 다른 문서의 새 탭에서 OS 클립보드와 OPFS를 읽는다.
        await step("paste-in-another-document-tab", async () => {
          const sourceUrl = page.url(); await page.close(); page = await context.newPage(); await prepare(page);
          dialog = await openBg3dUiEditor(page, baseUrl, `/studio/draft/bg3d-ui-paste-${device.name}?workspace=3d`);
          const result = await pasteBg3dUiSelection(page, dialog, device.mobile);
          expect(result.url).not.toBe(sourceUrl);
          return { ...result, sourceUrl, separateTab: true, originalTabClosed: true };
        });
        await step("destination-accessibility", () => checkpoint("pasted-editor", BG3D_DIALOG, false));
      }
    } catch (error) {
      record.failed = true; record.error = error instanceof Error ? error.stack : String(error);
      try { await page.screenshot({ path: path.join(output, `${device.name}-failure.png`), animations: "disabled", timeout: 20_000 }); }
      catch (screenshotError) { record.screenshotError = String(screenshotError); }
    } finally {
      clearTimeout(deadline);
      record.diagnosticSummary = record.diagnostics.map(summarizeBg3dEditorUiDiagnostics);
      record.finishedAt = new Date().toISOString(); await flush(); await context.close();
    }
  }
} finally {
  await browser.close(); report.sourceHeadAfter = git("rev-parse", "HEAD");
  report.sourceUnchanged = report.sourceHeadAfter === report.sourceHead && git("status", "--short") === report.sourceStatus;
  report.finishedAt = new Date().toISOString(); report.completed = true;
  report.qualityFindings = report.devices.flatMap(device => device.audits.flatMap(audit => {
    const findings = [], prefix = `${device.name}/${audit.name}`;
    if (audit.geometry.pageOverflowPx > 0) findings.push(`${prefix}: 가로 오버플로 ${audit.geometry.pageOverflowPx}px`);
    if (audit.geometry.brokenImages.length) findings.push(`${prefix}: 깨진 이미지 ${audit.geometry.brokenImages.length}개`);
    if (audit.geometry.smallTargets.length) findings.push(`${prefix}: 44px 미만 조작 영역 ${audit.geometry.smallTargets.length}개`);
    if (audit.geometry.coveredControls.length) findings.push(`${prefix}: 다른 요소가 덮은 조작 영역 ${audit.geometry.coveredControls.length}개`);
    if (audit.geometry.horizontalClips.length) findings.push(`${prefix}: 가로 잘림 후보 ${audit.geometry.horizontalClips.length}개`);
    if (audit.contrast?.violations.length) findings.push(`${prefix}: 접근성 위반 ${audit.contrast.violations.length}개`);
    return findings;
  }));
  report.pass = report.sourceUnchanged && !report.devices.some(device => device.failed) && !report.qualityFindings.length
    && !report.devices.some(device => device.diagnosticSummary.some(summary => summary.pageErrors || summary.unexpectedHttpErrors.length || summary.unexpectedConsoleErrors.length || summary.failedRequests.length));
  report.manualContrastReview = report.devices.flatMap(device => device.audits.filter(audit => audit.contrast?.incomplete.length)
    .map(audit => ({ device: device.name, scope: audit.name, incomplete: audit.contrast.incomplete })));
  report.fullUiGateComplete = mode === "full" && devices.length === 2 && report.pass && !report.manualContrastReview.length
    && !report.devices.some(device => device.diagnosticSummary.some(summary => summary.consoleErrorsTotal || summary.expectedMockHttpErrors.length));
  await flush();
  console.log(JSON.stringify({ report: path.join(output, "report.json"), completed: report.completed, pass: report.pass,
    fullUiGateComplete: report.fullUiGateComplete, sourceUnchanged: report.sourceUnchanged,
    deviceFailures: report.devices.filter(device => device.failed).map(device => device.name), qualityFindings: report.qualityFindings }, null, 2));
  if (!(mode === "full" ? report.fullUiGateComplete : report.pass)) process.exitCode = 1;
}
