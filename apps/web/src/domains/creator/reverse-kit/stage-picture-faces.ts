import type { FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import { createCutFaceLandmarker } from "./reverse-cut-face-landmarker";
import { buildConfirmedPanelImportRightsForDataUrl, requireConfirmedSourceRights, validateSourceDimensions } from "./slimsam-prop-extractor";
import { detectInStagePicture, mapStagePicturePoints } from "./stage-picture-region";
import type { StagePosePicture } from "./stage-picture-pose";
import { waitForStudioVrmPhotoPosePhase } from "../vrm/studio-vrm-photo-pose-inference";
import { StudioVrmPhotoPoseError } from "../vrm/studio-vrm-photo-pose";

export type StagePictureFaceValues = Partial<Record<
  "mouth" | "jaw" | "innerBrow" | "leftEyebrow" | "rightEyebrow" | "leftEye" | "rightEye", number
>>;

export interface StagePictureFace {
  readonly x: number;
  readonly y: number;
  readonly values: StagePictureFaceValues;
}

type Channels = readonly { readonly categoryName: string; readonly score: number }[];

/** 인식기가 알려 주지 않은 부위는 중립으로 추측하지 않는다. 표정 밖의 머리·시선·신원 단서는 보관하지 않는다. */
function readChannels(channels: Channels): StagePictureFaceValues {
  const samples = new Map<string, number>();
  for (const { categoryName, score } of channels) {
    if (samples.has(categoryName) || !Number.isFinite(score) || score < 0 || score > 1) return {};
    samples.set(categoryName, score);
  }
  const values: StagePictureFaceValues = {};
  function take(field: keyof StagePictureFaceValues, names: readonly string[], read: (...args: number[]) => number) {
    const raw = names.map(name => samples.get(name));
    if (raw.every((value): value is number => value !== undefined)) values[field] = read(...raw);
  }
  take("mouth", ["mouthSmileLeft", "mouthSmileRight", "mouthFrownLeft", "mouthFrownRight"],
    (left, right, downLeft, downRight) => (left + right - downLeft - downRight) / 2);
  take("jaw", ["jawOpen"], value => value);
  take("innerBrow", ["browInnerUp", "browDownLeft", "browDownRight"], (up, l, r) => up - (l + r) / 2);
  take("leftEyebrow", ["browOuterUpLeft", "browDownLeft"], (up, down) => up - down);
  take("rightEyebrow", ["browOuterUpRight", "browDownRight"], (up, down) => up - down);
  take("leftEye", ["eyeBlinkLeft"], value => value);
  take("rightEye", ["eyeBlinkRight"], value => value);
  return values;
}

type FaceSample = {
  readonly faceLandmarks: readonly (readonly { readonly x: number; readonly y: number }[])[];
  readonly faceBlendshapes: readonly { readonly categories: Channels }[];
};

export function stagePictureFaces(result: FaceSample): StagePictureFace[] {
  const { faceLandmarks, faceBlendshapes } = result;
  if (!faceLandmarks.length) return [];
  if (faceLandmarks.length > 4 || faceLandmarks.length !== faceBlendshapes.length) {
    throw new StudioVrmPhotoPoseError("protocol");
  }
  return faceLandmarks.map((points, index) => {
    // 콧등은 각도에 영향을 받으므로 두 눈꼬리와 입꼬리의 중심을 번호의 끝점으로 쓴다.
    const anchors = [points[33], points[263], points[61], points[291]];
    if (anchors.some(p => !p || !Number.isFinite(p.x) || p.x < 0 || p.x > 1
      || !Number.isFinite(p.y) || p.y < 0 || p.y > 1)) return { x: 0.5, y: 0.5, values: {} };
    const x = anchors.reduce((sum, p) => sum + p.x, 0) / anchors.length;
    const y = anchors.reduce((sum, p) => sum + p.y, 0) / anchors.length;
    const eyeSpan = Math.hypot(points[33].x - points[263].x, points[33].y - points[263].y);
    return { x, y, values: eyeSpan > 0.005 ? readChannels(faceBlendshapes[index].categories) : {} };
  }).sort((a, b) => a.x - b.x || a.y - b.y);
}

/** 얼굴 클로즈업에는 어깨나 골반 검출이 필요하지 않다. 영상 추적과 단인 사진 캐시도 건드리지 않는다. */
export async function readStagePictureFaces(
  picture: StagePosePicture, image: HTMLImageElement, confirmed: boolean, signal: AbortSignal,
): Promise<StagePictureFace[]> {
  signal.throwIfAborted();
  requireConfirmedSourceRights(await buildConfirmedPanelImportRightsForDataUrl({
    ...picture, confirmed, note: "원고에서 얼굴 표정만 기기 내 분석",
  }));
  signal.throwIfAborted();
  const current = () => {
    signal.throwIfAborted();
    if (image.getAttribute("src") !== picture.dataUrl) throw new StudioVrmPhotoPoseError("stale-generation");
  };
  current();
  if (!image.naturalWidth) await waitForStudioVrmPhotoPosePhase(image.decode(), signal);
  current();
  validateSourceDimensions(image.naturalWidth, image.naturalHeight);
  const analyze = async () => {
    const detector = await createCutFaceLandmarker("CPU", signal, 4);
    try {
      current();
      const result: FaceLandmarkerResult = detectInStagePicture(image, picture.region, input => detector.detect(input));
      current();
      return mapStagePicturePoints(stagePictureFaces(result), picture.region);
    } finally {
      detector.close();
    }
  };
  return waitForStudioVrmPhotoPosePhase(analyze(), signal);
}
