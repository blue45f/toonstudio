import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { StudioBg3dModelFacing } from "./StudioBg3dModelFacing";
/* eslint-disable shadcn/no-raw-colors -- R3F 장면 노드(지면 원반·눈금 안내·라인아트 채움과 선)의 색은 three.js 재질 데이터이지 CSS 색이 아니라 UI 토큰 대상이 아니다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md */
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import * as THREE from "three";

import type { StudioScene3dGpuDiagnostics } from "../scene-3d/core-runtime/studio-scene3d-gpu-diagnostics";

import {
  type BgCustomModelInstance,
} from "../workspace/background-3d-model";

import {
  applyStudioBg3dProjectionAwareZoom,
  applyStudioBg3dViewToThreeCamera,
  readStudioBg3dCameraFovDegrees,
  type BgViewportApi,
} from "./studio-bg3d-camera-application";
import {
  resolveStudioBg3dCameraNearClip,
  resolveStudioBg3dCameraUpVector,
} from "./studio-bg3d-camera-orientation";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { readStudioBg3dCameraOrthographicHeight } from "./studio-bg3d-orthographic-frustum";
import { readStudioBg3dPerspectiveLock, releaseStudioBg3dPerspectiveOrbit, synchronizeStudioBg3dPerspectiveOrbit, type StudioBg3dPerspectiveOrbit } from "./studio-bg3d-perspective-lock";
import { resolveStudioBg3dPrimitiveCc0PbrSpread } from "./studio-bg3d-cc0-pbr-texture-loader";
import { updateStudioBg3dStandardMaterialShaderTopology } from "./studio-bg3d-material-shader-topology";
import { studioBg3dCameraFromPreset } from "./studio-bg3d-preset-camera";
import { DEFAULT_CAMERA_TARGET } from "./studio-bg3d-editor-derivations";
import {
  advanceStudioBg3dFrameQuality,
  createStudioBg3dFrameQualityState,
  STUDIO_BG3D_FRAME_QUALITY_WARMUP_SAMPLES,
} from "./studio-bg3d-frame-quality-governor";
import { isBgObjectVisible } from "./studio-bg3d-object-ops";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import {
  StudioBg3dPrimitiveGeometryPool,
  synchronizeStudioBg3dRootMatrix,
} from "./studio-bg3d-render-optimization";
import { buildStudioBg3dScaleGuideParts } from "./studio-bg3d-scale-guide";
import {
  computeStudioBg3dSectionPlane,
  type StudioBg3dSectionPlaneState,
} from "./studio-bg3d-section-plane";
import { resolveStudioBg3dPrimitiveSurfaceMaterialProps } from "./studio-bg3d-surface-presets";
import {
  StudioBg3dTexturePaintSurface,
  type StudioBg3dPaintCanvas,
  type StudioBg3dTexturePaintStroke,
} from "./studio-bg3d-texture-paint";
import {
  computeStudioBg3dStrokeDirtyRect,
  createStudioVrmTexturePaintDirtyRectSync,
  type StudioVrmTexturePaintDirtyRectSync,
  type StudioVrmTexturePaintGpuDirtyRect,
  type StudioVrmTexturePaintRendererLike,
} from "../vrm/studio-vrm-texture-paint-gpu-upload";
import {
  createStudioBg3dThreeStaticInstanceBatch,
  type StudioBg3dThreeInstancingFailure,
  type StudioBg3dThreeInstancingSuccess,
} from "./studio-bg3d-three-instancing";
import { applyStudioBg3dThreeRenderSettings } from "./studio-bg3d-three-render-settings";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import { useStudioBg3dPbrTextureInvalidation } from "./useStudioBg3dPbrTextureInvalidation";
import { useStudioBg3dScenePointer } from "./useStudioBg3dScenePointer";

import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { StudioBg3dPlacementPreviewState } from "./studio-bg3d-placement-session";
import type {
  StudioBg3dCameraSettings,
  StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";

import { BgCustomModelMesh, type StudioBg3dRigBakeReader } from "./StudioBg3dCustomModelMesh";
import type { StudioBg3dGlbUnitAxisReport } from "./studio-bg3d-glb-unit-axis-diagnostics";

/** Imported model metadata the placement preview ghost renders before the instance exists. */
export interface StudioBg3dPlacementPreviewAsset {
  readonly modelId: string;
  readonly name: string;
  /** 최종 배치 정책의 배율까지 반영한 고스트 경계. */
  readonly size: readonly [number, number, number];
  /** 최종 배율을 반영한 모델 원점 기준 바닥 중심. 회전 후 포인터 접지점에서 뺀다. */
  readonly localInsertionPoint: readonly [number, number, number];
  readonly instanceScale?: readonly [number, number, number];
  /** GLB 단위(mm/cm/초소형)·위쪽 축(Z-up/매몰) 사전 진단 리포트. */
  readonly glbDiagnostics?: StudioBg3dGlbUnitAxisReport;
}

/** Keeps persisted exposure/tone-mapping authoritative after R3F creates or reuses WebGLRenderer. */
/**
 * Re-projects the document's colour/tone contract whenever it changes, for whichever Three
 * renderer the engine-selection policy put in charge of this canvas.
 */
export function StudioBg3dThreeRenderSettingsController({
  render,
}: {
  readonly render: StudioBg3dSceneDocument["render"];
}) {
  useStudioBg3dPbrTextureInvalidation();
  const gl = useThree((state) => state.gl);
  useLayoutEffect(() => {
    applyStudioBg3dThreeRenderSettings(gl, render);
    markStudioBg3dShadowMapDirty(gl);
  }, [gl, render]);
  return null;
}

/* 장면 배경이 없는 흰색 모드와 절차적 파노라마 생성 전 프레임의 안전한 clear color를 적용한다. */
export function SkyClearColorController({
  clearColor,
  alpha = 1,
}: {
  clearColor: string;
  alpha?: number;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    gl.setClearColor(clearColor, alpha);
    invalidate();
  }, [alpha, gl, clearColor, invalidate]);
  return null;
}

type OrbitLike = StudioBg3dPerspectiveOrbit & { object?: THREE.Camera; target?: THREE.Vector3; update?: () => void } | null;

const DEFAULT_CAMERA_TARGET_VECTOR = new THREE.Vector3(...DEFAULT_CAMERA_TARGET);

/* Owns imperative camera/control updates so rerenders never reset the user's Orbit target. */
export function BgViewportController({ onReady, viewportElementRef }: { onReady: (api: BgViewportApi | null) => void; viewportElementRef?: RefObject<HTMLElement | null> }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as OrbitLike;
  const viewportSize = useThree((s) => s.size);
  // 포털은 같은 크기도 새 객체로 게시한다. 크기 갱신을 카메라/controls 소유자 교체로 취급하지 않는다.
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;
  useLayoutEffect(() => {
    if (controls?.object !== camera) return;
    synchronizeStudioBg3dPerspectiveOrbit(camera, controls);
    return () => releaseStudioBg3dPerspectiveOrbit(camera, controls);
  }, [camera, controls]);
  useFrame(() => { if (controls?.object === camera) synchronizeStudioBg3dPerspectiveOrbit(camera, controls); }, -2);

  useEffect(() => {
    // Drei가 새 카메라의 controls를 등록하기 전에는 복원 pending을 소비하지 않는다.
    if (!controls?.target || typeof controls.update !== "function" || controls.object !== camera) {
      onReady(null);
      return;
    }
    const readViewportSize = () => {
      const rect = viewportElementRef?.current?.getBoundingClientRect();
      return rect && Number.isFinite(rect.width) && Number.isFinite(rect.height) && rect.width > 0 && rect.height > 0
        ? rect : viewportSizeRef.current;
    };
    const readView = (): StudioBg3dCameraSettings => {
      const target = controls?.target ?? DEFAULT_CAMERA_TARGET_VECTOR;
      const fovDegrees = readStudioBg3dCameraFovDegrees(camera);
      const position = camera.position.toArray() as [number, number, number];
      const targetTuple = target.toArray() as [number, number, number];
      const up = resolveStudioBg3dCameraUpVector({
        position,
        target: targetTuple,
        up: camera.up.toArray() as [number, number, number],
      });
      const lensShift = camera.view?.enabled && camera.view.fullWidth > 0 && camera.view.fullHeight > 0
        ? [
            camera.view.offsetX / camera.view.fullWidth,
            camera.view.offsetY / camera.view.fullHeight,
          ] as const
        : null;
      const orthographicHeight = readStudioBg3dCameraOrthographicHeight(camera);
      const twoPointLocked = readStudioBg3dPerspectiveLock(camera);
      return {
        position,
        target: targetTuple,
        fovDegrees,
        ...(twoPointLocked !== undefined ? { twoPointLocked } : {}),
        projection: camera instanceof THREE.OrthographicCamera ? "orthographic" : "perspective",
        zoom: camera.zoom,
        ...(orthographicHeight !== undefined ? { orthographicHeight } : {}),
        nearClip: resolveStudioBg3dCameraNearClip(camera.near),
        up,
        ...(lensShift ? { lensShift } : {}),
      };
    };
    const tracked = createStudioBg3dTrackedViewportApi({
      zoomBy: (factor) => applyStudioBg3dProjectionAwareZoom(
        camera,
        controls,
        factor,
        DEFAULT_CAMERA_TARGET,
      ),
      applyPreset: (presetId) => {
        const view = studioBg3dCameraFromPreset(readView(), presetId);
        return view !== null && applyStudioBg3dViewToThreeCamera(camera, controls, view, readViewportSize());
      },
      applyView: (view) => applyStudioBg3dViewToThreeCamera(camera, controls, view, readViewportSize()),
      readView,
      readFramingState: () => {
        const currentViewport = readViewportSize();
        const viewportAspect = currentViewport.width / currentViewport.height;
        if (!Number.isFinite(viewportAspect) || viewportAspect <= 0) return null;
        const view = readView();
        if (!(camera instanceof THREE.OrthographicCamera)) {
          return { view, viewportAspect };
        }
        const width = Math.abs(camera.right - camera.left);
        const height = Math.abs(camera.top - camera.bottom);
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
          return null;
        }
        return {
          view,
          viewportAspect,
          orthographicFrustumAtZoomOne: { width, height },
        };
      },
      focusOn: (position: [number, number, number]) => {
        const newTarget = new THREE.Vector3(...position);
        if (controls?.target) {
          const offset = camera.position.clone().sub(controls.target);
          controls.target.copy(newTarget);
          camera.position.copy(newTarget).add(offset);
          camera.updateMatrixWorld();
          controls.update?.();
        } else {
          camera.lookAt(newTarget);
        }
      },
    });
    onReady(tracked.api);
    return () => onReady(null);
  }, [camera, controls, onReady, viewportElementRef]);

  return null;
}

/* 뷰포트 공간감을 위한 그리드+바닥 원반. 씬 데이터(primitives)에는 절대 포함되지 않고
   내보내기(라인아트 캡처) 시에는 항상 숨긴다 — 참조용 뷰포트 보조물일 뿐 결과물이 아니다. */
export function BgGroundHelper({ visible }: { visible: boolean }) {
  const [userData] = useState(() => ({ studioBg3dGroundSurfaceId: "stage-plane" }));
  return (
    <group
      ref={registerStudioBg3dCaptureExcludedObject}
      userData={userData}
      visible={visible}
    >
      <gridHelper args={[40, 40, "#c7ccd6", "#e7e9ee"]} position={[0, -0.001, 0]} />
      <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.002, 0]}>
        <circleGeometry args={[9, 40]} />
        <meshStandardMaterial
          color="#eef1f5"
          metalness={0}
          opacity={0.76}
          roughness={0.94}
          transparent
        />
      </mesh>
    </group>
  );
}

/** 태양 릭 시간 슬라이더 표기(24h "HH:MM"). 0.25h 스텝 외 임의 소수도 안전하게 반올림한다. */

/* Applies the pure section equation to renderer clipping state and clears it on teardown. */
function applyBg3dSectionClippingPlanes(
  gl: THREE.WebGLRenderer,
  state: StudioBg3dSectionPlaneState,
): void {
  const equation = computeStudioBg3dSectionPlane(state);
  gl.clippingPlanes = equation
    ? [
        new THREE.Plane(
          new THREE.Vector3(equation.normal[0], equation.normal[1], equation.normal[2]),
          equation.constant,
        ),
      ]
    : [];
}

function clearBg3dSectionClippingPlanes(gl: THREE.WebGLRenderer): void {
  gl.clippingPlanes = [];
}

export function BgSectionPlaneController({ state }: { state: StudioBg3dSectionPlaneState }) {
  const gl = useThree((s) => s.gl);
  const { enabled, axis, offset, flip } = state;
  useEffect(() => {
    applyBg3dSectionClippingPlanes(gl, { enabled, axis, offset, flip });
    markStudioBg3dShadowMapDirty(gl);
    return () => {
      clearBg3dSectionClippingPlanes(gl);
      markStudioBg3dShadowMapDirty(gl);
    };
  }, [gl, enabled, axis, offset, flip]);
  return null;
}

/* 160cm non-captured, non-raycast scale guide for judging scene proportions. */
const BG_SCALE_GUIDE_PARTS = buildStudioBg3dScaleGuideParts();
const ignoreRay = () => null;

export function BgScaleGuide({ visible }: { visible: boolean }) {
  return (
    <group ref={registerStudioBg3dCaptureExcludedObject} visible={visible} position={[0, 0, 0]}>
      {BG_SCALE_GUIDE_PARTS.map((part) => (
        <mesh
          key={part.name}
          raycast={ignoreRay}
          position={[part.position[0], part.position[1], part.position[2]]}
          scale={[part.scale[0], part.scale[1], part.scale[2]]}
        >
          {part.shape === "sphere" ? (
            <sphereGeometry args={[0.5, 16, 12]} />
          ) : (
            <boxGeometry args={[1, 1, 1]} />
          )}
          <meshBasicMaterial color="#3b82f6" transparent opacity={0.45} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function BgPlacementPreview({
  asset,
  preview,
}: {
  asset: StudioBg3dPlacementPreviewAsset;
  preview: StudioBg3dPlacementPreviewState;
}) {
  const safeSize = asset.size.map((value) => (
    Number.isFinite(value) ? Math.max(0.008, Math.abs(value) * preview.placement.scaleFactor) : 0.008
  )) as [number, number, number];
  const halfHeight = safeSize[1] / 2 + 0.01;
  const { worldNormal, worldPosition, yawDegrees } = preview.placement;
  const normal = new THREE.Vector3(...worldNormal).normalize();
  const orientation = new THREE.Quaternion()
    .setFromAxisAngle(normal, THREE.MathUtils.degToRad(-yawDegrees))
    .multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal));
  const center: [number, number, number] = [
    worldPosition[0] + worldNormal[0] * halfHeight,
    worldPosition[1] + worldNormal[1] * halfHeight,
    worldPosition[2] + worldNormal[2] * halfHeight,
  ];

  return (
    <group
      ref={registerStudioBg3dCaptureExcludedObject}
      position={center}
      quaternion={orientation}
    >
      <mesh raycast={ignoreRay} renderOrder={20}>
        <boxGeometry args={safeSize} />
        <meshBasicMaterial
          color={0xf97316}
          depthWrite={false}
          opacity={0.16}
          transparent
        />
      </mesh>
      <mesh raycast={ignoreRay} renderOrder={21}>
        <boxGeometry args={safeSize} />
        <meshBasicMaterial
          color={0xc2410c}
          depthWrite={false}
          opacity={0.92}
          transparent
          wireframe
        />
      </mesh>
    </group>
  );
}

/** Reporting cadence for the engine panel's frame-time readout. */
const FRAME_TIME_REPORT_INTERVAL_MS = 500;

export function BgAdaptiveDprController({
  diagnostics,
  targetFps,
  paused,
  resolutionPolicy = "preserve",
  onScaleChange,
  onFrameTimeChange,
}: {
  diagnostics?: StudioScene3dGpuDiagnostics;
  targetFps: number;
  paused: boolean;
  resolutionPolicy?: Parameters<typeof advanceStudioBg3dFrameQuality>[1]["resolutionPolicy"];
  onScaleChange: (scale: number) => void;
  /**
   * Smoothed frame time for the engine status surface, or null while it would be misleading —
   * before warm-up and whenever the governor is paused for capture or an immersive session. The
   * governor already computes this, so no second per-frame subscriber is added for it.
   */
  onFrameTimeChange?: (frameTimeMs: number | null) => void;
}) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => diagnostics?.attach(gl, invalidate), [diagnostics, gl, invalidate]);
  useLayoutEffect(() => {
    const update = () => diagnostics?.setPaused(paused || document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [diagnostics, paused]);
  const governorRef = useRef(createStudioBg3dFrameQualityState(targetFps));
  const scaleChangeRef = useRef(onScaleChange);
  const frameTimeChangeRef = useRef(onFrameTimeChange);
  const lastReportRef = useRef({ atMs: 0, value: null as number | null });
  useEffect(() => {
    scaleChangeRef.current = onScaleChange;
  }, [onScaleChange]);
  useEffect(() => {
    frameTimeChangeRef.current = onFrameTimeChange;
  }, [onFrameTimeChange]);
  useEffect(() => {
    governorRef.current = createStudioBg3dFrameQualityState(targetFps);
    scaleChangeRef.current(1);
  }, [targetFps]);
  useFrame((state, deltaSeconds) => {
    // Demand-frame gaps measure artist input cadence, not GPU throughput.
    const effectivePaused = paused || state.frameloop !== "always";
    const previous = governorRef.current;
    const next = advanceStudioBg3dFrameQuality(previous, {
      deltaSeconds,
      targetFps,
      paused: effectivePaused,
      resolutionPolicy,
    });
    governorRef.current = next;
    if (next.dprScale !== previous.dprScale) scaleChangeRef.current(next.dprScale);

    const report = frameTimeChangeRef.current;
    if (!report) return;
    const nowMs = state.clock.elapsedTime * 1_000;
    const last = lastReportRef.current;
    if (nowMs - last.atMs < FRAME_TIME_REPORT_INTERVAL_MS) return;
    const value = effectivePaused || next.acceptedSamples < STUDIO_BG3D_FRAME_QUALITY_WARMUP_SAMPLES
      ? null
      : Math.round(next.smoothedFrameMs * 10) / 10;
    lastReportRef.current = { atMs: nowMs, value };
    if (value !== last.value) report(value);
  });
  return null;
}

export type StudioBg3dPaintPointerPhase = "down" | "move" | "up";

interface BgPrimitiveMeshProps {
  prim: BgPrimitive;
  geometryPool: StudioBg3dPrimitiveGeometryPool;
  lineArt: boolean;
  showEdges: boolean;
  selected: boolean;
  onSelect: (id: string, isMulti: boolean) => void;
  onSurfacePick: (id: string, event: ThreeEvent<MouseEvent>) => boolean;
  onSurfacePreview?: (event: ThreeEvent<PointerEvent>) => void;
  /**
   * 표면 직접 그리기 모드에서만 주입된다. 이벤트는 Three 교차 정보를 그대로 실어 오며
   * UV 추출은 studio-bg3d-texture-paint의 extractStudioBg3dTexturePaintUv가 맡는다.
   * 주입되지 않으면 기존 선택/스냅 동선과 완전히 동일하게 동작한다.
   */
  onPaintPointer?: (id: string, event: ThreeEvent<PointerEvent>, phase: StudioBg3dPaintPointerPhase) => void;
  registerRef: (id: string, obj: THREE.Group | null) => void;
  children?: React.ReactNode;
}

/**
 * 프리미티브 표면 페인트(획 벡터)를 CanvasTexture로 올린다.
 * 획이 정본이고 텍스처는 캐시이므로, WebGL 컨텍스트가 복구되면 같은 캔버스가 다시
 * 업로드되어 그림이 그대로 돌아온다(device lost 복구는 엔진의 recover 계약과 짝).
 * 페인트가 없으면 null — 기존 단색 재질 경로를 그대로 쓴다.
 */
function readBg3dCanvasDirtyRgba(
  canvas: StudioBg3dPaintCanvas,
  rect: StudioVrmTexturePaintGpuDirtyRect,
): Uint8Array | Uint8ClampedArray | null {
  const ctx = canvas.getContext("2d") as {
    getImageData?: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
  } | null;
  return ctx?.getImageData?.(rect.x, rect.y, rect.width, rect.height)?.data ?? null;
}

function sameStrokePrefix(
  previous: readonly StudioBg3dTexturePaintStroke[],
  next: readonly StudioBg3dTexturePaintStroke[],
): boolean {
  return next.length === previous.length + 1 && previous.every((stroke, i) => next[i] === stroke);
}

function useStudioBg3dPrimitivePaintTexture(prim: BgPrimitive): THREE.CanvasTexture | null {
  const paint = prim.texturePaint ?? null;
  const invalidate = useThree(state => state.invalidate);
  const gl = useThree((state) => state.gl) as StudioVrmTexturePaintRendererLike | null;
  const dirtySyncRef = useRef<StudioVrmTexturePaintDirtyRectSync | null>(null);
  const cacheRef = useRef<{
    surface: StudioBg3dTexturePaintSurface;
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    baseColor: string;
    strokes: readonly StudioBg3dTexturePaintStroke[];
  } | null>(null);
  const [texture, setTexture] = useState<THREE.CanvasTexture | null>(null);

  useLayoutEffect(() => {
    const sync = dirtySyncRef.current ?? (dirtySyncRef.current = createStudioVrmTexturePaintDirtyRectSync());
    const cached = cacheRef.current;
    if (!paint) {
      if (cached) {
        sync.reset(cached.texture);
        cached.texture.dispose();
        cacheRef.current = null;
      }
      setTexture(null);
      return;
    }
    if (cached && cached.baseColor === prim.color) {
      // 이전 획을 지우거나 덧그려도 CanvasTexture 참조는 같다. 픽셀 변경을 직접 알린다.
      invalidate();
      if (!sameStrokePrefix(cached.strokes, paint.strokes)) {
        cached.surface.setPaint(paint);
        cached.strokes = paint.strokes;
        cached.texture.needsUpdate = true;
        return;
      }
      const lastStroke = paint.strokes[paint.strokes.length - 1]!;
      if (!cached.surface.commitStroke(lastStroke)) {
        cached.surface.setPaint(paint);
        cached.strokes = paint.strokes;
        cached.texture.needsUpdate = true;
        return;
      }
      cached.strokes = paint.strokes;
      const size = cached.surface.size;
      const rect = computeStudioBg3dStrokeDirtyRect(lastStroke.points, lastStroke.size, size, size)
        ?? { x: 0, y: 0, width: size, height: size };
      sync.sync({
        texture: cached.texture,
        textureWidth: size,
        textureHeight: size,
        dirtyRect: rect,
        renderer: gl,
        readDirtyRectRgba: (r) => readBg3dCanvasDirtyRgba(cached.canvas as unknown as StudioBg3dPaintCanvas, r),
      });
      setTexture(cached.texture);
      return;
    }
    if (cached) {
      sync.reset(cached.texture);
      cached.texture.dispose();
    }
    const canvas = document.createElement("canvas");
    const surface = new StudioBg3dTexturePaintSurface({
      createCanvas: (width, height) => {
        canvas.width = width;
        canvas.height = height;
        return canvas as unknown as StudioBg3dPaintCanvas;
      },
      baseColor: prim.color,
      paint,
    });
    const created = new THREE.CanvasTexture(canvas);
    created.colorSpace = THREE.SRGBColorSpace;
    created.anisotropy = 4;
    cacheRef.current = { surface, canvas, texture: created, baseColor: prim.color, strokes: paint.strokes };
    sync.sync({
      texture: created,
      textureWidth: surface.size,
      textureHeight: surface.size,
      dirtyRect: { x: 0, y: 0, width: 0, height: 0 },
      renderer: gl,
    });
    setTexture(created);
  }, [paint, prim.color, gl, invalidate]);

  useEffect(() => () => {
    if (cacheRef.current) {
      dirtySyncRef.current?.reset(cacheRef.current.texture);
      cacheRef.current.texture.dispose();
      cacheRef.current = null;
    }
  }, []);
  return texture;
}

/* Keeps the fill mesh visible in line-art mode for hidden-line depth and raycast selection. Hidden (visible:false) groups get no pointer handlers: three's Raycaster ignores `visible`, so a hidden wall would otherwise swallow clicks meant for the visible object behind it. */
export function BgPrimitiveMesh({ prim, geometryPool, lineArt, showEdges, selected, onSelect, onSurfacePick, onSurfacePreview, onPaintPointer, registerRef, children }: BgPrimitiveMeshProps) {
  const { geometry, edges } = geometryPool.get(prim.kind);
  const paintTexture = useStudioBg3dPrimitivePaintTexture(prim);
  const pbrSpread = useMemo(
    () => resolveStudioBg3dPrimitiveCc0PbrSpread(prim.materialOverride, paintTexture, prim.color),
    [prim.materialOverride, paintTexture, prim.color],
  );
  // 이전 WebGPU TextureNode가 null 맵을 읽지 않도록 슬롯 유무가 바뀌면 재질만 교체한다.
  const materialLayoutKey = [
    pbrSpread.map, pbrSpread.roughnessMap, pbrSpread.metalnessMap, pbrSpread.normalMap, pbrSpread.aoMap,
  ].map((texture) => texture === null ? "0" : "1").join("");
  const handlePaintPointer = onPaintPointer
    ? (phase: StudioBg3dPaintPointerPhase) => (event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        onPaintPointer(prim.id, event, phase);
      }
    : null;
  const groupRef = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (groupRef.current) synchronizeStudioBg3dRootMatrix(groupRef.current, selected);
  }, [prim.position, prim.rotation, prim.scale, selected]);
  useEffect(() => {
    registerRef(prim.id, groupRef.current);
    return () => registerRef(prim.id, null);
  }, [prim.id, registerRef]);

  const visible = isBgObjectVisible(prim);
  const userData = useMemo(() => ({
    studioBg3dEntityId: prim.id, studioBg3dEntityKind: "primitive", studioBg3dSelected: selected,
  }), [prim.id, selected]);
  const highlight = useMemo(() => ({
    studioBg3dSelectionHighlightFor: selected && !lineArt ? prim.id : undefined,
  }), [prim.id, selected, lineArt]);
  const pointer = useStudioBg3dScenePointer(visible ? {
    onClick: e => {
      e.stopPropagation();
      if (onSurfacePick(prim.id, e)) return;
      onSelect(prim.id, e.shiftKey || e.metaKey || e.ctrlKey);
    },
    onPointerMove: handlePaintPointer ? event => {
      onSurfacePreview?.(event);
      if (event.buttons > 0) handlePaintPointer("move")(event);
    } : onSurfacePreview,
    ...(handlePaintPointer ? { onPointerDown: handlePaintPointer("down"), onPointerUp: handlePaintPointer("up") } : {}),
  } : null);

  const presentation = (
    <>
      <mesh geometry={geometry} castShadow receiveShadow>
        {lineArt ? (
          <meshBasicMaterial color="#ffffff" polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={1} />
        ) : (
          <meshStandardMaterial
            key={materialLayoutKey}
            onUpdate={updateStudioBg3dStandardMaterialShaderTopology}
            color={pbrSpread.color ?? (paintTexture ? "#ffffff" : prim.color)}
            map={pbrSpread.map}
            roughnessMap={pbrSpread.roughnessMap}
            metalnessMap={pbrSpread.metalnessMap}
            normalMap={pbrSpread.normalMap}
            normalScale={pbrSpread.normalScale}
            aoMap={pbrSpread.aoMap}
            polygonOffset
            polygonOffsetFactor={1}
            polygonOffsetUnits={1}
            {...resolveStudioBg3dPrimitiveSurfaceMaterialProps(prim.materialOverride)}
            side={prim.materialOverride?.doubleSided ? THREE.DoubleSide : THREE.FrontSide}
          />
        )}
      </mesh>
      {showEdges ? (
        <lineSegments
          ref={registerStudioBg3dCaptureExcludedObject}
          raycast={ignoreRay}
          geometry={edges}
          renderOrder={selected && !lineArt ? 18 : 0}
          userData={highlight}
        >
          <lineBasicMaterial
            color={selected && !lineArt ? 0x38bdf8 : 0x000000}
            depthTest={!selected || lineArt}
          />
        </lineSegments>
      ) : null}
    </>
  );

  return (
    <group
      ref={groupRef}
      position={prim.position}
      rotation={prim.rotation}
      scale={prim.scale}
      userData={userData}
      visible={visible}
      {...pointer}
    >
      {prim.billboard ? <StudioBg3dModelFacing mode={prim.billboard}>{presentation}</StudioBg3dModelFacing> : presentation}
      {children}
    </group>
  );
}

export { BgCustomModelMesh, type StudioBg3dRigBakeReader };

export function BgCustomModelInstanceBatch({
  batchKey,
  sourceRoot,
  attachmentHash,
  instances,
  framingObjectsRef,
  onSelect,
  onSurfacePick,
  onSurfacePreview,
  onCloneStatus,
  onUnavailable,
}: {
  batchKey: string;
  sourceRoot: THREE.Object3D;
  attachmentHash?: string;
  instances: readonly BgCustomModelInstance[];
  framingObjectsRef: object;
  onSelect: (id: string, isMulti: boolean) => void;
  onSurfacePick: (id: string, event: ThreeEvent<MouseEvent>) => boolean;
  onSurfacePreview?: (event: ThreeEvent<PointerEvent>) => void;
  onCloneStatus: (
    ids: readonly string[],
    status: "pending" | "ready" | "failed",
  ) => void;
  onUnavailable: (problem: StudioBg3dThreeInstancingFailure) => void;
}) {
  const gl = useThree((state) => state.gl);
  const instancesRef = useRef(instances);
  useLayoutEffect(() => { instancesRef.current = instances; }, [instances]);
  const [batch, setBatch] = useState<StudioBg3dThreeInstancingSuccess | null>(null);
  const cloneStatus = useEffectEvent(onCloneStatus);
  const unavailable = useEffectEvent(onUnavailable);
  useEffect(() => {
    const currentInstances = instancesRef.current;
    const instanceIds = currentInstances.map((instance) => instance.id);
    cloneStatus(instanceIds, "pending");
    const result = createStudioBg3dThreeStaticInstanceBatch(
      sourceRoot,
      currentInstances.map((instance) => ({
        id: instance.id,
        position: instance.position,
        rotation: instance.rotation,
        scale: instance.scale,
      })),
      attachmentHash,
    );
    if (!result.ok) {
      setBatch(null);
      unavailable(result);
      return;
    }
    const unregisterFraming = registerStudioStageFramingBatch(framingObjectsRef, result, currentInstances);
    setBatch(result);
    markStudioBg3dShadowMapDirty(gl);
    cloneStatus(instanceIds, "ready");
    return () => {
      unregisterFraming();
      result.dispose();
      markStudioBg3dShadowMapDirty(gl);
      cloneStatus(instanceIds, "pending");
    };
  }, [batchKey, sourceRoot, attachmentHash, framingObjectsRef, gl]);
  const userData = useMemo(() => ({ studioBg3dResolveInstanceId: batch?.resolveInstanceId }), [batch]);
  const pointer = useStudioBg3dScenePointer(batch ? {
    onClick: event => {
      const id = batch.resolveInstanceId(event.instanceId);
      if (!id) return;
      event.stopPropagation();
      if (onSurfacePick(id, event)) return;
      onSelect(id, event.shiftKey || event.metaKey || event.ctrlKey);
    },
    onPointerMove: onSurfacePreview,
  } : null);
  if (!batch) return null;
  return (
    <group userData={userData}>
      <primitive object={batch.root} dispose={null} {...pointer} />
    </group>
  );
}
