/**
 * ToonStudio 마스터 아틀라스 정적 기준 카탈로그 (고정 7도구 앵커 · 6종 선택 맥락 슬롯 · 7단계 워크플로 지도).
 */

export type AnchoredCoreToolId =
  | "select"
  | "brush"
  | "eraser"
  | "fill"
  | "balloon"
  | "panel-cut"
  | "bg3d-stage";

export type AtlasProficiencyLevel = "beginner" | "intermediate" | "pro";

export type CanvasSelectionTarget =
  | "stroke"
  | "balloon"
  | "panel"
  | "bg3d"
  | "sfx"
  | "empty";

export type WorkflowStageId =
  | "stage-1-concept"
  | "stage-2-bg3d"
  | "stage-3-inking"
  | "stage-4-coloring"
  | "stage-5-lettering"
  | "stage-6-collab"
  | "stage-7-delivery";

export interface AnchoredToolSlot {
  readonly slotIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  readonly id: AnchoredCoreToolId;
  readonly labelKo: string;
  readonly plainHintKo: string;
  readonly shortcut: string;
  readonly dockColumn: 0;
  readonly dockRow: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  readonly dockXpx: number;
  readonly dockYpx: number;
  readonly anchorLocked: true;
}

export interface ContextSlotAction {
  readonly id: string;
  readonly labelKo: string;
  readonly plainTipKo: string;
  readonly minProficiency: AtlasProficiencyLevel;
  readonly shortcutHint: string;
}

export interface AtlasCapabilityEntry {
  readonly id: string;
  readonly stageId: WorkflowStageId;
  readonly nameKo: string;
  readonly plainSummaryKo: string;
  readonly keywords: readonly string[];
  readonly recommendedLevel: AtlasProficiencyLevel;
  readonly primaryToolId: AnchoredCoreToolId;
  readonly sandboxId: string;
  readonly challengeId: string;
}

export interface WorkflowAtlasStage {
  readonly id: WorkflowStageId;
  readonly order: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly titleKo: string;
  readonly subtitleKo: string;
  readonly goalSummaryKo: string;
  readonly primaryToolId: AnchoredCoreToolId;
  readonly relatedTargets: readonly CanvasSelectionTarget[];
  readonly sandboxId: string;
  readonly challengeIds: readonly string[];
  readonly capabilities: readonly AtlasCapabilityEntry[];
}

export const MAX_CONTEXT_SLOT_ACTIONS = 4 as const;
const DOCK_X_PX = 12;
const DOCK_TOP_PX = 16;
const DOCK_ROW_STRIDE_PX = 52;

export const ANCHORED_CORE_TOOL_SLOTS: readonly AnchoredToolSlot[] = Object.freeze([
  {
    slotIndex: 0,
    id: "select",
    labelKo: "선택·이동",
    plainHintKo: "컷, 말풍선, 선을 잡아 옮기고 크기를 바꿉니다.",
    shortcut: "V",
    dockColumn: 0,
    dockRow: 0,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 0 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 1,
    id: "brush",
    labelKo: "선화 브러시",
    plainHintKo: "손떨림 보정이 켜진 펜으로 바로 선을 긋습니다.",
    shortcut: "B",
    dockColumn: 0,
    dockRow: 1,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 1 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 2,
    id: "eraser",
    labelKo: "지우개",
    plainHintKo: "삐져나온 선이나 교차 끝부분만 깔끔하게 지웁니다.",
    shortcut: "E",
    dockColumn: 0,
    dockRow: 2,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 2 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 3,
    id: "fill",
    labelKo: "채우기·톤",
    plainHintKo: "닫힌 영역을 한 번 탭해 밑색이나 스크린톤을 채웁니다.",
    shortcut: "G",
    dockColumn: 0,
    dockRow: 3,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 3 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 4,
    id: "balloon",
    labelKo: "말풍선·대사",
    plainHintKo: "대사를 치면 읽기 좋은 여백으로 말풍선을 맞춥니다.",
    shortcut: "T",
    dockColumn: 0,
    dockRow: 4,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 4 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 5,
    id: "panel-cut",
    labelKo: "컷 나누기",
    plainHintKo: "세로 스크롤 간격에 맞춰 컷 프레임을 자르고 정렬합니다.",
    shortcut: "K",
    dockColumn: 0,
    dockRow: 5,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 5 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
  {
    slotIndex: 6,
    id: "bg3d-stage",
    labelKo: "3D 배경 무대",
    plainHintKo: "카메라 각도만 눌러 거리·실내 배경 구도를 바로 잡습니다.",
    shortcut: "3",
    dockColumn: 0,
    dockRow: 6,
    dockXpx: DOCK_X_PX,
    dockYpx: DOCK_TOP_PX + 6 * DOCK_ROW_STRIDE_PX,
    anchorLocked: true,
  },
]);

export const ALL_PROFICIENCY_LEVELS: readonly AtlasProficiencyLevel[] = Object.freeze([
  "beginner",
  "intermediate",
  "pro",
]);

export const ALL_SELECTION_TARGETS: readonly CanvasSelectionTarget[] = Object.freeze([
  "stroke",
  "balloon",
  "panel",
  "bg3d",
  "sfx",
  "empty",
]);

export const TARGET_LABEL_MAP: Readonly<Record<CanvasSelectionTarget, string>> = Object.freeze({
  stroke: "선택된 선화 스트로크",
  balloon: "선택된 말풍선",
  panel: "선택된 컷 프레임",
  bg3d: "선택된 3D 배경 무대",
  sfx: "선택된 효과음 텍스트",
  empty: "빈 캔버스 작업 영역",
});

export const TARGET_PRIMARY_TOOL_MAP: Readonly<Record<CanvasSelectionTarget, AnchoredCoreToolId>> =
  Object.freeze({
    stroke: "brush",
    balloon: "balloon",
    panel: "panel-cut",
    bg3d: "bg3d-stage",
    sfx: "balloon",
    empty: "select",
  });

export const TARGET_ANCHOR_OFFSET_MAP: Readonly<
  Record<CanvasSelectionTarget, Readonly<{ readonly x: number; readonly y: number }>>
> = Object.freeze({
  stroke: { x: 148, y: 92 },
  balloon: { x: 184, y: 76 },
  panel: { x: 132, y: 54 },
  bg3d: { x: 160, y: 120 },
  sfx: { x: 196, y: 104 },
  empty: { x: 120, y: 44 },
});

export const CONTEXT_ACTIONS_BY_TARGET: Readonly<
  Record<CanvasSelectionTarget, readonly ContextSlotAction[]>
> = Object.freeze({
  stroke: [
    { id: "stroke-smooth", labelKo: "선 떨림 정리", plainTipKo: "거친 꺾임을 부드러운 곡선으로 다듬습니다.", minProficiency: "beginner", shortcutHint: "Shift+S" },
    { id: "stroke-taper", labelKo: "끝 가늘게", plainTipKo: "획 시작과 끝을 자연스럽게 좁힙니다.", minProficiency: "beginner", shortcutHint: "Shift+T" },
    { id: "stroke-close-gap", labelKo: "틈 자동 닫기", plainTipKo: "채우기 색이 새지 않도록 미세한 틈을 메웁니다.", minProficiency: "beginner", shortcutHint: "Shift+C" },
    { id: "stroke-vector-width", labelKo: "선 굵기 미세 보정", plainTipKo: "구간별 강약을 드래그로 조절합니다.", minProficiency: "intermediate", shortcutHint: "Alt+W" },
  ],
  balloon: [
    { id: "balloon-tail-aim", labelKo: "말꼬리 방향 잡기", plainTipKo: "화자 입 쪽으로 말풍선 꼬리를 맞춥니다.", minProficiency: "beginner", shortcutHint: "Q" },
    { id: "balloon-auto-fit", labelKo: "여백 자동 맞춤", plainTipKo: "줄바꿈과 풍선 크기를 읽기 좋게 정돈합니다.", minProficiency: "beginner", shortcutHint: "F" },
    { id: "balloon-style-preset", labelKo: "감정 테두리 바꾸기", plainTipKo: "평상시·속마음·외침 테두리를 1클릭으로 바꿉니다.", minProficiency: "beginner", shortcutHint: "M" },
    { id: "balloon-merge-twin", labelKo: "이중 말풍선 연결", plainTipKo: "연속 대사를 자연스러운 두 칸 풍선으로 잇습니다.", minProficiency: "intermediate", shortcutHint: "J" },
  ],
  panel: [
    { id: "panel-split-vertical", labelKo: "세로 호흡 분할", plainTipKo: "모바일 스크롤 템포에 맞춰 컷을 둘로 나눕니다.", minProficiency: "beginner", shortcutHint: "S" },
    { id: "panel-gutter-balance", labelKo: "컷 간격 맞추기", plainTipKo: "앞뒤 컷 사이의 여백 리듬을 일정하게 맞춥니다.", minProficiency: "beginner", shortcutHint: "R" },
    { id: "panel-bleed-toggle", labelKo: "꽉 찬 컷 전환", plainTipKo: "여백 없이 화면 좌우 끝까지 컷을 펼칩니다.", minProficiency: "beginner", shortcutHint: "W" },
    { id: "panel-mask-lock", labelKo: "컷 안쪽만 그리기", plainTipKo: "선이나 색이 컷 테두리 밖으로 넘치지 않게 잠급니다.", minProficiency: "intermediate", shortcutHint: "L" },
  ],
  bg3d: [
    { id: "bg3d-camera-preset", labelKo: "카메라 앵글 3선", plainTipKo: "눈높이·로우앵글·어깨너머 시점을 한 번에 바꿉니다.", minProficiency: "beginner", shortcutHint: "1/2/3" },
    { id: "bg3d-sun-time", labelKo: "아침·노을·밤 빛", plainTipKo: "시간대 조명과 그림자 방향을 바로 바꿉니다.", minProficiency: "beginner", shortcutHint: "D" },
    { id: "bg3d-line-extract", labelKo: "배경 선화 추출", plainTipKo: "현재 3D 구도를 깔끔한 웹툰 선화 레이어로 뜹니다.", minProficiency: "beginner", shortcutHint: "X" },
    { id: "bg3d-horizon-snap", labelKo: "인물 발·지평선 맞춤", plainTipKo: "캐릭터 시선 높이와 3D 지평선을 자동 정렬합니다.", minProficiency: "intermediate", shortcutHint: "H" },
  ],
  sfx: [
    { id: "sfx-outline-punch", labelKo: "외곽선 강조", plainTipKo: "복잡한 배경 위에서도 효과음이 또렷하게 읽히게 합니다.", minProficiency: "beginner", shortcutHint: "O" },
    { id: "sfx-arc-bend", labelKo: "움직임 곡선 굽히기", plainTipKo: "타격·질주 방향을 따라 글자 흐름을 휘게 합니다.", minProficiency: "beginner", shortcutHint: "A" },
    { id: "sfx-cleanplate-tag", labelKo: "번역용 클린 분리", plainTipKo: "글로벌 납품 때 글자만 교체되도록 배경과 분리 표시합니다.", minProficiency: "intermediate", shortcutHint: "C" },
    { id: "sfx-impact-preset", labelKo: "타격·속도감 프리셋", plainTipKo: "쾅·휘익·두근 스타일을 한 번에 입힙니다.", minProficiency: "beginner", shortcutHint: "P" },
  ],
  empty: [
    { id: "empty-starter-cut", labelKo: "60초 첫 컷 시작", plainTipKo: "강제 팝업 없이 첫 선부터 저장까지 바로 따라갑니다.", minProficiency: "beginner", shortcutHint: "N" },
    { id: "empty-add-panel", labelKo: "세로 컷 1칸 놓기", plainTipKo: "모바일 표준 비율 컷을 바로 추가합니다.", minProficiency: "beginner", shortcutHint: "K" },
    { id: "empty-drop-bg3d", labelKo: "3D 거리 배경 열기", plainTipKo: "클릭 한 번으로 기본 배경 무대를 불러옵니다.", minProficiency: "beginner", shortcutHint: "3" },
    { id: "empty-atlas-search", labelKo: "기능 지도 초성 찾기", plainTipKo: "원하는 작업을 한글 초성으로 바로 찾습니다.", minProficiency: "beginner", shortcutHint: "/" },
  ],
});

export const WORKFLOW_SEVEN_STAGE_ATLAS: readonly WorkflowAtlasStage[] = Object.freeze([
  {
    id: "stage-1-concept",
    order: 1,
    titleKo: "1. 구상·콘티",
    subtitleKo: "세로 스크롤 호흡과 컷 흐름 잡기",
    goalSummaryKo: "빈 화면 부담 없이 컷 수와 장면 전환 템포를 먼저 설계합니다.",
    primaryToolId: "panel-cut",
    relatedTargets: ["empty", "panel"],
    sandboxId: "sb-panel-pacing",
    challengeIds: ["mc-guided-panel-rhythm"],
    capabilities: [
      { id: "cap-vertical-beat", stageId: "stage-1-concept", nameKo: "세로 스크롤 컷 분할", plainSummaryKo: "모바일 한 화면 길이에 맞춰 컷 여백과 호흡을 배치합니다.", keywords: ["1단계", "콘티", "컷 나누기", "세로 스크롤", "여백", "호흡", "panel"], recommendedLevel: "beginner", primaryToolId: "panel-cut", sandboxId: "sb-panel-pacing", challengeId: "mc-guided-panel-rhythm" },
      { id: "cap-thumbnail-outline", stageId: "stage-1-concept", nameKo: "장면 비트 메모", plainSummaryKo: "기승전결 흐름을 컷 옆 메모로 가볍게 정리합니다.", keywords: ["1단계", "구상", "시나리오", "기승전결", "비트", "스토리", "conti"], recommendedLevel: "beginner", primaryToolId: "select", sandboxId: "sb-panel-pacing", challengeId: "mc-guided-panel-rhythm" },
    ],
  },
  {
    id: "stage-2-bg3d",
    order: 2,
    titleKo: "2. 3D 배경·구도",
    subtitleKo: "1클릭 앵글과 지평선 자동 정렬",
    goalSummaryKo: "복잡한 투시 계산 대신 카메라 프리셋으로 장면 배경을 빠르게 고정합니다.",
    primaryToolId: "bg3d-stage",
    relatedTargets: ["bg3d"],
    sandboxId: "sb-bg3d-camera",
    challengeIds: ["mc-bg3d-horizon-match"],
    capabilities: [
      { id: "cap-bg3d-angle", stageId: "stage-2-bg3d", nameKo: "3D 배경 카메라 앵글", plainSummaryKo: "눈높이·로우앵글·옥상 시점을 클릭 한 번으로 맞춥니다.", keywords: ["2단계", "배경", "3D", "3차원", "카메라", "구도", "로우앵글", "지평선", "투시"], recommendedLevel: "beginner", primaryToolId: "bg3d-stage", sandboxId: "sb-bg3d-camera", challengeId: "mc-bg3d-horizon-match" },
      { id: "cap-bg3d-line-extract", stageId: "stage-2-bg3d", nameKo: "배경 선화 자동 추출", plainSummaryKo: "3D 건물의 윤곽만 깔끔하게 따서 선화 레이어로 바꿉니다.", keywords: ["2단계", "배경 선화", "추출", "외곽선", "npr", "건물"], recommendedLevel: "intermediate", primaryToolId: "bg3d-stage", sandboxId: "sb-bg3d-camera", challengeId: "mc-bg3d-horizon-match" },
    ],
  },
  {
    id: "stage-3-inking",
    order: 3,
    titleKo: "3. 선화·잉킹",
    subtitleKo: "손떨림 보정과 닫힌 윤곽 마무리",
    goalSummaryKo: "필압 보정과 끝 가늘기 조절로 깨끗한 웹툰 펜선을 완성합니다.",
    primaryToolId: "brush",
    relatedTargets: ["stroke"],
    sandboxId: "sb-ink-stabilizer",
    challengeIds: ["mc-clean-contour"],
    capabilities: [
      { id: "cap-ink-stabilizer", stageId: "stage-3-inking", nameKo: "선화 손떨림 보정", plainSummaryKo: "천천히 그어도 흔들림 없는 펜선으로 다듬습니다.", keywords: ["3단계", "선화", "잉킹", "펜선", "브러시", "보정", "필압", "ink"], recommendedLevel: "beginner", primaryToolId: "brush", sandboxId: "sb-ink-stabilizer", challengeId: "mc-clean-contour" },
      { id: "cap-vector-trim", stageId: "stage-3-inking", nameKo: "교차선 지우개 정리", plainSummaryKo: "삐져나온 선 끝만 닿는 즉시 잘라냅니다.", keywords: ["3단계", "지우개", "교차선", "정리", "벡터", "끝선"], recommendedLevel: "intermediate", primaryToolId: "eraser", sandboxId: "sb-ink-stabilizer", challengeId: "mc-clean-contour" },
    ],
  },
  {
    id: "stage-4-coloring",
    order: 4,
    titleKo: "4. 채색·명암",
    subtitleKo: "참조 밑색과 3지선다 분위기 조명",
    goalSummaryKo: "틈새 방지 채우기와 시각 미리보기로 밑색·역광 명암을 빠르게 얹습니다.",
    primaryToolId: "fill",
    relatedTargets: ["stroke", "panel"],
    sandboxId: "sb-flat-fill-shade",
    challengeIds: ["mc-reference-flat-fill", "mc-rim-light-depth"],
    capabilities: [
      { id: "cap-ref-fill", stageId: "stage-4-coloring", nameKo: "참조 레이어 밑색 채우기", plainSummaryKo: "선화 레이어를 건드리지 않고 안쪽 색만 깔끔하게 채웁니다.", keywords: ["채색", "밑색", "채우기", "페인트통", "틈새", "색칠"], recommendedLevel: "beginner", primaryToolId: "fill", sandboxId: "sb-flat-fill-shade", challengeId: "mc-reference-flat-fill" },
      { id: "cap-mood-lighting", stageId: "stage-4-coloring", nameKo: "3지선다 역광·명암 프리셋", plainSummaryKo: "선명하게·부드럽게·극적으로 중 보고 고르면 명암이 적용됩니다.", keywords: ["명암", "역광", "그림자", "조명", "분위기", "3지선다"], recommendedLevel: "intermediate", primaryToolId: "fill", sandboxId: "sb-flat-fill-shade", challengeId: "mc-rim-light-depth" },
    ],
  },
  {
    id: "stage-5-lettering",
    order: 5,
    titleKo: "5. 대사·효과음",
    subtitleKo: "읽기 쉬운 말풍선과 시선 흐름 효과음",
    goalSummaryKo: "독자 눈이 자연스럽게 내려가도록 말풍선 꼬리와 효과음 외곽선을 맞춥니다.",
    primaryToolId: "balloon",
    relatedTargets: ["balloon", "sfx"],
    sandboxId: "sb-balloon-sfx",
    challengeIds: ["mc-balloon-eye-flow"],
    capabilities: [
      { id: "cap-balloon-tail", stageId: "stage-5-lettering", nameKo: "말풍선 자동 여백·꼬리", plainSummaryKo: "대사를 입력하면 줄바꿈 여백과 화자 방향을 바로 맞춥니다.", keywords: ["말풍선", "대사", "식자", "글자", "꼬리", "텍스트", "balloon"], recommendedLevel: "beginner", primaryToolId: "balloon", sandboxId: "sb-balloon-sfx", challengeId: "mc-balloon-eye-flow" },
      { id: "cap-sfx-outline", stageId: "stage-5-lettering", nameKo: "효과음 곡선·외곽선", plainSummaryKo: "의성어를 움직임에 맞춰 휘고 배경 위 가독성을 높입니다.", keywords: ["효과음", "의성어", "외곽선", "sfx", "타격음", "타이포"], recommendedLevel: "intermediate", primaryToolId: "balloon", sandboxId: "sb-balloon-sfx", challengeId: "mc-balloon-eye-flow" },
    ],
  },
  {
    id: "stage-6-collab",
    order: 6,
    titleKo: "6. 팀 검수·협업",
    subtitleKo: "P2P 스웜 공유와 외주 종료 즉시 키 회전",
    goalSummaryKo: "어시스턴트와 대용량 원고를 직접 주고받고, 계약 종료 시 열람 권한을 즉시 회수합니다.",
    primaryToolId: "select",
    relatedTargets: ["panel", "empty"],
    sandboxId: "sb-p2p-handoff",
    challengeIds: ["mc-p2p-assistant-handoff"],
    capabilities: [
      { id: "cap-p2p-swarm", stageId: "stage-6-collab", nameKo: "Merkle-RS P2P 스웜 원고 분배", plainSummaryKo: "64 KiB 청크와 복구 패리티로 끊김 없이 대용량 컷을 공유합니다.", keywords: ["협업", "어시스턴트", "스웜", "공유", "p2p", "동기화", "청크"], recommendedLevel: "intermediate", primaryToolId: "select", sandboxId: "sb-p2p-handoff", challengeId: "mc-p2p-assistant-handoff" },
      { id: "cap-mls-offboard", stageId: "stage-6-collab", nameKo: "외주 계약 종료 즉시 키 회수", plainSummaryKo: "멤버를 제외하면 즉시 새 Epoch 키로 전환해 이후 컷을 차단합니다.", keywords: ["보안", "외주", "회수", "키 회전", "암호화", "메일박스", "검수"], recommendedLevel: "pro", primaryToolId: "select", sandboxId: "sb-p2p-handoff", challengeId: "mc-p2p-assistant-handoff" },
    ],
  },
  {
    id: "stage-7-delivery",
    order: 7,
    titleKo: "7. 마감·글로벌 납품",
    subtitleKo: "연재 규격 분할과 다국어 식자 점검",
    goalSummaryKo: "플랫폼 세로 분할 규격과 폰트·에셋 권리 표기를 한 번에 확인해 납품합니다.",
    primaryToolId: "panel-cut",
    relatedTargets: ["panel", "balloon", "sfx"],
    sandboxId: "sb-delivery-preflight",
    challengeIds: ["mc-global-delivery-preflight"],
    capabilities: [
      { id: "cap-vertical-slice", stageId: "stage-7-delivery", nameKo: "연재 플랫폼 규격 세로 분할", plainSummaryKo: "가로폭과 최대 높이에 맞춰 무손실로 회차 파일을 자릅니다.", keywords: ["마감", "납품", "내보내기", "분할", "연재", "규격", "export"], recommendedLevel: "beginner", primaryToolId: "panel-cut", sandboxId: "sb-delivery-preflight", challengeId: "mc-global-delivery-preflight" },
      { id: "cap-global-rights-bom", stageId: "stage-7-delivery", nameKo: "글로벌 번역·권리 명세 확인", plainSummaryKo: "사용한 폰트와 3D 에셋의 상업 라이선스를 마감 전에 검증합니다.", keywords: ["글로벌", "번역", "다국어", "라이선스", "권리", "출고"], recommendedLevel: "pro", primaryToolId: "select", sandboxId: "sb-delivery-preflight", challengeId: "mc-global-delivery-preflight" },
    ],
  },
]);
