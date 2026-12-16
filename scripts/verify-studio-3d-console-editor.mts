import { type Page, type Locator } from "playwright";

import { openStudioAllTools, openStudioBg3dProfessionalMode, openStudioBg3dEnginePanel, selectStudioBg3dTaskTab } from "./lib/studio-bg3d-ui-interactions";
import { installStudioOfflinePreviewFixture } from "./lib/studio-offline-preview-fixture.mjs";
import { isStaticPreviewReadinessUnavailable as isStudio3dStaticPreviewReadinessUnavailable } from "./lib/studio-preview-readiness";
import { enterStudioCharacterAdvancedEditing } from "./lib/studio-shell-interactions";
import { isExpectedStaticPreviewApiMessage, isExpectedStaticPreviewSocketIoHandshakeClose, isExpectedHeadlessGraphicsDiagnostic, collectStudioVrmMannequinChromaFailures } from "./verify-studio-3d-console-assets.mts";
import { type StudioVrmChromaMetrics, QUICK_START_KEY, MOBILE_HINT_KEY, UI_DENSITY_KEY, STUDIO_VRM_CHROMA_DELTA_THRESHOLD, R3F_CONTEXT_LOSS_DIAGNOSTIC, classifyStudio3dPngEncoderWorker, BABYLON_SPECIALIST_CHUNK_PATH_PATTERN, SHARED_POSE_CATALOG_API_PATH, BABYLON_RUNTIME_CHUNK_PATH_FRAGMENT, assertCondition, BABYLON_DIAGNOSTIC_BUTTON_TEST_ID, BABYLON_DIAGNOSTIC_STATUS_TEST_ID, KTX2_SMOKE_MODEL_NAME, createKtx2SmokeGlb, KTX2_SMOKE_MODEL_LABEL, VITE_ERROR_OVERLAY_SELECTOR } from "./verify-studio-3d-console-runtime.mts";

/**
 * Measures the VRM canvas repeatedly until two consecutive samples agree.
 *
 * `measureStudioVrmChroma` waits two animation frames, which is enough once the model has
 * settled but not while textures, lighting and the avatar's own load-in are still resolving on
 * the software rasterizer. A baseline captured mid-settle reads far more chromatic pixels than
 * the steady frame, and the retention rule below then compares two different scenes: a runner
 * measured baseline 0.0058 against a restored 0.0027 that exactly matched the steady value the
 * same proof records elsewhere. Sampling to agreement removes that class of false failure
 * without loosening a single threshold.
 */
async function measureSettledStudioVrmChroma(
  page: Page,
  canvas: Locator,
  label: string,
): Promise<StudioVrmChromaMetrics> {
  const tolerance = 0.0004;
  let previous = await measureStudioVrmChroma(page, canvas);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await page.waitForTimeout(400);
    const next = await measureStudioVrmChroma(page, canvas);
    if (
      next.pixelCount === previous.pixelCount
      && Math.abs(next.ratio - previous.ratio) <= tolerance
    ) {
      return next;
    }
    previous = next;
  }
  console.warn(
    `[verify-studio-3d-console] ${label} chroma never settled; using the last sample `
    + `(ratio=${previous.ratio.toFixed(4)})`,
  );
  return previous;
}

async function configureStudio(page: Page): Promise<void> {
  await page.addInitScript(({ quickStartKey, mobileHintKey, uiDensityKey }) => {
    try {
      localStorage.setItem(quickStartKey, "1");
      localStorage.setItem(mobileHintKey, "1");
      localStorage.setItem(uiDensityKey, JSON.stringify({ mode: "full" }));
    } catch {
      // The visible UI assertions below remain authoritative if storage is blocked.
    }
  }, {
    quickStartKey: QUICK_START_KEY,
    mobileHintKey: MOBILE_HINT_KEY,
    uiDensityKey: UI_DENSITY_KEY,
  });
}

async function dismissHydratedQuickStart(page: Page): Promise<void> {
  const quickStart = page.locator('[data-studio-creative-starter="true"]');
  // First-use UI preferences now resolve from the asynchronous SQLite/OPFS authority. The
  // retired localStorage seed above is only a compatibility hint, so a cold profile can mount
  // the modal coach after the editor itself is already attached. Exercise the shipped dismiss
  // control before opening unrelated 3D menus; otherwise its focus-restoration transaction can
  // race the menu click and make a healthy menu look unavailable.
  const mounted = await quickStart
    .waitFor({ state: "visible", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (!mounted) return;
  await quickStart.locator('[data-studio-quickstart-dismiss="true"]').click();
  await quickStart.waitFor({ state: "detached", timeout: 3_000 });
}

/** Composite menubar title that absorbed the 3D group (studio-main-menu-presentation.ts). */
const STUDIO_INSERT_MENU_TITLE = "삽입";

/** 현재 원고의 도구 카탈로그와 기존 삽입 메뉴가 제공하는 실제 실행 버튼을 찾는다. */
async function findThreeDTool(page: Page, id: "vrm3d" | "bg3d"): Promise<Locator> {
  const mainMenu = page.locator('[data-studio-main-menu="true"]').filter({ visible: true });
  if (await mainMenu.count() === 0) {
    const catalog = await openStudioAllTools(page);
    await catalog.getByRole("searchbox", { name: "전체 도구 검색", exact: true }).fill(id);
    return catalog.locator(`button[data-studio-catalog-tool-id="${id}"]`);
  }
  await mainMenu.getByRole("menuitem", { name: STUDIO_INSERT_MENU_TITLE, exact: true }).click();
  const menu = page.locator(`[role="menu"][aria-label="${STUDIO_INSERT_MENU_TITLE}"]`);
  await menu.waitFor({ state: "visible", timeout: 5_000 });
  const fold = menu.locator('[data-studio-menu-item-id="advanced-sections-fold:insert"]');
  if (await fold.count() > 0 && await fold.getAttribute("aria-expanded") !== "true") await fold.click();
  return menu.getByRole("menuitem", { name: id === "vrm3d" ? "3D 캐릭터 작업실" : "장면 도우미", exact: true });
}

async function closeCanvasDialog(dialog: Locator, page: Page): Promise<void> {
  const close = dialog.locator('button[aria-label="닫기"]');
  await close.waitFor({ state: "visible", timeout: 5_000 });
  await close.click();
  await waitForCanvasDialogTeardown(dialog, page);
}

async function waitForCanvasDialogTeardown(dialog: Locator, page: Page): Promise<void> {
  await dialog.waitFor({ state: "detached", timeout: 5_000 });
  // R3F defers renderer teardown by 500ms. The compatibility patch also removes an unconsumed
  // planned-loss listener after one bounded second, so wait through both lifetimes.
  await page.waitForTimeout(1_650);
}

async function waitForLocatorEnabled(
  locator: Locator,
  page: Page,
  timeoutMs = 30_000,
): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (
      await locator.isVisible().catch(() => false)
      && await locator.isEnabled().catch(() => false)
    ) {
      return;
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`locator did not become enabled within ${String(timeoutMs)}ms`);
}

async function measureStudioVrmChroma(
  page: Page,
  canvas: Locator,
): Promise<StudioVrmChromaMetrics> {
  await canvas.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const screenshot = await canvas.screenshot({ animations: "disabled", type: "png" });
  return page.evaluate(async ({ base64, threshold }) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = surface.getContext("2d", { willReadFrequently: true });
    if (!context) {
      bitmap.close();
      throw new Error("could not create the VRM chroma measurement context");
    }
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = context.getImageData(0, 0, surface.width, surface.height).data;
    const pixelCount = pixels.length / 4;
    let chromaticPixels = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      const red = pixels[offset]!;
      const green = pixels[offset + 1]!;
      const blue = pixels[offset + 2]!;
      if (Math.max(red, green, blue) - Math.min(red, green, blue) >= threshold) {
        chromaticPixels += 1;
      }
    }
    return {
      chromaticPixels,
      pixelCount,
      ratio: pixelCount > 0 ? chromaticPixels / pixelCount : 0,
    };
  }, {
    base64: screenshot.toString("base64"),
    threshold: STUDIO_VRM_CHROMA_DELTA_THRESHOLD,
  });
}

async function triggerObservableLiveContextLoss(dialog: Locator): Promise<{
  supported: boolean;
  observed: boolean;
}> {
  const canvas = dialog.locator("canvas").first();
  await canvas.waitFor({ state: "visible", timeout: 5_000 });
  return canvas.evaluate(async (element) => {
    const target = element as HTMLCanvasElement;
    const context = target.getContext("webgl2") ?? target.getContext("webgl");
    const extension = context?.getExtension("WEBGL_lose_context");
    if (!extension) return { supported: false, observed: false };

    const observed = await new Promise<boolean>((resolve) => {
      const timeout = window.setTimeout(() => resolve(false), 2_000);
      target.addEventListener("webglcontextlost", (event) => {
        // Preventing the default keeps the browser's restoration path available. The verifier
        // deliberately leaves this test Canvas lost and closes it immediately afterwards.
        event.preventDefault();
        window.clearTimeout(timeout);
        resolve(true);
      }, { once: true });
      extension.loseContext();
    });
    return { supported: true, observed };
  });
}

export async function run(page: Page, studioUrl: string): Promise<void> {
  const offline = await installStudioOfflinePreviewFixture(page.context(), new URL(studioUrl).origin);
  const issues: string[] = [];
  const unavailableBackendObservations: string[] = [];
  const babylonSpecialistRequests: string[] = [];
  const babylonRuntimeResponses: string[] = [];
  const sharedPoseRequests: string[] = [];
  const pngEncoderWorkers: string[] = [];
  const vrmPngEncoderWorkers: string[] = [];
  const glbValidationWorkers: string[] = [];
  const ktx2TranscoderWorkers: string[] = [];
  const localDatabaseWorkers: string[] = [];
  const basisWasmResponses: string[] = [];
  let expectingLiveContextLoss = false;
  let liveContextExplicitlyLost = false;
  let liveContextLossDiagnostics = 0;

  page.on("console", (message) => {
    const type = message.type();
    const location = message.location().url;
    const value = location ? `${message.text()} @ ${location}` : message.text();
    if (type === "error" && offline.isExpectedConsole(message.text(), location)) return;
    if (type === "error" && isStudio3dStaticPreviewReadinessUnavailable(value, studioUrl)) {
      unavailableBackendObservations.push(value);
      console.log(`[verify-studio-3d-console] static preview backend unavailable (not an API readiness pass): ${value}`);
    } else if (type === "log" && value.includes(R3F_CONTEXT_LOSS_DIAGNOSTIC)) {
      if (expectingLiveContextLoss) liveContextLossDiagnostics += 1;
      else issues.push(`unexpected planned-context-loss diagnostic: ${value}`);
    } else if (
      type === "error"
      && !isExpectedStaticPreviewApiMessage(value)
      && !isExpectedStaticPreviewSocketIoHandshakeClose(message.text(), studioUrl)
    ) {
      issues.push(`console.error: ${value}`);
    } else if (
      type === "warning"
      && !isExpectedHeadlessGraphicsDiagnostic(value)
      && !(
        liveContextExplicitlyLost
        && value.includes("WEBGL_lose_context extension not supported")
      )
    ) {
      issues.push(`console.warn: ${value}`);
    }
  });
  page.on("pageerror", (error) => issues.push(`pageerror: ${String(error)}`));
  page.on("worker", (worker) => {
    const url = worker.url();
    const pngEncoder = classifyStudio3dPngEncoderWorker(url);
    if (pngEncoder === "bg3d") pngEncoderWorkers.push(url);
    if (pngEncoder === "vrm") vrmPngEncoderWorkers.push(url);
    if (url.includes("studio-bg3d-glb-validation.worker")) glbValidationWorkers.push(url);
    if (url.includes("local-database.worker")) localDatabaseWorkers.push(url);
    if (url.startsWith("blob:")) ktx2TranscoderWorkers.push(url);
  });
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (BABYLON_SPECIALIST_CHUNK_PATH_PATTERN.test(url.pathname)) {
      babylonSpecialistRequests.push(request.url());
    }
    if (url.pathname === SHARED_POSE_CATALOG_API_PATH && request.method() === "GET") {
      sharedPoseRequests.push(request.url());
    }
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (
      url.pathname.includes(BABYLON_RUNTIME_CHUNK_PATH_FRAGMENT)
      && response.ok()
    ) {
      babylonRuntimeResponses.push(response.url());
    }
    if (
      url.pathname.includes("basis_transcoder")
      && url.pathname.endsWith(".wasm")
      && response.ok()
    ) {
      basisWasmResponses.push(response.url());
    }
  });

  await configureStudio(page);
  await page.goto(studioUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
  try {
    await page.locator('[data-studio-editor="true"]').waitFor({ state: "attached", timeout: 20_000 });
  } catch (cause) {
    throw new Error(
      `Studio editor did not mount; diagnostics:\n${issues.join("\n") || "(none)"}`,
      { cause },
    );
  }
  await dismissHydratedQuickStart(page);
  await page.waitForTimeout(500);
  assertCondition(
    babylonSpecialistRequests.length === 0,
    `opening /studio/canvas eagerly requested Babylon specialist code:\n${babylonSpecialistRequests.join("\n")}`,
  );

  const characterTool = await findThreeDTool(page, "vrm3d");
  await characterTool.click();
  const characterDialog = await enterStudioCharacterAdvancedEditing(page, 25_000);
  const insertCharacterButton = characterDialog.getByRole("button", {
    name: "이 포즈로 추가",
    exact: true,
  });
  await waitForLocatorEnabled(insertCharacterButton, page);

  assertCondition(
    sharedPoseRequests.length === 0,
    `opening the local character editor eagerly requested the shared-pose API:\n${sharedPoseRequests.join("\n")}`,
  );

  // The static poser renders on demand. This transition catches imperative material restores
  // that update Three objects correctly but leave the last gray framebuffer on screen.
  const vrmCanvas = characterDialog.getByRole("group", {
    name: "3D 캐릭터 편집 뷰포트",
    exact: true,
  });
  await vrmCanvas.waitFor({ state: "visible", timeout: 5_000 });
  await characterDialog.getByRole("tab", { name: "체형·색", exact: true }).click();
  // The default avatar's pale hair and neutral clothing sit on the chroma threshold in
  // SwiftShader. Give the restoration check an explicit colored fixture through the shipped UI
  // so changing an avatar's default palette cannot turn a correct restore into a one-pixel failure.
  const topColor = characterDialog.getByRole("textbox", { name: "상의/드레스 HEX 색상", exact: true });
  await topColor.fill("#c32673");
  await topColor.press("Tab");
  const baselineChroma = await measureSettledStudioVrmChroma(page, vrmCanvas, "baseline");
  const mannequinSwitch = characterDialog.getByRole("switch", {
    name: "중립 데생 인형 보기",
    exact: true,
  });
  await mannequinSwitch.click();
  assertCondition(
    await mannequinSwitch.getAttribute("aria-checked") === "true",
    "the mannequin switch did not activate",
  );
  const mannequinChroma = await measureSettledStudioVrmChroma(page, vrmCanvas, "mannequin");
  await mannequinSwitch.click();
  assertCondition(
    await mannequinSwitch.getAttribute("aria-checked") === "false",
    "the mannequin switch did not deactivate",
  );
  const restoredChroma = await measureSettledStudioVrmChroma(page, vrmCanvas, "restored");
  const chromaFailures = collectStudioVrmMannequinChromaFailures(
    baselineChroma,
    mannequinChroma,
    restoredChroma,
  );
  assertCondition(
    chromaFailures.length === 0,
    `VRM mannequin color transition failed:\n${chromaFailures.join("\n")}\n` +
      JSON.stringify({ baselineChroma, mannequinChroma, restoredChroma }),
  );
  console.log(
    "[verify-studio-3d-console] VRM chroma PASS " +
      `baseline=${baselineChroma.ratio.toFixed(4)} ` +
      `mannequin=${mannequinChroma.ratio.toFixed(4)} ` +
      `restored=${restoredChroma.ratio.toFixed(4)}`,
  );

  await page.route(
    (url) => url.pathname === SHARED_POSE_CATALOG_API_PATH,
    (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      // Exercise the component's inline failure path without introducing a browser-level
      // failed-resource diagnostic that would obscure application console assertions.
      body: "{malformed-shared-library-response",
    }),
  );
  await characterDialog.getByRole("tab", { name: "포즈", exact: true }).click();
  await characterDialog.getByText("서버 공유 포즈 라이브러리", { exact: true }).click();
  await characterDialog.getByRole("status").filter({
    hasText: "공유 포즈 서버에 연결하지 못했어요",
  }).waitFor({ state: "visible", timeout: 15_000 });
  assertCondition(
    sharedPoseRequests.length > 0,
    "expanding the shared-pose library did not issue its explicit lazy request",
  );
  // Exercise the actual VRM render-target readback -> short-lived OffscreenCanvas PNG Worker ->
  // editor insertion path before deliberately losing a separate Canvas context below.
  await insertCharacterButton.click({ timeout: 30_000 });
  await waitForCanvasDialogTeardown(characterDialog, page);
  assertCondition(
    vrmPngEncoderWorkers.length > 0,
    "VRM insertion did not start the dedicated off-main PNG encoder",
  );

  await (await findThreeDTool(page, "vrm3d")).click();
  const liveLossDialog = await enterStudioCharacterAdvancedEditing(page, 25_000);
  await page.waitForTimeout(1_000);
  const diagnosticsBeforeLiveLoss = liveContextLossDiagnostics;
  expectingLiveContextLoss = true;
  try {
    const liveLoss = await triggerObservableLiveContextLoss(liveLossDialog);
    await page.waitForTimeout(250);
    assertCondition(liveLoss.supported, "WEBGL_lose_context is unavailable in the browser verifier");
    assertCondition(liveLoss.observed, "a live WebGL context loss did not reach the Canvas observer");
    liveContextExplicitlyLost = true;
    assertCondition(
      liveContextLossDiagnostics > diagnosticsBeforeLiveLoss,
      "Three's live context-loss diagnostic was incorrectly suppressed",
    );
  } finally {
    expectingLiveContextLoss = false;
  }
  await closeCanvasDialog(liveLossDialog, page);

  const backgroundMenuItem = await findThreeDTool(page, "bg3d");
  await backgroundMenuItem.hover();
  await page.waitForTimeout(350);
  await backgroundMenuItem.focus();
  await page.waitForTimeout(350);
  assertCondition(
    babylonSpecialistRequests.length === 0,
    "hover/focus BG3D preload must not request Babylon specialist code",
  );
  await backgroundMenuItem.click();
  const backgroundDialog = page.getByTestId("studio-bg3d-dialog");
  await backgroundDialog.waitFor({ state: "visible", timeout: 25_000 });
  await page.waitForTimeout(1_000);
  assertCondition(
    babylonSpecialistRequests.length === 0,
    "opening the BG3D dialog must not request Babylon specialist code",
  );

  // The shipped entry defaults to the simple scene director. Choose professional controls
  // through the visible product UI before exercising engine diagnostics and imported assets.
  await openStudioBg3dProfessionalMode(backgroundDialog);
  await openStudioBg3dEnginePanel(backgroundDialog);
  await page.waitForTimeout(300);
  assertCondition(
    babylonSpecialistRequests.length === 0,
    "opening the BG3D view tools must not request Babylon specialist code",
  );
  // ADR-0018: no engine mounts itself. This lane has no WebGPU adapter, so the viewport stays
  // behind the "WebGPU 사용 불가" gate — and every canvas assertion below waits for a canvas that
  // will never appear — until WebGL2 is selected the way an artist without WebGPU selects it.
  const backgroundWebgl2Preference = backgroundDialog.getByTestId(
    "studio-bg3d-engine-preference-webgl2",
  );
  await backgroundWebgl2Preference.waitFor({ state: "visible", timeout: 15_000 });
  if (await backgroundWebgl2Preference.getAttribute("aria-pressed") !== "true") {
    await waitForLocatorEnabled(backgroundWebgl2Preference, page);
    await backgroundWebgl2Preference.click();
  }
  await backgroundDialog
    .getByTestId("studio-bg3d-engine-active-backend")
    .filter({ hasText: "WebGL2 사용 중" })
    .waitFor({ state: "visible", timeout: 60_000 });
  const babylonDiagnosticButton = backgroundDialog.getByTestId(
    BABYLON_DIAGNOSTIC_BUTTON_TEST_ID,
  );
  await babylonDiagnosticButton.waitFor({ state: "visible", timeout: 10_000 });
  await babylonDiagnosticButton.click();
  const babylonDiagnosticStatus = backgroundDialog.getByTestId(
    BABYLON_DIAGNOSTIC_STATUS_TEST_ID,
  );
  try {
    await babylonDiagnosticStatus
      .filter({
        hasText:
          /(?:진단 완료|초기화하지 못했(?:습니다|어요)|검증하지 못했(?:습니다|어요)|사용할 수 없어|종료되었습니다|종료됐어요)/u,
      })
      .waitFor({ state: "visible", timeout: 45_000 });
    assertCondition(
      (await babylonDiagnosticStatus.innerText()).includes("Babylon WebGL2 진단 완료"),
      `Babylon WebGL2 diagnostic failed: ${await babylonDiagnosticStatus.innerText()}`,
    );
  } catch (cause) {
    const diagnosticText = await babylonDiagnosticStatus.innerText()
      .catch(() => "(status unavailable)");
    throw new Error(
      [
        `Babylon WebGL2 diagnostic did not complete: ${diagnosticText}`,
        `specialist requests: ${babylonSpecialistRequests.join(", ") || "(none)"}`,
        `browser issues: ${issues.join("\n") || "(none)"}`,
      ].join("\n"),
      { cause },
    );
  }
  assertCondition(
    babylonSpecialistRequests.length > 0,
    "the explicit Babylon diagnostic did not request its specialist entry",
  );
  assertCondition(
    babylonRuntimeResponses.length > 0,
    "the explicit Babylon diagnostic did not load a successful Babylon runtime chunk",
  );

  await selectStudioBg3dTaskTab(backgroundDialog, "models");
  const assetLibrarySection = backgroundDialog.locator(
    'section[aria-labelledby="bg3d-asset-library-title"]',
  );
  const assetLibraryReadySection = backgroundDialog.locator(
    'section[aria-labelledby="bg3d-asset-library-title"][aria-busy="false"]',
  );
  await assetLibraryReadySection.waitFor({
    state: "visible",
    timeout: 90_000,
  });
  const assetLibraryText = await assetLibrarySection.innerText();
  assertCondition(
    !assetLibraryText.includes("저장된 3D 모델 목록을 불러오지 못했어요."),
    `the SQLite/OPFS model library failed before KTX2 upload:\n${assetLibraryText}`,
  );
  assertCondition(
    localDatabaseWorkers.length === 1,
    `expected one page-authoritative Studio SQLite Worker, observed ${String(
      localDatabaseWorkers.length,
    )}: ${localDatabaseWorkers.join(", ") || "(none)"}`,
  );
  assertCondition(
    await page.evaluate(() =>
      typeof FileSystemFileHandle !== "undefined"
      && typeof Reflect.get(
        FileSystemFileHandle.prototype,
        "createSyncAccessHandle",
      ) !== "function"),
    "the Window unexpectedly owns createSyncAccessHandle; this proof must exercise Window-to-Worker SQLite",
  );
  const ktxCanvas = backgroundDialog.locator("canvas").first();
  await ktxCanvas.waitFor({ state: "visible", timeout: 5_000 });
  await ktxCanvas.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const canvasBeforeKtx2 = await ktxCanvas.screenshot({ type: "png" });
  const glbValidationWorkersBefore = glbValidationWorkers.length;
  const ktx2TranscoderWorkersBefore = ktx2TranscoderWorkers.length;
  const basisWasmResponsesBefore = basisWasmResponses.length;
  await backgroundDialog.getByLabel("3D 모델 및 연결 파일 선택").setInputFiles({
    name: KTX2_SMOKE_MODEL_NAME,
    mimeType: "model/gltf-binary",
    buffer: createKtx2SmokeGlb(),
  });
  const importedModelButton = backgroundDialog.getByRole("button", {
    name: `${KTX2_SMOKE_MODEL_LABEL} 장면에 추가`,
    exact: true,
  });
  try {
    await backgroundDialog.getByText(KTX2_SMOKE_MODEL_LABEL, { exact: true }).first().waitFor({
      state: "visible",
      timeout: 90_000,
    });
    await assetLibraryReadySection.waitFor({
      state: "visible",
      timeout: 90_000,
    });
    for (let batch = 0; batch < 10 && !(await importedModelButton.isVisible()); batch += 1) {
      const revealMoreModelsButton = backgroundDialog.getByRole("button", {
        name: /^모델 \d+개 더 보기/u,
      });
      if (!(await revealMoreModelsButton.isVisible())) break;
      await revealMoreModelsButton.click();
    }
    await importedModelButton.waitFor({ state: "visible", timeout: 90_000 });
  } catch (cause) {
    const dialogText = await backgroundDialog.innerText().catch(() => "(dialog unavailable)");
    throw new Error(
      `the KTX2 model did not enter the verified library:\n${dialogText.slice(-6_000)}`,
      { cause },
    );
  }
  await assetLibraryReadySection.waitFor({
    state: "visible",
    timeout: 90_000,
  });

  await selectStudioBg3dTaskTab(backgroundDialog, "layers");
  await backgroundDialog.locator('[data-studio-bg3d-outliner="dock"]')
    .getByRole("button", { name: `${KTX2_SMOKE_MODEL_LABEL} 1`, exact: true }).waitFor({
    state: "visible",
    timeout: 30_000,
  });
  await backgroundDialog.getByText("모델 렌더 인스턴스를 준비하는 중이에요.", {
    exact: true,
  }).waitFor({ state: "hidden", timeout: 30_000 });
  // Alert regions that are not failures stay mounted: the empty sr-only inference live region and the unlinked shared-stage hint.
  const failureAlerts = (await backgroundDialog.getByRole("alert").allInnerTexts()).map((text) => text.trim()).filter((text) => text && text !== "아직 이 배경과 캐릭터 원본이 연결되지 않았어요.");
  assertCondition(failureAlerts.length === 0, `the KTX2 model produced a scene-recovery or render-clone failure: ${failureAlerts.join(" | ")}`);
  assertCondition(
    glbValidationWorkers.length > glbValidationWorkersBefore,
    "the KTX2 model did not run through the off-main GLB validation worker",
  );
  assertCondition(
    ktx2TranscoderWorkers.length > ktx2TranscoderWorkersBefore,
    "the KTX2 model did not start the renderer-specific Basis transcoder worker",
  );
  assertCondition(
    basisWasmResponses.length > basisWasmResponsesBefore,
    "the KTX2 path did not load the pinned Basis transcoder WASM asset",
  );
  await ktxCanvas.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
  const canvasAfterKtx2 = await ktxCanvas.screenshot({ type: "png" });
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assertCondition(
    canvasAfterKtx2.length > pngSignature.length
      && canvasAfterKtx2.subarray(0, pngSignature.length).equals(pngSignature),
    "the KTX2 Canvas did not produce a valid PNG frame",
  );
  assertCondition(
    !canvasAfterKtx2.equals(canvasBeforeKtx2),
    "the verified KTX2 scene placement did not change the rendered Canvas frame",
  );
  const webglStatus = await ktxCanvas.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    return context
      ? { exists: true, contextLost: context.isContextLost(), error: context.getError() }
      : { exists: false, contextLost: true, error: -1 };
  });
  assertCondition(webglStatus.exists, "the KTX2 renderer Canvas has no WebGL context");
  assertCondition(!webglStatus.contextLost, "the KTX2 renderer WebGL context is lost");
  assertCondition(webglStatus.error === 0, `the KTX2 renderer reported WebGL error ${webglStatus.error}`);
  await closeCanvasDialog(backgroundDialog, page);

  const overlayCount = await page.locator(VITE_ERROR_OVERLAY_SELECTOR).count();
  assertCondition(overlayCount === 0, `Vite/framework error overlay is present (${overlayCount})`);
  assertCondition(!offline.unexpectedResponses.length, "정적 검증에서 예상하지 않은 인증·협업 응답을 받았습니다.");
  assertCondition(issues.length === 0, `unexpected 3D browser diagnostics:\n${issues.join("\n")}`);
  console.log(`[verify-studio-3d-console] backendUnavailableObservations=${unavailableBackendObservations.length}; API readiness not exercised by this static-only verifier`);
}
