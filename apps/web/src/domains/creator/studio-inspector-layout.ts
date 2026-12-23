import {
  studioSearchTextMatches,
  tokenizeStudioSearchQuery,
} from "./workspace/search-text";

import type { StudioInspectorFocusTarget } from "./studio-inspector-focus";

export const STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY =
  "toonspectrum:studio:inspector-layout:v1";
export const STUDIO_INSPECTOR_PRIMARY_SECTIONS = [
  "properties", "layers", "document", "publish",
] as const;
export const STUDIO_INSPECTOR_PRIMARY_TABS = [
  "layers", "properties", "document",
] as const;
export const STUDIO_IMAGE_INSPECTOR_SECTIONS = [
  "quick", "fill", "transform", "retouch", "mask",
] as const;
export const STUDIO_DOCUMENT_INSPECTOR_SECTIONS = [
  "canvas", "grade", "navigator",
] as const;

export type StudioInspectorPrimarySection =
  (typeof STUDIO_INSPECTOR_PRIMARY_SECTIONS)[number];
export type StudioInspectorPrimaryTab =
  (typeof STUDIO_INSPECTOR_PRIMARY_TABS)[number];
export type StudioImageInspectorSection =
  (typeof STUDIO_IMAGE_INSPECTOR_SECTIONS)[number];
export type StudioDocumentInspectorSection =
  (typeof STUDIO_DOCUMENT_INSPECTOR_SECTIONS)[number];

export interface StudioInspectorLayout {
  primary: StudioInspectorPrimarySection;
  image: StudioImageInspectorSection;
  document: StudioDocumentInspectorSection;
}
export interface StudioInspectorRoute {
  primary: StudioInspectorPrimarySection;
  image?: StudioImageInspectorSection;
  document?: StudioDocumentInspectorSection;
}
export interface StudioInspectorStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface StudioInspectorActionContext {
  hasSelection: boolean;
  selectedType: string | null;
  drawing: boolean;
  drawingToolPropertiesAvailable?: boolean;
  imageToolsAvailable?: boolean;
  /** 고른 요소가 컷 안에 들어 있다. */
  insideCut?: boolean;
}
export interface StudioInspectorAction {
  id: string;
  label: string;
  description: string;
  keywords: readonly string[];
  route: StudioInspectorRoute;
  kind?: "panel" | "property" | "tool";
  path?: string;
  focusTarget?: StudioInspectorFocusTarget;
}

/**
 * 기본 탭은 레이어다. 포토샵·클립스튜디오처럼 "지금 뭘 편집 중인지"(레이어)가
 * 패널을 열자마자 보여야 하고, 선택 항목 속성은 선택·도구 전환 동선이 명시적으로
 * 라우팅한다. 저장된 사용자 레이아웃은 normalize 가 그대로 보존하므로 이 기본값은
 * 신규·미저장 세션에만 적용된다.
 */
export const DEFAULT_STUDIO_INSPECTOR_LAYOUT: StudioInspectorLayout = {
  primary: "layers",
  image: "quick",
  document: "canvas",
};

function includesValue<Value extends string>(values: readonly Value[], value: unknown): value is Value {
  return typeof value === "string" && values.includes(value as Value);
}

export function normalizeStudioInspectorLayout(value: unknown): StudioInspectorLayout {
  if (!value || typeof value !== "object") return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  const candidate = value as Partial<StudioInspectorLayout>;
  return {
    primary: includesValue(STUDIO_INSPECTOR_PRIMARY_SECTIONS, candidate.primary)
      ? candidate.primary : DEFAULT_STUDIO_INSPECTOR_LAYOUT.primary,
    image: includesValue(STUDIO_IMAGE_INSPECTOR_SECTIONS, candidate.image)
      ? candidate.image : DEFAULT_STUDIO_INSPECTOR_LAYOUT.image,
    document: includesValue(STUDIO_DOCUMENT_INSPECTOR_SECTIONS, candidate.document)
      ? candidate.document : DEFAULT_STUDIO_INSPECTOR_LAYOUT.document,
  };
}

export function loadStudioInspectorLayout(
  storage: StudioInspectorStorage | null | undefined,
): StudioInspectorLayout {
  if (!storage) return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  try {
    const raw = storage.getItem(STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY);
    return raw ? normalizeStudioInspectorLayout(JSON.parse(raw)) : { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  } catch {
    return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  }
}

export function saveStudioInspectorLayout(
  storage: StudioInspectorStorage | null | undefined,
  layout: StudioInspectorLayout,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY,
      JSON.stringify(normalizeStudioInspectorLayout(layout)),
    );
  } catch {
    // 작업공간 선호 저장이 막혀도 편집 자체는 계속되어야 한다.
  }
}

export function navigateStudioInspector(
  current: StudioInspectorLayout,
  route: StudioInspectorRoute,
): StudioInspectorLayout {
  return normalizeStudioInspectorLayout({
    ...current,
    primary: route.primary,
    ...(route.image ? { image: route.image } : {}),
    ...(route.document ? { document: route.document } : {}),
  });
}

function action(
  id: string,
  label: string,
  description: string,
  keywords: readonly string[],
  route: StudioInspectorRoute,
  kind: "panel" | "property" | "tool",
  path: string,
  focusTarget?: StudioInspectorFocusTarget,
): StudioInspectorAction {
  return { id, label, description, keywords, route, kind, path, ...(focusTarget ? { focusTarget } : {}) };
}

const ALWAYS_AVAILABLE_ACTIONS: readonly StudioInspectorAction[] = [
  action("layers", "레이어", "레이어 순서, 그룹, 표시, 잠금을 관리해요.", ["layer", "folder", "그룹", "잠금", "표시", "참조"], { primary: "layers" }, "panel", "레이어"),
  action("canvas", "캔버스 설정", "배경, 높이, 여백, 그리드, 가이드를 조절해요.", ["canvas", "배경색", "높이", "gutter", "그리드 격자 표시", "정렬 가이드 (스냅)", "웹툰 규격 가이드"], { primary: "document", document: "canvas" }, "panel", "페이지"),
  action("grade", "페이지 색보정", "페이지 전체의 밝기, 대비, 채도, 무드를 조절해요.", ["grade", "color", "밝기", "대비", "채도", "무드", "비네트"], { primary: "document", document: "grade" }, "panel", "페이지 › 색상 보정"),
  action("navigator", "미니맵·탐색", "긴 웹툰 페이지에서 지금 위치를 보고 이동해요.", ["navigator", "minimap", "미니맵", "이동", "스크롤"], { primary: "document", document: "navigator" }, "panel", "페이지 › 긴 원고 미니맵"),
  action("publish", "작품 정보", "초안 저장과 게시에 함께 쓰는 제목, 설명, 태그를 입력해요.", ["publish", "게시", "작품", "제목", "설명", "태그", "업로드"], { primary: "publish" }, "panel", "게시 준비 › 작품 정보"),
  action("canvas-resize", "캔버스 크기", "페이지 높이와 여백, 크기를 바꾸는 방식을 조절해요.", ["canvas", "resize", "height", "캔버스", "높이", "크기", "패널 여백", "컷 간격", "gutter"], { primary: "document", document: "canvas" }, "property", "페이지 › 크기·여백", "canvas.resize"),
  action("canvas-guides", "가이드와 스냅", "가로·세로 가이드를 놓고 퍼센트로 자리를 정해요. 정렬 안내선도 켜요.", ["guide", "snap", "가이드", "스냅", "맞춤", "퍼센트 가이드", "정렬 안내선"], { primary: "document", document: "canvas" }, "property", "페이지 › 가이드선", "canvas.guide-lines"),
  action("canvas-surface", "배경·종이 질감", "종이 질감과 배경색, 그라디언트 배경을 골라요.", ["paper", "texture", "background", "gradient", "용지", "종이 질감", "배경색", "그라디언트 배경"], { primary: "document", document: "canvas" }, "property", "페이지 › 배경·종이 질감", "canvas.surface"),
  action("canvas-style", "만화/웹툰 연출 스타일", "컷 테두리와 말풍선의 기본 모양을 출판만화, 소프트, 비비드 가운데 골라요.", ["style", "theme", "스타일", "테마", "출판만화", "소프트", "비비드"], { primary: "document", document: "canvas" }, "property", "페이지 › 만화/웹툰 연출 스타일", "canvas.style"),
];

const IMAGE_ACTIONS: readonly StudioInspectorAction[] = [
  action("image-quick", "이미지 빠른 수정", "레이어 복원, 배경 제거, AI 채색, 팔레트, 기본 보정을 열어요.", ["image", "quick", "레이어 복원", "분리", "배경 제거", "ai", "채색", "팔레트", "보정"], { primary: "properties", image: "quick" }, "tool", "대상 › 이미지 › 빠른 수정"),
  action("image-fill", "채우기·선화", "참조 레이어 채우기와 선화 정리를 열어요.", ["fill", "bucket", "paint", "채우기", "선화", "틈 닫기", "참조"], { primary: "properties", image: "fill" }, "tool", "대상 › 이미지 › 채우기·선화"),
  action("image-transform", "크기·회전", "이미지 자르기, 크기 조절, 회전, 퍼펫 변형을 열어요.", ["transform", "crop", "warp", "크롭·변형", "크롭", "자르기", "퍼펫", "변형"], { primary: "properties", image: "transform" }, "tool", "선택 항목 › 이미지 › 크기·회전"),
  action("image-retouch", "선택·보정", "부분 선택, 자동 선택, 색 경계 섞기, 복제 브러시, 복원 브러시를 열어요.", ["retouch", "selection", "wand", "smudge", "heal", "clone", "선택·리터치", "픽셀 도구", "선택", "마술봉", "스머지", "복원"], { primary: "properties", image: "retouch" }, "tool", "선택 항목 › 이미지 › 선택·보정"),
  action("image-mask", "원본 유지하고 가리기", "레이어 마스크", ["mask", "레이어 마스크", "마스크", "비파괴", "반전", "페인팅", "가리기"], { primary: "properties", image: "mask" }, "tool", "선택 항목 › 이미지 › 원본 유지하고 가리기"),
];

export function studioInspectorActions(context: StudioInspectorActionContext): readonly StudioInspectorAction[] {
  const contextual: StudioInspectorAction[] = [];
  if (context.hasSelection) {
    contextual.push(action("selection-properties", "선택 요소 속성", "선택한 요소의 기본 설정, 배치, 스타일을 열어요.", ["properties", "inspector", "속성", "선택", "배치", "스타일", "글자 편집", "대사 편집"], { primary: "properties" }, "property", "대상 › 선택 요소"));
    if (context.selectedType === "text") {
      contextual.push(action("text-fill", "글자 채우기 스타일", "글자색, 그라디언트, 패턴 채우기를 설정해요.", ["text fill", "font color", "글자색", "채우기", "그라디언트", "패턴"], { primary: "properties" }, "property", "대상 › 글자 › 채우기", "element.text-fill"));
    }
    if (context.selectedType === "text" || context.selectedType === "bubble") {
      contextual.push(
        action("typography", "글꼴", "글꼴, 크기, 굵기, 기울임을 골라요. 외곽선과 그림자는 외형에, 곡선 텍스트는 고급 조판에 있어요.", ["typography", "font", "타이포그래피", "글꼴", "폰트", "크기", "굵게", "기울임"], { primary: "properties" }, "property", "대상 › 글자 › 글꼴", "element.typography"),
        action("text-align", "문단 · 정렬과 자간·행간", "가로 정렬, 세로 쓰기, 자간과 행간, 말풍선 맞춤을 설정해요.", ["align", "vertical", "letter spacing", "line height", "정렬", "왼쪽", "가운데", "오른쪽", "세로 쓰기", "자간", "행간", "문단"], { primary: "properties" }, "property", "대상 › 글자 › 문단", "element.text-align"),
      );
    }
    contextual.push(action("selection-layout", "위치·크기", "선택한 요소의 위치, 크기, 회전, 배치 제약을 바꿔요.", ["layout", "position", "size", "rotation", "x", "y", "width", "height", "위치", "크기", "회전", "배치"], { primary: "properties" }, "property", "대상 › 배치", "selection.geometry"));
    if (context.selectedType !== null) {
      contextual.push(action("selection-order-align", "순서·캔버스 정렬", "앞뒤 순서, 페이지 정렬, 복제, 삭제를 관리해요.", ["order", "align", "arrange", "캔버스 정렬", "정렬", "순서", "앞으로", "뒤로", "복제"], { primary: "properties" }, "property", "대상 › 정렬·순서", "element.order-align"));
    }
  } else if (context.drawing) {
    contextual.push(action("drawing-properties", "그리기 도구 설정", "브러시, 지우개, 도형, 필압, 그리기 보조 설정을 열어요.", ["draw", "brush", "pen", "그리기", "브러시", "지우개", "필압", "대칭"], { primary: "properties" }, "tool", "대상 › 그리기 도구"));
    if (context.drawingToolPropertiesAvailable !== false) {
      contextual.push(
        action("brush-studio", "현재 브러시 편집", "현재 브러시의 팁, 간격, 필압, 질감 설정을 열어요.", ["brush studio", "tip", "spacing", "pressure", "브러시", "간격", "필압", "질감"], { primary: "properties" }, "property", "대상 › 그리기 도구 › 현재 브러시 편집", "tool.brush-studio"),
        action("brush-engines", "브러시 엔진", "자연 매체와 고급 브러시 엔진을 고르고 조절해요.", ["brush engine", "natural media", "자연매체", "유화", "수채"], { primary: "properties" }, "property", "대상 › 그리기 도구 › 브러시 엔진", "tool.brush-engines"),
      );
    }
  }
  if (context.imageToolsAvailable === true || context.selectedType === "image" || context.selectedType === "draw") contextual.push(...IMAGE_ACTIONS);
  return [...contextual, ...ALWAYS_AVAILABLE_ACTIONS];
}

export function filterStudioInspectorActions(
  actions: readonly StudioInspectorAction[], query: string,
): readonly StudioInspectorAction[] {
  if (tokenizeStudioSearchQuery(query).length === 0) return actions;
  return actions.filter((entry) => studioSearchTextMatches(query, [entry.label, entry.description, ...entry.keywords]));
}
