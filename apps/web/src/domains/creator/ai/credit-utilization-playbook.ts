/**
 * 추가 결제(₩0) 없이 이미 보유한 무료 등급·일일 할당·잔여 크레딧·연결 MCP 슬롯을
 * 웹툰 제작 공정에 곧바로 연결하는 실전 크레딧 활용 플레이북 모델.
 *
 * 원칙:
 * - 모든 레시피는 자동 충전(auto-reload)과 유료 추가 결제(top-up)를 차단한다(₩0).
 * - 변동 가능한 실시간 잔액을 임의의 숫자로 단정하지 않고, 확인된 단위 요율이나
 *   "보유 잔액 확인 후 사용 (추가 과금 차단)" 안내만 제공한다.
 * - 브라우저 저장소(localStorage 등)에 쓰지 않는 순수 결정론 도메인 모듈이다.
 */

export type CreditPlaybookCategoryId =
  | "continuity"
  | "vision-qa"
  | "3d-staging"
  | "semantic-index"
  | "promo-video"
  | "design-voice";

export type CreditPlaybookFilterId = "all" | CreditPlaybookCategoryId;

export type CreditPlaybookPoolTier =
  | "free-tier"
  | "included-quota"
  | "retained-balance"
  | "connected-mcp";

export interface CreditPlaybookRouteLink {
  readonly href:
    | "/studio/generate"
    | "/showcase/promo"
    | "/studio/bg3d"
    | "/studio/easy-comic"
    | "/studio/motion-webtoon";
  readonly labelKo: string;
}

export interface CreditPlaybookChecklistStep {
  readonly id: string;
  readonly labelKo: string;
  readonly detailKo: string;
}

export interface CreditPlaybookRecipe {
  readonly id: string;
  readonly category: CreditPlaybookCategoryId;
  readonly categoryLabelKo: string;
  readonly titleKo: string;
  readonly poolProviderKo: string;
  readonly poolTier: CreditPlaybookPoolTier;
  readonly poolTierLabelKo: string;
  readonly verifiedPoolSpecKo: string;
  readonly balanceGuardKo: string;
  readonly zeroBillingConfirmed: true;
  readonly autoReloadBlocked: true;
  readonly modelsAndTools: readonly string[];
  readonly creationStageKo: string;
  readonly workflowSummaryKo: string;
  readonly expectedBenefitKo: string;
  readonly cascadeLinkHintKo: string;
  readonly steps: readonly CreditPlaybookChecklistStep[];
  readonly routes: readonly CreditPlaybookRouteLink[];
}

export interface CreditPlaybookCategorySpec {
  readonly id: CreditPlaybookFilterId;
  readonly labelKo: string;
  readonly descriptionKo: string;
}

export interface CreditPlaybookSelectionSummary {
  readonly category: CreditPlaybookFilterId;
  readonly totalRecipes: number;
  readonly visibleRecipes: number;
  readonly totalSteps: number;
  readonly completedSteps: number;
  readonly zeroAdditionalBillingKrw: 0;
}

export const CREDIT_PLAYBOOK_ANCHOR = "ai-credit-playbook";

export const PLAYBOOK_ZERO_OVERAGE_POLICY = Object.freeze({
  additionalPaidBillingKrw: 0 as const,
  autoReloadAllowed: false as const,
  paidTopUpAllowed: false as const,
  labelKo: "추가 과금 ₩0 차단 · 자동 충전 꺼짐",
  detailKo:
    "이미 보유한 무료 등급·일일 할당·잔여 크레딧·연결 MCP 슬롯만 우선 소진하며, 한도에 닿으면 추가 결제 없이 다음 풀이나 로컬 모드로 멈춰요.",
});

export const CREDIT_PLAYBOOK_CATEGORIES: readonly CreditPlaybookCategorySpec[] = Object.freeze([
  Object.freeze({
    id: "all",
    labelKo: "전체 레시피",
    descriptionKo: "추가 결제 없이 바로 쓸 수 있는 6가지 크레딧·무료 풀 활용 묶음",
  }),
  Object.freeze({
    id: "continuity",
    labelKo: "연속성·설정 검수",
    descriptionKo: "장편 세계관·캐릭터 말투 캐시 배치 검수",
  }),
  Object.freeze({
    id: "vision-qa",
    labelKo: "시각·오디오 검수",
    descriptionKo: "말풍선 가림·시선 동선·다국어 대사 리허설",
  }),
  Object.freeze({
    id: "3d-staging",
    labelKo: "3D 소품·배경",
    descriptionKo: "잔여 크레딧 3D 소품 생성 및 무결성 검수",
  }),
  Object.freeze({
    id: "semantic-index",
    labelKo: "시맨틱 색인·전사",
    descriptionKo: "누적 회차 대사 검색 및 보이스 메모 초안화",
  }),
  Object.freeze({
    id: "promo-video",
    labelKo: "예고편·16:9 표지",
    descriptionKo: "숏폼 예고편 컷·아틀리에 기준 표지 생성",
  }),
  Object.freeze({
    id: "design-voice",
    labelKo: "SNS·UI·보이스",
    descriptionKo: "연결된 MCP 무료 슬롯 홍보·교정 묶음",
  }),
]);

export const CREDIT_PLAYBOOK_RECIPES: readonly CreditPlaybookRecipe[] = Object.freeze([
  Object.freeze({
    id: "claude-prompt-cache-batch",
    category: "continuity",
    categoryLabelKo: "연속성·설정 검수",
    titleKo: "10~30화 세계관·말투 일관성 프롬프트 캐시 배치",
    poolProviderKo: "Claude Prompt Caching + Batch",
    poolTier: "included-quota",
    poolTierLabelKo: "보유 키·배치 풀",
    verifiedPoolSpecKo: "ANTHROPIC_API_KEY / Claude CLI · HTTP 200 · 13,000 RPM 상한",
    balanceGuardKo: "보유 잔액 확인 후 사용 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "Claude 1h 프롬프트 캐시",
      "Batch API",
      "ANTHROPIC_API_KEY",
    ]),
    creationStageKo: "연재 기획 · 다회차 설정 검수",
    workflowSummaryKo:
      "10~30화 세계관과 캐릭터 설정 바이블을 1h 프롬프트 캐시에 고정해 설정 충돌과 캐릭터 말투 일관성 검수 토큰 소모를 줄여요.",
    expectedBenefitKo:
      "반복 참조하는 장편 설정집을 캐시에 올리고 비긴급 회차 검수는 Batch로 묶어 같은 보유 한도 안에서 더 많은 회차를 점검해요.",
    cascadeLinkHintKo: "3단계 정책에서 Claude 풀이 한도에 닿으면 자동 충전 없이 다음 풀 또는 로컬 코치로 넘겨요.",
    steps: Object.freeze([
      Object.freeze({
        id: "pin-bible-cache",
        labelKo: "설정 바이블 1h 캐시 접두사 고정",
        detailKo: "인물 호칭, 금기 설정, 어조 샘플을 프롬프트 앞단에 고정해 1시간 동안 재사용해요.",
      }),
      Object.freeze({
        id: "queue-batch-episodes",
        labelKo: "10~30화 대사 묶음 Batch 큐 제출",
        detailKo: "13,000 RPM 상한 안에서 마감 여유 회차를 배치로 처리해 설정 충돌 목록만 추려요.",
      }),
      Object.freeze({
        id: "verify-zero-reload",
        labelKo: "보유 잔액 확인 및 자동 충전 차단 유지",
        detailKo: "보유 잔액 확인 후 사용하고, 한도 차단선에 닿으면 추가 결제 없이 대기해요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/easy-comic", labelKo: "이지 코믹 원고 열기" }),
      Object.freeze({ href: "/studio/generate", labelKo: "생성 실험실 열기" }),
    ]),
  }),
  Object.freeze({
    id: "gemini-free-vision-audio-qa",
    category: "vision-qa",
    categoryLabelKo: "시각·오디오 검수",
    titleKo: "완성 컷 말풍선 가림 · 시선 동선 · 다국어 대사 리허설",
    poolProviderKo: "Gemini 무료 등급 비전·오디오",
    poolTier: "free-tier",
    poolTierLabelKo: "무료 등급 우선",
    verifiedPoolSpecKo: "gemini-3.8-flash 비전 + gemini-3.8-flash-tts · 무료 등급 HTTP 200",
    balanceGuardKo: "무료 등급 일일 할당 우선 소진 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "gemini-3.8-flash 비전",
      "gemini-3.8-flash-tts",
    ]),
    creationStageKo: "완성 컷 마감 검수 · 모션웹툰 리허설",
    workflowSummaryKo:
      "완성된 웹툰 컷에서 말풍선이 인물 눈·표정을 가리지 않는지 짚어 내고, 다국어 대사 템포를 음성 리허설로 바로 들어봐요.",
    expectedBenefitKo:
      "결제 전환 없이 무료 등급 비전과 TTS를 연달아 써서 업로드 전 가독성과 대사 호흡을 먼저 다듬어요.",
    cascadeLinkHintKo: "2순위 기본 우선순위인 Google Gemini 무료 풀이 차감되며, 차단선 도달 시 ₩0으로 멈춰요.",
    steps: Object.freeze([
      Object.freeze({
        id: "scan-cut-vision",
        labelKo: "컷 이미지 시선 동선·말풍선 가림 점검",
        detailKo: "gemini-3.8-flash 비전으로 얼굴 겹침과 세로 스크롤 읽기 순서를 확인해요.",
      }),
      Object.freeze({
        id: "rehearse-tts-lines",
        labelKo: "다국어 대사 길이·호흡 리허설",
        detailKo: "gemini-3.8-flash-tts로 한국어·외국어 대사가 컷 체류 시간에 맞는지 들어봐요.",
      }),
      Object.freeze({
        id: "apply-cut-fixes",
        labelKo: "원고 화면에서 말풍선 위치 직접 조정",
        detailKo: "자동 덮어쓰기 없이 제안 메모를 보고 작가가 직접 컷을 수정해요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/easy-comic", labelKo: "이지 코믹 컷 검수" }),
      Object.freeze({ href: "/studio/motion-webtoon", labelKo: "모션 웹툰 리허설" }),
    ]),
  }),
  Object.freeze({
    id: "meshy-retained-3d-props",
    category: "3d-staging",
    categoryLabelKo: "3D 소품·배경",
    titleKo: "한국형 웹툰 소품 팩 확장 · 3D 무대 검수",
    poolProviderKo: "Meshy 잔여 크레딧 3D 소품·배경 생성",
    poolTier: "retained-balance",
    poolTierLabelKo: "기존 보유 크레딧",
    verifiedPoolSpecKo: "기존 보유 크레딧 풀 · glbforge 100/100 검수 연동",
    balanceGuardKo: "보유 잔액 확인 후 사용 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "Meshy 잔여 크레딧",
      "glbforge 100/100 검수",
    ]),
    creationStageKo: "3D 소품 제작 · 배경 구도 배치",
    workflowSummaryKo:
      "추가 결제 없이 기존 보유 크레딧 안에서 한국형 웹툰 소품 팩을 만들고, glbforge 100/100 무결성 검수 후 3D 배경에 배치해요.",
    expectedBenefitKo:
      "자주 등장하는 실내·거리 소품을 기존 잔여 크레딧으로 미리 확보해 반복 작화 시간을 줄여요.",
    cascadeLinkHintKo: "3D 소품 생성 전 보유 크레딧 잔액을 확인하고, 추가 충전 없이 검수 통과 GLB만 들여와요.",
    steps: Object.freeze([
      Object.freeze({
        id: "check-meshy-balance",
        labelKo: "보유 잔액 확인 후 소품 우선순위 선정",
        detailKo: "카페, 교실, 자취방처럼 반복 등장하는 한국형 소품부터 생성 목록에 올려요.",
      }),
      Object.freeze({
        id: "run-glbforge-gate",
        labelKo: "glbforge 100/100 토폴로지·접지 검수",
        detailKo: "비매니폴드 모서리 0건, 1m 실측 스케일, 바닥 Y=0 접지 상태를 확인해요.",
      }),
      Object.freeze({
        id: "stage-bg3d-camera",
        labelKo: "3D 배경 작업실 카메라 화각 배치",
        detailKo: "검수 완료된 GLB 소품을 장면에 올려 웹툰 컷 앵글 캡처에 써요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/bg3d", labelKo: "3D 배경 작업실 열기" }),
    ]),
  }),
  Object.freeze({
    id: "cloudflare-workers-ai-neurons",
    category: "semantic-index",
    categoryLabelKo: "시맨틱 색인·전사",
    titleKo: "50화 이상 누적 회차 대사 색인 · 보이스 메모 초안",
    poolProviderKo: "Cloudflare Workers AI 일일 10,000 Neurons",
    poolTier: "free-tier",
    poolTierLabelKo: "일일 무료 할당",
    verifiedPoolSpecKo: "일일 10,000 Neurons 무료 · bge-m3 임베딩 + whisper 전사",
    balanceGuardKo: "일일 10,000 Neurons 무료 한도 내 사용 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "bge-m3 임베딩",
      "whisper 음성 전사",
      "일일 10,000 Neurons 무료",
    ]),
    creationStageKo: "장편 복선 검색 · 음성 메모 정리",
    workflowSummaryKo:
      "50화 이상 쌓인 회차 대사와 설정 메모를 bge-m3로 색인해 복선을 찾고, 녹음한 보이스 메모를 whisper로 텍스트 초안화해요.",
    expectedBenefitKo:
      "매일 리셋되는 일일 10,000 Neurons 무료 할당을 먼저 소진해 장편 대사 검색과 음성 메모 정리를 비용 없이 해결해요.",
    cascadeLinkHintKo: "만료 인지 소진 원칙에 따라 매일 초기화되는 일일 무료 할당을 가장 먼저 사용해요.",
    steps: Object.freeze([
      Object.freeze({
        id: "embed-episode-archive",
        labelKo: "50화 이상 회차 대사·설정 bge-m3 색인",
        detailKo: "등장 소품이나 복선 키워드로 과거 회차 대사 위치를 의미 기반으로 찾아요.",
      }),
      Object.freeze({
        id: "transcribe-voice-memo",
        labelKo: "연출 보이스 메모 whisper 전사",
        detailKo: "작업 중 짧게 녹음한 장면 아이디어를 대사 초안 텍스트로 바꿔요.",
      }),
      Object.freeze({
        id: "respect-daily-neurons",
        labelKo: "일일 10,000 Neurons 한도 내 배치 분할",
        detailKo: "하루 한도를 넘기기 전에 멈추고 다음 날 리셋 시점에 남은 회차를 이어가요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/generate", labelKo: "생성 실험실 열기" }),
      Object.freeze({ href: "/studio/easy-comic", labelKo: "이지 코믹 원고 열기" }),
    ]),
  }),
  Object.freeze({
    id: "google-flow-veo-atelier-cut",
    category: "promo-video",
    categoryLabelKo: "예고편·16:9 표지",
    titleKo: "예고편 숏폼 컷 · 16:9 표지 보조 묶음",
    poolProviderKo: "Google Flow 무료 일일·구독 크레딧",
    poolTier: "included-quota",
    poolTierLabelKo: "일일·구독 크레딧",
    verifiedPoolSpecKo: "gflow-cli · Veo 3.1 Fast 샷당 10크레딧 기준 · Nano Banana 아틀리에 이미지",
    balanceGuardKo: "샷당 10크레딧 기준 · 보유 잔액 확인 후 사용 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "gflow-cli",
      "Veo 3.1 Fast (10cr/샷)",
      "Nano Banana 아틀리에 이미지",
    ]),
    creationStageKo: "예고편 숏폼 · 16:9 작품 표지",
    workflowSummaryKo:
      "Nano Banana 아틀리에 이미지로 16:9 표지·기준 컷을 맞춘 뒤, Veo 3.1 Fast(샷당 10크레딧 기준)로 짧은 예고편 클립을 생성해요.",
    expectedBenefitKo:
      "구독·일일 무료 크레딧을 핵심 예고편 2~3샷에만 집중 배치해 추가 충전 없이 홍보 영상 재료를 모아요.",
    cascadeLinkHintKo: "만료되는 일일·구독 크레딧을 먼저 쓰고 소진 시 추가 과금 없이 홍보 편집기로 결과만 가져와요.",
    steps: Object.freeze([
      Object.freeze({
        id: "lock-atelier-keyframe",
        labelKo: "Nano Banana 아틀리에 이미지로 16:9 기준 컷 고정",
        detailKo: "표지와 예고편 첫 장면의 색감·인물 비율을 먼저 맞춰 재시도 횟수를 줄여요.",
      }),
      Object.freeze({
        id: "render-veo-fast-shots",
        labelKo: "Veo 3.1 Fast 샷당 10크레딧 기준 숏폼 생성",
        detailKo: "gflow-cli에서 보유 잔액 확인 후 핵심 2~3개 샷만 선택해 생성해요.",
      }),
      Object.freeze({
        id: "assemble-promo-reel",
        labelKo: "홍보 영상 편집기에서 자막·컷 타이밍 마무리",
        detailKo: "생성된 클립을 불러와 작품 로고와 대사 자막을 얹어요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/showcase/promo", labelKo: "홍보 영상 편집기 열기" }),
      Object.freeze({ href: "/studio/generate", labelKo: "생성 실험실 열기" }),
    ]),
  }),
  Object.freeze({
    id: "connected-mcp-free-slot-bundle",
    category: "design-voice",
    categoryLabelKo: "SNS·UI·보이스",
    titleKo: "SNS 카드뉴스 · UI 토큰 · 15초 보이스 테스트 묶음",
    poolProviderKo: "연결 MCP 무료 슬롯 묶음",
    poolTier: "connected-mcp",
    poolTierLabelKo: "연결 MCP 무료 슬롯",
    verifiedPoolSpecKo: "Canva · Figma · ElevenLabs 15초 · GitHub Models 무료 슬롯",
    balanceGuardKo: "보유 잔액 확인 후 사용 (추가 과금 차단)",
    zeroBillingConfirmed: true,
    autoReloadBlocked: true,
    modelsAndTools: Object.freeze([
      "Canva 카드뉴스",
      "Figma UI 토큰",
      "ElevenLabs 15초 보이스",
      "GitHub Models 교정",
    ]),
    creationStageKo: "런칭 홍보 · 작품 페이지 정리 · 보이스 티저",
    workflowSummaryKo:
      "GitHub Models로 짧은 홍보 문구를 다듬고, Canva 카드뉴스·Figma UI 토큰·ElevenLabs 15초 보이스 테스트를 연결된 무료 슬롯으로 묶어 실행해요.",
    expectedBenefitKo:
      "이미 연결된 MCP 무료 슬롯을 한 흐름으로 엮어 유료 플랜 전환 없이 연재 런칭 패키지를 빠르게 테스트해요.",
    cascadeLinkHintKo: "각 MCP 도구의 무료 슬롯 한도 안에서만 동작하며, 초과 결제는 차단돼요.",
    steps: Object.freeze([
      Object.freeze({
        id: "proofread-github-models",
        labelKo: "GitHub Models 경량 대사·카피 교정",
        detailKo: "카드뉴스 문구와 15초 티저 내레이션의 맞춤법과 호흡을 다듬어요.",
      }),
      Object.freeze({
        id: "sync-canva-figma",
        labelKo: "Canva SNS 카드뉴스 · Figma UI 토큰 동기화",
        detailKo: "작품 대표 색상을 맞춘 카드뉴스 시안과 소개 화면 UI 토큰을 일치시켜요.",
      }),
      Object.freeze({
        id: "test-elevenlabs-15s",
        labelKo: "ElevenLabs 15초 예고편 보이스 테스트",
        detailKo: "15초 무료 슬롯 길이 안에서 목소리 톤을 시험하고 모션 웹툰과 맞춰 봐요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/showcase/promo", labelKo: "홍보 영상 편집기 열기" }),
      Object.freeze({ href: "/studio/motion-webtoon", labelKo: "모션 웹툰 열기" }),
    ]),
  }),
]);

export function filterCreditPlaybookRecipes(
  category: CreditPlaybookFilterId,
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): readonly CreditPlaybookRecipe[] {
  if (category === "all") return recipes;
  return recipes.filter((recipe) => recipe.category === category);
}

export function countPlaybookRecipesByCategory(
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): Readonly<Record<CreditPlaybookFilterId, number>> {
  const counts: Record<CreditPlaybookFilterId, number> = {
    all: recipes.length,
    continuity: 0,
    "vision-qa": 0,
    "3d-staging": 0,
    "semantic-index": 0,
    "promo-video": 0,
    "design-voice": 0,
  };
  for (const recipe of recipes) {
    counts[recipe.category] += 1;
  }
  return Object.freeze(counts);
}

export function makePlaybookStepKey(recipeId: string, stepId: string): string {
  return `${recipeId}:${stepId}`;
}

export function togglePlaybookChecklistStep(
  checkedSteps: Readonly<Record<string, boolean>>,
  stepKey: string,
): Readonly<Record<string, boolean>> {
  const next = { ...checkedSteps };
  if (next[stepKey]) {
    delete next[stepKey];
  } else {
    next[stepKey] = true;
  }
  return Object.freeze(next);
}

export function getPlaybookRecipeStepProgress(
  recipe: CreditPlaybookRecipe,
  checkedSteps: Readonly<Record<string, boolean>>,
): {
  readonly completed: number;
  readonly total: number;
  readonly allDone: boolean;
} {
  const total = recipe.steps.length;
  let completed = 0;
  for (const step of recipe.steps) {
    if (checkedSteps[makePlaybookStepKey(recipe.id, step.id)]) {
      completed += 1;
    }
  }
  return Object.freeze({
    completed,
    total,
    allDone: total > 0 && completed === total,
  });
}

export function summarizeCreditPlaybookSelection(
  category: CreditPlaybookFilterId,
  checkedSteps: Readonly<Record<string, boolean>> = {},
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): CreditPlaybookSelectionSummary {
  const visible = filterCreditPlaybookRecipes(category, recipes);
  let totalSteps = 0;
  let completedSteps = 0;
  for (const recipe of recipes) {
    const progress = getPlaybookRecipeStepProgress(recipe, checkedSteps);
    totalSteps += progress.total;
    completedSteps += progress.completed;
  }
  return Object.freeze({
    category,
    totalRecipes: recipes.length,
    visibleRecipes: visible.length,
    totalSteps,
    completedSteps,
    zeroAdditionalBillingKrw: PLAYBOOK_ZERO_OVERAGE_POLICY.additionalPaidBillingKrw,
  });
}

export function assertAllPlaybookRecipesZeroBilling(
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): boolean {
  return (
    recipes.length > 0
    && recipes.every(
      (recipe) =>
        recipe.zeroBillingConfirmed === true
        && recipe.autoReloadBlocked === true
        && recipe.routes.length > 0
        && recipe.steps.length > 0,
    )
  );
}

export interface SubscriptionBenefitLane {
  readonly id: string;
  readonly providerKo: string;
  readonly includedPlanKo: string;
  readonly assignRoleKo: string;
  readonly zeroExtraGuardKo: string;
}

export const SUBSCRIPTION_BENEFIT_LANES: readonly SubscriptionBenefitLane[] = Object.freeze([
  Object.freeze({
    id: "google-ai-pro-ultra",
    providerKo: "Google AI Pro / Ultra · GCP",
    includedPlanKo: "Flow/Veo 월간 크레딧 · Gemini 2.5 Flash/Pro · GCP 크레딧",
    assignRoleKo: "16:9 표지(Nano Banana), 예고편 Veo 숏폼, 컷 말풍선 비전 QA, 대사 TTS 리허설",
    zeroExtraGuardKo: "구독 포함 한도와 무료 등급 먼저 소진하고 초과 과금은 차단해요.",
  }),
  Object.freeze({
    id: "claude-pro-max",
    providerKo: "Claude Pro / Max · Prompt Cache",
    includedPlanKo: "Claude Code · Cowork · 1h 프롬프트 캐시 & Batch",
    assignRoleKo: "10~30화 세계관·캐릭터 말투 일관성 대량 검증과 코드·테스트 품질 감사",
    zeroExtraGuardKo: "보유 한도 안에서 캐시·배치로만 돌리고 자동 충전은 끄고 멈춰요.",
  }),
  Object.freeze({
    id: "chatgpt-plus-pro-codex",
    providerKo: "ChatGPT Plus / Pro · Codex",
    includedPlanKo: "Codex 작업 · GPT Image 시안 · 장문 콘티 구조화",
    assignRoleKo: "에피소드 비트 시트 초안, 콘티 컷 분할 보조, 병렬 PR/테스트 검토",
    zeroExtraGuardKo: "기존 구독 포함 횟수 안에서만 쓰고 API 종량제 자동 결제는 열지 않아요.",
  }),
  Object.freeze({
    id: "grok-xai-supergrok",
    providerKo: "Grok / xAI · SuperGrok & 월 크레딧",
    includedPlanKo: "구독 포함 고속 추론 · 실시간 트렌드 요약 · 대사 변주",
    assignRoleKo: "런칭 해시태그·독자 반응 키워드 점검, 컷 대사 어투 빠른 대안 생성",
    zeroExtraGuardKo: "월간 무료/구독 포함분만 쓰고 보유 잔액 소진 시 로컬/다음 풀로 넘겨요.",
  }),
  Object.freeze({
    id: "media-3d-voice-mcp",
    providerKo: "Canva · Meshy · Deepgram · 로컬 WASM64",
    includedPlanKo: "Canva 4컷 카드뉴스 · Meshy 24종 100/100 · Deepgram Flux · ₩0 WASM64",
    assignRoleKo: "홍보 카드뉴스, 3D 배경/소품 조립, 음성 자막·전사, 로컬 1,000획 0.18ms 엔진",
    zeroExtraGuardKo: "잔액 0 슬롯(tripo-cli 등)은 건너뛰고 로컬 Rust WASM64·WebGPU로 처리해요.",
  }),
]);
