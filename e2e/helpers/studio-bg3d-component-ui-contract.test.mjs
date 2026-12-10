import assert from "node:assert/strict";
import { test } from "node:test";
import { BG3D_COMPONENT_UI_REQUIRED_STEPS, BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS,
  isBg3dComponentLowQualityRaster, isCuttoonHostRequest, readBg3dComponentBrowserHeap, readBg3dComponentUiProfile, summarizeBg3dComponentUi } from "./studio-bg3d-component-ui-contract.mjs";

test("명시한 브라우저 메모리 상한의 잘못된 값은 실행 전에 거부한다", () => {
  assert.equal(readBg3dComponentBrowserHeap(undefined), null);
  for (const value of ["256", "512", "4096"]) assert.equal(readBg3dComponentBrowserHeap(value), Number(value));
  for (const value of ["", "0", "-1", "255", "4097", "512.5", "Infinity", "NaN", "512 --expose-gc"]) {
    assert.throws(() => readBg3dComponentBrowserHeap(value), TypeError);
  }
});

function completeReport() {
  const device = (name, width, height) => ({
    name, viewport: { width, height }, failed: false, completed: true,
    steps: BG3D_COMPONENT_UI_REQUIRED_STEPS.map(step => ({ name: step, status: "passed" })),
    moduleRequests: ["http://localhost/src/StudioBackground3D.tsx", "http://localhost/src/useStudioBg3dEditor.ts"],
    workerUrls: ["http://localhost/src/studio-local-database.worker.ts?worker_file&type=module"],
    storage: { secureContext: true, crossOriginIsolated: true, opfs: true, webLocks: true },
    outputPreview: { interaction: name === "mobile" ? "touch" : "hover", closed: true,
      keyboardFocusRetained: name === "desktop" ? true : null,
      beauty: { width: 256, height: 144, alphaPixels: 100, distinctColors: 3, sha256: "a".repeat(64) },
      depth: { width: 256, height: 144, alphaPixels: 100, distinctColors: 3, sha256: "b".repeat(64) },
      selectedBefore: [true, false], selectedAfter: [true, false] },
    persistence: { originalPageClosed: true, modelReloaded: true, materialReloaded: true,
      clipboardModels: [{ nodeId: "model-node", attachmentId: "model-attachment", hash: "a".repeat(64) }],
      destinationSurfaceCount: 1, materialApplied: true,
      sourceDocumentKey: `${name}-source`, destinationDocumentKey: `${name}-destination` },
    audits: [{ name: "actual-panel", geometry: { pageOverflowPx: 0, brokenImages: [], smallTargets: [],
      coveredControls: [], horizontalClips: [] }, contrast: { violations: [], incomplete: [] } }],
    diagnosticSummary: [{ pageErrors: 0, consoleErrorsTotal: 0, unexpectedHttpErrors: [], expectedMockHttpErrors: [], failedRequests: [] }],
  });
  return { completed: true, sourceUnchanged: true, qualityProfile: "default", qualityExclusions: [], configuration: { projectReactCompiler: true },
    devices: [device("desktop", 1440, 900), device("mobile", 375, 812)] };
}

test("두 크기의 실제 컴포넌트 증거가 모두 있어도 전체 제품 route gate는 항상 false다", () => {
  assert.deepEqual(summarizeBg3dComponentUi(completeReport()), { componentUiComplete: true, fullUiGateComplete: false, failures: [] });
});

test("출력 미리보기는 실제 두 패스 픽셀·화면별 조작·선택 보존을 모두 요구한다", () => {
  for (const mutate of [
    device => { device.outputPreview = undefined; },
    device => { device.outputPreview.closed = false; },
    device => { device.outputPreview.interaction = "script"; },
    device => { device.outputPreview.keyboardFocusRetained = false; },
    device => { device.outputPreview.beauty.distinctColors = 1; },
    device => { device.outputPreview.depth.alphaPixels = 0; },
    device => { device.outputPreview.depth.sha256 = device.outputPreview.beauty.sha256; },
    device => { device.outputPreview.selectedAfter = [false, false]; },
    device => { device.outputPreview.selectedBefore = []; device.outputPreview.selectedAfter = []; },
  ]) {
    const report = completeReport(); mutate(report.devices[0]);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});

function lowQualityRaster() {
  return { recoveryQuality: "low", backend: "webgl2", contextLost: false, antialias: false,
    qualityDpr: 0.75, adaptiveDprScale: 1, cssWidth: 800, cssHeight: 600,
    canvasWidth: 600, canvasHeight: 450, drawingBufferWidth: 600, drawingBufferHeight: 450,
    widthRatio: 0.75, heightRatio: 0.75 };
}

function lowQualityReport() {
  const report = completeReport(); report.qualityProfile = "low-quality";
  report.qualityExclusions = [...BG3D_COMPONENT_LOW_QUALITY_EXCLUSIONS];
  for (const device of report.devices) {
    device.qualitySessions = ["source", "destination"].map(role => ({
      role, documentKey: device.persistence[`${role}DocumentKey`],
      precondition: { status: "verified", store: "sqlite-opfs", previous: "webgl2", readback: "webgpu" },
      actions: ["bg3d-engine-reopen-low-quality", "studio-bg3d-recovery-webgl2"].map(testId => ({ testId, status: "completed" })),
      initialRaster: lowQualityRaster(), finalRaster: lowQualityRaster(),
    }));
  }
  return report;
}

test("profile을 생략하면 기존 기본 경로이며 명시한 low-quality만 추가 설정을 허용한다", () => {
  assert.equal(readBg3dComponentUiProfile(), "default");
  assert.equal(readBg3dComponentUiProfile("default"), "default");
  assert.equal(readBg3dComponentUiProfile("low-quality"), "low-quality");
  for (const input of ["", "low", "webgl2", "LOW-QUALITY", null]) assert.throws(() => readBg3dComponentUiProfile(input), TypeError);
  const report = completeReport(); report.qualityProfile = "low";
  assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
});

test("저품질도 두 페이지의 실제 동작과 화질 제외를 요구하며 전체 제품 gate는 통과시키지 않는다", () => {
  assert.deepEqual(summarizeBg3dComponentUi(lowQualityReport()), { componentUiComplete: true, fullUiGateComplete: false, failures: [] });
  for (const mutate of [
    report => { report.qualityExclusions = []; },
    report => { report.devices[0].qualitySessions = []; report.devices[0].persistence = undefined; },
    report => { report.devices[0].qualitySessions.pop(); },
    report => { report.devices[1].qualitySessions[1].precondition.status = "pending"; },
    report => { report.devices[1].qualitySessions[1].precondition.readback = "webgl2"; },
    report => { report.devices[0].qualitySessions[0].precondition.store = "memory"; },
    report => { report.devices[0].qualitySessions[1].documentKey = report.devices[0].persistence.sourceDocumentKey; },
    report => { report.devices[0].qualitySessions[1].actions.reverse(); },
    report => { report.devices[0].qualitySessions[1].actions[0].status = "started"; },
    report => { report.devices[0].qualitySessions[1].finalRaster = null; },
    report => { report.devices[1].persistence.materialApplied = false; },
  ]) {
    const report = lowQualityReport(); mutate(report);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});

test("제품 cap 표시만으로는 부족하며 실제 drawing buffer와 1px 반올림 범위까지 확인한다", () => {
  const rounded = lowQualityRaster(); rounded.canvasWidth += 1; rounded.drawingBufferWidth += 1;
  assert.equal(isBg3dComponentLowQualityRaster(rounded), true);
  rounded.canvasWidth += 1; rounded.drawingBufferWidth += 1;
  assert.equal(isBg3dComponentLowQualityRaster(rounded), false);
  for (const mutate of [
    raster => { raster.recoveryQuality = "normal"; },
    raster => { raster.qualityDpr = 1; },
    raster => { raster.adaptiveDprScale = 0; },
    raster => { raster.antialias = true; },
    raster => { raster.contextLost = true; },
    raster => { raster.cssWidth = Number.NaN; },
    raster => { raster.drawingBufferWidth = 800; },
    raster => { raster.canvasWidth = 800; raster.drawingBufferWidth = 800; },
  ]) {
    const report = lowQualityReport(); mutate(report.devices[0].qualitySessions[1].finalRaster);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});

test("원고 host 요청은 인코딩·쿼리를 포함해 검출하며 제품 컴포넌트 검사도 실패시킨다", () => {
  const url = "http://localhost/@fs/source/StudioCuttoonEditorHost%2Etsx?t=42";
  assert.equal(isCuttoonHostRequest(url), true);
  assert.equal(isCuttoonHostRequest("http://localhost/src/StudioBackground3D.tsx"), false);
  const report = completeReport(); report.devices[0].moduleRequests.push(url);
  assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
});

test("primitive만 보이는 화면이나 세션 메모리 모델을 영구 보관함 검증으로 인정하지 않는다", () => {
  for (const mutate of [
    device => { device.workerUrls = []; },
    device => { device.persistence.materialReloaded = false; },
    device => { device.persistence.modelReloaded = false; },
    device => { device.persistence.clipboardModels = []; },
    device => { device.persistence.clipboardModels[0].hash = ""; },
    device => { device.persistence.destinationSurfaceCount = 0; },
    device => { device.persistence.materialApplied = false; },
    device => { device.persistence.originalPageClosed = false; },
    device => { device.persistence.destinationDocumentKey = device.persistence.sourceDocumentKey; },
    device => { device.storage.opfs = false; },
    device => { device.storage.crossOriginIsolated = false; },
  ]) {
    const report = completeReport(); mutate(report.devices[0]);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});

test("핵심 제품 모듈·Compiler나 필수 사용자 조작이 빠진 빈 검사와 부분 검사를 차단한다", () => {
  for (const mutate of [
    report => { report.devices = []; },
    report => { report.devices.pop(); },
    report => { report.devices[0].steps = []; },
    report => { report.devices[0].moduleRequests = []; },
    report => { report.devices[0].audits = []; },
    report => { report.configuration.projectReactCompiler = false; },
    report => { report.sourceUnchanged = false; },
    report => { report.completed = false; },
    // 마지막 조작이 끝나는 순간 제한 시간이 지나도 completed만으로 통과시키지 않는다.
    report => { report.devices[0].deadlineReached = 600_000; },
  ]) {
    const report = completeReport(); mutate(report);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});

test("44px·overflow·대비 미해결·console·fixture503도 보조 검사 실패로 남긴다", () => {
  for (const mutate of [
    device => { device.audits[0].geometry.smallTargets.push({ width: 30, height: 30 }); },
    device => { device.audits[0].geometry.pageOverflowPx = 1; },
    device => { device.audits[0].contrast.incomplete.push({ id: "color-contrast" }); },
    device => { device.diagnosticSummary[0].consoleErrorsTotal = 1; },
    device => { device.diagnosticSummary[0].expectedMockHttpErrors.push({ status: 503 }); },
    device => { device.diagnosticSummary[0].failedRequests.push({ failure: "net::ERR_ABORTED" }); },
  ]) {
    const report = completeReport(); mutate(report.devices[0]);
    assert.equal(summarizeBg3dComponentUi(report).componentUiComplete, false);
  }
});
