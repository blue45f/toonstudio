import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { STUDIO_HYBRID_DCC_GLB_EXPORT_WORKER_MAX_RESPONSE_BYTES } from "../apps/web/src/domains/creator/hybrid-dcc/studio-hybrid-dcc-glb-export-worker-protocol";

import { measureStudioHybridDccFraming } from "./lib/studio-bg3d-framing-evidence";
import { buildStudioFramingObserverInitScript } from "./lib/studio-bg3d-framing-frame-observer";
import {
  STUDIO_HYBRID_DCC_INTEGRATION_REPORT_SCHEMA_VERSION,
  countStudioHybridDccFreshOpfsFiles,
  normalizeStudioHybridDccHeadlessGpuDiagnostics,
  type StudioHybridDccIntegrationResult,
  validateStudioHybridDccIntegrationResult,
} from "./verify-studio-hybrid-dcc-integration.mts";

const ASSET_ID = "unit-cube-1";
const SOURCE_HASH = `sha256:${"a".repeat(64)}`;
const FILE_HASH = `sha256:${"b".repeat(64)}` as const;
const BASELINE_FILE_HASH = `sha256:${"c".repeat(64)}` as const;
const WORKSPACE_STATE_HASH = `sha256:${"d".repeat(64)}`;
const INITIAL_TRANSFORM = {
  position: [0, 0, 0],
  rotationDeg: [0, 0, 0],
  scale: [1, 1, 1],
} as const;
const TARGET_TRANSFORM = {
  position: [2.25, 0, 0],
  rotationDeg: [0, 30, 0],
  scale: [1, 1, 1.5],
} as const;
const UNDONE_TRANSFORM = {
  ...TARGET_TRANSFORM,
  scale: [1, 1, 1],
} as const;
const OPFS_FILE = {
  path: "toonstudio-hybrid-dcc-v1/dcc-workspaces/document/cp-1-e1-c0.bin",
  byteLength: 8_192,
  sha256: FILE_HASH,
} as const;
const OPFS_BASELINE_FILE = {
  ...OPFS_FILE,
  sha256: BASELINE_FILE_HASH,
} as const;

function successfulResult(): StudioHybridDccIntegrationResult {
  return {
    status: "ok",
    schemaVersion: STUDIO_HYBRID_DCC_INTEGRATION_REPORT_SCHEMA_VERSION,
    execution: "vite-production-preview-shipped-studio-ui",
    route: "/studio/canvas",
    blank: {
      studioEditorVisible: true,
      nativeLayerCount: 0,
      entrySelector: '[data-studio-hybrid-dcc-open="true"]',
      entryVisible: true,
      dialogVisible: true,
      initialAssetCount: 0,
      initialActiveAssetId: "none",
      blankViewportVisible: true,
      screenshot: "/tmp/01-blank-hybrid-dcc.png",
    },
    selection: {
      assetId: ASSET_ID,
      assetCount: 1,
      outlinerIdentityVisible: true,
      viewportVisible: true,
      webglContextLost: false,
      objectSelectionMode: "object",
      objectSelectionSummary: "오브젝트 편집",
      componentSelectionMode: "face",
      componentSelectedElementCount: 1,
      componentSelectionSummary: "면 1개 선택",
      trustedCanvasPointerAttempts: 1,
      screenshot: "/tmp/02-component-selection.png",
    },
    trsHistory: {
      assetId: ASSET_ID,
      before: INITIAL_TRANSFORM,
      edited: TARGET_TRANSFORM,
      afterOneUndo: UNDONE_TRANSFORM,
      afterOneRedo: TARGET_TRANSFORM,
      undoEnabled: true,
      redoEnabledAfterUndo: true,
      stableIdThroughHistory: true,
      screenshot: "/tmp/03-trs-redo-saved.png",
    },
    persistence: {
      opfsGetDirectoryAvailable: true,
      webLocksAvailable: true,
      redoBaselineSequence: 6,
      redoPersistedSequence: 7,
      redoReceiptSourceHash: FILE_HASH,
      redoReceiptDocumentStateHash: WORKSPACE_STATE_HASH,
      redoWorkspaceStateHash: WORKSPACE_STATE_HASH,
      filesBeforeRedo: [OPFS_BASELINE_FILE],
      freshRedoFileCount: 1,
      statusBeforeReload: "saved",
      filesBeforeReload: [OPFS_FILE],
      totalBytesBeforeReload: OPFS_FILE.byteLength,
      pageReloadObserved: true,
      navigationType: "reload",
      recoveryStatus: "saved",
      recoveredAssetId: ASSET_ID,
      recoveredTransform: TARGET_TRANSFORM,
      filesAfterReload: [OPFS_FILE],
      unchangedDurableFileCount: 1,
      screenshot: "/tmp/04-reloaded-recovered.png",
    },
    workerExport: {
      requestCount: 1,
      responseCount: 1,
      workerErrorCount: 0,
      terminationCount: 1,
      request: {
        constructorIndex: 0,
        workerUrl: "http://127.0.0.1:5173/assets/studio-hybrid-dcc-glb-export.worker-abcd.js",
        workerName: "studio-hybrid-dcc-glb-export",
        version: 2,
        kind: "export-batch",
        requestId: 1,
        inputTransport: "transferable-packed-soa-v1",
        maxResponseBytes: STUDIO_HYBRID_DCC_GLB_EXPORT_WORKER_MAX_RESPONSE_BYTES,
        transferCount: 1,
        payloads: [{
          assetId: ASSET_ID,
          sourceRevision: 1,
          sourceHash: SOURCE_HASH,
          packedByteLength: 4_096,
        }],
      },
      response: {
        constructorIndex: 0,
        version: 2,
        kind: "result",
        requestId: 1,
        code: null,
        totalByteLength: 1_024,
        items: [{
          ok: true,
          byteLength: 1_024,
          magic: 0x46546c67,
          version: 2,
          declaredLength: 1_024,
          fileName: `${ASSET_ID}.glb`,
          mimeType: "model/gltf-binary",
          reportStatus: "exported",
          errorCount: 0,
          lossCount: 0,
          warningCount: 0,
          issueCount: 0,
          maxIssueIdListLength: 0,
          metricsGlbByteLength: 1_024,
          metricsTriangleCount: 12,
          metricsVertexCount: 8,
          sourceAssetId: ASSET_ID,
          sourceRevision: 1,
          sourceHash: SOURCE_HASH,
        }],
      },
    },
    bg3d: {
      handoffButtonVisible: true,
      dialogVisible: true,
      sourceAssetIdentityVisible: true,
      sourceAssetId: ASSET_ID,
      hybridDccReopened: true,
      reopenedAssetId: ASSET_ID,
      reopenedTransform: TARGET_TRANSFORM,
      renderedFraming: {
        method: "same-frame-webgl2-color-depth",
        width: 960,
        height: 540,
        subjectPixelCount: 64_800,
        subjectPixelRatio: 0.125,
        bounds: { left: 280, top: 110, right: 679, bottom: 449 },
        minimumEdgeMarginRatio: 90 / 540,
        fullyInsideViewport: true,
      },
      screenshotHandoff: "/tmp/05-bg3d-handoff.png",
      screenshotReopened: "/tmp/06-hybrid-dcc-reopened.png",
    },
    diagnostics: {
      consoleErrors: [],
      consoleWarnings: [],
      pageErrors: [],
      requestFailures: [],
      fiveHundredResponses: [],
    },
    blocker: null,
    issues: [],
    evidenceDirectory: "/tmp/toonstudio-studio-hybrid-dcc-integration",
  };
}

describe("3D 편집기로 넘긴 모델의 실측 구도", () => {
  function scene(left?: number, tone = 192) {
    const width = 128, height = 96;
    const data = new Uint8Array(width * height * 4);
    const depth = new Uint8Array(data.length).fill(255);
    const paint = (x: number, y: number, value: number) => {
      data.set([value, value, value, 255], (y * width + x) * 4);
    };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // 실제 편집기처럼 밝은 바닥 위에 모델보다 큰 고정 버튼과 얇은 테두리를 남긴다.
        const tool = x >= 94 && x < 124 && y >= 4 && y < 34;
        paint(x, y, tool || y === 0 ? 90 : 210);
      }
    }
    if (left !== undefined) {
      for (let y = 32; y < 56; y++) {
        for (let x = left; x < left + 20; x++) {
          paint(x, y, y < 38 ? tone + 6 : tone);
          depth.set([120, 128, 80, 255], (y * width + x) * 4);
        }
      }
    }
    return { width, height, data, depth };
  }

  it.each([192, 94])("명도 %i인 모델의 두 면을 합치고 도구와 떨어진 변화는 제외한다", tone => {
    const initial = scene(54, tone);
    const restored = scene(54, tone + 1);
    const hidden = scene();
    hidden.data.fill(0, 128 * 4 * 90, 128 * 4 * 91);
    const result = measureStudioHybridDccFraming(initial, hidden, restored);
    expect(result).toMatchObject({
      subjectPixelCount: 480,
      bounds: { left: 54, top: 32, right: 73, bottom: 55 },
      fullyInsideViewport: true,
    });
    expect(result.minimumEdgeMarginRatio).toBeCloseTo(32 / 96);
    expect(result.subjectPixelRatio).toBeCloseTo(480 / (128 * 96));
  });

  it("정지한 화면, 다시 나타나지 않은 모델, 가장자리가 잘린 모델은 승인하지 않는다", () => {
    const base = successfulResult();
    if (!base.bg3d) throw new Error("3D 전달 검사에 필요한 원본이 없습니다.");
    const empty = scene(), shown = scene(54), clipped = scene(0);
    const unchanged = measureStudioHybridDccFraming(shown, shown, shown);
    const missing = measureStudioHybridDccFraming(shown, empty, empty);
    const cropped = measureStudioHybridDccFraming(clipped, empty, clipped);
    expect(unchanged.subjectPixelCount).toBe(0);
    expect(missing.subjectPixelCount).toBe(0);
    expect(cropped.minimumEdgeMarginRatio).toBe(0);
    for (const renderedFraming of [unchanged, missing, cropped]) {
      expect(renderedFraming.fullyInsideViewport).toBe(false);
      expect(validateStudioHybridDccIntegrationResult({ ...base, bg3d: { ...base.bg3d, renderedFraming } }))
        .toContain("BG3D did not visibly frame the asset or DCC reopen changed stable identity/TRS");
    }
  });

  it("채색된 선택 표시와 작은 밝기 변화는 모델 영역으로 세지 않는다", () => {
    const visible = scene();
    const background = scene();
    for (let i = 0; i < visible.data.length; i += 4) {
      if (i < visible.data.length / 2) visible.data.set([64, 152, 240], i);
      else visible.data[i] = visible.data[i]! - 2;
    }
    expect(measureStudioHybridDccFraming(visible, background, visible).subjectPixelCount).toBe(0);
  });

  it("모델과 붙은 그림자가 화면 끝까지 가도 실제 깊이가 변한 모델만 측정한다", () => {
    const shown = scene(54), hidden = scene();
    for (let y = 56; y < 64; y++) for (let x = 0; x < 74; x++) {
      shown.data.set([150, 150, 150, 255], (y * 128 + x) * 4);
    }
    expect(measureStudioHybridDccFraming(shown, hidden, shown)).toMatchObject({
      subjectPixelCount: 480, fullyInsideViewport: true,
      bounds: { left: 54, top: 32, right: 73, bottom: 55 },
    });
  });

  it("그림자만 변화하면 모델로 승인하지 않는다", () => {
    const shadow = scene(), empty = scene();
    for (let y = 58; y < 70; y++) for (let x = 36; x < 72; x++) {
      shadow.data.set([150, 150, 150, 255], (y * 128 + x) * 4);
    }
    expect(measureStudioHybridDccFraming(shadow, empty, shadow)).toMatchObject({
      subjectPixelCount: 0, fullyInsideViewport: false,
    });
  });

  it("색상과 달리 깊이가 복원되지 않으면 승인하지 않는다", () => {
    const shown = scene(54), empty = scene();
    expect(measureStudioHybridDccFraming(shown, empty, { ...shown, depth: empty.depth })).toMatchObject({
      subjectPixelCount: 0, fullyInsideViewport: false,
    });
  });

  it("캔버스 크기와 픽셀 배열이 맞지 않으면 비교를 중단한다", () => {
    const shot = scene(54);
    expect(() => measureStudioHybridDccFraming(shot, { ...shot, height: 95 }, shot)).toThrow("화면 크기");
    expect(() => measureStudioHybridDccFraming(shot, shot, { ...shot, data: shot.data.slice(1) })).toThrow("픽셀");
    expect(() => measureStudioHybridDccFraming(shot, shot, { ...shot, depth: shot.depth.slice(1) })).toThrow("픽셀");
  });
});

describe("Studio Hybrid DCC production-preview integration evidence", () => {
  it("establishes an authoritative guest session before entering the user-scoped recovery gate", () => {
    const source = readFileSync(
      new URL("./verify-studio-hybrid-dcc-integration.mts", import.meta.url),
      "utf8",
    );
    const installIndex = source.indexOf("await installStudioGuestSessionBoundary(page)");
    const monitorIndex = source.indexOf("await installStudioStateAndWorkerMonitor(page)");
    const runIndex = source.indexOf("await runVerticalSlice(page, studioUrl, evidence)");

    expect(source).toContain('page.route("**/api/auth/session"');
    expect(source).toContain('status: 200');
    expect(source).toContain('contentType: "application/json; charset=utf-8"');
    expect(source).toContain('body: JSON.stringify({ authenticated: false, user: null })');
    const framingSource = readFileSync(new URL("./lib/studio-bg3d-framing-evidence.ts", import.meta.url), "utf8");
    expect(framingSource).toContain("const componentQueue = new Int32Array(totalPixels)");
    expect(framingSource).toContain("if (componentCount <= subjectPixelCount) continue");
    expect(installIndex).toBeGreaterThan(-1);
    expect(installIndex).toBeLessThan(monitorIndex);
    expect(monitorIndex).toBeLessThan(runIndex);
  });

  it("accepts the complete shipped-UI, OPFS reload, GLB Worker, BG3D, and reopen proof", () => {
    expect(validateStudioHybridDccIntegrationResult(successfulResult())).toEqual([]);
  });

  it("classifies an unavailable UI boundary as blocked and still fails closed", () => {
    const result: StudioHybridDccIntegrationResult = {
      ...successfulResult(),
      status: "blocked",
      blocker: {
        boundary: "component-selection-ray-hit",
        message: "No component selection was visible after trusted canvas input",
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toEqual(expect.arrayContaining([
      "integration run did not report ok",
      "blocked UI boundary: component-selection-ray-hit",
    ]));
  });

  it("rejects a nonblank workspace or mode-only component evidence without a ray-hit selection", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      blank: { ...base.blank!, nativeLayerCount: 1, initialAssetCount: 1 },
      selection: {
        ...base.selection!,
        componentSelectedElementCount: 0,
        componentSelectionSummary: "면 0개 선택",
        trustedCanvasPointerAttempts: 0,
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toEqual(expect.arrayContaining([
      "scenario did not enter blank Studio and open Hybrid DCC through shipped UI",
      "primitive identity and visible object/face selection were not proven by UI input",
    ]));
  });

  it("rejects partial TRS editing, two-step history, or unstable object identity", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      trsHistory: {
        ...base.trsHistory!,
        edited: { ...TARGET_TRANSFORM, rotationDeg: [0, 0, 0] },
        afterOneUndo: INITIAL_TRANSFORM,
        stableIdThroughHistory: false,
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "numeric TRS edit and exactly one Undo/Redo did not preserve object identity",
    );
  });

  it("rejects browser-storage fallback, missing real reload, or changed OPFS receipts", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      persistence: {
        ...base.persistence!,
        opfsGetDirectoryAvailable: false,
        statusBeforeReload: "session-only",
        pageReloadObserved: false,
        navigationType: "navigate",
        filesAfterReload: [{ ...OPFS_FILE, sha256: `sha256:${"c".repeat(64)}` }],
        unchangedDurableFileCount: 0,
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "OPFS autosave did not survive an actual page reload with stable ID and TRS",
    );
  });

  it("rejects a saved badge without a newer Redo receipt, matching document hash, and OPFS file", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      persistence: {
        ...base.persistence!,
        redoPersistedSequence: base.persistence!.redoBaselineSequence,
        redoReceiptDocumentStateHash: "stale-undo-hash",
        filesBeforeReload: [OPFS_BASELINE_FILE],
        freshRedoFileCount: 0,
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "OPFS autosave did not survive an actual page reload with stable ID and TRS",
    );
  });

  it("fails closed on missing, malformed, or duplicate OPFS file arrays", () => {
    const base = successfulResult();
    const cases = [
      {
        ...base.persistence!,
        filesBeforeRedo: undefined,
      },
      {
        ...base.persistence!,
        filesBeforeRedo: [{ ...OPFS_BASELINE_FILE, sha256: "not-a-sha256" }],
      },
      {
        ...base.persistence!,
        filesBeforeReload: [OPFS_FILE, OPFS_FILE],
        filesAfterReload: [OPFS_FILE, OPFS_FILE],
        totalBytesBeforeReload: OPFS_FILE.byteLength * 2,
        unchangedDurableFileCount: 2,
      },
    ];

    for (const persistence of cases) {
      expect(validateStudioHybridDccIntegrationResult({
        ...base,
        persistence,
      })).toContain(
        "OPFS autosave did not survive an actual page reload with stable ID and TRS",
      );
    }
  });

  it("counts only new or content-changed OPFS identities as a fresh durable generation", () => {
    expect(countStudioHybridDccFreshOpfsFiles([OPFS_BASELINE_FILE], [OPFS_FILE])).toBe(1);
    expect(countStudioHybridDccFreshOpfsFiles([OPFS_FILE], [OPFS_FILE])).toBe(0);
    expect(countStudioHybridDccFreshOpfsFiles([], [OPFS_FILE])).toBe(1);
  });

  it("rejects a sync/fake export, malformed GLB, or over-budget diagnostics", () => {
    const base = successfulResult();
    const request = base.workerExport!.request!;
    const response = base.workerExport!.response!;
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      workerExport: {
        ...base.workerExport!,
        terminationCount: 0,
        request: { ...request, transferCount: 0, maxResponseBytes: 1 },
        response: {
          ...response,
          totalByteLength: 8,
          items: [{
            ...response.items[0]!,
            byteLength: 8,
            magic: 0,
            declaredLength: 99,
            issueCount: 4_097,
            maxIssueIdListLength: 1_025,
          }],
        },
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "shipped BG3D handoff did not prove a bounded nonempty GLB Worker response",
    );
  });

  it("현재 Worker 응답 한도와 일치하는 요청만 수용하고 초과 응답을 거부한다", () => {
    const base = successfulResult();
    const worker = base.workerExport;
    if (!worker?.request || !worker.response) throw new Error("Worker 검증 픽스처가 없습니다.");
    expect(validateStudioHybridDccIntegrationResult(base)).toEqual([]);

    const legacyBudget = {
      ...base,
      workerExport: { ...worker, request: { ...worker.request, maxResponseBytes: 100 * 1024 * 1024 } },
    };
    expect(validateStudioHybridDccIntegrationResult(legacyBudget)).toContain(
      "shipped BG3D handoff did not prove a bounded nonempty GLB Worker response",
    );

    const byteLength = STUDIO_HYBRID_DCC_GLB_EXPORT_WORKER_MAX_RESPONSE_BYTES + 1;
    const overBudget = {
      ...base,
      workerExport: {
        ...worker,
        response: {
          ...worker.response,
          totalByteLength: byteLength,
          items: worker.response.items.map((item) => ({
            ...item, byteLength, declaredLength: byteLength, metricsGlbByteLength: byteLength,
          })),
        },
      },
    };
    expect(validateStudioHybridDccIntegrationResult(overBudget)).toContain(
      "shipped BG3D handoff did not prove a bounded nonempty GLB Worker response",
    );
  });

  it("rejects a BG3D label or Hybrid DCC reopen identity mismatch", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      bg3d: {
        ...base.bg3d!,
        sourceAssetIdentityVisible: false,
        reopenedAssetId: "replacement-cube",
        reopenedTransform: INITIAL_TRANSFORM,
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "BG3D did not visibly frame the asset or DCC reopen changed stable identity/TRS",
    );
  });

  it("rejects color-only historical reports even if their numeric bounds pass", () => {
    const baseline = successfulResult();
    if (!baseline.bg3d) throw new Error("missing BG3D evidence");
    const { method: _method, ...oldFraming } = baseline.bg3d.renderedFraming;
    expect(validateStudioHybridDccIntegrationResult({ ...baseline, schemaVersion: 3,
      bg3d: { ...baseline.bg3d, renderedFraming: oldFraming } })).not.toEqual([]);
    expect(validateStudioHybridDccIntegrationResult({ ...baseline,
      bg3d: { ...baseline.bg3d, renderedFraming: oldFraming } })).toContain(
      "BG3D did not visibly frame the asset or DCC reopen changed stable identity/TRS",
    );
  });

  it("rejects a handed-off subject that touches the WebGL viewport edge", () => {
    const baseline = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...baseline,
      bg3d: baseline.bg3d ? {
        ...baseline.bg3d,
        renderedFraming: {
          ...baseline.bg3d.renderedFraming,
          bounds: { left: 0, top: 0, right: 959, bottom: 539 },
          minimumEdgeMarginRatio: 0,
          fullyInsideViewport: false,
        },
      } : null,
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toContain(
      "BG3D did not visibly frame the asset or DCC reopen changed stable identity/TRS",
    );
  });

  it("rejects every console, page, request, and 5xx diagnostic channel", () => {
    const base = successfulResult();
    const result: StudioHybridDccIntegrationResult = {
      ...base,
      diagnostics: {
        consoleErrors: ["unexpected console error"],
        consoleWarnings: ["unexpected console warning"],
        pageErrors: ["unhandled rejection"],
        requestFailures: ["GET /asset.js net::ERR_FAILED"],
        fiveHundredResponses: ["500 /api/unexpected"],
      },
    };
    expect(validateStudioHybridDccIntegrationResult(result)).toEqual(expect.arrayContaining([
      "browser diagnostics contain consoleErrors",
      "browser diagnostics contain consoleWarnings",
      "browser diagnostics contain pageErrors",
      "browser diagnostics contain requestFailures",
      "browser diagnostics contain fiveHundredResponses",
    ]));
  });

  it("allows only exact headless GPU warnings after the complete product path succeeds", () => {
    const studioUrl = "http://127.0.0.1:5199/studio";
    const diagnostics = normalizeStudioHybridDccHeadlessGpuDiagnostics({
      consoleErrors: [],
      consoleWarnings: [
        "[.WebGL-0x12c001c1500]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels @ http://127.0.0.1:5199/studio",
        "No available adapters. @ http://127.0.0.1:5199/studio",
        "No available adapters. @ http://127.0.0.1:5199/studio?room=work-instant-test",
        "[.WebGL-0x12c001c1500]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels (this message will no longer repeat) @ http://127.0.0.1:5199/studio/3d/dcc/model?room=work-instant-test",
      ],
      pageErrors: [],
      requestFailures: [],
      fiveHundredResponses: [],
    }, studioUrl, true);
    expect(diagnostics.consoleWarnings).toEqual([]);
  });

  it("does not allow headless warnings before success or when message/source semantics differ", () => {
    const studioUrl = "http://127.0.0.1:5199/studio";
    const exactWarnings = [
      "[.WebGL-0x12c001c1500]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels @ http://127.0.0.1:5199/studio",
      "No available adapters. @ http://127.0.0.1:5199/studio",
    ];
    expect(normalizeStudioHybridDccHeadlessGpuDiagnostics({
      consoleErrors: [],
      consoleWarnings: exactWarnings,
      pageErrors: [],
      requestFailures: [],
      fiveHundredResponses: [],
    }, studioUrl, false).consoleWarnings).toEqual(exactWarnings);

    const unexpected = [
      "WebGPU validation failed: No available adapters. @ http://127.0.0.1:5199/studio",
      "[.WebGL-0x12c001c1500]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels @ http://127.0.0.1:5199/admin",
      "[.WebGL-0x12c001c1500]GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to TextureUpload @ http://127.0.0.1:5199/studio",
      "No available adapters. @ http://127.0.0.1:5200/studio/3d/dcc/model?room=work-instant-test",
    ];
    expect(normalizeStudioHybridDccHeadlessGpuDiagnostics({
      consoleErrors: [],
      consoleWarnings: unexpected,
      pageErrors: [],
      requestFailures: [],
      fiveHundredResponses: [],
    }, studioUrl, true).consoleWarnings).toEqual(unexpected);
  });

  it("drives the real /studio/canvas UI and observes Worker/OPFS without importing product internals", () => {
    const source = readFileSync(
      new URL("./verify-studio-hybrid-dcc-integration.mts", import.meta.url),
      "utf8",
    );
    expect(source).toContain("vite-production-preview-shipped-studio-ui");
    expect(source).toContain("const studioUrl = `${origin}studio/canvas`");
    const entrySource = readFileSync(new URL("./lib/studio-verifier-entry-points.ts", import.meta.url), "utf8");
    expect(source).toContain("const projectMenu = await openStudioProjectCenter(page)");
    expect(entrySource).toContain('await openStudioMainMenu(page, "file")');
    expect(entrySource).toContain('[data-studio-menu-item-id="project"]');
    expect(entrySource).toContain('[data-studio-project-actions-menu="true"]');
    expect(source).toContain("[data-studio-hybrid-dcc-open=\"true\"]");
    const openDccSource = source.slice(source.indexOf("async function openHybridDcc"), source.indexOf("function numberAttribute"));
    expect(openDccSource).not.toContain("attempt < 10");
    expect(openDccSource).not.toContain("catch(() => undefined)");
    expect(source).toContain('name: /^큐브 추가/u');
    expect(source).toContain('name: "면 선택 모드 (3)"');
    expect(source).toContain("page.mouse.click(");
    expect(source).toContain('commitTransformField(page, panel, "위치 X"');
    expect(source).toContain('commitTransformField(page, panel, "회전 Y"');
    expect(source).toContain('commitTransformField(page, panel, "크기 Z"');
    expect(source).toContain('name: "마지막 3D 편집 되돌리기"');
    expect(source).toContain('name: "되돌린 3D 편집 다시 실행"');
    expect(source).toContain('page.reload({ waitUntil: "domcontentloaded"');
    expect(source).toContain("navigator.storage?.getDirectory");
    expect(source).toContain("new Proxy(nativeWorker");
    expect(source).toContain('value.kind === "export-batch"');
    expect(source).toContain('name: /^3D 배경 편집기로 열기/u');
    expect(source).toContain('page.getByTestId("studio-bg3d-dialog")');
    expect(source).toContain('canvas[aria-label="편집 메시 3D 렌더"], canvas[data-engine^="three.js"]');
    expect(source).not.toContain(".isVisible({ timeout:");
    expect(source).not.toContain("setInputFiles");
    expect(source).not.toContain("page.evaluate(() => import(");
    expect(source).not.toMatch(/(?:pnpm|npm|yarn)[^\n]*\bbuild\b/u);
  });

  it("preselects one explicit BG3D backend before inspecting the handed-off layer", () => {
    const source = readFileSync(
      new URL("./verify-studio-hybrid-dcc-integration.mts", import.meta.url),
      "utf8",
    );
    const enginePanelIndex = source.indexOf("await openStudioBg3dEnginePanel(bg3dDialog);");
    const selectionIndex = source.indexOf(
      'getByTestId("studio-bg3d-engine-preference-webgl2")',
      enginePanelIndex,
    );
    const activeIndex = source.indexOf(
      '[data-testid="studio-bg3d-engine-active-backend"]',
      selectionIndex,
    );
    const canvasIndex = source.indexOf(
      'getByTestId("studio-bg3d-viewport").locator("canvas")',
      activeIndex,
    );
    const layersIndex = source.indexOf('await selectStudioBg3dTaskTab(bg3dDialog, "layers");', canvasIndex);
    const identityIndex = source.indexOf(
      'getByRole("button", { name: assetId, exact: true })',
      layersIndex,
    );

    expect(enginePanelIndex).toBeGreaterThan(-1);
    expect(selectionIndex).toBeGreaterThan(enginePanelIndex);
    expect(source).toContain("await webgl2.click();");
    expect(source).not.toContain("if (await webgl2");
    expect(activeIndex).toBeGreaterThan(selectionIndex);
    expect(canvasIndex).toBeGreaterThan(activeIndex);
    expect(layersIndex).toBeGreaterThan(canvasIndex);
    expect(identityIndex).toBeGreaterThan(layersIndex);

    // 보기·레이어는 서로 다른 작업 그룹에 있으므로 helper도 실제 그룹 버튼을 거쳐야 한다.
    const helper = readFileSync(new URL("./lib/studio-bg3d-ui-interactions.ts", import.meta.url), "utf8");
    expect(helper).toContain("view: /^(구도·작화|Frame and render)$/u");
    expect(helper).toContain("layers: /^(장면 레이어|Scene layers)$/u");
    expect(helper).toContain('dialog.getByRole("group", { name: /^(3D 작업 선택|Choose a 3D task)$/u })');
    expect(helper).toContain('visibleStudioControl(group.getByRole("button", { name: groupName })');
    expect(helper).toContain('await selectStudioBg3dTaskTab(dialog, "view", timeoutMs);');
    expect(helper).toContain('dialog.locator("#bg3d-view-tab-camera")');
  });

  it("observes the real WebGL2 frame without exposing production state or using an alternate camera", () => {
    const source = readFileSync(new URL("./verify-studio-hybrid-dcc-integration.mts", import.meta.url), "utf8");
    const probe = buildStudioFramingObserverInitScript();
    expect(source).toContain("await page.addInitScript({ content: buildStudioFramingObserverInitScript() });");
    expect(source.indexOf("window.__studioVerifierFramingObserver!.arm(null)")).toBeLessThan(source.indexOf("await webgl2.click();"));
    expect(readFileSync(new URL("./lib/studio-bg3d-framing-evidence.ts", import.meta.url), "utf8")).toContain("depthChange > 1 && depthDrift <= 1");
    expect(probe).toContain("DEPTH24_STENCIL8");
    expect(probe).toContain("DEPTH_BUFFER_BIT");
    expect(probe).toContain("DRAW_FRAMEBUFFER_BINDING");
    expect(probe).toContain("현재 캔버스 크기와 일치하는 실제 렌더 프레임이 없어요.");
    expect(probe).toContain("pending.stale");
    expect(probe).not.toContain("preserveDrawingBuffer"); // No context configuration override.
    expect(probe).not.toContain("import(");
  });

  it("anchors a durable receipt and OPFS signature before Redo, then requires a matching generation", () => {
    const source = readFileSync(
      new URL("./verify-studio-hybrid-dcc-integration.mts", import.meta.url),
      "utf8",
    );
    const anchorIndex = source.indexOf(
      "const redoPersistenceAnchor = await readPersistenceAnchor(page, panel)",
    );
    const redoIndex = source.indexOf("await redo.click()", anchorIndex);
    const persistenceIndex = source.indexOf(
      "const redoPersistence = await waitForFreshSavedPersistence(",
      redoIndex,
    );

    expect(anchorIndex).toBeGreaterThan(-1);
    expect(redoIndex).toBeGreaterThan(anchorIndex);
    expect(persistenceIndex).toBeGreaterThan(redoIndex);
    expect(source).toContain("sequence > baselineSequence");
    expect(source).toContain("=== expectedHash");
    expect(source).not.toContain('[data-studio-hybrid-dcc-persistence="saving"]');
  });
});

it("rejects an old home-route report as canvas editor evidence", () => {
  const candidate = { ...successfulResult(), route: "/studio" };
  expect(validateStudioHybridDccIntegrationResult(candidate)).toContain(
    "integration run did not exercise the real /studio/canvas editor route",
  );
});

it("scopes the known no-adapter warning to the canvas actually exercised", () => {
  const diagnostics = { consoleErrors: [], consoleWarnings: [
    "No available adapters. @ http://127.0.0.1:5199/studio/canvas?room=work-instant-test",
    "Unexpected failure @ http://127.0.0.1:5199/studio/canvas",
    "No available adapters. @ http://127.0.0.1:5199/studio",
  ], pageErrors: [], requestFailures: [], fiveHundredResponses: [] };
  expect(normalizeStudioHybridDccHeadlessGpuDiagnostics(diagnostics, "http://127.0.0.1:5199/studio/canvas", true).consoleWarnings).toEqual(diagnostics.consoleWarnings.slice(1));
  expect(normalizeStudioHybridDccHeadlessGpuDiagnostics(diagnostics, "http://127.0.0.1:5199/studio/canvas", false).consoleWarnings).toEqual(diagnostics.consoleWarnings);
});

it("reports the actual transient framebuffer read error without making it terminal", () => {
  class TestCanvas {
    width = 2;
    height = 2;
    closest() { return { querySelector: () => this, closest: () => null }; }
  }
  class TestGl {
    canvas = new TestCanvas();
    drawingBufferWidth = 2;
    drawingBufferHeight = 2;
    DEPTH_BITS = 1;
    DRAW_FRAMEBUFFER_BINDING = 2;
    isContextLost() { return false; }
    getParameter(key: number) { return key === this.DEPTH_BITS ? 0 : null; }
    drawArrays() { /* The real observer is evaluating a matching draw. */ }
    drawElements() { /* unused */ }
    drawArraysInstanced() { /* unused */ }
    drawElementsInstanced() { /* unused */ }
  }
  const host = { requestAnimationFrame(callback: FrameRequestCallback) { callback(0); return 1; } };
  runInNewContext(buildStudioFramingObserverInitScript(), {
    window: host, HTMLCanvasElement: TestCanvas, WebGL2RenderingContext: TestGl,
  });
  const observer = (host as unknown as Window).__studioVerifierFramingObserver!;
  const gl = new TestGl();
  const canvas = gl.canvas as unknown as HTMLCanvasElement;
  observer.arm(null);
  host.requestAnimationFrame(() => gl.drawArrays());
  expect(observer.ready()).toBe(false);
  expect(() => observer.take(canvas)).toThrow("실제 24비트 깊이가 있는 WebGL2 기본 프레임버퍼가 필요해요.");
  observer.arm(null);
  expect(() => observer.take(canvas)).toThrow("현재 캔버스 크기와 일치하는 실제 렌더 프레임이 없어요.");
  observer.stop();
});
