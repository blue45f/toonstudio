import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import { readStudioBg3dEditorSource, studioBg3dInsertSignature } from "./read-studio-bg3d-editor-source";

const editorSource = readStudioBg3dEditorSource();
const encoderSource = readFileSync(
  new URL("./studio-bg3d-lt-layer-encoder.ts", import.meta.url),
  "utf8",
);

function sourceBetween(startMarker: string, endMarker: string): string {
  const start = editorSource.indexOf(startMarker);
  const end = editorSource.indexOf(endMarker, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return editorSource.slice(start, end);
}

describe("Studio BG3D interactive LT Worker boundary", () => {
  it("원고에 게시하기 전에 캡처 자체가 원본을 바꿔 자신의 업로드를 중단하지 않는다", () => {
    const publish = editorSource.indexOf("const accepted = await onInsert({");
    const release = editorSource.indexOf("ltInsertAbortRef.current = null;", publish);
    const finish = editorSource.indexOf("setSceneBaseDocument(adapted.document);", publish);
    expect(publish).toBeGreaterThan(0);
    expect(release).toBeGreaterThan(publish);
    expect(finish).toBeGreaterThan(release);
  });
  it("snapshots capture settings and runs LT detection in the existing bounded Worker", () => {
    const insert = sourceBetween(
      studioBg3dInsertSignature,
      "// 선택된 것이 도형(primitives)인지",
    );
    const snapshot = insert.indexOf("const ltSettingsSnapshot: StudioBg3dLtRenderSettings");
    const capture = insert.indexOf("const captured = await captureStudioBg3dRasterSettled(");
    const worker = insert.indexOf("await renderStudioBg3dLtLayersInWorker(");
    const encode = insert.indexOf("const encoded = encodeStudioBg3dLtLayers(rendered.layers)");
    const publish = insert.indexOf("const accepted = await onInsert({");

    expect(editorSource).toContain('from "./studio-bg3d-lt-render-worker-client"');
    expect(editorSource).toContain('import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission"');
    expect(snapshot).toBeGreaterThanOrEqual(0);
    expect(capture).toBeGreaterThan(snapshot);
    expect(worker).toBeGreaterThan(capture);
    expect(encode).toBeGreaterThan(worker);
    expect(publish).toBeGreaterThan(encode);
    expect(insert).toContain("line: Object.freeze({ ...adapted.document.output.line })");
    expect(insert).toContain("tone: Object.freeze({ ...adapted.document.output.tone })");
    expect(insert).toContain("signal: insertController.signal");
    expect(insert).toContain("timeoutMs: STUDIO_BG3D_LT_INSERT_WORKER_TIMEOUT_MS");
  });

  it("fails closed when the selected LT Worker is unavailable", () => {
    const insert = sourceBetween(
      studioBg3dInsertSignature,
      "// 선택된 것이 도형(primitives)인지",
    );

    expect(editorSource).not.toContain("STUDIO_BG3D_LT_INSERT_SYNC_FALLBACK_MAX_PIXELS");
    expect(insert).not.toContain('workerFailure.code === "worker-unavailable"');
    expect(insert).not.toContain("renderStudioBg3dLtLayers(ltRenderInput, ltSettingsSnapshot)");
    expect(insert.match(/renderStudioBg3dLtLayersInWorker\(/gu)).toHaveLength(1);
    expect(insert).toContain('insertFailure.code === "timeout"');
    expect(insert).toContain("LT 처리 작업을 안전하게 완료하지 못했어요.");
  });

  it("fences close, unmount, scene replacement, adapter replacement, and stale completions", () => {
    const insert = sourceBetween(
      studioBg3dInsertSignature,
      "// 선택된 것이 도형(primitives)인지",
    );
    const sessionLifecycle = sourceBetween(
      "useLayoutEffect(() => {\n    if (!open) return;\n    const session =",
      "useLayoutEffect(() => {\n    const previous = shotBatchRecoveryScopeRef.current",
    );
    const invalidation = sourceBetween(
      "function invalidateModalAssetSession(): void",
      "const handleViewportReady",
    );
    const capture = insert.indexOf("const captured = await captureStudioBg3dRasterSettled(");
    const worker = insert.indexOf("await renderStudioBg3dLtLayersInWorker(");
    const encode = insert.indexOf("const encoded = encodeStudioBg3dLtLayers(rendered.layers)");
    const publish = insert.indexOf("const accepted = await onInsert({");
    const adapterFence = "if (!isInsertCurrent() || captureAdapterIsStale()) return reportInterruptedInsert(";
    const afterCaptureFence = insert.indexOf(adapterFence, capture);
    const afterWorkerFence = insert.indexOf(adapterFence, worker);
    const afterEncodeFence = insert.indexOf(adapterFence, encode);

    expect(insert).toContain("const insertController = new StudioBg3dInsertTask()");
    expect(new StudioBg3dInsertTask()).toBeInstanceOf(AbortController);
    expect(insert).toContain("const insertSceneEpoch = ltInsertSceneEpochRef.current");
    expect(insert).toContain("ltInsertAbortRef.current === insertController");
    expect(insert).toContain("ltInsertSceneEpochRef.current === insertSceneEpoch");
    expect(insert).toContain("isModalAssetSessionCurrent(session)");
    expect(insert).toContain(
      "const captureAdapterIsStale = () => captureRef.current.adapter !== captureAdapter;",
    );
    expect(insert.match(/captureAdapterIsStale\(\)/gu)?.length ?? 0)
      .toBeGreaterThanOrEqual(7);
    expect(afterCaptureFence).toBeGreaterThan(capture);
    expect(afterCaptureFence).toBeLessThan(worker);
    expect(afterWorkerFence).toBeGreaterThan(worker);
    expect(afterWorkerFence).toBeLessThan(encode);
    expect(afterEncodeFence).toBeGreaterThan(encode);
    expect(afterEncodeFence).toBeLessThan(publish);
    expect(insert).toContain("const ownsCurrentInsert =");
    expect(insert).toContain("modalAssetSessionRef.current === session");
    expect(insert).toContain("if (ownsCurrentInsert && componentActiveRef.current)");
    expect(sessionLifecycle).toContain("ltInsertAbortRef.current?.abort()");
    expect(sessionLifecycle).toContain("[customModels, primitives, sceneBaseDocument]");
    expect(sessionLifecycle).toContain("if (open) return;");
    expect(sessionLifecycle).toContain("captureInFlightRef.current = false;");
    expect(sessionLifecycle).toContain("setCaptureBackgroundSnapshot(null)");
    expect(sessionLifecycle).toContain("setIsCapturing(false)");
    expect(sessionLifecycle).toContain("setLineArtPreview(restoreLineArtPreview)");
    expect(invalidation).toContain("ltInsertAbortRef.current?.abort()");
    expect(insert).toContain("장면·선택 또는 출력 설정이 변경되어 LT 변환을 취소했어요.");
  });

  it("keeps optional Magic Layer capture in the same frame and the same atomic insert", () => {
    const insert = sourceBetween(
      studioBg3dInsertSignature,
      "// 선택된 것이 도형(primitives)인지",
    );
    const resolveSelection = insert.indexOf("resolveStudioBg3dMagicSelection({");
    const captureFrameCamera = insert.indexOf(
      "const captureFrameCameraSettings =",
    );
    const ltWorker = insert.indexOf("await renderStudioBg3dLtLayersInWorker(");
    const objectIds = insert.indexOf("await captureStudioBg3dMagicObjectIds({");
    const buildMask = insert.indexOf("buildStudioBg3dMagicFilterMask({");
    const encodeMask = insert.indexOf(
      "await encodeStudioBg3dMagicMaskPngDataUrl({",
    );
    const encodeLt = insert.indexOf("const encoded = encodeStudioBg3dLtLayers(rendered.layers)");
    const publish = insert.indexOf("const accepted = await onInsert({");

    expect(resolveSelection).toBeGreaterThanOrEqual(0);
    expect(captureFrameCamera).toBeGreaterThan(resolveSelection);
    expect(ltWorker).toBeGreaterThan(captureFrameCamera);
    expect(objectIds).toBeGreaterThan(ltWorker);
    expect(buildMask).toBeGreaterThan(objectIds);
    expect(encodeMask).toBeGreaterThan(buildMask);
    expect(encodeLt).toBeGreaterThan(encodeMask);
    expect(publish).toBeGreaterThan(encodeLt);
    expect(insert).toContain("const magicSelectionEpoch = ltMagicSelectionEpochRef.current");
    expect(insert).toContain(
      "ltMagicSelectionEpochRef.current === magicSelectionEpoch",
    );
    expect(insert).toContain(
      "selectedIdsRef.current.has(magicSelectionSnapshot.selectedId)",
    );
    expect(insert).toContain("camera: captureFrameCameraSettings");
    expect(insert).toContain("width: rendered.width");
    expect(insert).toContain("height: rendered.height");
    // 2026-10-25(b5302793): @ts-nocheck·any 정리로 추출된 호스트의 콜백 매개변수에 타입 주석이 붙었다.
    expect(insert).toContain(
      "createRuntime: ({ backend, canvas, capabilities, settings }) =>",
    );
    expect(insert).toContain(
      "capabilities !== STUDIO_BG3D_MAGIC_OBJECT_ID_RUNTIME_CAPABILITIES",
    );
    expect(insert).toContain("capabilities,");
    expect(insert).toContain("bg3dScene: adapted.document");
    expect(insert).toContain("...(magicFilterMask ? { magicFilterMask } : {})");
    expect(insert).toContain(
      'layer.role === "color" || layer.role === "tone"',
    );
    expect(insert).toContain(
      "operation,",
    );
    expect(editorSource).toContain('operation = "insert"');
    expect(editorSource).not.toContain(
      'operation: initialScene || initialDataUrl ? "update" : "insert"',
    );
  });

  it("keeps PNG data-URL encoding as an explicit main-thread compatibility boundary", () => {
    expect(editorSource).toContain(
      'encodeStudioBg3dLtLayers } from "./studio-bg3d-lt-layer-encoder"',
    );
    expect(editorSource).toContain(
      "const encoded = encodeStudioBg3dLtLayers(rendered.layers)",
    );
    expect(editorSource).not.toContain("function encodeStudioBg3dLtLayers(");
    expect(encoderSource).toContain("intentionally remains on the main thread");
    expect(encoderSource).toContain('document.createElement("canvas")');
    expect(encoderSource).toContain('canvas.toDataURL("image/png")');
    expect(encoderSource).not.toContain("TODO");
  });
});


it("threads paired geometry normals through the actual insert and batch output paths", () => {
  const insert = readFileSync(new URL("./studio-bg3d-editor-insert-host.ts", import.meta.url), "utf8");
  const batch = readFileSync(new URL("./studio-bg3d-shot-batch-export-run.ts", import.meta.url), "utf8");
  const framed = readFileSync(new URL("./studio-bg3d-framed-batch-capture.ts", import.meta.url), "utf8");
  const artifact = readFileSync(new URL("./studio-bg3d-shot-artifact-pipeline.ts", import.meta.url), "utf8");
  const captureInput = readFileSync(new URL("./studio-bg3d-lt-capture-input.ts", import.meta.url), "utf8");
  expect(insert).toContain("captureAdapter.normalProfile");
  expect(insert).toContain("!ltSettingsSnapshot.line.depthOutlineOnly");
  expect(insert).toContain("{ includeNormals: true }");
  expect(insert).toContain("{ normalRgba: captured.normalRgba }");
  expect(batch).toContain("const framed = await captureStudioBg3dFramedBatchShot({");
  expect(batch).toContain("runtime: shotBatchRuntime, adapter: captureAdapter");
  expect(batch).toContain("owner: batchPlan.captureOwner, shot, output: applied.output");
  expect(batch).toContain("captured = framed.captured; tiledArtifacts = framed.tiledArtifacts;");
  expect(framed).toContain("adapter.normalProfile && shot.capture.includeDepth");
  expect(framed).toContain("!output.line.depthOutlineOnly");
  expect(framed).toContain("includeNormals, signal, expectedEnvironmentFingerprint");
  expect(framed).toContain("...(includeNormals ? { includeNormals: true } : {})");
  expect(artifact).toContain('import { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input"');
  expect(artifact).toContain("const ltRenderInput = studioBg3dLtInputFromCapture(input.captured)");
  expect(artifact).toContain("dependencies.renderLtInWorker(\n    ltRenderInput,");
  expect(captureInput).toContain("...(captured.normalRgba ? { normalRgba: captured.normalRgba } : {})");
});
