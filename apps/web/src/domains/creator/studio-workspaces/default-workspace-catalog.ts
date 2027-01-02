import {
  STUDIO_WORKSPACE_LEFT_PANEL_WIDTH,
  STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH,
  type StudioDefaultWorkspace,
  type StudioDefaultWorkspaceId,
  type StudioWorkspaceCatalogueCoverageEntry,
} from "./workspace-contracts";
import {
  createBuiltinLayout,
  type BuiltinDesktop,
} from "./workspace-layout-normalization";

/**
 * Dock geometry shared by the surfaces that trade panel width for canvas and reach.
 *
 * A pen display keeps the inspector reachable but narrow, because the hand rests on the glass and
 * a wide dock pushes the drawing area under the wrist. Mobile and touch close both docks outright:
 * the on-canvas command surfaces own that screen, and a 160px page strip is unusable with a thumb.
 */
const PEN_DISPLAY_DESKTOP: BuiltinDesktop = {
  leftPanelOpen: false,
  rightPanelOpen: true,
  rightPanelWidth: STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum,
};
const HANDHELD_DESKTOP: BuiltinDesktop = {
  leftPanelOpen: false,
  rightPanelOpen: false,
  leftPanelWidth: STUDIO_WORKSPACE_LEFT_PANEL_WIDTH.minimum,
  rightPanelWidth: STUDIO_WORKSPACE_RIGHT_PANEL_WIDTH.minimum,
};
/** Keyboard navigation wants every landmark present so Tab order reaches the whole editor. */
const KEYBOARD_DESKTOP: BuiltinDesktop = { leftPanelOpen: true, rightPanelOpen: true };

/** The adaptation every drawing-first workspace shares. Review/publish profiles opt out. */
const DRAWING_DEVICE_OVERRIDES = {
  "pen-display": { desktop: PEN_DISPLAY_DESKTOP },
  mobile: { desktop: HANDHELD_DESKTOP },
  touch: { desktop: HANDHELD_DESKTOP },
  keyboard: { desktop: KEYBOARD_DESKTOP },
} as const;

/** Reading-first workspaces keep their docks; only the handheld surfaces reclaim the screen. */
const READING_DEVICE_OVERRIDES = {
  mobile: { desktop: HANDHELD_DESKTOP },
  touch: { desktop: HANDHELD_DESKTOP },
} as const;

/**
 * Immutable, task-oriented workspaces.
 *
 * Every profile places only sections, docks, palettes and quick actions that this build actually
 * renders — an inspector section from `studio-inspector-layout`, the two docks, the two drawing
 * palettes, and the sixteen quick-action ids. Nothing here names a panel that does not exist, so a
 * profile can never resolve to an empty pane. See `STUDIO_WORKSPACE_CATALOGUE_COVERAGE` for the
 * requested profiles that have no addressable counterpart yet.
 */
export const STUDIO_DEFAULT_WORKSPACES: readonly StudioDefaultWorkspace[] = Object.freeze([
  Object.freeze({
    id: "storyboard",
    name: "스토리보드",
    description: "페이지와 컷 흐름을 보며 러프 콘티를 빠르게 짜요.",
    layout: createBuiltinLayout(
      { primary: "document", image: "quick", document: "navigator" },
      { leftPanelOpen: true, rightPanelOpen: true },
      ["undo", "redo", "select", "pen", "add-bubble", "fit-width"],
      DRAWING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "lineart",
    name: "선화",
    description: "펜과 지우개, 참조 채우기에 집중한 선화 작업공간이에요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "fill", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: true },
      ["undo", "redo", "pen", "eraser", "eyedropper", "advanced-fill"],
      DRAWING_DEVICE_OVERRIDES,
      true,
    ),
  }),
  Object.freeze({
    id: "coloring",
    name: "채색",
    description: "참조 채우기와 색 추출, 페이지 색보정을 가까이 둬요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "fill", document: "grade" },
      { leftPanelOpen: false, rightPanelOpen: true },
      ["undo", "redo", "eyedropper", "advanced-fill", "select", "eraser"],
      DRAWING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "lettering",
    name: "대사·레터링",
    description: "말풍선을 넣고, 고르고, 복제하고, 정리하는 작업공간이에요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "quick", document: "canvas" },
      { leftPanelOpen: true, rightPanelOpen: true },
      ["undo", "redo", "add-bubble", "select", "duplicate", "delete"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "review",
    name: "검수",
    description: "긴 페이지를 훑으며 요소 속성을 확인하는 검수 작업공간이에요.",
    layout: createBuiltinLayout(
      { primary: "document", image: "retouch", document: "navigator" },
      { leftPanelOpen: true, rightPanelOpen: true },
      ["undo", "redo", "select", "properties", "fit-width", "bring-front"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "publish",
    name: "게시",
    description: "작품 정보와 최종 화면 맞춤 검사를 바로 열어요.",
    layout: createBuiltinLayout(
      { primary: "publish", image: "quick", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: true },
      ["fit-width", "properties", "select", "undo", "redo", "eyedropper"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "pro-comic",
    name: "프로 만화",
    description:
      "도구 속성과 레이어, 페이지 동선은 그대로 두고 좌우 도크를 줄여 캔버스를 넓게 써요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "fill", document: "navigator" },
      {
        leftPanelOpen: true,
        rightPanelOpen: true,
        leftPanelWidth: 176,
        rightPanelWidth: 304,
      },
      ["undo", "redo", "pen", "advanced-fill", "add-bubble", "fit-width"],
      DRAWING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "quick-sketch",
    name: "빠른 스케치",
    description:
      "패널을 걷어내고 캔버스만 남겨요. 되돌리기와 펜, 지우개만 손에 두고 떠오른 아이디어를 바로 그려요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "quick", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: false },
      ["undo", "redo", "pen", "eraser", "eyedropper", "fit-width"],
      DRAWING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "csp-migration",
    name: "클립 스튜디오형",
    description:
      "클립 스튜디오(CSP)에서 넘어온 손에 맞춰 레이어 중심 동선은 그대로 두고, 좌우 도크를 더 줄여 캔버스 중심으로 바로 작업할 수 있어요.",
    layout: createBuiltinLayout(
      { primary: "layers", image: "fill", document: "navigator" },
      {
        leftPanelOpen: true,
        rightPanelOpen: true,
        leftPanelWidth: 176,
        rightPanelWidth: 272,
      },
      ["undo", "redo", "pen", "advanced-fill", "eyedropper", "select"],
      DRAWING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "pen-display",
    name: "액정 타블렛",
    description:
      "액정 위에 손을 얹고 그릴 때 쓰는 배치예요. 페이지 목록을 접고 인스펙터를 좁혀 손목 아래 캔버스를 넓혀요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "quick", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: true, rightPanelWidth: 240 },
      ["undo", "redo", "pen", "eraser", "eyedropper", "quick-mask"],
      {
        "pen-display": { desktop: PEN_DISPLAY_DESKTOP, controlSide: "left" },
        mobile: { desktop: HANDHELD_DESKTOP },
        touch: { desktop: HANDHELD_DESKTOP },
        keyboard: { desktop: KEYBOARD_DESKTOP },
      },
    ),
  }),
  Object.freeze({
    id: "mobile-draw",
    name: "모바일 드로잉",
    description:
      "좁은 화면에서 양쪽 도크를 모두 접고, 엄지가 닿는 캔버스 위 명령만 남겨요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "quick", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: false, rightPanelWidth: 240 },
      ["undo", "redo", "pen", "eraser", "select", "fit-width"],
      {
        mobile: { desktop: HANDHELD_DESKTOP },
        touch: { desktop: HANDHELD_DESKTOP },
        keyboard: { desktop: KEYBOARD_DESKTOP },
        mouse: { desktop: { leftPanelOpen: true, rightPanelOpen: true } },
      },
    ),
  }),
  Object.freeze({
    id: "photo-edit",
    name: "사진 보정",
    description:
      "사진 리터치와 페이지 색보정을 한 화면에 둬요. 마스크와 닷지·번을 가까이 두고 톤을 다듬어요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "retouch", document: "grade" },
      { leftPanelOpen: false, rightPanelOpen: true, rightPanelWidth: 344 },
      ["undo", "redo", "dodge-burn", "quick-mask", "eyedropper", "select"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "vector-design",
    name: "벡터 디자인",
    description:
      "도형과 선택, 변형, 레이어 구조를 앞에 두고 계속 고칠 수 있는 벡터 오브젝트를 만들어요.",
    layout: createBuiltinLayout(
      { primary: "layers", image: "transform", document: "canvas" },
      { leftPanelOpen: true, rightPanelOpen: true, rightPanelWidth: 344 },
      ["undo", "redo", "select", "duplicate", "bring-front", "properties"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "slides-deck",
    name: "발표 자료",
    description:
      "슬라이드 목록과 본문 편집, 발표 설정, 노트를 한 화면에서 다뤄요.",
    layout: createBuiltinLayout(
      { primary: "layers", image: "transform", document: "navigator" },
      {
        leftPanelOpen: true,
        rightPanelOpen: true,
        leftPanelWidth: 224,
        rightPanelWidth: 320,
      },
      ["undo", "redo", "select", "duplicate", "properties", "fit-width"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "animation",
    name: "애니메이션",
    description:
      "레이어 타임라인과 키프레임, 어니언 스킨을 열어 셀과 카메라 움직임을 한 화면에서 다뤄요.",
    layout: createBuiltinLayout(
      { primary: "layers", image: "transform", document: "navigator" },
      {
        leftPanelOpen: true,
        rightPanelOpen: true,
        leftPanelWidth: 216,
        rightPanelWidth: 344,
      },
      ["undo", "redo", "select", "duplicate", "properties", "fit-width"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
  Object.freeze({
    id: "pose-3d",
    name: "포즈 & 3D",
    description:
      "3D 데생 인형 포저를 열고 변형·레이어 인스펙터를 함께 두어 구도와 자세를 잡아요.",
    layout: createBuiltinLayout(
      { primary: "properties", image: "transform", document: "canvas" },
      { leftPanelOpen: false, rightPanelOpen: true, rightPanelWidth: 360 },
      ["undo", "redo", "select", "properties", "fit-width", "duplicate"],
      READING_DEVICE_OVERRIDES,
    ),
  }),
]);

export const STUDIO_WORKSPACE_CATALOGUE_COVERAGE: readonly StudioWorkspaceCatalogueCoverageEntry[] = Object.freeze([
  Object.freeze({ requirement: "Quick Sketch", workspaceId: "quick-sketch", absence: null }),
  Object.freeze({ requirement: "CSP Migration", workspaceId: "csp-migration", absence: null }),
  Object.freeze({ requirement: "Pen Display", workspaceId: "pen-display", absence: null }),
  Object.freeze({ requirement: "Mobile Draw", workspaceId: "mobile-draw", absence: null }),
  Object.freeze({ requirement: "Comic Production", workspaceId: "pro-comic", absence: null }),
  Object.freeze({ requirement: "Paint Studio", workspaceId: "coloring", absence: null }),
  Object.freeze({ requirement: "Photo Edit", workspaceId: "photo-edit", absence: null }),
  Object.freeze({ requirement: "Collaboration Review", workspaceId: "review", absence: null }),
  Object.freeze({ requirement: "Presentation/Publish", workspaceId: "publish", absence: null }),
  Object.freeze({ requirement: "Vector Design", workspaceId: "vector-design", absence: null }),
  Object.freeze({ requirement: "Animation", workspaceId: "animation", absence: null }),
  Object.freeze({ requirement: "Pose & 3D", workspaceId: "pose-3d", absence: null }),
]);

/** Requested profiles this build cannot honestly ship, kept machine-readable for future drift. */
export const STUDIO_WORKSPACE_ABSENT_CATALOGUE_REQUIREMENTS = Object.freeze(
  STUDIO_WORKSPACE_CATALOGUE_COVERAGE
    .filter((entry) => entry.workspaceId === null)
    .map((entry) => entry.requirement),
);

export function defaultWorkspace(id: StudioDefaultWorkspaceId): StudioDefaultWorkspace {
  const workspace = STUDIO_DEFAULT_WORKSPACES.find((candidate) => candidate.id === id);
  // The exhaustive immutable catalog above guarantees this branch cannot be reached.
  if (!workspace) throw new RangeError(`Unknown default workspace: ${id}`);
  return workspace;
}
