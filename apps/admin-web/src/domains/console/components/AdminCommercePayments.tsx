import {
  CreditCard,
  ExternalLink,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";


import {
  adminButtonClass,
  adminFetch,
  type AdminApiError,
} from "../../../platform/http/admin-console-client";
import { listCreatorMarketplaceResources } from "../../../platform/http/admin-creator-moderation-api";
import { useAdminMutationEpoch } from "../../../platform/http/admin-gate-state";
import { useT } from "../../../shared/lib/i18n";
import { getCurrentUiLocale, useBilingual } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminCard, AdminDialog, AdminSpinner } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";
import { useAdminCommerceReads, type CommerceAdminSettings } from "./useAdminCommerceReads";

import type {
  CommerceOrderPublicEntry,
  CommercePaymentMethod,
} from "@toonstudio/contracts/commerce";
import type { CreatorMarketplaceResourceRecord } from "@toonstudio/contracts/creator-marketplace-resource-contract";

/** 결제 상태 코드(토스)를 운영자 언어로 바꾼다. 모르는 코드는 원본을 유지한다. */
const ORDER_STATUS_KEYS: Readonly<Record<string, string>> = {
  READY: "admin.commerce.statusReady",
  IN_PROGRESS: "admin.commerce.statusInProgress",
  WAITING_FOR_DEPOSIT: "admin.commerce.statusWaitingForDeposit",
  DONE: "admin.commerce.statusDone",
  CANCELED: "admin.commerce.statusCanceled",
  PARTIAL_CANCELED: "admin.commerce.statusPartialCanceled",
  ABORTED: "admin.commerce.statusAborted",
  EXPIRED: "admin.commerce.statusExpired",
};


const METHODS: readonly [CommercePaymentMethod, string][] = [
  ["card", "admin.commerce.methodCard"],
  ["apple_pay", "admin.commerce.methodApplePay"],
  ["samsung_pay", "admin.commerce.methodSamsungPay"],
  ["naver_pay", "admin.commerce.methodNaverPay"],
  ["kakao_pay", "admin.commerce.methodKakaoPay"],
  ["toss_pay", "admin.commerce.methodTossPay"],
  ["bank_transfer", "admin.commerce.methodBankTransfer"],
  ["virtual_account", "admin.commerce.methodVirtualAccount"],
  ["mobile", "admin.commerce.methodMobile"],
];

const won = (value: number) => "₩" + value.toLocaleString(getCurrentUiLocale());
const krwText = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const orderCreditAmount = (order: CommerceOrderPublicEntry): number =>
  order.creditAmount ?? Math.round(order.amount / 10);
const remainingCreditAmount = (order: CommerceOrderPublicEntry): number => {
  if (order.status === "CANCELED") return 0;
  const totalCredits = orderCreditAmount(order);
  return Math.max(0, totalCredits - (order.refundedCredits ?? 0));
};

export function AdminCommercePayments({ uid }: { uid: string }) {
  const t = useT();
  const bt = useBilingual("AdminCommercePayments");
  const { settings, setSettings, draft, setDraft, orders, ordersLoaded, settingsError, ordersError, loadSettings, loadOrders } = useAdminCommerceReads(uid);
  const { canWrite, epoch } = useAdminMutationEpoch(uid);
  const [resourceId, setResourceId] = useState("");
  const [resourcePrice, setResourcePrice] = useState(0);
  const [packageQuery, setPackageQuery] = useState("");
  const [packageResults, setPackageResults] = useState<readonly CreatorMarketplaceResourceRecord[]>([]);
  const [selectedPackage, setSelectedPackage] = useState<CreatorMarketplaceResourceRecord | null>(null);
  const [packageSearching, setPackageSearching] = useState(false);
  const [packageSearchNotice, setPackageSearchNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [refundNotice, setRefundNotice] = useState("");
  const [refundTarget, setRefundTarget] = useState<CommerceOrderPublicEntry | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundDialogError, setRefundDialogError] = useState("");

  useEffect(() => {
    setRefundTarget(null); setRefundReason(""); setRefundDialogError(""); setRefundNotice(""); setBusy(""); setError("");
    setResourceId(""); setResourcePrice(0); setSelectedPackage(null);
  }, [canWrite, uid]);

  useEffect(() => {
    if (!canWrite) setDraft(settings);
  }, [canWrite, settings, setDraft]);

  const save = async () => {
    const authority = epoch.current;
    if (!authority || !draft) return;
    setBusy("settings");
    setError("");
    try {
      const next = await adminFetch<CommerceAdminSettings>(
        "/commerce/settings",
        uid,
        {
          method: "POST",
          body: JSON.stringify({
            operationMode: draft.operationMode,
            provider: draft.provider,
            defaultMarketPriceKrw: draft.defaultMarketPriceKrw,
            paymentMethods: draft.paymentMethods,
            freePolicyNotice: draft.freePolicyNotice,
            paidPolicyNotice: draft.paidPolicyNotice,
            termsVersion: draft.termsVersion,
          }),
        },
      );
      if (epoch.current !== authority) return;
      setSettings(next);
      setDraft(next);
      window.dispatchEvent(new Event("toonspectrum:commerce-config-changed"));
    } catch (requestError) {
      if (epoch.current === authority) setError((requestError as AdminApiError).message);
    } finally {
      if (epoch.current === authority) setBusy("");
    }
  };

  const toggleMethod = (method: CommercePaymentMethod) => {
    if (!canWrite) return;
    setDraft((current) => {
      if (!current) return current;
      const selected = current.paymentMethods.includes(method);
      return {
        ...current,
        paymentMethods: selected
          ? current.paymentMethods.filter((entry) => entry !== method)
          : [...current.paymentMethods, method],
      };
    });
  };

  const saveResourcePrice = async () => {
    const authority = epoch.current;
    if (!authority) return;
    const normalizedId = resourceId.trim();
    if (!normalizedId) return;
    setBusy("price");
    setError("");
    try {
      await adminFetch(
        "/commerce/market/" + encodeURIComponent(normalizedId) + "/price",
        uid,
        {
          method: "POST",
          body: JSON.stringify({ amount: resourcePrice }),
        },
      );
      if (epoch.current !== authority) return;
      setResourceId("");
      setResourcePrice(0);
      setSelectedPackage(null);
    } catch (requestError) {
      if (epoch.current === authority) setError((requestError as AdminApiError).message);
    } finally {
      if (epoch.current === authority) setBusy("");
    }
  };

  const searchMarketplacePackages = async () => {
    setPackageSearching(true);
    setPackageSearchNotice("");
    try {
      const trimmed = packageQuery.trim();
      const page = await listCreatorMarketplaceResources({
        search: trimmed || undefined,
        limit: 8,
      });
      setPackageResults(page.items);
      if (page.items.length === 0) {
        setPackageSearchNotice(
          bt("일치하는 공개 마켓 패키지가 없어요.", "No matching public marketplace packages found."),
        );
      }
    } catch {
      setPackageResults([]);
      setPackageSearchNotice(
        bt(
          "마켓 패키지를 조회하지 못했어요. 리소스 UUID를 직접 입력할 수 있어요.",
          "Could not search marketplace packages. You can enter the resource UUID directly.",
        ),
      );
    } finally {
      setPackageSearching(false);
    }
  };

  const openRefundDialog = (order: CommerceOrderPublicEntry) => {
    if (!canWrite) return;
    setRefundTarget(order);
    setRefundReason(t("admin.commerce.cancelReasonDefault"));
    setRefundDialogError("");
    setRefundNotice("");
  };

  const confirmCancelOrder = async () => {
    const authority = epoch.current;
    if (!authority || !refundTarget) return;
    const reason = refundReason.trim();
    if (!reason) {
      setRefundDialogError(t("admin.commerce.cancelReasonPrompt"));
      return;
    }
    const targetOrder = refundTarget;
    setBusy(targetOrder.orderId);
    setError("");
    setRefundDialogError("");
    setRefundNotice("");
    try {
      await adminFetch(`/commerce/orders/${encodeURIComponent(targetOrder.orderId)}/cancel`, uid, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      if (epoch.current !== authority) return;
      setRefundTarget(null);
      const credits = orderCreditAmount(targetOrder).toLocaleString("ko-KR");
      setRefundNotice(
        targetOrder.provider === "studio_credit"
          ? bt(
              `${targetOrder.productName} 주문(${credits} C)을 전액 환불했어요. 구매자 크레딧 복구·이용 권한 회수·판매자 정산 크레딧 회수가 반영됐어요.`,
              `Refunded ${targetOrder.productName} (${credits} C). Buyer credits restored, entitlement revoked, and seller payout credits clawed back.`,
            )
          : bt(`${targetOrder.productName} 주문을 전액 환불했어요.`, `Refunded ${targetOrder.productName} in full.`),
      );
      await loadOrders();
    } catch (requestError) {
      if (epoch.current === authority) setRefundDialogError((requestError as AdminApiError).message);
    } finally {
      if (epoch.current === authority) setBusy("");
    }
  };

  return (
    <>
      <AdminCard className="border-accent/30">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-accent">
              SITE COMMERCE POLICY
            </p>
            <h2 className="mt-1 text-xl font-bold text-fg [word-break:keep-all]">{t("admin.commerce.title")}</h2>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-fg-3 [word-break:keep-all]">
              {t("admin.commerce.desc")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={
              "rounded-full border px-3 py-1 text-xs font-bold "
              + (!draft ? "border-line bg-panel text-fg-3" : draft.operationMode === "paid"
                ? "border-warn/40 bg-warn/10 text-warn"
                : "border-good/40 bg-good/10 text-good")
            }>
              {draft ? (draft.operationMode === "paid" ? "PAID" : "FREE") : bt("확인 안 됨", "Unknown")}
            </span>
            <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs text-fg-3">
              PG {settings?.providerMode ?? "not-ready"}
            </span>
          </div>
        </div>

        {!canWrite && <p role="status" className="mt-4 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">{bt("읽기 전용: 결제 정책과 주문 내역은 조회할 수 있으며, 설정·가격 변경과 환불은 관리자만 할 수 있어요.", "Read-only: payment policy and orders are visible; only administrators can change settings or prices and refund orders.")}</p>}
        {!draft ? (
          settingsError ? (
            <div className="mt-5" role="alert">
              <p className="text-sm text-bad">{settingsError}</p>
              <button
                type="button"
                className={`${adminButtonClass("ghost")} mt-3`}
                onClick={() => void loadSettings()}
              >
                {t("admin.commerce.retry")}
              </button>
            </div>
          ) : (
            <AdminSpinner />
          )
        ) : (
          <fieldset disabled={!canWrite} className="mt-5 min-w-0 space-y-5">
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-line bg-panel/60 p-4">
                <p className="text-xs font-semibold text-fg [word-break:keep-all]">{t("admin.commerce.operationMode")}</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["free", "paid"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setDraft((current) => current ? { ...current, operationMode: mode } : current)}
                      className={
                        "min-h-11 rounded-xl border text-sm font-bold [word-break:keep-all] "
                        + (draft.operationMode === mode
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2")
                      }
                    >
                      {mode === "free" ? t("admin.commerce.modeFree") : t("admin.commerce.modePaid")}
                    </button>
                  ))}
                </div>
              </div>

              <label className="rounded-xl border border-line bg-panel/60 p-4 text-xs font-semibold text-fg [word-break:keep-all]">
                {t("admin.commerce.provider")}
                <select
                  value={draft.provider}
                  onChange={(event) => setDraft({
                    ...draft,
                    provider: event.target.value as "toss" | "mock",
                  })}
                  className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm"
                >
                  <option value="toss">Toss Payments</option>
                  <option value="mock">{t("admin.commerce.providerMock")}</option>
                </select>
              </label>

              <label className="rounded-xl border border-line bg-panel/60 p-4 text-xs font-semibold text-fg [word-break:keep-all]">
                {t("admin.commerce.defaultPrice")}
                <input
                  type="number"
                  min={0}
                  max={10_000_000}
                  step={100}
                  value={draft.defaultMarketPriceKrw}
                  onChange={(event) => setDraft({
                    ...draft,
                    defaultMarketPriceKrw: Math.max(0, Math.floor(Number(event.target.value) || 0)),
                  })}
                  className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-sm tabular-nums"
                />
              </label>
            </div>

            <div>
              <p className="text-xs font-semibold text-fg [word-break:keep-all]">{t("admin.commerce.methodsTitle")}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {METHODS.map(([method, labelKey]) => (
                  <label
                    key={method}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs text-fg-2 [word-break:keep-all]"
                  >
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-accent"
                      checked={draft.paymentMethods.includes(method)}
                      onChange={() => toggleMethod(method)}
                    />
                    {t(labelKey)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs leading-4 text-fg-3 [word-break:keep-all]">
                {t("admin.commerce.methodsNote")}
              </p>
            </div>

            <details className="rounded-xl border border-line bg-panel/35 px-4 py-2">
              <summary className="flex min-h-11 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
                <span>{bt("무료·유료 안내 고지 문구 편집", "Edit free & paid policy notices")}</span>
              </summary>
              <div className="mt-2 grid gap-4 pb-2 lg:grid-cols-2">
                <label className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {t("admin.commerce.freePolicyNotice")}
                  <textarea
                    rows={3}
                    value={draft.freePolicyNotice}
                    onChange={(event) => setDraft({ ...draft, freePolicyNotice: event.target.value })}
                    className="mt-2 w-full rounded-xl border border-line bg-panel p-3 text-xs leading-5"
                  />
                </label>
                <label className="text-xs font-semibold text-fg [word-break:keep-all]">
                  {t("admin.commerce.paidPolicyNotice")}
                  <textarea
                    rows={3}
                    value={draft.paidPolicyNotice}
                    onChange={(event) => setDraft({ ...draft, paidPolicyNotice: event.target.value })}
                    className="mt-2 w-full rounded-xl border border-line bg-panel p-3 text-xs leading-5"
                  />
                </label>
              </div>
            </details>

            <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
              <label className="text-xs font-semibold text-fg [word-break:keep-all]">
                {t("admin.commerce.termsVersion")}
                <input
                  value={draft.termsVersion}
                  onChange={(event) => setDraft({ ...draft, termsVersion: event.target.value })}
                  className="mt-2 block min-h-11 w-56 rounded-xl border border-line bg-panel px-3 text-sm"
                />
              </label>
              <button
                type="button"
                disabled={busy === "settings"}
                onClick={() => void save()}
                className={adminButtonClass("accent")}
              >
                <Save size={14} aria-hidden="true" />
                {t("admin.commerce.saveSettings")}
              </button>
              <span className="text-xs text-fg-3 [word-break:keep-all]">
                {settings?.checkoutEnabled ? t("admin.commerce.checkoutReady") : t("admin.commerce.checkoutDisabled")}
                {settings?.disabledReason ? " · " + settings.disabledReason : ""}
              </span>
            </div>
          </fieldset>
        )}
        {error ? <p role="alert" className="mt-3 text-xs text-bad [word-break:keep-all]">{error}</p> : null}
      </AdminCard>

      <AdminCard>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-accent">MARKET PRICE OVERRIDE</p>
            <h2 className="mt-1 text-lg font-bold text-fg [word-break:keep-all]">{t("admin.commerce.priceTitle")}</h2>
            <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{t("admin.commerce.priceDesc")}</p>
          </div>
          <fieldset disabled={!canWrite} className="flex min-w-0 flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-fg [word-break:keep-all]">
              {t("admin.commerce.resourceId")}
              <input
                value={resourceId}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  setResourceId(nextValue);
                  if (selectedPackage && selectedPackage.id !== nextValue.trim()) {
                    setSelectedPackage(null);
                  }
                }}
                className="mt-1 block min-h-11 w-72 rounded-xl border border-line bg-panel px-3 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-fg [word-break:keep-all]">
              {t("admin.commerce.price")}
              <input
                type="number"
                min={0}
                max={10_000_000}
                value={resourcePrice}
                onChange={(event) => setResourcePrice(Math.max(0, Math.floor(Number(event.target.value) || 0)))}
                className="mt-1 block min-h-11 w-32 rounded-xl border border-line bg-panel px-3 text-sm tabular-nums"
              />
            </label>
            <button
              type="button"
              disabled={busy === "price" || !resourceId.trim()}
              onClick={() => void saveResourcePrice()}
              className={adminButtonClass("ghost")}
            >
              {t("admin.commerce.savePrice")}
            </button>
          </fieldset>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-panel/50 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label={bt("마켓 패키지 검색", "Search marketplace package")}
              placeholder={bt("패키지 이름·packageId·태그로 검색해 UUID 자동 입력", "Search package name, packageId, or tag to fill UUID")}
              value={packageQuery}
              onChange={(event) => setPackageQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void searchMarketplacePackages();
                }
              }}
              className="min-h-11 min-w-60 flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg"
            />
            <button
              type="button"
              disabled={packageSearching}
              onClick={() => void searchMarketplacePackages()}
              className={adminButtonClass("ghost")}
            >
              <Search size={14} aria-hidden="true" />
              {packageSearching
                ? bt("검색 중…", "Searching…")
                : bt("패키지 검색", "Search packages")}
            </button>
          </div>
          {selectedPackage ? (
            <p className="mt-2 text-xs text-accent [word-break:keep-all]">
              {bt("선택된 패키지:", "Selected package:")}{" "}
              <strong className="font-semibold text-fg">{selectedPackage.name}</strong>{" "}
              <code className="text-xs tabular-nums text-fg-3">
                ({selectedPackage.packageId} · {selectedPackage.kind} · v{selectedPackage.resourceVersion})
              </code>
            </p>
          ) : null}
          {packageSearchNotice ? (
            <p className="mt-2 text-xs text-fg-3 [word-break:keep-all]">{packageSearchNotice}</p>
          ) : null}
          {packageResults.length > 0 ? (
            <ul
              aria-label={bt("마켓 패키지 검색 결과", "Marketplace package search results")}
              className="mt-2.5 grid gap-1.5 sm:grid-cols-2"
            >
              {packageResults.map((pkg) => (
                <li key={pkg.id}>
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => {
                      setResourceId(pkg.id);
                      setSelectedPackage(pkg);
                    }}
                    className={
                      "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors [word-break:keep-all] "
                      + (resourceId === pkg.id
                        ? "border-accent bg-accent-soft text-fg"
                        : "border-line bg-card text-fg-2 hover:border-accent/50")
                    }
                  >
                    <span className="min-w-0 truncate">
                      <strong className="font-semibold text-fg">{pkg.name}</strong>{" "}
                      <span className="text-xs text-fg-3">({pkg.packageId})</span>
                    </span>
                    <span className="shrink-0 rounded bg-panel px-1.5 py-0.5 text-xs font-semibold tabular-nums text-fg-3">
                      {pkg.kind} · v{pkg.resourceVersion}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </AdminCard>

      <AdminCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-accent">MARKET PAYMENT LEDGER</p>
            <h2 className="mt-1 text-lg font-bold text-fg [word-break:keep-all]">{t("admin.commerce.ledgerTitle")}</h2>
          </div>
          <button type="button" onClick={() => void loadOrders()} className={adminButtonClass("ghost")}>
            <RefreshCw size={14} aria-hidden="true" />
            {t("admin.commerce.refresh")}
          </button>
        </div>

        {orders.length > 0 ? (() => {
          let doneCount = 0;
          let pendingCount = 0;
          let canceledCount = 0;
          for (const ord of orders) {
            if (ord.status === "DONE") doneCount += 1;
            else if (ord.status === "READY" || ord.status === "IN_PROGRESS" || ord.status === "WAITING_FOR_DEPOSIT") pendingCount += 1;
            else canceledCount += 1;
          }
          return (
            <AdminConsoleVisualHud
              className="mt-4"
              title={bt("마켓 결제 원장 상태 분포", "Marketplace payment ledger status mix")}
              alertActive={canceledCount > 0}
              segments={[
                { id: "done", label: bt("결제 완료", "Completed"), count: doneCount, tone: "good" },
                { id: "pending", label: bt("진행·대기", "Pending"), count: pendingCount, tone: "warn" },
                { id: "canceled", label: bt("취소·만료", "Canceled/Expired"), count: canceledCount, tone: "bad" },
              ]}
            />
          );
        })() : null}
        {refundNotice ? (
          <p role="status" className="mt-4 rounded-xl border border-good/35 bg-good/10 px-4 py-2.5 text-xs font-medium text-fg [word-break:keep-all]">
            {refundNotice}
          </p>
        ) : null}
        <div className="mt-4 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-raised/50 text-left text-xs text-fg-3">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colProduct")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colAmount")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colStatus")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colPayment")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colOrder")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("admin.commerce.colActions")}</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-fg-3">
                    {!ordersLoaded ? (
                      ordersError ? (
                        <span role="alert" className="text-bad">
                          {t("admin.commerce.ordersLoadError")}{" "}
                          <button
                            type="button"
                            className="inline-flex min-h-11 items-center font-semibold underline [word-break:keep-all]"
                            onClick={() => void loadOrders()}
                          >
                            {t("admin.commerce.retry")}
                          </button>
                        </span>
                      ) : (
                        t("admin.commerce.ordersLoading")
                      )
                    ) : (
                      t("admin.commerce.ordersEmpty")
                    )}
                  </td>
                </tr>
              ) : null}
              {orders.map((order) => {
                const isCreditOrder = order.provider === "studio_credit";
                const totalCredits = orderCreditAmount(order);
                const balanceCredits = remainingCreditAmount(order);
                return (
                  <tr key={order.orderId} className="border-t border-line">
                    <td className="px-3 py-3">
                      <div className="font-medium text-fg">{order.productName}</div>
                      <code className="text-xs text-fg-3">{order.productId}</code>
                    </td>
                    <td className="px-3 py-3 font-semibold tabular-nums text-fg">
                      {isCreditOrder ? (
                        <>
                          <div>{krwText(order.balanceAmount)} ({balanceCredits.toLocaleString("ko-KR")} C)</div>
                          {order.balanceAmount !== order.amount ? (
                            <div className="text-xs font-normal tabular-nums text-fg-3">
                              {t("admin.commerce.originalAmount", { amount: `${krwText(order.amount)} (${totalCredits.toLocaleString("ko-KR")} C)` })}
                            </div>
                          ) : null}
                          {(order.refundedCredits ?? 0) > 0 ? (
                            <div className="text-xs font-normal tabular-nums text-warn">
                              {bt(`환불됨 ${(order.refundedCredits ?? 0).toLocaleString("ko-KR")} C`, `Refunded ${(order.refundedCredits ?? 0).toLocaleString("en-US")} C`)}
                            </div>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {won(order.balanceAmount)}
                          {order.balanceAmount !== order.amount ? (
                            <div className="text-xs font-normal tabular-nums text-fg-3">{t("admin.commerce.originalAmount", { amount: won(order.amount) })}</div>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="rounded-full border border-line px-2 py-0.5 text-xs">
                        {ORDER_STATUS_KEYS[order.status] ? t(ORDER_STATUS_KEYS[order.status]) : order.status}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-fg-2">
                      {isCreditOrder ? `${bt("스튜디오 크레딧", "Studio Credits")} · ${order.providerMode}` : `${order.provider} · ${order.providerMode}`}
                      <div>{order.method || "—"}</div>
                    </td>
                    <td className="px-3 py-3">
                      <code className="text-xs text-fg-3">{order.orderId}</code>
                      {order.receiptUrl ? (
                        <a
                          href={order.receiptUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-accent [word-break:keep-all]"
                        >
                          {t("admin.commerce.receipt")} <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      {canWrite && (order.status === "DONE" || order.status === "PARTIAL_CANCELED") ? (
                        <button type="button" disabled={busy === order.orderId} onClick={() => openRefundDialog(order)} className={adminButtonClass("danger")}>
                          {t("admin.commerce.cancelAll")}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-fg-3">
                          <ShieldCheck size={12} aria-hidden="true" /> {canWrite ? t("admin.commerce.noAction") : bt("읽기 전용", "Read-only")}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-xs leading-4 text-fg-3 [word-break:keep-all]">
          <CreditCard size={12} aria-hidden="true" />
          {t("admin.commerce.footerNote")}
        </p>
      </AdminCard>

      <AdminDialog
        open={canWrite && refundTarget !== null}
        onClose={() => { if (busy !== refundTarget?.orderId) setRefundTarget(null); }}
        title={bt("주문 전액 환불 확인", "Confirm full order refund")}
        description={
          refundTarget?.provider === "studio_credit"
            ? bt(
                "스튜디오 크레딧 주문을 환불하면 구매자 크레딧이 복구되고, 다른 유효 주문이 없을 때 소재 이용 권한이 회수되며, 판매자 정산 크레딧도 함께 회수돼요.",
                "Refunding a Studio Credit order returns credits to the buyer, revokes resource entitlement unless another active order exists, and claws back seller payout credits.",
              )
            : bt(
                "결제를 전액 환불하고 다른 유효 주문이 없을 때 소재 이용 권한을 회수해요.",
                "This refunds the payment in full and revokes resource entitlement unless another active order exists.",
              )
        }
        busy={Boolean(refundTarget && busy === refundTarget.orderId)}
        size="sm"
        footer={
          refundTarget ? (
            <>
              <button type="button" disabled={busy === refundTarget.orderId} onClick={() => setRefundTarget(null)} className={adminButtonClass("ghost")}>
                {bt("취소", "Cancel")}
              </button>
              <button type="button" disabled={busy === refundTarget.orderId} onClick={() => void confirmCancelOrder()} className={adminButtonClass("danger")}>
                {busy === refundTarget.orderId ? bt("환불 처리 중…", "Refunding…") : t("admin.commerce.cancelAll")}
              </button>
            </>
          ) : null
        }
      >
        {refundTarget ? (
          <div className="space-y-4 text-sm [word-break:keep-all]">
            <div className="rounded-xl border border-line bg-panel p-3 text-xs tabular-nums">
              <div className="font-semibold text-fg">{refundTarget.productName}</div>
              <div className="mt-1 font-mono text-fg-3">{refundTarget.orderId}</div>
              <div className="mt-1.5 font-semibold text-fg">
                {refundTarget.provider === "studio_credit"
                  ? `${krwText(refundTarget.balanceAmount)} (${remainingCreditAmount(refundTarget).toLocaleString("ko-KR")} C)`
                  : won(refundTarget.balanceAmount)}
              </div>
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-fg">
              {t("admin.commerce.cancelReasonPrompt")}
              <textarea
                rows={3}
                value={refundReason}
                onChange={(event) => { setRefundReason(event.target.value); if (refundDialogError) setRefundDialogError(""); }}
                className="w-full rounded-lg border border-line bg-canvas p-3 text-sm text-fg outline-none focus:border-accent/60"
              />
            </label>
            {refundDialogError ? <p role="alert" className="text-xs font-medium text-bad">{refundDialogError}</p> : null}
          </div>
        ) : null}
      </AdminDialog>
    </>
  );
}
