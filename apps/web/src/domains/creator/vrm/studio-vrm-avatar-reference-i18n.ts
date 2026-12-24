/** 참고 이미지로 스타일을 찾는 구역의 ko/en 문구. 분석 오류의 한국어 정본은 `StudioVrmAvatarReferenceError`다. */
import {
  StudioVrmAvatarReferenceError,
  type StudioVrmAvatarReferenceErrorCode,
} from "./studio-vrm-avatar-reference-recommendation";
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

export const { useText: useAvatarReferenceText, textNow: avatarReferenceTextNow } = defineStudioVrmTexts("studio.vrmAvatarReference.", {
  title: "참고 이미지로 스타일 찾기",
  intro: "이미지 전체 특징과 프리셋 기준을 비교해 가까운 시작점을 제안해요. 추천은 자동 적용되지 않아요.",
  privacy: "JPG, PNG, WebP를 메모리의 전용 Worker에서만 분석해요. 원본 이미지와 픽셀은 프로젝트·브라우저 저장소·서버에 남기지 않아요.",
  catalogueLoadingHint: "Forge를 사용할 때만 작은 기준 파일을 확인해요.",
  catalogueNetwork: "추천 기준을 불러오지 못했어요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
  catalogueAborted: "추천 기준 불러오기가 중단됐어요. 다시 시도해 주세요.",
  catalogueUnverified: "추천 기준 파일을 안전하게 검증하지 못했어요. 다시 시도해 주세요.",
  consent: "MediaPipe 분석과 아래 메타데이터 처리 가능성을 확인하고 동의해요.",
  consentDetail: "이미지 픽셀은 이 기기의 메모리 Worker에서 처리되고 업로드되지 않아요. Google MediaPipe API는 앱 식별자, 처리 매체의 일반적 특성, 추론·세션 수, 호스트 환경 같은 이용·성능 메타데이터를 처리할 수 있어요. 동의하지 않아도 프리셋을 직접 선택할 수 있어요.",
  terms: "MediaPipe API 약관",
  pickLabel: "아바타 스타일 참고 이미지 선택",
  comparing: "이미지 비교 중",
  pickAnother: "다른 이미지 비교",
  pick: "참고 이미지 선택",
  results: "추천 아바타 프리셋",
  previewing: "추천 스타일을 임시로 보고 있어요. 아직 프로젝트와 되돌리기 기록에는 반영되지 않았어요.",
  restore: "원래대로",
  closest: "가까운 프리셋",
  closestHint: "전체 이미지 특징 기준 · 인물 식별 용도 아님",
  referenceCount: "기준 {count}개",
  resultPreview: "{name} 추천 미리보기",
  similarity: "{percent}% 유사",
  previewPreset: "{name} 프리셋 미리 보기",
  preview: "미리 보기",
  applyPreset: "{name} 프리셋 적용",
  apply: "적용",
  technical: "분석 기술 정보",
}, {
  title: "Find a style from a reference image",
  intro: "Compares the whole image with the presets and suggests close starting points. Suggestions are not applied automatically.",
  privacy: "JPG, PNG, and WebP images are analyzed only in memory, in a dedicated worker. The original image and its pixels are not kept in the project, in browser storage, or on a server.",
  catalogueLoadingHint: "A small reference file is checked only while you use avatar sculpting.",
  catalogueNetwork: "Couldn’t load the recommendation criteria. Check your network connection and try again.",
  catalogueAborted: "Loading the recommendation criteria was interrupted. Try again.",
  catalogueUnverified: "Couldn’t verify the recommendation criteria file safely. Try again.",
  consent: "I have read and agree to the MediaPipe analysis and to the possible processing of the metadata below.",
  consentDetail: "Image pixels are processed in an in-memory worker on this device and are not uploaded. The Google MediaPipe API may process usage and performance metadata, such as the app identifier, general traits of the processed media, inference and session counts, and the host environment. You can still choose presets yourself without agreeing.",
  terms: "MediaPipe API terms",
  pickLabel: "Choose a reference image for the avatar style",
  comparing: "Comparing image",
  pickAnother: "Compare another image",
  pick: "Choose reference image",
  results: "Suggested avatar presets",
  previewing: "You are previewing a suggested style. It is not in the project or undo history yet.",
  restore: "Go back",
  closest: "Closest presets",
  closestHint: "Based on the whole image · Not for identifying people",
  referenceCount: "References: {count}",
  resultPreview: "Preview of suggested preset {name}",
  similarity: "{percent}% match",
  previewPreset: "Preview preset {name}",
  preview: "Preview",
  applyPreset: "Apply preset {name}",
  apply: "Apply",
  technical: "Technical details of the analysis",
});

const ERRORS_EN: Readonly<Record<StudioVrmAvatarReferenceErrorCode, string>> = {
  aborted: "Reference image analysis was canceled.",
  "catalogue-unavailable": "The verified recommendation criteria for avatar presets are not ready yet.",
  "decode-failed": "Couldn’t read the image. Choose an undamaged JPG, PNG, or WebP.",
  disposed: "This reference image analyzer has closed and can’t be used again.",
  "file-invalid": "JPG, PNG, and WebP images must be 16 MB or smaller and within the safe pixel range.",
  "inference-failed": "Couldn’t compare the image. Try another one.",
  "model-unavailable": "Couldn’t prepare the MediaPipe image embedding model. Check your network connection.",
  protocol: "Couldn’t safely verify the source and structure of the suggestions.",
  "stale-generation": "You chose a newer image, so the earlier suggestions were not used.",
  timeout: "Image analysis timed out. Try a smaller image.",
  "unsupported-browser": "This browser doesn’t support safe image analysis in a worker.",
  "worker-failed": "Couldn’t start the image suggestion worker.",
};

const ERRORS_KO = Object.fromEntries((Object.keys(ERRORS_EN) as StudioVrmAvatarReferenceErrorCode[])
  .map((code) => [code, new StudioVrmAvatarReferenceError(code).message])) as Record<StudioVrmAvatarReferenceErrorCode, string>;

export const { useText: useAvatarReferenceErrorText } = defineStudioVrmTexts("studio.vrmAvatarReferenceErrors.", ERRORS_KO, ERRORS_EN);
