import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, expect } from "@playwright/test";
import { attachBg3dEditorUiDiagnostics, prepareBg3dEditorUiEnvironment, summarizeBg3dEditorUiDiagnostics } from "./helpers/studio-bg3d-editor-ui-environment.mjs";
import { captureBg3dEditorViewport, inspectBg3dEditorContrast, inspectBg3dEditorGpu, inspectBg3dEditorUi } from "./helpers/studio-bg3d-editor-ui-audit.mjs";
import { BG3D_DIALOG, addBg3dUiPrimitive, exerciseBg3dUiEffects, exerciseBg3dUiPersonalMaterials,
  exerciseBg3dUiSections, importBg3dUiImageCharacter, openBg3dUiCamera, selectBg3dUiTask } from "./helpers/studio-bg3d-editor-ui-journey.mjs";
import { copyBg3dUiSelection, exerciseBg3dUiDuplicate, pasteBg3dUiSelection } from "./helpers/studio-bg3d-editor-ui-clipboard.mjs";
import { BG3D_COMPONENT_UI_ROUTE, BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS, isCuttoonHostRequest, readBg3dComponentBrowserHeap, readBg3dComponentUiProfile, summarizeBg3dComponentUi } from "./helpers/studio-bg3d-component-ui-contract.mjs";
import { openBg3dComponentDocument, verifyBg3dComponentFinalQuality } from "./helpers/studio-bg3d-component-ui-quality.mjs";
import { exerciseBg3dOutputPreview } from "./helpers/studio-bg3d-output-preview-journey.mjs";

/** 실제 제품 컴포넌트 보조 검사다. 전체 제품 route의 통과 여부는 항상 별도로 남긴다. */
export async function runStudioBg3dComponentUi({ sourceRoot, baseUrl, configuration, qualityProfile = "default" }) {
  const profile = readBg3dComponentUiProfile(qualityProfile);
  const browserHeapMb = readBg3dComponentBrowserHeap(process.env.STUDIO_BG3D_UI_BROWSER_HEAP_MB);
  const output = path.resolve(process.env.STUDIO_BG3D_UI_OUTPUT ?? "/tmp/toonstudio-background-component-ui");
  const timeoutMs = Number(process.env.STUDIO_BG3D_UI_TIMEOUT_MS ?? "600000");
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("화면별 검사 제한 시간을 확인해 주세요.");
  const git = (...args) => execFileSync("git", ["-C", sourceRoot, ...args], {
    encoding: "utf8", env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0" },
  }).trim();
  const report = {
    kind: "bg3d-component-ui", startedAt: new Date().toISOString(), sourceRoot,
    sourceHead: git("rev-parse", "HEAD"), sourceStatus: git("status", "--short"), configuration,
    url: new URL(BG3D_COMPONENT_UI_ROUTE, baseUrl).href, auth: "guest", timeoutMs,
    qualityProfile: profile, browserHeapMb,
    qualityExclusions: profile === "low-quality" ? [...BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS] : [],
    enginePrecondition: profile === "low-quality"
      ? "각 새 페이지에서 제품 SQLite preference API로 WebGPU를 저장·재조회한 뒤 모달을 열고, 실제 제품 버튼으로 저품질과 WebGL2를 선택합니다."
      : "추가 엔진 preference 사전 설정 없음",
    scope: "Actual StudioBackground3D, canonical state, History, rendering, model/material SQLite and OPFS; product Vite configuration.",
    excluded: ["Full /studio/bg3d route", "Cuttoon manuscript host", "Parent manuscript insertion and persistence", "Signed-in account", "Team authorization", "Production build, CI and deployment"],
    api: "Explicit local guest fixtures. Unknown API requests fail with 503 and remain failures.",
    devices: [], completed: false, componentUiComplete: false, fullUiGateComplete: false,
  };
  await mkdir(output, { recursive: true });
  const flush = () => writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  await flush();
  const devices = [
    { name: "desktop", width: 1440, height: 900, mobile: false },
    { name: "mobile", width: 375, height: 812, mobile: true },
  ];
  try {
    for (const device of devices) {
      const record = { name: device.name, viewport: { width: device.width, height: device.height },
        steps: [], audits: [], diagnostics: [], moduleRequests: [], workerUrls: [], qualitySessions: [], failed: false, completed: false };
      report.devices.push(record); await flush();
      const requested = new Set(), workers = new Set();
      let browser, context, page, deadline;
      const step = async (name, action) => {
        const entry = { name, status: "running", startedAt: new Date().toISOString() }; record.steps.push(entry); await flush();
        console.log(`${device.name}/component: ${name}`);
        try { entry.result = await action(); entry.status = "passed"; return entry.result; }
        catch (error) { entry.status = "failed"; entry.error = error instanceof Error ? error.stack : String(error); throw error; }
        finally { entry.finishedAt = new Date().toISOString(); await flush(); }
      };
      const prepare = async current => {
        current.setDefaultTimeout(30_000);
        const diagnostics = attachBg3dEditorUiDiagnostics(current); record.diagnostics.push(diagnostics);
        current.on("request", request => {
          const url = request.url();
          if (!url.startsWith(baseUrl.origin) || requested.has(url)) return;
          if (/\.(?:[cm]?[jt]sx?)(?:[?#]|$)/u.test(url) || isCuttoonHostRequest(url)) {
            requested.add(url); record.moduleRequests.push(url);
          }
        });
        current.on("worker", worker => {
          const url = worker.url(); if (!workers.has(url)) { workers.add(url); record.workerUrls.push(url); }
        });
        await prepareBg3dEditorUiEnvironment(current, baseUrl.origin, diagnostics);
      };
      const checkpoint = async (name, selector = BG3D_DIALOG, contrast = true) => {
        const screenshot = path.join(output, `${device.name}-${name}.png`);
        await page.mouse.move(0, 0);
        await page.screenshot({ path: screenshot, animations: "disabled", timeout: 30_000 });
        const audit = { name, selector, screenshot, geometry: await inspectBg3dEditorUi(page, selector), contrast: null };
        record.audits.push(audit); await flush();
        if (contrast) { audit.contrast = await inspectBg3dEditorContrast(page, selector); await flush(); }
        return { screenshot, overflow: audit.geometry.pageOverflowPx, smallTargets: audit.geometry.smallTargets.length,
          brokenImages: audit.geometry.brokenImages.length, contrastViolations: audit.contrast?.violations.length ?? null };
      };
      try {
        // 화면 크기 사이에는 Chromium도 종료해 앞선 페이지의 GPU 자원이 다음 검사에 남지 않게 한다.
        browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/tmp/chromium",
          args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--renderer-process-limit=2",
            ...(browserHeapMb === null ? [] : [`--js-flags=--max-old-space-size=${browserHeapMb} --max-semi-space-size=4`])] });
        record.browser = browser.version();
        context = await browser.newContext({ viewport: record.viewport, locale: "ko-KR", timezoneId: "Asia/Seoul", reducedMotion: "reduce",
          isMobile: device.mobile, hasTouch: device.mobile, deviceScaleFactor: 1, serviceWorkers: "block" });
        page = await context.newPage();
        record.browserJsHeapLimitBytes = await page.evaluate(() => performance.memory?.jsHeapSizeLimit ?? null);
        deadline = setTimeout(() => {
          record.failed = true; record.deadlineReached = timeoutMs; record.deadlineUrl = page.url();
          void Promise.all([
            page.screenshot({ path: path.join(output, `${device.name}-deadline.png`), animations: "disabled", timeout: 5_000 })
              .catch(error => { record.deadlineScreenshotError = String(error); }),
            page.locator("body").innerText({ timeout: 5_000 }).then(value => { record.deadlineVisibleText = value.slice(0, 12_000); })
              .catch(error => { record.deadlineTextError = String(error); }),
          ]).finally(() => page.close().catch(error => { record.closeError = String(error); }));
        }, timeoutMs);
        await prepare(page);
        let dialog;
        const documentPrefix = `component-${profile === "low-quality" ? "low-quality-" : ""}${device.name}`;
        const sourceDocument = `${documentPrefix}-source`, destinationDocument = `${documentPrefix}-destination`;
        const entry = documentKey => `${BG3D_COMPONENT_UI_ROUTE}?document=${documentKey}${profile === "low-quality" ? "&profile=low-quality" : ""}`;
        await step("open-real-editor-component", async () => {
          dialog = await openBg3dComponentDocument({ page, baseUrl, route: entry(sourceDocument), profile, role: "source", record, flush });
          record.gpu = await inspectBg3dEditorGpu(page);
          record.storage = await page.evaluate(() => ({ secureContext: isSecureContext, crossOriginIsolated,
            opfs: typeof navigator.storage?.getDirectory === "function", webLocks: typeof navigator.locks?.request === "function" }));
          expect(record.storage).toEqual({ secureContext: true, crossOriginIsolated: true, opfs: true, webLocks: true });
          const documentKey = await page.getByTestId("bg3d-component-fixture").getAttribute("data-document-key");
          expect(documentKey).toBe(JSON.stringify(["bg3d-component-fixture", sourceDocument, null]));
          record.persistence = { sourceDocumentKey: documentKey, destinationDocumentKey: null,
            originalPageClosed: false, modelReloaded: false, materialReloaded: false,
            clipboardModels: [], destinationSurfaceCount: 0, materialApplied: false };
          return { url: page.url(), documentKey, gpu: record.gpu, storage: record.storage };
        });
        await step("initial-editor-layout", () => checkpoint("initial-editor", BG3D_DIALOG, false));
        await step("header-accessibility", () => checkpoint("header", "[data-bg3d-workspace-header]"));
        await step("add-real-primitive", () => addBg3dUiPrimitive(dialog));
        await step("actual-viewport-pixels", async () => {
          const pixels = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-viewport.png`));
          expect(pixels.width).toBeGreaterThan(200); expect(pixels.distinctColors).toBeGreaterThan(1); return pixels;
        });
        await step("duplicate-preview-confirm-and-one-undo", () => exerciseBg3dUiDuplicate(page, dialog, device.mobile, checkpoint));
        await step("import-image-character", () => importBg3dUiImageCharacter(page, dialog));
        const imageFrame = await step("image-character-viewport-pixels", async () => {
          const frame = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-image-viewport.png`));
          expect(frame.distinctColors).toBeGreaterThan(1); return frame;
        });
        await step("image-character-accessibility", async () => {
          const id = await dialog.getByRole("region", { name: "이미지 캐릭터", exact: true }).getAttribute("aria-labelledby");
          if (!id) throw new Error("이미지 캐릭터 영역의 접근성 이름 연결이 없어요.");
          return checkpoint("image-character", `section[aria-labelledby="${id}"]`);
        });
        const savedMaterial = await step("save-rename-apply-personal-material", () => exerciseBg3dUiPersonalMaterials(dialog));
        await step("material-edit-changes-viewport-pixels", async () => {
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
          await camera.getByLabel("컷 이름", { exact: true }).fill("보조 검증 실제 컷");
          await camera.getByRole("button", { name: "현재 컷 기록", exact: true }).click();
          await camera.getByRole("button", { name: "보조 검증 실제 컷 · 미리보기 다시 촬영", exact: true }).click();
          const image = camera.getByRole("img", { name: "보조 검증 실제 컷 · 실제 장면 미리보기", exact: true });
          await expect(image).toBeVisible({ timeout: 90_000 });
          await expect.poll(() => image.evaluate(element => element.complete && element.naturalWidth > 0)).toBe(true);
          return image.evaluate(element => ({ width: element.naturalWidth, height: element.naturalHeight, sourceKind: element.src.split(":")[0] }));
        });
        await step("shot-preview-accessibility", () => checkpoint("shot-preview", "#bg3d-view-section-camera"));
        await step("turn-off-effects-and-remove-section", async () => {
          await openBg3dUiCamera(dialog);
          await dialog.getByTestId("bg3d-render-effects-panel").getByRole("button", { name: "화면 효과 모두 끄기", exact: true }).click();
          await dialog.getByTestId("bg3d-section-panel").getByRole("button", { name: "단면 삭제", exact: true }).click();
          return { removed: true };
        });
        await step("capture-and-compare-output-preview", async () => {
          record.outputPreview = await exerciseBg3dOutputPreview(dialog, device.mobile, checkpoint);
          return record.outputPreview;
        });
        if (profile === "low-quality") await step("source-low-quality-after-features", () =>
          verifyBg3dComponentFinalQuality({ page, role: "source", record, flush }));
        await step("copy-through-native-os-clipboard", async () => {
          await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseUrl.origin });
          const copied = await copyBg3dUiSelection(page, dialog);
          // 제품 codec으로 OS 클립보드를 읽는다. primitive만 복사한 결과는 CAS 복구 증거가 아니다.
          const models = await page.evaluate(async moduleUrl => {
            const { parseStudioBg3dObjectClipboard } = await import(moduleUrl);
            const document = parseStudioBg3dObjectClipboard(await navigator.clipboard.readText());
            if (!document) throw new Error("제품 codec이 실제 클립보드를 읽지 못했어요.");
            return document.nodes.filter(node => node.kind === "model").map(node => {
              const attachment = document.attachments.find(entry => entry.id === node.attachmentId);
              if (!attachment?.hash) throw new Error("복사한 모델에 검증할 원본 hash가 없어요.");
              return { nodeId: node.id, attachmentId: attachment.id, hash: attachment.hash };
            });
          }, "/src/domains/creator/bg3d/studio-bg3d-object-clipboard-codec.ts");
          expect(models.length).toBeGreaterThan(0); record.persistence.clipboardModels = models;
          return { ...copied, models, codec: "parseStudioBg3dObjectClipboard" };
        });
        await step("paste-in-new-component-document", async () => {
          const sourceUrl = page.url(); await page.close(); record.persistence.originalPageClosed = page.isClosed();
          page = await context.newPage(); await prepare(page);
          dialog = await openBg3dComponentDocument({ page, baseUrl, route: entry(destinationDocument), profile, role: "destination", record, flush });
          record.persistence.destinationDocumentKey = await page.getByTestId("bg3d-component-fixture").getAttribute("data-document-key");
          expect(record.persistence.destinationDocumentKey).toBe(JSON.stringify(["bg3d-component-fixture", destinationDocument, null]));
          const result = await pasteBg3dUiSelection(page, dialog, device.mobile);
          expect(result.url).not.toBe(sourceUrl);
          await selectBg3dUiTask(dialog, "models");
          const surfaces = dialog.getByRole("combobox", { name: "선택 물체의 재질 표면", exact: true });
          await expect(surfaces).toBeVisible({ timeout: 60_000 });
          const surfaceCount = await surfaces.locator("option").count(); expect(surfaceCount).toBeGreaterThan(0);
          record.persistence.destinationSurfaceCount = surfaceCount;
          record.persistence.modelReloaded = record.persistence.clipboardModels.length > 0 && surfaceCount > 0;
          return { ...result, sourceUrl, surfaceCount, originalPageClosed: record.persistence.originalPageClosed };
        });
        await step("reload-personal-material-from-native-storage", async () => {
          await selectBg3dUiTask(dialog, "models");
          const library = dialog.getByRole("region", { name: "개인 재질 보관함", exact: true });
          const toggle = library.getByRole("button", { name: "개인 재질 보관함", exact: true });
          if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
          const saved = library.getByRole("list", { name: "저장한 개인 재질", exact: true }).getByRole("listitem");
          await expect(saved).toHaveCount(1, { timeout: 60_000 });
          await library.getByRole("button", { name: "재질함 새로고침", exact: true }).click();
          await expect(library.getByRole("status").filter({ hasText: "개인 재질 보관함을 불러왔어요." })).toBeVisible();
          await expect(library.getByRole("alert")).toHaveCount(0);
          await expect(saved.getByLabel("저장 재질 이름", { exact: true })).toHaveValue(savedMaterial.savedName);
          // 목록 재조회는 manifest만 읽는다. 실제 적용으로 withSource의 CAS 재검증까지 거친다.
          const material = dialog.getByRole("region", { name: "모델 재질", exact: true });
          await material.getByLabel("재질 색상", { exact: true }).fill("#9333ea");
          await material.getByRole("button", { name: "공유 재질에 적용", exact: true }).click();
          await expect(material.getByRole("status").filter({ hasText: "재질을 적용" })).toBeVisible();
          const before = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-destination-before-material.png`));
          await saved.getByRole("button", { name: "선택 모델 전체에 적용", exact: true }).click();
          await expect(library.getByRole("status")).toContainText("개인 재질을 선택한 모델의 모든 표면에 적용했어요.", { timeout: 60_000 });
          await expect(library.getByRole("alert")).toHaveCount(0);
          await expect(material.getByLabel("재질 색상", { exact: true })).toHaveValue("#1b9473");
          let peakColorDelta = 0;
          await expect.poll(async () => {
            const after = await captureBg3dEditorViewport(page, path.join(output, `${device.name}-destination-after-material.png`));
            peakColorDelta = Math.max(...after.colorTiles.map((value, index) => Math.abs(value - before.colorTiles[index])));
            return peakColorDelta;
          }, { timeout: 20_000, intervals: [250, 500, 1_000] }).toBeGreaterThan(3);
          record.persistence.materialApplied = true; record.persistence.materialReloaded = true;
          return { savedName: await saved.getByLabel("저장 재질 이름", { exact: true }).inputValue(),
            entries: await saved.count(), freshPage: true, applied: true, peakColorDelta };
        });
        await step("destination-accessibility", () => checkpoint("destination", BG3D_DIALOG, false));
        if (profile === "low-quality") await step("destination-low-quality-after-features", () =>
          verifyBg3dComponentFinalQuality({ page, role: "destination", record, flush }));
        record.completed = true;
      } catch (error) {
        record.failed = true; record.error = error instanceof Error ? error.stack : String(error);
        if (page) {
          try { await page.screenshot({ path: path.join(output, `${device.name}-failure.png`), animations: "disabled", timeout: 20_000 }); }
          catch (screenshotError) { record.screenshotError = String(screenshotError); }
          try { record.failureUiSnapshot = await page.locator(BG3D_DIALOG).ariaSnapshot({ timeout: 3_000 }); }
          catch (snapshotError) { record.snapshotError = String(snapshotError); }
        }
      } finally {
        clearTimeout(deadline);
        record.diagnosticSummary = record.diagnostics.map(summarizeBg3dEditorUiDiagnostics);
        record.cutToonHostRequests = record.moduleRequests.filter(isCuttoonHostRequest);
        record.finishedAt = new Date().toISOString(); await flush();
        try { await context?.close(); }
        catch (error) { record.failed = true; record.contextCloseError = String(error); }
        finally {
          try { await browser?.close(); }
          catch (error) { record.failed = true; record.browserCloseError = String(error); }
        }
      }
    }
  } finally {
    report.sourceHeadAfter = git("rev-parse", "HEAD");
    report.sourceUnchanged = report.sourceHeadAfter === report.sourceHead && git("status", "--short") === report.sourceStatus;
    report.finishedAt = new Date().toISOString(); report.completed = true;
    Object.assign(report, summarizeBg3dComponentUi(report)); await flush();
    console.log(JSON.stringify({ report: path.join(output, "report.json"), completed: report.completed,
      componentUiComplete: report.componentUiComplete, fullUiGateComplete: report.fullUiGateComplete,
      qualityProfile: report.qualityProfile, qualityExclusions: report.qualityExclusions,
      sourceUnchanged: report.sourceUnchanged, failures: report.failures }, null, 2));
  }
  return report;
}
