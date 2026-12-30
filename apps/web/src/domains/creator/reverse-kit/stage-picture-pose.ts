import {
  admitStudioVrmPhotoPoseFile, createStudioVrmPhotoPoseInferenceResult, inspectStudioVrmPhotoPoseImage,
  STUDIO_VRM_PHOTO_POSE_LIMITS, StudioVrmPhotoPoseError, type StudioVrmPhotoPoseInferenceResult,
} from "../vrm/studio-vrm-photo-pose";
import { buildConfirmedPanelImportRightsForDataUrl, requireConfirmedSourceRights, validateSourceDimensions } from "./slimsam-prop-extractor";

import { detectInStagePicture, mapStagePicturePoints, type StagePictureRegion } from "./stage-picture-region";

export interface StagePosePicture {
  readonly region?: StagePictureRegion;
  readonly dataUrl: string;
  readonly fileName: string;
  readonly width: number;
  readonly height: number;
}

function readPictureFile(file: Blob, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(signal.reason);
    reader.onloadend = () => signal.removeEventListener("abort", abort);
    reader.readAsDataURL(file);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/** 원고에서 렌더한 PNG 또는 기기 파일의 실제 형식과 픽셀 수를 미리보기 전에 확인한다. */
export async function readStagePosePicture(source: File | string, signal: AbortSignal): Promise<StagePosePicture> {
  signal.throwIfAborted();
  const { mimeType, fileName } = typeof source === "string"
    ? { mimeType: "image/png" as const, fileName: "selection.png" }
    : admitStudioVrmPhotoPoseFile(source);
  const dataUrl = typeof source === "string" ? source : await readPictureFile(
    source.type === mimeType ? source : source.slice(0, source.size, mimeType), signal,
  );
  signal.throwIfAborted();
  const prefix = "data:" + mimeType + ";base64,";
  if (!dataUrl.startsWith(prefix) || dataUrl.length - prefix.length > 4 * Math.ceil(STUDIO_VRM_PHOTO_POSE_LIMITS.maxFileBytes / 3)) {
    throw new Error("invalid-picture");
  }
  // PNG의 크기는 첫 24바이트에 있다. JPEG는 EXIF 뒤에 크기가 나올 수 있다.
  const encoded = dataUrl.slice(prefix.length, mimeType === "image/png" ? prefix.length + 32 : undefined);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < bytes.length; index++) bytes[index] = binary.charCodeAt(index);
  const { width, height } = inspectStudioVrmPhotoPoseImage(bytes, mimeType);
  validateSourceDimensions(width, height);
  return { dataUrl, fileName, width, height };
}

export interface StagePictureBody {
  readonly x: number;
  readonly y: number;
  readonly bones: StudioVrmPhotoPoseInferenceResult["bones"];
  readonly confidence: Pick<StudioVrmPhotoPoseInferenceResult["confidence"], "groups" | "lowConfidenceGroups">;
}

function locateBody({ normalizedLandmarks: points, confidence, bones }: StudioVrmPhotoPoseInferenceResult): StagePictureBody {
  // 손을 멀리 뻗어도 번호는 몸통에 머문다. 상반신만 보이면 어깨를 기준으로 한다.
  const torso = [11, 12, 23, 24].map(index => points[index])
    .filter(p => Math.min(p.visibility ?? 1, p.presence ?? 1) >= 0.5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
  const center = (axis: "x" | "y") => torso.reduce((sum, p) => sum + p[axis], 0) / torso.length;
  return {
    x: torso.length ? center("x") : 0.5,
    y: torso.length ? center("y") : 0.5,
    bones: torso.length ? bones : {},
    confidence: { groups: confidence.groups, lowConfidenceGroups: confidence.lowConfidenceGroups },
  };
}

/** 미리보기 한 장에서 한 번만 검출한다. 원본과 관절 배열은 후보 목록에 담지 않는다. */
export async function extractStagePictureBodies(
  picture: StagePosePicture, image: HTMLImageElement, confirmed: boolean, signal: AbortSignal,
): Promise<StagePictureBody[]> {
  signal.throwIfAborted();
  requireConfirmedSourceRights(await buildConfirmedPanelImportRightsForDataUrl({
    ...picture, confirmed, note: "원고에서 몸 자세만 기기 내 분석",
  }));
  signal.throwIfAborted();
  if (image.getAttribute("src") !== picture.dataUrl) throw new StudioVrmPhotoPoseError("stale-generation");
  const [{ withStagePicturePoseDetector }, { waitForStudioVrmPhotoPosePhase }] = await Promise.all([
    import("../vrm/studio-vrm-webcam-tracking"), import("../vrm/studio-vrm-photo-pose-inference"),
  ]);
  signal.throwIfAborted();
  if (!image.naturalWidth) await waitForStudioVrmPhotoPosePhase(image.decode(), signal);
  validateSourceDimensions(image.naturalWidth, image.naturalHeight);
  signal.throwIfAborted();
  return waitForStudioVrmPhotoPosePhase(withStagePicturePoseDetector(signal, detector => {
    if (image.getAttribute("src") !== picture.dataUrl) throw new StudioVrmPhotoPoseError("stale-generation");
    const result = detectInStagePicture(image, picture.region, input => detector.detect(input));
    try {
      signal.throwIfAborted();
      const { landmarks, worldLandmarks } = result;
      if (!Array.isArray(landmarks) || !Array.isArray(worldLandmarks)
        || landmarks.length > 4 || landmarks.length !== worldLandmarks.length) throw new StudioVrmPhotoPoseError("protocol");
      const bodies = Array.from(landmarks, (person, index) => locateBody(createStudioVrmPhotoPoseInferenceResult(
        1, { landmarks: [person], worldLandmarks: [worldLandmarks[index]] }, { mirror: false, minimumVisibility: 0.5 },
      )));
      return mapStagePicturePoints(bodies.sort((a, b) => a.x - b.x || a.y - b.y), picture.region);
    } finally {
      if ("close" in result && typeof result.close === "function") result.close();
    }
  }), signal);
}
