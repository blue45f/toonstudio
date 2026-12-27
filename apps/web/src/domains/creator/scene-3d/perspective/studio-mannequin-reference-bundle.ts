import { OrthographicCamera, PerspectiveCamera, Quaternion, Vector3, type Box3, type Camera } from "three";

import type { StudioMannequinCaptureResult } from "../studio-mannequin-capture-result";
import type { StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";

export interface StudioMannequinReferenceBundle {
  readonly primary: StudioMannequinCaptureResult;
  readonly hands: StudioMannequinCaptureResult;
}
export type StudioMannequinReferenceKind = "composition" | "openpose";
const HAND_EDGE = 512;

/** 주 카메라와 OrbitControls는 손대지 않고 같은 시선의 정사각 손 카메라를 만든다. */
export function studioMannequinHandCamera(camera: Camera, bounds: Box3): Camera {
  const center = bounds.getCenter(new Vector3());
  const radius = bounds.getSize(new Vector3()).length() * 0.65;
  if (!Number.isFinite(radius) || radius <= 1e-7) throw new Error("The hand has no visible geometry");
  camera.updateMatrixWorld(true);
  const direction = camera.getWorldDirection(new Vector3());
  const up = new Vector3(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new Quaternion()));
  const fov = camera instanceof PerspectiveCamera ? Math.max(20, Math.min(75, camera.fov)) : 40;
  const distance = Math.max(radius / Math.sin(fov * Math.PI / 360), radius * 3);
  const near = Math.max(0.0001, distance - radius * 2), far = distance + radius * 3;
  const closeup = camera instanceof OrthographicCamera
    ? new OrthographicCamera(-radius, radius, radius, -radius, near, far)
    : new PerspectiveCamera(fov, 1, near, far);
  closeup.up.copy(up);
  closeup.position.copy(center).addScaledVector(direction, -distance);
  closeup.lookAt(center);
  closeup.updateMatrixWorld(true);
  return closeup;
}

export function combineStudioMannequinHandPixels(left: Uint8ClampedArray, right: Uint8ClampedArray, edge: number): Uint8ClampedArray {
  if (!Number.isInteger(edge) || edge < 1 || edge > HAND_EDGE || left.length !== edge * edge * 4 || right.length !== left.length) {
    throw new RangeError("Invalid hand reference pixels");
  }
  const combined = new Uint8ClampedArray(edge * edge * 8);
  for (let row = 0; row < edge; row += 1) {
    const start = row * edge * 4;
    combined.set(left.subarray(start, start + edge * 4), row * edge * 8);
    combined.set(right.subarray(start, start + edge * 4), row * edge * 8 + edge * 4);
  }
  return combined;
}

/** 장면·카메라·실제 메시 교체를 바이트 인코딩 전후에 대조하는 읽기 서명이다. */
export function studioMannequinReferenceSignature(figures: readonly StudioMannequinSceneFigure[], camera: Camera, activeId: string): string {
  camera.updateMatrixWorld(true);
  return JSON.stringify({
    camera: [camera.uuid, ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements], activeId,
    figures: figures.map(figure => {
      figure.root.updateWorldMatrix(true, true);
      return {
        expression: figure.getEcorcheState().expression,
        root: figure.root.uuid, joints: [...figure.joints()].map(([id, joint]) => [id, ...joint.matrixWorld.elements]),
        meshes: figure.bodyMeshes().map(mesh => [mesh.uuid, mesh.geometry.uuid, mesh.visible, ...mesh.matrixWorld.elements,
          ...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(material => material.uuid)]),
      };
    }),
  });
}

type Encoder = (rgba: Uint8ClampedArray, dimensions: { width: number; height: number },
  options: { signal?: AbortSignal; timeoutMs: number; shareStartupBudget: boolean }) => Promise<string>;

export function createStudioMannequinReferenceBundleCapture(input: {
  readonly prepare: () => void;
  readonly getFigure: () => Pick<StudioMannequinSceneFigure, "getHandCaptureBounds">;
  readonly getCamera: () => Camera;
  readonly signature: () => string;
  readonly unavailable: () => boolean;
  readonly capturePrimary: (scale: number, kind: StudioMannequinReferenceKind, options: { signal?: AbortSignal }) => Promise<StudioMannequinCaptureResult>;
  readonly capturePixels: (camera: Camera, dimensions: { width: number; height: number }) => Uint8ClampedArray;
  readonly encode: Encoder;
  readonly timeoutMs: number;
}) {
  return async (scale: number, kind: StudioMannequinReferenceKind, options: { signal?: AbortSignal } = {}): Promise<StudioMannequinReferenceBundle> => {
    const assertCurrent = () => {
      if (options.signal?.aborted || input.unavailable()) throw new DOMException("Hand reference capture is no longer current", "AbortError");
    };
    assertCurrent();
    if (!Number.isFinite(scale) || scale <= 0) throw new RangeError("Invalid composition capture scale");
    const controller = new AbortController();
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    try {
    input.prepare();
    const figure = input.getFigure(), camera = input.getCamera();
    const left = figure.getHandCaptureBounds?.("left"), right = figure.getHandCaptureBounds?.("right");
    if (!left || !right) throw new Error("Both hands must contain visible geometry");
    const leftCamera = studioMannequinHandCamera(camera, left), rightCamera = studioMannequinHandCamera(camera, right);
    const signature = input.signature();
    // 세 장의 RGBA 읽기는 첫 await 이전 같은 사용자 동작에서 시작한다.
    const primary = input.capturePrimary(scale, kind, { signal: controller.signal });
    const hands = (async (): Promise<StudioMannequinCaptureResult> => {
      const dimensions = { width: HAND_EDGE, height: HAND_EDGE };
      const pixels = combineStudioMannequinHandPixels(input.capturePixels(leftCamera, dimensions), input.capturePixels(rightCamera, dimensions), HAND_EDGE);
      const size = { width: HAND_EDGE * 2, height: HAND_EDGE };
      const pngDataUrl = await input.encode(pixels, size, { signal: controller.signal, timeoutMs: input.timeoutMs, shareStartupBudget: true });
      return { ...size, pngDataUrl };
    })();
    const [capturedPrimary, capturedHands] = await Promise.all([primary, hands]);
    assertCurrent();
    input.prepare();
    if (signature !== input.signature()) throw new DOMException("The pose, figure or camera changed during capture", "AbortError");
    return { primary: capturedPrimary, hands: capturedHands };
    } finally {
      options.signal?.removeEventListener("abort", abort);
      controller.abort();
    }
  };
}

/**
 * 온라인 상태 표시처럼 패널 높이만 바뀌어도 화면 비율과 투영 행렬이 달라진다.
 * 세 장의 픽셀을 인코딩하는 동안에만 레이아웃 반영을 모은다. 카메라·포즈 편집과
 * 화면 종료는 기존 서명·취소 검사에서 계속 감지하고, AI 응답은 기다리지 않는다.
 */
export function createStudioMannequinCaptureViewport(
  capture: ReturnType<typeof createStudioMannequinReferenceBundleCapture>,
  resize: (width: number, height: number) => void,
) {
  let active = 0;
  let pending: { width: number; height: number } | null = null;
  return {
    resize(width: number, height: number) {
      if (active > 0) pending = { width, height };
      else resize(width, height);
    },
    async captureReferenceBundle(...args: Parameters<typeof capture>) {
      active++;
      try {
        return await capture(...args);
      } finally {
        active--;
        if (!active && pending) {
          const { width, height } = pending;
          pending = null;
          resize(width, height);
        }
      }
    },
  };
}
