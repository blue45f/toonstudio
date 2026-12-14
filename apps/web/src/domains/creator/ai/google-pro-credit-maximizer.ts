/**
 * 제품별 한도 확인 안내 · 개발자 크레딧 비율 계획 · NotebookLM 원고 바이블 생성기.
 * 계정 잔액·과금 설정을 조회하거나 API 호출·자동 차단을 실행하지 않는 수동 계획이다.
 */
import { FLOW_VIDEO_PRESETS } from "../promo/video-credit-budget";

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
  readonly requestedAdditionalPaidBillingKrw: 0;
  readonly accountVerified: false;
  readonly billingGuardEnforced: false;
  readonly executionMode: "plan-only";
  readonly pools: readonly ExpiryWaterfallPoolItem[];
}

export const AI_STUDIO_PLANNED_ALLOCATION_PCT = 95 as const;
export const AI_STUDIO_RESERVE_BUFFER_PCT = 5 as const;
export const AI_STUDIO_BILLING_BASIS_LABEL_KO =
  "별도 수령한 Cloud 개발자 크레딧 · 비율 계획 · 계정 미확인";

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
    labelKo: "제품별 일일 할당 확인",
    shortLabelKo: "1. 일일 리셋",
    resetCadenceKo: "제품·모델별 재설정 시각 확인",
    urgencyTagKo: "남은 한도 확인",
    summaryKo: "서비스마다 남은 일일 한도와 재설정 시각을 확인한 뒤 제작 순서를 정해요.",
    guardRuleKo: "이 목록은 실제 한도를 조회하지 않아요. 무료 적용이나 비용이 미확인이면 실행을 보류하세요.",
    requestedAdditionalPaidBillingKrw: 0,
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    pools: Object.freeze([
      makePool("cloudflare-workers-ai-daily", "Cloudflare Workers AI", "10,000 Neurons/일", "50화 이상 누적 대사 색인(bge-m3) · 보이스 메모 전사(whisper)"),
      makePool("gemini-free-daily", "Gemini 일일 한도", "웹·API와 모델별 무료 적용 확인", "공개 컷 비전 QA · TTS는 별도 지원·비용 확인"),
      makePool("google-flow-daily-free", "Google Flow 일일 영상", "공개 제공량 50크레딧/일 · 현재 잔액 별도 확인", "현행 영상 모델·설정·실제 비용 확인 후 짧은 클립 계획"),
      makePool("google-flow-image-daily", "Google Flow 이미지", "Nano Banana 3 · 0크레딧·별도 일일 한도", "표지·기준 컷·레퍼런스 준비 · 영상 크레딧에서 차감하지 않음"),
    ]),
  }),
  Object.freeze({
    id: "monthly-expiring",
    rank: 2,
    labelKo: "구독 제품별 포함 한도",
    shortLabelKo: "2. 구독 한도",
    resetCadenceKo: "제품별 제공량·갱신일 확인",
    urgencyTagKo: "서로 다른 지갑",
    summaryKo: "영상·음악·노트북·저장소의 포함 혜택을 구분해요. 제공량을 현재 잔액으로 입력하지 않아요.",
    guardRuleKo: "Flow 영상·음악과 앱 할당은 별도예요. Cloud API로 자동 전환하거나 구매 잔액을 사용하지 마세요.",
    requestedAdditionalPaidBillingKrw: 0,
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    pools: Object.freeze([
      makePool("google-ai-pro-flow-monthly", "Google Flow 구독 영상", "구독별 월간 제공량 · 잔액·갱신일 확인", `${FLOW_VIDEO_PRESETS.map((preset) => preset.label).join(" / ")} · 조건별 비용 확인`),
      makePool("google-flow-music-monthly", "Flow Music", "영상과 별도인 음악 크레딧", "계정의 혜택 활성화·지역·무료 한도 확인 후 BGM 계획"),
      makePool("notebooklm-plus-5x", "NotebookLM", "현재 계정의 소스·오디오 한도 확인", "원고 바이블과 오디오 브리핑 수동 준비 · 영상 잔액과 별도"),
      makePool("google-drive-pro-storage", "Google Drive 구독 스토리지", "구독 포함 대용량 저장소", "대용량 .toon 원본 · .glb 3D 소품 · Flow .mp4 예고편 백업"),
    ]),
  }),
  Object.freeze({
    id: "retained-balance",
    rank: 3,
    labelKo: "별도 수령·확인이 필요한 무료분",
    shortLabelKo: "3. 무료 발급분",
    resetCadenceKo: "발급분별 만료·적용 범위 확인",
    urgencyTagKo: "미확인 시 보류",
    summaryKo: "무료·프로모션 발급분의 출처와 만료를 확인해요. 총 잔액이나 연결 상태를 무료 사용 근거로 삼지 않아요.",
    guardRuleKo: "구매 잔액 사용·자동 충전·유료 전환을 허용하지 않는 계획이에요. 실제 계정 차단 기능은 연결되지 않았어요.",
    requestedAdditionalPaidBillingKrw: 0,
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
    pools: Object.freeze([
      makePool("google-ai-studio-monthly-dev", "Google Cloud 개발자 크레딧", AI_STUDIO_BILLING_BASIS_LABEL_KO, "혜택 수령·청구 계정·대상 API·발급분별 만료 확인 · AI Studio 웹 할당과 별도", true),
      makePool("claude-cache-batch-retained", "Claude 캐시·Batch API", "콘솔의 무료 발급분·요청 한도 확인", "대상 API에 적용되는 무료분 확인 후 공개 원고 검수 계획", true),
      makePool("meshy-retained-credits", "Meshy 무료·구독 포함분", "구매 잔액 제외 · 적용·만료 확인", "공개 3D 소품 생성·검수 계획", true),
      makePool("connected-mcp-free-slots", "연결 MCP별 한도 확인", "연결과 무료 사용은 별도 확인", "Canva · Figma · ElevenLabs · GitHub Models의 지원 기능 확인", true),
    ]),
  }),
  Object.freeze({
    id: "local-zero-cost",
    rank: 4,
    labelKo: "기기에서 실행할 로컬 도구",
    shortLabelKo: "4. ₩0 로컬",
    resetCadenceKo: "설치·장치 용량·지원 기능 확인",
    urgencyTagKo: "별도 실행 준비",
    summaryKo: "클라우드 무료분이 없으면 사용 가능한 기기 내 편집·추론 도구를 확인해요.",
    guardRuleKo: "이 목록은 로컬 도구를 실행하거나 자동 전환하지 않아요. 실제 설치와 장치 준비를 확인하세요.",
    requestedAdditionalPaidBillingKrw: 0,
    accountVerified: false,
    billingGuardEnforced: false,
    executionMode: "plan-only",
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
  readonly plannedPct: number;
  readonly estimatedWorkloadKo: string;
}

export interface AiStudioMonthlyAllocationPlan {
  readonly plannedAllocationPct: 95;
  readonly reserveBufferPct: 5;
  readonly requestedOverageBillingKrw: 0;
  readonly accountVerified: false;
  readonly billingGuardEnforced: false;
  readonly verifiedFreeBalance: null;
  readonly executionMode: "plan-only";
  readonly spendScope: "free-or-included";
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
  Object.freeze({ id: "long-arc-bible", labelKo: "장편 대본·복선 분석", descriptionKo: "지원 컨텍스트 내 장편 대본과 다회차 복선 충돌 점검에 월간 풀을 집중해요.", weights: Object.freeze({ visionQaPct: 20, ttsRehearsalPct: 20, longScriptPct: 60 }) }),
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

function describeWorkloadShare(lane: AiStudioAllocationLaneId, plannedPct: number): string {
  if (plannedPct <= 0) return "계획 배분 0% · 무료 적용과 요청 비용을 확인한 뒤 변경";
  if (lane === "vision-qa") return `전체 기준 ${plannedPct}% 계획 · 공개 컷 말풍선·시선 점검`;
  if (lane === "tts-rehearsal") return `전체 기준 ${plannedPct}% 계획 · 무료 적용 확인 후 대사 TTS 리허설`;
  return `전체 기준 ${plannedPct}% 계획 · 지원 컨텍스트 확인 후 장편 대본 검수`;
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
  const [effVision, effTts, effLong] = distributeIntegerTotal(sourceTuple, AI_STUDIO_PLANNED_ALLOCATION_PCT);

  return Object.freeze({
    plannedAllocationPct: AI_STUDIO_PLANNED_ALLOCATION_PCT,
    reserveBufferPct: AI_STUDIO_RESERVE_BUFFER_PCT,
    requestedOverageBillingKrw: 0,
    accountVerified: false,
    billingGuardEnforced: false,
    verifiedFreeBalance: null,
    executionMode: "plan-only",
    spendScope: "free-or-included",
    billingBasisLabelKo: AI_STUDIO_BILLING_BASIS_LABEL_KO,
    normalizedWeights: Object.freeze({ visionQaPct: normVision, ttsRehearsalPct: normTts, longScriptPct: normLong }),
    effectiveBudgetShares: Object.freeze({ visionQaPct: effVision, ttsRehearsalPct: effTts, longScriptPct: effLong, reserveBufferPct: AI_STUDIO_RESERVE_BUFFER_PCT }),
    lanes: Object.freeze([
      Object.freeze({ id: "vision-qa", labelKo: "완성 컷 말풍선·시선 비전 QA", modelHintKo: "Gemini 비전 QA", normalizedPct: normVision, plannedPct: effVision, estimatedWorkloadKo: describeWorkloadShare("vision-qa", effVision) }),
      Object.freeze({ id: "tts-rehearsal", labelKo: "다국어 대사 TTS 리허설", modelHintKo: "Gemini TTS 오디오", normalizedPct: normTts, plannedPct: effTts, estimatedWorkloadKo: describeWorkloadShare("tts-rehearsal", effTts) }),
      Object.freeze({ id: "long-script", labelKo: "장편 대본·복선 분석", modelHintKo: "Gemini 장문 컨텍스트", normalizedPct: normLong, plannedPct: effLong, estimatedWorkloadKo: describeWorkloadShare("long-script", effLong) }),
    ]),
    setupChecklistKo: Object.freeze([
      "개발자 혜택의 실제 수령·청구 계정·무료 출처·적용 API·발급분별 만료를 먼저 확인하세요. AI Studio 웹 할당과 별도예요.",
      "95% 배분과 5% 여유분은 계획 예시예요. Cloud 예산 알림과 이 비율 계산은 API 요청을 중단하거나 과금을 차단하지 않아요.",
      "실행 전 진행 중 비용과 입력·최대 출력·도구 비용을 예약하고, 남은 무료분보다 요청 상한이 크면 보류하세요.",
      "자동 충전·구매 잔액·후불 사용으로 이어지는 경로는 실행하지 마세요. 실제 차단 수단이 확인되지 않으면 계획만 준비하세요.",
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
      `# ${title} — 원고 바이블 (NotebookLM 소스용)`,
      "",
      `- **작품명**: ${title}`,
      `- **장르**: ${genre}`,
      `- **추천 오디오 오버뷰 모드**: ${audioOverviewPrompts[audioFocus].labelKo}`,
      "- **활용 기준**: 계정 한도·공개 가능 여부 확인 후 NotebookLM에 수동 업로드 · 계정 미조회",
      "",
      "## 1. 인물 설정 · 말투 기준",
      characterNotes,
      "",
      "## 2. 회차 줄거리 · 대본 원문",
      episodeSynopsisOrScript,
      "",
      "## 3. NotebookLM 검수 질문 체크리스트",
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
      "아래 .md 파일을 내려받거나 마크다운을 복사해 NotebookLM 새 노트북 소스로 올려요.",
      "스튜디오 패널의 오디오 오버뷰 맞춤 설정에 선택한 커스텀 프롬프트를 붙여 넣어요.",
      "생성된 브리핑으로 설정 충돌을 수정하거나 독자 홍보용 음성 티저 스크립트를 정리해요.",
    ]),
  });
}
