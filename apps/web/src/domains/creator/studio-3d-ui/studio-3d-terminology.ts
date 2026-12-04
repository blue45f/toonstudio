/**
 * 통합 3D 작업실 공통 한국어 용어 사전.
 *
 * 공간 조립 -> 캐릭터 포즈 -> 카메라 컷 -> 선화 굽기의 4단계 흐름과
 * 뷰포트·인스펙터·툴바의 핵심 동작 라벨을 한 곳에서 정의해 용어 불일치와 내부 기술 토큰 노출을 막는다.
 */

export type Studio3dCanonicalStageKey = "build" | "pose" | "shot" | "ink";

export interface Studio3dStageLabelSpec {
  readonly step: "1" | "2" | "3" | "4";
  readonly fullKo: string;
  readonly shortKo: string;
  readonly en: string;
  readonly summaryKo: string;
}

export const STUDIO_3D_STAGE_LABELS: Readonly<Record<Studio3dCanonicalStageKey, Studio3dStageLabelSpec>> = Object.freeze({
  build: {
    step: "1",
    fullKo: "1 공간 조립",
    shortKo: "공간 조립",
    en: "Build Stage",
    summaryKo: "배경 세트, 가구, 가림 벽 설정을 배치해요.",
  },
  pose: {
    step: "2",
    fullKo: "2 캐릭터 포즈",
    shortKo: "캐릭터 포즈",
    en: "Character Pose",
    summaryKo: "캐릭터 체형, 표정, 관절 포즈와 턴테이블을 맞춰요.",
  },
  shot: {
    step: "3",
    fullKo: "3 카메라 컷",
    shortKo: "카메라 컷",
    en: "Camera Cut",
    summaryKo: "투시 화각, 컷 비율, 분위기 조명을 맞춘 뒤 2D 컷을 촬영해요.",
  },
  ink: {
    step: "4",
    fullKo: "4 선화 굽기",
    shortKo: "선화 굽기",
    en: "Ink & Bake",
    summaryKo: "실시간 선화·톤 추출을 확인하고 2D 원고 컷에 구워요.",
  },
});

export const STUDIO_3D_ACTION_LABELS = Object.freeze({
  groundToFloor: "바닥에 맞추기 (X)",
  groundToFloorShort: "바닥에 맞추기",
  autoHideWalls: "가림 벽 자동 숨김",
  extractLineTone: "선화·톤 추출",
  extractLineToneOn: "선화·톤 추출 켜기",
  extractLineToneOff: "선화·톤 추출 끄기",
  objectAxis: "객체 축",
  worldAxis: "공간 축",
  switchToObjectAxis: "객체 축으로 전환",
  switchToWorldAxis: "공간 축으로 전환",
  precisionModeler: "정밀 모델러",
  precisionModelerCompact: "모델러",
  openPrecisionModeler: "정밀 모델러 열기",
  expertTechInfoSummary: "전문가 기술 정보",
} as const);
