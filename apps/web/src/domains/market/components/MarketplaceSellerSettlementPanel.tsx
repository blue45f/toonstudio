import { useCallback, useEffect, useState } from "react";

import {
  cancelMarketplaceSettlementRequest,
  fetchMarketplaceSettlementSummary,
  fetchMyMarketplaceSettlements,
  formatSettlementKrw,
  requestMarketplaceSettlement,
  settlementStatusTone,
  type MarketplaceSettlement,
  type MarketplaceSettlementSummary,
} from "@/platform/marketplace-settlement-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

function totalFor(
  summary: MarketplaceSettlementSummary,
  statuses: readonly string[],
): { count: number; netAmountKrw: number } {
  return summary.totalsByStatus
    .filter((row) => statuses.includes(row.status))
    .reduce(
      (acc, row) => ({
        count: acc.count + row.count,
        netAmountKrw: acc.netAmountKrw + row.netAmountKrw,
      }),
      { count: 0, netAmountKrw: 0 },
    );
}

/** 판매자 정산 패널: 월별 정산 요약·목록·정산 요청/취소. */
export function MarketplaceSellerSettlementPanel({
  enabled = true,
}: {
  readonly enabled?: boolean;
}) {
  const bt = useBilingual("MarketplaceSellerSettlementPanel");
  const [summary, setSummary] = useState<MarketplaceSettlementSummary | null>(null);
  const [settlements, setSettlements] = useState<readonly MarketplaceSettlement[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextSummary, nextList] = await Promise.all([
        fetchMarketplaceSettlementSummary(),
        fetchMyMarketplaceSettlements(),
      ]);
      setSummary(nextSummary);
      setSettlements(nextList.items);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : bt("정산 내역을 불러오지 못했어요.", "Could not load settlement records."),
      );
    } finally {
      setLoading(false);
    }
  }, [bt]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  const request = async (id: string) => {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      await requestMarketplaceSettlement(id);
      setMessage(bt("정산을 요청했어요. 관리자 승인 뒤 지급이 진행돼요.", "Settlement requested. Payment proceeds after admin approval."));
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : bt("정산 요청에 실패했어요.", "Settlement request failed."),
      );
    } finally {
      setBusyId(null);
    }
  };

  const cancelRequest = async (id: string) => {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      await cancelMarketplaceSettlementRequest(id);
      setMessage(bt("정산 요청을 취소했어요.", "Settlement request cancelled."));
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : bt("요청 취소에 실패했어요.", "Could not cancel the request."),
      );
    } finally {
      setBusyId(null);
    }
  };

  if (!enabled) return null;

  const pending = summary ? totalFor(summary, ["pending"]) : null;
  const inProgress = summary ? totalFor(summary, ["requested", "approved"]) : null;
  const paid = summary ? totalFor(summary, ["paid"]) : null;
  const held = summary ? totalFor(summary, ["on_hold"]) : null;

  return (
    <section
      aria-labelledby="seller-settlement-title"
      className="rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-6"
    >
      <p className="text-xs font-bold text-accent">
        {bt("정산 요약", "Settlement")}
      </p>
      <h2 id="seller-settlement-title" className="mt-2 text-2xl font-bold tracking-tight text-fg">
        {bt("판매자 정산", "Seller settlement")}
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
        {bt(
          "카드·토스 결제로 팔린 마켓 소재의 판매액을 월별로 집계해 플랫폼 수수료 20%를 뺀 금액을 정산해요. 사업자 등록 전이라 실제 송금은 하지 않고 장부로만 정산하며, 지급 완료는 관리자가 지급 참조를 남긴 기록이에요.",
          "Monthly sales of market assets paid by card or Toss are settled after a 20% platform fee. Before business registration there is no real transfer; settlement is ledger-only, and a completed payout is the admin's recorded payout reference.",
        )}
      </p>

      {message ? (
        <p role="status" className="mt-4 rounded-xl border border-success/30 bg-success-soft/15 px-3 py-2 text-xs font-bold text-success">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 rounded-xl border border-bad/35 bg-bad-soft/15 px-3 py-2 text-xs font-bold text-bad">
          {error}
        </p>
      ) : null}

      {loading && !summary ? (
        <p className="mt-4 text-sm text-fg-3">{bt("정산 내역을 불러오는 중…", "Loading settlement records…")}</p>
      ) : null}

      {summary ? (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {([
              [bt("대기", "Pending"), pending],
              [bt("진행 중", "In progress"), inProgress],
              [bt("지급 완료", "Paid"), paid],
              [bt("보류", "On hold"), held],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-line bg-panel p-3">
                <p className="text-xs text-fg-3">{label}</p>
                <b className="mt-1 block text-lg text-fg">
                  {value ? formatSettlementKrw(value.netAmountKrw) : "—"}
                </b>
                <span className="text-xs text-fg-3">
                  {value ? bt(`${value.count}건`, `${value.count} settlements`) : ""}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-bold text-fg-2">
                {bt("이번 달 판매 (정산 전)", "This month's sales (before settlement)")}
              </p>
              <b className="mt-1 block text-lg text-fg">
                {formatSettlementKrw(summary.currentMonth.netAmountKrw)}
              </b>
              <span className="text-xs text-fg-3">
                {bt(
                  `${summary.currentMonth.period} · ${summary.currentMonth.orderCount}건 · 판매액 ${formatSettlementKrw(summary.currentMonth.grossAmountKrw)} · 수수료 ${formatSettlementKrw(summary.currentMonth.platformFeeKrw)}`,
                  `${summary.currentMonth.period} · ${summary.currentMonth.orderCount} orders · gross ${formatSettlementKrw(summary.currentMonth.grossAmountKrw)} · fee ${formatSettlementKrw(summary.currentMonth.platformFeeKrw)}`,
                )}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-panel p-3">
              <p className="text-xs font-bold text-fg-2">
                {bt("정산 대기 중인 달", "Months awaiting settlement")}
              </p>
              {summary.awaitingSettlement.length === 0 ? (
                <span className="mt-1 block text-sm text-fg-3">
                  {bt("없어요. 관리자가 월 정산을 만들면 여기에 표시돼요.", "None. Months appear here once the admin creates the monthly settlement.")}
                </span>
              ) : (
                <ul className="mt-1 space-y-1">
                  {summary.awaitingSettlement.map((row) => (
                    <li key={row.period} className="text-sm text-fg">
                      {row.period} · {formatSettlementKrw(row.netAmountKrw)}
                      <span className="text-xs text-fg-3"> ({row.orderCount}건)</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}

      <div className="mt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">{bt("월별 정산 내역", "Monthly settlements")}</h3>
          <button type="button" onClick={() => void refresh()} disabled={loading} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}>
            {bt("새로고침", "Refresh")}
          </button>
        </div>
        {settlements.length === 0 && summary ? (
          <p className="mt-3 rounded-xl border border-line bg-panel px-3 py-4 text-center text-sm text-fg-3">
            {bt("아직 생성된 월 정산이 없어요. 판매가 있는 달은 관리자가 월 정산을 만들면 표시돼요.", "No monthly settlement yet. Months with sales appear once the admin creates them.")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {settlements.map((row) => (
              <li key={row.id} className="rounded-2xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-sm text-fg">
                    {row.period} · {formatSettlementKrw(row.netAmountKrw)}
                  </b>
                  <span className={cn("rounded-full border px-3 py-1 text-xs font-bold", settlementStatusTone(row.status))}>
                    {row.statusLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-fg-3">
                  {bt(
                    `판매액 ${formatSettlementKrw(row.grossAmountKrw)} · 수수료 ${formatSettlementKrw(row.platformFeeKrw)} · ${row.orderCount}건`,
                    `Gross ${formatSettlementKrw(row.grossAmountKrw)} · fee ${formatSettlementKrw(row.platformFeeKrw)} · ${row.orderCount} orders`,
                  )}
                </p>
                {row.status === "on_hold" && row.holdReason ? (
                  <p className="mt-1 text-xs font-bold text-bad">
                    {bt(`보류 사유: ${row.holdReason}`, `On hold: ${row.holdReason}`)}
                  </p>
                ) : null}
                {row.status === "paid" && row.payoutReference ? (
                  <p className="mt-1 text-xs text-fg-3">
                    {bt(`지급 참조: ${row.payoutReference}`, `Payout reference: ${row.payoutReference}`)}
                  </p>
                ) : null}
                {row.adminNote ? (
                  <p className="mt-1 text-xs text-fg-3">
                    {bt(`관리자 메모: ${row.adminNote}`, `Admin note: ${row.adminNote}`)}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {row.status === "pending" ? (
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void request(row.id)}
                      className={buttonClass({ size: "sm", className: "min-h-11" })}
                    >
                      {bt("정산 요청", "Request settlement")}
                    </button>
                  ) : null}
                  {row.status === "requested" ? (
                    <button
                      type="button"
                      disabled={busyId === row.id}
                      onClick={() => void cancelRequest(row.id)}
                      className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                    >
                      {bt("요청 취소", "Cancel request")}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
