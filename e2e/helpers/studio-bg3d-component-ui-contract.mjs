export const BG3D_COMPONENT_UI_ROUTE = "/studio/bg3d-component-fixture";
export const BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS = Object.freeze([
  "일반 품질·원래 해상도의 렌더링",
  "안티앨리어싱·MSAA 화질",
  "그림자가 켜진 렌더링 화질",
]);

export function readBg3dComponentUiProfile(value = "default") {
  if (value !== "default" && value !== "low-quality") throw new TypeError("보조 UI profile은 default 또는 low-quality여야 합니다.");
  return value;
}

export function readBg3dComponentBrowserHeap(value) {
  if (value === undefined) return null;
  const heapMb = Number(value);
  if (!Number.isSafeInteger(heapMb) || heapMb < 256 || heapMb > 4096) {
    throw new TypeError("보조 UI 브라우저 heap은 256~4096MiB 정수여야 합니다.");
  }
  return heapMb;
}

export function isBg3dComponentLowQualityRaster(raster) {
  return raster?.recoveryQuality === "low" && raster.backend === "webgl2" && raster.contextLost === false
    && raster.antialias === false && Number.isFinite(raster.qualityDpr) && raster.qualityDpr > 0 && raster.qualityDpr <= 0.75
    && Number.isFinite(raster.adaptiveDprScale) && raster.adaptiveDprScale > 0 && raster.adaptiveDprScale <= 1
    && Number.isFinite(raster.cssWidth) && raster.cssWidth > 0 && Number.isFinite(raster.cssHeight) && raster.cssHeight > 0
    && Number.isSafeInteger(raster.canvasWidth) && raster.canvasWidth > 0 && Number.isSafeInteger(raster.canvasHeight) && raster.canvasHeight > 0
    && raster.canvasWidth === raster.drawingBufferWidth && raster.canvasHeight === raster.drawingBufferHeight
    // CSS 소수점·정수 drawing buffer 사이의 1px 반올림만 허용한다.
    && raster.canvasWidth <= raster.cssWidth * raster.qualityDpr * raster.adaptiveDprScale + 1
    && raster.canvasHeight <= raster.cssHeight * raster.qualityDpr * raster.adaptiveDprScale + 1;
}

function validLowQualitySession(session, documentKey) {
  if (!session || typeof documentKey !== "string" || !documentKey) return false;
  return session.documentKey === documentKey && session.precondition?.store === "sqlite-opfs"
    && session.precondition.readback === "webgpu" && session.precondition.status === "verified"
    && session.actions?.length === 2
    && session.actions[0].testId === "bg3d-engine-reopen-low-quality"
    && session.actions[1].testId === "studio-bg3d-recovery-webgl2"
    && session.actions.every(action => action.status === "completed")
    && isBg3dComponentLowQualityRaster(session.initialRaster) && isBg3dComponentLowQualityRaster(session.finalRaster);
}

export const BG3D_COMPONENT_UI_REQUIRED_STEPS = Object.freeze([
  "open-real-editor-component",
  "header-accessibility",
  "add-real-primitive",
  "actual-viewport-pixels",
  "duplicate-preview-confirm-and-one-undo",
  "import-image-character",
  "save-rename-apply-personal-material",
  "material-edit-changes-viewport-pixels",
  "materials-accessibility",
  "enable-depth-bloom-color",
  "effects-accessibility",
  "create-filled-section",
  "section-accessibility",
  "capture-real-shot-thumbnail",
  "capture-and-compare-output-preview",
  "copy-through-native-os-clipboard",
  "paste-in-new-component-document",
  "reload-personal-material-from-native-storage",
]);

export function isCuttoonHostRequest(url) {
  try {
    return /(?:^|\/)StudioCuttoonEditorHost\.tsx?(?:$|[?#])/u.test(decodeURIComponent(new URL(url).pathname));
  } catch {
    return false;
  }
}

/** 빈 검사·메모리 fallback·원고 host 포함을 실제 컴포넌트 검증 성공으로 표시하지 않는다. */
export function summarizeBg3dComponentUi(report) {
  const failures = [];
  const profile = report.qualityProfile ?? "default";
  if (profile !== "default" && profile !== "low-quality") failures.push("알 수 없는 보조 UI 품질 profile이에요.");
  if (profile === "low-quality" && !BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS.every(item => report.qualityExclusions?.includes(item))) {
    failures.push("저품질 검사의 화질 제외 범위를 기록하지 않았어요.");
  }
  if (!report.sourceUnchanged) failures.push("검사 중 제품 소스가 바뀌었어요.");
  if (!report.configuration?.projectReactCompiler) failures.push("제품 React Compiler 연결을 확인하지 못했어요.");
  const sizes = new Map(report.devices.map(device => [device.name, device.viewport]));
  if (sizes.get("desktop")?.width !== 1440 || sizes.get("desktop")?.height !== 900
      || sizes.get("mobile")?.width !== 375 || sizes.get("mobile")?.height !== 812 || report.devices.length !== 2) {
    failures.push("데스크톱·모바일 두 화면의 검사가 필요해요.");
  }
  for (const device of report.devices) {
    const prefix = `${device.name}: `;
    if (device.failed || !device.completed || device.steps.some(step => step.status !== "passed")) failures.push(`${prefix}컴포넌트 조작을 완료하지 못했어요.`);
    if (device.deadlineReached !== undefined) failures.push(`${prefix}화면별 검사 제한 시간을 넘었어요.`);
    if (profile === "low-quality") {
      const sessions = device.qualitySessions ?? [];
      const source = sessions.find(session => session.role === "source"), destination = sessions.find(session => session.role === "destination");
      if (sessions.length !== 2 || !validLowQualitySession(source, device.persistence?.sourceDocumentKey)
          || !validLowQualitySession(destination, device.persistence?.destinationDocumentKey)) {
        failures.push(`${prefix}두 페이지의 실제 저품질 선택·SQLite 준비·렌더 해상도 cap을 확인하지 못했어요.`);
      }
    }
    for (const name of BG3D_COMPONENT_UI_REQUIRED_STEPS) {
      if (!device.steps.some(step => step.name === name && step.status === "passed")) failures.push(`${prefix}${name} 미완료`);
    }
    const urls = device.moduleRequests ?? [];
    if (urls.some(isCuttoonHostRequest)) failures.push(`${prefix}제외하려던 원고 host가 실제 요청됐어요.`);
    if (!["StudioBackground3D.tsx", "useStudioBg3dEditor.ts"].every(name => urls.some(url => url.includes(`/${name}`)))) {
      failures.push(`${prefix}실제 BG3D 편집기 모듈 요청을 확인하지 못했어요.`);
    }
    if (!(device.workerUrls ?? []).some(url => url.includes("studio-local-database.worker"))) {
      failures.push(`${prefix}제품 SQLite Worker 실행을 확인하지 못했어요.`);
    }
    if (!device.storage?.secureContext || !device.storage?.crossOriginIsolated || !device.storage?.opfs || !device.storage?.webLocks) {
      failures.push(`${prefix}제품 저장소에 필요한 브라우저 기능을 확인하지 못했어요.`);
    }
    if (!device.persistence?.originalPageClosed || !device.persistence?.modelReloaded || !device.persistence?.materialReloaded
        || !device.persistence.materialApplied || !(device.persistence.destinationSurfaceCount > 0)
        || !device.persistence.clipboardModels?.length
        || device.persistence.clipboardModels.some(model => !model.nodeId || !model.attachmentId || !model.hash)
        || !device.persistence.sourceDocumentKey || !device.persistence.destinationDocumentKey
        || device.persistence.sourceDocumentKey === device.persistence.destinationDocumentKey) {
      failures.push(`${prefix}새 문서·새 페이지에서 실제 모델과 재질을 다시 읽지 못했어요.`);
    }
    if (!device.audits.length) failures.push(`${prefix}화면 검사가 없어요.`);
    const preview = device.outputPreview;
    const validPixels = image => image && Number.isInteger(image.width) && image.width > 0
      && Number.isInteger(image.height) && image.height > 0 && Math.max(image.width, image.height) === 256
      && image.alphaPixels > 0 && image.distinctColors > 1 && /^[a-f0-9]{64}$/u.test(image.sha256);
    if (!preview?.closed || preview.interaction !== (device.name === "mobile" ? "touch" : "hover")
        || (device.name === "desktop" && preview.keyboardFocusRetained !== true)
        || !validPixels(preview.beauty) || !validPixels(preview.depth)
        || preview.beauty.sha256 === preview.depth.sha256
        || preview.beauty.width !== preview.depth.width || preview.beauty.height !== preview.depth.height
        || !Array.isArray(preview.selectedBefore) || preview.selectedBefore.length === 0
        || JSON.stringify(preview.selectedBefore) !== JSON.stringify(preview.selectedAfter)) {
      failures.push(`${prefix}실제 출력 패스 픽셀·조작·출력 선택 보존을 확인하지 못했어요.`);
    }
    for (const audit of device.audits) {
      const geometry = audit.geometry;
      if (geometry.pageOverflowPx > 0 || geometry.brokenImages.length || geometry.smallTargets.length
          || geometry.coveredControls.length || geometry.horizontalClips.length || audit.contrast?.violations.length) {
        failures.push(`${prefix}${audit.name} 화면·접근성 검사 실패`);
      }
      if (audit.contrast?.incomplete.length) failures.push(`${prefix}${audit.name} 대비 수동 검토 필요`);
    }
    if (!device.diagnosticSummary?.length || device.diagnosticSummary.some(summary => summary.pageErrors
        || summary.consoleErrorsTotal || summary.unexpectedHttpErrors.length || summary.expectedMockHttpErrors.length
        || summary.failedRequests.length)) failures.push(`${prefix}오류 없는 실제 실행을 확인하지 못했어요.`);
  }
  return {
    componentUiComplete: report.completed === true && failures.length === 0,
    fullUiGateComplete: false,
    failures,
  };
}
