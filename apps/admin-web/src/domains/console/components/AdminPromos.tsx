import { Ticket, Plus, Trash2, ToggleLeft, ToggleRight } from "lucide-react";
import { useState, useEffect, useCallback, useRef } from "react";

import { adminButtonClass, adminFetch, formatDate } from "../../../platform/http/admin-console-client";
import { useAdminMutationEpoch } from "../../../platform/http/admin-gate-state";
import { useT } from "../../../shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminDialog, AdminEmptyState, AdminSpinner } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminPromos", ko, en);


export interface PromoItem {
  id: string;
  code: string;
  discountType: "percent" | "fixed";
  discountValue: number;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
}

interface AdminPromosProps {
  userId: string;
}

export function AdminPromos({ userId }: AdminPromosProps) {
  const [promos, setPromos] = useState<PromoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const t = useT();
  const { canWrite, epoch } = useAdminMutationEpoch(userId);

  // New promo modal
  const [showModal, setShowModal] = useState(false);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState(10);
  const [maxUses, setMaxUses] = useState(100);
  const [expiresAt, setExpiresAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Inline delete confirmation (row-level, replaces blocking confirm())
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);

  // Move keyboard focus to the safe (cancel) action and allow Escape to
  // dismiss the inline confirmation.
  useEffect(() => {
    if (!confirmingDeleteId) return;
    cancelDeleteRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmingDeleteId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirmingDeleteId]);

  useEffect(() => {
    setShowModal(false); setConfirmingDeleteId(null); setSubmitting(false); setDeleting(false);
    setCode(""); setDiscountType("percent"); setDiscountValue(10); setMaxUses(100); setExpiresAt(""); setModalError(null);
  }, [canWrite, userId]);

  const openModal = () => {
    if (!canWrite) return;
    setModalError(null);
    setShowModal(true);
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await adminFetch<{ items: PromoItem[] }>("/promos", userId);
      setPromos(res.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("admin.promos.loadError"));
    } finally {
      setLoading(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const authority = epoch.current;
    if (!authority || !code.trim()) return;
    try {
      setSubmitting(true);
      setModalError(null);
      await adminFetch("/promos", userId, {
        method: "POST",
        body: JSON.stringify({
          code,
          discountType,
          discountValue,
          maxUses,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      if (epoch.current !== authority) return;
      setShowModal(false);
      setCode("");
      setDiscountValue(10);
      setMaxUses(100);
      setExpiresAt("");
      void loadData();
    } catch (err) {
      if (epoch.current === authority) setModalError(err instanceof Error ? err.message : t("admin.promos.saveError"));
    } finally {
      if (epoch.current === authority) setSubmitting(false);
    }
  };

  const handleToggle = async (id: string) => {
    const authority = epoch.current;
    if (!authority) return;
    try {
      await adminFetch(`/promos/${id}/toggle`, userId, { method: "POST" });
      if (epoch.current !== authority) return;
      void loadData();
    } catch (err) {
      if (epoch.current === authority) setError(err instanceof Error ? err.message : t("admin.promos.saveError"));
    }
  };

  const handleDelete = async (id: string) => {
    const authority = epoch.current;
    if (!authority) return;
    try {
      setDeleting(true);
      await adminFetch(`/promos/${id}`, userId, { method: "DELETE" });
      if (epoch.current !== authority) return;
      setConfirmingDeleteId(null);
      void loadData();
    } catch (err) {
      if (epoch.current === authority) setError(err instanceof Error ? err.message : t("admin.promos.saveError"));
    } finally {
      if (epoch.current === authority) setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card border border-line p-6 rounded-2xl">
        <div>
          <h2 className="text-xl font-bold text-fg flex items-center gap-2">
            <Ticket className="w-5 h-5 text-accent" aria-hidden="true" />
            {t("admin.promos.title")}
          </h2>
          <p className="text-sm text-fg-3 mt-1">
            {t("admin.promos.desc")}
          </p>
        </div>

        {canWrite && <button
          type="button"
          onClick={openModal}
          className="min-h-11 px-4 py-2 bg-accent hover:bg-accent-2 text-on-accent font-medium rounded-xl text-sm transition-[background-color,border-color,color,transform,opacity] flex items-center gap-2 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          {t("admin.promos.create")}
        </button>}
      </div>
      {!canWrite && <p role="status" className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">{bi("읽기 전용: 프로모션은 조회할 수 있으며 변경은 관리자만 할 수 있어요.", "Read-only: promos are visible; only administrators can change them.")}</p>}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad"
        >
          <span>{error}</span>
          <button
            type="button"
            className={adminButtonClass("ghost")}
            onClick={() => void loadData()}
          >
            {t("admin.ui.retry")}
          </button>
        </div>
      )}

      {loading ? (
        <AdminSpinner />
      ) : error && promos.length === 0 ? null : promos.length === 0 ? (
        <AdminEmptyState icon={<Ticket size={20} />} title={t("admin.promos.empty")}>
          {canWrite && <button
            type="button"
            className={adminButtonClass("accent")}
            onClick={openModal}
          >
            <Plus size={15} aria-hidden="true" /> {t("admin.promos.create")}
          </button>}
        </AdminEmptyState>
      ) : (
        <>
          {(() => {
            let activeCount = 0;
            let exhaustedCount = 0;
            let inactiveCount = 0;
            for (const item of promos) {
              if (item.usedCount >= item.maxUses) exhaustedCount += 1;
              else if (item.isActive) activeCount += 1;
              else inactiveCount += 1;
            }
            return (
              <AdminConsoleVisualHud
                title={bi("프로모션 코드 소진·활성 분포", "Promo code usage & status mix")}
                alertActive={exhaustedCount > 0}
                segments={[
                  { id: "active", label: bi("활성", "Active"), count: activeCount, tone: "good" },
                  { id: "exhausted", label: bi("한도 소진", "Exhausted"), count: exhaustedCount, tone: "warn" },
                  { id: "inactive", label: bi("비활성", "Inactive"), count: inactiveCount, tone: "muted" },
                ]}
              />
            );
          })()}
          <div className="bg-card border border-line rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-sm text-fg-2">
              <thead className="bg-panel text-fg-3 font-medium uppercase text-xs border-b border-line">
                <tr>
                  <th scope="col" className="p-4">{t("admin.promos.thCode")}</th>
                  <th scope="col" className="p-4">{t("admin.promos.thBenefit")}</th>
                  <th scope="col" className="p-4">{t("admin.promos.thUsage")}</th>
                  <th scope="col" className="p-4">{t("admin.plans.tableHeaderStatus")}</th>
                  <th scope="col" className="p-4">{t("admin.campaigns.endsAt")}</th>
                  {canWrite && <th scope="col" className="p-4 text-right">{t("admin.plans.tableHeaderAction")}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {promos.map((item) => {
                  const usagePct = Math.min(100, Math.round((item.usedCount / Math.max(1, item.maxUses)) * 100));
                  const isExhausted = item.usedCount >= item.maxUses;
                  return (
                    <tr key={item.id} className="hover:bg-raised/30 transition-colors">
                      <td className="p-4 font-mono font-bold text-accent">{item.code}</td>
                      <td className="p-4 font-semibold text-fg">
                        {item.discountType === "percent"
                          ? `${item.discountValue}%`
                          : `₩${item.discountValue.toLocaleString()}`}
                      </td>
                      <td className="p-4 text-fg-2">
                        <div className="min-w-24 space-y-1">
                          <span className="block tabular-nums">{item.usedCount} / {item.maxUses}</span>
                          <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-panel">
                            <div
                              className={isExhausted ? "h-full rounded-full bg-warn" : "h-full rounded-full bg-accent"}
                              style={{ width: `${usagePct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="p-4">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            item.isActive
                              ? "bg-good/20 text-good border border-good/30"
                              : "bg-raised text-fg-3 border border-line-strong"
                          }`}
                        >
                          {item.isActive ? t("admin.plans.statusActive") : t("admin.plans.statusInactive")}
                        </span>
                      </td>
                      <td className="p-4 text-fg-3 text-xs font-mono">
                        {item.expiresAt ? formatDate(item.expiresAt) : "Unlimited"}
                      </td>
                      {canWrite && <td className="p-4 text-right">
                        {confirmingDeleteId === item.id ? (
                          <div
                            role="alert"
                            className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-bad/30 bg-bad/10 p-2"
                          >
                            <span className="text-xs text-bad">
                              {t("admin.promos.confirmDelete")}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item.id)}
                              disabled={deleting}
                              className="min-h-11 px-3 py-1.5 bg-bad hover:bg-bad/90 disabled:opacity-60 text-on-scrim font-medium rounded-lg text-xs transition-colors"
                            >
                              {t("admin.promos.confirmDeleteButton")}
                            </button>
                            <button
                              type="button"
                              ref={cancelDeleteRef}
                              onClick={() => setConfirmingDeleteId(null)}
                              disabled={deleting}
                              className="min-h-11 px-3 py-1.5 bg-raised hover:bg-raised/80 text-fg-2 rounded-lg text-xs font-medium transition-colors"
                            >
                              {t("admin.plans.cancel")}
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => void handleToggle(item.id)}
                              aria-label={item.isActive ? t("admin.promos.toggleDeactivate") : t("admin.promos.toggleActivate")}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center text-fg-3 hover:text-fg rounded-lg hover:bg-raised transition-colors"
                            >
                              {item.isActive ? (
                                <ToggleRight className="w-5 h-5 text-good" aria-hidden="true" />
                              ) : (
                                <ToggleLeft className="w-5 h-5 text-fg-3" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingDeleteId(item.id)}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center text-bad hover:bg-bad/10 rounded-lg transition-colors"
                              aria-label={t("admin.promos.confirmDelete")}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AdminDialog
        open={canWrite && showModal}
        onClose={() => setShowModal(false)}
        title={t("admin.promos.modalTitle")}
        size="sm"
        busy={submitting}
      >
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          {modalError && (
            <div role="alert" className="p-4 bg-bad/10 border border-bad/20 text-bad rounded-xl text-sm">
              {modalError}
            </div>
          )}

          <div>
            <label htmlFor="promo-code" className="text-xs font-medium text-fg-3 block mb-1">{t("admin.promos.inputCode")}</label>
            <input
              id="promo-code"
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="WELCOME2026"
              className="min-h-11 w-full bg-canvas border border-line rounded-xl px-3 py-2 text-sm text-fg focus:outline-none focus:border-accent font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="promo-discount-type" className="text-xs font-medium text-fg-3 block mb-1">{t("admin.promos.inputType")}</label>
              <select
                id="promo-discount-type"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percent" | "fixed")}
                className="min-h-11 w-full bg-canvas border border-line rounded-xl px-3 py-2 text-sm text-fg focus:outline-none focus:border-accent"
              >
                <option value="percent">{t("admin.promos.typePercent")}</option>
                <option value="fixed">{t("admin.promos.typeFixed")}</option>
              </select>
            </div>

            <div>
              <label htmlFor="promo-discount-val" className="text-xs font-medium text-fg-3 block mb-1">
                {discountType === "percent" ? t("admin.promos.inputValuePercent") : t("admin.promos.inputValueFixed")}
              </label>
              <input
                id="promo-discount-val"
                type="number"
                required
                min={1}
                value={discountValue}
                onChange={(e) => setDiscountValue(Number(e.target.value))}
                className="min-h-11 w-full bg-canvas border border-line rounded-xl px-3 py-2 text-sm text-fg focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="promo-max-uses" className="text-xs font-medium text-fg-3 block mb-1">{t("admin.promos.inputMaxUses")}</label>
              <input
                id="promo-max-uses"
                type="number"
                required
                min={1}
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value))}
                className="min-h-11 w-full bg-canvas border border-line rounded-xl px-3 py-2 text-sm text-fg focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="promo-expires-at" className="text-xs font-medium text-fg-3 block mb-1">{t("admin.promos.inputExpiresAt")}</label>
              <input
                id="promo-expires-at"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="min-h-11 w-full bg-canvas border border-line rounded-xl px-3 py-2 text-sm text-fg focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className={adminButtonClass("ghost")}
            >
              {t("admin.plans.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={adminButtonClass("accent")}
            >
              {submitting ? t("admin.announcements.submitting") : t("admin.promos.submit")}
            </button>
          </div>
        </form>
      </AdminDialog>
    </div>
  );
}
