"use no memo";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import type { StudioBg3dBabylonDiagnosticBackend, StudioBg3dRuntimeAdapter, StudioWebXrMode } from "./studio-bg3d-editor-runtime-bindings";

function withCloneIds(previous: Set<string>, ids: readonly string[], include: boolean): Set<string> {
  let next = previous;
  for (const id of ids) {
    if (next.has(id) === include) continue;
    if (next === previous) next = new Set(previous);
    if (include) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** 복제본 교체와 재질 준비가 같은 상태를 알려도 값이 바뀐 집합만 갱신한다. */
export function createStudioBg3dCloneStatusUpdater(
  { setReadyCloneIds, setFailedCloneIds }: Pick<StudioBg3dEditorHostBag, "setReadyCloneIds" | "setFailedCloneIds">,
): StudioBg3dEditorHostBag["updateModelCloneStatuses"] {
  return (ids, status) => {
    setReadyCloneIds(previous => withCloneIds(previous, ids, status === "ready"));
    setFailedCloneIds(previous => withCloneIds(previous, ids, status === "failed"));
  };
}

export function attachStudioBg3dEditorMiscHost(h: StudioBg3dEditorHostBag) {
  const {
    flushSync, STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION, STUDIO_BG3D_BEAUTY_RGBA8_PROFILE,
    STUDIO_BG3D_DEPTH_FLOAT32_PROFILE, STUDIO_BG3D_NORMAL_PROFILE, STUDIO_BG3D_STABLE_ID_PROFILE,
    normalizeStudioBg3dArtifactCaptureResultV2, planStudioBg3dImmersiveStage,
    studioBg3dImmersiveStageFailureMessage, isStudioBg3dPhysicsTransientPhase, createStudioBg3dRuntimeSnapshot,
    createStudioBg3dBabylonDiagnosticDocument, hasStudioBg3dBabylonDiagnosticBeautyVariation,
    hasStudioBg3dBabylonDiagnosticDepthVariation, hasStudioBg3dBabylonDiagnosticNormalVariation,
    hasStudioBg3dBabylonDiagnosticStableIds, studioBg3dBabylonDiagnosticErrorMessage,
    loadStudioBg3dBabylonSpecialistEntry, setSelectedIds, setIsQuadView, webXrControllerRef,
    webXrRestoreCameraRef, error, setError, setActivePanelTab, babylonDiagnosticAbortRef,
    babylonDiagnosticGenerationRef, setFailedCloneIds, setReadyCloneIds, pendingInitialCameraRef,
    componentActiveRef, captureInFlightRef, destructiveMutationGuardRef, physicsPhaseRef,
    readCurrentCanonicalSceneForShot, immersiveTransitionActive, shadowSceneBounds, webXrDisabledReason,
    setSelectedSharedCharacterElementId, setBabylonDiagnosticState, setImmersiveStagePlan,
  } = readStudioBg3dEditorBindings(R, h);

  const runBabylonDiagnostic = async (
    backend: StudioBg3dBabylonDiagnosticBackend,
  ): Promise<void> => {
    const generation = babylonDiagnosticGenerationRef.current + 1;
    babylonDiagnosticGenerationRef.current = generation;
    babylonDiagnosticAbortRef.current?.abort();
    const controller = new AbortController();
    babylonDiagnosticAbortRef.current = controller;
    setBabylonDiagnosticState({ status: "loading", backend });

    let runtime: StudioBg3dRuntimeAdapter | null = null;
    const startedAt = performance.now();
    try {
      const entry = await loadStudioBg3dBabylonSpecialistEntry();
      if (controller.signal.aborted) return;

      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      runtime = entry.createStudioBg3dBabylonSpecialist({
        canvas,
        backend,
        // Diagnostics should report software/headless support truthfully. Real capture retains the
        // runtime's strict hardware-quality default and therefore still fails major caveats closed.
        settings: { failIfMajorPerformanceCaveat: false },
      });
      const snapshot = createStudioBg3dRuntimeSnapshot(
        createStudioBg3dBabylonDiagnosticDocument(),
        new Map(),
      );
      const diagnosticId = `babylon-diagnostic-${backend}-${Date.now()}-${generation}`;
      const metricsResult = await runtime.runIsolated({
        id: `${diagnosticId}-metrics`,
        snapshot,
        request: { kind: "runtime-metrics" },
        signal: controller.signal,
      });
      if (controller.signal.aborted || generation !== babylonDiagnosticGenerationRef.current) {
        return;
      }
      if (
        metricsResult.kind !== "metrics" ||
        metricsResult.values.backend !== backend ||
        metricsResult.values.engine !== "babylon" ||
        metricsResult.values.initialized !== true
      ) {
        throw new Error("Unexpected Babylon diagnostic receipt.");
      }
      const captureResult = await runtime.runIsolated({
        id: `${diagnosticId}-beauty-depth-normal-stable-id`,
        snapshot,
        request: {
          kind: "artifact-capture-v2",
          version: STUDIO_BG3D_ARTIFACT_CAPTURE_VERSION,
          width: 64,
          height: 64,
          artifacts: [
            { kind: "beauty", profile: STUDIO_BG3D_BEAUTY_RGBA8_PROFILE },
            { kind: "depth", profile: STUDIO_BG3D_DEPTH_FLOAT32_PROFILE },
            { kind: "normal", profile: STUDIO_BG3D_NORMAL_PROFILE },
            { kind: "object-id", profile: STUDIO_BG3D_STABLE_ID_PROFILE },
            { kind: "material-id", profile: STUDIO_BG3D_STABLE_ID_PROFILE },
          ],
        },
        signal: controller.signal,
      });
      const normalizedCapture = normalizeStudioBg3dArtifactCaptureResultV2(captureResult);
      const beauty = normalizedCapture?.artifacts.find((artifact) =>
        artifact.kind === "beauty"
      );
      const depth = normalizedCapture?.artifacts.find((artifact) =>
        artifact.kind === "depth"
      );
      const normal = normalizedCapture?.artifacts.find((artifact) =>
        artifact.kind === "normal"
      );
      const objectId = normalizedCapture?.artifacts.find((artifact) =>
        artifact.kind === "object-id"
      );
      const materialId = normalizedCapture?.artifacts.find((artifact) =>
        artifact.kind === "material-id"
      );
      if (
        !normalizedCapture ||
        normalizedCapture.width !== 64 ||
        normalizedCapture.height !== 64 ||
        !beauty ||
        beauty.data.byteLength !== 64 * 64 * 4 ||
        !depth ||
        depth.data.length !== 64 * 64 ||
        !normal ||
        normal.data.length !== 64 * 64 * 2 ||
        !objectId ||
        objectId.data.length !== 64 * 64 ||
        !materialId ||
        materialId.data.length !== 64 * 64 ||
        !hasStudioBg3dBabylonDiagnosticDepthVariation(depth.data) ||
        !hasStudioBg3dBabylonDiagnosticNormalVariation(normal.data, depth.data) ||
        !hasStudioBg3dBabylonDiagnosticBeautyVariation(beauty.data) ||
        !hasStudioBg3dBabylonDiagnosticStableIds(
          objectId.data,
          objectId.legend,
          "obj/babylon-diagnostic-box",
          "Babylon diagnostic box",
        ) ||
        !hasStudioBg3dBabylonDiagnosticStableIds(
          materialId.data,
          materialId.legend,
          "mat/babylon-diagnostic-box/primitive",
          "Babylon diagnostic box · 기본 재질",
        )
      ) {
        throw new Error(
          "Unexpected Babylon beauty/depth/normal/object/material capture.",
        );
      }
      if (
        !componentActiveRef.current ||
        controller.signal.aborted ||
        generation !== babylonDiagnosticGenerationRef.current
      ) {
        return;
      }
      setBabylonDiagnosticState({
        status: "success",
        backend,
        durationMs: performance.now() - startedAt,
      });
    } catch (diagnosticError) {
      if (!componentActiveRef.current) return;
      if (generation !== babylonDiagnosticGenerationRef.current) return;
      if (controller.signal.aborted) {
        setBabylonDiagnosticState({ status: "idle", backend: null });
        return;
      }
      setBabylonDiagnosticState({
        status: "error",
        backend,
        message: studioBg3dBabylonDiagnosticErrorMessage(backend, diagnosticError),
      });
    } finally {
      try {
        await runtime?.dispose();
      } catch {
        // The diagnostic receipt has already been decided; disposal failure must not affect Three.
      }
      if (babylonDiagnosticAbortRef.current === controller) {
        babylonDiagnosticAbortRef.current = null;
      }
    }
  };
  h.runBabylonDiagnostic = runBabylonDiagnostic;
  const selectSceneEntity = (id: string, isMulti: boolean) => {
    if (captureInFlightRef.current || isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return;
    setSelectedSharedCharacterElementId(null);
    setSelectedIds((previous: ReadonlySet<string>) => {
      if (!isMulti) return new Set([id]);
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  h.selectSceneEntity = selectSceneEntity;
  h.updateModelCloneStatuses = createStudioBg3dCloneStatusUpdater({ setReadyCloneIds, setFailedCloneIds });
  const startStudioBg3dWebXr = (mode: StudioWebXrMode) => {
    const controller = webXrControllerRef.current;
    if (!controller || webXrDisabledReason || immersiveTransitionActive) return;
    if (captureInFlightRef.current || destructiveMutationGuardRef.current.blocksClose) return;
    const currentScene = readCurrentCanonicalSceneForShot();
    if (!currentScene) return;
    const plannedStage = planStudioBg3dImmersiveStage({
      mode,
      sceneBounds: shadowSceneBounds,
      camera: currentScene.camera,
    });
    if (!plannedStage.ok) {
      setError(studioBg3dImmersiveStageFailureMessage(plannedStage.reason));
      return;
    }

    webXrRestoreCameraRef.current = currentScene.camera;
    flushSync(() => {
      setIsQuadView(false);
      setActivePanelTab("view");
      setImmersiveStagePlan(plannedStage);
      setError(null);
    });
    void controller.start(mode).catch(() => {
      if (webXrControllerRef.current !== controller) return;
      const restoreCamera = webXrRestoreCameraRef.current;
      if (restoreCamera) pendingInitialCameraRef.current = restoreCamera;
      webXrRestoreCameraRef.current = null;
      setImmersiveStagePlan(null);
    });
  };
  h.startStudioBg3dWebXr = startStudioBg3dWebXr;
  const endStudioBg3dWebXr = () => {
    void webXrControllerRef.current?.end();
  };
  h.endStudioBg3dWebXr = endStudioBg3dWebXr;
}
