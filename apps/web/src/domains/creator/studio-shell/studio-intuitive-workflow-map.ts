/**
 * 전 공정 직관적 제작 마법사 & 숙련도 렌즈 정본 데이터·의도 매칭 순수 모듈.
 *
 * - 외부 상태(localStorage·네트워크·DOM)에 접근하지 않는 순수 모듈이다.
 * - 모든 목적지는 앱 라우터에 실제 등록된 정본 경로만 사용한다.
 */

export type StudioWorkflowLensId = "beginner" | "fast" | "pro";

export type StudioWorkflowStageId =
  | "easy-comic"
  | "character-poser"
  | "free-ai-runtime"
  | "reader-growth"
  | "promo-motion";

export type StudioWorkflowStageTone = "draw" | "character" | "3d" | "collab" | "market";

export interface StudioWorkflowBilingualText {
  readonly ko: string;
  readonly en: string;
}

export interface StudioWorkflowRouteLink {
  readonly href: string;
  readonly labelKo: string;
  readonly labelEn: string;
}

export interface StudioWorkflowLensDefinition {
  readonly id: StudioWorkflowLensId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  /** 점진 공개 기본 노출 단계 수. 실제 기능을 숨기지 않고 펼치기 버튼으로 전 단계를 연다. */
  readonly defaultVisibleCount: number;
  /** 숙련도 렌즈에 맞춘 5단계 우선 정렬 순서. */
  readonly stageOrder: readonly StudioWorkflowStageId[];
  /** 현재 렌즈에서 먼저 추천하는 핵심 단계. */
  readonly highlightedStageIds: readonly StudioWorkflowStageId[];
}

export interface StudioWorkflowStage {
  readonly id: StudioWorkflowStageId;
  readonly stepNumber: 1 | 2 | 3 | 4 | 5;
  readonly tone: StudioWorkflowStageTone;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly goalKo: string;
  readonly goalEn: string;
  readonly lensNote: Readonly<Record<StudioWorkflowLensId, StudioWorkflowBilingualText>>;
  readonly estimatedMinutes: number;
  readonly estimatedTimeKo: string;
  readonly estimatedTimeEn: string;
  readonly primaryRoute: StudioWorkflowRouteLink;
  readonly secondaryRoute?: StudioWorkflowRouteLink;
  readonly capabilityChipsKo: readonly string[];
  readonly capabilityChipsEn: readonly string[];
  readonly intentKeywords: readonly string[];
}

export interface StudioQuickIntentChip {
  readonly id: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly query: string;
  readonly targetStageId: StudioWorkflowStageId;
}

export interface StudioWorkflowMatch {
  readonly stage: StudioWorkflowStage;
  readonly score: number;
  readonly isRecommendedForLens: boolean;
  readonly matchedKeywords: readonly string[];
}

export interface StudioWorkflowFilterResult {
  readonly lens: StudioWorkflowLensDefinition;
  readonly normalizedQuery: string;
  readonly hasIntentQuery: boolean;
  readonly matches: readonly StudioWorkflowMatch[];
  readonly topMatch: StudioWorkflowMatch | null;
}

/** 실제 등록된 정본 제작 경로 집합 (데드링크 방지 검증용). */
export const STUDIO_WORKFLOW_CANONICAL_ROUTES = [
  "/create?intent=my-story",
  "/studio/easy-comic",
  "/studio/bg3d",
  "/studio/poser",
  "/studio",
  "/studio/comic",
  "/studio/ai-lab",
  "/studio/growth",
  "/showcase/promo",
  "/studio/motion-webtoon",
  "/studio/publish",
] as const;

export {
  STUDIO_PRODUCTION_HANDOFF_STAGES,
  buildProductionStageHref,
  getNextProductionStage,
  getPreviousProductionStage,
  getProductionStageSpec,
  inferProductionStageFromPath,
  type StudioProductionSessionContext,
  type StudioProductionStageId,
  type StudioProductionStageSpec,
} from "./studio-production-handoff";

const CANONICAL_ROUTE_SET: ReadonlySet<string> = new Set(STUDIO_WORKFLOW_CANONICAL_ROUTES);

export const STUDIO_WORKFLOW_LENSES = [
  {
    id: "beginner",
    labelKo: "처음 시작",
    labelEn: "First start",
    summaryKo: "그림 경험이 없어도 괜찮아요. 쉬운 컷 조합부터 차례대로 열어 보세요.",
    summaryEn: "No drawing required. Start with simple panel assembly and step forward.",
    defaultVisibleCount: 3,
    stageOrder: ["easy-comic", "character-poser", "free-ai-runtime", "reader-growth", "promo-motion"],
    highlightedStageIds: ["easy-comic", "free-ai-runtime"],
  },
  {
    id: "fast",
    labelKo: "빠른 제작",
    labelEn: "Fast production",
    summaryKo: "마감 속도에 맞춰 AI 보조·포즈·컷 조립 순으로 빠르게 이어가요.",
    summaryEn: "Move faster from AI assist and pose staging to finished panels.",
    defaultVisibleCount: 3,
    stageOrder: ["free-ai-runtime", "character-poser", "easy-comic", "promo-motion", "reader-growth"],
    highlightedStageIds: ["free-ai-runtime", "character-poser"],
  },
  {
    id: "pro",
    labelKo: "전문가",
    labelEn: "Pro workflow",
    summaryKo: "컷 조립부터 3D 포즈·로컬 GPU·독자 유지율·모션 예고편까지 5단계를 한눈에 열어요.",
    summaryEn: "View all five stages at once from panels and 3D posing to motion trailers.",
    defaultVisibleCount: 5,
    stageOrder: ["easy-comic", "character-poser", "free-ai-runtime", "reader-growth", "promo-motion"],
    highlightedStageIds: ["character-poser", "free-ai-runtime", "reader-growth", "promo-motion"],
  },
] as const satisfies readonly StudioWorkflowLensDefinition[];

export const STUDIO_WORKFLOW_STAGES: readonly StudioWorkflowStage[] = [
  {
    id: "easy-comic",
    stepNumber: 1,
    tone: "draw",
    titleKo: "3분 쉬운 웹툰",
    titleEn: "3-min easy comic",
    goalKo: "그림 없이 컷·표정·말풍선을 바로 조합해요",
    goalEn: "Assemble panels, expressions, and speech bubbles without drawing",
    lensNote: {
      beginner: {
        ko: "한 줄 아이디어만 적고 표정·말풍선만 골라 첫 화를 완성해요.",
        en: "Start from a one-line idea and pick expressions and bubbles.",
      },
      fast: {
        ko: "4컷·세로 컷 초안을 3분 안에 조립하고 PNG로 바로 저장해요.",
        en: "Build a 4-panel or vertical draft in 3 minutes and export PNG.",
      },
      pro: {
        ko: "빠른 콘티 러프를 조립한 뒤 정식 캔버스로 그대로 이어가요.",
        en: "Sketch a quick panel rough and continue in the full canvas.",
      },
    },
    estimatedMinutes: 3,
    estimatedTimeKo: "3분",
    estimatedTimeEn: "3 min",
    primaryRoute: { href: "/studio/easy-comic", labelKo: "쉬운 웹툰 열기", labelEn: "Open easy comic" },
    capabilityChipsKo: ["그림 없이 조합", "표정·말풍선", "4컷·세로 컷"],
    capabilityChipsEn: ["No drawing", "Expressions & bubbles", "4-cut & vertical"],
    intentKeywords: [
      "그림 없이 시작", "그림 없이", "쉬운 웹툰", "3분", "말풍선", "표정",
      "컷 조합", "4컷", "인스타툰", "초보", "처음 시작", "대사",
      "easy comic", "bubble", "expression", "no drawing",
    ],
  },
  {
    id: "character-poser",
    stepNumber: 2,
    tone: "character",
    titleKo: "3D 캐릭터·포즈 합성",
    titleEn: "3D character & pose staging",
    goalKo: "다중 캐릭터 포즈·스프링 물리·조명을 한 번에 맞춰요",
    goalEn: "Stage multiple characters with spring physics and synced lighting",
    lensNote: {
      beginner: {
        ko: "인체 비율이 막막할 때 준비된 포즈를 골라 밑그림으로 써요.",
        en: "Pick a ready-made pose as a clear drawing guide.",
      },
      fast: {
        ko: "2인 구도와 카메라 각도를 고르고 컷 레이어에 바로 넣어요.",
        en: "Frame multi-character angles and send straight to your panel.",
      },
      pro: {
        ko: "다중 캐릭터·스프링 물리·3D 조명 동기화를 세밀하게 조절해요.",
        en: "Fine-tune multi-character rigs, spring physics, and synced light.",
      },
    },
    estimatedMinutes: 5,
    estimatedTimeKo: "5분",
    estimatedTimeEn: "5 min",
    primaryRoute: { href: "/studio/poser", labelKo: "포즈 스튜디오 열기", labelEn: "Open pose studio" },
    capabilityChipsKo: ["다중 캐릭터", "스프링 물리", "조명 동기화"],
    capabilityChipsEn: ["Multi-character", "Spring physics", "Synced lighting"],
    intentKeywords: [
      "포즈 잡기", "포즈", "캐릭터", "3d", "다중 캐릭터", "스프링 물리",
      "조명 동기화", "조명", "인체", "데생", "구도", "체형",
      "pose", "poser", "character", "lighting", "spring",
    ],
  },
  {
    id: "free-ai-runtime",
    stepNumber: 3,
    tone: "3d",
    titleKo: "무료 AI·로컬 GPU",
    titleEn: "Free AI & local GPU",
    goalKo: "사용자 키 → 무료 크레딧 → 로컬 GPU 3단계로 자동 전환해요",
    goalEn: "Auto-switch across user key, free credits, and local GPU",
    lensNote: {
      beginner: {
        ko: "유료 결제 없이 무료 크레딧이나 기기 실행으로 가볍게 시작해요.",
        en: "Start with free credits or local execution with no paid plan.",
      },
      fast: {
        ko: "한도 걱정 없이 3단계 자동 전환으로 배경·채색 보조를 이어가요.",
        en: "Keep background and color assist running with 3-tier auto-fallback.",
      },
      pro: {
        ko: "개인 API 키와 로컬 GPU 런타임을 묶어 비용과 속도를 직접 제어해요.",
        en: "Pair your own API key with local GPU runtime for full control.",
      },
    },
    estimatedMinutes: 2,
    estimatedTimeKo: "2분",
    estimatedTimeEn: "2 min",
    primaryRoute: { href: "/studio/ai-lab", labelKo: "무료 AI 열기", labelEn: "Open AI lab" },
    capabilityChipsKo: ["사용자 키", "무료 크레딧", "로컬 GPU 전환"],
    capabilityChipsEn: ["User key", "Free credits", "Local GPU fallback"],
    intentKeywords: [
      "무료 ai", "ai", "로컬 gpu", "gpu", "무료 크레딧", "사용자 키",
      "api 키", "자동 전환", "인공지능", "채색 보조", "배경 보조",
      "free ai", "local gpu", "credit", "byok",
    ],
  },
  {
    id: "reader-growth",
    stepNumber: 4,
    tone: "collab",
    titleKo: "독자 반응·채팅 대본",
    titleEn: "Reader insight & chat script",
    goalKo: "채팅 대본을 컷으로 나누고 완독 유지율을 미리 점검해요",
    goalEn: "Split chat scripts into panels and simulate reading retention",
    lensNote: {
      beginner: {
        ko: "대화체 대본만 써도 컷 분할과 읽기 흐름을 쉽게 점검해요.",
        en: "Turn dialogue scripts into panel rhythm and check pacing.",
      },
      fast: {
        ko: "도입부 훅과 완독 유지율을 4분 만에 비교해 바로 다듬어요.",
        en: "Compare opening hooks and completion rates in 4 minutes.",
      },
      pro: {
        ko: "채팅 대본 컷 분할과 노출·완독·구독 전환 실험을 함께 관리해요.",
        en: "Run script-to-panel splits alongside retention and conversion tests.",
      },
    },
    estimatedMinutes: 4,
    estimatedTimeKo: "4분",
    estimatedTimeEn: "4 min",
    primaryRoute: { href: "/studio/growth", labelKo: "독자 반응 열기", labelEn: "Open growth lab" },
    capabilityChipsKo: ["채팅 대본 컷 분할", "완독 유지율", "반응 실험"],
    capabilityChipsEn: ["Chat script split", "Retention check", "Reader tests"],
    intentKeywords: [
      "독자 반응", "채팅 대본", "대본", "컷 분할", "완독", "유지율",
      "시뮬레이션", "구독", "이탈", "성장", "콘티",
      "reader", "retention", "chat script", "growth",
    ],
  },
  {
    id: "promo-motion",
    stepNumber: 5,
    tone: "market",
    titleKo: "예고편·모션 더빙",
    titleEn: "Trailer & motion dubbing",
    goalKo: "Google Flow 브리지·오디오 무드·다국어 더빙·분기 플롯을 만들어요",
    goalEn: "Build trailers with Google Flow bridge, audio mood, multilingual dubbing, and branching plots",
    lensNote: {
      beginner: {
        ko: "완성한 컷을 골라 예고편 영상과 배경음악을 간편하게 입혀요.",
        en: "Pick finished panels to build a trailer with music.",
      },
      fast: {
        ko: "짧은 예고편과 다국어 더빙·자막을 한 번에 내보내요.",
        en: "Export short promo trailers with multilingual dubbing and captions.",
      },
      pro: {
        ko: "Google Flow 브리지·오디오 무드·분기 플롯 모션 웹툰까지 통합해요.",
        en: "Combine Google Flow bridge, audio moods, and branching motion plots.",
      },
    },
    estimatedMinutes: 6,
    estimatedTimeKo: "6분",
    estimatedTimeEn: "6 min",
    primaryRoute: { href: "/showcase/promo", labelKo: "예고편 제작 열기", labelEn: "Open trailer maker" },
    secondaryRoute: { href: "/studio/motion-webtoon", labelKo: "모션 웹툰 열기", labelEn: "Open motion webtoon" },
    capabilityChipsKo: ["Google Flow 브리지", "오디오 무드·더빙", "분기 플롯"],
    capabilityChipsEn: ["Google Flow bridge", "Audio mood & dubbing", "Branching plot"],
    intentKeywords: [
      "예고편", "모션 더빙", "모션", "더빙", "다국어 더빙", "오디오 무드",
      "오디오", "분기 플롯", "google flow", "브리지", "모션 웹툰", "영상", "쇼츠",
      "promo", "trailer", "motion", "dubbing", "branching",
    ],
  },
];

export const STUDIO_QUICK_INTENT_CHIPS = [
  { id: "intent-no-drawing", labelKo: "그림 없이 시작", labelEn: "Start without drawing", query: "그림 없이 시작", targetStageId: "easy-comic" },
  { id: "intent-pose", labelKo: "포즈 잡기", labelEn: "Stage a pose", query: "포즈 잡기", targetStageId: "character-poser" },
  { id: "intent-free-ai", labelKo: "무료 AI", labelEn: "Free AI", query: "무료 AI", targetStageId: "free-ai-runtime" },
  { id: "intent-chat-script", labelKo: "채팅 대본·완독", labelEn: "Chat script & retention", query: "채팅 대본", targetStageId: "reader-growth" },
  { id: "intent-promo", labelKo: "예고편·더빙", labelEn: "Trailer & dubbing", query: "예고편", targetStageId: "promo-motion" },
] as const satisfies readonly StudioQuickIntentChip[];

const STAGE_BY_ID: ReadonlyMap<StudioWorkflowStageId, StudioWorkflowStage> = new Map(
  STUDIO_WORKFLOW_STAGES.map((stage) => [stage.id, stage]),
);
const LENS_BY_ID: ReadonlyMap<StudioWorkflowLensId, StudioWorkflowLensDefinition> = new Map(
  STUDIO_WORKFLOW_LENSES.map((lens) => [lens.id, lens]),
);

/** 등록된 정본 제작 경로인지 확인한다. */
export function isRegisteredWorkflowHref(href: string): boolean {
  return CANONICAL_ROUTE_SET.has(href);
}

/** 숙련도 렌즈 정의를 반환한다. 알 수 없는 값은 기본 렌즈(`beginner`)로 안전하게 폴백한다. */
export function getWorkflowLensDefinition(lens: StudioWorkflowLensId): StudioWorkflowLensDefinition {
  return LENS_BY_ID.get(lens) ?? STUDIO_WORKFLOW_LENSES[0];
}

/** 한국어·영어 의도 검색어를 비교하기 쉽게 정규화한다. */
export function normalizeWorkflowIntentQuery(query: string): string {
  return query
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[·,./!?~()[\]{}:;'"`]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function compactText(text: string): string {
  return normalizeWorkflowIntentQuery(text).replace(/\s+/gu, "");
}

function scoreStageForIntent(
  stage: StudioWorkflowStage,
  lens: StudioWorkflowLensId,
  normalizedQuery: string,
): { readonly score: number; readonly matchedKeywords: readonly string[] } {
  const compactQuery = compactText(normalizedQuery);
  const tokens = normalizedQuery.split(" ").filter((token) => token.length > 0);
  let score = 0;
  const matchedKeywords: string[] = [];

  for (const keyword of stage.intentKeywords) {
    const normKeyword = normalizeWorkflowIntentQuery(keyword);
    const compactKeyword = compactText(keyword);
    if (normKeyword === normalizedQuery || compactKeyword === compactQuery) {
      score += 120;
      matchedKeywords.push(keyword);
    } else if (normKeyword.includes(normalizedQuery) || normalizedQuery.includes(normKeyword)) {
      score += 70;
      matchedKeywords.push(keyword);
    } else if (compactKeyword.includes(compactQuery) || compactQuery.includes(compactKeyword)) {
      score += 55;
      matchedKeywords.push(keyword);
    }
  }

  const searchableFields = [
    stage.titleKo, stage.titleEn, stage.goalKo, stage.goalEn,
    stage.lensNote[lens].ko, stage.lensNote[lens].en,
    ...stage.capabilityChipsKo, ...stage.capabilityChipsEn,
  ].map(normalizeWorkflowIntentQuery);

  for (const field of searchableFields) {
    if (field.includes(normalizedQuery)) score += 45;
  }

  if (tokens.length > 1) {
    let tokenHits = 0;
    const joinedCorpus = `${searchableFields.join(" ")} ${stage.intentKeywords.map(normalizeWorkflowIntentQuery).join(" ")}`;
    for (const token of tokens) {
      if (joinedCorpus.includes(token)) {
        tokenHits += 1;
        score += 22;
      }
    }
    if (tokenHits === tokens.length) score += 35;
  }

  return { score, matchedKeywords: [...new Set(matchedKeywords)] };
}

/**
 * 사용자의 평어 제작 의도(`query`)와 숙련도 렌즈(`lens`)에 따라
 * 5단계 제작 공정을 우선 정렬·필터링한다.
 */
export function filterWorkflowByIntent(
  query: string,
  lens: StudioWorkflowLensId = "beginner",
): StudioWorkflowFilterResult {
  const lensDef = getWorkflowLensDefinition(lens);
  const normalizedQuery = normalizeWorkflowIntentQuery(query);
  const highlightedSet = new Set<StudioWorkflowStageId>(lensDef.highlightedStageIds);
  const orderedStages: StudioWorkflowStage[] = [];
  for (const stageId of lensDef.stageOrder) {
    const stage = STAGE_BY_ID.get(stageId);
    if (stage) orderedStages.push(stage);
  }

  if (!normalizedQuery) {
    const matches: StudioWorkflowMatch[] = orderedStages.map((stage) => ({
      stage,
      score: 0,
      isRecommendedForLens: highlightedSet.has(stage.id),
      matchedKeywords: [],
    }));
    return { lens: lensDef, normalizedQuery, hasIntentQuery: false, matches, topMatch: matches[0] ?? null };
  }

  const orderIndex = new Map<StudioWorkflowStageId, number>(
    lensDef.stageOrder.map((id, idx) => [id, idx]),
  );
  const scored: StudioWorkflowMatch[] = orderedStages
    .map((stage) => {
      const { score, matchedKeywords } = scoreStageForIntent(stage, lensDef.id, normalizedQuery);
      return { stage, score, isRecommendedForLens: highlightedSet.has(stage.id), matchedKeywords };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      return (orderIndex.get(left.stage.id) ?? 99) - (orderIndex.get(right.stage.id) ?? 99);
    });

  return { lens: lensDef, normalizedQuery, hasIntentQuery: true, matches: scored, topMatch: scored[0] ?? null };
}
