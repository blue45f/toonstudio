/**
 * ToonStudio Track-11 초직관 작업실 정적 카탈로그.
 *
 * - 5종 규모 프리셋(1인 작가~대형 CP), 5종 시작 의도, 14종 무전문용어 한글 액션,
 *   4방향 상황 인지 방사형 퀵 링 데이터를 단일 정본으로 보관한다.
 * - Calm Atelier 순수 OKLCH 색상만 사용한다(바이올렛 270~320° 미사용).
 */

import type {
  EffortlessToolAction,
  PlainKoreanActionEntry,
  QuickStartIntent,
  RadialQuickAction,
  RadialTargetKind,
  SplitBeforeAfterPreviewConfig,
  StudioScalePreset,
  TouchGestureBinding,
} from "./effortless-ux-types";

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const entry of Object.values(value as Record<string, unknown>)) {
      if (entry !== null && typeof entry === "object" && !Object.isFrozen(entry)) {
        deepFreeze(entry);
      }
    }
  }
  return value;
}

export const EFFORTLESS_CONTROL_BUDGET = deepFreeze({
  minVisible: 5 as const,
  preferredMaxVisible: 7 as const,
  hardMaxVisible: 9 as const,
  minCanvasPctStandard: 82 as const,
  minCanvasPctSoloFocus: 88 as const,
  topContextBarHeightPx: 44 as const,
  splitPreviewDurationMs: 200 as const,
});

export interface ScalePresetSpec {
  readonly labelKo: string;
  readonly teamRangeKo: string;
  readonly defaultFocusMode: boolean;
  readonly baseControlTarget: 5 | 6 | 7;
  readonly chromeOverheadPct: number;
  readonly scaleControl: EffortlessToolAction | null;
  readonly secondaryProTools: readonly EffortlessToolAction[];
  readonly collaborationHintsKo: readonly string[];
}

export interface IntentPresetSpec {
  readonly labelKo: string;
  readonly subtitleKo: string;
  readonly accentOklch: string;
  readonly coreTools: readonly EffortlessToolAction[];
  readonly collapsedTools: readonly EffortlessToolAction[];
}

export interface RadialRingCatalogEntry {
  readonly targetLabelKo: string;
  readonly actions: readonly [
    RadialQuickAction,
    RadialQuickAction,
    RadialQuickAction,
    RadialQuickAction,
  ];
}

const DEFAULT_SPLIT_PREVIEW: SplitBeforeAfterPreviewConfig = Object.freeze({
  enabled: true,
  transitionDurationMs: EFFORTLESS_CONTROL_BUDGET.splitPreviewDurationMs,
  defaultSplitRatio: 0.5,
  keyboardToggleKey: "Space",
  dragHandleAriaLabelKo: "적용 전후 반갈라 비교선",
  reducedMotionInstant: false,
});

export const STUDIO_SCALE_CATALOG: Readonly<Record<StudioScalePreset, ScalePresetSpec>> =
  deepFreeze({
    "solo-creator": {
      labelKo: "1인 작가",
      teamRangeKo: "혼자서 기획·작화·마감",
      defaultFocusMode: true,
      baseControlTarget: 5,
      chromeOverheadPct: 9.2,
      scaleControl: null,
      secondaryProTools: [
        { id: "solo-crew-delegate", plainLabelKo: "가상 팀원 맡기기", outcomeHintKo: "밑색·명암·마감 점검을 비파괴로 요청", shortcut: "Shift+V", category: "review", priority: 8 },
        { id: "solo-timemachine", plainLabelKo: "타임머신 되짚기", outcomeHintKo: "작업 이력을 손실 없이 시간축으로 이동", shortcut: "Shift+T", category: "review", priority: 9 },
      ],
      collaborationHintsKo: ["혼자 집중할 수 있게 공유 패널을 숨기고 캔버스를 넓혔습니다."],
    },
    "writer-artist-duo": {
      labelKo: "글·그림 2인 팀",
      teamRangeKo: "스토리 1인 · 작화 1인",
      defaultFocusMode: false,
      baseControlTarget: 6,
      chromeOverheadPct: 12.8,
      scaleControl: { id: "duo-script-pin", plainLabelKo: "콘티 메모 고정", outcomeHintKo: "글 작가 대사 수정 메모를 컷 옆에 표시", shortcut: "M", category: "handoff", priority: 6 },
      secondaryProTools: [
        { id: "duo-dialogue-diff", plainLabelKo: "대사 수정 비교", outcomeHintKo: "초안과 수정 대사를 컷별로 바로 대조", shortcut: "Shift+M", category: "handoff", priority: 8 },
      ],
      collaborationHintsKo: ["글 작가가 고친 대사를 컷 옆 메모로 바로 받아 얹을 수 있습니다."],
    },
    "assistant-pod": {
      labelKo: "어시스턴트 소팀",
      teamRangeKo: "메인 작가 + 어시 2~4인",
      defaultFocusMode: false,
      baseControlTarget: 6,
      chromeOverheadPct: 14.2,
      scaleControl: { id: "pod-cut-handoff", plainLabelKo: "컷 넘겨주기", outcomeHintKo: "선화 끝난 컷을 밑색 담당자에게 잠금 전달", shortcut: "H", category: "handoff", priority: 6 },
      secondaryProTools: [
        { id: "pod-palette-lock", plainLabelKo: "지정 색표 잠금", outcomeHintKo: "팀 전체가 같은 캐릭터 밑색 팔레트 유지", shortcut: "Shift+P", category: "color", priority: 8 },
      ],
      collaborationHintsKo: ["담당 중인 컷만 가볍게 잠가 선화·밑색 작업 충돌을 막습니다."],
    },
    "small-studio": {
      labelKo: "중소 스튜디오",
      teamRangeKo: "6~20인 다작·분업 팀",
      defaultFocusMode: false,
      baseControlTarget: 7,
      chromeOverheadPct: 15.6,
      scaleControl: { id: "studio-style-sheet", plainLabelKo: "작화 기준 시트", outcomeHintKo: "회차 공통 선 굵기·조명 기준을 바로 대조", shortcut: "Y", category: "review", priority: 6 },
      secondaryProTools: [
        { id: "studio-pd-queue", plainLabelKo: "PD 검토 대기열", outcomeHintKo: "마감 임박 컷만 모아 한 번에 승인", shortcut: "Shift+Q", category: "handoff", priority: 8 },
      ],
      collaborationHintsKo: ["선화·채색·식자 담당자가 같은 작화 기준 시트를 보며 보조를 맞춥니다."],
    },
    "enterprise-cp": {
      labelKo: "대형 CP·제작사",
      teamRangeKo: "20인+ 다작·글로벌 연재",
      defaultFocusMode: false,
      baseControlTarget: 7,
      chromeOverheadPct: 16.4,
      scaleControl: { id: "cp-rights-gate", plainLabelKo: "출고 권리 점검", outcomeHintKo: "폰트·소재 라이선스와 해외 식자 여백 확인", shortcut: "R", category: "review", priority: 6 },
      secondaryProTools: [
        { id: "cp-episode-lock", plainLabelKo: "회차 승인 잠금", outcomeHintKo: "검수 통과 회차를 납품본으로 고정", shortcut: "Shift+L", category: "handoff", priority: 8 },
      ],
      collaborationHintsKo: ["회차별 권한과 저작권 출고 점검을 기본 도구 7개 안에서 바로 확인합니다."],
    },
  });

export const QUICK_START_INTENT_CATALOG: Readonly<Record<QuickStartIntent, IntentPresetSpec>> =
  deepFreeze({
    "draw-first-cut": {
      labelKo: "첫 컷 바로 그리기",
      subtitleKo: "복잡한 설정 없이 컷 틀과 펜을 바로 꺼냅니다.",
      accentOklch: "oklch(0.46 0.09 156)",
      coreTools: [
        { id: "tool-pen", plainLabelKo: "부드러운 펜", outcomeHintKo: "필압대로 선화 그리기", shortcut: "B", category: "draw", priority: 1 },
        { id: "tool-eraser", plainLabelKo: "깔끔 지우개", outcomeHintKo: "선 밖 잔선 빠르게 정리", shortcut: "E", category: "draw", priority: 2 },
        { id: "tool-cut-frame", plainLabelKo: "컷 나누기", outcomeHintKo: "웹툰 세로 컷 틀 바로 생성", shortcut: "K", category: "draw", priority: 3 },
        { id: "tool-line-smooth", plainLabelKo: "떨림 잡기", outcomeHintKo: "손떨림 줄여 매끈한 곡선", shortcut: "S", category: "draw", priority: 4 },
        { id: "tool-undo-quick", plainLabelKo: "바로 되돌리기", outcomeHintKo: "두 손가락 탭과 동일하게 복구", shortcut: "Z", category: "review", priority: 5 },
        { id: "tool-reference-pin", plainLabelKo: "참고 그림 띄우기", outcomeHintKo: "캐릭터 설정화 한쪽에 고정", shortcut: "P", category: "draw", priority: 7 },
      ],
      collapsedTools: [
        { id: "pro-symmetry-ruler", plainLabelKo: "좌우 대칭 자", outcomeHintKo: "정면 얼굴·소품 대칭 작화", shortcut: "Shift+Y", category: "draw", priority: 9 },
        { id: "pro-perspective-grid", plainLabelKo: "투시 보조 선", outcomeHintKo: "배경 소실점 맞추기", shortcut: "Shift+G", category: "draw", priority: 10 },
      ],
    },
    "color-lineart-fast": {
      labelKo: "선화 깔끔하게 채색",
      subtitleKo: "선화 틈새를 자동으로 막고 지정 색을 붓듯 채웁니다.",
      accentOklch: "oklch(0.56 0.12 48)",
      coreTools: [
        { id: "tool-gap-fill", plainLabelKo: "틈새 막고 채우기", outcomeHintKo: "열린 선화도 번짐 없이 밑색 채움", shortcut: "G", category: "color", priority: 1 },
        { id: "tool-palette-pick", plainLabelKo: "캐릭터 색표", outcomeHintKo: "등록한 피부·머리 색 원클릭 선택", shortcut: "I", category: "color", priority: 2 },
        { id: "tool-clip-lock", plainLabelKo: "영역 안만 칠하기", outcomeHintKo: "칠한 영역 밖으로 안 삐져나가게 잠금", shortcut: "A", category: "color", priority: 3 },
        { id: "tool-soft-brush", plainLabelKo: "부드러운 채색 붓", outcomeHintKo: "홍조·그라데이션 자연스럽게 얹기", shortcut: "B", category: "color", priority: 4 },
        { id: "tool-split-preview", plainLabelKo: "반갈라 전후 비교", outcomeHintKo: "0.2초 전환으로 채색 전후 확인", shortcut: "Space", category: "review", priority: 5 },
        { id: "tool-flat-cleanup", plainLabelKo: "빈 점 메우기", outcomeHintKo: "선화 모서리 하얀 빈칸 자동 메움", shortcut: "F", category: "color", priority: 7 },
      ],
      collapsedTools: [
        { id: "pro-color-harmony", plainLabelKo: "배색 균형 맞추기", outcomeHintKo: "컷 전체 색온도 한 번에 보정", shortcut: "Shift+C", category: "color", priority: 9 },
        { id: "pro-line-recolor", plainLabelKo: "선화 색 바꾸기", outcomeHintKo: "피부·배경에 맞게 선 색 부드럽게 전환", shortcut: "Shift+R", category: "color", priority: 10 },
      ],
    },
    "lettering-and-balloons": {
      labelKo: "대사·말풍선 바로 얹기",
      subtitleKo: "대사만 넣으면 말풍선 크기와 줄바꿈을 알맞게 잡습니다.",
      accentOklch: "oklch(0.50 0.09 215)",
      coreTools: [
        { id: "tool-balloon-add", plainLabelKo: "말풍선 꺼내기", outcomeHintKo: "기본·생각·외침 말풍선 즉시 배치", shortcut: "T", category: "lettering", priority: 1 },
        { id: "tool-tail-aim", plainLabelKo: "말풍선 꼬리 방향", outcomeHintKo: "화자 입 쪽으로 꼬리 방향 조절", shortcut: "L", category: "lettering", priority: 2 },
        { id: "tool-line-wrap", plainLabelKo: "줄바꿈 자동 정렬", outcomeHintKo: "단어 끊김 없이 말풍선 중앙 정렬", shortcut: "W", category: "lettering", priority: 3 },
        { id: "tool-sfx-stamp", plainLabelKo: "효과음 글자", outcomeHintKo: "장면에 맞는 의성어 스타일 적용", shortcut: "X", category: "lettering", priority: 4 },
        { id: "tool-overflow-check", plainLabelKo: "말풍선 넘침 확인", outcomeHintKo: "잘린 글자·오타 즉시 표시", shortcut: "Q", category: "review", priority: 5 },
        { id: "tool-mobile-read", plainLabelKo: "모바일 글자 크기", outcomeHintKo: "스마트폰 화면 기준 가독성 확인", shortcut: "V", category: "lettering", priority: 7 },
      ],
      collapsedTools: [
        { id: "pro-lang-preview", plainLabelKo: "번역 말풍선 여유", outcomeHintKo: "영문·일문 식자 시 넘침 미리 확인", shortcut: "Shift+E", category: "lettering", priority: 9 },
      ],
    },
    "scene-lighting-mood": {
      labelKo: "컷 분위기·조명 맞추기",
      subtitleKo: "광원 방향만 고르면 2단 셀 명암과 배경 빛이 함께 맞습니다.",
      accentOklch: "oklch(0.54 0.11 72)",
      coreTools: [
        { id: "tool-light-dir", plainLabelKo: "광원 방향 돌리기", outcomeHintKo: "햇빛·실내등 각도 손가락으로 회전", shortcut: "D", category: "lighting", priority: 1 },
        { id: "tool-cel-shadow", plainLabelKo: "2단 명암 얹기", outcomeHintKo: "웹툰 특유의 선명한 그림자 층 추가", shortcut: "N", category: "lighting", priority: 2 },
        { id: "tool-denoise-clean", plainLabelKo: "어두운 컷 노이즈 걷어내기", outcomeHintKo: "야간·실내 컷 거친 입자 말끔히 정돈", shortcut: "U", category: "lighting", priority: 3 },
        { id: "tool-rim-glow", plainLabelKo: "인물 테두리 역광", outcomeHintKo: "배경과 인물을 또렷이 분리", shortcut: "O", category: "lighting", priority: 4 },
        { id: "tool-split-mood", plainLabelKo: "반갈라 전후 비교", outcomeHintKo: "조명 적용 전후를 0.2초로 대조", shortcut: "Space", category: "review", priority: 5 },
        { id: "tool-bg-soften", plainLabelKo: "배경 살짝 흐리기", outcomeHintKo: "시선이 인물에 모이게 원경 정리", shortcut: "F", category: "lighting", priority: 7 },
      ],
      collapsedTools: [
        { id: "pro-episode-lut", plainLabelKo: "회차 색감 통일", outcomeHintKo: "장면 전체 시간대 색감 한 번에 맞춤", shortcut: "Shift+U", category: "lighting", priority: 9 },
      ],
    },
    "deadline-export-check": {
      labelKo: "마감 점검 후 바로 출고",
      subtitleKo: "오타, 저작권, 연재 규격, 인쇄 잉크 번짐을 한 번에 점검합니다.",
      accentOklch: "oklch(0.49 0.10 132)",
      coreTools: [
        { id: "tool-qc-scan", plainLabelKo: "오타·빈칸 점검", outcomeHintKo: "말풍선 넘침과 칠 안 된 컷 탐지", shortcut: "1", category: "review", priority: 1 },
        { id: "tool-rights-check", plainLabelKo: "폰트·소재 저작권 확인", outcomeHintKo: "출고 전 사용 권리 누락 여부 점검", shortcut: "2", category: "review", priority: 2 },
        { id: "tool-ink-safe", plainLabelKo: "인쇄소 잉크 번짐 미리 잡기", outcomeHintKo: "단행본 인쇄 시 과도한 잉크 농도 정리", shortcut: "3", category: "review", priority: 3 },
        { id: "tool-scroll-preview", plainLabelKo: "세로 스크롤 미리보기", outcomeHintKo: "독자 스마트폰 비율로 컷 호흡 확인", shortcut: "4", category: "review", priority: 4 },
        { id: "tool-export-pack", plainLabelKo: "연재 파일 묶어 내보내기", outcomeHintKo: "플랫폼 규격에 맞춰 자동 분할 저장", shortcut: "5", category: "review", priority: 5 },
        { id: "tool-backup-snap", plainLabelKo: "안전 보관본 남기기", outcomeHintKo: "출고 직전 상태를 타임머신에 고정", shortcut: "6", category: "review", priority: 7 },
      ],
      collapsedTools: [
        { id: "pro-print-bleed", plainLabelKo: "재단선·여백 가이드", outcomeHintKo: "단행본 제본 잘림 구간 확인", shortcut: "Shift+B", category: "review", priority: 9 },
      ],
    },
  });

/** 14종 전문 용어 제거 · 결과 중심 한글 액션 카탈로그 */
export const PLAIN_KOREAN_ACTION_CATALOG: readonly PlainKoreanActionEntry[] = deepFreeze([
  { id: "denoise-dark-cut", technicalTerms: ["À-Trous", "A-Trous", "atrous", "wavelet denoise"], plainKoreanLabel: "어두운 컷 노이즈 걷어내기", outcomeSummaryKo: "야간·실내 컷의 거친 점만 지우고 선화는 또렷하게 남깁니다.", category: "clean", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 42 },
  { id: "gap-close-flat-fill", technicalTerms: ["SDF Gap-Close", "sdf gap close", "signed distance field"], plainKoreanLabel: "선화 틈새 막고 깔끔 채색", outcomeSummaryKo: "미세하게 열린 선 사이를 알아서 막아 색이 밖으로 새지 않습니다.", category: "color", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 28 },
  { id: "print-ink-bleed-guard", technicalTerms: ["CMYK TAC 320%", "cmyk tac", "total area coverage"], plainKoreanLabel: "인쇄소 잉크 번짐 미리 잡기", outcomeSummaryKo: "종이 단행본 인쇄 시 어두운 부분이 뭉개지지 않게 잉크 양을 맞춥니다.", category: "print-export", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 55 },
  { id: "alpha-lock-stay-inside", technicalTerms: ["Alpha Lock", "preserve transparency", "alpha channel mask"], plainKoreanLabel: "칠한 영역 밖으로 안 번지게 잠그기", outcomeSummaryKo: "이미 칠한 인물·옷 안쪽에만 명암과 무늬를 안전하게 덧칠합니다.", category: "color", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 12 },
  { id: "multiply-natural-shadow", technicalTerms: ["Multiply Blend", "multiply composite"], plainKoreanLabel: "그림자 색 자연스럽게 겹치기", outcomeSummaryKo: "밑색을 탁하게 덮지 않고 투명한 셀 그림자처럼 겹칩니다.", category: "lighting", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 16 },
  { id: "depth-bg-soften", technicalTerms: ["Gaussian Blur", "bokeh depth blur", "dof blur"], plainKoreanLabel: "배경 살짝 흐려 인물 돋보이기", outcomeSummaryKo: "인물 윤곽은 살리고 뒤쪽 배경만 부드럽게 물러나게 합니다.", category: "lighting", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 24 },
  { id: "smooth-balloon-curve", technicalTerms: ["Bezier Handle", "cubic bezier", "vector spline"], plainKoreanLabel: "말풍선·선 곡률 부드럽게 다듬기", outcomeSummaryKo: "각진 말풍선과 꺾인 선을 손으로 훑어 자연스럽게 둥글립니다.", category: "lettering", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 14 },
  { id: "gamut-shift-guard", technicalTerms: ["OKLCH Gamut Clamp", "gamut clip", "icc profile clamp"], plainKoreanLabel: "모바일·인쇄 색감 틀어짐 방지", outcomeSummaryKo: "휴대폰 화면과 인쇄본 사이의 튀는 색 차이를 차분히 맞춥니다.", category: "print-export", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 22 },
  { id: "contact-shadow-depth", technicalTerms: ["Ambient Occlusion", "contact ao", "ssao"], plainKoreanLabel: "발밑·옷 주름 틈새 음영 더하기", outcomeSummaryKo: "캐릭터가 배경 위에 떠 보이지 않게 맞닿은 모서리에 은은한 그림자를 넣습니다.", category: "lighting", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 36 },
  { id: "lineart-stairstep-fix", technicalTerms: ["Anti-Aliasing", "subpixel aa", "jaggies filter"], plainKoreanLabel: "선화 계단 현상 매끈하게 펴기", outcomeSummaryKo: "확대해도 선 테두리가 깨지지 않게 가장자리를 고르게 정리합니다.", category: "clean", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 18 },
  { id: "relight-cel-direction", technicalTerms: ["Normal Map Relight", "2d cel normal", "spherical harmonics"], plainKoreanLabel: "광원 방향만 돌려 2단 명암 바꾸기", outcomeSummaryKo: "다시 칠하지 않고 빛이 오는 각도만 돌려 컷 분위기를 바꿉니다.", category: "lighting", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 48 },
  { id: "team-conflict-auto-merge", technicalTerms: ["CRDT Conflict Merge", "opfs snapshot sync", "crdt delta"], plainKoreanLabel: "팀원 수정본 충돌 없이 합치기", outcomeSummaryKo: "동시에 고친 컷과 대사를 덮어쓰기 없이 안전하게 합칩니다.", category: "stage", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 19 },
  { id: "export-sharp-resolution", technicalTerms: ["DPI Resample", "bicubic upscale", "lanczos resample"], plainKoreanLabel: "출고용 해상도 선명하게 맞추기", outcomeSummaryKo: "연재 플랫폼·단행본 크기에 맞춰 선이 흐려지지 않게 크기를 조절합니다.", category: "print-export", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 34 },
  { id: "rights-bom-preflight", technicalTerms: ["Rights BOM Preflight", "asset license audit", "bom manifest"], plainKoreanLabel: "폰트·소재 저작권 출고 전 확인", outcomeSummaryKo: "상업 연재에 쓸 수 없는 폰트나 배경 소재가 섞였는지 출고 전에 걸러냅니다.", category: "print-export", splitPreview: DEFAULT_SPLIT_PREVIEW, estimatedLocalMs: 26 },
]);

export const EXTRA_FORBIDDEN_JARGON: ReadonlyArray<{
  readonly term: string;
  readonly suggestedPlainKorean: string;
}> = deepFreeze([
  { term: "PBR", suggestedPlainKorean: "재질 질감" },
  { term: "UUID", suggestedPlainKorean: "항목 번호" },
  { term: "WGSL", suggestedPlainKorean: "그래픽 가속" },
  { term: "CUDA", suggestedPlainKorean: "그래픽 가속" },
  { term: "Shader", suggestedPlainKorean: "빛·질감 효과" },
  { term: "CMYK", suggestedPlainKorean: "인쇄 색감" },
  { term: "SDF", suggestedPlainKorean: "선화 틈새 보정" },
  { term: "CRDT", suggestedPlainKorean: "동시 작업 자동 합치기" },
  { term: "DPI", suggestedPlainKorean: "출고 해상도" },
  { term: "Bezier", suggestedPlainKorean: "곡선 조절" },
  { term: "OKLCH", suggestedPlainKorean: "색감 기준" },
  { term: "AO", suggestedPlainKorean: "틈새 음영" },
  { term: "LUT", suggestedPlainKorean: "회차 색감 통일" },
  { term: "OPFS", suggestedPlainKorean: "로컬 안전 저장소" },
  { term: "TAC", suggestedPlainKorean: "인쇄 잉크 총량" },
]);

export const STANDARD_GESTURE_BINDINGS: readonly TouchGestureBinding[] = deepFreeze([
  { id: "two-finger-tap-undo", gestureKo: "두 손가락 탭", actionKo: "방금 작업 되돌리기", fingerCount: 2 },
  { id: "three-finger-swipe-tidy", gestureKo: "세 손가락 쓸어내리기", actionKo: "주변 패널 깔끔히 정리", fingerCount: 3 },
  { id: "three-finger-split-compare", gestureKo: "세 손가락 좌우 쓸기", actionKo: "0.2초 반갈라 전후 비교", fingerCount: 3 },
]);

export const RADIAL_QUICK_RING_CATALOG: Readonly<
  Record<RadialTargetKind, RadialRingCatalogEntry>
> = deepFreeze({
  lineart: {
    targetLabelKo: "선화 위",
    actions: [
      { slot: "north", angleDeg: 0, id: "radial-gap-fill", plainLabelKo: "틈새 막고 채색", outcomeKo: "열린 선화 자동 봉합 후 밑색 채움", shortcut: "G", accentOklch: "oklch(0.46 0.09 156)" },
      { slot: "east", angleDeg: 90, id: "radial-line-polish", plainLabelKo: "선 굵기 정리", outcomeKo: "거친 필압·계단 현상 매끈 보정", shortcut: "S", accentOklch: "oklch(0.56 0.12 48)" },
      { slot: "south", angleDeg: 180, id: "radial-cel-shade", plainLabelKo: "2단 명암 얹기", outcomeKo: "광원 기준 셀 그림자 비파괴 제안", shortcut: "N", accentOklch: "oklch(0.50 0.09 215)" },
      { slot: "west", angleDeg: 270, id: "radial-line-tint", plainLabelKo: "선화 색 바꾸기", outcomeKo: "선 안쪽만 부드럽게 색감 입히기", shortcut: "R", accentOklch: "oklch(0.54 0.11 72)" },
    ],
  },
  "empty-canvas": {
    targetLabelKo: "빈 캔버스",
    actions: [
      { slot: "north", angleDeg: 0, id: "radial-cut-split", plainLabelKo: "새 컷 나누기", outcomeKo: "세로 웹툰 여백에 맞춰 컷 분할", shortcut: "K", accentOklch: "oklch(0.46 0.09 156)" },
      { slot: "east", angleDeg: 90, id: "radial-sketch-pen", plainLabelKo: "스케치 펜", outcomeKo: "연필 질감 러프 펜 즉시 선택", shortcut: "B", accentOklch: "oklch(0.56 0.12 48)" },
      { slot: "south", angleDeg: 180, id: "radial-bg-tone", plainLabelKo: "배경 톤 깔기", outcomeKo: "컷 분위기에 맞는 기본 배경색 채움", shortcut: "F", accentOklch: "oklch(0.50 0.09 215)" },
      { slot: "west", angleDeg: 270, id: "radial-add-balloon", plainLabelKo: "말풍선 꺼내기", outcomeKo: "대사 입력용 말풍선 바로 배치", shortcut: "T", accentOklch: "oklch(0.54 0.11 72)" },
    ],
  },
  "speech-balloon": {
    targetLabelKo: "말풍선 위",
    actions: [
      { slot: "north", angleDeg: 0, id: "radial-tail-turn", plainLabelKo: "꼬리 방향 조절", outcomeKo: "말하는 인물 쪽으로 꼬리 바로 이동", shortcut: "L", accentOklch: "oklch(0.50 0.09 215)" },
      { slot: "east", angleDeg: 90, id: "radial-auto-wrap", plainLabelKo: "줄바꿈 정리", outcomeKo: "읽기 편한 한국어 어절 단위로 정렬", shortcut: "W", accentOklch: "oklch(0.46 0.09 156)" },
      { slot: "south", angleDeg: 180, id: "radial-shout-frame", plainLabelKo: "강조 테두리", outcomeKo: "일반·생각·외침 말풍선 즉시 전환", shortcut: "X", accentOklch: "oklch(0.56 0.12 48)" },
      { slot: "west", angleDeg: 270, id: "radial-typo-scan", plainLabelKo: "오타·넘침 확인", outcomeKo: "잘린 글자와 맞춤법 바로 점검", shortcut: "Q", accentOklch: "oklch(0.54 0.11 72)" },
    ],
  },
  "stage-3d": {
    targetLabelKo: "3D 배경·무대 위",
    actions: [
      { slot: "north", angleDeg: 0, id: "radial-camera-tilt", plainLabelKo: "카메라 각도 돌리기", outcomeKo: "하이·로우 앵글 손가락으로 바로 조정", shortcut: "C", accentOklch: "oklch(0.50 0.09 215)" },
      { slot: "east", angleDeg: 90, id: "radial-line-extract", plainLabelKo: "배경 선화 뽑기", outcomeKo: "현재 구도 그대로 깔끔한 배경 선 추출", shortcut: "L", accentOklch: "oklch(0.46 0.09 156)" },
      { slot: "south", angleDeg: 180, id: "radial-time-light", plainLabelKo: "시간대 조명 전환", outcomeKo: "아침·노을·야간 조명 원클릭 전환", shortcut: "D", accentOklch: "oklch(0.56 0.12 48)" },
      { slot: "west", angleDeg: 270, id: "radial-eye-height", plainLabelKo: "눈높이 맞추기", outcomeKo: "캐릭터 키에 맞춰 수평선 자동 정렬", shortcut: "E", accentOklch: "oklch(0.54 0.11 72)" },
    ],
  },
});
