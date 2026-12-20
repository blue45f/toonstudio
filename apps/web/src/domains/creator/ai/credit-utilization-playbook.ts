import {
  FLOW_COSTS_CHECKED_ON,
  FLOW_CREDIT_SOURCE_URL,
  FLOW_IMAGE_SOURCE_URL,
  FLOW_VIDEO_PRESETS,
} from "../promo/video-credit-budget";

/**
 * 무료·구독 포함 한도를 확인한 뒤 수동으로 실행할 제작 계획.
 * 계정 잔액·자동 충전 설정을 조회하거나 외부 요청·과금 차단을 실행하지 않는다.
 * 체크리스트 완료와 키·MCP 연결은 무료분 검증을 대신하지 않는다.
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
    | "/studio/motion-webtoon"
    | "/promo-library"
    | "/integrations"
    | "/production";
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
  readonly poolSpecKo: string;
  readonly balanceGuardKo: string;
  readonly accountVerified: false;
  readonly billingGuardEnforced: false;
  readonly executionMode: "plan-only";
  readonly spendScope: "free-or-included";
  readonly referenceLinks?: readonly { readonly href: string; readonly labelKo: string }[];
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
  readonly requestedAdditionalPaidBillingKrw: 0;
}

export const CREDIT_PLAYBOOK_ANCHOR = "ai-credit-playbook";
export const CREDIT_PLAYBOOK_STORAGE_KEY = "toonstudio:credit-playbook-steps:v1";

export const PLAYBOOK_FREE_ONLY_POLICY = Object.freeze({
  requestedAdditionalPaidBillingKrw: 0 as const,
  paidBalanceUseAllowed: false as const,
  autoReloadAllowed: false as const,
  paidTopUpAllowed: false as const,
  accountVerified: false as const,
  billingGuardEnforced: false as const,
  executionMode: "plan-only" as const,
  labelKo: "무료·구독 포함분 전용 계획 · 계정 미확인",
  detailKo:
    "무료·구독 포함분의 출처·잔액·만료와 요청 비용을 공급사에서 확인한 뒤 수동으로 실행하세요. 이 화면은 잔액 조회나 자동 충전·과금 차단을 실행하지 않아요. 구매 잔액·충전·유료 전환은 허용하지 않아요.",
});

export const CREDIT_PLAYBOOK_CATEGORIES: readonly CreditPlaybookCategorySpec[] = Object.freeze([
  Object.freeze({
    id: "all",
    labelKo: "전체 레시피",
    descriptionKo: "무료·구독 포함 한도를 확인한 뒤 사용할 6가지 제작 계획",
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
    descriptionKo: "무료·구독 포함 한도 확인 후 3D 소품 생성·검수",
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
    descriptionKo: "연결 도구별 무료 한도를 확인할 홍보·교정 계획",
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
    poolTierLabelKo: "API 무료 발급분 확인 필요",
    poolSpecKo: "Claude 콘솔의 무료 발급분·모델 적용 범위·만료 확인 필요",
    balanceGuardKo: "무료·구독 포함분 확인 전 실행 보류 · 구매 잔액 사용 금지",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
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
    cascadeLinkHintKo: "CLI·API 키 연결은 잔액 확인이 아니에요. 해당 호출에 적용되는 무료분이 확인되지 않으면 제출을 보류하세요.",
    steps: Object.freeze([
      Object.freeze({
        id: "pin-bible-cache",
        labelKo: "무료 발급분 확인 후 설정 바이블 캐시 계획",
        detailKo: "콘솔의 발급 출처·만료·대상 API를 확인하고, 모델이 지원하는 캐시의 비용 상한을 계산해요.",
      }),
      Object.freeze({
        id: "queue-batch-episodes",
        labelKo: "10~30화 대사 묶음 Batch 큐 제출",
        detailKo: "계정의 현재 요청 한도와 최대 입력·출력·캐시 비용을 확인한 뒤 작은 묶음으로 제출해요.",
      }),
      Object.freeze({
        id: "verify-zero-reload",
        labelKo: "실제 차감과 남은 무료분 확인",
        detailKo: "자동 충전·구매 잔액으로 이어질 수 있는 경로는 사용하지 않고, 남은 무료분보다 요청 상한이 크면 멈춰요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/easy-comic", labelKo: "이지 코믹 원고 열기" }),
      Object.freeze({ href: "/studio/generate", labelKo: "생성 실험실 열기" }),
      Object.freeze({ href: "/production", labelKo: "연재 관리 열기" }),
    ]),
  }),
  Object.freeze({
    id: "gemini-free-vision-audio-qa",
    category: "vision-qa",
    categoryLabelKo: "시각·오디오 검수",
    titleKo: "완성 컷 말풍선 가림 · 시선 동선 · 다국어 대사 리허설",
    poolProviderKo: "Gemini 비전·오디오의 무료 적용 범위 확인",
    poolTier: "free-tier",
    poolTierLabelKo: "무료 등급 우선",
    poolSpecKo: "AI Studio 웹 할당과 Gemini API 무료 등급·Cloud 크레딧은 별도 확인",
    balanceGuardKo: "선택 모델·입출력의 무료 적용과 남은 한도 확인 전 실행 보류",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    modelsAndTools: Object.freeze([
      "Gemini 비전 · 지원 모델 확인",
      "Gemini TTS · 무료 적용 확인",
      "Antigravity CLI(agy) · useG1Credits:false",
      "NotebookLM 수동 업로드",
    ]),
    creationStageKo: "완성 컷 마감 검수 · 모션웹툰 리허설",
    workflowSummaryKo:
      "완성된 웹툰 컷에서 말풍선이 인물 눈·표정을 가리지 않는지 짚어 내고, 다국어 대사 템포를 음성 리허설로 바로 들어봐요.",
    expectedBenefitKo: "비전과 TTS 각각에 무료 할당이 확인된 경우 업로드 전 가독성과 대사 호흡을 검토할 수 있어요.",
    cascadeLinkHintKo: "구독 웹 사용량을 API 잔액으로 옮겨 계산하지 않아요. 이 안내는 API 호출이나 자동 전환을 실행하지 않아요.",
    steps: Object.freeze([
      Object.freeze({
        id: "scan-cut-vision",
        labelKo: "컷 이미지 시선 동선·말풍선 가림 점검",
        detailKo: "현재 지원되는 비전 모델과 무료 적용을 확인한 뒤 얼굴 겹침과 세로 스크롤 읽기 순서를 검토해요.",
      }),
      Object.freeze({
        id: "rehearse-tts-lines",
        labelKo: "다국어 대사 길이·호흡 리허설",
        detailKo: "TTS의 별도 한도와 최대 비용을 확인한 뒤 한국어·외국어 대사의 길이를 검토해요.",
      }),
      Object.freeze({
        id: "apply-cut-fixes",
        labelKo: "원고 화면에서 말풍선 위치 직접 조정",
        detailKo: "자동 덮어쓰기 없이 제안 메모를 보고 작가가 직접 컷을 수정해요.",
      }),
      Object.freeze({
        id: "verify-agy-notebooklm-guard",
        labelKo: "Antigravity CLI(agy) useG1Credits:false · NotebookLM 수동 업로드 확인",
        detailKo: "기획·검수 보조에 공식 agy를 쓸 때는 useG1Credits:false로 개인 AI 크레딧 전환을 막고, NotebookLM 원고 바이블은 계정 한도를 확인한 뒤 수동으로 올려요.",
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
    poolProviderKo: "Meshy 무료·구독 포함분 3D 소품·배경 계획",
    poolTier: "retained-balance",
    poolTierLabelKo: "무료·구독 포함분 확인 필요",
    poolSpecKo: "무료분의 출처·만료·작업 비용 확인 · glbforge 검수 계획",
    balanceGuardKo: "총 잔액을 무료분으로 취급하지 않음 · 구매 잔액 사용 금지",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    modelsAndTools: Object.freeze([
      "Meshy 무료·구독 포함 한도",
      "glbforge 무결성 검수",
    ]),
    creationStageKo: "3D 소품 제작 · 배경 구도 배치",
    workflowSummaryKo: "무료·구독 포함분이 확인되면 한국형 웹툰 소품 팩을 만들고, glbforge 무결성 검수 후 3D 배경에 배치해요.",
    expectedBenefitKo: "확인한 무료 한도 안에서 반복 등장하는 소품을 준비해 작화에 재사용할 수 있어요.",
    cascadeLinkHintKo: "3D 소품 생성 전 무료분과 최대 작업 비용을 확인하고, 검수 통과 GLB만 가져와요.",
    steps: Object.freeze([
      Object.freeze({
        id: "check-meshy-balance",
        labelKo: "무료·구독 포함분 확인 후 소품 우선순위 선정",
        detailKo: "카페, 교실, 자취방처럼 반복 등장하는 한국형 소품부터 생성 목록에 올려요.",
      }),
      Object.freeze({
        id: "run-glbforge-gate",
        labelKo: "glbforge 토폴로지·접지 검수",
        detailKo: "비매니폴드 모서리 0건, 1m 실측 스케일, 바닥 Y=0 접지 상태를 확인해요.",
      }),
      Object.freeze({
        id: "stage-bg3d-camera",
        labelKo: "3D 배경 카메라 화각 배치",
        detailKo: "검수 완료된 GLB 소품을 장면에 올려 웹툰 컷 앵글 캡처에 써요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/studio/bg3d", labelKo: "3D 배경 열기" }),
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
    poolSpecKo: "일일 10,000 Neurons 무료 · bge-m3 임베딩 + whisper 전사",
    balanceGuardKo: "공개 제공량과 계정의 남은 무료분은 별도 · 과금 설정 확인 필요",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    modelsAndTools: Object.freeze([
      "bge-m3 임베딩",
      "whisper 음성 전사",
      "일일 10,000 Neurons 무료",
    ]),
    creationStageKo: "장편 복선 검색 · 음성 메모 정리",
    workflowSummaryKo:
      "50화 이상 쌓인 회차 대사와 설정 메모를 bge-m3로 색인해 복선을 찾고, 녹음한 보이스 메모를 whisper로 텍스트 초안화해요.",
    expectedBenefitKo: "계정의 현재 무료 할당과 대상 모델이 확인되면 대사 검색과 음성 메모 정리에 배정할 수 있어요.",
    cascadeLinkHintKo: "계정의 재설정 시각·남은 할당·요청 비용을 확인한 뒤 제작 순서를 정하세요.",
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
    poolSpecKo: `${FLOW_COSTS_CHECKED_ON} 공식 안내 · 이미지 일일 한도와 영상 크레딧 분리 · 계정 미조회`,
    balanceGuardKo: "Flow에서 모델·길이·해상도·출력 수·실제 표시 비용과 무료 잔액 확인",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    referenceLinks: Object.freeze([
      Object.freeze({ href: FLOW_CREDIT_SOURCE_URL, labelKo: "Flow 영상 비용 안내" }),
      Object.freeze({ href: FLOW_IMAGE_SOURCE_URL, labelKo: "Flow 이미지 일일 한도" }),
    ]),
    modelsAndTools: Object.freeze([
      "Google Flow 공식 웹",
      ...FLOW_VIDEO_PRESETS.map((preset) => preset.label),
      "Nano Banana 3 · 0크레딧·별도 일일 이미지 한도",
    ]),
    creationStageKo: "예고편 숏폼 · 16:9 작품 표지",
    workflowSummaryKo: "Nano Banana 3의 별도 일일 이미지 한도로 표지·기준 컷을 준비하고, 영상은 현행 모델과 실제 조건별 비용을 확인한 뒤 수동으로 생성해요.",
    expectedBenefitKo:
      "구독·일일 무료 크레딧을 핵심 예고편 2~3샷에만 집중 배치해 추가 충전 없이 홍보 영상 재료를 모아요.",
    cascadeLinkHintKo: "이 카드는 생성·잔액 조회를 실행하지 않아요. 영상 비용은 홍보 편집기에서 조건을 정하고 Flow 표시값과 대조하세요. 음악도 별도 지갑이에요.",
    steps: Object.freeze([
      Object.freeze({
        id: "lock-atelier-keyframe",
        labelKo: "Flow /image · Nano Banana 3 0크레딧·별도 일일 이미지 한도·워터마크 끄기 확인",
        detailKo: "영상 잔액과 분리된 일일 이미지 한도와 0크레딧 표시를 확인하고, 워터마크 표시를 끈 상태에서 표지·기준 컷 1장을 먼저 검수해요.",
      }),
      Object.freeze({
        id: "render-veo-fast-shots",
        labelKo: "Flow /animate · 통과한 첫 프레임 첨부·출력 수·표준 우선순위 표시 비용 확인",
        detailKo: "검수를 통과한 기준 이미지를 첫 프레임으로 첨부하고, Flow 공식 화면에서 무료·구독 포함분과 모델·길이·해상도·출력 수·표준 우선순위 표시 비용을 확인한 뒤 생성해요.",
      }),
      Object.freeze({
        id: "check-flow-music-wallet",
        labelKo: "Flow Music 별도 음악 지갑·트랙 비용 확인",
        detailKo: "배경 음악이 필요하면 영상 크레딧과 분리된 Flow Music 별도 음악 지갑의 잔액과 트랙별 표시 비용을 먼저 확인한 뒤 필요한 구간만 준비해요.",
      }),
      Object.freeze({
        id: "assemble-promo-reel",
        labelKo: "홍보 영상 편집기에서 자막·컷 타이밍 마무리",
        detailKo: "생성된 클립을 불러와 작품 로고와 SRT·VTT 대사 자막을 얹어요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/showcase/promo", labelKo: "홍보 영상 편집기 열기" }),
      Object.freeze({ href: "/promo-library", labelKo: "홍보 영상 자료실 열기" }),
      Object.freeze({ href: "/studio/generate", labelKo: "생성 실험실 열기" }),
    ]),
  }),
  Object.freeze({
    id: "connected-mcp-free-slot-bundle",
    category: "design-voice",
    categoryLabelKo: "SNS·UI·보이스",
    titleKo: "SNS 카드뉴스 · UI 토큰 · 15초 보이스 테스트 묶음",
    poolProviderKo: "연결 MCP별 무료 적용 확인",
    poolTier: "connected-mcp",
    poolTierLabelKo: "연결과 무료 한도는 별도",
    poolSpecKo: "Canva · Figma · ElevenLabs · GitHub Models 계정별 기능·무료 한도 확인",
    balanceGuardKo: "MCP 연결만으로 무료 사용을 확인하지 않음 · 요청 전 비용 확인",
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    modelsAndTools: Object.freeze([
      "Canva 카드뉴스",
      "Figma UI 토큰",
      "ElevenLabs 15초 보이스",
      "GitHub Models 교정",
    ]),
    creationStageKo: "런칭 홍보 · 작품 페이지 정리 · 보이스 티저",
    workflowSummaryKo: "각 계정의 무료 적용을 확인한 뒤 GitHub Models 문구 교정, Canva 카드뉴스, Figma UI 토큰, 15초 보이스 시안을 수동으로 준비해요.",
    expectedBenefitKo: "무료 적용이 확인된 도구만 골라 연재 런칭 패키지를 계획할 수 있어요.",
    cascadeLinkHintKo: "연결된 도구마다 잔액·무료 적용·과금 설정을 확인하고, 확인되지 않은 도구는 실행하지 않아요.",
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
        detailKo: "15초는 시안 길이예요. 실제 무료 할당과 음성 생성 비용을 먼저 확인하고 목소리 톤을 검토해요.",
      }),
    ]),
    routes: Object.freeze([
      Object.freeze({ href: "/showcase/promo", labelKo: "홍보 영상 편집기 열기" }),
      Object.freeze({ href: "/integrations", labelKo: "작업 도구 연결 보기" }),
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
    requestedAdditionalPaidBillingKrw: PLAYBOOK_FREE_ONLY_POLICY.requestedAdditionalPaidBillingKrw,
  });
}

export function parseStoredPlaybookSteps(
  raw: string | null,
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): Readonly<Record<string, boolean>> {
  if (!raw) return Object.freeze({});
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return Object.freeze({});
    }
    const validKeys = new Set<string>();
    for (const recipe of recipes) {
      for (const step of recipe.steps) {
        validKeys.add(makePlaybookStepKey(recipe.id, step.id));
      }
    }
    const sanitized: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === true && validKeys.has(key)) {
        sanitized[key] = true;
      }
    }
    return Object.freeze(sanitized);
  } catch {
    return Object.freeze({});
  }
}

export function formatCreditPlaybookChecklistMarkdown(
  category: CreditPlaybookFilterId,
  checkedSteps: Readonly<Record<string, boolean>> = {},
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): string {
  const visible = filterCreditPlaybookRecipes(category, recipes);
  const summary = summarizeCreditPlaybookSelection(category, checkedSteps, recipes);
  const categorySpec = CREDIT_PLAYBOOK_CATEGORIES.find((item) => item.id === category);
  const lines: string[] = [
    "# ToonStudio 무료·구독 포함 크레딧 체크리스트",
    `- 정책: ${PLAYBOOK_FREE_ONLY_POLICY.labelKo} (executionMode: ${PLAYBOOK_FREE_ONLY_POLICY.executionMode} · accountVerified: ${String(PLAYBOOK_FREE_ONLY_POLICY.accountVerified)} · billingGuardEnforced: ${String(PLAYBOOK_FREE_ONLY_POLICY.billingGuardEnforced)} · 추가 유료 과금 요청 ₩${PLAYBOOK_FREE_ONLY_POLICY.requestedAdditionalPaidBillingKrw})`,
    `- 필터: ${categorySpec?.labelKo ?? category} · 표시 ${summary.visibleRecipes}/${summary.totalRecipes}종 · 준비 체크 ${summary.completedSteps}/${summary.totalSteps}`,
    "",
  ];
  for (const recipe of visible) {
    const progress = getPlaybookRecipeStepProgress(recipe, checkedSteps);
    lines.push(
      `## ${recipe.titleKo} (${recipe.poolProviderKo}) · ${progress.completed}/${progress.total}`,
      `- 한도 가드: ${recipe.balanceGuardKo}`,
      ...recipe.steps.map((step) => {
        const done = Boolean(checkedSteps[makePlaybookStepKey(recipe.id, step.id)]);
        return `- [${done ? "x" : " "}] ${step.labelKo} — ${step.detailKo}`;
      }),
      "",
    );
  }
  return lines.join("\n").trimEnd();
}

export function assertPlaybookRecipesAreUnverifiedPlans(
  recipes: readonly CreditPlaybookRecipe[] = CREDIT_PLAYBOOK_RECIPES,
): boolean {
  return (
    recipes.length > 0
    && recipes.every(
      (recipe) =>
        recipe.accountVerified === false
        && recipe.billingGuardEnforced === false
        && recipe.executionMode === "plan-only"
        && recipe.spendScope === "free-or-included"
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
    includedPlanKo: "Flow 영상·이미지·음악 각각의 한도 / Gemini 웹·NotebookLM / agy 구독 사용량 / 별도 수령한 Cloud 크레딧",
    assignRoleKo: "Nano Banana 3 /image 기준 컷, Flow /animate 예고편, NotebookLM 바이블, 공개 컷 검수·대사 리허설 계획",
    zeroExtraGuardKo: "제품별 계정·할당·만료·무료 출처와 agy의 useG1Credits:false를 확인하고 구매 잔액이나 유료 API로 전환하지 않아요.",
  }),
  Object.freeze({
    id: "claude-pro-max",
    providerKo: "Claude Pro / Max / Ultra · API 혜택 별도 확인",
    includedPlanKo: "Claude 앱·Code 구독 사용량 / 별도 수령한 대상 API 크레딧",
    assignRoleKo: "10~30화 세계관·캐릭터 말투 일관성 대량 검증과 코드·테스트 품질 감사",
    zeroExtraGuardKo: "API 무료 발급·대상 호출·만료를 콘솔에서 확인해요. 구독 로그인과 API 키의 사용량을 합치지 않아요.",
  }),
  Object.freeze({
    id: "chatgpt-plus-pro-codex",
    providerKo: "ChatGPT Plus / Pro · Codex",
    includedPlanKo: "ChatGPT·Codex 구독 사용량 / 별도 수령한 대상 API 크레딧",
    assignRoleKo: "에피소드 비트 시트 초안, 콘티 컷 분할 보조, 병렬 PR/테스트 검토",
    zeroExtraGuardKo: "발급된 API 무료분의 적용 범위를 확인해요. Codex API 키 사용에 구독 API 크레딧이 적용된다고 가정하지 않아요.",
  }),
  Object.freeze({
    id: "grok-xai-supergrok",
    providerKo: "Grok / xAI · 구독·API 한도 별도 확인",
    includedPlanKo: "현재 계정에서 확인한 앱 구독 사용량 또는 무료 API 발급분",
    assignRoleKo: "런칭 해시태그·독자 반응 키워드 점검, 컷 대사 어투 빠른 대안 생성",
    zeroExtraGuardKo: "실제 무료 적용·만료를 확인하기 전에는 실행하지 않아요. 구매 잔액·자동 충전은 사용하지 않아요.",
  }),
  Object.freeze({
    id: "media-3d-voice-mcp",
    providerKo: "Canva · Meshy · Deepgram · 로컬 WASM64",
    includedPlanKo: "도구별 무료·구독 포함 기능을 확인한 뒤 선택 / 로컬 실행 별도",
    assignRoleKo: "홍보 카드뉴스, 3D 배경·소품 조립, 음성 자막·전사와 로컬 편집",
    zeroExtraGuardKo: "MCP 연결은 잔액 검증이 아니에요. 무료 출처가 미확인 또는 소진이면 수동 실행을 보류하세요.",
  }),
]);
