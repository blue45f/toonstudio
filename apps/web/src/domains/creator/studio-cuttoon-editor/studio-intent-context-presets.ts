/**
 * 현재 활성 도구(tool + drawMode + 3D/메뉴 상태)에 맞춰
 * 의도 기반 빠른 미리보기·점검 액션과 `/studio/toolchain` 딥링크를 매핑한다.
 */

import type { DrawMode, StudioMenu, Tool } from "../workspace/editor-tool-model";

export type IntentQuickActionKind =
  | "scroll-preview"
  | "reader-preview"
  | "storyboard-grid"
  | "continuity-check"
  | "timelapse"
  | "flip-canvas"
  | "zoom-100"
  | "toolchain-link";

export interface IntentContextPreset {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly hintKo: string;
  readonly kind: IntentQuickActionKind;
  readonly href?: string;
}

const TOOLCHAIN_QA_HREF = "/studio/toolchain?tab=visual-qa-lighting-rhythm";
const TOOLCHAIN_PATCH_HREF = "/studio/toolchain?tab=cut-timeline-patch";
const TOOLCHAIN_FIELD_HREF = "/studio/toolchain?tab=field-compatibility-script";

export function resolveStudioIntentContextPresets(input: {
  readonly tool?: Tool | string;
  readonly drawMode?: DrawMode | string;
  readonly bg3dOpen?: boolean;
  readonly menu?: StudioMenu | null | string;
}): readonly IntentContextPreset[] {
  const { tool, drawMode, bg3dOpen, menu } = input;

  if (bg3dOpen) {
    return [
      { id: "bg3d-qa", labelKo: "3D↔선화 투시 QA", labelEn: "3D-ink perspective QA", hintKo: "3D 구도와 선화 정렬 오차를 비교 검수에서 점검해요.", kind: "toolchain-link", href: TOOLCHAIN_QA_HREF },
      { id: "bg3d-scroll", labelKo: "세로 스크롤 미리보기", labelEn: "Scroll preview", hintKo: "3D 배경 컷의 모바일 스크롤 흐름을 확인해요.", kind: "scroll-preview" },
      { id: "bg3d-storyboard", labelKo: "스토리보드 그리드", labelEn: "Storyboard grid", hintKo: "전체 페이지 구도 연결을 한눈에 봐요.", kind: "storyboard-grid" },
      { id: "bg3d-continuity", labelKo: "마감·품질 검사", labelEn: "Continuity QA", hintKo: "Rights BOM과 배경 일관성을 확인해요.", kind: "continuity-check" },
      { id: "bg3d-patch", labelKo: "컷 타임라인·부분 패치", labelEn: "Cut DAG patch", hintKo: "변경된 3D 컷의 영향 범위를 추적해요.", kind: "toolchain-link", href: TOOLCHAIN_PATCH_HREF },
    ];
  }

  if (menu === "bubble" || menu === "elements") {
    return [
      { id: "text-reader", labelKo: "390px 독자 뷰", labelEn: "390px reader view", hintKo: "모바일 폰 화면에서 대사 가독성과 36px 여백을 확인해요.", kind: "reader-preview" },
      { id: "text-scroll", labelKo: "세로 스크롤 미리보기", labelEn: "Scroll preview", hintKo: "720/800px 슬라이스 경계와 말풍선 간격을 점검해요.", kind: "scroll-preview" },
      { id: "text-field", labelKo: "대사표 CSV·식자 QA", labelEn: "Dialogue CSV QA", hintKo: "번역·식자 CSV 교환과 말풍선 검수로 이동해요.", kind: "toolchain-link", href: TOOLCHAIN_FIELD_HREF },
      { id: "text-continuity", labelKo: "마감·품질 검사", labelEn: "Quality check", hintKo: "오탈자와 대사 명암비(4.5:1)를 점검해요.", kind: "continuity-check" },
      { id: "text-qa", labelKo: "리듬·노선도 작업대", labelEn: "Rhythm workbench", hintKo: "독자 리듬 심전도와 60컷 노선도를 열어요.", kind: "toolchain-link", href: TOOLCHAIN_QA_HREF },
    ];
  }

  if (tool === "select" || tool === "hand") {
    return [
      { id: "sel-storyboard", labelKo: "스토리보드 그리드", labelEn: "Storyboard grid", hintKo: "컷 배치와 페이지 전환 리듬을 격자로 점검해요.", kind: "storyboard-grid" },
      { id: "sel-scroll", labelKo: "세로 스크롤 미리보기", labelEn: "Scroll preview", hintKo: "선택·배치한 컷 간격을 모바일 폭으로 봐요.", kind: "scroll-preview" },
      { id: "sel-reader", labelKo: "독자 뷰 미리보기", labelEn: "Reader preview", hintKo: "독자 시점 스크롤과 안전 여백을 확인해요.", kind: "reader-preview" },
      { id: "sel-zoom100", labelKo: "100% 실제 해상도", labelEn: "100% actual size", hintKo: "선화 깨짐 없이 실제 픽셀 크기로 확인해요.", kind: "zoom-100" },
      { id: "sel-qa", labelKo: "비교 검수·조명 DNA", labelEn: "Visual QA & Lighting", hintKo: "2중 히트맵과 조명 DNA 동기화 작업대로 이동해요.", kind: "toolchain-link", href: TOOLCHAIN_QA_HREF },
    ];
  }

  if (drawMode === "eraser" || drawMode === "lasso-fill") {
    return [
      { id: "erase-flip", labelKo: "좌우 반전 데생 체크", labelEn: "Flip horizontal check", hintKo: "인체와 얼굴 균형을 거울 반전으로 즉시 확인해요.", kind: "flip-canvas" },
      { id: "erase-zoom100", labelKo: "100% 루페 확대", labelEn: "100% loupe check", hintKo: "지우기 잔여 픽셀이나 틈을 1:1 픽셀로 점검해요.", kind: "zoom-100" },
      { id: "erase-continuity", labelKo: "마감·품질 검사", labelEn: "Quality check", hintKo: "누락된 레이어와 채색 틈을 검사해요.", kind: "continuity-check" },
      { id: "erase-scroll", labelKo: "세로 스크롤 미리보기", labelEn: "Scroll preview", hintKo: "컷 전환 흐름을 즉시 미리 봐요.", kind: "scroll-preview" },
      { id: "erase-qa", labelKo: "2중 히트맵 비교 검수", labelEn: "Dual heatmap QA", hintKo: "수정 전·후 픽셀 및 엣지 변화를 확인해요.", kind: "toolchain-link", href: TOOLCHAIN_QA_HREF },
    ];
  }

  // 기본 작화·선화(pen / shape / pixel)
  return [
    { id: "draw-flip", labelKo: "좌우 반전 균형 체크", labelEn: "Flip horizontal check", hintKo: "선화 균형과 시선 흐름을 좌우 반전해 확인해요.", kind: "flip-canvas" },
    { id: "draw-scroll", labelKo: "세로 스크롤 미리보기", labelEn: "Scroll preview", hintKo: "방금 그린 컷을 모바일 세로 흐름으로 바로 봐요.", kind: "scroll-preview" },
    { id: "draw-reader", labelKo: "독자 뷰 미리보기", labelEn: "Reader preview", hintKo: "390px 폰 화면 안전 여백과 컷 호흡을 확인해요.", kind: "reader-preview" },
    { id: "draw-timelapse", labelKo: "타임랩스 확인", labelEn: "Timelapse", hintKo: "작업 과정 타임랩스 녹화를 열어요.", kind: "timelapse" },
    { id: "draw-storyboard", labelKo: "스토리보드 그리드", labelEn: "Storyboard grid", hintKo: "전체 페이지 연결과 장면 밀도를 한눈에 봐요.", kind: "storyboard-grid" },
    { id: "draw-qa", labelKo: "비교 검수·조명·리듬", labelEn: "QA · Lighting · Rhythm", hintKo: "4축 QA·조명 60컷 동기화·노선도로 이동해요.", kind: "toolchain-link", href: TOOLCHAIN_QA_HREF },
  ];
}
