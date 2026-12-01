/**
 * `StcFaceAnalysisProvider` 의 첫 구현 — 기기 안 MediaPipe FaceLandmarker(얼굴 파츠 추천 G05 와 같은 추출기).
 *
 * STC_PROVIDER_REQUIREMENTS 대응: 사진은 기기를 벗어나지 않고(전송 · 보존 · 학습 없음, 비용 없음), 출력은
 * StcFaceFeatureProfile 스키마뿐이며, 얼굴 인식 · 신원 식별을 하지 않는다. 얼굴을 못 찾거나 신뢰도가 낮으면 null 을
 * 돌려 흐름이 수동 확인으로 이어진다. 분석기 · 모델은 analyze 를 처음 부를 때만 불러온다.
 */
import type { StcFaceAnalysisProvider, StcFaceFeatureProfile } from "./stc-guided-flow";

export const ON_DEVICE_STC_FACE_PROVIDER_ID = "toonstudio-on-device-face-landmarker";

async function analyze(previewRef: string): Promise<StcFaceFeatureProfile | null> {
  const response = await fetch(previewRef);
  const blob = await response.blob();
  const [{ detectCharacterFaceMatchKeypoints }, { analyzeFaceMatchKeypoints, buildFaceMatchReport }, index, { stcProfileFromFaceMatchReport }] = await Promise.all([
    import("./character-face-match-landmarker"),
    import("./character-face-match-analysis"),
    import("./character-face-match-index.json"),
    import("./character-face-match-stc-profile"),
  ]);
  const detection = await detectCharacterFaceMatchKeypoints(blob);
  if (detection.status !== "found") return null;
  const analysis = analyzeFaceMatchKeypoints({
    keypoints: detection.keypoints,
    source: "detected",
    imageWidth: detection.width,
    imageHeight: detection.height,
  });
  if (!analysis || analysis.suggestManual) return null;
  const report = buildFaceMatchReport(index.default as Parameters<typeof buildFaceMatchReport>[0], analysis, "photo");
  return stcProfileFromFaceMatchReport(report);
}

export function createOnDeviceStcFaceAnalysisProvider(): StcFaceAnalysisProvider {
  return Object.freeze({
    id: ON_DEVICE_STC_FACE_PROVIDER_ID,
    async analyze(input: { readonly previewRef: string }) {
      try {
        return await analyze(input.previewRef);
      } catch {
        return null;
      }
    },
  });
}
