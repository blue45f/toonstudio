/**
 * @fileoverview R3F helper components extracted from StudioVrmPoser.tsx.
 * Contains ViewportController, CameraDirector, StudioVrmMannequinMaterial,
 * StudioVrmTexturePaintInvalidateBridge, and StudioVrmViewportReadyFrame.
 */

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";


import {
  applyVrmCustomColors,
  applyVrmMaterialFx,
  scrubVrmMannequinColorCaches,
  type VrmMaterialFx,
} from "./studio-vrm-poser-utils";
import {
  restorePerspectiveCamera,
  pauseStudioVrmCaptureOrbit,
  type OrbitLike,
  type CaptureState,
  type StudioVrmCutCamera,
  type StudioVrmCameraRestoreOptions,
  type ViewportApi,
} from "./StudioVrmPoserTypes";

import { bindStudioVrmCameraTransfer } from "./studio-vrm-camera-transfer";
import { createStudioVrmDetailCamera } from "./studio-vrm-detail-camera";

import type { StudioVrmCameraSettings } from "./studio-vrm-scene-document";
import type { VRM } from "@pixiv/three-vrm";

export { CameraDirector } from "./StudioVrmCameraDirector";

// ── ViewportController ──────────────────────────────────────────────

// Canvas 내부에서 OrbitControls/카메라를 잡아 줌 등 명령형 동작을 패널 오버레이로 노출.
export function ViewportController({ onReady, vrm, presetId, resetNonce, cutCameraRef }: {
  onReady: (api: ViewportApi | null, previous?: ViewportApi) => void;
  vrm: VRM | null;
  presetId: string;
  resetNonce: number;
  cutCameraRef: { current: StudioVrmCutCamera | null };
}) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as OrbitLike;
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const detailView = createStudioVrmDetailCamera(camera, controls, vrm, invalidate);
    const framing = bindStudioVrmCameraTransfer(cutCameraRef, vrm, presetId, resetNonce, camera, controls, detailView.readFrame, invalidate);
    const api: ViewportApi = {
      detailView,
      framing,
      pauseOrbit: () => pauseStudioVrmCaptureOrbit(controls),
      zoomBy: (factor: number) => {
        const target = controls?.target ?? new THREE.Vector3(0, 1, 0);
        const offset = camera.position.clone().sub(target);
        const min = controls?.minDistance ?? 1.3;
        const max = controls?.maxDistance ?? 5.2;
        const dist = THREE.MathUtils.clamp(offset.length() * factor, min, max);
        offset.setLength(dist);
        camera.position.copy(target).add(offset);
        camera.updateMatrixWorld();
        controls?.update?.();
        invalidate();
      },
      // 궤도 중심이 없거나 첫 자동 맞춤 전이면 삽입·공유가 초기 카메라를 원고로 확정하지 않게 한다.
      readCamera: () => controls?.target && (!framing || framing.ready()) ? detailView.readCamera() : null,
      restoreCamera: (settings: StudioVrmCameraSettings, options?: StudioVrmCameraRestoreOptions) => {
        detailView.restore();
        restorePerspectiveCamera(camera, controls, settings, invalidate, options);
      },
    };
    const shot = cutCameraRef.current;
    if (shot && shot.vrm === vrm) {
      if (presetId !== "custom") {
        cutCameraRef.current = null;
      } else if (controls?.target && camera instanceof THREE.PerspectiveCamera) {
        const settings = shot.read?.() ?? shot.settings;
        const distance = Math.hypot(...settings.position.map((value, i) => value - settings.target[i]));
        if (controls.minDistance !== undefined) controls.minDistance = Math.min(controls.minDistance, distance);
        if (controls.maxDistance !== undefined) controls.maxDistance = Math.max(controls.maxDistance, distance);
        api.restoreCamera(settings);
        shot.read = api.readCamera;
      }
    }
    onReady(api);
    return () => {
      framing?.release();
      detailView.dispose();
      if (shot && cutCameraRef.current === shot && shot.read === api.readCamera) {
        shot.settings = api.readCamera() ?? shot.settings;
        delete shot.read;
      }
      onReady(null, api);
    };
  }, [camera, controls, invalidate, onReady, vrm, presetId, resetNonce, cutCameraRef]);

  return null;
}

// ── MannequinMaterial types ─────────────────────────────────────────

type MannequinMaterial = THREE.Material & {
  color?: THREE.Color;
  emissive?: THREE.Color;
  emissiveIntensity?: number;
  map?: THREE.Texture | null;
  metalness?: number;
  roughness?: number;
  envMapIntensity?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: THREE.Color;
  specularIntensity?: number;
};

type MannequinMaterialSnapshot = {
  material: MannequinMaterial;
  color: THREE.Color | null;
  emissive: THREE.Color | null;
  emissiveIntensity: number | undefined;
  map: THREE.Texture | null | undefined;
  metalness: number | undefined;
  roughness: number | undefined;
  envMapIntensity: number | undefined;
  clearcoat: number | undefined;
  clearcoatRoughness: number | undefined;
  sheen: number | undefined;
  sheenRoughness: number | undefined;
  sheenColor: THREE.Color | null;
  specularIntensity: number | undefined;
};

// ── StudioVrmMannequinMaterial ──────────────────────────────────────

export function StudioVrmMannequinMaterial({
  vrm,
  enabled,
  customColors,
  materialFx,
}: {
  vrm: VRM;
  enabled: boolean;
  customColors: Record<string, string>;
  materialFx: VrmMaterialFx;
}) {
  const snapshotsRef = useRef<MannequinMaterialSnapshot[]>([]);
  const invalidate = useThree((state) => state.invalidate);

  const enforce = () => {
    for (const { material } of snapshotsRef.current) {
      material.userData.__vrmMannequinActive = true;
      material.color?.set("#c8c0b2");
      material.emissive?.set("#000000");
      if (material.emissiveIntensity !== undefined) material.emissiveIntensity = 0;
      if (material.map !== undefined) material.map = null;
      if (material.metalness !== undefined) material.metalness = 0;
      if (material.roughness !== undefined) material.roughness = 0.7;
      if (material.envMapIntensity !== undefined) material.envMapIntensity = 0.55;
      if (material.clearcoat !== undefined) material.clearcoat = 0.06;
      if (material.clearcoatRoughness !== undefined) material.clearcoatRoughness = 0.65;
      if (material.sheen !== undefined) material.sheen = 0.08;
      if (material.sheenRoughness !== undefined) material.sheenRoughness = 0.9;
      material.sheenColor?.set("#fff2df");
      if (material.specularIntensity !== undefined) material.specularIntensity = 0.28;
    }
  };

  useEffect(() => {
    const restore = () => {
      for (const snapshot of snapshotsRef.current) {
        snapshot.material.userData.__vrmMannequinActive = false;
        if (snapshot.color && snapshot.material.color) snapshot.material.color.copy(snapshot.color);
        if (snapshot.emissive && snapshot.material.emissive) snapshot.material.emissive.copy(snapshot.emissive);
        if (snapshot.emissiveIntensity !== undefined) snapshot.material.emissiveIntensity = snapshot.emissiveIntensity;
        if (snapshot.map !== undefined) snapshot.material.map = snapshot.map;
        if (snapshot.metalness !== undefined) snapshot.material.metalness = snapshot.metalness;
        if (snapshot.roughness !== undefined) snapshot.material.roughness = snapshot.roughness;
        if (snapshot.envMapIntensity !== undefined) snapshot.material.envMapIntensity = snapshot.envMapIntensity;
        if (snapshot.clearcoat !== undefined) snapshot.material.clearcoat = snapshot.clearcoat;
        if (snapshot.clearcoatRoughness !== undefined) snapshot.material.clearcoatRoughness = snapshot.clearcoatRoughness;
        if (snapshot.sheen !== undefined) snapshot.material.sheen = snapshot.sheen;
        if (snapshot.sheenRoughness !== undefined) snapshot.material.sheenRoughness = snapshot.sheenRoughness;
        if (snapshot.sheenColor && snapshot.material.sheenColor) snapshot.material.sheenColor.copy(snapshot.sheenColor);
        if (snapshot.specularIntensity !== undefined) snapshot.material.specularIntensity = snapshot.specularIntensity;
        snapshot.material.needsUpdate = true;
      }
      snapshotsRef.current = [];
      // Drop any custom-color originals that accidentally captured clay/near-black during paint.
      scrubVrmMannequinColorCaches(vrm);
    };

    restore();
    if (!enabled) {
      applyVrmCustomColors(vrm, customColors);
      applyVrmMaterialFx(vrm, materialFx);
      // The static poser uses frameloop="demand". Restoring materials mutates Three objects
      // imperatively, so React has no host prop change from which to schedule the color frame.
      invalidate();
      return;
    }
    const seen = new Set<THREE.Material>();
    vrm.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const rawMaterial of materials) {
        if (!rawMaterial || seen.has(rawMaterial)) continue;
        seen.add(rawMaterial);
        const material = rawMaterial as MannequinMaterial;
        snapshotsRef.current.push({
          material,
          color: material.color?.clone() ?? null,
          emissive: material.emissive?.clone() ?? null,
          emissiveIntensity: material.emissiveIntensity,
          map: material.map,
          metalness: material.metalness,
          roughness: material.roughness,
          envMapIntensity: material.envMapIntensity,
          clearcoat: material.clearcoat,
          clearcoatRoughness: material.clearcoatRoughness,
          sheen: material.sheen,
          sheenRoughness: material.sheenRoughness,
          sheenColor: material.sheenColor?.clone() ?? null,
          specularIntensity: material.specularIntensity,
        });
        material.userData.__vrmMannequinActive = true;
        material.needsUpdate = true;
      }
    });
    // Schedule the first clay frame even while the poser is otherwise static.
    invalidate();
    return () => {
      restore();
      applyVrmCustomColors(vrm, customColors);
      applyVrmMaterialFx(vrm, materialFx);
      // Without this frame the Canvas keeps presenting the last gray framebuffer until the
      // camera or another animation happens to invalidate it.
      invalidate();
    };
  }, [customColors, enabled, invalidate, materialFx, vrm]);

  useFrame(() => {
    if (enabled) enforce();
  });

  return null;
}

// ── StudioVrmTexturePaintInvalidateBridge ────────────────────────────

export function StudioVrmTexturePaintInvalidateBridge({
  onReady,
}: {
  readonly onReady: (invalidate: (() => void) | null, renderer: THREE.WebGLRenderer | null) => void;
}) {
  const renderer = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const requestFrame = () => invalidate();
    onReady(requestFrame, renderer);
    return () => onReady(null, null);
  }, [invalidate, renderer, onReady]);

  return null;
}

// ── StudioVrmViewportReadyFrame ─────────────────────────────────────

export function StudioVrmViewportReadyFrame({
  revision,
}: {
  readonly revision: string;
}) {
  const invalidate = useThree((state) => state.invalidate);

  useLayoutEffect(() => {
    invalidate();
    let settledFrame: number | null = null;
    const layoutFrame = requestAnimationFrame(() => {
      invalidate();
      settledFrame = requestAnimationFrame(() => invalidate());
    });
    return () => {
      cancelAnimationFrame(layoutFrame);
      if (settledFrame !== null) cancelAnimationFrame(settledFrame);
    };
  }, [invalidate, revision]);

  return null;
}

// ── CaptureBridge ───────────────────────────────────────────────

export function CaptureBridge({
  onCaptureUpdate,
  onContextLostChange,
}: {
  onCaptureUpdate: (state: CaptureState, cleanupGl?: THREE.WebGLRenderer | null) => void;
  onContextLostChange?: (lost: boolean) => void;
}) {
  const { camera, gl, invalidate, scene } = useThree();

  useEffect(() => {
    onCaptureUpdate({ camera, gl, scene });
    return () => {
      onCaptureUpdate({ camera: null, gl: null, scene: null }, gl);
    };
  }, [camera, gl, scene, onCaptureUpdate]);

  useEffect(() => {
    const canvas = gl?.domElement;
    if (!canvas?.addEventListener || !onContextLostChange) return undefined;
    const handleLost = (event: Event) => {
      event.preventDefault();
      onContextLostChange(true);
    };
    const handleRestored = () => {
      gl.resetState?.();
      onContextLostChange(false);
      invalidate();
    };
    canvas.addEventListener("webglcontextlost", handleLost);
    canvas.addEventListener("webglcontextrestored", handleRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
    };
  }, [gl, invalidate, onContextLostChange]);

  return null;
}

// ── StudioVrmCanvasSizeSync ─────────────────────────────────────

/**
 * R3F 컨테이너 크기가 바뀔 때(예: 하단 스트립 마운트·상태바 변경·뷰포트 리사이즈)
 * WebGL 백킹 버퍼(canvas.width/height)와 CSS 크기를 호스트 박스에 즉시 1:1 동기화한다.
 */
export function StudioVrmCanvasSizeSync({
  dpr,
  paused = false,
}: {
  readonly dpr: number;
  readonly paused?: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const setDpr = useThree((state) => state.setDpr);
  const setSize = useThree((state) => state.setSize);
  const viewportDpr = useThree((state) => state.viewport.dpr);
  const invalidate = useThree((state) => state.invalidate);

  useLayoutEffect(() => {
    if (paused) return undefined;
    const canvas = gl?.domElement;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

    const sync = () => {
      const rect = host.getBoundingClientRect();
      const width = Math.max(0, rect.width);
      const height = Math.max(0, rect.height);
      if (width <= 0 || height <= 0) return;
      const expectedWidth = Math.floor(width * safeDpr);
      const expectedHeight = Math.floor(height * safeDpr);
      const canvasRect = canvas.getBoundingClientRect();
      const styleMismatch =
        Math.abs(canvasRect.width - width) > 0.5
        || Math.abs(canvasRect.height - height) > 0.5;
      const bitmapMismatch =
        Math.abs(canvas.width - expectedWidth) > 1
        || Math.abs(canvas.height - expectedHeight) > 1;
      const dprMismatch = Math.abs(gl.getPixelRatio() - safeDpr) > 0.001;
      const storeDprMismatch =
        typeof viewportDpr === "number" && Math.abs(viewportDpr - safeDpr) > 0.001;
      if (!styleMismatch && !bitmapMismatch && !dprMismatch && !storeDprMismatch) return;
      // R3F의 setSize 구독자가 오래된 viewport.dpr(예: 초기 1)로 gl.setPixelRatio를 되돌리지 않도록
      // 스토어 DPR을 먼저 동기화한다.
      if (typeof setDpr === "function" && storeDprMismatch) {
        setDpr(safeDpr);
      }
      gl.setPixelRatio(safeDpr);
      gl.setSize(width, height, true);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
      setSize(width, height, rect.top, rect.left);
      if (Math.abs(gl.getPixelRatio() - safeDpr) > 0.001) {
        gl.setPixelRatio(safeDpr);
        gl.setSize(width, height, true);
      }
      invalidate();
    };

    sync();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(sync) : null;
    observer?.observe(host);
    const outerHost = host.parentElement;
    if (outerHost && outerHost !== host) observer?.observe(outerHost);
    window.addEventListener("resize", sync);
    const visualViewport = typeof window !== "undefined" ? window.visualViewport : null;
    visualViewport?.addEventListener("resize", sync);
    let settledFrame: number | null = null;
    const frame = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => {
          sync();
          settledFrame = requestAnimationFrame(sync);
        })
      : null;
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      if (settledFrame !== null) cancelAnimationFrame(settledFrame);
      window.removeEventListener("resize", sync);
      visualViewport?.removeEventListener("resize", sync);
      observer?.disconnect();
    };
  }, [camera, dpr, gl, invalidate, paused, setDpr, setSize, viewportDpr]);

  return null;
}
