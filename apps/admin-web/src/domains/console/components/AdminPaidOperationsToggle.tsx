import { useCallback, useEffect, useId, useState } from "react";

import "../admin-i18n-loader";
import { adminButtonClass, adminFetch, type AdminApiError } from "../../../platform/http/admin-console-client";
import { useAdminMutationAllowed } from "../../../platform/http/admin-gate-state";
import { useT } from "../../../shared/lib/i18n";
import { useBilingual } from "../../../shared/lib/i18n-bilingual-copy";

import { AdminCard, AdminSpinner } from "./admin-ui";

interface PaidOperationsState {
  paidOperationsEnabled: boolean;
}

/**
 * 유료 운영 마스터 스위치(어드민 전용).
 */
export function AdminPaidOperationsToggle({ uid }: { uid: string }) {
  const t = useT();
  const bt = useBilingual("AdminPaidOperationsToggle");
  const canWrite = useAdminMutationAllowed(uid);
  const readOnlyId = useId();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await adminFetch<PaidOperationsState>(
        "/membership/paid-operations",
        uid,
      );
      setEnabled(next.paidOperationsEnabled === true);
    } catch (requestError) {
      setError((requestError as AdminApiError).message);
    }
  }, [uid]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async () => {
    if (!canWrite || enabled === null || busy) return;
    const next = !enabled;
    setBusy(true);
    setError("");
    try {
      const saved = await adminFetch<PaidOperationsState>(
        "/membership/paid-operations",
        uid,
        { method: "POST", body: JSON.stringify({ enabled: next }) },
      );
      setEnabled(saved.paidOperationsEnabled === true);
    } catch (requestError) {
      setError((requestError as AdminApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminCard className="border-accent/30">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-[0.14em] text-accent">
            PAID OPERATIONS GATE
          </p>
          <h2 className="mt-1 text-xl font-bold text-fg">
            {t("admin.paidOperations.title")}
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-fg-3">
            {t("admin.paidOperations.desc")}
          </p>
        </div>
        <span
          className={
            "rounded-full border px-3 py-1 text-xs font-bold "
            + (enabled
              ? "border-warn/40 bg-warn/10 text-warn"
              : "border-good/40 bg-good/10 text-good")
          }
        >
          {enabled
            ? t("admin.paidOperations.enabled")
            : t("admin.paidOperations.disabled")}
        </span>
      </div>

      {enabled === null ? (
        error ? (
          <div className="mt-5" role="alert">
            <p className="text-sm text-bad">
              {t("admin.paidOperations.loadFailed")}
            </p>
            <button
              type="button"
              className={`${adminButtonClass("ghost")} mt-3`}
              onClick={() => void load()}
            >
              {t("admin.paidOperations.retry")}
            </button>
          </div>
        ) : (
          <AdminSpinner />
        )
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={
              enabled
                ? t("admin.paidOperations.toggleOff")
                : t("admin.paidOperations.toggleOn")
            }
            disabled={!canWrite || busy}
            aria-describedby={!canWrite ? readOnlyId : undefined}
            onClick={() => void toggle()}
            className={
              "min-h-11 rounded-full border px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60 "
              + (enabled
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2")
            }
          >
            {busy
              ? t("admin.paidOperations.saving")
              : enabled
                ? t("admin.paidOperations.toggleOff")
                : t("admin.paidOperations.toggleOn")}
          </button>
          <p className="text-xs leading-4 text-fg-3">
            {t("admin.paidOperations.freeNote")}
          </p>
          {!canWrite && <p id={readOnlyId} className="text-xs text-fg-2">
            {bt("읽기 전용: 유료 운영 상태는 관리자만 변경할 수 있어요.", "Read-only: only administrators can change paid operations.")}
          </p>}
        </div>
      )}
      {enabled !== null && error ? (
        <p role="alert" className="mt-3 text-xs text-bad">
          {t("admin.paidOperations.saveFailed")}
        </p>
      ) : null}
    </AdminCard>
  );
}
