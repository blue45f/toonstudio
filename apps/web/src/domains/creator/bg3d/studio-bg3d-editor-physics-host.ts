"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type {
  BgCustomModelInstance,
  BgPanelTab,
  StudioBg3dPhysicsPhase,
  StudioBg3dPhysicsSession,
} from "./studio-bg3d-editor-runtime-bindings";

export function attachStudioBg3dEditorPhysicsHost(h: StudioBg3dEditorHostBag) {
  const {
    createStudioBg3dHistorySnapshot, applyStudioBg3dPhysicsTransforms, createStudioBg3dPhysicsWorld,
    createStudioBg3dPhysicsSessionSourceToken, isStudioBg3dPhysicsSessionSourceCurrent,
    createStudioBg3dPhysicsThreeJob, measureStudioBg3dPhysicsModelLocalBounds, projectStudioBg3dPhysicsSamples,
    sampleStudioBg3dPhysicsTimeline, isStudioBg3dPhysicsTransientPhase, STUDIO_BG3D_PHYSICS_GRAVITY,
    hydrateStudioBg3dDocumentToRuntime, tryAdaptStudioBg3dRuntimeToDocument, primitives, setPrimitives,
    selectedIds, isCapturing, error, setError, activePanelTab, setPhysicsPhase, physicsDurationSeconds,
    physicsGroundEnabled, setPhysicsProgress, setPhysicsCurrentSeconds, setPhysicsError,
    setPhysicsPreviewRevision, customModels, setCustomModels, isRestoringScene, setSceneBaseDocument,
    primitiveObjectsRef, modelRootCacheRef, attachmentByStorageModelIdRef, storageModelIdByAttachmentIdRef,
    componentActiveRef, captureInFlightRef, physicsPhaseRef, physicsAbortRef, physicsAnimationFrameRef,
    physicsGenerationRef, physicsPlaybackStartedAtRef, physicsPlaybackOffsetRef, physicsLastUiUpdateRef,
    physicsLastFrameTimestampRef, latestPhysicsSamplesRef, physicsSessionRef, physicsWorkerSessionRef,
    physicsRuntimeSourceRef, shouldTransferPhysicsFocusRef, commitImmediateHistoryTransition,
    physicsSelectionUnavailableReason, physicsGravityPreset,
  } = readStudioBg3dEditorBindings(R, h);

  const transitionPhysicsPhase = (next: StudioBg3dPhysicsPhase) => {
    physicsPhaseRef.current = next;
    setPhysicsPhase(next);
  };
  h.transitionPhysicsPhase = transitionPhysicsPhase;
  const hideOnTab = (tab: BgPanelTab) => activePanelTab !== tab;

  h.hideOnTab = hideOnTab;
  const cancelPhysicsAnimationFrame = () => {
    if (physicsAnimationFrameRef.current === null) return;
    cancelAnimationFrame(physicsAnimationFrameRef.current);
    physicsAnimationFrameRef.current = null;
  };
  h.cancelPhysicsAnimationFrame = cancelPhysicsAnimationFrame;
  const updatePhysicsProgress = (
    currentSeconds: number,
    durationSeconds: number,
    timestamp: number,
    force = false,
  ) => {
    if (!force && timestamp - physicsLastUiUpdateRef.current < 100) return;
    physicsLastUiUpdateRef.current = timestamp;
    setPhysicsCurrentSeconds(currentSeconds);
    setPhysicsProgress(durationSeconds > 0 ? currentSeconds / durationSeconds : 0);
    setPhysicsPreviewRevision((revision: number) => revision + 1);
  };
  h.updatePhysicsProgress = updatePhysicsProgress;
  const restorePhysicsInitialPose = (session = physicsSessionRef.current) => {
    if (!session || session.initialDynamicSamples.length === 0) return;
    projectStudioBg3dPhysicsSamples(session.initialDynamicSamples, primitiveObjectsRef.current);
    markStudioBg3dShadowMapDirty(h.modelRendererRef?.current);
  };
  h.restorePhysicsInitialPose = restorePhysicsInitialPose;
  const resetPhysicsPreview = (options: { readonly keepError?: boolean } = {}) => {
    physicsGenerationRef.current += 1;
    physicsAbortRef.current?.abort();
    physicsAbortRef.current = null;
    cancelPhysicsAnimationFrame();
    restorePhysicsInitialPose();
    physicsSessionRef.current = null;
    latestPhysicsSamplesRef.current = [];
    physicsPlaybackStartedAtRef.current = 0;
    physicsPlaybackOffsetRef.current = 0;
    physicsLastUiUpdateRef.current = 0;
    physicsLastFrameTimestampRef.current = 0;
    setPhysicsCurrentSeconds(0);
    setPhysicsProgress(0);
    setPhysicsPreviewRevision((revision: number) => revision + 1);
    if (!options.keepError) setPhysicsError(null);
    transitionPhysicsPhase(options.keepError ? "error" : "idle");
  };
  h.resetPhysicsPreview = resetPhysicsPreview;
  const failPhysicsPreview = (message: string) => {
    setPhysicsError(message);
    resetPhysicsPreview({ keepError: true });
  };
  h.failPhysicsPreview = failPhysicsPreview;
  const physicsPlaybackFrame = (timestamp: number) => {
    physicsAnimationFrameRef.current = null;
    if (physicsPhaseRef.current !== "running") return;
    const session = physicsSessionRef.current;
    if (!session) {
      failPhysicsPreview("물리 미리보기 세션을 복원하지 못했어요. 다시 시도해 주세요.");
      return;
    }
    if (physicsPlaybackStartedAtRef.current < 0) physicsPlaybackStartedAtRef.current = timestamp;
    physicsLastFrameTimestampRef.current = timestamp;
    const elapsedSeconds = Math.max(0, (timestamp - physicsPlaybackStartedAtRef.current) / 1_000);
    const currentSeconds = Math.min(
      session.timeline.durationSeconds,
      physicsPlaybackOffsetRef.current + elapsedSeconds,
    );
    const samples = sampleStudioBg3dPhysicsTimeline(session.timeline, currentSeconds);
    if (!samples || !projectStudioBg3dPhysicsSamples(samples, primitiveObjectsRef.current)) {
      failPhysicsPreview("물리 결과를 현재 3D 오브젝트에 안전하게 표시하지 못했어요.");
      return;
    }
    markStudioBg3dShadowMapDirty(h.modelRendererRef?.current);
    latestPhysicsSamplesRef.current = samples;
    updatePhysicsProgress(
      currentSeconds,
      session.timeline.durationSeconds,
      timestamp,
      currentSeconds >= session.timeline.durationSeconds,
    );
    if (currentSeconds >= session.timeline.durationSeconds) {
      physicsPlaybackOffsetRef.current = session.timeline.durationSeconds;
      transitionPhysicsPhase("complete");
      return;
    }
    physicsAnimationFrameRef.current = requestAnimationFrame(physicsPlaybackFrame);
  };
  h.physicsPlaybackFrame = physicsPlaybackFrame;
  const startPhysicsPlayback = (session: StudioBg3dPhysicsSession, offsetSeconds = 0) => {
    cancelPhysicsAnimationFrame();
    const safeOffset = Math.min(session.timeline.durationSeconds, Math.max(0, offsetSeconds));
    physicsPlaybackOffsetRef.current = safeOffset;
    physicsPlaybackStartedAtRef.current = -1;
    physicsLastUiUpdateRef.current = 0;
    transitionPhysicsPhase("running");
    physicsAnimationFrameRef.current = requestAnimationFrame(physicsPlaybackFrame);
  };
  h.startPhysicsPlayback = startPhysicsPlayback;
  const pausePhysicsPreview = () => {
    if (physicsPhaseRef.current !== "running") return;
    const session = physicsSessionRef.current;
    if (!session) return;
    const now = physicsLastFrameTimestampRef.current;
    physicsPlaybackOffsetRef.current = Math.min(
      session.timeline.durationSeconds,
      physicsPlaybackOffsetRef.current +
        Math.max(0, (now - physicsPlaybackStartedAtRef.current) / 1_000),
    );
    cancelPhysicsAnimationFrame();
    updatePhysicsProgress(
      physicsPlaybackOffsetRef.current,
      session.timeline.durationSeconds,
      now,
      true,
    );
    transitionPhysicsPhase("paused");
  };
  h.pausePhysicsPreview = pausePhysicsPreview;
  const resumePhysicsPreview = () => {
    const session = physicsSessionRef.current;
    if (!session || (physicsPhaseRef.current !== "paused" && physicsPhaseRef.current !== "complete")) {
      return;
    }
    const offset = physicsPhaseRef.current === "complete" ? 0 : physicsPlaybackOffsetRef.current;
    if (offset === 0) {
      const initial = sampleStudioBg3dPhysicsTimeline(session.timeline, 0);
      if (!initial || !projectStudioBg3dPhysicsSamples(initial, primitiveObjectsRef.current)) {
        failPhysicsPreview("물리 미리보기의 시작 자세를 복원하지 못했어요.");
        return;
      }
      latestPhysicsSamplesRef.current = initial;
      updatePhysicsProgress(0, session.timeline.durationSeconds, physicsLastFrameTimestampRef.current, true);
    }
    startPhysicsPlayback(session, offset);
  };
  h.resumePhysicsPreview = resumePhysicsPreview;
  const startPhysicsPreview = async () => {
    if (
      captureInFlightRef.current || isCapturing || isRestoringScene ||
      isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)
    ) return;
    if (selectedIds.size === 0 || physicsSelectionUnavailableReason) {
      setPhysicsError(physicsSelectionUnavailableReason ?? "움직일 오브젝트를 먼저 선택하세요.");
      transitionPhysicsPhase("error");
      return;
    }

    const sourceSnapshot = physicsRuntimeSourceRef.current;
    const sourcePrimitives = sourceSnapshot.primitives;
    const sourceCustomModels = sourceSnapshot.customModels;
    const sourceDocument = sourceSnapshot.document;
    const sourceToken = createStudioBg3dPhysicsSessionSourceToken(sourceSnapshot);
    if (!sourceToken) {
      setPhysicsError("현재 장면 상태를 물리 세션과 원자적으로 연결하지 못했어요.");
      transitionPhysicsPhase("error");
      return;
    }

    const adaptation = tryAdaptStudioBg3dRuntimeToDocument({
      primitives: sourcePrimitives,
      customModels: sourceCustomModels,
      attachmentByStorageModelId: attachmentByStorageModelIdRef.current,
      baseDocument: sourceDocument,
    });
    if (!adaptation.ok) {
      setPhysicsError("현재 장면이 안전 예산을 초과해 물리 미리보기를 시작하지 않았어요.");
      transitionPhysicsPhase("error");
      return;
    }
    const adapted = adaptation.value;
    if (
      adapted.diagnostics.length > 0 || adapted.omittedDiagnosticCount > 0 ||
      adapted.counts.droppedPrimitives > 0 || adapted.counts.droppedCustomModels > 0 ||
      adapted.counts.emittedPrimitives !== sourcePrimitives.length ||
      adapted.counts.emittedCustomModels !== sourceCustomModels.length
    ) {
      setPhysicsError("장면 원본을 손실 없이 준비하지 못해 물리 미리보기를 시작하지 않았어요.");
      transitionPhysicsPhase("error");
      return;
    }
    const localWorld = createStudioBg3dPhysicsWorld(adapted.document, selectedIds);
    const modelLocalBoundsByNodeId = new Map<string, NonNullable<ReturnType<typeof measureStudioBg3dPhysicsModelLocalBounds>>>(
      sourceCustomModels.flatMap((model: BgCustomModelInstance) => {
        const cachedRoot = R.readStudioBg3dModelCacheEntry(modelRootCacheRef.current, model.modelId, h.engineRuntime?.plan?.backend)?.root;
        const bounds = cachedRoot
          ? measureStudioBg3dPhysicsModelLocalBounds(cachedRoot)
          : null;
        return bounds ? [[model.id, bounds] as const] : [];
      }),
    );
    const physicsJob = localWorld
      ? createStudioBg3dPhysicsThreeJob(
          adapted.document,
          localWorld,
          modelLocalBoundsByNodeId,
        )
      : null;
    if (!physicsJob) {
      setPhysicsError("선택한 오브젝트의 계층, 잠금, 변형을 물리 장면으로 안전하게 변환하지 못했어요.");
      transitionPhysicsPhase("error");
      return;
    }

    const generation = physicsGenerationRef.current + 1;
    physicsGenerationRef.current = generation;
    physicsAbortRef.current?.abort();
    const abortController = new AbortController();
    physicsAbortRef.current = abortController;
    physicsSessionRef.current = null;
    latestPhysicsSamplesRef.current = [];
    setPhysicsError(null);
    setError(null);
    setPhysicsCurrentSeconds(0);
    setPhysicsProgress(0);
    transitionPhysicsPhase("loading");

    try {
      // Literal import keeps Rapier, its Worker, and WASM outside the 3D editor's initial chunk.
      const {
        createStudioBg3dPhysicsTimelineWorkerSession,
      } = await import("./studio-bg3d-physics-worker-client");
      if (
        abortController.signal.aborted || generation !== physicsGenerationRef.current ||
        !componentActiveRef.current
      ) return;
      const workerSession = physicsWorkerSessionRef.current ??
        createStudioBg3dPhysicsTimelineWorkerSession();
      physicsWorkerSessionRef.current = workerSession;
      const timeline = await workerSession.run({
        world: physicsJob.world,
        initialPoses: physicsJob.initialPoses,
        durationSeconds: physicsDurationSeconds,
        gravity: STUDIO_BG3D_PHYSICS_GRAVITY[physicsGravityPreset as keyof typeof STUDIO_BG3D_PHYSICS_GRAVITY],
        ground: physicsGroundEnabled
          ? { y: 0, friction: 0.75, restitution: 0.08 }
          : null,
      }, {
        signal: abortController.signal,
        timeoutMs: 15_000,
      });
      if (
        abortController.signal.aborted || generation !== physicsGenerationRef.current ||
        !componentActiveRef.current
      ) return;
      if (!isStudioBg3dPhysicsSessionSourceCurrent(
        sourceToken,
        physicsRuntimeSourceRef.current,
      )) {
        failPhysicsPreview("물리 계산 중 장면이 변경되어 오래된 결과를 폐기했어요. 다시 실행해 주세요.");
        return;
      }
      const initialDynamicSamples = sampleStudioBg3dPhysicsTimeline(timeline, 0);
      if (!initialDynamicSamples) {
        throw new Error("invalid-initial-physics-sample");
      }
      const session: StudioBg3dPhysicsSession = Object.freeze({
        document: adapted.document,
        world: physicsJob.world,
        timeline,
        initialDynamicSamples,
        sourceToken,
      });
      physicsSessionRef.current = session;
      latestPhysicsSamplesRef.current = initialDynamicSamples;
      if (!projectStudioBg3dPhysicsSamples(initialDynamicSamples, primitiveObjectsRef.current)) {
        throw new Error("physics-projection-unavailable");
      }
      startPhysicsPlayback(session);
    } catch (caught) {
      if (generation !== physicsGenerationRef.current || abortController.signal.aborted) return;
      console.error("Studio BG3D physics preview failed", caught);
      failPhysicsPreview(
        typeof Worker !== "function"
          ? "이 브라우저는 격리된 물리 Worker를 지원하지 않아요. 최신 브라우저에서 다시 시도해 주세요."
          : "물리 엔진을 준비하거나 계산하지 못했어요. 오브젝트 수를 줄이고 다시 시도해 주세요.",
      );
    } finally {
      if (physicsAbortRef.current === abortController) physicsAbortRef.current = null;
    }
  };
  h.startPhysicsPreview = startPhysicsPreview;
  const handleStartPhysicsPreview = () => {
    shouldTransferPhysicsFocusRef.current = true;
    void startPhysicsPreview();
  };
  h.handleStartPhysicsPreview = handleStartPhysicsPreview;
  const bakePhysicsPreview = () => {
    if (
      physicsPhaseRef.current !== "paused" && physicsPhaseRef.current !== "complete" &&
      physicsPhaseRef.current !== "running"
    ) return;
    const session = physicsSessionRef.current;
    const samples = latestPhysicsSamplesRef.current;
    if (!session || samples.length === 0) return;
    if (!isStudioBg3dPhysicsSessionSourceCurrent(
      session.sourceToken,
      physicsRuntimeSourceRef.current,
    )) {
      failPhysicsPreview("물리 미리보기 시작 뒤 장면이 변경되어 현재 자세를 적용하지 않았어요.");
      return;
    }
    const currentRuntimeSource = physicsRuntimeSourceRef.current;
    cancelPhysicsAnimationFrame();
    transitionPhysicsPhase("baking");
    const bakedDocument = applyStudioBg3dPhysicsTransforms(
      session.document,
      samples,
      session.world,
    );
    const hydrated = bakedDocument
      ? hydrateStudioBg3dDocumentToRuntime({
          document: bakedDocument,
          storageModelIdByAttachmentId: storageModelIdByAttachmentIdRef.current,
        })
      : null;
    if (
      !bakedDocument || !hydrated || !hydrated.ok || hydrated.diagnostics.length > 0 ||
      hydrated.omittedDiagnosticCount > 0 ||
      hydrated.counts.droppedPrimitives > 0 || hydrated.counts.droppedCustomModels > 0 ||
      hydrated.primitives.length !== currentRuntimeSource.primitives.length ||
      hydrated.customModels.length !== currentRuntimeSource.customModels.length
    ) {
      failPhysicsPreview("현재 물리 자세를 장면 문서에 손실 없이 적용하지 못했어요.");
      return;
    }
    physicsGenerationRef.current += 1;
    physicsSessionRef.current = null;
    latestPhysicsSamplesRef.current = [];
    physicsPlaybackOffsetRef.current = 0;
    commitImmediateHistoryTransition(
      hydrated.primitives,
      hydrated.customModels,
      bakedDocument,
      createStudioBg3dHistorySnapshot(currentRuntimeSource),
    );
    setPrimitives(hydrated.primitives);
    setCustomModels(hydrated.customModels);
    setSceneBaseDocument(bakedDocument);
    setPhysicsCurrentSeconds(0);
    setPhysicsProgress(0);
    setPhysicsError(null);
    setPhysicsPreviewRevision((revision: number) => revision + 1);
    transitionPhysicsPhase("idle");
  };
  h.bakePhysicsPreview = bakePhysicsPreview;
}
