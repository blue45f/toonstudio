/**
 * Studio 3D 데생 인형 전용 실시간 웹캠 동적 동작 추적(Webcam Motion Tracking) 모듈.
 *
 * MediaPipe Vision PoseLandmarker (VIDEO 모드)를 구동하여 웹캠 비디오 프레임에서
 * 신체 33개 관절 랜드마크를 실시간 감지하고, 스무딩 필터(EMA/OneEuro)를 거쳐
 * 3D 데생 인형(StudioMannequinJointId) 관절 회전(Euler radians)으로 전사한다.
 */

import {
  resolveStudioMediaPipeVisionWasmFileset,
  type StudioMediaPipeVisionDelegate,
  type StudioMediaPipeVisionWasmSelection,
} from "../workspace/mediapipe-vision-assets";
import {
  loadStudioMediaPipeVisionModule,
  runStudioMediaPipeVisionTaskCreation,
} from "../workspace/mediapipe-vision-init-arbiter";
import { solvePoseToVrmBones, type PoseLandmark } from "../vrm/studio-vrm-pose-solver";

import { applyStudioMannequinJointLocks, type StudioMannequinJointLockMap } from "./studio-mannequin-kinematics";
import { buildStudioMannequinSpec, type StudioMannequinBodyParams, type StudioMannequinJointId } from "./studio-mannequin-model";
import { measureStudioMannequinBodyFloor } from "./studio-mannequin-pose-ground-contact";
import {
  blendMannequinJoints,
  mannequinJointsFromTracking,
  type MannequinHandTurns,
  type MannequinJointRotations,
} from "./studio-mannequin-tracked-pose";

import type { StudioMannequinPose } from "./studio-mannequin-poses";

export type { PoseLandmark };

/** 한 프레임에 새로 읽은 자세 쪽으로 옮기는 몫. */
const WEBCAM_SMOOTHING = 0.35;

export interface StudioMannequinTrackingOptions {
  /** 좌우 반전(거울 모드). 기본값 true. */
  readonly mirrorMode?: boolean;
  /** 깊이(Z축) 노이즈 감쇠 (0.1~1.0). 기본값 0.85. */
  readonly zDamp?: number;
  /** 가시성 미만 절단 기준. 기본값 0.2. */
  readonly minVisibility?: number;
  /** 손 인식이 읽은 손의 회전. 몸의 손목 점으로 짐작한 손바닥 대신 쓴다. */
  readonly hands?: MannequinHandTurns;
  /** 인형의 지금 관절. 팔은 안 보이고 손만 보이면 이 팔에 손을 맞춘다. */
  readonly current?: Readonly<Partial<MannequinJointRotations>>;
}

export const DEFAULT_MANNEQUIN_TRACKING_OPTIONS: Readonly<StudioMannequinTrackingOptions> = {
  mirrorMode: true,
  zDamp: 0.85,
  minVisibility: 0.2,
};

/**
 * MediaPipe pose model is fetched explicitly so model download failures can be distinguished from
 * same-origin Wasm loader failures. The host is allowed by the production CSP and the response is
 * passed to MediaPipe as `modelAssetBuffer` (the task does not perform a second opaque fetch).
 */
export const STUDIO_MANNEQUIN_POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";

const STUDIO_MANNEQUIN_POSE_MODEL_TIMEOUT_MS = 20_000;
export const STUDIO_MANNEQUIN_CAMERA_REQUEST_TIMEOUT_MS = 30_000;

export interface StudioMannequinPoseDetection {
  /** 화면 비율이 섞인 정규화 좌표. 손이 어느 팔에 붙었는지 볼 때만 쓴다. */
  readonly landmarks?: readonly (readonly PoseLandmark[])[];
  /** 골반을 원점으로 한 미터 좌표. 관절 각도는 여기서 푼다. */
  readonly worldLandmarks?: readonly (readonly PoseLandmark[])[];
  readonly close?: () => void;
}

/** Minimal runtime boundary used by the panel and by lifecycle tests. */
export interface StudioMannequinPoseLandmarker {
  detectForVideo(video: HTMLVideoElement, timestamp: number): StudioMannequinPoseDetection;
  close(): void;
}

export type StudioMannequinPoseLandmarkerFactory = (
  signal?: AbortSignal,
  delegate?: StudioMediaPipeVisionDelegate,
) => Promise<StudioMannequinPoseLandmarker>;

export interface StudioMannequinPoseLandmarkerInitOptions {
  readonly signal?: AbortSignal;
  /** Fixed before model/task work. Omission selects the product-default GPU provider. */
  readonly delegate?: StudioMediaPipeVisionDelegate;
  /** Test/host injection. Production callers should leave this unset. */
  readonly factory?: StudioMannequinPoseLandmarkerFactory;
}

export interface StudioMannequinCameraRequestOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export type StudioMannequinWebcamErrorStage = "camera" | "engine" | "tracking";

function createNamedError(name: string, message: string, cause?: unknown): Error {
  const error = new Error(message);
  error.name = name;
  if (cause !== undefined) {
    (error as Error & { cause?: unknown }).cause = cause;
  }
  return error;
}

function createDisposedError(): Error {
  return createNamedError(
    "AbortError",
    "Studio mannequin pose landmarker initialization was cancelled.",
  );
}

function safelyClosePoseLandmarker(landmarker: StudioMannequinPoseLandmarker): void {
  try {
    landmarker.close();
  } catch {
    // Cleanup is best-effort. A MediaPipe close failure must never leave the camera stream running.
  }
}

export function stopStudioMannequinMediaStream(stream: MediaStream): void {
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // One faulty track must not prevent the remaining camera tracks from stopping.
      }
    });
  } catch {
    // A partially constructed browser stream can fail while enumerating tracks.
  }
}

function readErrorName(cause: unknown): string {
  if (!cause || typeof cause !== "object" || !("name" in cause)) return "";
  return String((cause as { name?: unknown }).name ?? "");
}

/** Cancellation is intentionally silent in the panel; it is caused by stop/close/unmount. */
export function isStudioMannequinWebcamAbortError(cause: unknown): boolean {
  return readErrorName(cause) === "AbortError";
}

/**
 * Converts browser/MediaPipe failures into short, actionable Korean guidance without leaking raw
 * URLs or implementation details into the interface. The original error is still logged by the
 * panel for diagnostics.
 */
export function getStudioMannequinWebcamErrorMessage(
  stage: StudioMannequinWebcamErrorStage,
  cause: unknown,
): string {
  const name = readErrorName(cause);

  if (stage === "camera") {
    if (name === "StudioMannequinInsecureContextError") {
      return "웹캠은 보안 연결(HTTPS) 또는 localhost에서만 사용할 수 있어요.";
    }
    if (name === "StudioMannequinCameraUnavailableError") {
      return "이 브라우저에서는 웹캠을 사용할 수 없어요. 최신 브라우저에서 다시 시도해 주세요.";
    }
    if (name === "StudioMannequinCameraPermissionTimeoutError") {
      return "동작 인식 엔진은 준비됐지만 카메라 권한 응답이 없어요. 주소창의 카메라 권한을 확인한 뒤 다시 시도해 주세요.";
    }
    if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") {
      return "카메라 권한이 차단됐어요. 브라우저 주소창의 카메라 권한을 허용한 뒤 다시 시도해 주세요.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "사용할 수 있는 카메라를 찾지 못했어요. 카메라 연결 상태를 확인해 주세요.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "다른 앱이 카메라를 사용 중이에요. 해당 앱을 닫고 다시 시도해 주세요.";
    }
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      return "현재 카메라가 요청한 촬영 설정을 지원하지 않아요. 다른 카메라로 다시 시도해 주세요.";
    }
    return "웹캠을 시작하지 못했어요. 카메라 연결과 브라우저 권한을 확인해 주세요.";
  }

  if (stage === "tracking") {
    return "영상에서 동작을 분석하는 중 오류가 발생했어요. 웹캠을 다시 시작해 주세요.";
  }

  if (name === "StudioMannequinPoseModelTimeoutError") {
    return "동작 인식 모델을 불러오는 데 시간이 오래 걸렸어요. 네트워크를 확인하고 다시 시도해 주세요.";
  }
  if (name === "StudioMannequinPoseModelLoadError") {
    return "동작 인식 모델을 불러오지 못했어요. 네트워크 연결을 확인하고 다시 시도해 주세요.";
  }
  if (name === "StudioMannequinVisionWasmLoadError") {
    return "브라우저가 동작 인식 엔진 파일을 불러오지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요.";
  }
  if (name === "StudioMannequinPoseEngineCreationError") {
    return "선택한 동작 인식 엔진을 준비하지 못했어요. 다른 탭을 닫고 페이지를 새로고침한 뒤 다시 시도해 주세요.";
  }
  return "실시간 동작 인식 엔진을 준비하지 못했어요. 잠시 후 다시 시도해 주세요.";
}

/**
 * Bounds the browser permission wait and releases a stream that arrives after timeout/cancel.
 * `getUserMedia()` itself has no AbortSignal, so the late-result cleanup is required to avoid
 * leaving a camera indicator or hardware device active after the panel has already stopped.
 */
export async function requestStudioMannequinCameraStream(
  requestStream: () => Promise<MediaStream>,
  options: StudioMannequinCameraRequestOptions = {},
): Promise<MediaStream> {
  if (options.signal?.aborted) throw createDisposedError();

  const requestedTimeoutMs = options.timeoutMs ?? STUDIO_MANNEQUIN_CAMERA_REQUEST_TIMEOUT_MS;
  const timeoutMs = Number.isFinite(requestedTimeoutMs)
    ? Math.max(1, requestedTimeoutMs)
    : STUDIO_MANNEQUIN_CAMERA_REQUEST_TIMEOUT_MS;
  let accepted = false;
  let settled = false;
  let resolvedStream: MediaStream | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let handleAbort: (() => void) | null = null;

  const streamPromise = Promise.resolve().then(requestStream);

  void streamPromise.then(
    (stream) => {
      resolvedStream = stream;
      if (settled && !accepted) stopStudioMannequinMediaStream(stream);
    },
    () => undefined,
  );

  const guardPromise = new Promise<never>((_resolve, reject) => {
    handleAbort = () => reject(createDisposedError());
    options.signal?.addEventListener("abort", handleAbort, { once: true });
    timeoutId = globalThis.setTimeout(() => {
      reject(
        createNamedError(
          "StudioMannequinCameraPermissionTimeoutError",
          "Timed out while waiting for the browser camera permission response.",
        ),
      );
    }, timeoutMs);
  });

  try {
    const stream = await Promise.race([streamPromise, guardPromise]);
    resolvedStream = stream;
    if (options.signal?.aborted) {
      stopStudioMannequinMediaStream(stream);
      resolvedStream = null;
      throw createDisposedError();
    }
    accepted = true;
    return stream;
  } finally {
    settled = true;
    if (!accepted && resolvedStream) stopStudioMannequinMediaStream(resolvedStream);
    if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
    if (handleAbort) options.signal?.removeEventListener("abort", handleAbort);
  }
}

async function resolveLocalVisionWasmFileset(): Promise<StudioMediaPipeVisionWasmSelection> {
  try {
    return await resolveStudioMediaPipeVisionWasmFileset();
  } catch (cause) {
    throw createNamedError(
      "StudioMannequinVisionWasmLoadError",
      "Failed to resolve the local MediaPipe Vision Wasm fileset.",
      cause,
    );
  }
}

async function fetchPoseModelBuffer(signal?: AbortSignal): Promise<Uint8Array> {
  const requestController = new AbortController();
  let timedOut = false;
  const handleParentAbort = () => requestController.abort(signal?.reason);
  if (signal?.aborted) handleParentAbort();
  else signal?.addEventListener("abort", handleParentAbort, { once: true });

  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, STUDIO_MANNEQUIN_POSE_MODEL_TIMEOUT_MS);

  try {
    const response = await fetch(STUDIO_MANNEQUIN_POSE_MODEL_URL, {
      cache: "force-cache",
      signal: requestController.signal,
    });
    if (!response.ok) {
      throw new Error(`Pose model request returned HTTP ${response.status}.`);
    }
    return new Uint8Array(await response.arrayBuffer());
  } catch (cause) {
    if (signal?.aborted) throw createDisposedError();
    if (timedOut) {
      throw createNamedError(
        "StudioMannequinPoseModelTimeoutError",
        "Timed out while downloading the mannequin pose model.",
        cause,
      );
    }
    throw createNamedError(
      "StudioMannequinPoseModelLoadError",
      "Failed to download the mannequin pose model.",
      cause,
    );
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", handleParentAbort);
  }
}

async function createStudioMannequinPoseLandmarker(
  signal?: AbortSignal,
  delegate: StudioMediaPipeVisionDelegate = "GPU",
): Promise<StudioMannequinPoseLandmarker> {
  if (signal?.aborted) throw createDisposedError();

  const [visionSelection, modelAssetBuffer] = await Promise.all([
    resolveLocalVisionWasmFileset(),
    fetchPoseModelBuffer(signal),
  ]);
  const { PoseLandmarker } = await loadStudioMediaPipeVisionModule(visionSelection.variant);
  if (signal?.aborted) throw createDisposedError();

  const poseOptions = {
    runningMode: "VIDEO",
    outputSegmentationMasks: false,
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  } as const;

  try {
    return await runStudioMediaPipeVisionTaskCreation({
      owner: "mannequin-video-pose",
      signal,
      create: () => PoseLandmarker.createFromOptions(visionSelection.fileset, {
        baseOptions: { modelAssetBuffer: modelAssetBuffer.slice(), delegate },
        ...poseOptions,
      }),
    });
  } catch (cause) {
    if (signal?.aborted) throw createDisposedError();
    throw createNamedError(
      "StudioMannequinPoseEngineCreationError",
      `Failed to create the selected ${delegate} mannequin PoseLandmarker.`,
      cause,
    );
  }
}

let cachedPoseLandmarker: StudioMannequinPoseLandmarker | null = null;
let cachedPoseLandmarkerDelegate: StudioMediaPipeVisionDelegate | null = null;
let initPoseLandmarkerPromise: Promise<StudioMannequinPoseLandmarker> | null = null;
let initPoseLandmarkerPromiseGeneration: number | null = null;
let initPoseLandmarkerPromiseDelegate: StudioMediaPipeVisionDelegate | null = null;
let poseLandmarkerGeneration = 0;

function mannequinDelegateIdentityError(): Error {
  return createNamedError(
    "StudioMannequinDelegateIdentityError",
    "The mannequin MediaPipe singleton is already owned by another delegate.",
  );
}

/**
 * Dedicated VIDEO-mode singleton for the mannequin. It deliberately does not share the VRM poser
 * singleton: stopping either surface must never close the other surface's active MediaPipe task.
 */
export async function initStudioMannequinPoseLandmarker(
  options: StudioMannequinPoseLandmarkerInitOptions = {},
): Promise<StudioMannequinPoseLandmarker> {
  if (options.signal?.aborted) throw createDisposedError();
  const delegate = options.delegate ?? "GPU";
  if (cachedPoseLandmarker) {
    if (cachedPoseLandmarkerDelegate !== delegate) {
      throw mannequinDelegateIdentityError();
    }
    return cachedPoseLandmarker;
  }
  if (initPoseLandmarkerPromise) {
    if (initPoseLandmarkerPromiseGeneration === poseLandmarkerGeneration) {
      if (initPoseLandmarkerPromiseDelegate !== delegate) {
        throw mannequinDelegateIdentityError();
      }
      return initPoseLandmarkerPromise;
    }
    // dispose 직후 재시도가 이전 MediaPipe ModuleFactory 초기화와 겹치면 전역 WASM
    // loader 상태가 경쟁한다. 이전 세대가 정리될 때까지 직렬화한 뒤 새 factory를 시작한다.
    try {
      await initPoseLandmarkerPromise;
    } catch {
      // Stale generation is expected to reject with AbortError.
    }
    if (options.signal?.aborted) throw createDisposedError();
    if (cachedPoseLandmarker) {
      if (cachedPoseLandmarkerDelegate !== delegate) {
        throw mannequinDelegateIdentityError();
      }
      return cachedPoseLandmarker;
    }
    return initStudioMannequinPoseLandmarker(options);
  }

  const generation = poseLandmarkerGeneration;
  const factory = options.factory ?? createStudioMannequinPoseLandmarker;
  const pending = (async () => {
    const landmarker = await factory(options.signal, delegate);
    if (generation !== poseLandmarkerGeneration || options.signal?.aborted) {
      safelyClosePoseLandmarker(landmarker);
      throw createDisposedError();
    }
    cachedPoseLandmarker = landmarker;
    cachedPoseLandmarkerDelegate = delegate;
    return landmarker;
  })();
  initPoseLandmarkerPromise = pending;
  initPoseLandmarkerPromiseGeneration = generation;
  initPoseLandmarkerPromiseDelegate = delegate;

  try {
    return await pending;
  } finally {
    if (initPoseLandmarkerPromise === pending) {
      initPoseLandmarkerPromise = null;
      initPoseLandmarkerPromiseGeneration = null;
      initPoseLandmarkerPromiseDelegate = null;
    }
  }
}

/** Cancels stale initialization and releases only the mannequin-owned VIDEO task. */
export function disposeStudioMannequinPoseLandmarker(): void {
  poseLandmarkerGeneration += 1;
  const landmarker = cachedPoseLandmarker;
  cachedPoseLandmarker = null;
  cachedPoseLandmarkerDelegate = null;
  // 진행 중 factory는 실제 취소할 수 없으므로 promise 권위를 유지한다. 다음 retry는 위
  // init 경로에서 settlement까지 기다려 global MediaPipe 초기화를 절대 중첩하지 않는다.
  if (landmarker) safelyClosePoseLandmarker(landmarker);
}

/**
 * MediaPipe Pose 월드 랜드마크 배열을 3D 데생 인형 관절 회전 맵으로 연산한다.
 */
export function solvePoseToMannequinJoints(
  landmarks: readonly PoseLandmark[],
  options: StudioMannequinTrackingOptions = DEFAULT_MANNEQUIN_TRACKING_OPTIONS,
): Partial<MannequinJointRotations> {
  const bones = solvePoseToVrmBones(landmarks as PoseLandmark[], {
    mirror: options.mirrorMode ?? true,
    zDamp: options.zDamp ?? 0.85,
    minVisibility: options.minVisibility ?? 0.2,
  });

  return mannequinJointsFromTracking(bones, options.hands, options.current);
}

/**
 * 앞 프레임의 자세에서 이번 프레임의 자세 쪽으로 조금씩 옮겨 떨림을 줄인다. 이번에 못 읽은 관절은 그대로 둔다.
 * `smoothing` 은 0.05(매우 부드러움)에서 1(즉각 반응)까지다.
 */
export function smoothMannequinJointRotations(
  previous: Readonly<Partial<MannequinJointRotations>>,
  current: Readonly<Partial<MannequinJointRotations>>,
  smoothing: number = WEBCAM_SMOOTHING,
): Partial<MannequinJointRotations> {
  return blendMannequinJoints(previous, current, Math.max(0.05, Math.min(1.0, smoothing)));
}

/**
 * 웹캠이 읽은 관절 쪽으로 인형을 한 프레임 옮긴다. 잠근 관절은 움직이지 않는다.
 * `standingBody` 는 두 다리가 다 보일 때만 준다. 몸이 얼마나 내려왔는지는 웹캠 좌표에 없어서, 떠 있거나
 * 묻힌 만큼을 관절과 같은 빠르기로 없앤다. 웹캠이 다리를 움직이지 않으면 높이도 그대로 둔다.
 */
export function followStudioMannequinWebcam(
  current: StudioMannequinPose,
  seen: Readonly<Partial<MannequinJointRotations>>,
  locks: StudioMannequinJointLockMap,
  standingBody?: StudioMannequinBodyParams,
): StudioMannequinPose {
  const moved = applyStudioMannequinJointLocks(current, { ...current, joints: smoothMannequinJointRotations(current.joints, seen) }, locks);
  const legsMove = (Object.keys(seen) as StudioMannequinJointId[]).some((joint) => /Leg$|Foot$/u.test(joint) && !locks[joint]);
  if (!standingBody || !legsMove || locks.pelvis) return moved;
  const spec = buildStudioMannequinSpec(standingBody);
  const lowest = (pose: StudioMannequinPose) => measureStudioMannequinBodyFloor(spec, pose).lowestY;
  const [x, y, z] = moved.pelvisOffset;
  return { ...moved, pelvisOffset: [x, y - lowest(moved) + lowest(current) * (1 - WEBCAM_SMOOTHING), z] };
}
