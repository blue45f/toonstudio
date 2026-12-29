import {
  ExternalLink,
  RefreshCw,
  Save,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  adminButtonClass,
  adminFetch,
  type AdminApiError,
} from "../../../platform/http/admin-console-client";
import { useT } from "../../../shared/lib/i18n";
import {
  getCurrentUiLocale,
  translateBilingualValueForActiveLocale,
} from "../../../shared/lib/i18n-bilingual-copy";

import { AdminCard, AdminEmptyState, AdminSpinner, AdminTableWrap, StatusBadge } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminSupporterPayments", ko, en);


interface SupporterPaymentItem {
  id: string;
  orderId: string;
  amount: number;
  balanceAmount: number;
  currency: string;
  status: string;
  mode: "test" | "live";
  supporterName: string;
  visibility: "anonymous" | "name";
  showAmount: boolean;
  showMessage: boolean;
  canResync: boolean;
  publicHidden: boolean;
  message: string;
  method: string;
  receiptUrl: string;
  cancelReason: string;
  approvedAt: string | null;
  canceledAt: string | null;
  webhookVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
interface SupporterPaymentListResponse {
  items: SupporterPaymentItem[];
  total: number;
  summary: {
    totalAmount: number;
    doneCount: number;
    waitingCount: number;
    canceledCount: number;
  };
}

interface SupporterFundingSettings {
  id: string;
  monthlyGoalAmount: number;
  publicWallEnabled: boolean;
  updatedAt: string | Date;
}

const FILTERS = [
  "all",
  "READY",
  "WAITING_FOR_DEPOSIT",
  "DONE",
  "CANCELED",
] as const;

const PAYMENT_MODES = ["all", "live", "test"] as const;

const formatWon = (amount: number) => `₩${amount.toLocaleString(getCurrentUiLocale())}`;

const SUPPORTER_STATUS_KEYS: Readonly<Record<string, string>> = {
  READY: "admin.supporters.statusReady",
  WAITING_FOR_DEPOSIT: "admin.supporters.statusWaitingForDeposit",
  DONE: "admin.supporters.statusDone",
  CANCELED: "admin.supporters.statusCanceled",
};

export function AdminSupporterPayments({ uid }: { uid: string }) {
  const t = useT();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [mode, setMode] = useState<(typeof PAYMENT_MODES)[number]>("all");
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<SupporterPaymentListResponse | null>(null);
  const [settings, setSettings] = useState<SupporterFundingSettings | null>(null);
  const [goalDraft, setGoalDraft] = useState(0);
  const [wallDraft, setWallDraft] = useState(false);
  const [error, setError] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [settingsErrorRetry, setSettingsErrorRetry] = useState<"load" | "save">("load");
  const [busyId, setBusyId] = useState("");
  const [listLoading, setListLoading] = useState(false);
  const listSequence = useRef(0);

  const load = useCallback(() => {
    const sequence = ++listSequence.current;
    setError("");
    setListLoading(true);
    const params = new URLSearchParams();
    if (filter !== "all") params.set("status", filter);
    if (mode !== "all") params.set("mode", mode);
    if (query) params.set("q", query);
    const suffix = params.size ? `?${params.toString()}` : "";
    adminFetch<SupporterPaymentListResponse>(`/supporter-payments${suffix}`, uid)
      .then((response) => {
        if (listSequence.current === sequence) setData(response);
      })
      .catch((requestError: AdminApiError) => {
        if (listSequence.current === sequence) setError(requestError.message);
      })
      .finally(() => {
        if (listSequence.current === sequence) setListLoading(false);
      });
  }, [filter, mode, query, uid]);

  const loadSettings = useCallback(() => {
    setSettingsError("");
    adminFetch<SupporterFundingSettings>("/supporter-payments/settings", uid)
      .then((next) => {
        setSettings(next);
        setGoalDraft(next.monthlyGoalAmount);
        setWallDraft(next.publicWallEnabled);
      })
      .catch((requestError: AdminApiError) => {
        setSettingsError(requestError.message);
        setSettingsErrorRetry("load");
      });
  }, [uid]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);
  const act = async (
    item: SupporterPaymentItem,
    kind: "resync" | "cancel",
  ) => {
    let body: string | undefined;
    if (kind === "cancel") {
      const reason = window.prompt(
        t("admin.supporters.cancelReasonPrompt"),
        t("admin.supporters.cancelReasonDefault"),
      )?.trim();
      if (!reason) return;
      body = JSON.stringify({ reason });
    }
    setBusyId(item.id);
    setError("");
    try {
      await adminFetch(
        `/supporter-payments/${encodeURIComponent(item.id)}/${kind}`,
        uid,
        { method: "POST", body },
      );
      load();
    } catch (requestError) {
      setError((requestError as AdminApiError).message);
    } finally {
      setBusyId("");
    }
  };

  const togglePublicVisibility = async (item: SupporterPaymentItem) => {
    setBusyId(item.id);
    setError("");
    try {
      await adminFetch(
        "/supporter-payments/" + encodeURIComponent(item.id) + "/public-visibility",
        uid,
        { method: "POST", body: JSON.stringify({ hidden: !item.publicHidden }) },
      );
      load();
    } catch (requestError) {
      setError((requestError as AdminApiError).message);
    } finally {
      setBusyId("");
    }
  };

  const saveSettings = async () => {
    setBusyId("settings");
    setSettingsError("");
    try {
      const next = await adminFetch<SupporterFundingSettings>(
        "/supporter-payments/settings",
        uid,
        {
          method: "POST",
          body: JSON.stringify({
            monthlyGoalAmount: goalDraft,
            publicWallEnabled: wallDraft,
          }),
        },
      );
      setSettings(next);
      loadSettings();
    } catch (requestError) {
      setSettingsError((requestError as AdminApiError).message);
      setSettingsErrorRetry("save");
    } finally {
      setBusyId("");
    }
  };

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setQuery(queryInput.trim());
  };

  return (
    <div className="flex flex-col gap-6">

      <AdminCard>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] text-accent">
              OPERATING-COST SUPPORT
            </p>
            <h2 className="mt-1 text-xl font-bold text-fg">{t("admin.supporters.title")}</h2>
            <p className="mt-1 text-xs leading-5 text-fg-3">
              {t("admin.supporters.desc")}
            </p>
          </div>
          <span className="rounded-full border border-line bg-panel px-3 py-1 text-xs text-fg-3">
            {data
              ? t("admin.supporters.resultCount", { total: data.total })
              : error
                ? t("admin.supporters.loadFailed")
                : t("admin.supporters.loading")}
          </span>
        </div>
        {listLoading && data ? (
          <p role="status" className="mt-2 text-xs text-fg-3">
            {t("admin.supporters.refetching")}
          </p>
        ) : null}

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-panel/60 p-4">
            <p className="text-xs text-fg-3">{t("admin.supporters.summaryTotalAmount")}</p>
            <p className="mt-1 text-lg font-bold text-fg">{data ? formatWon(data.summary.totalAmount) : "—"}</p>
          </div>
          <div className="rounded-xl border border-line bg-panel/60 p-4">
            <p className="text-xs text-fg-3">{t("admin.supporters.summaryApproved")}</p>
            <p className="mt-1 text-lg font-bold text-fg">{data ? t("admin.supporters.countUnit", { count: data.summary.doneCount }) : "—"}</p>
          </div>
          <div className="rounded-xl border border-line bg-panel/60 p-4">
            <p className="text-xs text-fg-3">{t("admin.supporters.summaryWaiting")}</p>
            <p className="mt-1 text-lg font-bold text-fg">{data ? t("admin.supporters.countUnit", { count: data.summary.waitingCount }) : "—"}</p>
          </div>
          <div className="rounded-xl border border-line bg-panel/60 p-4">
            <p className="text-xs text-fg-3">{t("admin.supporters.summaryCanceled")}</p>
            <p className="mt-1 text-lg font-bold text-fg">{data ? t("admin.supporters.countUnit", { count: data.summary.canceledCount }) : "—"}</p>
          </div>
        </div>
        {data && data.total > 0 ? (
          <AdminConsoleVisualHud
            className="mt-4"
            title={bi("후원 결제 상태 분포", "Supporter payment status mix")}
            alertActive={data.summary.canceledCount > 0}
            segments={[
              { id: "done", label: t("admin.supporters.summaryApproved"), count: data.summary.doneCount, tone: "good" },
              { id: "waiting", label: t("admin.supporters.summaryWaiting"), count: data.summary.waitingCount, tone: "warn" },
              { id: "canceled", label: t("admin.supporters.summaryCanceled"), count: data.summary.canceledCount, tone: "bad" },
            ]}
          />
        ) : null}
        {data && settings && settings.monthlyGoalAmount > 0 ? (
          <div data-testid="supporter-goal-progress-visual" className="mt-3 rounded-xl border border-line bg-panel/50 p-3">
            <div className="flex items-center justify-between text-xs text-fg-2">
              <span>{bi("월간 목표 달성률", "Monthly goal attainment")}</span>
              <strong className="tabular-nums text-fg">
                {Math.min(100, Math.round((data.summary.totalAmount / settings.monthlyGoalAmount) * 100))}%
              </strong>
            </div>
            <svg viewBox="0 0 360 8" aria-hidden="true" className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-panel">
              <rect
                x={0}
                y={0}
                width={Math.max(0, Math.min(360, (data.summary.totalAmount / settings.monthlyGoalAmount) * 360))}
                height={8}
                fill={data.summary.totalAmount >= settings.monthlyGoalAmount ? "var(--color-good)" : "var(--color-accent)"}
              />
            </svg>
          </div>
        ) : null}
      </AdminCard>

      <AdminCard>
        <h2 className="mb-4 text-base font-bold text-fg">{t("admin.supporters.settingsTitle")}</h2>
        <div className="flex flex-wrap items-end gap-4">
          <label className="text-sm font-semibold text-fg">
            {t("admin.supporters.monthlyGoal")}
            <input
              type="number"
              min={0}
              max={100_000_000}
              step={10_000}
              value={settings === null ? "" : goalDraft}
              placeholder="—"
              disabled={settings === null}
              onChange={(event) => setGoalDraft(Number(event.target.value))}
              className="mt-2 block min-h-11 w-48 rounded-xl border border-line bg-panel px-3 text-sm text-fg disabled:opacity-50"
            />
          </label>
          <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm text-fg-2">
            <input
              type="checkbox"
              ref={(element) => { if (element) element.indeterminate = settings === null; }}
              checked={settings !== null && wallDraft}
              disabled={settings === null}
              onChange={(event) => setWallDraft(event.target.checked)}
            />
            {t("admin.supporters.publicWall")}
          </label>
          <button
            type="button"
            disabled={busyId === "settings" || settings === null}
            onClick={() => void saveSettings()}
            className={adminButtonClass("accent")}
          >
            <Save size={14} aria-hidden="true" />
            {t("admin.supporters.saveSettings")}
          </button>
          {settings ? (
            <span className="text-xs text-fg-3">
              {t("admin.supporters.currentGoal", { amount: formatWon(settings.monthlyGoalAmount) })}
            </span>
          ) : settingsError ? null : (
            <span role="status" className="text-xs text-fg-3">
              {t("admin.supporters.settingsLoading")}
            </span>
          )}
        </div>
        {settingsError ? (
          <p role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-xs text-bad">
            <span>{settingsError}</span>
            <button
              type="button"
              className={adminButtonClass("ghost")}
              onClick={
                settingsErrorRetry === "save"
                  ? () => void saveSettings()
                  : loadSettings
              }
            >
              {t("admin.supporters.retry")}
            </button>
          </p>
        ) : null}
      </AdminCard>

      <AdminCard>
        <h2 className="mb-4 text-base font-bold text-fg">{t("admin.supporters.listTitle")}</h2>
        <form onSubmit={submitSearch} className="grid min-w-0 grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(9rem,1fr)_minmax(9rem,1fr)_minmax(16rem,2fr)]">
          <label className="grid min-w-0 gap-1 text-sm font-medium text-fg-2">
            {bi("결제 상태", "Payment status")}
            <select
              value={filter}
              onChange={(event) => {
                const next = FILTERS.find((value) => value === event.target.value);
                if (next) setFilter(next);
              }}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-base text-fg"
            >
              {FILTERS.map((value) => (
                <option key={value} value={value}>
                  {value === "all" ? bi("전체", "All") : t(SUPPORTER_STATUS_KEYS[value])}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-medium text-fg-2">
            {bi("결제 환경", "Payment mode")}
            <select
              value={mode}
              onChange={(event) => {
                const next = PAYMENT_MODES.find((value) => value === event.target.value);
                if (next) setMode(next);
              }}
              className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-base text-fg"
            >
              <option value="all">{bi("전체", "All")}</option>
              <option value="live">{t("admin.supporters.modeLive")}</option>
              <option value="test">{t("admin.supporters.modeTest")}</option>
            </select>
          </label>
          <div className="col-span-2 flex min-w-0 gap-2 lg:col-span-1">
            <input
              type="search"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              aria-label={t("admin.supporters.searchPlaceholder")}
              placeholder={t("admin.supporters.searchPlaceholder")}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-base text-fg"
            />
            <button type="submit" className={adminButtonClass("ghost")}>
              <Search size={14} aria-hidden="true" />
              {t("admin.supporters.search")}
            </button>
          </div>
        </form>

        {error ? (
          <p role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-xs text-bad">
            <span>{error}</span>
            <button
              type="button"
              className={adminButtonClass("ghost")}
              onClick={load}
            >
              {t("admin.supporters.retry")}
            </button>
          </p>
        ) : null}
        {!data && !error ? <AdminSpinner /> : null}
        {data && data.items.length === 0 ? (
          <div className="mt-4">
            <AdminEmptyState title={t("admin.supporters.empty")} />
          </div>
        ) : null}
        {data && data.items.length > 0 ? (
          <AdminTableWrap className="mt-4">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-raised/50 text-left text-xs text-fg-3">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Supporter</th>
                  <th scope="col" className="px-3 py-2 font-medium">Amount</th>
                  <th scope="col" className="px-3 py-2 font-medium">Status</th>
                  <th scope="col" className="px-3 py-2 font-medium">Method</th>
                  <th scope="col" className="px-3 py-2 font-medium">Order</th>
                  <th scope="col" className="px-3 py-2 font-medium">Created</th>
                  <th scope="col" className="px-3 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const canCancel =
                    (item.status === "DONE" || item.status === "WAITING_FOR_DEPOSIT")
                    && !(item.status === "DONE" && item.method === "가상계좌");
                  return (
                    <tr key={item.id} className="border-t border-line align-top">
                      <td className="px-3 py-3">
                        <div className="font-medium text-fg">
                          {item.visibility === "name" && item.supporterName ? item.supporterName : t("admin.supporters.anonymous")}
                        </div>
                        {item.message ? (
                          <div className="mt-1 max-w-64 truncate text-xs text-fg-3">
                            {item.message}
                          </div>
                        ) : null}
                        {item.visibility === "name" ? (
                          <div className="mt-1 text-xs text-fg-3">
                            {t("admin.supporters.publicSummary", { amount: item.showAmount ? "O" : "X", message: item.showMessage ? "O" : "X" })}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 font-semibold text-fg">
                        {formatWon(item.balanceAmount)}
                        {item.balanceAmount !== item.amount ? (
                          <div className="text-xs font-normal text-fg-3">
                            {t("admin.supporters.originalAmount", { amount: formatWon(item.amount) })}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge
                          status={item.status}
                          label={`${SUPPORTER_STATUS_KEYS[item.status] ? t(SUPPORTER_STATUS_KEYS[item.status]) : item.status} · ${item.mode === "live" ? t("admin.supporters.modeLive") : item.mode === "test" ? t("admin.supporters.modeTest") : item.mode}`}
                        />
                      </td>
                      <td className="px-3 py-3 text-fg-2">{item.method || "—"}</td>
                      <td className="px-3 py-3">
                        <code className="text-xs text-fg-3">{item.orderId}</code>
                        {item.receiptUrl ? (
                          <a
                            href={item.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 flex items-center gap-1 text-xs font-semibold text-accent"
                          >
                            {t("admin.supporters.receipt")} <ExternalLink size={12} aria-hidden="true" />
                          </a>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 text-xs text-fg-3">
                        {new Date(item.createdAt).toLocaleString(getCurrentUiLocale())}
                        {item.webhookVerifiedAt ? (
                          <div className="mt-1">{t("admin.supporters.webhookVerified")}</div>
                        ) : null}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {item.canResync ? (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void act(item, "resync")}
                              className={adminButtonClass("ghost")}
                            >
                              <RefreshCw size={13} aria-hidden="true" />
                              {t("admin.supporters.resync")}
                            </button>
                          ) : null}
                          {canCancel ? (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void act(item, "cancel")}
                              className={adminButtonClass("danger")}
                            >
                              {t("admin.supporters.cancelAll")}
                            </button>
                          ) : null}
                          {item.visibility === "name" ? (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void togglePublicVisibility(item)}
                              className={adminButtonClass("ghost")}
                            >
                              {item.publicHidden ? t("admin.supporters.restorePublic") : t("admin.supporters.hidePublic")}
                            </button>
                          ) : null}
                          {item.status === "DONE" && item.method === "가상계좌" ? (
                            <span className="max-w-48 text-xs leading-4 text-fg-3">
                              {t("admin.supporters.virtualAccountNote")}
                            </span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableWrap>
        ) : null}
      </AdminCard>
    </div>
  );
}
