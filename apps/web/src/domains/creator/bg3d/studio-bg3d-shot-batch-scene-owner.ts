import { flushSync } from "react-dom";
import { applyStudioBg3dViewportAfterTransition, type BgViewportApi } from "./studio-bg3d-camera-application";
import { studioBg3dModalOperationCoordinator, type StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import type { CaptureState } from "./StudioBackground3DTypes";
import type { RefObject } from "react";

export type StudioBg3dShotBatchViewChange = "viewport-changed" | "camera-changed" | "projection-changed";

export interface StudioBg3dShotBatchSceneOwnerPorts {
  readonly physicsRuntimeSourceRef: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly modalAssetSessionRef: RefObject<StudioBg3dModalSession | null>;
  readonly componentActiveRef: RefObject<boolean>;
  readonly captureInFlightRef: RefObject<boolean>;
  readonly shotBatchAbortRef: RefObject<AbortController | null>;
  readonly shotBatchAuthorizationEpochRef: RefObject<number>;
  readonly viewportApiRef: RefObject<BgViewportApi | null>;
  readonly captureRef: { readonly current: { readonly camera?: CaptureState["camera"] } };
  readonly pendingInitialCameraRef: RefObject<StudioBg3dCameraSettings | null>;
  readonly onShotBatchViewChange?: (reason: StudioBg3dShotBatchViewChange) => void;
}

function staleBatch(): Error {
  return Object.assign(new Error("장면이나 편집 세션이 바뀌어 이전 컷 배치 결과를 게시하지 않았어요."), { name: "AbortError" });
}

/** 정본 snapshot과 실제 controller/session을 함께 소유한 배치만 쓰기·복원을 수행한다. */
export function createStudioBg3dShotBatchSceneOwner(
  ports: StudioBg3dShotBatchSceneOwnerPorts,
  controller: AbortController,
  authorizationEpoch: number,
) {
  const session = ports.modalAssetSessionRef.current;
  if (!session || !ports.componentActiveRef.current || !studioBg3dModalOperationCoordinator.isCurrent(session)) return null;
  let ownedScene = ports.physicsRuntimeSourceRef.current;
  const readView = () => {
    const api = ports.viewportApiRef.current, camera = ports.captureRef.current.camera;
    return { api, camera, key: JSON.stringify(api?.readView()),
      projection: camera ? JSON.stringify(camera.projectionMatrix.elements) : null };
  };
  let ownedView: ReturnType<typeof readView> | null = readView();
  const ownsControls = () => ports.modalAssetSessionRef.current === session
    && studioBg3dModalOperationCoordinator.isCurrent(session) && ports.shotBatchAbortRef.current === controller;
  const ownsScene = () => ownsControls() && ports.componentActiveRef.current
    && ports.shotBatchAuthorizationEpochRef.current === authorizationEpoch
    && ports.physicsRuntimeSourceRef.current === ownedScene;
  let interruption: StudioBg3dShotBatchViewChange | null = null;
  const viewChange = (): StudioBg3dShotBatchViewChange | null => {
    if (!ownedView) return null;
    const current = readView();
    if (current.api !== ownedView.api) return "viewport-changed";
    if (current.camera !== ownedView.camera || current.key !== ownedView.key) return "camera-changed";
    return current.projection !== ownedView.projection ? "projection-changed" : null;
  };
  const isCurrent = () => {
    if (!ownsScene()) return false;
    const change = viewChange();
    if (change) interruption ??= change;
    return !change;
  };
  const assertCurrent = () => { if (controller.signal.aborted || !isCurrent()) throw staleBatch(); };
  const assertSceneCurrent = () => { if (controller.signal.aborted || !ownsScene()) throw staleBatch(); };
  const rememberView = (api: BgViewportApi) => {
    assertSceneCurrent();
    if (ports.viewportApiRef.current !== api) {
      interruption ??= "viewport-changed";
      throw staleBatch();
    }
    ownedView = readView();
  };
  return {
    isCurrent, assertCurrent, assertSceneCurrent,
    isSceneCurrent: ownsScene,
    /** 취소는 정상 복원을 요구한다. signal과 별개로 물리적인 제어권을 확인한다. */
    ownsControls,
    beginViewTransition() { assertCurrent(); ownedView = null; },
    rememberView,
    applyScene(write: () => void) {
      assertCurrent();
      // 정본 setter는 live ref를 동기 갱신한다. React layout effect가 실행되기 전에
      // 이 배치가 쓴 마지막 snapshot만 채택해, 이후 들어온 외부 장면을 소유하지 않는다.
      try { write(); } finally { ownedScene = ports.physicsRuntimeSourceRef.current; ownedView = null; }
    },
    async restore(input: {
      readonly writeScene: () => void;
      readonly view: StudioBg3dCameraSettings;
      readonly waitForPaintFrame: () => Promise<void>;
    }): Promise<boolean> {
      if (!isCurrent()) return false;
      const previousApi = ports.viewportApiRef.current;
      const projectionChanged = (previousApi?.readView().projection ?? "perspective") !== (input.view.projection ?? "perspective");
      let failed = false;
      try {
        flushSync(() => {
          try { input.writeScene(); } finally { ownedScene = ports.physicsRuntimeSourceRef.current; ownedView = null; }
        });
        const restored = await applyStudioBg3dViewportAfterTransition({
          view: input.view, previousApi, requireReplacement: projectionChanged,
          readApi: () => ports.viewportApiRef.current, isActive: ownsScene,
          waitForPaintFrame: input.waitForPaintFrame, timeoutMs: 5_000,
        });
        if (!restored) failed = true;
        else if (ownsScene()) ownedView = readView();
      } catch { failed = true; }
      // 복원 중 새 initialScene이 적용돼도 늦은 pending camera가 새 구도를 덮지 않는다.
      if (!ownsScene()) return false;
      ports.pendingInitialCameraRef.current = failed ? input.view : null;
      return failed;
    },
    releaseControls(publish: (ownsScene: boolean) => void) {
      if (!ownsControls()) return;
      const canPublish = ownsScene() && viewChange() === null;
      ports.captureInFlightRef.current = false;
      if (ports.componentActiveRef.current) publish(canPublish);
      // 표시를 정리하는 동안에도 원고나 작업자가 바뀔 수 있어 마지막에 다시 확인한다.
      if (interruption && !controller.signal.aborted && ownsScene()) ports.onShotBatchViewChange?.(interruption);
      if (ports.shotBatchAbortRef.current === controller) ports.shotBatchAbortRef.current = null;
    },
  };
}
