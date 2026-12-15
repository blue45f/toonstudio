/**
 * 60초 레벨-1 스타터 컷 · 3지선다 라이브 프리뷰 · 30초 즉시 실습 샌드박스 · 2분 마이크로 챌린지 카탈로그.
 */

import type { WorkflowStageId } from "./anchored-adaptivity-and-atlas-engine";

export type Level1BeatId =
  | "ki-first-stroke"
  | "sho-dialogue-line"
  | "ten-bg3d-angle"
  | "ketsu-vertical-preview-save";

export type StarterCameraAngleId =
  | "eye-level-street"
  | "low-angle-drama"
  | "over-shoulder-rooftop";

export interface Level1BeatDefinition {
  readonly id: Level1BeatId;
  readonly kishotenketsuKo: "기(起)" | "승(承)" | "전(轉)" | "결(結)";
  readonly order: 1 | 2 | 3 | 4;
  readonly budgetSeconds: 15;
  readonly titleKo: string;
  readonly actionPromptKo: string;
  readonly completionRuleKo: string;
}

export type ThreeChoiceCategoryId = "ink-finish" | "scene-lighting" | "panel-mood";
export type ThreeChoiceOptionId = "crisp" | "soft" | "dramatic";

export interface ThreeChoiceVisualOption {
  readonly id: ThreeChoiceOptionId;
  readonly labelKo: "선명하게" | "부드럽게" | "극적으로";
  readonly previewCaptionKo: string;
  readonly plainOutcomeKo: string;
  readonly internalParams: Readonly<{
    readonly contrastRatio: number;
    readonly edgeSoftness: number;
    readonly shadowDepth: number;
    readonly strokeWeightMultiplier: number;
    readonly highlightBoost: number;
  }>;
}

export interface ThreeChoiceCategorySpec {
  readonly id: ThreeChoiceCategoryId;
  readonly titleKo: string;
  readonly promptKo: string;
  readonly options: readonly [
    ThreeChoiceVisualOption,
    ThreeChoiceVisualOption,
    ThreeChoiceVisualOption,
  ];
}

export interface InstantPracticeSandbox {
  readonly id: string;
  readonly stageId: WorkflowStageId;
  readonly durationSeconds: 30;
  readonly titleKo: string;
  readonly tryPromptKo: string;
  readonly controlLabelKo: string;
  readonly minValue: number;
  readonly maxValue: number;
  readonly defaultValue: number;
  readonly unitLabelKo: string;
  readonly liveFeedbackKo: (value: number) => string;
}

export interface MicroChallengeNode {
  readonly id: string;
  readonly stageId: WorkflowStageId;
  readonly titleKo: string;
  readonly goalKo: string;
  readonly durationSeconds: 120;
  readonly prerequisites: readonly string[];
}

export const LEVEL1_STARTER_BEATS: readonly Level1BeatDefinition[] = Object.freeze([
  { id: "ki-first-stroke", kishotenketsuKo: "기(起)", order: 1, budgetSeconds: 15, titleKo: "첫 선 긋기", actionPromptKo: "캔버스에 짧은 선 하나를 그어 캐릭터 실루엣을 시작하세요.", completionRuleKo: "좌표 2개 이상 · 길이 24px 이상 스트로크" },
  { id: "sho-dialogue-line", kishotenketsuKo: "승(承)", order: 2, budgetSeconds: 15, titleKo: "말풍선 대사 1줄", actionPromptKo: "장면에 어울리는 한 줄 대사를 넣어 컷의 의미를 살리세요.", completionRuleKo: "공백 제외 2자 이상 대사 배치" },
  { id: "ten-bg3d-angle", kishotenketsuKo: "전(轉)", order: 3, budgetSeconds: 15, titleKo: "3D 배경 앵글 1클릭", actionPromptKo: "눈높이·로우앵글·옥상 시점 중 하나를 눌러 공간감을 더하세요.", completionRuleKo: "3D 카메라 앵글 프리셋 1종 선택" },
  { id: "ketsu-vertical-preview-save", kishotenketsuKo: "결(結)", order: 4, budgetSeconds: 15, titleKo: "세로 컷 미리보기 저장", actionPromptKo: "모바일 세로 스크롤 비율로 확인하고 첫 컷을 바로 저장하세요.", completionRuleKo: "앞 3단계 완료 후 로컬 미리보기 컷 저장" },
]);

export const STARTER_CAMERA_ANGLE_LABELS: Readonly<Record<StarterCameraAngleId, string>> =
  Object.freeze({
    "eye-level-street": "눈높이 골목 시점",
    "low-angle-drama": "올려다보는 극적 로우앵글",
    "over-shoulder-rooftop": "어깨너머 옥상 노을 시점",
  });

export const THREE_CHOICE_VISUAL_PRESETS: readonly ThreeChoiceCategorySpec[] = Object.freeze([
  {
    id: "ink-finish",
    titleKo: "선화 느낌 고르기",
    promptKo: "복잡한 필압 곡선 수치 대신 원하는 선 느낌을 보고 고르세요.",
    options: [
      { id: "crisp", labelKo: "선명하게", previewCaptionKo: "또렷한 웹툰 기본 펜선 · 얇고 깨끗한 끝맺음", plainOutcomeKo: "윤곽이 또렷해져 밑색 채우기가 새지 않습니다.", internalParams: { contrastRatio: 1.25, edgeSoftness: 0.1, shadowDepth: 0.35, strokeWeightMultiplier: 1.0, highlightBoost: 0.15 } },
      { id: "soft", labelKo: "부드럽게", previewCaptionKo: "연필 질감과 온기가 남는 일상·감성 펜선", plainOutcomeKo: "인물 표정과 머리카락 선이 편안하게 읽힙니다.", internalParams: { contrastRatio: 0.92, edgeSoftness: 0.58, shadowDepth: 0.22, strokeWeightMultiplier: 1.08, highlightBoost: 0.25 } },
      { id: "dramatic", labelKo: "극적으로", previewCaptionKo: "강약 대비가 큰 액션·스릴러 붓펜 터치", plainOutcomeKo: "어두운 그림자 면이 강조돼 긴장감이 살아납니다.", internalParams: { contrastRatio: 1.55, edgeSoftness: 0.14, shadowDepth: 0.78, strokeWeightMultiplier: 1.28, highlightBoost: 0.32 } },
    ],
  },
  {
    id: "scene-lighting",
    titleKo: "장면 빛·명암 고르기",
    promptKo: "조명 용어를 외우지 않아도 컷의 시간대와 분위기를 바로 바꿉니다.",
    options: [
      { id: "crisp", labelKo: "선명하게", previewCaptionKo: "맑은 낮 직사광 · 또렷한 그림자 경계", plainOutcomeKo: "캐릭터와 배경 정보가 한눈에 깔끔하게 보입니다.", internalParams: { contrastRatio: 1.2, edgeSoftness: 0.18, shadowDepth: 0.42, strokeWeightMultiplier: 1.0, highlightBoost: 0.4 } },
      { id: "soft", labelKo: "부드럽게", previewCaptionKo: "창가 확산광 · 포근한 노을과 옅은 반사광", plainOutcomeKo: "대화 컷과 감정 클로즈업이 부드럽게 이어집니다.", internalParams: { contrastRatio: 0.95, edgeSoftness: 0.72, shadowDepth: 0.28, strokeWeightMultiplier: 0.96, highlightBoost: 0.35 } },
      { id: "dramatic", labelKo: "극적으로", previewCaptionKo: "강한 역광 테두리 · 깊은 명암 대비", plainOutcomeKo: "엔딩 컷과 결정적 대사에 시선이 강하게 모입니다.", internalParams: { contrastRatio: 1.62, edgeSoftness: 0.2, shadowDepth: 0.85, strokeWeightMultiplier: 1.12, highlightBoost: 0.65 } },
    ],
  },
  {
    id: "panel-mood",
    titleKo: "컷 분위기 톤 고르기",
    promptKo: "채도와 대비 슬라이더를 일일이 만지지 않고 3가지 중 바로 적용합니다.",
    options: [
      { id: "crisp", labelKo: "선명하게", previewCaptionKo: "깔끔한 연재 표준 컬러 밸런스", plainOutcomeKo: "모바일 밝기가 낮아도 인물과 배경이 잘 구분됩니다.", internalParams: { contrastRatio: 1.15, edgeSoftness: 0.2, shadowDepth: 0.35, strokeWeightMultiplier: 1.0, highlightBoost: 0.28 } },
      { id: "soft", labelKo: "부드럽게", previewCaptionKo: "차분한 수채화 감성 · 낮은 피로도 톤", plainOutcomeKo: "회상 장면이나 잔잔한 독백 컷에 잘 어울립니다.", internalParams: { contrastRatio: 0.88, edgeSoftness: 0.65, shadowDepth: 0.2, strokeWeightMultiplier: 0.94, highlightBoost: 0.22 } },
      { id: "dramatic", labelKo: "극적으로", previewCaptionKo: "묵직한 느와르 대비 · 하이라이트 집중", plainOutcomeKo: "반전과 충격 장면의 몰입도를 끌어올립니다.", internalParams: { contrastRatio: 1.5, edgeSoftness: 0.16, shadowDepth: 0.82, strokeWeightMultiplier: 1.15, highlightBoost: 0.55 } },
    ],
  },
]);

export const INSTANT_PRACTICE_SANDBOXES: readonly InstantPracticeSandbox[] = Object.freeze([
  {
    id: "sb-panel-pacing",
    stageId: "stage-1-concept",
    durationSeconds: 30,
    titleKo: "세로 컷 호흡 30초 체험",
    tryPromptKo: "컷 사이 여백을 늘리고 줄이며 스크롤 긴장감 변화를 바로 느껴 보세요.",
    controlLabelKo: "컷 사이 여백",
    minValue: 40,
    maxValue: 320,
    defaultValue: 140,
    unitLabelKo: "px",
    liveFeedbackKo: (value) =>
      value >= 220
        ? "넓은 여백: 숨 고르기와 반전 직전 정적에 알맞습니다."
        : value <= 90
          ? "좁은 여백: 빠른 대화 티키타카와 액션 연타에 알맞습니다."
          : "표준 여백: 일상 전개와 자연스러운 시선 이동에 안정적입니다.",
  },
  {
    id: "sb-bg3d-camera",
    stageId: "stage-2-bg3d",
    durationSeconds: 30,
    titleKo: "3D 카메라 시점 30초 체험",
    tryPromptKo: "카메라 화각을 움직여 인물과 배경의 거리감을 즉시 확인하세요.",
    controlLabelKo: "렌즈 화각",
    minValue: 24,
    maxValue: 85,
    defaultValue: 50,
    unitLabelKo: "mm",
    liveFeedbackKo: (value) =>
      value <= 32
        ? "광각(24~32mm): 공간이 넓고 역동적인 원근감이 살아납니다."
        : value >= 70
          ? "망원(70~85mm): 배경이 압축돼 인물 감정에 시선이 모입니다."
          : "표준(35~65mm): 사람 눈과 비슷한 편안한 웹툰 기본 구도입니다.",
  },
  {
    id: "sb-ink-stabilizer",
    stageId: "stage-3-inking",
    durationSeconds: 30,
    titleKo: "손떨림 보정 30초 체험",
    tryPromptKo: "보정 강도를 조절해 곡선 매끄러움과 반응 속도 균형을 느껴 보세요.",
    controlLabelKo: "보정 강도",
    minValue: 0,
    maxValue: 100,
    defaultValue: 45,
    unitLabelKo: "%",
    liveFeedbackKo: (value) =>
      value >= 70
        ? "강한 보정: 긴 머리카락이나 배경 직선을 매끄럽게 긋기 좋습니다."
        : value <= 20
          ? "즉시 반응: 빠른 스케치와 거친 크로키에 알맞습니다."
          : "균형 보정: 일상 웹툰 선화에 가장 부담이 적은 기본값입니다.",
  },
  {
    id: "sb-flat-fill-shade",
    stageId: "stage-4-coloring",
    durationSeconds: 30,
    titleKo: "틈새 방지 밑색 30초 체험",
    tryPromptKo: "닫힘 허용치를 조절해 선 틈새가 있어도 색이 새지 않는 지점을 찾으세요.",
    controlLabelKo: "틈새 닫기 반경",
    minValue: 0,
    maxValue: 16,
    defaultValue: 6,
    unitLabelKo: "px",
    liveFeedbackKo: (value) =>
      value >= 11
        ? "넓은 틈새 차단: 스케치 느낌의 열린 선화도 밖으로 새지 않습니다."
        : value <= 2
          ? "정밀 채우기: 완전히 닫힌 정교한 선화 안쪽만 정확히 채웁니다."
          : "권장 닫기(4~10px): 일반 웹툰 펜선 밑색 작업에 가장 빠릅니다.",
  },
  {
    id: "sb-balloon-sfx",
    stageId: "stage-5-lettering",
    durationSeconds: 30,
    titleKo: "말풍선 여백·가독성 30초 체험",
    tryPromptKo: "글자 주위 숨 쉴 여백을 바꿔 모바일 가독성 차이를 확인하세요.",
    controlLabelKo: "말풍선 안쪽 여백",
    minValue: 8,
    maxValue: 36,
    defaultValue: 18,
    unitLabelKo: "px",
    liveFeedbackKo: (value) =>
      value >= 26
        ? "여유로운 여백: 독백·감성 대사가 차분하게 읽힙니다."
        : value <= 12
          ? "밀착 여백: 급박한 외침이나 좁은 컷 안 대사에 적합합니다."
          : "표준 여백: 모바일 세로 화면에서 가장 읽기 편한 비율입니다.",
  },
  {
    id: "sb-p2p-handoff",
    stageId: "stage-6-collab",
    durationSeconds: 30,
    titleKo: "P2P 패리티 복구율 30초 체험",
    tryPromptKo: "패리티 샤드 수를 바꿔 몇 개의 패킷이 끊겨도 원고가 복구되는지 확인하세요.",
    controlLabelKo: "복구 패리티 샤드",
    minValue: 1,
    maxValue: 4,
    defaultValue: 2,
    unitLabelKo: "개",
    liveFeedbackKo: (value) =>
      `패리티 ${value}개 설정: 스웜 전송 중 최대 ${value}개 청크가 유실·변조되어도 100% 무손실 복구합니다.`,
  },
  {
    id: "sb-delivery-preflight",
    stageId: "stage-7-delivery",
    durationSeconds: 30,
    titleKo: "세로 분할 높이 30초 체험",
    tryPromptKo: "플랫폼 분할 높이를 조절해 컷이 어색하게 잘리지 않는 지점을 확인하세요.",
    controlLabelKo: "분할 최대 높이",
    minValue: 1280,
    maxValue: 4000,
    defaultValue: 2000,
    unitLabelKo: "px",
    liveFeedbackKo: (value) =>
      value <= 1600
        ? "조밀 분할(<=1600px): 저사양 기기 로딩 속도가 빠릅니다."
        : value >= 3000
          ? "긴 분할(>=3000px): 연결 컷이 끊기지 않으나 파일 용량이 커집니다."
          : "표준 분할(1600~2800px): 주요 웹툰 플랫폼 납품 규격에 안정적입니다.",
  },
]);

export const MICRO_CHALLENGE_SKILL_TREE: readonly MicroChallengeNode[] = Object.freeze([
  { id: "mc-clean-contour", stageId: "stage-3-inking", titleKo: "2분 · 선화 틈 없이 닫기", goalKo: "손떨림 보정과 교차선 지우개로 인물 윤곽을 깔끔하게 마무리합니다.", durationSeconds: 120, prerequisites: [] },
  { id: "mc-guided-panel-rhythm", stageId: "stage-1-concept", titleKo: "2분 · 세로 스크롤 3컷 호흡", goalKo: "좁은 간격과 넓은 정적 간격을 섞어 3컷 리듬을 설계합니다.", durationSeconds: 120, prerequisites: [] },
  { id: "mc-bg3d-horizon-match", stageId: "stage-2-bg3d", titleKo: "2분 · 3D 지평선과 인물 발 맞추기", goalKo: "카메라 눈높이 프리셋으로 배경 원근과 캐릭터 시선을 맞춥니다.", durationSeconds: 120, prerequisites: ["mc-guided-panel-rhythm"] },
  { id: "mc-reference-flat-fill", stageId: "stage-4-coloring", titleKo: "2분 · 참조 레이어 밑색 채우기", goalKo: "선화를 보호한 채 틈새 닫기 채우기로 3개 영역에 밑색을 넣습니다.", durationSeconds: 120, prerequisites: ["mc-clean-contour"] },
  { id: "mc-rim-light-depth", stageId: "stage-4-coloring", titleKo: "2분 · 3지선다로 역광 명암 완성", goalKo: "선명하게·부드럽게·극적으로 중 장면 분위기를 골라 명암을 얹습니다.", durationSeconds: 120, prerequisites: ["mc-reference-flat-fill", "mc-bg3d-horizon-match"] },
  { id: "mc-balloon-eye-flow", stageId: "stage-5-lettering", titleKo: "2분 · 말풍선 S자 시선 흐름", goalKo: "위에서 아래로 시선이 끊기지 않게 말풍선 2개와 효과음 1개를 배치합니다.", durationSeconds: 120, prerequisites: ["mc-guided-panel-rhythm"] },
  { id: "mc-p2p-assistant-handoff", stageId: "stage-6-collab", titleKo: "2분 · 어시스턴트 P2P 안전 핸드오프", goalKo: "스웜 청크 검증과 외주 종료 즉시 키 회수 흐름을 실습합니다.", durationSeconds: 120, prerequisites: ["mc-rim-light-depth", "mc-balloon-eye-flow"] },
  { id: "mc-global-delivery-preflight", stageId: "stage-7-delivery", titleKo: "2분 · 연재 규격 분할·권리 점검", goalKo: "세로 분할 높이와 에셋 라이선스 명세를 점검해 출고를 마칩니다.", durationSeconds: 120, prerequisites: ["mc-p2p-assistant-handoff"] },
]);
