import { Ban, ChevronLeft, ChevronRight, Eye, RotateCcw, Trash2 } from "lucide-react";

import { adminButtonClass, formatNum } from "../../../platform/http/admin-console-client";
import { formatI18nTemplate, translateCurrentStaticSourceText, type TranslationResolver } from "../../../shared/lib/i18n";
import { cn } from "../../../shared/lib/utils";
import {
  toggleMemberSelection,
  type AdminAdvancedCopy,
  type MemberRole,
  type MemberStatus,
} from "../admin-console-model";

import {
  formatMemberDate,
  MEMBER_ROLE_TONE,
  MEMBER_STATUS_TONE,
  type MemberRow,
  type PendingMemberAction,
} from "./admin-members-types";
import { AdminMemberTestAccountBadge } from "./AdminMemberTestAccountPanel";

interface TableProps {
  members: MemberRow[];
  selfId: string;
  canManageMembers: boolean;
  actionBusy: boolean;
  refreshing: boolean;
  loading: boolean;
  selectedIds: Set<string>;
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  roles: readonly { value: MemberRole; label: string }[];
  statusLabels: Record<MemberStatus, string>;
  copy: AdminAdvancedCopy;
  t: TranslationResolver;
  openDetails: (member: MemberRow) => Promise<void>;
  openAction: (action: PendingMemberAction) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  setPageSize: (size: number) => void;
}

export function AdminMemberTable({
  members, selfId, canManageMembers, actionBusy, refreshing, loading,
  selectedIds, setSelectedIds, roles, statusLabels, copy, t, openDetails, openAction,
  page, pageCount, pageSize, setPage, setPageSize,
}: TableProps) {
  return (
    <>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full min-w-[1050px] text-left text-sm">
          <caption className="sr-only">{t("admin.members.title")}</caption>
          <thead>
            <tr className="border-b border-line text-xs uppercase tracking-wide text-fg-3">
              <th scope="col" className="w-12 px-4 py-3 font-medium"><span className="sr-only">{copy.members.selectPage}</span></th>
              <th scope="col" className="px-4 py-3 font-medium">{t("admin.members.colMember")}</th>
              <th scope="col" className="px-4 py-3 font-medium">{t("admin.members.colStatus")}</th>
              <th scope="col" className="px-4 py-3 font-medium">{t("admin.members.colRole")}</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">{t("admin.members.colActivity")}</th>
              <th scope="col" className="px-4 py-3 font-medium">{t("admin.members.colJoined")}</th>
              <th scope="col" className="px-4 py-3 font-medium">{t("admin.members.colActions")}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.id === selfId;
              const locked = !canManageMembers || actionBusy || refreshing || isSelf || member.status === "deleted" || member.status === "merged";
              return (
                <tr key={member.id} className={cn("border-b border-line/60 last:border-b-0", selectedIds.has(member.id) && "bg-accent/5")}>
                  <td className="px-4 py-3 align-top">
                    <input type="checkbox" checked={selectedIds.has(member.id)} onChange={() => setSelectedIds((c) => toggleMemberSelection(c, member.id))} disabled={locked} aria-label={member.name ?? member.email ?? member.id} className="mt-1 size-4 rounded border-line accent-accent" />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-medium text-fg">
                      {member.name ?? "—"}
                      <span className="ml-2"><AdminMemberTestAccountBadge value={member.isTestAccount} /></span>
                      {isSelf ? <span className="ml-1.5 text-xs text-fg-3">{t("admin.members.selfTag")}</span> : null}
                    </p>
                    <p className="mt-0.5 max-w-xs truncate text-xs text-fg-3">{member.email ?? member.id}</p>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", MEMBER_STATUS_TONE[member.status])}>{statusLabels[member.status]}</span>
                    {member.suspensionReason && member.status === "suspended" ? (
                      <p className="mt-1 max-w-[12rem] truncate text-xs text-fg-3" title={member.suspensionReason}>{member.suspensionReason}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 align-top">
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", MEMBER_ROLE_TONE[member.role])}>{roles.find((item) => item.value === member.role)?.label ?? member.role}</span>
                  </td>
                  <td className="px-4 py-3 text-right align-top text-xs tabular-nums text-fg-2">{formatNum(member.postCount)} / {formatNum(member.reviewCount)}</td>
                  <td className="px-4 py-3 align-top text-xs text-fg-3">{formatMemberDate(member.createdAt)}</td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => void openDetails(member)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs text-fg-2 transition-colors hover:border-accent/45 hover:text-accent">
                        <Eye size={11} />{copy.members.details}
                      </button>
                      <label className="sr-only" htmlFor={formatI18nTemplate(translateCurrentStaticSourceText("domains.admin.AdminMembersPage", "en", "role-{v0}"), { v0: String(member.id) })}>
                        {t("admin.members.colRole")}
                      </label>
                      <select
                        id={formatI18nTemplate(translateCurrentStaticSourceText("domains.admin.AdminMembersPage", "en", "role-{v0}"), { v0: String(member.id) })}
                        value={member.role}
                        disabled={locked}
                        onChange={(e) => openAction({ kind: "role", member, role: e.target.value as MemberRole })}
                        className="min-h-9 rounded-lg border border-line bg-card px-2 text-xs text-fg outline-none focus:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                      </select>
                      {member.status === "suspended" ? (
                        <button type="button" onClick={() => openAction({ kind: "status", member, status: "active" })} disabled={!canManageMembers || actionBusy || refreshing || isSelf} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs text-fg-2 hover:border-good/45 hover:text-good disabled:opacity-45">
                          <RotateCcw size={11} />{t("admin.members.restore")}
                        </button>
                      ) : (
                        <button type="button" onClick={() => openAction({ kind: "status", member, status: "suspended" })} disabled={locked} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2 text-xs text-fg-2 hover:border-warn/45 hover:text-warn disabled:opacity-45">
                          <Ban size={11} />{t("admin.members.suspend")}
                        </button>
                      )}
                      <button type="button" onClick={() => openAction({ kind: "delete", member })} disabled={locked} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-bad/30 px-2 text-xs text-bad hover:bg-bad/10 disabled:opacity-45">
                        <Trash2 size={11} />{t("admin.members.delete")}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-card/50 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
        <label className="inline-flex items-center gap-2 text-xs text-fg-3">
          {copy.members.pageSize}
          <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} className="h-9 rounded-lg border border-line bg-canvas px-2 text-xs text-fg">
            {[25, 50, 100, 200].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <span className="min-w-24 text-center text-xs text-fg-3">{copy.members.pageOf.replace("{page}", formatNum(page)).replace("{pages}", formatNum(pageCount))}</span>
          <button type="button" className={adminButtonClass("ghost")} disabled={page <= 1 || loading} onClick={() => setPage((c) => Math.max(1, c - 1))}><ChevronLeft size={14} />{copy.common.previous}</button>
          <button type="button" className={adminButtonClass("ghost")} disabled={page >= pageCount || loading} onClick={() => setPage((c) => Math.min(pageCount, c + 1))}>{copy.common.next}<ChevronRight size={14} /></button>
        </div>
      </div>
    </>
  );
}
