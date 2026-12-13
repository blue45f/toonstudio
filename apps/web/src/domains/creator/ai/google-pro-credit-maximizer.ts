/**
 * Google AI Pro 통합 소진 플래너 · AI Studio 95% 안전 배분기 · NotebookLM Plus 원고 바이블 번들 생성기.
 * 브라우저 저장소에 쓰지 않는 순수 결정론 도메인 모듈이며 추가 유료 결제(₩0)와 자동 충전을 차단한다.
 */
import {
  AI_STUDIO_BILLING_BASIS_LABEL_EN,
  buildNotebookLmEnglishMarkdown,
  buildNotebookLmEnglishPrompts,
} from "./google-pro-credit-maximizer-copy";

export { AI_STUDIO_BILLING_BASIS_LABEL_EN };

export type ExpiryPriorityTierId =
  | "daily-reset"
  | "monthly-expiring"
  | "retained-balance"
  | "local-zero-cost";

export interface ExpiryWaterfallPoolItem {
  readonly id: string;
  readonly nameKo: string;
  readonly quotaLabelKo: string;
  readonly webtoonRoleKo: string;
  readonly skipWhenZeroBalance?: boolean;
}

export interface ExpiryPriorityTier {
  readonly id: ExpiryPriorityTierId;
  readonly rank: 1 | 2 | 3 | 4;
  readonly labelKo: string;
  readonly shortLabelKo: string;
  readonly resetCadenceKo: string;
  readonly urgencyTagKo: string;
  readonly summaryKo: string;
  readonly guardRuleKo: string;
  readonly zeroAdditionalBillingKrw: 0;
  readonly pools: readonly ExpiryWaterfallPoolItem[];
}

export const AI_STUDIO_SAFE_CUTOFF_PCT = 95 as const;
export const AI_STUDIO_RESERVE_BUFFER_PCT = 5 as const;
export const AI_STUDIO_BILLING_BASIS_LABEL_KO =
  "월간 개발자 크레딧(공식 AI Studio 청구분 · 95% 안전 차단)";

const makePool = (
  id: string,
  nameKo: string,
  quotaLabelKo: string,
  webtoonRoleKo: string,
  skipWhenZeroBalance?: boolean,
): ExpiryWaterfallPoolItem =>
  Object.freeze(skipWhenZeroBalance ? { id, nameKo, quotaLabelKo, webtoonRoleKo, skipWhenZeroBalance } : { id, nameKo, quotaLabelKo, webtoonRoleKo });

export const EXPIRY_PRIORITY_WATERFALL: readonly ExpiryPriorityTier[] = Object.freeze([
  Object.freeze({
    id: "daily-reset",
    rank: 1,
    labelKo: "매일 00:00 UTC 초기화 풀",
    shortLabelKo: "1. 일일 리셋",
    resetCadenceKo: "매일 00:00 UTC 리셋",
    urgencyTagKo: "최우선 소진",
    summaryKo: "하루가 지나면 바로 사라지는 무료 일일 할당을 가장 먼저 사용해 월간 크레딧을 아껴요.",
    guardRuleKo: "일일 한도에 닿으면 유료 전환 없이 다음 계층으로 넘어가요(초과 결제 ₩0).",
    zeroAdditionalBillingKrw: 0,
    pools: Object.freeze([
      makePool("cloudflare-workers-ai-daily", "Cloudflare Workers AI", "10,000 Neurons/일", "50화 이상 누적 대사 색인(bge-m3) · 보이스 메모 전사(whisper)"),
      makePool("gemini-free-daily", "Gemini 무료 일일 할당", "무료 일일 요청 풀", "완성 컷 말풍선·시선 비전 QA · 다국어 대사 TTS 빠른 리허설"),
      makePool("google-flow-daily-free", "Google Flow 일일 무료", "일일 무료 50크레딧", "예고편 숏폼 1차 테스트 · 16:9 표지 기준 컷 시안"),
    ]),
  }),
  Object.freeze({
    id: "monthly-expiring",
    rank: 2,
    labelKo: "매월 이월 없이 소멸하는 구독 혜택",
    shortLabelKo: "2. 매월 소멸",
    resetCadenceKo: "매월 결제일 초기화(미이월)",
    urgencyTagKo: "월내 집중 활용",
    summaryKo: "이월되지 않는 Google AI Pro 구독 혜택과 월간 개발자 크레딧을 마감 전까지 계획적으로 소진해요.",
    guardRuleKo: "AI Studio는 95% 안전 차단선(5% 여유 버퍼)에서 멈춰 초과 결제 ₩0을 지켜요.",
    zeroAdditionalBillingKrw: 0,
    pools: Object.freeze([
      makePool("google-ai-pro-flow-monthly", "Google AI Pro Flow", "월 1,000크레딧", "Veo 3.1 Fast 예고편 숏폼(샷당 10크레딧 기준) · 16:9 작품 표지"),
      makePool("google-ai-studio-monthly-dev", "Google AI Studio", AI_STUDIO_BILLING_BASIS_LABEL_KO, "완성 컷 비전 QA · 다국어 TTS 리허설 · 100만 토큰 장편 대본 분석"),
      makePool("notebooklm-plus-5x", "NotebookLM Plus", "5배 소스·오디오 한도", "원고 바이블 통합 정리 · 독자 홍보 팟캐스트 · 설정 모순 검수 브리핑"),
      makePool("google-whisk-moodboard", "Whisk", "구독 포함 레퍼런스 조합", "캐릭터 의상·배경 색감 무드보드 시안 빠른 탐색"),
      makePool("google-drive-pro-storage", "Google Drive 구독 스토리지", "구독 포함 대용량 저장소", "대용량 .toon 원본 · .glb 3D 소품 · Flow .mp4 예고편 백업"),
    ]),
  }),
  Object.freeze({
    id: "retained-balance",
    rank: 3,
    labelKo: "보유 잔액 · 연결 MCP 우선 활용",
    shortLabelKo: "3. 보유 잔액",
    resetCadenceKo: "보유 잔액 소진 시 정지",
    urgencyTagKo: "잔액 0 슬롯 건너뜀",
    summaryKo: "이미 충전된 잔액과 연결된 MCP 무료 슬롯만 골라 쓰고, 잔액이 0인 슬롯은 자동으로 건너뛰어요.",
    guardRuleKo: "잔액 0 슬롯은 자동 건너뛰며 자동 충전(auto-reload)과 유료 추가 결제는 차단해요.",
    zeroAdditionalBillingKrw: 0,
    pools: Object.freeze([
      makePool("claude-cache-batch-retained", "Claude 1h 프롬프트 캐시 + Batch", "13,000 RPM 상한 · 보유 잔액 내", "10~30화 세계관·인물 말투 일관성 대량 배치 검수", true),
      makePool("meshy-retained-credits", "Meshy 보유 크레딧", "보유 잔액 확인 후 사용", "한국형 웹툰 3D 소품 생성 및 glbforge 100/100 검수 통과분 적재", true),
      makePool("connected-mcp-free-slots", "연결 MCP 무료 슬롯", "Canva · Figma · ElevenLabs 15초 · GitHub Models", "SNS 카드뉴스·UI 토큰·15초 티저 보이스 테스트(잔액 0 슬롯 자동 건너뜀)", true),
    ]),
  }),
  Object.freeze({
    id: "local-zero-cost",
    rank: 4,
    labelKo: "₩0 영구 오프라인 로컬 엔진",
    shortLabelKo: "4. ₩0 로컬",
    resetCadenceKo: "상시 무제한(오프라인 ₩0)",
    urgencyTagKo: "최종 안전망",
    summaryKo: "모든 클라우드 무료·보유 풀이 한도에 닿아도 작업이 멈추지 않도록 기기 내 엔진으로 이어가요.",
    guardRuleKo: "네트워크나 외부 과금 없이 영구 ₩0으로 드로잉·보조 추론을 유지해요.",
    zeroAdditionalBillingKrw: 0,
    pools: Object.freeze([
      makePool("rust-wasm64-engine", "Rust WASM64", "₩0 브라우저 내장 엔진", "로컬 드로잉·톤·레이어 고속 연산(오프라인 영구 작동)"),
      makePool("webgpu-webnn-local", "WebGPU / WebNN", "₩0 기기 GPU·NPU 가속", "기기 내 이미지 보정·실시간 캔버스 필터 가속"),
      makePool("home-pc-p2p-runtime", "내 집 PC P2P", "₩0 개인 PC 직접 연결", "개인 GPU 워크스테이션으로 3D·렌더링 작업 분산"),
      makePool("ollama-local-llm", "Ollama", "₩0 로컬 모델 실행", "오프라인 대사 초안 정리·회차 설정 메모 요약"),
    ]),
  }),
]);

export function resolveActiveWaterfallPools(
  zeroBalancePoolIds: ReadonlySet<string> = new Set(),
  tiers: readonly ExpiryPriorityTier[] = EXPIRY_PRIORITY_WATERFALL,
): readonly ExpiryPriorityTier[] {
  return Object.freeze(
    tiers.map((tier) =>
      Object.freeze({
        ...tier,
        pools: Object.freeze(
          tier.pools.filter((item) => !(item.skipWhenZeroBalance === true && zeroBalancePoolIds.has(item.id))),
        ),
      }),
    ),
  );
}

export type AiStudioAllocationPresetId = "balanced" | "deadline-qa" | "long-arc-bible" | "motion-tts";
export type AiStudioAllocationLaneId = "vision-qa" | "tts-rehearsal" | "long-script";

export interface AiStudioAllocationInput {
  readonly visionQaPct: number;
  readonly ttsRehearsalPct: number;
  readonly longScriptPct: number;
}

export interface AiStudioAllocationPreset {
  readonly id: AiStudioAllocationPresetId;
  readonly labelKo: string;
  readonly descriptionKo: string;
  readonly weights: AiStudioAllocationInput;
}

export interface AiStudioAllocationLanePlan {
  readonly id: AiStudioAllocationLaneId;
  readonly labelKo: string;
  readonly modelHintKo: string;
  readonly normalizedPct: number;
  readonly effectiveSafePct: number;
  readonly estimatedWorkloadKo: string;
}

export interface AiStudioMonthlyAllocationPlan {
  readonly safeCutoffPct: 95;
  readonly reserveBufferPct: 5;
  readonly overageBillingKrw: 0;
  readonly billingBasisLabelKo: string;
  readonly normalizedWeights: AiStudioAllocationInput;
  readonly effectiveBudgetShares: {
    readonly visionQaPct: number;
    readonly ttsRehearsalPct: number;
    readonly longScriptPct: number;
    readonly reserveBufferPct: 5;
  };
  readonly lanes: readonly AiStudioAllocationLanePlan[];
  readonly setupChecklistKo: readonly string[];
}

export const DEFAULT_AI_STUDIO_ALLOCATION_INPUT: AiStudioAllocationInput = Object.freeze({
  visionQaPct: 45,
  ttsRehearsalPct: 25,
  longScriptPct: 30,
});

export const AI_STUDIO_ALLOCATION_PRESETS: readonly AiStudioAllocationPreset[] = Object.freeze([
  Object.freeze({ id: "balanced", labelKo: "주간 연재 균형", descriptionKo: "완성 컷 비전 QA·다국어 TTS·장편 복선 점검을 고르게 배분해요.", weights: DEFAULT_AI_STUDIO_ALLOCATION_INPUT }),
  Object.freeze({ id: "deadline-qa", labelKo: "마감 컷 검수 집중", descriptionKo: "업로드 직전 말풍선 가림과 시선 동선 비전 QA에 가장 큰 비중을 둬요.", weights: Object.freeze({ visionQaPct: 65, ttsRehearsalPct: 20, longScriptPct: 15 }) }),
  Object.freeze({ id: "long-arc-bible", labelKo: "장편 대본·복선 분석", descriptionKo: "100만 토큰 장편 대본과 다회차 복선 충돌 점검에 월간 풀을 집중해요.", weights: Object.freeze({ visionQaPct: 20, ttsRehearsalPct: 20, longScriptPct: 60 }) }),
  Object.freeze({ id: "motion-tts", labelKo: "다국어 TTS 리허설", descriptionKo: "모션 웹툰과 글로벌 연재용 다국어 대사 호흡 점검 비중을 높여요.", weights: Object.freeze({ visionQaPct: 25, ttsRehearsalPct: 55, longScriptPct: 20 }) }),
]);

const MAX_ALLOCATION_WEIGHT = 1_000_000;
const sanitizeWeight = (value: number): number =>
  Number.isFinite(value) && value > 0 ? Math.min(value, MAX_ALLOCATION_WEIGHT) : 0;

function distributeIntegerTotal(rawValues: readonly [number, number, number], targetTotal: number): [number, number, number] {
  const safeTarget = Math.max(0, Math.floor(targetTotal));
  const [v0, v1, v2] = rawValues;
  const sum = v0 + v1 + v2;
  if (!Number.isFinite(sum) || sum <= 0 || safeTarget === 0) return [0, 0, 0];
  const exact: readonly [number, number, number] = [(v0 / sum) * safeTarget, (v1 / sum) * safeTarget, (v2 / sum) * safeTarget];
  const floors: [number, number, number] = [Math.floor(exact[0]), Math.floor(exact[1]), Math.floor(exact[2])];
  let remainder = safeTarget - (floors[0] + floors[1] + floors[2]);

  const ranked: Array<{ readonly index: 0 | 1 | 2; readonly fraction: number }> = [
    { index: 0 as const, fraction: exact[0] - floors[0] },
    { index: 1 as const, fraction: exact[1] - floors[1] },
    { index: 2 as const, fraction: exact[2] - floors[2] },
  ].sort((left, right) => right.fraction - left.fraction || left.index - right.index);

  while (remainder > 0) {
    for (const entry of ranked) {
      if (remainder <= 0) break;
      floors[entry.index] += 1;
      remainder -= 1;
    }
  }
  while (remainder < 0) {
    let subtracted = false;
    for (let i = ranked.length - 1; i >= 0 && remainder < 0; i -= 1) {
      const idx = ranked[i]!.index;
      if (floors[idx] > 0) {
        floors[idx] -= 1;
        remainder += 1;
        subtracted = true;
      }
    }
    if (!subtracted) break;
  }
  return floors;
}

function describeWorkloadShare(lane: AiStudioAllocationLaneId, effectiveSafePct: number): string {
  if (effectiveSafePct <= 0) return "이번 달 배분 0% · 필요 시 무료 일일 할당 또는 ₩0 로컬 모드로 대체";
  if (lane === "vision-qa") return `안전 한도(95%) 중 ${effectiveSafePct}% 배정 · 완성 컷 말풍선·시선 점검 우선`;
  if (lane === "tts-rehearsal") return `안전 한도(95%) 중 ${effectiveSafePct}% 배정 · 한국어·글로벌 대사 호흡 TTS 리허설`;
  return `안전 한도(95%) 중 ${effectiveSafePct}% 배정 · 100만 토큰 장편 대본·복선 정합성 분석`;
}

export function planAiStudioMonthlyAllocation(
  input: AiStudioAllocationInput = DEFAULT_AI_STUDIO_ALLOCATION_INPUT,
): AiStudioMonthlyAllocationPlan {
  const rV = sanitizeWeight(input.visionQaPct);
  const rT = sanitizeWeight(input.ttsRehearsalPct);
  const rL = sanitizeWeight(input.longScriptPct);
  const sourceTuple: readonly [number, number, number] =
    rV + rT + rL > 0
      ? [rV, rT, rL]
      : [DEFAULT_AI_STUDIO_ALLOCATION_INPUT.visionQaPct, DEFAULT_AI_STUDIO_ALLOCATION_INPUT.ttsRehearsalPct, DEFAULT_AI_STUDIO_ALLOCATION_INPUT.longScriptPct];

  const [normVision, normTts, normLong] = distributeIntegerTotal(sourceTuple, 100);
  const [effVision, effTts, effLong] = distributeIntegerTotal(sourceTuple, AI_STUDIO_SAFE_CUTOFF_PCT);

  return Object.freeze({
    safeCutoffPct: AI_STUDIO_SAFE_CUTOFF_PCT,
    reserveBufferPct: AI_STUDIO_RESERVE_BUFFER_PCT,
    overageBillingKrw: 0,
    billingBasisLabelKo: AI_STUDIO_BILLING_BASIS_LABEL_KO,
    normalizedWeights: Object.freeze({ visionQaPct: normVision, ttsRehearsalPct: normTts, longScriptPct: normLong }),
    effectiveBudgetShares: Object.freeze({ visionQaPct: effVision, ttsRehearsalPct: effTts, longScriptPct: effLong, reserveBufferPct: AI_STUDIO_RESERVE_BUFFER_PCT }),
    lanes: Object.freeze([
      Object.freeze({ id: "vision-qa", labelKo: "완성 컷 말풍선·시선 비전 QA", modelHintKo: "Gemini 비전 QA", normalizedPct: normVision, effectiveSafePct: effVision, estimatedWorkloadKo: describeWorkloadShare("vision-qa", effVision) }),
      Object.freeze({ id: "tts-rehearsal", labelKo: "다국어 대사 TTS 리허설", modelHintKo: "Gemini TTS 오디오", normalizedPct: normTts, effectiveSafePct: effTts, estimatedWorkloadKo: describeWorkloadShare("tts-rehearsal", effTts) }),
      Object.freeze({ id: "long-script", labelKo: "장편 100만 토큰 대본·복선 분석", modelHintKo: "Gemini 장문 컨텍스트", normalizedPct: normLong, effectiveSafePct: effLong, estimatedWorkloadKo: describeWorkloadShare("long-script", effLong) }),
    ]),
    setupChecklistKo: Object.freeze([
      "공식 Google Cloud Billing 예산 알림을 50% · 80% · 95% 3단계로 등록해 월간 개발자 크레딧 소진율을 확인해요.",
      "95% 안전 차단선에 닿으면 5% 여유 버퍼를 남긴 채 API 호출을 멈춰 초과 결제 ₩0을 유지해요.",
      "매일 00:00 UTC 초기화되는 Gemini 무료 일일 할당을 먼저 쓰고, 월간 크레딧은 장편·마감 검수에만 써요.",
      "자동 충전이나 무제한 종량제 전환을 열지 않고, 한도 도달 시 로컬 Rust WASM64·Ollama 모드로 이어가요.",
    ]),
  });
}

export type NotebookLmAudioFocusId = "reader-promo-podcast" | "editor-continuity-briefing";
export type NotebookLmBundleLocale = "ko" | "en";

export interface NotebookLmWorldBibleInput {
  readonly title: string;
  readonly genre: string;
  readonly characterNotes: string;
  readonly episodeSynopsisOrScript: string;
  readonly audioFocus?: NotebookLmAudioFocusId;
  readonly locale?: NotebookLmBundleLocale;
}

export interface NotebookLmAudioPromptOption {
  readonly id: NotebookLmAudioFocusId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly audienceKo: string;
  readonly audienceEn: string;
  readonly promptKo: string;
  readonly promptEn: string;
}

export interface NotebookLmWorldBibleBundle {
  readonly fileName: string;
  readonly title: string;
  readonly genre: string;
  readonly locale: NotebookLmBundleLocale;
  readonly audioFocus: NotebookLmAudioFocusId;
  readonly markdownContent: string;
  readonly audioOverviewPrompts: Readonly<Record<NotebookLmAudioFocusId, NotebookLmAudioPromptOption>>;
  readonly activeAudioPromptKo: string;
  readonly activeAudioPrompt: string;
  readonly sourceCharCount: number;
  readonly uploadStepsKo: readonly string[];
}

export const DEFAULT_NOTEBOOK_LM_BIBLE_INPUT: NotebookLmWorldBibleInput = Object.freeze({
  title: "서울 야간 전당포",
  genre: "현대 판타지 · 미스터리",
  characterNotes:
    "- 강서윤(28, 전당포 주인): 차분한 존댓말 유지, 기억을 담보로 잡을 때만 반말 혼잣말.\n- 박도현(24, 야간 아르바이트): 빠른 구어체, 고서적 복원 특기, 왼손목 흉터 설정 유지.",
  episodeSynopsisOrScript:
    "[1~3화 핵심 흐름]\n비 오는 화요일 자정, 서윤의 전당포에 오래된 회중시계가 들어온다. 시계 안쪽 각인은 3년 전 사라진 지하철 노선도와 이어지며, 도현은 손님이 남긴 쪽지에서 4화 복선 단서를 발견한다.",
  audioFocus: "editor-continuity-briefing",
});

function sanitizeFileSlug(rawTitle: string): string {
  const slug = rawTitle.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 48);
  return slug ? `notebooklm-world-bible-${slug}.md` : "notebooklm-world-bible.md";
}

const normalizeText = (value: string, fallbackKo: string): string => (value.trim() ? value.trim() : fallbackKo);

export function buildNotebookLmWorldBibleBundle(input: NotebookLmWorldBibleInput): NotebookLmWorldBibleBundle {
  const locale: NotebookLmBundleLocale = input.locale === "en" ? "en" : "ko";
  const isEn = locale === "en";
  const title = normalizeText(input.title, isEn ? "Untitled Webtoon Project" : "제목 미정 웹툰 프로젝트");
  const genre = normalizeText(input.genre, isEn ? "Webtoon General" : "웹툰 일반");
  const characterNotes = normalizeText(
    input.characterNotes,
    isEn
      ? "- Add main character names, address rules, speech tone, and continuity constraints here."
      : "- 주요 인물 이름, 호칭, 말투 규칙과 금기 설정을 여기에 정리해 주세요.",
  );
  const episodeSynopsisOrScript = normalizeText(
    input.episodeSynopsisOrScript,
    isEn
      ? "- Paste episode beats, foreshadowing clues, or dialogue scripts here."
      : "- 회차별 핵심 사건, 복선 단서, 대본 원문을 여기에 붙여 넣어 주세요.",
  );
  const audioFocus: NotebookLmAudioFocusId = input.audioFocus ?? "editor-continuity-briefing";

  const readerPromoPromptKo = [
    `[${title} · 독자 홍보 팟캐스트 오디오 오버뷰 지시문]`,
    `장르(${genre}) 독자층을 대상으로 작품의 세계관 훅, 핵심 인물 관계의 긴장감, 1~3화 관전 포인트를 3~5분 분량의 두 진행자 대담으로 소개해 주세요.`,
    "핵심 반전과 결말 스포일러는 피하고, 원고 바이블에 적힌 인물 말투와 고유 명사만 정확히 사용해 다음 화를 보고 싶게 마무리해 주세요.",
  ].join("\n");

  const editorBriefingPromptKo = [
    `[${title} · 편집자 설정 모순 검수 브리핑 오디오 오버뷰 지시문]`,
    `웹툰 담당 편집자 관점에서 ${genre} 원고 바이블과 회차 줄거리·대본을 대조해 주세요.`,
    "1) 인물 호칭·존댓말/반말 어투 이탈, 2) 날짜·장소·소품 연속성 충돌, 3) 뿌려 두고 회수 계획이 빠진 복선 목록을 우선순위대로 짚어 주는 검수 브리핑으로 진행해 주세요.",
  ].join("\n");

  const enPrompts = buildNotebookLmEnglishPrompts(title, genre);
  const audioOverviewPrompts: Readonly<Record<NotebookLmAudioFocusId, NotebookLmAudioPromptOption>> = Object.freeze({
    "reader-promo-podcast": Object.freeze({
      id: "reader-promo-podcast",
      labelKo: "독자 홍보 팟캐스트",
      labelEn: enPrompts["reader-promo-podcast"].labelEn,
      audienceKo: "예비 독자 유입 · 런칭 티저용",
      audienceEn: enPrompts["reader-promo-podcast"].audienceEn,
      promptKo: readerPromoPromptKo,
      promptEn: enPrompts["reader-promo-podcast"].promptEn,
    }),
    "editor-continuity-briefing": Object.freeze({
      id: "editor-continuity-briefing",
      labelKo: "편집자 설정 모순 검수 브리핑",
      labelEn: enPrompts["editor-continuity-briefing"].labelEn,
      audienceKo: "마감 전 설정·복선 충돌 점검용",
      audienceEn: enPrompts["editor-continuity-briefing"].audienceEn,
      promptKo: editorBriefingPromptKo,
      promptEn: enPrompts["editor-continuity-briefing"].promptEn,
    }),
  });

  const markdownContent = isEn
    ? buildNotebookLmEnglishMarkdown({
      title,
      genre,
      characterNotes,
      episodeSynopsisOrScript,
      activeLabelEn: audioOverviewPrompts[audioFocus].labelEn,
      readerPromoPromptEn: enPrompts["reader-promo-podcast"].promptEn,
      editorBriefingPromptEn: enPrompts["editor-continuity-briefing"].promptEn,
    })
    : [
      `# ${title} — 원고 바이블 (NotebookLM Plus 소스용)`,
      "",
      `- **작품명**: ${title}`,
      `- **장르**: ${genre}`,
      `- **추천 오디오 오버뷰 모드**: ${audioOverviewPrompts[audioFocus].labelKo}`,
      "- **활용 기준**: Google AI Pro NotebookLM Plus 5배 한도 소스 업로드용(추가 결제 ₩0)",
      "",
      "## 1. 인물 설정 · 말투 기준",
      characterNotes,
      "",
      "## 2. 회차 줄거리 · 대본 원문",
      episodeSynopsisOrScript,
      "",
      "## 3. NotebookLM Plus 검수 질문 체크리스트",
      "- 인물별 호칭·말투 규칙이 회차 대본과 어긋나는 구간이 있는지 표로 정리해 줘.",
      "- 등장 소품, 부상·흉터, 시간선(요일·날씨) 연속성 오류가 있는지 확인해 줘.",
      "- 아직 회수되지 않은 복선 단서와 다음 회차 연결 제안을 3가지 추려 줘.",
      "",
      "## 4. 오디오 오버뷰 커스텀 프롬프트",
      "### A. 독자 홍보 팟캐스트",
      "```text",
      readerPromoPromptKo,
      "```",
      "",
      "### B. 편집자 설정 모순 검수 브리핑",
      "```text",
      editorBriefingPromptKo,
      "```",
      "",
    ].join("\n");

  return Object.freeze({
    fileName: sanitizeFileSlug(title),
    title,
    genre,
    locale,
    audioFocus,
    markdownContent,
    audioOverviewPrompts,
    activeAudioPromptKo: audioOverviewPrompts[audioFocus].promptKo,
    activeAudioPrompt: isEn ? audioOverviewPrompts[audioFocus].promptEn : audioOverviewPrompts[audioFocus].promptKo,
    sourceCharCount: markdownContent.length,
    uploadStepsKo: Object.freeze([
      "아래 .md 파일을 내려받거나 마크다운을 복사해 NotebookLM Plus 새 노트북 소스로 올려요.",
      "스튜디오 패널의 오디오 오버뷰 맞춤 설정에 선택한 커스텀 프롬프트를 붙여 넣어요.",
      "생성된 브리핑으로 설정 충돌을 수정하거나 독자 홍보용 음성 티저 스크립트를 정리해요.",
    ]),
  });
}
