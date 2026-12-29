import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";


import { api, getApiErrorMessage } from "../../../platform/http/web-api";
import { useBilingual } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminOperationsPulseBar } from "./AdminOperationsPulseBar";

import type { SupportAdminAiStatus } from "@toonstudio/contracts/customer-support";

type AiState = "running" | "limit" | "missing_key" | "disabled";

const STATE_COLOR: Record<AiState, string> = {
  running: "var(--color-good)",
  limit: "var(--color-bad)",
  missing_key: "var(--color-warn)",
  disabled: "var(--color-warn)",
};

function isUsage(value: unknown): value is { requests: number; requestsLimit: number; tokens: number; tokensLimit: number } {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.requests === "number"
    && typeof candidate.requestsLimit === "number"
    && typeof candidate.tokens === "number"
    && typeof candidate.tokensLimit === "number"
  );
}

/** 서버 응답 형태를 확인한다. 형태가 다르면 오류 상태로 보여주고 화면을 깨뜨리지 않는다. */
function isSupportAdminAiStatus(value: unknown): value is SupportAdminAiStatus {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SupportAdminAiStatus>;
  const premium = candidate.premium;
  const freeChat = candidate.freeChat;
  return (
    typeof premium === "object" && premium !== null
    && typeof premium.available === "boolean"
    && (premium.reason === "configured" || premium.reason === "missing_key" || premium.reason === "disabled")
    && typeof premium.model === "string"
    && isUsage(premium.daily)
    && isUsage(premium.monthly)
    && typeof freeChat === "object" && freeChat !== null
    && typeof freeChat.activeCloudCount === "number"
    && typeof freeChat.configuredCloudCount === "number"
    && typeof freeChat.blockedCloudCount === "number"
    && typeof freeChat.localFallbackReady === "boolean"
    && typeof candidate.freeFallbackEnabled === "boolean"
  );
}

function usageRatio(used: number, limit: number): number {
  if (limit <= 0) return 1;
  return Math.min(1, Math.max(0, used / limit));
}

function barColor(ratio: number): string {
  if (ratio >= 1) return "var(--color-bad)";
  if (ratio >= 0.8) return "var(--color-warn)";
  return "var(--color-good)";
}

function formatCount(value: number): string {
  return value.toLocaleString("ko-KR");
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const ratio = usageRatio(used, limit);
  const percent = Math.round(ratio * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-fg">{label}</span>
        <span className="text-xs text-fg-2">
          {formatCount(used)} / {formatCount(limit)} · {percent}%
        </span>
      </div>
      <div
        className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full border border-line bg-panel"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} 사용량`}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${percent}%`, backgroundColor: barColor(ratio) }}
        />
      </div>
    </div>
  );
}

/** 관리자 1:1 상담 화면 상단의 AI 문의 응대 상태 카드. */
export function AdminSupportAiStatus() {
  const t = useBilingual("AdminSupportAiStatus");
  const [snapshot, setSnapshot] = useState<SupportAdminAiStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const result = await api.get<SupportAdminAiStatus>("/admin/support/ai-status", { signal, retry: 0 });
      if (!isSupportAdminAiStatus(result)) throw new Error("invalid ai status");
      setSnapshot(result);
    } catch (cause) {
      if (signal?.aborted) return;
      setError(await getApiErrorMessage(cause, t("AI 문의 응대 상태를 불러오지 못했습니다.", "Could not load the AI support status.")));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const state: AiState | null = snapshot
    ? snapshot.premium.available
      ? snapshot.premium.daily.requests >= snapshot.premium.daily.requestsLimit
        || snapshot.premium.daily.tokens >= snapshot.premium.daily.tokensLimit
        || snapshot.premium.monthly.requests >= snapshot.premium.monthly.requestsLimit
        || snapshot.premium.monthly.tokens >= snapshot.premium.monthly.tokensLimit
        ? "limit"
        : "running"
      : snapshot.premium.reason === "missing_key" ? "missing_key" : "disabled"
    : null;

  const stateLabel = state === "running"
    ? t("AI 상담 운영 중", "AI support running")
    : state === "limit"
      ? t("한도 도달 — 무료 안내로 답변 중", "Limit reached — answering with free guidance")
      : state === "missing_key"
        ? t("프리미엄 AI 꺼짐 — 키 없음", "Premium AI off — no key")
        : state === "disabled"
          ? t("프리미엄 AI 꺼짐 — 운영자 설정", "Premium AI off — operator setting")
          : "";

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel p-4" aria-labelledby="admin-support-ai-status-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="admin-support-ai-status-title" className="font-bold text-fg">{t("AI 문의 응대 상태", "AI support status")}</h3>
          {loading && <p role="status" className="mt-1 text-sm text-fg-2">{t("상태를 불러오는 중입니다.", "Loading status.")}</p>}
          {!loading && state && (
            <p className="mt-1 flex items-center gap-2 text-sm font-semibold text-fg">
              <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: STATE_COLOR[state] }} />
              {stateLabel}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg disabled:opacity-60"
        >
          <RefreshCw size={16} aria-hidden="true" />
          {t("상태 새로고침", "Refresh status")}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}{" "}
          <button type="button" onClick={() => void load()} className="inline-flex min-h-11 min-w-11 items-center justify-center px-2 font-semibold underline underline-offset-4">
            {t("다시 시도", "Retry")}
          </button>
        </p>
      )}

      {!loading && !error && snapshot && (
        <>
          <AdminOperationsPulseBar
            title={t("AI 상담 공급자 가용성 분포", "AI support provider availability mix")}
            alertActive={state !== "running" || snapshot.freeChat.blockedCloudCount > 0}
            segments={[
              { id: "active", label: t("활성 클라우드", "Active cloud"), count: snapshot.freeChat.activeCloudCount, tone: "good" },
              { id: "fallback", label: t("로컬 폴백", "Local fallback"), count: snapshot.freeChat.localFallbackReady ? 1 : 0, tone: "warn" },
              { id: "blocked", label: t("차단 공급자", "Blocked"), count: snapshot.freeChat.blockedCloudCount, tone: "bad" },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <UsageBar label={t("오늘 요청", "Requests today")} used={snapshot.premium.daily.requests} limit={snapshot.premium.daily.requestsLimit} />
            <UsageBar label={t("이번 달 요청", "Requests this month")} used={snapshot.premium.monthly.requests} limit={snapshot.premium.monthly.requestsLimit} />
            <UsageBar label={t("오늘 토큰", "Tokens today")} used={snapshot.premium.daily.tokens} limit={snapshot.premium.daily.tokensLimit} />
            <UsageBar label={t("이번 달 토큰", "Tokens this month")} used={snapshot.premium.monthly.tokens} limit={snapshot.premium.monthly.tokensLimit} />
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex justify-between gap-2">
              <dt className="text-fg-2">{t("프리미엄 모델", "Premium model")}</dt>
              <dd className="font-semibold text-fg">{snapshot.premium.model}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-fg-2">{t("무료 AI 채팅", "Free AI chat")}</dt>
              <dd className="font-semibold text-fg">
                {t("활성 공급자 ", "Active providers ")}{snapshot.freeChat.activeCloudCount}
                {t("개 / 설정 ", " / configured ")}{snapshot.freeChat.configuredCloudCount}{t("개", "")}
                {snapshot.freeChat.localFallbackReady ? t(" · 로컬 안내 준비됨", " · local guidance ready") : ""}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-fg-2">{t("무료 안내 대체 답변", "Free guidance fallback")}</dt>
              <dd className="font-semibold text-fg">
                {snapshot.freeFallbackEnabled ? t("켜짐", "On") : t("꺼짐", "Off")}
              </dd>
            </div>
          </dl>
          {state === "missing_key" && (
            <p className="text-sm leading-6 text-fg-2">
              {t(
                "프리미엄 AI를 다시 켜려면 운영 서버의 Anthropic API 키 설정과 크레딧 잔액을 확인하세요. 지금은 무료 안내로 답변하고 있습니다.",
                "To turn premium AI back on, verify the server's Anthropic API key configuration and credit balance. Free guidance is answering meanwhile.",
              )}
            </p>
          )}
          {state === "disabled" && (
            <p className="text-sm leading-6 text-fg-2">
              {t(
                "운영 설정에서 프리미엄 AI가 꺼져 있습니다. 고객지원 AI 활성화 설정을 확인해 주세요. 지금은 무료 안내로 답변하고 있습니다.",
                "Premium AI is turned off in operational settings. Check the customer support AI toggle. Free guidance is answering meanwhile.",
              )}
            </p>
          )}
          {state === "limit" && (
            <p className="text-sm leading-6 text-fg-2">
              {t(
                "오늘 또는 이번 달 AI 상담 한도에 도달했습니다. 지금은 무료 안내로 답변하고 있습니다. 한도를 높이려면 프리미엄 상한 환경변수를 조정하세요.",
                "The daily or monthly AI support limit has been reached. Free guidance is answering meanwhile. Adjust the premium limit environment variables to raise the limit.",
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
