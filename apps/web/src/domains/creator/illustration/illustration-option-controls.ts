import type { IllustrationLocalizedText, IllustrationToolOptions } from "./illustration-tool-catalog";

export type IllustrationNumericOption = {
  [Key in keyof IllustrationToolOptions]: IllustrationToolOptions[Key] extends number ? Key : never;
}[keyof IllustrationToolOptions];

export interface IllustrationNumericControl {
  readonly key: IllustrationNumericOption;
  readonly label: IllustrationLocalizedText;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** 표시하는 도구의 controls에 포함된 항목만 사용한다. 숫자는 생성 모델의 전용 파라미터가 아니다. */
export const ILLUSTRATION_NUMERIC_CONTROLS: readonly IllustrationNumericControl[] = [
  { key: "fidelity", label: { ko: "원본 충실도", en: "Source fidelity" }, min: 0, max: 1, step: 0.01 },
  { key: "detail", label: { ko: "세부 묘사", en: "Detail" }, min: 0, max: 1, step: 0.01 },
  { key: "lineWidth", label: { ko: "선 굵기", en: "Line width" }, min: -1, max: 1, step: 0.01 },
  { key: "taper", label: { ko: "선 끝 가늘기", en: "Stroke taper" }, min: 0, max: 1, step: 0.01 },
  { key: "horizontalAngle", label: { ko: "수평 각도", en: "Horizontal angle" }, min: -180, max: 180, step: 1 },
  { key: "verticalAngle", label: { ko: "수직 각도", en: "Vertical angle" }, min: -90, max: 90, step: 1 },
  { key: "zoom", label: { ko: "화면 거리", en: "Framing zoom" }, min: 0, max: 2, step: 0.01 },
  { key: "poseStrength", label: { ko: "포즈 반영 강도", en: "Pose strength" }, min: 0, max: 1, step: 0.01 },
  { key: "lightAzimuth", label: { ko: "빛의 방향", en: "Light direction" }, min: 0, max: 360, step: 1 },
  { key: "lightElevation", label: { ko: "빛의 높이", en: "Light elevation" }, min: 0, max: 90, step: 1 },
  { key: "lightStrength", label: { ko: "명암 강도", en: "Shading strength" }, min: 0, max: 1, step: 0.01 },
  { key: "upscaleFactor", label: { ko: "확대 배율", en: "Upscale factor" }, min: 2, max: 4, step: 2 },
];

export const ILLUSTRATION_OPTION_LABELS: Readonly<Record<keyof IllustrationToolOptions, IllustrationLocalizedText>> = {
  prompt: { ko: "그림 설명", en: "Drawing instructions" },
  style: { ko: "그림 스타일", en: "Art style" },
  fidelity: { ko: "원본 충실도", en: "Source fidelity" },
  detail: { ko: "세부 묘사", en: "Detail" },
  lineWidth: { ko: "선 굵기", en: "Line width" },
  taper: { ko: "선 끝 가늘기", en: "Stroke taper" },
  seed: { ko: "생성 시드", en: "Generation seed" },
  horizontalAngle: { ko: "수평 각도", en: "Horizontal angle" },
  verticalAngle: { ko: "수직 각도", en: "Vertical angle" },
  zoom: { ko: "화면 거리", en: "Framing zoom" },
  poseStrength: { ko: "포즈 반영 강도", en: "Pose strength" },
  preserveColors: { ko: "참고 색상 유지", en: "Preserve reference colors" },
  transparentOutput: { ko: "투명 배경 출력", en: "Transparent output" },
  separateBackground: { ko: "배경 따로 나누기", en: "Separate the background" },
  lightAzimuth: { ko: "빛의 방향", en: "Light direction" },
  lightElevation: { ko: "빛의 높이", en: "Light elevation" },
  lightStrength: { ko: "명암 강도", en: "Shading strength" },
  shadowStyle: { ko: "명암 방식", en: "Shadow style" },
  upscaleFactor: { ko: "확대 배율", en: "Upscale factor" },
};
