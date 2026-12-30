import {
  STUDIO_MANNEQUIN_HAND_MODEL_URL, type StudioMannequinHandLandmarkerDetection, type StudioMannequinHandLandmarkPoint,
} from "../scene-3d/studio-mannequin-hand-tracking";
import { requestStudioMannequinCameraStream, stopStudioMannequinMediaStream } from "../scene-3d/studio-mannequin-webcam-tracking";
import { createStudioVrmVideoHandFrameResult } from "../vrm/studio-vrm-video-hand";
import { resolveStudioMediaPipeVisionWasmFileset } from "../workspace/mediapipe-vision-assets";
import { loadStudioMediaPipeVisionModule, runStudioMediaPipeVisionTaskCreation } from "../workspace/mediapipe-vision-init-arbiter";
import type { readStageHand } from "./studio-stage-hand-values";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";

type Hand = ReturnType<typeof readStageHand>;
export type StageFingerPatch = ReturnType<Hand["pose"]>;
const digits = ["Thumb", "Index", "Middle", "Ring", "Little"] as const;
const unit = (n: number) => Math.min(1, Math.max(0, n));

function digitIndex(name: string) {
  const numbered = /^HandLoRA_Bip01_[LR]_Finger([0-4])[12]?$/u.exec(name);
  if (numbered) return Number(numbered[1]);
  const lower = name.toLowerCase().replace("pinky", "little");
  return digits.findIndex(digit => lower.includes(digit.toLowerCase()));
}

/** 인식한 손은 모양만 빌린다. 좌우와 각 마디의 실제 회전축은 선택한 배역의 손이 결정한다. */
export function stageScannedFingerPose(
  detection: StudioMannequinHandLandmarkerDetection, hand: Hand, joints: readonly StageJointDescriptorLike[],
): StageFingerPatch | null {
  if (!hand.complete || detection.landmarks?.length !== 1 || detection.worldLandmarks?.length !== 1) return null;
  const screen = detection.landmarks[0];
  if (screen?.length !== 21 || screen.some(p => !p || ![p.x, p.y, p.z].every(Number.isFinite)
    || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) return null;
  const points = detection.worldLandmarks[0];
  if (points?.length !== 21 || points.some((point, index) => {
    const prev = points[index % 4 === 1 ? 0 : index - 1];
    return !point || ![point.x, point.y, point.z].every(Number.isFinite)
      || (index > 0 && (!prev || Math.hypot(point.x - prev.x, point.y - prev.y, point.z - prev.z) < 1e-5));
  })) return null;
  const { fingers, detectedSides } = createStudioVrmVideoHandFrameResult(detection, {
    mirror: false, minimumHandednessConfidence: 0.65,
  });
  const side = detectedSides[0];
  if (!side) return null;
  const degrees = (joint: string, axis = 2) => Math.abs(fingers[side + joint]?.[axis] ?? NaN) * 180 / Math.PI;
  // 무대의 쥐기·벌림 범위로 환산한다. 엄지는 끝마디가 펴져 있어도 밑마디가 손바닥 쪽으로 돌아갈 수 있다.
  const opposition = (side === "left" ? -1 : 1) * (fingers[side + "ThumbMetacarpal"]?.[1] ?? NaN);
  const thumbOpposition01 = unit(0.4 * unit(opposition) + 0.6 * (degrees("ThumbProximal") + degrees("ThumbDistal")) / 95);
  const spread01 = unit((degrees("IndexProximal", 1) + degrees("LittleProximal", 1)) / 25);
  const curls = digits.map(digit => digit === "Thumb" ? thumbOpposition01 :
    unit((degrees(digit + "Proximal") + degrees(digit + "Intermediate") + degrees(digit + "Distal")) / 222));
  if (![spread01, ...curls].every(Number.isFinite)) return null;
  const groups = new Map(joints.map(joint => [joint.key, digitIndex(joint.name)]));
  const turns = curls.flatMap((curl01, digit) => hand.pose({ curl01, spread01, thumbOpposition01 })
    .filter(joint => groups.get(joint.jointKey) === digit));
  const byKey = new Map(turns.map(turn => [turn.jointKey, turn]));
  const result = hand.keys.flatMap(key => byKey.get(key) ?? []);
  return result.length === 15 && digits.every((_, i) =>
    result.filter(turn => groups.get(turn.jointKey) === i).length === 3) ? result : null;
}

export async function openStageHandCamera(video: HTMLVideoElement, signal: AbortSignal, ended: () => void) {
  const stream = await requestStudioMannequinCameraStream(() => {
    signal.throwIfAborted();
    return navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
  }, { signal });
  const stop = () => {
    signal.removeEventListener("abort", stop);
    for (const track of stream.getVideoTracks()) track.removeEventListener("ended", ended);
    stopStudioMannequinMediaStream(stream);
    if (video.srcObject === stream) video.srcObject = null;
  };
  if (signal.aborted) { stop(); return; }
  signal.addEventListener("abort", stop, { once: true });
  for (const track of stream.getVideoTracks()) track.addEventListener("ended", ended, { once: true });
  video.srcObject = stream;
  try {
    await video.play();
  } catch (error) {
    stop();
    throw error;
  }
  if (signal.aborted) { stop(); return; }
  return stop;
}

/** 확인 전에 인식기가 실제로 읽은 각 손가락의 위치를 정지 화면 위에 표시한다. */
function drawHand(image: HTMLCanvasElement, points: readonly StudioMannequinHandLandmarkPoint[]) {
  const context = image.getContext("2d");
  if (!context) return;
  context.beginPath();
  context.lineJoin = context.lineCap = "round";
  for (let i = 1; i < points.length; i++) {
    const from = points[i % 4 === 1 ? 0 : i - 1];
    context.moveTo(from.x * image.width, from.y * image.height);
    context.lineTo(points[i].x * image.width, points[i].y * image.height);
  }
  context.strokeStyle = "#172033";
  context.lineWidth = image.width / 90;
  context.stroke();
  context.strokeStyle = "#ffffff";
  context.lineWidth = image.width / 210;
  context.stroke();
}

/** 전신 포저와 인식기를 공유하지 않는다. 정지 화면 한 장만 기기에서 읽고 계산 직후 해제한다. */
export async function scanStageHand(
  image: HTMLCanvasElement, signal: AbortSignal, hand: Hand, joints: readonly StageJointDescriptorLike[],
) {
  signal.throwIfAborted();
  const selection = await resolveStudioMediaPipeVisionWasmFileset();
  signal.throwIfAborted();
  const { HandLandmarker } = await loadStudioMediaPipeVisionModule(selection.variant);
  signal.throwIfAborted();
  const model = await fetch(STUDIO_MANNEQUIN_HAND_MODEL_URL, { signal, cache: "force-cache", credentials: "omit" });
  if (!model.ok) throw new Error("hand-model-unavailable");
  const modelAssetBuffer = new Uint8Array(await model.arrayBuffer());
  const detector = await runStudioMediaPipeVisionTaskCreation({
    owner: "vrm-photo-hand", signal,
    create: () => HandLandmarker.createFromOptions(selection.fileset, {
      baseOptions: { modelAssetBuffer, delegate: "CPU" }, runningMode: "IMAGE", numHands: 2,
    }),
  });
  try {
    signal.throwIfAborted();
    const result = detector.detect(image);
    const pose = stageScannedFingerPose(result, hand, joints);
    if (pose) drawHand(image, result.landmarks[0]);
    return pose;
  } finally {
    detector.close();
  }
}
