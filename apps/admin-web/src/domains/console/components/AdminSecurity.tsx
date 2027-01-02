import { ShieldCheck, Plus, Trash2, Key, AlertOctagon } from "lucide-react";
import { useState, useEffect, useCallback, useRef } from "react";

import { adminButtonClass, adminFetch, formatDate } from "../../../platform/http/admin-console-client";
import { useAdminMutationEpoch } from "../../../platform/http/admin-gate-state";
import { useT } from "../../../shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminDialog, AdminEmptyState, AdminSpinner } from "./admin-ui";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminSecurity", ko, en);


const IP_RULE_ACTION_LABELS: Readonly<Record<string, string>> = {
  BAN: "차단",
  BLOCK: "차단",
  ALLOW: "허용",
  WARN: "경고",
};

function formatIpRuleAction(action: string): string {
  return IP_RULE_ACTION_LABELS[action.trim().toUpperCase()] ?? action;
}

export interface IpRuleItem {
  id: string;
  ipAddress: string;
  reason: string;
  action: string;
  createdAt: string;
}
interface AdminSecurityProps {
  userId: string;
}

export function AdminSecurity({ userId }: AdminSecurityProps) {
  const { canWrite, epoch } = useAdminMutationEpoch(userId);
  const [ipRules, setIpRules] = useState<IpRuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const t = useT();

  // New IP form
  const [showModal, setShowModal] = useState(false);
  const [ipAddress, setIpAddress] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Inline delete / revoke confirmations (replace blocking confirm())
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const cancelRevokeRef = useRef<HTMLButtonElement>(null);

  // Move keyboard focus to the safe (cancel) action and allow Escape to
  // dismiss whichever inline confirmation is open.
  useEffect(() => {
    if (!confirmingDeleteId && !confirmingRevoke) return;
    (confirmingRevoke ? cancelRevokeRef : cancelDeleteRef).current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfirmingDeleteId(null);
        setConfirmingRevoke(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [confirmingDeleteId, confirmingRevoke]);

  useEffect(() => {
    setConfirmingDeleteId(null);
    setConfirmingRevoke(false);
    setShowModal(false);
    setIpAddress("");
    setReason("");
    setModalError(null);
    setSubmitting(false);
    setDeleting(false);
    setRevoking(false);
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
      const res = await adminFetch<{ items: IpRuleItem[] }>("/security/ip-rules", userId);
      setIpRules(res.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("admin.security.loadError"));
    } finally {
      setLoading(false);
    }
  }, [userId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddIp = async (e: React.FormEvent) => {
    e.preventDefault();
    const authority = epoch.current;
    if (!authority || authority.uid !== userId || !ipAddress.trim()) return;
    try {
      setSubmitting(true);
      setModalError(null);
      await adminFetch("/security/ip-rules", userId, {
        method: "POST",
        body: JSON.stringify({ ipAddress, reason }),
      });
      if (epoch.current !== authority) return;
      setShowModal(false);
      setIpAddress("");
      setReason("");
      void loadData();
    } catch (err) {
      if (epoch.current === authority) setModalError(err instanceof Error ? err.message : t("admin.security.saveError"));
    } finally {
      if (epoch.current === authority) setSubmitting(false);
    }
  };

  const handleDeleteIp = async (id: string) => {
    const authority = epoch.current;
    if (!authority || authority.uid !== userId) return;
    try {
      setDeleting(true);
      await adminFetch(`/security/ip-rules/${id}`, userId, { method: "DELETE" });
      if (epoch.current !== authority) return;
      setConfirmingDeleteId(null);
      void loadData();
    } catch (err) {
      if (epoch.current === authority) setError(err instanceof Error ? err.message : t("admin.security.saveError"));
    } finally {
      if (epoch.current === authority) setDeleting(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    const authority = epoch.current;
    if (!authority || authority.uid !== userId) return;
    try {
      setRevoking(true);
      setNotice(null);
      const res = await adminFetch<{ message: string }>("/system/revoke-sessions", userId, { method: "POST" });
      if (epoch.current !== authority) return;
      setNotice(res.message);
      setConfirmingRevoke(false);
    } catch (err) {
      if (epoch.current === authority) setError(err instanceof Error ? err.message : t("admin.security.saveError"));
    } finally {
      if (epoch.current === authority) setRevoking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-card p-6 sm:flex-row sm:items-center">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-fg">
            <ShieldCheck className="h-5 w-5 text-good" aria-hidden="true" />
            {t("admin.security.title")}
          </h2>
          <p className="mt-1 text-sm text-fg-3">
            {t("admin.security.desc")}
          </p>
        </div>
        {canWrite ? <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setConfirmingRevoke(true)}
            disabled={revoking}
            className="flex min-h-11 items-center gap-2 rounded-xl border border-bad/30 bg-bad/10 px-4 py-2 text-sm font-medium text-bad transition-[background-color,border-color,color,transform] duration-150 hover:bg-bad/20 motion-reduce:transition-none"
          >
            <Key className="h-4 w-4 text-bad" aria-hidden="true" />
            {revoking ? t("admin.security.revoking") : t("admin.security.revokeSessions")}
          </button>
          <button
            type="button"
            onClick={openModal}
            className="flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-on-accent shadow-lg shadow-accent/20 transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent-2 motion-reduce:transition-none"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("admin.security.addIp")}
          </button>
        </div> : <p role="status" className="text-sm text-fg-2">
          {bi("읽기 전용: 접근 제어 규칙은 조회할 수 있고 변경과 세션 만료는 관리자만 할 수 있어요.", "Read-only: access rules are visible; only administrators can modify them or revoke sessions.")}
        </p>}
      </div>

      {canWrite && confirmingRevoke && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-warn/30 bg-warn/10 p-4 text-sm sm:flex-row sm:items-center"
        >
          <p className="flex-1 text-warn">{t("admin.security.confirmRevokeSessions")}</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void handleRevokeAllSessions()}
              disabled={revoking}
              className="min-h-11 rounded-xl bg-bad px-4 py-2 text-sm font-medium text-on-scrim transition-colors hover:bg-bad/90 disabled:opacity-60"
            >
              {revoking ? t("admin.security.revoking") : t("admin.security.confirmRevokeButton")}
            </button>
            <button
              type="button"
              ref={cancelRevokeRef}
              onClick={() => setConfirmingRevoke(false)}
              disabled={revoking}
              className="min-h-11 rounded-xl bg-raised px-4 py-2 text-sm font-medium text-fg-2 transition-colors hover:bg-raised/80"
            >
              {t("admin.plans.cancel")}
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-xl border border-good/20 bg-good/10 p-4 text-sm text-good">
          {notice}
        </div>
      )}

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
      ) : error && ipRules.length === 0 ? null : ipRules.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldCheck size={20} />}
          title={t("admin.security.empty")}
        >
          {canWrite && <button
            type="button"
            className={adminButtonClass("accent")}
            onClick={openModal}
          >
            <Plus size={15} aria-hidden="true" /> {t("admin.security.addIp")}
          </button>}
        </AdminEmptyState>
      ) : (
        <>
          {(() => {
            let banCount = 0;
            let warnCount = 0;
            let allowCount = 0;
            for (const rule of ipRules) {
              const act = rule.action.trim().toUpperCase();
              if (act === "BAN" || act === "BLOCK") banCount += 1;
              else if (act === "WARN") warnCount += 1;
              else allowCount += 1;
            }
            return (
              <AdminConsoleVisualHud
                title={bi("IP 접근 제어 규칙 분포", "IP access control rule mix")}
                alertActive={banCount > 0}
                segments={[
                  { id: "ban", label: bi("차단", "Blocked"), count: banCount, tone: "bad" },
                  { id: "warn", label: bi("경고", "Warning"), count: warnCount, tone: "warn" },
                  { id: "allow", label: bi("허용", "Allowed"), count: allowCount, tone: "good" },
                ]}
              />
            );
          })()}
          <div className="overflow-x-auto rounded-2xl border border-line bg-card">
            <table className="w-full text-left text-sm text-fg-2">
              <thead className="border-b border-line bg-canvas/60 text-xs font-medium uppercase text-fg-3">
                <tr>
                  <th scope="col" className="p-4">{t("admin.security.thIp")}</th>
                  <th scope="col" className="p-4">{t("admin.security.thReason")}</th>
                  <th scope="col" className="p-4">{t("admin.security.thAction")}</th>
                  <th scope="col" className="p-4">{t("admin.security.thDate")}</th>
                  {canWrite && <th scope="col" className="p-4 text-right">{t("admin.plans.tableHeaderAction")}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {ipRules.map((rule) => (
                  <tr key={rule.id} className="transition-colors hover:bg-raised/30">
                    <td className="flex items-center gap-2 p-4 font-mono font-semibold text-fg">
                      <AlertOctagon className="h-4 w-4 text-bad" aria-hidden="true" />
                      {rule.ipAddress}
                    </td>
                    <td className="p-4 text-fg-2">{rule.reason || "—"}</td>
                    <td className="p-4">
                      <span className="rounded-full border border-bad/30 bg-bad/20 px-2.5 py-0.5 text-xs font-semibold text-bad">
                        {formatIpRuleAction(rule.action)}
                      </span>
                    </td>
                    <td className="p-4 text-xs text-fg-3">{formatDate(rule.createdAt)}</td>
                    {canWrite && <td className="p-4 text-right">
                      {confirmingDeleteId === rule.id ? (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-end gap-2 rounded-xl border border-bad/30 bg-bad/10 p-2"
                        >
                          <span className="text-xs text-bad">
                            {t("admin.security.confirmDeleteIp")}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteIp(rule.id)}
                            disabled={deleting}
                            className="min-h-11 rounded-lg bg-bad px-3 py-2 text-xs font-medium text-on-scrim transition-colors hover:bg-bad/90 disabled:opacity-60"
                          >
                            {t("admin.security.confirmDeleteIpButton")}
                          </button>
                          <button
                            type="button"
                            ref={cancelDeleteRef}
                            onClick={() => setConfirmingDeleteId(null)}
                            disabled={deleting}
                            className="min-h-11 rounded-lg bg-raised px-3 py-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised/80"
                          >
                            {t("admin.plans.cancel")}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingDeleteId(rule.id)}
                          className="inline-flex size-11 items-center justify-center rounded-lg text-bad transition-colors hover:bg-bad/10"
                          title={t("admin.security.confirmDeleteIpButton")}
                          aria-label={t("admin.security.confirmDeleteIp")}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AdminDialog
        open={canWrite && showModal}
        onClose={() => setShowModal(false)}
        title={t("admin.security.modalTitle")}
        size="sm"
        busy={submitting}
      >
        <form onSubmit={(e) => void handleAddIp(e)} className="space-y-4">
          {modalError && (
            <div role="alert" className="rounded-xl border border-bad/20 bg-bad/10 p-4 text-sm text-bad">
              {modalError}
            </div>
          )}
          <div>
            <label htmlFor="security-ip" className="mb-1 block text-xs font-medium text-fg-3">
              {t("admin.security.thIp")}
            </label>
            <input
              id="security-ip"
              type="text"
              required
              value={ipAddress}
              onChange={(e) => setIpAddress(e.target.value)}
              placeholder="192.168.1.100"
              className="min-h-11 w-full rounded-xl border border-line bg-canvas p-3 font-mono text-sm text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="security-reason" className="mb-1 block text-xs font-medium text-fg-3">
              {t("admin.security.thReason")}
            </label>
            <input
              id="security-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("admin.security.reasonPlaceholder")}
              className="min-h-11 w-full rounded-xl border border-line bg-canvas p-3 text-sm text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowModal(false)}
              className="min-h-11 rounded-xl bg-raised px-4 py-2 text-sm font-medium text-fg-2 hover:bg-raised/80 disabled:opacity-50"
            >
              {t("admin.plans.cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-xl bg-bad px-4 py-2 text-sm font-medium text-on-scrim shadow-lg shadow-bad/20 hover:bg-bad/90 disabled:opacity-50"
            >
              {submitting ? t("admin.announcements.submitting") : t("admin.security.submitAddIp")}
            </button>
          </div>
        </form>
      </AdminDialog>
    </div>
  );
}
