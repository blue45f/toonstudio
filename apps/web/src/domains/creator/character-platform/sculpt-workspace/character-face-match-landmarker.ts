/**
 * 얼굴 파츠 추천(G05) — 참고 이미지 한 장에서 얼굴 표식점 찾기(기기 안).
 *
 * 웹캠 표정 추적과 같은 MediaPipe FaceLandmarker 모델 · WASM 자산 · 초기화 중재자를 쓰되, 정지 이미지라 IMAGE 모드의
 * 별도 작업(`vrm-photo-face`)을 둔다(사진 포즈의 IMAGE 작업과 같은 이유: 웹캠 VIDEO 싱글턴은 모드를 바꿀 수 없다).
 * 메인 스레드에서 돈다. 웹 워커로 옮기려면 워커 전용 WASM 자산 고정과 초기화 중재자가 따로 필요해 이번 범위에서
 * 제외했다(이미지 한 장 · 1024px 이하라 한 번 수십~수백 ms).
 *
 * 이미지는 축소 캔버스로 한 번 읽고 바로 놓는다. 픽셀 · 표식점 원본은 보관하지 않고 기술자에 필요한 점만 돌려준다.
 * 모델 파일은 웹캠과 같은 주소에서 받는다(모델 카드 · 라이선스 · SHA-256: docs/studio/character-shaper.md).
 */
import { resolveStudioMediaPipeVisionWasmFileset } from "../../workspace/mediapipe-vision-assets";
import {
  loadStudioMediaPipeVisionModule,
  runStudioMediaPipeVisionTaskCreation,
  type StudioMediaPipeVisionFaceLandmarker,
} from "../../workspace/mediapipe-vision-init-arbiter";

import { faceMatchKeypointsFromLandmarks, type FaceMatchKeypoints } from "./character-face-match-descriptors";

export const CHARACTER_FACE_MATCH_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

/** 분석용으로 줄이는 긴 변. 표식점 정확도와 처리 시간의 절충. */
const MAX_EDGE = 1024;

export type FaceMatchDetection =
  | { readonly status: "found"; readonly keypoints: FaceMatchKeypoints; readonly width: number; readonly height: number }
  | { readonly status: "no-face"; readonly width: number; readonly height: number }
  | { readonly status: "unreadable" }
  | { readonly status: "engine-failed"; readonly message: string };

let cached: StudioMediaPipeVisionFaceLandmarker | null = null;
let pending: Promise<StudioMediaPipeVisionFaceLandmarker> | null = null;
let generation = 0;

async function createLandmarker(): Promise<StudioMediaPipeVisionFaceLandmarker> {
  const selection = await resolveStudioMediaPipeVisionWasmFileset();
  const { FaceLandmarker } = await loadStudioMediaPipeVisionModule(selection.variant);
  return runStudioMediaPipeVisionTaskCreation({
    owner: "vrm-photo-face",
    create: () => FaceLandmarker.createFromOptions(selection.fileset, {
      baseOptions: { modelAssetPath: CHARACTER_FACE_MATCH_MODEL_URL, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    }),
  });
}

function landmarker(): Promise<StudioMediaPipeVisionFaceLandmarker> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  const owner = generation;
  const next = createLandmarker().then((created) => {
    if (owner !== generation) {
      created.close();
      throw new Error("얼굴 분석기를 닫는 중이에요.");
    }
    cached = created;
    return created;
  }).finally(() => {
    if (pending === next) pending = null;
  });
  pending = next;
  return next;
}

/** 셰이퍼를 닫거나 추천 영역이 사라질 때 모델 메모리를 놓는다. */
export function disposeCharacterFaceMatchLandmarker(): void {
  generation += 1;
  const active = cached;
  cached = null;
  pending = null;
  try {
    active?.close();
  } catch {
    // 닫기 실패는 다음 분석에서 새 작업을 만드는 것으로 충분하다.
  }
}

async function readScaledCanvas(file: Blob): Promise<HTMLCanvasElement | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close?.();
  }
}

/**
 * 이미지에서 얼굴 하나의 표식점을 찾는다. 좌표는 긴 변 1024px 이하로 줄인 분석 캔버스의 픽셀이다
 * (`readCharacterFaceMatchImageSize` · 수동 점 화면과 같은 좌표계).
 * 실패는 예외가 아니라 상태로 돌려준다.
 */
export async function detectCharacterFaceMatchKeypoints(file: Blob, signal?: AbortSignal): Promise<FaceMatchDetection> {
  let canvas: HTMLCanvasElement | null;
  try {
    canvas = await readScaledCanvas(file);
  } catch {
    return { status: "unreadable" };
  }
  if (!canvas) return { status: "unreadable" };
  const { width, height } = canvas;
  try {
    const task = await landmarker();
    if (signal?.aborted) return { status: "engine-failed", message: "분석을 취소했어요." };
    const result = task.detect(canvas);
    const landmarks = result.faceLandmarks[0];
    const keypoints = landmarks ? faceMatchKeypointsFromLandmarks(landmarks, width, height) : null;
    return keypoints ? { status: "found", keypoints, width, height } : { status: "no-face", width, height };
  } catch (error) {
    return { status: "engine-failed", message: error instanceof Error ? error.message : "얼굴 분석기를 준비하지 못했어요." };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 수동 점 화면용 이미지 크기(분석 좌표와 같은 축소 크기). */
export async function readCharacterFaceMatchImageSize(file: Blob): Promise<{ readonly width: number; readonly height: number } | null> {
  if (typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const size = { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) };
    bitmap.close?.();
    return size;
  } catch {
    return null;
  }
}
