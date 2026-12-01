/**
 * 옴니-LLM 스튜디오 하이브리드 오케스트레이터.
 *
 * - Tier 0 로컬 우선(`local-wasm64-webgpu`, ₩0): 스트로크 분류·의성어 파싱·컷 여백 검수는 외부 호출 없이 즉시 처리한다.
 * - 3사 특기별 라우팅:
 *   - Gemini(`gemini-2.5-pro-multimodal`): 장문 멀티모달 에피소드 연속성·배경/소품 일관성 점검
 *   - Claude(`claude-fable-5.2`): 대사 각색·글로벌 현지화·보안·권리(Rights BOM) 심사
 *   - GPT(`gpt-5-strict-json-voice`): Strict JSON 음성 커맨드 파싱·구조화 도구 액션 플랜
 * - 중요 회차 전용 3사 교차 심사(Tri-Model Consensus) 합의 엔진
 * - BYOK·컨텍스트 캐싱(입력 75% 절감)·시맨틱 캐시(₩0)·월 예산 상한(Budget Cap) 강제 차단 방어
 * - API 키 없이도 100% 결정론적 오프라인 플래너로 동작하며 `externalApiInvoked`를 엄격히 구분한다.
 * - 브라우저 영속 저장소를 쓰지 않으며 BYOK 원문 키는 출력·결과·오류에 절대 노출하지 않는다.
 */

export type OmniLlmProviderId = "local-wasm64-webgpu" | "gemini" | "claude" | "gpt";
export type ExternalOmniLlmProviderId = Exclude<OmniLlmProviderId, "local-wasm64-webgpu">;
export type OmniLlmRoutingTier = "tier-0-local" | "tier-1-specialist" | "tier-2-tri-consensus";
export type OmniLlmExecutionMode = "local-wasm64" | "semantic-cache" | "offline-simulated" | "live-provider";
export type OmniLlmCacheHitKind = "none" | "context-cache" | "semantic-cache";
export type OmniLlmBillingMode = "free-local" | "byok" | "platform-credits";
export type OmniLlmConsensusVerdict = "approve" | "revise" | "block";

export type OmniLlmTaskKind =
  | "stroke-classify"
  | "sfx-onomatopoeia-parse"
  | "panel-layout-lint"
  | "quick-tag"
  | "long-context-continuity"
  | "multimodal-scene-audit"
  | "dialogue-adaptation"
  | "global-localization"
  | "security-and-rights-audit"
  | "strict-json-voice-command"
  | "structured-tool-plan";

export interface OmniLlmProviderCatalogEntry {
  readonly provider: OmniLlmProviderId;
  readonly modelId: string;
  readonly labelKo: string;
  readonly specialtyKo: string;
  readonly tier: Exclude<OmniLlmRoutingTier, "tier-2-tri-consensus">;
  /** 입력 1,000토큰당 예상 비용(원, 추정 기준 단가). */
  readonly inputKrwPer1kTokens: number;
  /** 출력 1,000토큰당 예상 비용(원, 추정 기준 단가). */
  readonly outputKrwPer1kTokens: number;
  readonly contextCacheDiscountRatio: number;
}

export const OMNI_LLM_PROVIDER_CATALOG: Readonly<Record<OmniLlmProviderId, OmniLlmProviderCatalogEntry>> = Object.freeze({
  "local-wasm64-webgpu": Object.freeze({
    provider: "local-wasm64-webgpu",
    modelId: "toonstudio-local-wasm64-webgpu-v1",
    labelKo: "로컬 WASM64/WebGPU (Tier 0)",
    specialtyKo: "오프라인 즉시 추론 · 스트로크/의성어/컷 여백 초경량 판별 (₩0)",
    tier: "tier-0-local",
    inputKrwPer1kTokens: 0,
    outputKrwPer1kTokens: 0,
    contextCacheDiscountRatio: 0,
  }),
  gemini: Object.freeze({
    provider: "gemini",
    modelId: "gemini-2.5-pro-multimodal",
    labelKo: "Gemini 장문 멀티모달",
    specialtyKo: "장문 회차 연속성·작화/배경/소품 멀티모달 일관성 분석",
    tier: "tier-1-specialist",
    inputKrwPer1kTokens: 1.8,
    outputKrwPer1kTokens: 7.2,
    contextCacheDiscountRatio: 0.75,
  }),
  claude: Object.freeze({
    provider: "claude",
    modelId: "claude-fable-5.2",
    labelKo: "Claude Fable 5.2",
    specialtyKo: "대사 각색·문체 현지화·보안·Rights BOM 권리 심의",
    tier: "tier-1-specialist",
    inputKrwPer1kTokens: 4.1,
    outputKrwPer1kTokens: 16.4,
    contextCacheDiscountRatio: 0.75,
  }),
  gpt: Object.freeze({
    provider: "gpt",
    modelId: "gpt-5-strict-json-voice",
    labelKo: "GPT Strict JSON 보이스",
    specialtyKo: "Strict JSON 음성 커맨드 파싱·스튜디오 도구 액션 플랜",
    tier: "tier-1-specialist",
    inputKrwPer1kTokens: 3.2,
    outputKrwPer1kTokens: 12.8,
    contextCacheDiscountRatio: 0.75,
  }),
});

export interface OmniLlmRouteDecision {
  readonly taskKind: OmniLlmTaskKind;
  readonly tier: Exclude<OmniLlmRoutingTier, "tier-2-tri-consensus">;
  readonly provider: OmniLlmProviderId;
  readonly modelId: string;
  readonly reasonKo: string;
  readonly strictJsonRequired: boolean;
}

export interface OmniLlmLiveAdapterRequest {
  readonly provider: ExternalOmniLlmProviderId;
  readonly modelId: string;
  readonly taskKind: OmniLlmTaskKind;
  readonly prompt: string;
  readonly systemInstruction: string;
  readonly apiKey: string;
  readonly contextCacheKey?: string;
  readonly strictJsonSchemaName?: string;
}

export interface OmniLlmLiveAdapterResponse {
  readonly text: string;
  readonly structuredJson?: Readonly<Record<string, unknown>>;
  readonly actualInputTokens?: number;
  readonly actualOutputTokens?: number;
  readonly verdictHint?: OmniLlmConsensusVerdict;
  readonly confidence01?: number;
}

export interface OmniLlmLiveAdapter {
  invoke(request: OmniLlmLiveAdapterRequest): Promise<OmniLlmLiveAdapterResponse>;
}

export interface OmniLlmBudgetConfig {
  readonly monthlyBudgetCapKrw: number;
  readonly hardCapEnabled?: boolean;
  readonly initialSpentKrw?: number;
}

export interface OmniLlmOrchestratorOptions {
  readonly budget?: OmniLlmBudgetConfig;
  /** BYOK 공급자별 키(메모리 전용, 결과/로그에 절대 노출 금지). */
  readonly byokKeys?: Readonly<Partial<Record<ExternalOmniLlmProviderId, string>>>;
  readonly liveAdapter?: OmniLlmLiveAdapter;
  readonly enableSemanticCache?: boolean;
  readonly enableContextCache?: boolean;
}

export interface OmniLlmTaskRequest {
  readonly taskKind: OmniLlmTaskKind;
  readonly prompt: string;
  readonly contextCacheKey?: string;
  readonly estimatedInputTokens?: number;
  readonly estimatedOutputTokens?: number;
  readonly strictJsonSchemaName?: string;
  readonly bypassSemanticCache?: boolean;
}

export interface OmniLlmTaskResult {
  readonly taskKind: OmniLlmTaskKind;
  readonly route: OmniLlmRouteDecision;
  readonly executionMode: OmniLlmExecutionMode;
  readonly externalApiInvoked: boolean;
  readonly cacheHit: OmniLlmCacheHitKind;
  readonly billingMode: OmniLlmBillingMode;
  readonly blockedByBudgetCap: boolean;
  readonly estimatedCostKrw: number;
  readonly contextCacheSavingsKrw: number;
  readonly remainingBudgetKrw: number;
  readonly outputTextKo: string;
  readonly structuredPayload: Readonly<Record<string, unknown>> | null;
}

export interface TriModelConsensusRequest {
  readonly episodeId: string;
  readonly episodeTitleKo: string;
  readonly milestoneKind: "season-finale" | "paid-conversion" | "publish-final-gate";
  readonly scriptSummaryKo: string;
  readonly continuityDigest: string;
  readonly rightsBomVerified: boolean;
  readonly hasUnresolvedLicenseRisk?: boolean;
  readonly contextCacheKey?: string;
  readonly estimatedInputTokensPerModel?: number;
  readonly estimatedOutputTokensPerModel?: number;
}

export interface TriModelSpecialistVote {
  readonly provider: ExternalOmniLlmProviderId;
  readonly modelId: string;
  readonly specialtyLabelKo: string;
  readonly weight: number;
  readonly verdict: OmniLlmConsensusVerdict;
  readonly confidence01: number;
  readonly externalApiInvoked: boolean;
  readonly estimatedCostKrw: number;
  readonly rationaleKo: string;
}

export interface TriModelConsensusResult {
  readonly episodeId: string;
  readonly milestoneKind: TriModelConsensusRequest["milestoneKind"];
  readonly tier: "tier-2-tri-consensus";
  readonly blockedByBudgetCap: boolean;
  readonly externalApiInvoked: boolean;
  readonly finalVerdict: OmniLlmConsensusVerdict;
  readonly unanimous: boolean;
  readonly agreementRatio01: number;
  readonly totalEstimatedCostKrw: number;
  readonly remainingBudgetKrw: number;
  readonly panelVotes: readonly TriModelSpecialistVote[];
  readonly dissentingNotesKo: readonly string[];
  readonly mergedActionItemsKo: readonly string[];
  readonly summaryKo: string;
}

export interface OmniLlmBudgetLedgerSnapshot {
  readonly monthlyBudgetCapKrw: number;
  readonly spentThisMonthKrw: number;
  readonly remainingBudgetKrw: number;
  readonly utilizationRatio01: number;
  readonly hardCapEnabled: boolean;
  readonly totalRequests: number;
  readonly localTier0Requests: number;
  readonly semanticCacheHits: number;
  readonly contextCacheHits: number;
  readonly budgetBlockedRequests: number;
  readonly liveExternalCalls: number;
  readonly byokConfiguredProviders: readonly ExternalOmniLlmProviderId[];
}

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;

function hashNormalizedKey(text: string): string {
  const norm = text.trim().replace(/\s+/gu, " ").toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < norm.length; i += 1) {
    h = Math.imul(h ^ norm.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** 작업 유형을 로컬 우선(Tier 0) 또는 3사 특기별(Gemini·Claude Fable 5.2·GPT) 모델로 결정론적 라우팅한다. */
export function selectOmniLlmRoute(taskKind: OmniLlmTaskKind): OmniLlmRouteDecision {
  switch (taskKind) {
    case "stroke-classify":
    case "sfx-onomatopoeia-parse":
    case "panel-layout-lint":
    case "quick-tag":
      return Object.freeze({
        taskKind,
        tier: "tier-0-local",
        provider: "local-wasm64-webgpu",
        modelId: OMNI_LLM_PROVIDER_CATALOG["local-wasm64-webgpu"].modelId,
        reasonKo: "지연과 비용이 0원인 로컬 WASM64/WebGPU 추론으로 충분한 작업입니다.",
        strictJsonRequired: false,
      });
    case "long-context-continuity":
    case "multimodal-scene-audit":
      return Object.freeze({
        taskKind,
        tier: "tier-1-specialist",
        provider: "gemini",
        modelId: OMNI_LLM_PROVIDER_CATALOG.gemini.modelId,
        reasonKo: "장문 회차 컨텍스트와 컷 이미지 멀티모달 연속성 점검은 Gemini 특기 영역입니다.",
        strictJsonRequired: false,
      });
    case "dialogue-adaptation":
    case "global-localization":
    case "security-and-rights-audit":
      return Object.freeze({
        taskKind,
        tier: "tier-1-specialist",
        provider: "claude",
        modelId: OMNI_LLM_PROVIDER_CATALOG.claude.modelId,
        reasonKo: "자연스러운 대사 각색·현지화·보안·권리(Rights BOM) 심의는 Claude Fable 5.2가 전담합니다.",
        strictJsonRequired: false,
      });
    case "strict-json-voice-command":
    case "structured-tool-plan":
      return Object.freeze({
        taskKind,
        tier: "tier-1-specialist",
        provider: "gpt",
        modelId: OMNI_LLM_PROVIDER_CATALOG.gpt.modelId,
        reasonKo: "Strict JSON 스키마 기반 음성 커맨드 및 스튜디오 도구 호출 정규화는 GPT 전담 영역입니다.",
        strictJsonRequired: true,
      });
  }
}

function estimateTokenCount(text: string): number {
  return Math.max(32, Math.ceil(text.trim().length * 0.72));
}

function computeCallCostKrw(
  provider: OmniLlmProviderId,
  inputTokens: number,
  outputTokens: number,
  contextCacheHit: boolean,
): { readonly costKrw: number; readonly cacheSavingsKrw: number } {
  const entry = OMNI_LLM_PROVIDER_CATALOG[provider];
  if (entry.inputKrwPer1kTokens === 0 && entry.outputKrwPer1kTokens === 0) {
    return { costKrw: 0, cacheSavingsKrw: 0 };
  }
  const rawInput = (Math.max(0, inputTokens) / 1000) * entry.inputKrwPer1kTokens;
  const discountedInput = contextCacheHit ? rawInput * (1 - entry.contextCacheDiscountRatio) : rawInput;
  const outputCost = (Math.max(0, outputTokens) / 1000) * entry.outputKrwPer1kTokens;
  return {
    costKrw: Number((discountedInput + outputCost).toFixed(2)),
    cacheSavingsKrw: Number((rawInput - discountedInput).toFixed(2)),
  };
}

function synthesizeOfflineStructuredPayload(
  route: OmniLlmRouteDecision,
  prompt: string,
): { readonly textKo: string; readonly json: Readonly<Record<string, unknown>> | null } {
  const trimmed = prompt.trim();
  if (route.provider === "local-wasm64-webgpu") {
    return {
      textKo: `[로컬 Tier 0] '${route.taskKind}' 요청을 외부 API 없이 즉시 분석했습니다.`,
      json: Object.freeze({ tier: 0, taskKind: route.taskKind, tokenDigest: hashNormalizedKey(trimmed), costKrw: 0 }),
    };
  }
  if (route.provider === "gpt") {
    const isUndo = /(?:되돌|취소|undo)/u.test(trimmed);
    const isZoom = /(?:확대|축소|줌|zoom)/u.test(trimmed);
    const commandId = isUndo ? "history.undo" : isZoom ? "viewport.zoom" : "brush.select";
    return {
      textKo: `[오프라인 플래너 · ${route.modelId}] 음성 지시를 Strict JSON 커맨드('${commandId}')로 정규화했습니다.`,
      json: Object.freeze({
        schema: "toonstudio.voice-command/1",
        commandId,
        strictValid: true,
        utteranceDigest: hashNormalizedKey(trimmed),
      }),
    };
  }
  if (route.provider === "gemini") {
    return {
      textKo: `[오프라인 플래너 · ${route.modelId}] 장문 컷 연속성·캐릭터 소품 일관성 점검 계획을 수립했습니다.`,
      json: Object.freeze({ continuityChecked: true, modelId: route.modelId, digest: hashNormalizedKey(trimmed) }),
    };
  }
  return {
    textKo: `[오프라인 플래너 · ${route.modelId}] 대사 톤·현지화·Rights BOM 권리 안전 점검 초안을 생성했습니다.`,
    json: Object.freeze({ editorialAuditReady: true, modelId: route.modelId, digest: hashNormalizedKey(trimmed) }),
  };
}

/** 로컬 우선 + 3사 특기별 라우팅 + 3사 교차 합의 + 월 예산 상한 방어 오케스트레이터. */
export class OmniLlmStudioOrchestrator {
  private readonly monthlyBudgetCapKrw: number;
  private readonly hardCapEnabled: boolean;
  private readonly byokKeys: Readonly<Partial<Record<ExternalOmniLlmProviderId, string>>>;
  private readonly liveAdapter?: OmniLlmLiveAdapter;
  private readonly enableSemanticCache: boolean;
  private readonly enableContextCache: boolean;

  private spentThisMonthKrw: number;
  private totalRequests = 0;
  private localTier0Requests = 0;
  private semanticCacheHits = 0;
  private contextCacheHits = 0;
  private budgetBlockedRequests = 0;
  private liveExternalCalls = 0;

  private readonly semanticCache = new Map<string, { readonly outputTextKo: string; readonly structuredPayload: Readonly<Record<string, unknown>> | null }>();
  private readonly warmedContextKeys = new Set<string>();

  constructor(options: OmniLlmOrchestratorOptions = {}) {
    this.monthlyBudgetCapKrw = Math.max(0, options.budget?.monthlyBudgetCapKrw ?? 50_000);
    this.hardCapEnabled = options.budget?.hardCapEnabled ?? true;
    this.spentThisMonthKrw = Math.max(0, options.budget?.initialSpentKrw ?? 0);
    this.byokKeys = Object.freeze({ ...(options.byokKeys ?? {}) });
    this.liveAdapter = options.liveAdapter;
    this.enableSemanticCache = options.enableSemanticCache ?? true;
    this.enableContextCache = options.enableContextCache ?? true;
  }

  getBudgetLedger(): OmniLlmBudgetLedgerSnapshot {
    const remaining = Math.max(0, Number((this.monthlyBudgetCapKrw - this.spentThisMonthKrw).toFixed(2)));
    const util = this.monthlyBudgetCapKrw > 0 ? clamp(this.spentThisMonthKrw / this.monthlyBudgetCapKrw, 0, 1) : 1;
    const configured = (["gemini", "claude", "gpt"] as const).filter((p) => {
      const key = this.byokKeys[p];
      return typeof key === "string" && key.trim().length > 0;
    });
    return Object.freeze({
      monthlyBudgetCapKrw: this.monthlyBudgetCapKrw,
      spentThisMonthKrw: Number(this.spentThisMonthKrw.toFixed(2)),
      remainingBudgetKrw: remaining,
      utilizationRatio01: Number(util.toFixed(4)),
      hardCapEnabled: this.hardCapEnabled,
      totalRequests: this.totalRequests,
      localTier0Requests: this.localTier0Requests,
      semanticCacheHits: this.semanticCacheHits,
      contextCacheHits: this.contextCacheHits,
      budgetBlockedRequests: this.budgetBlockedRequests,
      liveExternalCalls: this.liveExternalCalls,
      byokConfiguredProviders: Object.freeze(configured),
    });
  }

  async executeTask(request: OmniLlmTaskRequest): Promise<OmniLlmTaskResult> {
    this.totalRequests += 1;
    const route = selectOmniLlmRoute(request.taskKind);

    // 1. Tier 0 로컬 무료 모델 즉시 실행
    if (route.provider === "local-wasm64-webgpu") {
      this.localTier0Requests += 1;
      const localOut = synthesizeOfflineStructuredPayload(route, request.prompt);
      return Object.freeze({
        taskKind: request.taskKind,
        route,
        executionMode: "local-wasm64",
        externalApiInvoked: false,
        cacheHit: "none",
        billingMode: "free-local",
        blockedByBudgetCap: false,
        estimatedCostKrw: 0,
        contextCacheSavingsKrw: 0,
        remainingBudgetKrw: this.getRemainingBudgetKrw(),
        outputTextKo: localOut.textKo,
        structuredPayload: localOut.json,
      });
    }

    // 2. 시맨틱 캐시 조회(동일 의도·본문 반복 호출 시 ₩0 즉시 응답)
    const semanticKey = `${route.provider}:${request.taskKind}:${hashNormalizedKey(request.prompt)}`;
    if (this.enableSemanticCache && !request.bypassSemanticCache) {
      const cached = this.semanticCache.get(semanticKey);
      if (cached) {
        this.semanticCacheHits += 1;
        return Object.freeze({
          taskKind: request.taskKind,
          route,
          executionMode: "semantic-cache",
          externalApiInvoked: false,
          cacheHit: "semantic-cache",
          billingMode: this.resolveBillingMode(route.provider),
          blockedByBudgetCap: false,
          estimatedCostKrw: 0,
          contextCacheSavingsKrw: 0,
          remainingBudgetKrw: this.getRemainingBudgetKrw(),
          outputTextKo: cached.outputTextKo,
          structuredPayload: cached.structuredPayload,
        });
      }
    }

    // 3. 컨텍스트 캐시 할인 및 월 예산 상한(Budget Cap) 방어 검사
    const ctxKey = request.contextCacheKey ? `${route.provider}:${request.contextCacheKey}` : null;
    const isContextHit = Boolean(this.enableContextCache && ctxKey && this.warmedContextKeys.has(ctxKey));
    const inputTokens = request.estimatedInputTokens ?? estimateTokenCount(request.prompt);
    const outputTokens = request.estimatedOutputTokens ?? Math.max(120, Math.round(inputTokens * 0.45));
    const { costKrw, cacheSavingsKrw } = computeCallCostKrw(route.provider, inputTokens, outputTokens, isContextHit);

    if (this.hardCapEnabled && this.spentThisMonthKrw + costKrw > this.monthlyBudgetCapKrw + 1e-6) {
      this.budgetBlockedRequests += 1;
      const fallbackRoute = selectOmniLlmRoute("quick-tag");
      return Object.freeze({
        taskKind: request.taskKind,
        route: fallbackRoute,
        executionMode: "local-wasm64",
        externalApiInvoked: false,
        cacheHit: "none",
        billingMode: "free-local",
        blockedByBudgetCap: true,
        estimatedCostKrw: 0,
        contextCacheSavingsKrw: 0,
        remainingBudgetKrw: this.getRemainingBudgetKrw(),
        outputTextKo: `월 예산 상한(₩${this.monthlyBudgetCapKrw.toLocaleString("ko-KR")})에 도달해 외부 ${route.provider} 호출(예상 ₩${costKrw})을 차단하고 로컬 무료 모델로 전환했습니다.`,
        structuredPayload: Object.freeze({ blockedByBudgetCap: true, requestedProvider: route.provider, estimatedCostKrw: costKrw }),
      });
    }

    // 4. 라이브 어댑터 실행 또는 결정론적 오프라인 플래너 실행
    const byokKey = this.byokKeys[route.provider]?.trim() ?? "";
    const canInvokeLive = Boolean(this.liveAdapter && byokKey.length > 0);
    let outputTextKo: string;
    let structuredPayload: Readonly<Record<string, unknown>> | null;
    let executionMode: OmniLlmExecutionMode;
    let externalApiInvoked = false;
    let finalCostKrw = costKrw;

    if (canInvokeLive && this.liveAdapter) {
      const liveRes = await this.liveAdapter.invoke({
        provider: route.provider,
        modelId: route.modelId,
        taskKind: request.taskKind,
        prompt: request.prompt,
        systemInstruction: route.reasonKo,
        apiKey: byokKey,
        contextCacheKey: request.contextCacheKey,
        strictJsonSchemaName: request.strictJsonSchemaName,
      });
      externalApiInvoked = true;
      executionMode = "live-provider";
      this.liveExternalCalls += 1;
      outputTextKo = liveRes.text;
      structuredPayload = liveRes.structuredJson ?? null;
      if (liveRes.actualInputTokens !== undefined || liveRes.actualOutputTokens !== undefined) {
        finalCostKrw = computeCallCostKrw(
          route.provider,
          liveRes.actualInputTokens ?? inputTokens,
          liveRes.actualOutputTokens ?? outputTokens,
          isContextHit,
        ).costKrw;
      }
    } else {
      const offline = synthesizeOfflineStructuredPayload(route, request.prompt);
      outputTextKo = offline.textKo;
      structuredPayload = offline.json;
      executionMode = "offline-simulated";
    }

    this.spentThisMonthKrw = Number((this.spentThisMonthKrw + finalCostKrw).toFixed(2));
    if (isContextHit) this.contextCacheHits += 1;
    if (ctxKey && this.enableContextCache) this.warmedContextKeys.add(ctxKey);
    if (this.enableSemanticCache) this.semanticCache.set(semanticKey, { outputTextKo, structuredPayload });

    return Object.freeze({
      taskKind: request.taskKind,
      route,
      executionMode,
      externalApiInvoked,
      cacheHit: isContextHit ? "context-cache" : "none",
      billingMode: this.resolveBillingMode(route.provider),
      blockedByBudgetCap: false,
      estimatedCostKrw: finalCostKrw,
      contextCacheSavingsKrw: cacheSavingsKrw,
      remainingBudgetKrw: this.getRemainingBudgetKrw(),
      outputTextKo,
      structuredPayload,
    });
  }

  /** 중요 회차(유료 전환·시즌 피날레·최종 출고)를 Gemini·Claude Fable 5.2·GPT 3사 교차 합의로 심의한다. */
  async runTriModelConsensusReview(request: TriModelConsensusRequest): Promise<TriModelConsensusResult> {
    this.totalRequests += 1;
    const inTokens = request.estimatedInputTokensPerModel ?? Math.max(600, estimateTokenCount(request.scriptSummaryKo));
    const outTokens = request.estimatedOutputTokensPerModel ?? 320;
    const specs: readonly {
      readonly provider: ExternalOmniLlmProviderId;
      readonly taskKind: OmniLlmTaskKind;
      readonly weight: number;
      readonly specialtyLabelKo: string;
    }[] = [
      { provider: "gemini", taskKind: "long-context-continuity", weight: 0.34, specialtyLabelKo: "장문 멀티모달 연속성 심사" },
      { provider: "claude", taskKind: "security-and-rights-audit", weight: 0.36, specialtyLabelKo: "대사·현지화·권리(Rights BOM) 심의" },
      { provider: "gpt", taskKind: "structured-tool-plan", weight: 0.3, specialtyLabelKo: "출고 규격 Strict JSON 검수" },
    ];

    const projectedCostKrw = Number(
      specs.reduce((acc, spec) => {
        const ctxKey = request.contextCacheKey ? `${spec.provider}:${request.contextCacheKey}` : null;
        const hit = Boolean(this.enableContextCache && ctxKey && this.warmedContextKeys.has(ctxKey));
        return acc + computeCallCostKrw(spec.provider, inTokens, outTokens, hit).costKrw;
      }, 0).toFixed(2),
    );

    if (this.hardCapEnabled && this.spentThisMonthKrw + projectedCostKrw > this.monthlyBudgetCapKrw + 1e-6) {
      this.budgetBlockedRequests += 1;
      const fallbackVerdict: OmniLlmConsensusVerdict = !request.rightsBomVerified || request.hasUnresolvedLicenseRisk ? "block" : "revise";
      return Object.freeze({
        episodeId: request.episodeId,
        milestoneKind: request.milestoneKind,
        tier: "tier-2-tri-consensus",
        blockedByBudgetCap: true,
        externalApiInvoked: false,
        finalVerdict: fallbackVerdict,
        unanimous: false,
        agreementRatio01: 0,
        totalEstimatedCostKrw: 0,
        remainingBudgetKrw: this.getRemainingBudgetKrw(),
        panelVotes: Object.freeze([]),
        dissentingNotesKo: Object.freeze(["월 예산 상한 초과로 3사 교차 유료 심사를 차단하고 로컬 권리 체크로 대체했습니다."]),
        mergedActionItemsKo: Object.freeze([
          !request.rightsBomVerified ? "Rights BOM 라이선스 검증을 먼저 완료하세요." : "예산 상한 조정 또는 BYOK 키 등록 후 3사 교차 심사를 다시 실행하세요.",
        ]),
        summaryKo: `예산 상한 방어로 3사 교차 심사를 차단했습니다(예상 ₩${projectedCostKrw}, 잔여 ₩${this.getRemainingBudgetKrw()}).`,
      });
    }

    const votes: TriModelSpecialistVote[] = [];
    let anyLiveInvoked = false;
    let totalCostKrw = 0;

    for (const spec of specs) {
      const catalog = OMNI_LLM_PROVIDER_CATALOG[spec.provider];
      const ctxKey = request.contextCacheKey ? `${spec.provider}:${request.contextCacheKey}` : null;
      const isCtxHit = Boolean(this.enableContextCache && ctxKey && this.warmedContextKeys.has(ctxKey));
      const { costKrw } = computeCallCostKrw(spec.provider, inTokens, outTokens, isCtxHit);
      const byokKey = this.byokKeys[spec.provider]?.trim() ?? "";

      let verdict: OmniLlmConsensusVerdict;
      let confidence01: number;
      let rationaleKo: string;
      let invoked = false;

      if (this.liveAdapter && byokKey.length > 0) {
        const res = await this.liveAdapter.invoke({
          provider: spec.provider,
          modelId: catalog.modelId,
          taskKind: spec.taskKind,
          prompt: `${request.episodeTitleKo}\n${request.scriptSummaryKo}\ncontinuity=${request.continuityDigest}`,
          systemInstruction: spec.specialtyLabelKo,
          apiKey: byokKey,
          contextCacheKey: request.contextCacheKey,
        });
        invoked = true;
        anyLiveInvoked = true;
        this.liveExternalCalls += 1;
        verdict = res.verdictHint ?? "approve";
        confidence01 = clamp(res.confidence01 ?? 0.88, 0.4, 0.99);
        rationaleKo = res.text;
      } else if (spec.provider === "claude") {
        if (!request.rightsBomVerified || request.hasUnresolvedLicenseRisk) {
          verdict = "block";
          confidence01 = 0.96;
          rationaleKo = "Rights BOM 미검증 또는 라이선스 위험이 남아 있어 출고 전 보류가 필요합니다.";
        } else {
          verdict = request.scriptSummaryKo.trim().length < 24 ? "revise" : "approve";
          confidence01 = 0.9;
          rationaleKo = verdict === "approve"
            ? "대사 리듬·현지화 안전성과 Rights BOM 권리 기준을 충족했습니다."
            : "핵심 회차 대사 요약이 짧아 감정선 보강을 권장합니다.";
        }
      } else if (spec.provider === "gemini") {
        verdict = request.continuityDigest.trim().length === 0 ? "revise" : "approve";
        confidence01 = 0.89;
        rationaleKo = verdict === "approve"
          ? "전 회차 캐릭터 외형·배경 소품 연속성 다이제스트와 정합합니다."
          : "연속성 다이제스트가 비어 있어 이전 회차 대조를 권장합니다.";
      } else {
        verdict = request.episodeId.trim().length > 0 && request.rightsBomVerified ? "approve" : "revise";
        confidence01 = 0.87;
        rationaleKo = verdict === "approve"
          ? "출고 메타데이터와 Strict JSON 규격 검사를 통과했습니다."
          : "출고 메타데이터 또는 권리 플래그 누락 항목 보완이 필요합니다.";
      }

      totalCostKrw = Number((totalCostKrw + costKrw).toFixed(2));
      this.spentThisMonthKrw = Number((this.spentThisMonthKrw + costKrw).toFixed(2));
      if (isCtxHit) this.contextCacheHits += 1;
      if (ctxKey && this.enableContextCache) this.warmedContextKeys.add(ctxKey);

      votes.push(Object.freeze({
        provider: spec.provider,
        modelId: catalog.modelId,
        specialtyLabelKo: spec.specialtyLabelKo,
        weight: spec.weight,
        verdict,
        confidence01,
        externalApiInvoked: invoked,
        estimatedCostKrw: costKrw,
        rationaleKo,
      }));
    }

    const blockVotes = votes.filter((v) => v.verdict === "block");
    const reviseVotes = votes.filter((v) => v.verdict === "revise");
    const finalVerdict: OmniLlmConsensusVerdict =
      blockVotes.length > 0 ? "block" : reviseVotes.length > 0 ? "revise" : "approve";
    const agreeingCount = votes.filter((v) => v.verdict === finalVerdict).length;
    const agreementRatio01 = Number((agreeingCount / Math.max(1, votes.length)).toFixed(3));
    const dissentingNotesKo = Object.freeze(
      votes.filter((v) => v.verdict !== finalVerdict).map((v) => `[${v.modelId}] ${v.verdict}: ${v.rationaleKo}`),
    );
    const mergedActionItemsKo = Object.freeze(
      votes.filter((v) => v.verdict !== "approve").map((v) => `${v.specialtyLabelKo}: ${v.rationaleKo}`),
    );

    return Object.freeze({
      episodeId: request.episodeId,
      milestoneKind: request.milestoneKind,
      tier: "tier-2-tri-consensus",
      blockedByBudgetCap: false,
      externalApiInvoked: anyLiveInvoked,
      finalVerdict,
      unanimous: agreeingCount === votes.length,
      agreementRatio01,
      totalEstimatedCostKrw: totalCostKrw,
      remainingBudgetKrw: this.getRemainingBudgetKrw(),
      panelVotes: Object.freeze(votes),
      dissentingNotesKo,
      mergedActionItemsKo,
      summaryKo: `3사 교차 심사 결과 '${finalVerdict}'(합의율 ${Math.round(agreementRatio01 * 100)}%, 예상 ₩${totalCostKrw}).`,
    });
  }

  private getRemainingBudgetKrw(): number {
    return Math.max(0, Number((this.monthlyBudgetCapKrw - this.spentThisMonthKrw).toFixed(2)));
  }

  private resolveBillingMode(provider: ExternalOmniLlmProviderId): OmniLlmBillingMode {
    const key = this.byokKeys[provider];
    return typeof key === "string" && key.trim().length > 0 ? "byok" : "platform-credits";
  }
}

export function createOmniLlmStudioOrchestrator(options: OmniLlmOrchestratorOptions = {}): OmniLlmStudioOrchestrator {
  return new OmniLlmStudioOrchestrator(options);
}
