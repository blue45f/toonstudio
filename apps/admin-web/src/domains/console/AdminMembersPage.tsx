import {
  ArrowLeft,
  Ban,
  Download,
  Filter,
  RefreshCw,
  RotateCcw,
  Search,
  UsersRound,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";


import {
  adminButtonClass, adminFetch,
  downloadAdminFile,
} from "../../platform/http/admin-console-client";
import { useAdminGate, useAdminToast } from "../../platform/http/admin-gate-state";
import { ReadRequestScope } from "../../platform/http/web-api";
import { useI18n, useT } from "../../shared/lib/i18n";
import {
  translateCurrentStaticSourceText,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision
} from "../../shared/lib/i18n-bilingual-copy";
import { cn } from "../../shared/lib/utils";
import Link, { Container, useDocumentTitle } from "../../shared/ui/primitives";

import {
  buildMemberCsv,
  buildMemberQuery,
  canManageAdminMembers,
  getAdminAdvancedCopy,
  getPageCount,
  interpolateCount,
  toggleVisibleMemberSelection,
  type MemberRole,
  type MemberSort,
  type MemberStatus,
} from "./admin-console-model";
import { loadAdminI18nLocale } from "./admin-i18n-loader";
import { type MemberDetails, type MemberListResponse, type MemberRow, type PendingMemberAction } from "./components/admin-members-types";
import { AdminEmptyState, AdminGateFallback } from "./components/admin-ui";
import { AdminConsoleVisualHud } from "./components/AdminConsoleVisualHud";
import { AdminMemberDialogs } from "./components/AdminMemberDialogs";
import { AdminMemberTable } from "./components/AdminMemberTable";
import { AdminMemberTestAccountBadge, AdminMemberTestAccountPanel } from "./components/AdminMemberTestAccountPanel";
import { AdminToastProvider } from "./components/AdminToast";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminMembersPage", ko, en);

export function AdminMembersPage() {
  useBilingualI18nRevision();
  const t = useT();
  const lang = useI18n((state) => state.lang);
  useDocumentTitle(t("admin.members.title"));
  const { gate, uid } = useAdminGate();

  useEffect(() => {
    void loadAdminI18nLocale(lang);
  }, [lang]);

  return (
    <AdminToastProvider>
      <Container size="wide" className="py-10">
        <header className="mb-8">
          <p className="eyebrow flex items-center gap-1.5 text-accent [word-break:keep-all]">
            <UsersRound size={13} /> {t("admin.members.eyebrow")}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight [word-break:keep-all] sm:text-4xl">
            {t("admin.members.title")}
          </h1>
          <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-fg-3 [word-break:keep-all]">
            {t("admin.members.desc")}
          </p>
          <Link
            href="/admin"
            className="mt-3 inline-flex min-h-11 items-center gap-1 text-xs font-medium text-accent [word-break:keep-all]"
          >
            <ArrowLeft size={13} />
            {t("admin.members.backToConsole")}
          </Link>
        </header>

        <AdminGateFallback gate={gate} />
        {gate.kind === "admin" && uid ? (
          <MemberBoard
            key={`${uid}:${gate.me.role}`}
            uid={uid}
            selfId={gate.me.id}
            canManageMembers={canManageAdminMembers(gate.me.role)}
          />
        ) : null}
      </Container>
    </AdminToastProvider>
  );
}

function MemberBoard({ uid, selfId, canManageMembers }: {
  uid: string;
  selfId: string;
  canManageMembers: boolean;
}) {
  useBilingualI18nRevision();
  const [listRequests] = useState(() => new ReadRequestScope());
  const [detailRequests] = useState(() => new ReadRequestScope());
  const [refreshRevision, setRefreshRevision] = useState(0);
  const actionLock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listRequests.cancel();
      detailRequests.cancel();
    };
  }, [listRequests, detailRequests]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [meta, setMeta] = useState<MemberListResponse["meta"]>({
    limit: 25,
    offset: 0,
    total: 0,
    hasMore: false,
    generatedAt: "",
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [queryText, setQueryText] = useState("");
  const [roleFilter, setRoleFilter] = useState<MemberRole | "all">("all");
  const [statusFilter, setStatusFilter] =
    useState<MemberStatus | "all">("all");
  const [sort, setSort] = useState<MemberSort>("created_desc");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingAction, setPendingAction] =
    useState<PendingMemberAction | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [detailMember, setDetailMember] = useState<MemberRow | null>(null);
  const [detail, setDetail] = useState<MemberDetails | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminAdvancedCopy(lang);
  const { showToast } = useAdminToast();

  const roles: Array<{ value: MemberRole; label: string }> = [
    { value: "user", label: t("admin.members.roleUser") },
    { value: "creator", label: t("admin.members.roleCreator") },
    { value: "operator", label: t("admin.members.roleOperator") },
    { value: "admin", label: t("admin.members.roleAdmin") },
  ];

  const statusLabels: Record<MemberStatus, string> = {
    active: t("admin.members.statusActive"),
    suspended: t("admin.members.statusSuspended"),
    deleted: t("admin.members.statusDeleted"),
    merged: t("admin.members.statusMerged"),
  };

  useEffect(() => {
    const timer = globalThis.setTimeout(() => {
      setQueryText(searchText.trim());
      setPage(1);
    }, 250);
    return () => globalThis.clearTimeout(timer);
  }, [searchText]);

  const filters = useMemo(
    () => ({
      q: queryText,
      role: roleFilter,
      status: statusFilter,
      sort,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
    [page, pageSize, queryText, roleFilter, sort, statusFilter],
  );

  const loadMembers = useCallback(
    async (background = false) => {
      const request = listRequests.begin();
      if (background) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const query = buildMemberQuery(filters);
        const response = await adminFetch<MemberListResponse>(
          `/users?${query}`,
          uid,
          { signal: request.signal },
        );
        if (!request.isCurrent()) return;
        const totalPages = getPageCount(response.meta.total, pageSize);
        if (page > totalPages) {
          setPage(totalPages);
          return;
        }
        const items = response.items ?? [];
        setMembers(items);
        setMeta(response.meta);
        const visibleIds = new Set(items.filter(
          (member) => canManageMembers && member.id !== selfId && member.status !== "deleted" && member.status !== "merged",
        ).map((member) => member.id));
        setSelectedIds((current) => new Set(
          [...current].filter((id) => canManageMembers && visibleIds.has(id)),
        ));
      } catch (requestError) {
        if (!request.isCurrent()) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : bi("회원 목록을 불러오지 못했어요.", "Could not load members."),
        );
      } finally {
        if (request.isCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canManageMembers, filters, listRequests, page, pageSize, selfId, t, uid],
  );

  useEffect(() => {
    void loadMembers(false);
    return () => listRequests.cancel();
  }, [listRequests, loadMembers, refreshRevision]);

  // Selection belongs to the visible query, never to a hidden previous page.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filters, canManageMembers]);

  const selectableIds = useMemo(
    () =>
      members
        .filter(
          (member) => canManageMembers && member.id !== selfId && member.status !== "deleted" && member.status !== "merged",
        )
        .map((member) => member.id),
    [canManageMembers, members, selfId],
  );
  const allVisibleSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedIds.has(id));
  const pageCount = getPageCount(meta.total, pageSize);

  const resetFilters = () => {
    setSearchText("");
    setQueryText("");
    setRoleFilter("all");
    setStatusFilter("all");
    setSort("created_desc");
    setPage(1);
    setSelectedIds(new Set());
  };

  const openAction = (action: PendingMemberAction) => {
    if (!canManageMembers || actionLock.current || loading || refreshing) return;
    if (action.kind !== "bulk" && (
      action.member.id === selfId
      || action.member.status === "deleted"
      || action.member.status === "merged"
    )) return;
    if (action.kind === "bulk" && (
      action.memberIds.length === 0 || action.memberIds.length > 200 ||
      action.memberIds.some((id) => !selectableIds.includes(id))
    )) return;
    setActionReason(
      action.kind === "status" && action.status === "suspended"
        ? action.member.suspensionReason ?? ""
        : "",
    );
    setPendingAction(action);
  };

  const closeAction = () => {
    if (actionLock.current) return;
    setPendingAction(null);
    setActionReason("");
  };

  const performAction = async () => {
    if (!pendingAction || !canManageMembers || actionLock.current) return;
    // State updates are batched. The ref closes the same-render double-click gap.
    actionLock.current = true;
    setActionBusy(true);
    try {
      if (pendingAction.kind === "role") {
        await adminFetch(
          `/users/${encodeURIComponent(pendingAction.member.id)}/role`,
          uid,
          {
            method: "POST",
            body: JSON.stringify({ role: pendingAction.role }),
          },
        );
        if (!mounted.current) return;
        showToast(copy.members.updateSuccess);
      } else if (pendingAction.kind === "status") {
        await adminFetch(
          `/users/${encodeURIComponent(pendingAction.member.id)}/status`,
          uid,
          {
            method: "POST",
            body: JSON.stringify({
              status: pendingAction.status,
              reason: actionReason,
            }),
          },
        );
        if (!mounted.current) return;
        showToast(copy.members.updateSuccess);
      } else if (pendingAction.kind === "delete") {
        await adminFetch(
          `/users/${encodeURIComponent(pendingAction.member.id)}`,
          uid,
          {
            method: "DELETE",
            body: JSON.stringify({ reason: actionReason }),
          },
        );
        if (!mounted.current) return;
        setSelectedIds((current) => {
          const next = new Set(current);
          next.delete(pendingAction.member.id);
          return next;
        });
        showToast(copy.members.updateSuccess);
      } else {
        const response = await adminFetch<{ count: number }>(
          "/users/bulk-status",
          uid,
          {
            method: "POST",
            body: JSON.stringify({
              userIds: pendingAction.memberIds,
              status: pendingAction.status,
              reason: actionReason,
            }),
          },
        );
        if (!mounted.current) return;
        setSelectedIds(new Set());
        showToast(
          interpolateCount(copy.members.bulkSuccess, response.count),
        );
      }

      if (!mounted.current) return;
      setPendingAction(null);
      setActionReason("");
      // Use the current render's filters, not the mutation's stale closure.
      setRefreshRevision((value) => value + 1);
    } catch (requestError) {
      if (!mounted.current) return;
      showToast(
        t("admin.members.title"),
        requestError instanceof Error
          ? requestError.message
          : copy.members.destructiveWarning,
        "error",
      );
    } finally {
      actionLock.current = false;
      if (mounted.current) setActionBusy(false);
    }
  };

  const closeDetails = () => {
    detailRequests.cancel();
    setDetailMember(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  };

  const openDetails = async (member: MemberRow) => {
    const request = detailRequests.begin();
    setDetailMember(member);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const response = await adminFetch<MemberDetails>(
        `/users/${encodeURIComponent(member.id)}/details`,
        uid,
        { signal: request.signal },
      );
      if (request.isCurrent()) setDetail(response);
    } catch (requestError) {
      if (!request.isCurrent()) return;
      setDetailError(
        requestError instanceof Error
          ? requestError.message
          : copy.members.emptyDetail,
      );
    } finally {
      if (request.isCurrent()) setDetailLoading(false);
    }
  };

  const exportCsv = () => {
    if (loading || refreshing || error) return;
    try {
      const csv = buildMemberCsv(members);
      downloadAdminFile(
        `members-page-${page}-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
        "text/csv;charset=utf-8",
      );
      showToast(copy.members.exportSuccess);
    } catch (requestError) {
      showToast(
        copy.members.exportError,
        requestError instanceof Error ? requestError.message : undefined,
        "error",
      );
    }
  };

  const actionTitle = (() => {
    if (!pendingAction) return "";
    if (pendingAction.kind === "role") return copy.members.roleChangeTitle;
    if (pendingAction.kind === "delete") return copy.members.deleteTitle;
    if (pendingAction.kind === "bulk") {
      return pendingAction.status === "suspended"
        ? copy.members.bulkSuspendTitle
        : copy.members.bulkRestoreTitle;
    }
    return pendingAction.status === "suspended"
      ? copy.members.suspendTitle
      : copy.members.restoreTitle;
  })();

  const actionSubject = (() => {
    if (!pendingAction) return "";
    if (pendingAction.kind === "bulk") {
      return interpolateCount(
        copy.members.selectedCount,
        pendingAction.memberIds.length,
      );
    }
    return (
      pendingAction.member.name ??
      pendingAction.member.email ??
      pendingAction.member.id
    );
  })();

  return (
    <div className="flex flex-col gap-4" aria-busy={loading || refreshing}>
      {!canManageMembers ? (
        <p role="status" className="rounded-xl border border-line bg-card/70 p-3 text-sm text-fg-2 [word-break:keep-all]">
          {bi("읽기 전용: 회원 조회와 내보내기는 가능하며, 역할·상태·삭제 변경은 관리자만 할 수 있어요.", "Read only: you can view and export members. Only administrators can change roles, account status, or delete members.")}
        </p>
      ) : null}
      <section className="rounded-2xl border border-line bg-card/70 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="flex-1">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
              <Filter size={13} />
              {copy.members.filtersTitle}
            </p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <label className="relative">
                <span className="sr-only">
                  {t("admin.members.searchPlaceholder")}
                </span>
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3"
                />
                <input
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  maxLength={80}
                  placeholder={t("admin.members.searchPlaceholder")}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas pl-9 pr-3 text-sm outline-none focus:border-accent/60"
                />
              </label>

              <label>
                <span className="sr-only">{t("admin.members.colRole")}</span>
                <select
                  value={roleFilter}
                  onChange={(event) => {
                    setRoleFilter(
                      event.target.value as MemberRole | "all",
                    );
                    setPage(1);
                  }}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm outline-none focus:border-accent/60"
                >
                  <option value="all">{copy.members.roleAll}</option>
                  {roles.map((role) => (
                    <option key={role.value} value={role.value}>
                      {role.label}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span className="sr-only">{t("admin.members.colStatus")}</span>
                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(
                      event.target.value as MemberStatus | "all",
                    );
                    setPage(1);
                  }}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm outline-none focus:border-accent/60"
                >
                  <option value="all">{copy.members.statusAll}</option>
                  {(Object.keys(statusLabels) as MemberStatus[]).map(
                    (status) => (
                      <option key={status} value={status}>
                        {statusLabels[status]}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <label>
                <span className="sr-only">{translateCurrentStaticSourceText("domains.admin.AdminMembersPage", "en", "Sort")}</span>
                <select
                  value={sort}
                  onChange={(event) => {
                    setSort(event.target.value as MemberSort);
                    setPage(1);
                  }}
                  className="min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-sm outline-none focus:border-accent/60"
                >
                  <option value="created_desc">
                    {copy.members.sortNewest}
                  </option>
                  <option value="created_asc">
                    {copy.members.sortOldest}
                  </option>
                  <option value="name_asc">
                    {copy.members.sortNameAsc}
                  </option>
                  <option value="name_desc">
                    {copy.members.sortNameDesc}
                  </option>
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className={adminButtonClass("ghost")}
            >
              <RotateCcw size={14} />
              {copy.members.resetFilters}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={loading || refreshing || !!error || members.length === 0}
              className={adminButtonClass("ghost")}
            >
              <Download size={14} />
              {copy.members.exportFiltered}
            </button>
            <button
              type="button"
              onClick={() => void loadMembers(true)}
              disabled={refreshing}
              className={adminButtonClass("ghost")}
            >
              <RefreshCw
                size={14}
                className={cn(refreshing && "animate-spin")}
              />
              {t("admin.members.refresh")}
            </button>
          </div>
        </div>
      </section>

      {!loading && members.length > 0 ? (
        <AdminConsoleVisualHud
          title={bi("현재 페이지 회원 상태 분포", "Visible member status distribution")}
          alertActive={Boolean(error)}
          segments={[
            {
              id: "active",
              label: statusLabels.active,
              count: members.filter((m) => m.status === "active").length,
              tone: "good",
            },
            {
              id: "suspended",
              label: statusLabels.suspended,
              count: members.filter((m) => m.status === "suspended").length,
              tone: "warn",
            },
            {
              id: "selected",
              label: bi("선택됨", "Selected"),
              count: selectedIds.size,
              tone: "muted",
            },
          ]}
        />
      ) : null}

      <div className="flex flex-col gap-2 rounded-xl border border-line bg-card/50 px-3 py-2 sm:flex-row sm:items-center">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2 [word-break:keep-all]">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            onChange={() =>
              setSelectedIds((current) =>
                toggleVisibleMemberSelection(current, selectableIds),
              )
            }
            disabled={!canManageMembers || actionBusy || loading || refreshing || selectableIds.length === 0}
            className="size-4 shrink-0 rounded border-line accent-accent"
          />
          {copy.members.selectPage}
        </label>

        <span className="text-xs tabular-nums text-fg-3 [word-break:keep-all]">
          {interpolateCount(copy.members.totalCount, meta.total)}
          {selectedIds.size > 0
            ? ` · ${interpolateCount(
                copy.members.selectedCount,
                selectedIds.size,
              )}`
            : ""}
        </span>

        {canManageMembers && selectedIds.size > 0 ? (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <button
              type="button"
              className={adminButtonClass("ghost")}
              disabled={actionBusy || loading || refreshing}
              onClick={() =>
                openAction({
                  kind: "bulk",
                  memberIds: [...selectedIds],
                  status: "active",
                })
              }
            >
              <RotateCcw size={13} />
              {copy.members.bulkRestore}
            </button>
            <button
              type="button"
              className={adminButtonClass("danger")}
              disabled={actionBusy || loading || refreshing}
              onClick={() =>
                openAction({
                  kind: "bulk",
                  memberIds: [...selectedIds],
                  status: "suspended",
                })
              }
            >
              <Ban size={13} />
              {copy.members.bulkSuspend}
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <p
          className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-xs text-bad [word-break:keep-all]"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="skeleton h-16 rounded-xl" />
          ))}
        </div>
      ) : error && members.length === 0 ? null : members.length === 0 ? (
        <AdminEmptyState icon={<UsersRound size={20} />} title={t("admin.members.empty")} />
      ) : (
        <AdminMemberTable
          members={members}
          selfId={selfId}
          canManageMembers={canManageMembers}
          actionBusy={actionBusy}
          refreshing={refreshing}
          loading={loading}
          selectedIds={selectedIds}
          setSelectedIds={setSelectedIds}
          roles={roles}
          statusLabels={statusLabels}
          copy={copy}
          t={t}
          openDetails={openDetails}
          openAction={openAction}
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          setPage={setPage}
          setPageSize={setPageSize}
        />
      )}

      <AdminMemberDialogs
        uid={uid}
        canManageMembers={canManageMembers}
        copy={copy}
        t={t}
        roles={roles}
        statusLabels={statusLabels}
        pendingAction={pendingAction}
        actionTitle={actionTitle}
        actionSubject={actionSubject}
        actionReason={actionReason}
        setActionReason={setActionReason}
        actionBusy={actionBusy}
        closeAction={closeAction}
        performAction={performAction}
        detailMember={detailMember}
        detail={detail}
        detailLoading={detailLoading}
        detailError={detailError}
        closeDetails={closeDetails}
        onTestAccountUpdated={(targetId, value) => {
          setDetail((current) => current?.user.id === targetId ? { ...current, user: { ...current.user, isTestAccount: value } } : current);
          setMembers((current) => current.map((member) => member.id === targetId ? { ...member, isTestAccount: value } : member));
          showToast("계정 구분을 저장했어요.");
        }}
      />
    </div>
  );
}

export { AdminMemberTestAccountBadge, AdminMemberTestAccountPanel };
