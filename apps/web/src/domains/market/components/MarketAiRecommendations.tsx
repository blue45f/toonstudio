import { useId, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";

import {
  CreatorMarketplaceAiRecommendationRequestSchema,
  MARKET_AI_BRIEF_MAX_CHARACTERS,
  MARKET_AI_MAX_CANDIDATES,
  MARKET_AI_MAX_RECOMMENDATIONS,
  type CreatorMarketplaceAiFilters,
} from "@toonstudio/contracts/creator-marketplace-ai-recommendation";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import {
  getAuthSessionRevision, getAuthUserId, listeners as authListeners,
} from "@/domains/auth/public/session/auth-session-state";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  useMarketAiRecommendations,
  type MarketAiErrorCode,
} from "../hooks/use-market-ai-recommendations";

interface FamilyScopeNotice {
  readonly label: string;
  readonly kindLabels: readonly string[];
}

interface Props {
  readonly filters: CreatorMarketplaceAiFilters;
  readonly familyScope?: FamilyScopeNotice | null;
  readonly disabled?: boolean;
}

function subscribeSession(listener: () => void) {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}

function marketAiErrorMessage(
  code: MarketAiErrorCode | null | undefined,
  t: (ko: string, en: string) => string,
): string {
  if (code === "MARKET_AI_NO_CANDIDATES") {
    return t(
      "현재 조건에 맞는 공개 후보가 없어 AI 추천을 만들지 못했어요. 필터를 조금 넓힌 뒤 다시 요청하거나 일반 검색 결과를 이용해 주세요.",
      "No public candidates matched your current filters. Broaden your filters and request again, or continue with normal search results.",
    );
  }
  if (code === "MARKET_AI_LIMIT") {
    return t(
      "AI 추천 요청 한도에 잠시 도달했어요. 잠시 뒤 다시 요청하거나 AI 설정과 일반 검색 결과를 이용해 주세요.",
      "You temporarily reached the AI recommendation limit. Try again shortly, check AI settings, or continue with normal search results.",
    );
  }
  if (code === "MARKET_AI_CATALOG_CHANGED") {
    return t(
      "추천을 만드는 사이 공개 소재 목록이 바뀌었어요. 아래 버튼으로 한 번 더 요청해 최신 후보에서 받아 주세요.",
      "The public catalog changed while preparing recommendations. Press the button again to fetch from the latest candidates.",
    );
  }
  if (code === "MARKET_AI_TIMEOUT") {
    return t(
      "AI 응답 시간이 초과됐어요. 잠시 뒤 버튼으로 다시 요청하거나 일반 검색 결과를 계속 이용해 주세요.",
      "The AI response timed out. Request again shortly with the button, or continue with normal search results.",
    );
  }
  return t(
    "AI 추천을 받지 못했어요. 일반 검색 결과를 계속 이용하거나 설정을 확인한 뒤 버튼으로 다시 요청해 주세요.",
    "AI recommendations were unavailable. Continue with normal search results, or review settings and use the button to request again.",
  );
}

/** 계정의 세대가 바뀌면 설명·동의·응답을 모두 메모리에서 버린다. */
export function MarketAiRecommendations(props: Props) {
  const revision = useSyncExternalStore(subscribeSession, getAuthSessionRevision, () => 0);
  return <MarketAiRecommendationForm key={revision} {...props} sessionRevision={revision} />;
}

function MarketAiRecommendationForm({
  filters,
  familyScope = null,
  disabled = false,
  sessionRevision,
}: Props & { readonly sessionRevision: number }) {
  const t = useBilingual("market.aiRecommendations");
  const id = useId();
  const [brief, setBrief] = useState("");
  const [dataClass, setDataClass] = useState<"public" | "private" | "">("");
  const [confirmationScope, setConfirmationScope] = useState<string | null>(null);
  const blockedByMultiKindFamily = Boolean(familyScope && !filters.kind);
  const effectiveDisabled = disabled || blockedByMultiKindFamily;
  // URL의 정렬·로컬 보관함 조건은 전송하지 않는다. 서버 공개 필터만 명시적으로 고른다.
  const { search, tag, kind, license, publisher, containsAi, engine, commercial, origin } = filters;
  const publicFilters = { search, tag, kind, license, publisher, containsAi, engine, commercial, origin };
  const reviewScope = JSON.stringify({
    brief,
    dataClass,
    filters: publicFilters,
    familyScope: familyScope?.label ?? null,
    disabled: effectiveDisabled,
  });
  const confirmed = confirmationScope === reviewScope;
  // 조건을 되돌려도 이전 동의는 복원하지 않는다.
  if (confirmationScope !== null && !confirmed) setConfirmationScope(null);
  const parsed = CreatorMarketplaceAiRecommendationRequestSchema.safeParse({
    brief, dataClass, filters: publicFilters, transmissionConfirmed: confirmed,
  });
  const loggedIn = getAuthUserId() !== null;
  const { state, request, cancel } = useMarketAiRecommendations(
    parsed.success && !effectiveDisabled && loggedIn ? parsed.data : null, sessionRevision,
  );
  const loading = state?.status === "loading";
  const result = state?.status === "success" ? state.result : undefined;

  return (
    <details className="mt-3 rounded-2xl border border-line bg-card p-4">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
        {t("공개 후보에서 AI 추천받기", "Get AI recommendations from public candidates")}
      </summary>
      <div className="mt-4 space-y-4" aria-busy={loading}>
        <p id={`${id}-scope`} className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
          {t(`현재 공개 조건의 상위 ${MARKET_AI_MAX_CANDIDATES}개(검색 관련도순, 검색어가 없으면 최신순) 안에서 AI가 최대 ${MARKET_AI_MAX_RECOMMENDATIONS}개를 추천해요.`, `AI recommends up to ${MARKET_AI_MAX_RECOMMENDATIONS} from the first ${MARKET_AI_MAX_CANDIDATES} public candidates matching your filters, using search relevance or newest when no search is entered.`)}
        </p>
        {disabled ? (
          <p role="status" className="text-sm text-fg-2 [word-break:keep-all]">
            {t("제외어·받은 소재 숨김을 해제하고 잘못된 검색 조건을 고치면 공개 조건으로 추천받을 수 있어요.", "Remove excluded terms and acquired-material hiding, and correct invalid filters to request recommendations from public conditions.")}
          </p>
        ) : null}
        {blockedByMultiKindFamily && familyScope ? (
          <p role="status" className="text-sm text-fg-2 [word-break:keep-all]">
            {t(
              `“${familyScope.label}” 분류(${familyScope.kindLabels.join(" · ")})는 여러 종류를 함께 보여줘요. 세부 종류를 하나 고르거나 분류를 해제하면 공개 조건으로 AI 추천을 받을 수 있어요.`,
              `The “${familyScope.label}” family combines multiple kinds (${familyScope.kindLabels.join(", ")}). Pick one subcategory or clear the family filter to request AI recommendations.`,
            )}
          </p>
        ) : null}
        {!loggedIn ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-fg-2 [word-break:keep-all]">{t("AI 추천은 로그인 후 요청할 수 있어요.", "Sign in to request AI recommendations.")}</p>
            <button
              type="button"
              onClick={() => requestAuthModalOpen({
                reason: "protected-action",
                source: "market-ai-recommendations",
                mode: "login",
              })}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
            >
              {t("로그인하고 이용하기", "Sign in to continue")}
            </button>
          </div>
        ) : null}
        <div className="space-y-2">
          <label htmlFor={`${id}-brief`} className="block text-sm font-medium text-fg">
            {t("이번 추천에 보낼 제작 설명", "Creative brief for this request")}
          </label>
          <textarea id={`${id}-brief`} value={brief} maxLength={MARKET_AI_BRIEF_MAX_CHARACTERS}
            onChange={(event) => setBrief(event.target.value)} rows={3} autoComplete="off"
            aria-describedby={`${id}-scope ${id}-privacy ${id}-length`}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
          <p id={`${id}-length`} className="text-xs text-fg-2">{brief.length} / {MARKET_AI_BRIEF_MAX_CHARACTERS}</p>
          <p id={`${id}-privacy`} className="text-xs leading-relaxed text-fg-2">
            {t("여기에 직접 적은 설명만 보내요. 저장 원고나 보관함을 읽지 않아요. 개인정보·민감정보는 넣지 마세요.", "Only the brief you type here is sent. Saved manuscripts and your library are not read. Do not include personal or sensitive information.")}
          </p>
        </div>
        <div className="space-y-2">
          <label htmlFor={`${id}-class`} className="block text-sm font-medium text-fg">
            {t("전송할 설명의 공개 범위", "Disclosure of the brief being sent")}
          </label>
          <select id={`${id}-class`} value={dataClass}
            onChange={(event) => { const value = event.target.value; setDataClass(value === "public" || value === "private" ? value : ""); }}
            className="min-h-11 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <option value="">{t("직접 선택해 주세요", "Choose explicitly")}</option>
            <option value="public">{t("공개된 내용", "Public content")}</option>
            <option value="private">{t("비공개 창작 구상 (개인정보·민감정보 제외)", "Private creative idea (no personal or sensitive information)")}</option>
          </select>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm leading-relaxed text-fg-2">
          <input type="checkbox" checked={confirmed} className="size-5 shrink-0"
            onChange={(event) => setConfirmationScope(event.target.checked ? reviewScope : null)} />
          {t("직접 입력한 설명과 공개 후보의 ID·이름·종류·태그를 ToonStudio 관리형 AI 제공자에게 보내는 데 동의해요.", "I agree to send my typed brief and the public candidates' IDs, names, kinds, and tags to ToonStudio's managed AI providers.")}
        </label>
        <p className="flex flex-wrap items-center gap-x-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
          <span>{t("사용자 크레딧 상한은 0이에요. 기존 ToonStudio AI 운영 한도와 제공자 정책 안에서 요청해요.", "The user-credit limit is 0. Requests follow existing ToonStudio AI operating limits and provider policies.")}</span>
          <Link
            to="/settings/ai"
            className="inline-flex min-h-11 items-center rounded-lg px-1 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t("AI 설정 확인", "Review AI settings")}
          </Link>
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11" })}
            disabled={effectiveDisabled || !loggedIn || !parsed.success || loading} onClick={() => { void request(); }}>
            {loading ? t("추천을 요청하고 있어요", "Requesting recommendations") : t("ToonStudio AI로 추천받기", "Get recommendations with ToonStudio AI")}
          </button>
          {loading ? <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })} onClick={cancel}>
            {t("요청 취소", "Cancel request")}
          </button> : null}
        </div>
        {state?.status === "error" ? (
          <p role="alert" data-ai-error-code={state.errorCode ?? undefined} className="text-sm text-fg-2 [word-break:keep-all]">
            {marketAiErrorMessage(state.errorCode, t)}
          </p>
        ) : null}
        <div role="status" aria-live="polite" className="text-sm text-fg-2">
          {loading ? t("공개 후보를 확인하고 AI 응답을 기다리고 있어요.", "Checking public candidates and waiting for AI.") : null}
          {state?.status === "cancelled" ? t("응답 기다리기를 취소했어요. 일반 검색 결과를 계속 이용할 수 있어요.", "Stopped waiting for this response. Normal search results remain available.") : null}
          {result ? t(`공개 후보 ${result.candidateCount}개 중 ${result.items.length}개를 추천했어요.`, `Recommended ${result.items.length} from ${result.candidateCount} public candidates.`) : null}
        </div>
        {result ? <section aria-label={t("AI 추천 결과", "AI recommendations")} className="space-y-3">
          <ul className="space-y-3">{result.items.map((item) => <li key={item.id} className="rounded-xl border border-line p-3">
            <Link to={`/market/resource/${encodeURIComponent(item.id)}`} className="block min-h-11 content-center break-words py-2 font-medium text-fg underline underline-offset-4">{item.name}</Link>
            <p className="mt-1 text-sm text-fg-2">{item.reason}</p>
          </li>)}</ul>
          <p className="text-xs text-fg-2">{t("추천 사유는 AI가 작성했어요. 사용 권리와 지원 형식은 각 소재 상세에서 확인해 주세요.", "Recommendation reasons are written by AI. Check usage rights and supported formats on each material's detail page.")}</p>
        </section> : null}
      </div>
    </details>
  );
}
