import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioPageCompositionSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { readStudioBg3dEditorSource, studioBg3dInsertSignature } from "./read-studio-bg3d-editor-source";

const background3dSource = readStudioBg3dEditorSource();
const captureSubmissionSource = readFileSync(new URL("./studio-bg3d-capture-submission.ts", import.meta.url), "utf8");
const captureInteractionSource = readFileSync(new URL("./StudioBg3dCaptureInteractionBoundary.tsx", import.meta.url), "utf8");
const actionFooterSource = readFileSync(
  new URL("./StudioBg3dActionFooter.tsx", import.meta.url),
  "utf8",
);
const studioPageSource = readStudioPageCompositionSource();
const studioLazyPanelStackSource = readFileSync(
  new URL("../StudioThreeDPreviewPanelStack.tsx", import.meta.url),
  "utf8"
);

describe("Studio 3D asynchronous capture integration boundary", () => {
  it("PNG 인코딩 후 삽입·소재 저장·AI handoff 전에 동결 문서의 환경을 재검사한다", () => {
    const saveStart = background3dSource.indexOf("async function handleSaveToLibrary()");
    const aiStart = background3dSource.indexOf("async function handleUseAsAiMethodReference()", saveStart);
    const insertStart = background3dSource.indexOf(studioBg3dInsertSignature);
    const insertEnd = background3dSource.indexOf("// 선택된 것이 도형", insertStart);
    const cases = [
      { source: background3dSource.slice(saveStart, aiStart), encoded: 'canvas.toDataURL("image/png")', handoff: "await saveAsset(" },
      { source: background3dSource.slice(aiStart, insertStart), encoded: 'canvas.toDataURL("image/png")', handoff: "await onUseAsAiMethodReference(" },
      { source: background3dSource.slice(insertStart, insertEnd), encoded: "encodeStudioBg3dLtLayers(rendered.layers)", handoff: 'insertPhase = "commit"' },
    ];
    for (const { source, encoded, handoff } of cases) {
      const guard = source.indexOf("assertStudioBg3dCaptureEnvironmentCurrent(captured, expectedEnvironmentFingerprint)");
      expect(source).toContain("createStudioBg3dCaptureDocumentEnvironmentFingerprint(adapted.document, deviceQuality.profile)");
      expect(source.indexOf(encoded)).toBeGreaterThanOrEqual(0);
      expect(guard).toBeGreaterThan(source.indexOf(encoded));
      expect(source.indexOf(handoff)).toBeGreaterThan(guard);
    }
  });

  it("현재 shot의 artifact만 recovery commit과 로컬 authorization에서 검사한다", () => {
    const source = readFileSync(new URL("./studio-bg3d-shot-batch-export-run.ts", import.meta.url), "utf8");
    const guard = "assertStudioBg3dCaptureEnvironmentCurrent(shotArtifacts, expectedEnvironmentFingerprint)";
    const complete = source.indexOf("await shotBatchRecoveryStore.completeShot(");
    const authorize = source.indexOf("authorizeBeforeCommit: async () =>", complete);
    const local = source.indexOf("isLocallyCurrent: () =>", authorize);
    const publication = source.indexOf("images.push(...shotArtifacts.images)", local);
    expect(source.lastIndexOf(guard, complete)).toBeGreaterThan(source.indexOf("const shotArtifacts ="));
    expect(source.indexOf(guard, authorize)).toBeGreaterThan(authorize);
    expect(source.indexOf(guard, local)).toBeGreaterThan(local);
    expect(source.indexOf(guard, local)).toBeLessThan(publication);
    expect(source.slice(publication)).not.toContain(guard);
  });

  it("3D 소재 저장은 PNG 원본과 정본 장면을 별도 인자로 전달한다", () => {
    const start = background3dSource.indexOf("async function handleSaveToLibrary()");
    const end = background3dSource.indexOf("async function handleUseAsAiMethodReference()", start);
    const save = background3dSource.slice(start, end);
    expect(save).toMatch(/await saveAsset\(\{\s*name: "내 3D 장면",\s*dataUrl,\s*bg3dScene: adapted\.document,/u);
    expect(save).not.toContain("encodeURIComponent(adapted.serialized)");
    expect(save).not.toContain("width: 320,");
    expect(save).toContain("resolveStudioBg3dCaptureFrame(");
    expect(save).toContain("applyStudioBg3dCaptureFrameViewOffset(");
  });

  it("keeps adapter registration stable when capture UI state rerenders", () => {
    const start = background3dSource.indexOf("function CaptureBridge(");
    const end = background3dSource.indexOf("type StudioBg3dImmersiveStageSuccess", start);
    const bridge = background3dSource.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(bridge).toContain("useEffectEvent(onCaptureUpdate)");
    expect(bridge).toContain("}, [camera, gl, scene]);");
    expect(bridge).not.toContain("[camera, gl, scene, onCaptureUpdate]");
  });

  it("keeps the stable main adapter and fences every raster with exact character authority", () => {
    const saveStart = background3dSource.indexOf("async function handleSaveToLibrary()");
    const aiReferenceStart = background3dSource.indexOf(
      "async function handleUseAsAiMethodReference()",
      saveStart,
    );
    const insertStart = background3dSource.indexOf(studioBg3dInsertSignature);
    const handleEnd = background3dSource.indexOf("// 선택된 것이 도형", insertStart);
    const handlers = [
      background3dSource.slice(saveStart, aiReferenceStart),
      background3dSource.slice(aiReferenceStart, insertStart),
      background3dSource.slice(insertStart, handleEnd),
    ];
    const staleGuard = "captureRef.current.adapter !== captureAdapter";

    expect(saveStart).toBeGreaterThanOrEqual(0);
    expect(aiReferenceStart).toBeGreaterThan(saveStart);
    expect(insertStart).toBeGreaterThan(aiReferenceStart);
    expect(handleEnd).toBeGreaterThan(insertStart);
    expect(background3dSource).toContain('import { captureStudioBg3dRasterSettled } from "./studio-bg3d-capture-submission"');
    const wrapper = captureSubmissionSource.slice(captureSubmissionSource.indexOf("export async function captureStudioBg3dRasterSettled("));
    const submission = wrapper.replace(/\s+/gu, " ");
    expect(submission).toContain("const observed = observeStudioBg3dCaptureSettlement(adapter, software && bands > 1 ? snapshot => software(snapshot, checkpoint, options.onBand) : undefined)");
    expect(submission).toContain("return await captureStudioBg3dRaster(observed.adapter, request, budget)");
    expect(submission).toContain("finally { stopped = true; await observed.wait(); }");
    expect(handlers.map(handler => handler.includes("manuscript: true"))).toEqual([false, false, true]);
    expect(captureSubmissionSource).toContain("acquireStudioBg3dCaptureEnvironmentForAdapter(adapter, options)");
    for (const [index, handler] of handlers.entries()) {
      const authorityAcquire = handler.indexOf(
        "acquireSharedCharacterCaptureAuthority()",
      );
      const transitionStart = handler.indexOf("setIsCapturing(true)");
      const adapterAcquire = handler.indexOf(
        "await acquireStudioBg3dCaptureAdapterAfterViewTransition"
      );
      const rasterAuthority = handler.indexOf(
        'verifySharedCharacterCaptureAuthority(\n        sharedCharacterAuthorityLease,\n        "raster"',
      );
      const captureCall = index === 0 ? "captureStudioBg3dRaster" : "captureStudioBg3dRasterSettled";
      const rasterCapture = handler.indexOf(`await ${captureCall}(captureAdapter`);
      const receiptAuthority = handler.indexOf(
        'verifySharedCharacterCaptureAuthority(\n        sharedCharacterAuthorityLease,\n        "receipt"',
      );
      expect(authorityAcquire).toBeGreaterThanOrEqual(0);
      expect(transitionStart).toBeGreaterThanOrEqual(0);
      expect(transitionStart).toBeGreaterThan(authorityAcquire);
      expect(adapterAcquire).toBeGreaterThan(transitionStart);
      expect(rasterAuthority).toBeGreaterThan(adapterAcquire);
      expect(rasterCapture).toBeGreaterThan(adapterAcquire);
      expect(rasterCapture).toBeGreaterThan(rasterAuthority);
      expect(receiptAuthority).toBeGreaterThan(rasterCapture);
      expect(handler.indexOf(".finally(releaseCaptureFrameViewOffset)", rasterCapture)).toBeGreaterThan(rasterCapture);
      expect(handler.split(staleGuard)).toHaveLength(2);
    }
  });

  it("pins one background snapshot and rejects capture re-entry until cleanup", () => {
    const handleStart = background3dSource.indexOf(studioBg3dInsertSignature);
    const handleEnd = background3dSource.indexOf("// 선택된 것이 도형", handleStart);
    const handleInsert = background3dSource.slice(handleStart, handleEnd);

    expect(handleInsert).toContain("captureInFlightRef.current || isCapturing");
    expect(handleInsert).toContain("createStudioBg3dCaptureBackgroundSnapshot");
    expect(handleInsert).toContain("setCaptureBackgroundSnapshot(backgroundSnapshot)");
    expect(handleInsert).toContain(
      "background: studioBg3dCaptureBackgroundRequestFromSnapshot(backgroundSnapshot)",
    );
    expect(handleInsert).toContain("captureInFlightRef.current = false");
    expect(background3dSource).toContain("<StudioBg3dCaptureInteractionBoundary busy={isCapturing}");
    expect(captureInteractionSource).toContain("aria-busy={busy || undefined}");
    expect(captureInteractionSource).toContain("inert={busy && !previewCapture}");
    expect(background3dSource).toContain("previewCapture={previewCaptureOwner}");
    expect(background3dSource).toContain("h.outputPreview?.isCaptureOwner?.() === true");
    expect(background3dSource).toContain(
      "captureBackgroundSnapshot?.skyPresetId ?? skyPresetId"
    );
    expect(background3dSource).toContain(
      "captureBackgroundSnapshot?.panoramaRotation ?? panoramaRotation"
    );
  });

  it("blocks every user close control while a capture transaction owns the renderer", () => {
    const closeGuardStart = background3dSource.indexOf("function requestUserClose()");
    const closeGuardEnd = background3dSource.indexOf(
      "async function handleSaveToLibrary()",
      closeGuardStart
    );
    const closeGuard = background3dSource.slice(closeGuardStart, closeGuardEnd);

    expect(closeGuardStart).toBeGreaterThanOrEqual(0);
    expect(closeGuardEnd).toBeGreaterThan(closeGuardStart);
    expect(closeGuard).toContain("if (captureInFlightRef.current) return;");
    expect(closeGuard).toContain("onClose();");
    expect(background3dSource.match(/disabled=\{isCapturing\}[\s\S]{0,120}onClick=\{requestUserClose\}/gu))
      .toHaveLength(1);
    expect(actionFooterSource).toMatch(
      /disabled=\{isCapturing\}[\s\S]{0,120}onClick=\{onClose\}/u,
    );
  });

  it("keeps document settings in the same debounced scene undo timeline", () => {
    const restore = readFileSync(new URL("./useStudioBg3dEditorRestoreEffects.ts", import.meta.url), "utf8");
    const checkpoint = readFileSync(new URL("./studio-bg3d-scene-history-checkpoint.ts", import.meta.url), "utf8");
    const sceneOps = readFileSync(new URL("./studio-bg3d-editor-scene-ops-host.ts", import.meta.url), "utf8");
    const effectStart = restore.lastIndexOf("useEffect(() => {");
    expect(effectStart).toBeGreaterThan(0);
    const effect = restore.slice(effectStart);
    const historyStart = sceneOps.indexOf("const commandHistoryRefs = {");
    const historyEnd = sceneOps.indexOf("const addPrimitive", historyStart);
    expect(historyStart).toBeGreaterThan(0); expect(historyEnd).toBeGreaterThan(historyStart);
    const history = sceneOps.slice(historyStart, historyEnd);

    expect(restore).toContain('import { scheduleStudioBg3dSceneHistoryCheckpoint } from "./studio-bg3d-scene-history-checkpoint"');
    expect(effect).toContain("refs: commandHistoryRefs, scene: { primitives, customModels, document: sceneBaseDocument }");
    expect(effect).toContain(
      "[customModels, isBatchRenderingShots, isCapturing, isRestoringScene, isTransforming, primitives, sceneBaseDocument]"
    );
    expect(effect).toContain("if (isRestoringScene || isBatchRenderingShots || isCapturing || isTransforming) return;");
    expect(effect).toContain("return scheduleStudioBg3dSceneHistoryCheckpoint({");
    expect(effect).toContain("isBlocked: () => captureInFlightRef.current || Boolean(cameraLensGestureBeforeViewRef.current) || Boolean(h.ltGradeDocumentGestureRef?.current)");
    expect(checkpoint).toContain("if (input.isBlocked()) return;");
    expect(checkpoint).toContain("input.onCommit(commitStudioBg3dDebouncedHistory(input.refs");
    expect(checkpoint).toContain("return () => clearTimeout(timer)");
    // Undo and redo now share one atomic canonical-state owner, not independent setters.
    expect(history).toContain('const doUndo = () => applyCommandHistoryStep("undo")');
    expect(history).toContain('const doRedo = () => applyCommandHistoryStep("redo")');
    expect(history).toContain("stepUnifiedStudio3dHistory(commandHistoryRefs, grade, direction)");
    expect(history).toMatch(
      /replaceCanonicalDocumentState\(\{\s*primitives: nextPrimitives,\s*customModels: nextCustomModels,\s*document: snap\.document,\s*\}\)/u,
    );
    expect(history).not.toContain("setSceneBaseDocument(snap.document)");
    expect(history).toContain("studioBg3dHistoryDocumentAtView(rawBefore.document, liveView)");
    expect(history).toContain("studioBg3dHistoryDocumentAtView(nextDocument, liveView)");
    expect(history).toContain("applyOrDeferStudioBg3dHistoryCamera(");
    expect(history).toContain("const commandChangesCamera");
    expect(history).not.toContain("setLineArtPreview(snap.document.output.line.enabled)");
    expect(background3dSource).not.toContain("setSkyPresetId");
    expect(background3dSource).not.toContain("setTransparentInsert");
  });

  it("returns insertion rejection so stale, locked, or failed plans keep the modal open", () => {
    const modalStart = studioLazyPanelStackSource.indexOf("<StudioBackground3D");
    const modalEnd = studioLazyPanelStackSource.indexOf("</Suspense>", modalStart);
    const modal = studioLazyPanelStackSource.slice(modalStart, modalEnd);

    expect(modalStart).toBeGreaterThanOrEqual(0);
    expect(modalEnd).toBeGreaterThan(modalStart);
    expect(studioPageSource).toContain("insertBg3dResult: (result) => {");
    expect(studioPageSource).toContain("return applyStudioBg3dInsertResult({");
    expect(modal).toContain("onInsert={insertBg3dResult}");

    const handleStart = background3dSource.indexOf(studioBg3dInsertSignature);
    const handleEnd = background3dSource.indexOf("// 선택된 것이 도형", handleStart);
    const handleInsert = background3dSource.slice(handleStart, handleEnd);
    const checkDestination = handleInsert.indexOf("if (copy && (h.cutCopy !== copy");
    const publish = handleInsert.indexOf("const accepted = await onInsert({");
    expect(checkDestination).toBeGreaterThan(handleInsert.indexOf('insertPhase = "commit"'));
    expect(publish).toBeGreaterThan(checkDestination);
    expect(handleInsert.indexOf("...(copy ? { cutCopy: copy } : {})")).toBeGreaterThan(publish);
    expect(handleInsert).toContain("if (accepted === false)");
    expect(handleInsert).toContain("편집 문서가 변경되었거나 현재 페이지에 삽입할 수 없어요.");
  });
});
