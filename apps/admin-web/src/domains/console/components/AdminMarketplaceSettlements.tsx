import { AlertTriangle, CalendarPlus, Eye, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { adminButtonClass, formatDate, type AdminApiError } from "../../../platform/http/admin-console-client";
import { useAdminMutationEpoch } from "../../../platform/http/admin-gate-state";
import {
  approveAdminMarketplaceSettlement,
  formatSettlementKrw,
  generateAdminMarketplaceSettlements,
  getAdminMarketplaceSettlementDetail,
  getPreviousKstSettlementPeriod,
  holdAdminMarketplaceSettlement,
  isReturnedSettlement,
  isValidSettlementPeriod,
  listAdminMarketplaceSettlements,
  payAdminMarketplaceSettlement,
  releaseAdminMarketplaceSettlement,
  returnAdminMarketplaceSettlement,
  type AdminMarketplaceSettlement,
  type AdminMarketplaceSettlementDetail,
  type AdminMarketplaceSettlementStatus,
} from "../../../platform/http/admin-marketplace-settlement-api";
import { cn } from "../../../shared/lib/utils";

import { AdminCard, AdminDialog, AdminEmptyState, AdminSpinner, AdminTableWrap, StatusBadge, adminInputClass } from "./admin-ui";

type SettlementFilter = "all" | AdminMarketplaceSettlementStatus | "returned";
type SettlementActionKind = "approve" | "pay" | "return" | "hold" | "release";

const FILTER_OPTIONS: readonly [SettlementFilter, string][] = [
  ["all", "전체"], ["pending", "대기"], ["requested", "요청됨"], ["approved", "승인됨"],
  ["paid", "지급 완료"], ["returned", "반려됨"], ["on_hold", "보류"],
];

const STATUS_LABELS: Readonly<Record<AdminMarketplaceSettlementStatus, string>> = {
  pending: "대기", requested: "요청됨", approved: "승인됨", paid: "지급 완료", on_hold: "보류",
};

const ACTION_META: Readonly<Record<SettlementActionKind, {
  readonly title: string; readonly description: string; readonly confirmLabel: string;
  readonly variant: "accent" | "danger"; readonly requireNote: boolean;
  readonly noteLabel: string; readonly notePlaceholder: string;
}>> = {
  approve: {
    title: "정산 승인", description: "요청된 정산 금액과 주문 내역을 확인한 뒤 승인 상태로 전환해요.",
    confirmLabel: "승인 확정", variant: "accent", requireNote: false, noteLabel: "관리자 메모 (선택)", notePlaceholder: "검토 메모를 남길 수 있어요.",
  },
  pay: {
    title: "장부 지급 완료 기록", description: "실결제가 아니라 장부 지급 기록이에요. 실제 송금은 별도 절차로 진행해 주세요.",
    confirmLabel: "지급 완료 기록", variant: "accent", requireNote: false, noteLabel: "관리자 메모 (선택)", notePlaceholder: "지급 확인 메모를 남길 수 있어요.",
  },
  return: {
    title: "정산 반려", description: "정산을 대기 상태로 되돌리고 판매자에게 보완 사유를 남겨요.",
    confirmLabel: "반려 확정", variant: "danger", requireNote: true, noteLabel: "반려 사유 (필수)", notePlaceholder: "환불 확인 필요, 계좌 보완 등 사유를 입력해 주세요.",
  },
  hold: {
    title: "정산 보류", description: "분쟁·환불 검토가 끝날 때까지 정산 진행을 일시 보류해요.",
    confirmLabel: "보류 확정", variant: "danger", requireNote: true, noteLabel: "보류 사유 (필수)", notePlaceholder: "환불 변동 검토 등 보류 사유를 입력해 주세요.",
  },
  release: {
    title: "정산 보류 해제", description: "보류를 풀고 보류 이전 상태로 정산을 되돌려요.",
    confirmLabel: "보류 해제", variant: "accent", requireNote: false, noteLabel: "해제 메모 (선택)", notePlaceholder: "검토 완료 내용을 남길 수 있어요.",
  },
};

const shortSeller = (id: string) => (id.length > 14 ? `${id.slice(0, 12)}…` : id);
const messageOf = (err: unknown, fallback: string) =>
  err instanceof Error && err.message.trim() ? err.message.trim() : fallback;

export function AdminMarketplaceSettlements({ uid }: { readonly uid: string }) {
  const [periodInput, setPeriodInput] = useState(() => getPreviousKstSettlementPeriod());
  const [sellerFilter, setSellerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<SettlementFilter>("all");
  const [items, setItems] = useState<readonly AdminMarketplaceSettlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [refundFlagById, setRefundFlagById] = useState<Readonly<Record<string, boolean>>>({});
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<AdminMarketplaceSettlementDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{ readonly kind: SettlementActionKind; readonly settlement: AdminMarketplaceSettlement } | null>(null);
  const [actionNote, setActionNote] = useState("");
  const [payoutReference, setPayoutReference] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const { canWrite, epoch } = useAdminMutationEpoch(uid);
  useEffect(() => {
    setPendingAction(null); setActionNote(""); setPayoutReference(""); setActionError(null); setActionBusy(false); setGenerating(false); setStatusNotice(null);
  }, [canWrite, uid]);
  const loadSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  const loadList = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    const serverStatus: AdminMarketplaceSettlementStatus | undefined =
      statusFilter === "all" ? undefined : statusFilter === "returned" ? "pending" : statusFilter;
    try {
      const response = await listAdminMarketplaceSettlements(uid, {
        status: serverStatus,
        sellerId: sellerFilter.trim() || undefined,
      });
      if (loadSeqRef.current === seq) setItems(Array.isArray(response.items) ? response.items : []);
    } catch (caught) {
      if (loadSeqRef.current === seq) setError(messageOf(caught as AdminApiError, "마켓 정산 목록을 불러오지 못했어요."));
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }, [sellerFilter, statusFilter, uid]);

  useEffect(() => { void loadList(); }, [loadList]);

  const loadDetail = useCallback(async (settlementId: string) => {
    const seq = ++detailSeqRef.current;
    setDetailTargetId(settlementId);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const detail = await getAdminMarketplaceSettlementDetail(uid, settlementId);
      if (detailSeqRef.current !== seq) return;
      setDetailData(detail);
      setRefundFlagById((prev) => ({ ...prev, [settlementId]: detail.refundDetected }));
    } catch (caught) {
      if (detailSeqRef.current === seq) setDetailError(messageOf(caught as AdminApiError, "정산 상세 내역을 불러오지 못했어요."));
    } finally {
      if (detailSeqRef.current === seq) setDetailLoading(false);
    }
  }, [uid]);

  const visibleItems = useMemo(
    () => (statusFilter === "returned" ? items.filter(isReturnedSettlement) : items),
    [items, statusFilter],
  );

  const handleGenerate = async () => {
    const authority = epoch.current;
    if (!authority) return;
    const period = periodInput.trim();
    if (!isValidSettlementPeriod(period)) {
      setError("정산 기간은 YYYY-MM 형식으로 입력해 주세요.");
      return;
    }
    setGenerating(true);
    setError(null);
    setStatusNotice(null);
    try {
      const result = await generateAdminMarketplaceSettlements(uid, period);
      if (epoch.current !== authority) return;
      setStatusNotice(
        result.created.length === 0 && result.skipped.length === 0
          ? `${result.period} 기간에 새로 정산할 매출이 없어요.`
          : `${result.period} 월 정산 생성 완료: 신규 ${result.created.length}건, 기존 건너뜀 ${result.skipped.length}건.`,
      );
      await loadList();
    } catch (caught) {
      if (epoch.current === authority) setError(messageOf(caught as AdminApiError, "월 정산을 생성하지 못했어요."));
    } finally {
      if (epoch.current === authority) setGenerating(false);
    }
  };

  const openActionModal = (kind: SettlementActionKind, settlement: AdminMarketplaceSettlement) => {
    if (!canWrite) return;
    setPendingAction({ kind, settlement });
    setActionNote("");
    setPayoutReference(settlement.payoutReference || "");
    setActionError(null);
  };

  const submitAction = async () => {
    const authority = epoch.current;
    if (!authority || !pendingAction) return;
    const { kind, settlement } = pendingAction;
    const trimmed = actionNote.trim();
    if (ACTION_META[kind].requireNote && !trimmed) {
      setActionError(kind === "hold" ? "보류 사유를 입력해 주세요." : "반려 사유를 입력해 주세요.");
      return;
    }
    setActionBusy(true);
    setActionError(null);
    setStatusNotice(null);
    try {
      if (kind === "approve") {
        await approveAdminMarketplaceSettlement(uid, settlement.id, { note: trimmed });
        if (epoch.current !== authority) return;
        setStatusNotice(`${settlement.period} 정산을 승인했어요.`);
      } else if (kind === "pay") {
        const res = await payAdminMarketplaceSettlement(uid, settlement.id, { payoutReference: payoutReference.trim(), note: trimmed });
        if (epoch.current !== authority) return;
        setStatusNotice(`${settlement.period} 정산을 지급 완료로 기록했어요.${res.paymentNote ? ` ${res.paymentNote}` : ""}`);
      } else if (kind === "return") {
        await returnAdminMarketplaceSettlement(uid, settlement.id, { note: trimmed });
        if (epoch.current !== authority) return;
        setStatusNotice(`${settlement.period} 정산을 반려해 대기 상태로 되돌렸어요.`);
      } else if (kind === "hold") {
        await holdAdminMarketplaceSettlement(uid, settlement.id, { reason: trimmed });
        if (epoch.current !== authority) return;
        setStatusNotice(`${settlement.period} 정산을 보류 처리했어요.`);
      } else {
        const res = await releaseAdminMarketplaceSettlement(uid, settlement.id, { note: trimmed });
        if (epoch.current !== authority) return;
        setStatusNotice(`${settlement.period} 정산 보류를 해제했어요 (${STATUS_LABELS[res.settlement.status]}).`);
      }
      setPendingAction(null);
      await loadList();
      if (epoch.current === authority && detailTargetId === settlement.id) await loadDetail(settlement.id);
    } catch (caught) {
      if (epoch.current === authority) setActionError(messageOf(caught as AdminApiError, "정산 상태를 변경하지 못했어요."));
    } finally {
      if (epoch.current === authority) setActionBusy(false);
    }
  };

  const closeDetail = () => {
    detailSeqRef.current += 1;
    setDetailTargetId(null);
    setDetailData(null);
    setDetailError(null);
    setDetailLoading(false);
  };

  const renderRowActions = (row: AdminMarketplaceSettlement, includeDetail = true) => (
    <div className="flex flex-wrap gap-1.5">
      {includeDetail ? (
        <button type="button" onClick={() => void loadDetail(row.id)} className={adminButtonClass("ghost")}>
          <Eye size={14} aria-hidden="true" /> 상세 보기
        </button>
      ) : null}
      {canWrite && row.status === "requested" ? <button type="button" onClick={() => openActionModal("approve", row)} className={adminButtonClass("accent")}>승인</button> : null}
      {canWrite && row.status === "approved" ? <button type="button" onClick={() => openActionModal("pay", row)} className={adminButtonClass("accent")}>지급 완료</button> : null}
      {canWrite && (row.status === "requested" || row.status === "approved") ? <button type="button" onClick={() => openActionModal("return", row)} className={adminButtonClass("danger")}>반려</button> : null}
      {canWrite && (row.status === "pending" || row.status === "requested" || row.status === "approved") ? <button type="button" onClick={() => openActionModal("hold", row)} className={adminButtonClass("danger")}>보류</button> : null}
      {canWrite && row.status === "on_hold" ? <button type="button" onClick={() => openActionModal("release", row)} className={adminButtonClass("accent")}>보류 해제</button> : null}
    </div>
  );

  return (
    <AdminCard className="[word-break:keep-all]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.12em] text-accent">MARKETPLACE SETTLEMENTS</p>
          <h2 className="mt-1 text-lg font-bold text-fg">마켓 판매자 정산</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-fg-3">
            마감된 월 매출을 판매자별로 집계하고 승인·반려·보류·장부 지급 기록을 관리해요.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {canWrite && <>
          <label className="flex flex-col gap-1 text-xs font-semibold text-fg">
            정산 기간 (YYYY-MM)
            <input type="text" inputMode="numeric" value={periodInput} onChange={(e) => setPeriodInput(e.target.value)} placeholder="2026-11" className="min-h-11 w-36 rounded-lg border border-line bg-panel px-3 text-sm tabular-nums text-fg outline-none focus:border-accent/60" />
          </label>
          <button type="button" disabled={generating} onClick={() => void handleGenerate()} className={adminButtonClass("accent")}>
            <CalendarPlus size={14} aria-hidden="true" /> {generating ? "생성 중…" : "월 정산 생성"}
          </button></>}
          <button type="button" disabled={loading} onClick={() => void loadList()} className={adminButtonClass("ghost")}>
            <RefreshCw size={14} aria-hidden="true" /> 새로고침
          </button>
        </div>
      </div>

      {!canWrite && <p role="status" className="mt-4 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">읽기 전용: 판매자 정산 내역은 조회할 수 있으며 월 정산 생성과 상태 변경은 관리자만 할 수 있어요.</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="정산 상태 필터">
          {FILTER_OPTIONS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={statusFilter === value}
              onClick={() => setStatusFilter(value)}
              className={cn(
                "min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors",
                statusFilter === value ? "border-accent/60 bg-accent-soft text-accent" : "border-line bg-panel text-fg-3 hover:text-fg",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <input type="search" aria-label="판매자 ID 검색" placeholder="판매자 ID로 필터…" value={sellerFilter} onChange={(e) => setSellerFilter(e.target.value)} className="min-h-11 w-56 rounded-lg border border-line bg-panel px-3 text-xs text-fg outline-none focus:border-accent/60" />
      </div>

      {statusNotice ? <p role="status" className="mt-4 rounded-xl border border-good/35 bg-good/10 px-4 py-2.5 text-xs font-medium text-fg">{statusNotice}</p> : null}
      {error ? <p role="alert" className="mt-4 rounded-xl border border-bad/40 bg-bad/10 px-4 py-2.5 text-xs font-medium text-bad">{error}</p> : null}

      <div className="mt-4">
        {loading ? <AdminSpinner /> : visibleItems.length === 0 ? (
          <AdminEmptyState title="조회된 판매자 정산 내역이 없어요" description="마감된 월을 선택해 월 정산을 생성하거나 상태 필터를 바꿔 확인해 주세요." />
        ) : (
          <AdminTableWrap>
            <table className="w-full min-w-[840px] text-sm">
              <thead className="bg-raised/50 text-left text-xs text-fg-3">
                <tr>
                  <th scope="col" className="px-3.5 py-2.5 font-medium">판매자 · 기간</th>
                  <th scope="col" className="px-3.5 py-2.5 font-medium">총매출 / 수수료 / 정산액</th>
                  <th scope="col" className="px-3.5 py-2.5 font-medium">상태</th>
                  <th scope="col" className="px-3.5 py-2.5 font-medium">메모 · 지급 참조</th>
                  <th scope="col" className="px-3.5 py-2.5 font-medium">작업</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((row) => {
                  const hasRefundWarning = Boolean(row.refundDetected || refundFlagById[row.id]);
                  const returned = isReturnedSettlement(row);
                  return (
                    <tr key={row.id} className="border-t border-line align-top">
                      <td className="px-3.5 py-3">
                        <div className="font-semibold text-fg tabular-nums">{row.period}</div>
                        <code className="text-xs text-fg-3" title={row.sellerId}>{shortSeller(row.sellerId)}</code>
                        <div className="mt-0.5 text-xs text-fg-3 tabular-nums">주문 {row.orderCount}건</div>
                      </td>
                      <td className="px-3.5 py-3 tabular-nums">
                        <div className="font-bold text-fg">{formatSettlementKrw(row.netAmountKrw)}</div>
                        <div className="text-xs text-fg-3">매출 {formatSettlementKrw(row.grossAmountKrw)} · 수수료 {formatSettlementKrw(row.platformFeeKrw)}</div>
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={row.status === "on_hold" ? "rejected" : row.status} label={returned ? "반려됨 (대기)" : STATUS_LABELS[row.status]} />
                          {hasRefundWarning ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-semibold text-warn">
                              <AlertTriangle size={12} aria-hidden="true" /> 환불 변동 감지
                            </span>
                          ) : null}
                        </div>
                        {row.paidAt ? <div className="mt-1 text-xs text-fg-3">지급일 {formatDate(row.paidAt)}</div> : null}
                      </td>
                      <td className="px-3.5 py-3 text-xs text-fg-2">
                        {row.holdReason ? <div className="text-bad">보류: {row.holdReason}</div> : null}
                        {row.adminNote ? <div>메모: {row.adminNote}</div> : null}
                        {row.payoutReference ? <div className="font-mono text-fg-3">참조: {row.payoutReference}</div> : null}
                        {!row.holdReason && !row.adminNote && !row.payoutReference ? <span className="text-fg-3">—</span> : null}
                      </td>
                      <td className="px-3.5 py-3">{renderRowActions(row)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableWrap>
        )}
      </div>

      <AdminDialog
        open={detailTargetId !== null}
        onClose={closeDetail}
        closeLabel="상세 창 닫기"
        title={detailData ? `정산 상세 · ${detailData.settlement.period}` : "정산 상세 조회"}
        description={detailData ? `판매자 ${detailData.settlement.sellerId} · 주문 ${detailData.settlement.orderCount}건` : undefined}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            {detailData ? renderRowActions(detailData.settlement, false) : <span />}
            <button type="button" onClick={closeDetail} className={adminButtonClass("ghost")}>닫기</button>
          </div>
        }
      >
        {detailLoading ? <AdminSpinner /> : detailError ? (
          <div role="alert" className="space-y-3 text-sm text-bad">
            <p>{detailError}</p>
            {detailTargetId ? <button type="button" onClick={() => void loadDetail(detailTargetId)} className={adminButtonClass("ghost")}>다시 불러오기</button> : null}
          </div>
        ) : detailData ? (
          <div className="space-y-4">
            {detailData.refundDetected ? (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-xs text-fg">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
                <div>
                  <strong className="font-semibold">정산 생성 이후 환불 변동이 감지됐어요.</strong>
                  <p className="mt-0.5 text-fg-2">아래 주문별 현재 잔액을 확인한 뒤 정산을 보류하거나 반려해 주세요.</p>
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-3 gap-3 rounded-xl border border-line bg-panel p-3.5 text-xs tabular-nums">
              <div><dt className="text-fg-3">총매출</dt><dd className="mt-1 text-base font-bold text-fg">{formatSettlementKrw(detailData.settlement.grossAmountKrw)}</dd></div>
              <div><dt className="text-fg-3">플랫폼 수수료</dt><dd className="mt-1 text-base font-bold text-fg-2">{formatSettlementKrw(detailData.settlement.platformFeeKrw)}</dd></div>
              <div><dt className="text-fg-3">지급 예정액</dt><dd className="mt-1 text-base font-bold text-accent">{formatSettlementKrw(detailData.settlement.netAmountKrw)}</dd></div>
            </dl>
            <AdminTableWrap>
              <table className="w-full text-xs">
                <thead className="bg-raised/50 text-left text-fg-3">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">소재 / 주문번호</th>
                    <th scope="col" className="px-3 py-2 font-medium">정산 시점 금액</th>
                    <th scope="col" className="px-3 py-2 font-medium">현재 잔액</th>
                    <th scope="col" className="px-3 py-2 font-medium">정산액</th>
                  </tr>
                </thead>
                <tbody>
                  {detailData.items.map((line) => (
                    <tr key={line.id} className="border-t border-line">
                      <td className="px-3 py-2.5"><div className="font-medium text-fg">{line.productName}</div><code className="text-fg-3">{line.orderPublicId}</code></td>
                      <td className="px-3 py-2.5 tabular-nums">{formatSettlementKrw(line.grossAmountKrw)}</td>
                      <td className="px-3 py-2.5 tabular-nums">
                        {line.currentBalanceAmountKrw === null ? "—" : formatSettlementKrw(line.currentBalanceAmountKrw)}
                        {line.refundDetected ? <span className="ml-1.5 rounded bg-warn/15 px-1.5 py-0.5 font-semibold text-warn">환불 감지</span> : null}
                      </td>
                      <td className="px-3 py-2.5 font-semibold tabular-nums">{formatSettlementKrw(line.netAmountKrw)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </AdminTableWrap>
          </div>
        ) : null}
      </AdminDialog>

      <AdminDialog
        open={canWrite && pendingAction !== null}
        onClose={() => !actionBusy && setPendingAction(null)}
        title={pendingAction ? ACTION_META[pendingAction.kind].title : ""}
        description={pendingAction ? ACTION_META[pendingAction.kind].description : undefined}
        busy={actionBusy}
        size="sm"
        footer={
          pendingAction ? (
            <>
              <button type="button" disabled={actionBusy} onClick={() => setPendingAction(null)} className={adminButtonClass("ghost")}>취소</button>
              <button type="button" disabled={actionBusy} onClick={() => void submitAction()} className={adminButtonClass(ACTION_META[pendingAction.kind].variant)}>
                {actionBusy ? "처리 중…" : ACTION_META[pendingAction.kind].confirmLabel}
              </button>
            </>
          ) : null
        }
      >
        {pendingAction ? (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-line bg-panel p-3 text-xs tabular-nums">
              <div className="font-semibold text-fg">{pendingAction.settlement.period} · {pendingAction.settlement.sellerId}</div>
              <div className="mt-1 text-fg-2">정산 예정액 {formatSettlementKrw(pendingAction.settlement.netAmountKrw)} (주문 {pendingAction.settlement.orderCount}건)</div>
            </div>
            {pendingAction.kind === "pay" ? (
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-fg">
                지급 참조번호 (선택)
                <input type="text" maxLength={200} value={payoutReference} onChange={(e) => setPayoutReference(e.target.value)} placeholder="예: 2026-11-BANK-001" className={adminInputClass} />
              </label>
            ) : null}
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-fg">
              {ACTION_META[pendingAction.kind].noteLabel}
              <textarea
                rows={3}
                maxLength={500}
                value={actionNote}
                onChange={(e) => { setActionNote(e.target.value); if (actionError) setActionError(null); }}
                placeholder={ACTION_META[pendingAction.kind].notePlaceholder}
                className="w-full rounded-lg border border-line bg-canvas p-3 text-sm text-fg outline-none focus:border-accent/60"
              />
            </label>
            {actionError ? <p role="alert" className="text-xs font-medium text-bad">{actionError}</p> : null}
          </div>
        ) : null}
      </AdminDialog>
    </AdminCard>
  );
}
