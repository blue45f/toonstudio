import {
  DEFAULT_STUDIO_RAIL_TOOL_ORDER, normalizeStudioToolbarPreferences,
  type StudioRailToolId, type StudioToolbarPreferences, type StudioToolbarView,
} from "../studio-app-settings";
import { isStudioDrawingCoreTool, studioDrawingVisibleTools } from "../drawing/drawing-core-tools";

/** 새 원고 레일에 항상 있는 작업이다. 색상과 레이어는 도구 카탈로그에 속하지 않는다. */
export const STUDIO_DRAWING_RAIL_FIXED_IDS: readonly StudioRailToolId[] = ["select", "pen", "eraser", "fill", "bubble", "comment", "bg3d"];

export function studioDrawingPinnedToolbar(toolbar: StudioToolbarPreferences): StudioToolbarPreferences {
  const saved = toolbar.configured ? toolbar.visibleIds : [];
  return { ...toolbar, configured: true, visibleIds: [...new Set([...STUDIO_DRAWING_RAIL_FIXED_IDS, ...saved])] };
}

/** 프로젝트 배치는 저장 순서를 따르고, 구성 전에는 작업 모드에서 제공하는 기본 도구를 포함한다. */
export function studioProjectRailVisibleIds(toolbar: StudioToolbarPreferences, isVisible: (id: StudioRailToolId) => boolean): StudioRailToolId[] {
  const configured = toolbar.configured === true;
  const order = [...new Set([...studioDrawingVisibleTools(toolbar.visibleIds, configured), ...DEFAULT_STUDIO_RAIL_TOOL_ORDER])];
  return order.filter(id => configured ? toolbar.visibleIds.includes(id) : isStudioDrawingCoreTool(id) || isVisible(id));
}

export function configuredStudioToolbar(toolbar: StudioToolbarPreferences): StudioToolbarPreferences {
  return { ...normalizeStudioToolbarPreferences(toolbar), configured: true,
    visibleIds: studioDrawingVisibleTools(toolbar.visibleIds, toolbar.configured === true) };
}

export function pinStudioToolbarTools(toolbar: StudioToolbarPreferences, ids: readonly StudioRailToolId[]): StudioToolbarPreferences {
  const next = configuredStudioToolbar(toolbar);
  return { ...next, activeProfileId: null, visibleIds: [...new Set([...next.visibleIds, ...ids])] };
}

export function unpinStudioToolbarTools(toolbar: StudioToolbarPreferences, ids: readonly StudioRailToolId[]): StudioToolbarPreferences {
  const next = configuredStudioToolbar(toolbar);
  const remaining = next.visibleIds.filter((id) => !ids.includes(id));
  return remaining.length ? { ...next, activeProfileId: null, visibleIds: remaining } : next;
}

export function moveStudioToolbarTool(toolbar: StudioToolbarPreferences, id: StudioRailToolId, to: number): StudioToolbarPreferences {
  const next = configuredStudioToolbar(toolbar);
  if (!next.visibleIds.includes(id)) return next;
  const ids = next.visibleIds.filter((item) => item !== id);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  return { ...next, activeProfileId: null, visibleIds: ids };
}

export function pinAllStudioToolbarTools(toolbar: StudioToolbarPreferences): StudioToolbarPreferences {
  return pinStudioToolbarTools(toolbar, DEFAULT_STUDIO_RAIL_TOOL_ORDER);
}

export const STUDIO_TOOLBAR_PRESETS = [
  { id: "line", name: "선화", description: "선 따기와 올가미 선택, 화면 맞춤 중심 구성", ids: ["select", "pen", "eraser", "transform", "lasso", "reference", "zoom-fit"] },
  { id: "paint", name: "채색", description: "밑색 채우기와 색 가져오기, 경계·물감 섞기 구성", ids: ["select", "pen", "eraser", "fill", "lasso-fill", "eyedropper", "blend", "wet-mix", "reference", "zoom-fit"] },
  { id: "comic", name: "웹툰", description: "선화·채색에 대사, 말풍선, 컷 도형과 소재를 모은 구성", ids: ["select", "pen", "eraser", "fill", "text", "bubble", "image", "shape-rect", "reference", "zoom-fit"] },
  { id: "all", name: "전체", description: "작화·선택·보정·3D 작업실 도구를 모두 고정한 구성", ids: DEFAULT_STUDIO_RAIL_TOOL_ORDER },
] as const satisfies readonly { id: string; name: string; description: string; ids: readonly StudioRailToolId[] }[];

export interface StudioRailToolPlainDescription {
  readonly lead: string;
  readonly summary: string;
  readonly technicalTerm?: string;
}

/**
 * 도구 레일·구성 안내용 쉬운 한글 우선 설명.
 * 전문·영문 용어보다 사용자가 바로 결과를 떠올릴 수 있는 행동 이름을 앞에 둔다.
 */
export const STUDIO_RAIL_TOOL_PLAIN_DESCRIPTIONS: Readonly<Record<StudioRailToolId, StudioRailToolPlainDescription>> = {
  select: { lead: "선택", summary: "요소를 클릭하거나 드래그해 고르고 옮겨요." },
  transform: { lead: "크기·회전 바꾸기", summary: "선택한 요소의 크기와 각도, 뒤집기를 조절해요.", technicalTerm: "Transform" },
  hand: { lead: "화면 이동", summary: "캔버스를 드래그해 보고 싶은 위치로 옮겨요.", technicalTerm: "Pan" },
  pen: { lead: "펜 그리기", summary: "필압과 선 보정을 살려 자유롭게 선을 그려요." },
  "pixel-pencil": { lead: "픽셀 펜", summary: "번짐 없이 1px 단위로 또렷한 도트 선을 그려요." },
  eraser: { lead: "지우개", summary: "현재 레이어나 획 위를 부드럽게 지워요." },
  blend: { lead: "색 경계 섞기", summary: "이미 칠한 색을 드래그 방향으로 밀어 경계를 섞어요.", technicalTerm: "Smudge" },
  "wet-mix": { lead: "물감 섞어 칠하기", summary: "현재 색을 칠하면서 바닥색을 붓에 묻혀 함께 섞어요.", technicalTerm: "Wet Mix" },
  "dodge-burn": { lead: "밝기·어둡기", summary: "붓이 지난 자리만 밝게·어둡게 하거나 채도를 조절해요.", technicalTerm: "Dodge/Burn" },
  liquify: { lead: "밀어서 수정", summary: "윤곽과 형태를 브러시로 밀거나 모아 자연스럽게 다듬어요.", technicalTerm: "Liquify" },
  fill: { lead: "색 채우기", summary: "선 안쪽을 눌러 한 번에 밑색을 채워요.", technicalTerm: "Paint Bucket" },
  "lasso-fill": { lead: "올가미 채우기", summary: "둘러 그린 닫힌 모양 안을 현재 색으로 바로 채워요." },
  eyedropper: { lead: "색 가져오기", summary: "캔버스 위 색을 찍어 현재 그리기 색으로 가져와요.", technicalTerm: "Eyedropper" },
  "marquee-rect": { lead: "사각 선택", summary: "이미지 영역을 사각형으로 고르고 편집해요.", technicalTerm: "Marquee" },
  "marquee-circle": { lead: "원형 선택", summary: "이미지 영역을 정원이나 타원으로 고르고 편집해요.", technicalTerm: "Elliptical Marquee" },
  lasso: { lead: "올가미 선택", summary: "자유 곡선이나 꼭짓점으로 필요한 부분만 골라요.", technicalTerm: "Lasso" },
  crop: { lead: "자르기", summary: "가장자리와 모서리를 끌어 필요한 영역만 남겨요.", technicalTerm: "Crop" },
  "smart-shape": { lead: "스마트 도형", summary: "그리다 잠시 멈추면 선·원·사각형으로 깔끔하게 다듬어요." },
  "shape-rect": { lead: "사각형 도형", summary: "드래그해 컷이나 사각형 도형을 그려요." },
  "shape-ellipse": { lead: "타원 도형", summary: "드래그해 원이나 타원 도형을 그려요." },
  text: { lead: "글자 넣기", summary: "캔버스에 대사나 효과음 글자 상자를 넣어요." },
  bubble: { lead: "말풍선 넣기", summary: "꼬리 방향과 스타일을 고를 수 있는 말풍선을 넣어요." },
  image: { lead: "이미지·소재 넣기", summary: "그림 파일이나 톤 소재를 지금 원고에 불러와요." },
  comment: { lead: "위치 댓글", summary: "캔버스 원하는 지점에 검수 메모 핀을 남겨요." },
  perspective: { lead: "투시 가이드", summary: "소실점 안내선에 맞춰 원근감 있는 선을 그어요.", technicalTerm: "Perspective Ruler" },
  "frame-anim": { lead: "프레임 애니메이션", summary: "선택한 이미지에 프레임을 쌓아 움직이는 장면을 만들어요." },
  mannequin3d: { lead: "3D 데생 인형", summary: "체형과 관절 포즈를 잡아 드로잉 참고로 캡처해요.", technicalTerm: "3D Mannequin" },
  vrm3d: { lead: "3D 작업실", summary: "캐릭터 얼굴·헤어·체형·의상·포즈를 맞춰 컷에 넣어요.", technicalTerm: "VRM 3D" },
  bg3d: { lead: "3D 장면 배경", summary: "배경과 카메라 구도를 3D로 잡고 선화·톤 가이드로 써요.", technicalTerm: "BG 3D" },
  "hybrid-dcc": { lead: "3D 세트장", summary: "3D 공간과 여러 컷 구도를 한 화면에서 만들어요.", technicalTerm: "Mesh/3D" },
  reference: { lead: "참고 이미지", summary: "캔버스 옆에 참고 자료를 띄워 보면서 작업해요." },
  zoom: { lead: "화면 확대·축소", summary: "확대·축소 패널을 열어 보기 배율을 조절해요." },
  "zoom-fit": { lead: "화면 맞춤", summary: "캔버스 폭에 맞춰 한눈에 보이게 조절해요." },
  "rotate-view": { lead: "화면 회전", summary: "원고는 바꾸지 않고 보기 각도만 돌리거나 뒤집어요." },
};

export function studioRailToolPlainDescription(id: StudioRailToolId): StudioRailToolPlainDescription {
  return STUDIO_RAIL_TOOL_PLAIN_DESCRIPTIONS[id];
}

export function formatStudioRailToolPlainHint(id: StudioRailToolId): string {
  const entry = STUDIO_RAIL_TOOL_PLAIN_DESCRIPTIONS[id];
  return `${entry.lead} · ${entry.summary}`;
}

export function toolbarViewWidth(view: StudioToolbarView | undefined): number {
  return view === "double" ? 104 : view === "list" ? 184 : 56;
}
