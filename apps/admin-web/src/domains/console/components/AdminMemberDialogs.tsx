import { adminButtonClass, formatNum, formatWon } from "../../../platform/http/admin-console-client";
import { translateCurrentStaticSourceText, type TranslationResolver } from "../../../shared/lib/i18n";

import {
  formatMemberDate,
  type MemberDetails,
  type MemberRow,
  type PendingMemberAction,
} from "./admin-members-types";
import { AdminDialog } from "./admin-ui";
import { AdminMemberTestAccountPanel } from "./AdminMemberTestAccountPanel";

import type { AdminAdvancedCopy, MemberRole, MemberStatus } from "../admin-console-model";

interface DialogProps {
  uid: string;
  canManageMembers: boolean;
  copy: AdminAdvancedCopy;
  t: TranslationResolver;
  roles: readonly { value: MemberRole; label: string }[];
  statusLabels: Record<MemberStatus, string>;
  pendingAction: PendingMemberAction | null;
  actionTitle: string;
  actionSubject: string;
  actionReason: string;
  setActionReason: (value: string) => void;
  actionBusy: boolean;
  closeAction: () => void;
  performAction: () => Promise<void>;
  detailMember: MemberRow | null;
  detail: MemberDetails | null;
  detailLoading: boolean;
  detailError: string | null;
  closeDetails: () => void;
  onTestAccountUpdated: (targetId: string, value: boolean) => void;
}

export function AdminMemberDialogs({
  uid, canManageMembers, copy, t, roles, statusLabels,
  pendingAction, actionTitle, actionSubject, actionReason, setActionReason, actionBusy, closeAction, performAction,
  detailMember, detail, detailLoading, detailError, closeDetails, onTestAccountUpdated,
}: DialogProps) {
  const isDangerAction =
    pendingAction?.kind === "delete"
    || (pendingAction?.kind !== "role" && pendingAction?.status === "suspended");

  return (
    <>
      <AdminDialog
        open={pendingAction != null}
        onClose={closeAction}
        title={actionTitle}
        description={`${actionSubject} · ${copy.members.destructiveWarning}`}
        busy={actionBusy}
        closeLabel={copy.common.close}
        footer={
          <>
            <button type="button" className={adminButtonClass("ghost")} onClick={closeAction} disabled={actionBusy}>
              {copy.common.cancel}
            </button>
            <button
              type="button"
              className={adminButtonClass(isDangerAction ? "danger" : "accent")}
              onClick={() => void performAction()}
              disabled={!canManageMembers || actionBusy}
            >
              {actionBusy ? copy.common.saving : copy.common.confirm}
            </button>
          </>
        }
      >
        {pendingAction?.kind === "role" ? (
          <div className="rounded-xl border border-line bg-panel/60 p-4 text-sm text-fg-2">
            {roles.find((r) => r.value === pendingAction.member.role)?.label ?? pendingAction.member.role}
            {" → "}
            <strong className="text-fg">{roles.find((r) => r.value === pendingAction.role)?.label ?? pendingAction.role}</strong>
          </div>
        ) : (
          <label className="flex flex-col gap-2">
            <span className="text-xs font-medium text-fg-2">{copy.members.actionReason}</span>
            <textarea
              value={actionReason}
              disabled={actionBusy}
              onChange={(e) => setActionReason(e.target.value)}
              maxLength={300}
              rows={4}
              placeholder={copy.members.actionReasonOptional}
              className="w-full resize-y rounded-xl border border-line bg-canvas px-3 py-2 text-sm outline-none focus:border-accent/60"
            />
            <span className="text-right text-xs text-fg-3">{actionReason.length}/300</span>
          </label>
        )}
      </AdminDialog>

      <AdminDialog
        open={detailMember != null}
        onClose={closeDetails}
        title={copy.members.detailsTitle}
        description={detailMember ? detailMember.name ?? detailMember.email ?? detailMember.id : undefined}
        size="lg"
        closeLabel={copy.common.close}
        footer={<button type="button" className={adminButtonClass("ghost")} onClick={closeDetails}>{copy.common.close}</button>}
      >
        {detailLoading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="skeleton h-24 rounded-xl" />
            <div className="skeleton h-24 rounded-xl" />
          </div>
        ) : detailError || !detail ? (
          <p className="rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad">{detailError ?? copy.members.emptyDetail}</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-3">
            <section className="rounded-xl border border-line bg-panel/50 p-4 md:col-span-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-3">{copy.members.accountSection}</h3>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-fg-3">ID</dt><dd className="mt-1 break-all text-fg">{detail.user.id}</dd></div>
                <div><dt className="text-xs text-fg-3">{t("admin.members.colRole")}</dt><dd className="mt-1 text-fg">{detail.user.role}</dd></div>
                <div><dt className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.admin.AdminMembersPage", "en", "Email")}</dt><dd className="mt-1 break-all text-fg">{detail.user.email ?? "—"}</dd></div>
                <div><dt className="text-xs text-fg-3">{t("admin.members.colStatus")}</dt><dd className="mt-1 text-fg">{statusLabels[detail.user.status]}</dd></div>
                <div><dt className="text-xs text-fg-3">{t("admin.members.colJoined")}</dt><dd className="mt-1 text-fg">{formatMemberDate(detail.user.createdAt)}</dd></div>
                <div><dt className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.admin.AdminMembersPage", "en", "Bio")}</dt><dd className="mt-1 whitespace-pre-wrap text-fg">{detail.user.bio ?? "—"}</dd></div>
              </dl>
              <div className="mt-4">
                <AdminMemberTestAccountPanel
                  actorId={uid}
                  targetId={detail.user.id}
                  targetName={detail.user.name ?? detail.user.id}
                  value={detail.user.isTestAccount}
                  canManage={canManageMembers && detail.user.status === "active"}
                  onUpdated={onTestAccountUpdated}
                />
              </div>
            </section>

            <section className="rounded-xl border border-line bg-panel/50 p-4 md:col-span-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-3">계정 연결 · 통합 이력</h3>
              <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <div><p className="text-xs text-fg-3">연결된 로그인</p><p className="mt-1 text-fg">{detail.identity.linkedProviders.join(" · ") || "이메일/비밀번호"}</p></div>
                <div><p className="text-xs text-fg-3">Canonical account</p><p className="mt-1 break-all text-fg">{detail.identity.mergedIntoUserId ?? detail.user.id}</p></div>
              </div>
              {detail.identity.mergeHistory.length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="text-fg-3">
                      <tr><th scope="col" className="pb-2 pr-3 font-medium">상태</th><th scope="col" className="pb-2 pr-3 font-medium">Source → Target</th><th scope="col" className="pb-2 pr-3 font-medium">완료</th><th scope="col" className="pb-2 font-medium">정리 결과</th></tr>
                    </thead>
                    <tbody className="divide-y divide-line/60 text-fg-2">
                      {detail.identity.mergeHistory.map((m) => {
                        const transferred = typeof m.summary?.transferredRecordCount === "number" ? m.summary.transferredRecordCount : null;
                        const dedup = typeof m.summary?.deduplicatedRecordCount === "number" ? m.summary.deduplicatedRecordCount : null;
                        return (
                          <tr key={m.id}>
                            <td className="py-2 pr-3">{m.status}</td>
                            <td className="max-w-72 break-all py-2 pr-3">{m.sourceUserId} → {m.targetUserId ?? "—"}</td>
                            <td className="whitespace-nowrap py-2 pr-3">{formatMemberDate(m.completedAt)}</td>
                            <td className="py-2">{transferred == null ? "—" : `${formatNum(transferred)} 이전 · ${formatNum(dedup ?? 0)} 중복 정리`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-line bg-panel/50 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-3">{copy.members.activitySection}</h3>
              <dl className="mt-3 space-y-3">
                <div className="flex items-center justify-between gap-3"><dt className="text-xs text-fg-3">{copy.members.posts}</dt><dd className="numeral text-lg text-fg">{formatNum(detail.activity.fanPostsCount)}</dd></div>
                <div className="flex items-center justify-between gap-3"><dt className="text-xs text-fg-3">{copy.members.reviews}</dt><dd className="numeral text-lg text-fg">{formatNum(detail.activity.reviewsCount)}</dd></div>
                <div className="flex items-center justify-between gap-3"><dt className="text-xs text-fg-3">{copy.members.ratings}</dt><dd className="numeral text-lg text-fg">{formatNum(detail.activity.ratingsCount)}</dd></div>
                <div className="flex items-center justify-between gap-3 border-t border-line pt-3"><dt className="text-xs text-fg-3">{copy.members.paid}</dt><dd className="numeral text-lg text-fg">{formatWon(detail.activity.totalPaidCents)}</dd></div>
              </dl>
            </section>
          </div>
        )}
      </AdminDialog>
    </>
  );
}
