import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent } from "react";

import { bindWorkspaceVideoFrame } from "../virtual-space/studio-workspace-video-frame";
import { registerStudioBg3dCaptureEnvironmentAdapter } from "./studio-bg3d-capture-environment-adapter";
import { acquireStudioBg3dCaptureEnvironmentReceipt } from "./studio-bg3d-capture-environment-receipt";
import { loadStudioBg3dThreeWebglCaptureRuntime } from "./studio-bg3d-editor-derivations";
import {
  getStudioBg3dWebglRecoverySnapshot,
  installStudioBg3dWebglContextRecovery,
  STUDIO_BG3D_WEBGL_RECOVERY_EVENT,
  type StudioBg3dWebglRecoveryNoticeDetail,
  type StudioBg3dWebglRecoverySnapshot,
} from "./studio-bg3d-webgl-context-recovery";

import type { StudioBg3dCaptureAdapter } from "./studio-bg3d-capture-adapter";
import type { CaptureState } from "./StudioBackground3DTypes";
import type { Camera } from "three";

interface RecoverableWebglRenderer {
  readonly domElement: HTMLCanvasElement;
  readonly info?: { reset?: () => void };
  readonly isWebGPURenderer?: boolean;
  readonly renderLists?: { dispose?: () => void };
  resetState?: () => void;
}

function resetRendererAfterContextRestore(
  renderer: RecoverableWebglRenderer,
): void {
  renderer.renderLists?.dispose?.();
  renderer.info?.reset?.();
  renderer.resetState?.();
}

/* ── R3F Canvas 내부에서 렌더러/씬/카메라를 꺼내 캡처용 ref에 흘려보내는 다리.
   VRM 포저의 CaptureBridge와 동일한 패턴 — ref-not-state라 마운트마다 리렌더를 유발하지 않는다. */
export function CaptureBridge({
  onCaptureUpdate,
}: {
  onCaptureUpdate: (state: CaptureState, cleanupAdapter?: StudioBg3dCaptureAdapter | null) => void;
}) {
  const { camera, gl, invalidate, scene } = useThree();
  const updateCapture = useEffectEvent(onCaptureUpdate);
  useEffect(() => bindWorkspaceVideoFrame(gl.domElement, invalidate), [gl, invalidate]);

  useEffect(() => {
    let disposed = false;
    let adapter: StudioBg3dCaptureAdapter | null = null;
    // The interactive backend is chosen per session by the engine-selection policy, so the capture
    // adapter is picked from the renderer that actually owns this canvas rather than assumed.
    const isWebGpuRenderer =
      (gl as unknown as { readonly isWebGPURenderer?: boolean }).isWebGPURenderer === true;
    const loadFactory = isWebGpuRenderer
      ? import("./studio-bg3d-three-webgpu-entry").then((entry) => (camera: Camera) =>
        entry.createStudioBg3dThreeWebGpuCaptureAdapter({
          camera,
          renderer: gl as unknown as Parameters<
            typeof entry.createStudioBg3dThreeWebGpuCaptureAdapter
          >[0]["renderer"],
          scene,
        }))
      : loadStudioBg3dThreeWebglCaptureRuntime().then((runtime) => (camera: Camera) =>
        runtime.createStudioBg3dThreeWebglCaptureAdapter({ camera, renderer: gl, scene }));
    void loadFactory.then((create) => {
      if (disposed) return;
      const assertActive = () => { if (disposed) throw new Error("3D 캡처 환경 소유자가 해제됐어요."); };
      const createFramingAdapter = (view: Camera) => {
        assertActive();
        const created = create(view);
        registerStudioBg3dCaptureEnvironmentAdapter(created, async (options) => {
          assertActive();
          const receipt = await acquireStudioBg3dCaptureEnvironmentReceipt(scene, gl, options);
          assertActive();
          return receipt;
        });
        return created;
      };
      adapter = createFramingAdapter(camera);
      updateCapture({ adapter, camera, createFramingAdapter });
    }).catch(() => {
      if (!disposed) updateCapture({ adapter: null, camera: null });
    });
    return () => {
      disposed = true;
      if (adapter) {
        try { updateCapture({ adapter: null, camera: null }, adapter); }
        finally { adapter.dispose?.(); }
      }
    };
  }, [camera, gl, scene]);

  useEffect(() => {
    const renderer = gl as unknown as RecoverableWebglRenderer;
    if (renderer.isWebGPURenderer === true) return;
    const canvas = renderer.domElement;
    if (!canvas?.addEventListener) return;

    const controller = installStudioBg3dWebglContextRecovery(canvas, {
      invalidate,
      resetRenderer: () => resetRendererAfterContextRestore(renderer),
      onStateChange: (snapshot: StudioBg3dWebglRecoverySnapshot) => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent<StudioBg3dWebglRecoveryNoticeDetail>(
              STUDIO_BG3D_WEBGL_RECOVERY_EVENT,
              { detail: { ...snapshot, owner: canvas, snapshot, retry: () => controller.retry() } },
            ),
          );
        }
      },
    });

    return () => {
      controller.dispose();
      if (getStudioBg3dWebglRecoverySnapshot(canvas) !== null) return;
      window.dispatchEvent(new CustomEvent<StudioBg3dWebglRecoveryNoticeDetail>(
        STUDIO_BG3D_WEBGL_RECOVERY_EVENT,
        { detail: { owner: canvas, snapshot: null, retry: () => false } },
      ));
    };
  }, [gl, invalidate]);

  return null;
}

export type StudioBg3dImmersiveStageSuccess = Extract<
  import("./studio-bg3d-immersive-stage").StudioBg3dImmersiveStagePlan,
  { readonly ok: true }
>;
