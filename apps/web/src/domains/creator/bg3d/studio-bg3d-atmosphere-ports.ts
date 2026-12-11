import type { StudioBg3dOutputStyleHost } from "./studio-bg3d-output-style-ports";
import type { StudioBg3dCameraSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { applyStudioBg3dAtmosphere, type StudioBg3dAtmosphereCommand } from "./studio-bg3d-atmosphere-command";
import type { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import { readStudioBg3dViewportMutationRevision } from "./studio-bg3d-viewport-mutation";

export interface StudioBg3dAtmosphereHost extends StudioBg3dOutputStyleHost {
  readonly physicsRuntimeSourceRef?: { readonly current: object };
  readonly modalAssetSessionRef?: { readonly current: unknown };
  readonly captureInFlightRef?: { readonly current: boolean };
  readonly cameraLensGestureBeforeViewRef?: { readonly current: unknown };
  readonly viewportApiRef?: { readonly current: BgViewportApi | null };
  readonly cameraNavigation?: { readonly controller: Pick<StudioBg3dCameraNavigationController, "isSettledView"> };
  readonly dollyZoom?: { readonly isActive: () => boolean };
  readonly isRestoringScene?: boolean;
  readonly isCapturing?: boolean;
  readonly isBatchRenderingShots?: boolean;
  readonly physicsInteractionLocked?: boolean;
  readonly isTransforming?: boolean;
  readonly placementActive?: boolean;
  readonly isUploadingModel?: boolean;
  readonly hasPendingClone?: boolean;
  readonly applyingTemplateId?: string | null;
}

export type StudioBg3dAtmosphereBlockReason = "unavailable" | "invalid-document" | "busy" | "camera-preview";
export type StudioBg3dAtmosphereResult = { readonly ok: true; readonly changed: boolean } | {
  readonly ok: false;
  readonly reason: StudioBg3dAtmosphereBlockReason | "scene-changed" | "invalid-command" | "commit-rejected";
};
export interface StudioBg3dAtmospherePorts {
  readonly available: boolean;
  readonly blockedReason: StudioBg3dAtmosphereBlockReason | null;
  readonly document: StudioBg3dSceneDocument | null;
  readonly revision: object | null;
  readonly session: unknown;
  readonly camera: { readonly api: BgViewportApi | null; readonly revision: number | undefined; readonly readback: string | null };
  readonly apply: (command: StudioBg3dAtmosphereCommand) => StudioBg3dAtmosphereResult;
}

function camerasMatchReadback(left: StudioBg3dCameraSettings, right: StudioBg3dCameraSettings): boolean {
  return sameStudioBg3dNavigationView(left, right, 1e-8);
}

function blockedReason(host: StudioBg3dAtmosphereHost): StudioBg3dAtmosphereBlockReason | null {
  if (host.open !== true || !host.sceneBaseDocument || !host.readCurrentCanonicalSceneForShot
    || !host.commitAppliedShot || !host.cameraLensInteractionLocked || !host.physicsRuntimeSourceRef
    || host.modalAssetSessionRef?.current == null || !host.captureInFlightRef || !host.viewportApiRef?.current) return "unavailable";
  if (!serializeStudioBg3dSceneDocument(host.sceneBaseDocument)) return "invalid-document";
  if (host.captureInFlightRef.current || host.cameraLensInteractionLocked()
    || host.isRestoringScene || host.isCapturing || host.isBatchRenderingShots || host.physicsInteractionLocked
    || host.isTransforming || host.placementActive || host.isUploadingModel || host.hasPendingClone || host.applyingTemplateId
    || (host.webXrSessionState && host.webXrSessionState.status !== "idle")) return "busy";
  const camera = host.viewportApiRef.current.readView();
  const navigation = host.cameraNavigation?.controller;
  if (host.cameraLensGestureBeforeViewRef?.current || host.dollyZoom?.isActive()) return "camera-preview";
  // 일반 Orbit은 구도를 탐색 이력에만 저장한다. 제스처와 감속이 끝난 실시간 구도도 허용한다.
  const settled = navigation
    ? navigation.isSettledView(camera, host.sceneBaseDocument.activeShotId ?? null)
    : camerasMatchReadback(camera, host.sceneBaseDocument.camera);
  if (!settled) return "camera-preview";
  return null;
}

/** 안내 문구가 아니라 기존 편집 명령으로 저장한다. 오래된 UI는 새 문서나 세션에 쓰지 못한다. */
export function createStudioBg3dAtmospherePorts(host: StudioBg3dAtmosphereHost): StudioBg3dAtmospherePorts {
  const document = host.sceneBaseDocument;
  const sourceRef = host.physicsRuntimeSourceRef, revision = sourceRef?.current;
  const sessionRef = host.modalAssetSessionRef, session = sessionRef?.current;
  const viewportRef = host.viewportApiRef, api = viewportRef?.current ?? null;
  const navigation = host.cameraNavigation?.controller, view = api?.readView();
  const camera = { api, revision: readStudioBg3dViewportMutationRevision(api),
    readback: view ? JSON.stringify(view) : null };
  const reason = blockedReason(host);
  const owns = () => document === host.sceneBaseDocument && sourceRef === host.physicsRuntimeSourceRef
    && revision === sourceRef?.current && sessionRef === host.modalAssetSessionRef && session === sessionRef?.current;
  const ownsCamera = () => viewportRef === host.viewportApiRef && api === viewportRef?.current && navigation === host.cameraNavigation?.controller
    && camera.revision === readStudioBg3dViewportMutationRevision(api)
    && camera.readback === (api ? JSON.stringify(api.readView()) : null);
  return {
    available: reason === null, blockedReason: reason,
    document: document && serializeStudioBg3dSceneDocument(document) ? document : null,
    revision: revision ?? null, session, camera,
    apply: (command) => {
      if (!owns()) return { ok: false, reason: "scene-changed" };
      const currentReason = blockedReason(host);
      if (currentReason) return { ok: false, reason: currentReason };
      if (!ownsCamera()) return { ok: false, reason: "camera-preview" };
      const before = host.readCurrentCanonicalSceneForShot?.();
      if (!before || !document || !serializeStudioBg3dSceneDocument(before)) return { ok: false, reason: "invalid-document" };
      if (!owns()) return { ok: false, reason: "scene-changed" };
      if (before.activeShotId !== document.activeShotId) return { ok: false, reason: "scene-changed" };
      if (!ownsCamera() || !view || !camerasMatchReadback(before.camera, view)) return { ok: false, reason: "camera-preview" };
      // 기존 문서와 미세 오차만 있으면 원래 값을 유지하고, 이동했다면 변경 전후 모두 같은 확정 구도를 쓴다.
      const current = camerasMatchReadback(before.camera, document.camera) ? { ...before, camera: document.camera } : before;
      const after = applyStudioBg3dAtmosphere(current, command);
      if (!after) return { ok: false, reason: "invalid-command" };
      if (serializeStudioBg3dSceneDocument(after) === serializeStudioBg3dSceneDocument(current)) {
        return { ok: true, changed: false };
      }
      if (!owns()) return { ok: false, reason: "scene-changed" };
      const finalReason = blockedReason(host);
      if (finalReason) return { ok: false, reason: finalReason };
      if (!ownsCamera()) return { ok: false, reason: "camera-preview" };
      return host.commitAppliedShot?.(current, after, { preserveEditingState: true }) === true
        ? { ok: true, changed: true } : { ok: false, reason: "commit-rejected" };
    },
  };
}
