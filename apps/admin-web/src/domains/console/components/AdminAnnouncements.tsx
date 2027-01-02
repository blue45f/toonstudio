import {
  CalendarClock,
  Copy,
  Edit3,
  Megaphone,
  Plus,
  RefreshCw,
  Trash2,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";


import { adminButtonClass, adminFetch, formatDate } from "../../../platform/http/admin-console-client";
import { useAdminToast, useAdminMutationEpoch } from "../../../platform/http/admin-gate-state";
import { useI18n, useT } from "../../../shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "../../../shared/lib/i18n-bilingual-copy";
import { cn } from "../../../shared/lib/utils";
import {
  getAdminAdvancedCopy,
  getAnnouncementOperationalStatus,
  type AnnouncementOperationalStatus,
} from "../admin-console-model";


import { AdminDialog, AdminEmptyState } from "./admin-ui";
import { AdminAnnouncementEditorDialog, ANNOUNCEMENT_LEVEL_TONE, type AnnouncementDraft, type AnnouncementItem } from "./AdminAnnouncementEditorDialog";
import { AdminConsoleVisualHud } from "./AdminConsoleVisualHud";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminAnnouncements", ko, en);

interface AdminAnnouncementsProps {
  userId: string;
}

const EMPTY_DRAFT: AnnouncementDraft = {
  title: "",
  content: "",
  level: "info",
  placement: "top_banner",
  targetRole: "all",
  isActive: true,
  startsAt: "",
  endsAt: "",
};

const STATUS_TONE: Record<AnnouncementOperationalStatus, string> = {
  active: "border-good/35 bg-good/10 text-good",
  scheduled: "border-accent/35 bg-accent/10 text-accent",
  expired: "border-line bg-panel text-fg-3",
  inactive: "border-line bg-panel text-fg-3",
};

function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function toIsoDate(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function createDraft(item?: AnnouncementItem): AnnouncementDraft {
  if (!item) return { ...EMPTY_DRAFT };
  return {
    id: item.id,
    title: item.title,
    content: item.content,
    level: item.level,
    placement: item.placement,
    targetRole: item.targetRole,
    isActive: item.isActive,
    startsAt: toDateTimeLocal(item.startsAt),
    endsAt: toDateTimeLocal(item.endsAt),
  };
}

export function AdminAnnouncements({ userId }: AdminAnnouncementsProps) {
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<
    AnnouncementOperationalStatus | "all"
  >("all");
  const [draft, setDraft] = useState<AnnouncementDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<AnnouncementItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const copy = getAdminAdvancedCopy(lang);
  const { showToast } = useAdminToast();
  const { canWrite, epoch } = useAdminMutationEpoch(userId);

  useEffect(() => {
    setDraft(null); setDeleting(null); setSaving(false); setDeleteBusy(false); setScheduleError(null);
  }, [canWrite, userId]);

  const loadData = useCallback(
    async (background = false) => {
      if (background) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const response = await adminFetch<{ items: AnnouncementItem[] }>(
          "/announcements",
          userId,
        );
        setItems(response.items ?? []);
      } catch (requestError) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : t("admin.announcements.loadError"),
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [t, userId],
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const statusLabels: Record<AnnouncementOperationalStatus, string> = {
    active: copy.announcements.statusActive,
    scheduled: copy.announcements.statusScheduled,
    expired: copy.announcements.statusExpired,
    inactive: copy.announcements.statusInactive,
  };

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (statusFilter === "all") return true;
        return getAnnouncementOperationalStatus(item) === statusFilter;
      }),
    [items, statusFilter],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<AnnouncementOperationalStatus, number> = {
      active: 0,
      scheduled: 0,
      expired: 0,
      inactive: 0,
    };
    for (const item of items) {
      counts[getAnnouncementOperationalStatus(item)] += 1;
    }
    return counts;
  }, [items]);

  const openCreate = () => {
    if (!canWrite) return;
    setScheduleError(null);
    setDraft(createDraft());
  };

  const openEdit = (item: AnnouncementItem) => {
    if (!canWrite) return;
    setScheduleError(null);
    setDraft(createDraft(item));
  };

  const duplicate = (item: AnnouncementItem) => {
    if (!canWrite) return;
    setScheduleError(null);
    setDraft({
      ...createDraft(item),
      id: undefined,
      title: `${item.title} (copy)`,
      isActive: false,
    });
  };

  const closeEditor = () => {
    if (saving) return;
    setDraft(null);
    setScheduleError(null);
  };

  const saveAnnouncement = async (event: FormEvent) => {
    event.preventDefault();
    const authority = epoch.current;
    if (!authority || !draft || !draft.title.trim()) return;

    const startsAt = toIsoDate(draft.startsAt);
    const endsAt = toIsoDate(draft.endsAt);
    if (
      startsAt &&
      endsAt &&
      new Date(endsAt).getTime() <= new Date(startsAt).getTime()
    ) {
      setScheduleError(copy.announcements.scheduleError);
      return;
    }

    setSaving(true);
    setScheduleError(null);
    try {
      await adminFetch("/announcements", userId, {
        method: "POST",
        body: JSON.stringify({
          id: draft.id,
          title: draft.title.trim(),
          content: draft.content.trim(),
          level: draft.level,
          placement: draft.placement,
          targetRole: draft.targetRole,
          isActive: draft.isActive,
          startsAt,
          endsAt,
        }),
      });
      if (epoch.current !== authority) return;
      setDraft(null);
      showToast(copy.announcements.saveSuccess);
      await loadData(true);
    } catch (requestError) {
      if (epoch.current !== authority) return;
      showToast(
        t("admin.announcements.title"),
        requestError instanceof Error ? requestError.message : "Error",
        "error",
      );
    } finally {
      if (epoch.current === authority) setSaving(false);
    }
  };

  const toggleAnnouncement = async (item: AnnouncementItem) => {
    const authority = epoch.current;
    if (!authority) return;
    try {
      const response = await adminFetch<{ isActive?: boolean }>(
        `/announcements/${encodeURIComponent(item.id)}/toggle`,
        userId,
        { method: "POST" },
      );
      if (epoch.current !== authority) return;
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? {
                ...entry,
                isActive: response.isActive ?? !entry.isActive,
              }
            : entry,
        ),
      );
      showToast(copy.announcements.toggleSuccess);
    } catch (requestError) {
      if (epoch.current !== authority) return;
      showToast(
        t("admin.announcements.title"),
        requestError instanceof Error ? requestError.message : "Error",
        "error",
      );
    }
  };

  const deleteAnnouncement = async () => {
    const authority = epoch.current;
    if (!authority || !deleting) return;
    setDeleteBusy(true);
    try {
      await adminFetch(
        `/announcements/${encodeURIComponent(deleting.id)}`,
        userId,
        { method: "DELETE" },
      );
      if (epoch.current !== authority) return;
      setItems((current) =>
        current.filter((item) => item.id !== deleting.id),
      );
      setDeleting(null);
      showToast(copy.announcements.deleteSuccess);
    } catch (requestError) {
      if (epoch.current !== authority) return;
      showToast(
        copy.announcements.deleteConfirmTitle,
        requestError instanceof Error ? requestError.message : "Error",
        "error",
      );
    } finally {
      if (epoch.current === authority) setDeleteBusy(false);
    }
  };

  const statusFilters: Array<{
    value: AnnouncementOperationalStatus | "all";
    label: string;
    count: number;
  }> = [
    { value: "all", label: copy.announcements.statusAll, count: items.length },
    {
      value: "active",
      label: copy.announcements.statusActive,
      count: statusCounts.active,
    },
    {
      value: "scheduled",
      label: copy.announcements.statusScheduled,
      count: statusCounts.scheduled,
    },
    {
      value: "expired",
      label: copy.announcements.statusExpired,
      count: statusCounts.expired,
    },
    {
      value: "inactive",
      label: copy.announcements.statusInactive,
      count: statusCounts.inactive,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-card p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-fg">
              <Megaphone className="size-5 text-accent" />
              {t("admin.announcements.title")}
            </h2>
            <p className="mt-1 text-sm text-fg-3">
              {t("admin.announcements.desc")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void loadData(true)}
              disabled={refreshing}
              className={adminButtonClass("ghost")}
            >
              <RefreshCw
                size={14}
                className={refreshing ? "animate-spin" : undefined}
              />
              {copy.common.refresh}
            </button>
            {canWrite && <button
              type="button"
              onClick={openCreate}
              className={adminButtonClass("accent")}
            >
              <Plus size={14} />
              {copy.announcements.create}
            </button>}
          </div>
        </div>

        <div
          className="mt-5 flex flex-wrap gap-2 pb-1"
          aria-label={copy.announcements.filters}
        >
          {statusFilters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              aria-pressed={statusFilter === filter.value}
              onClick={() => setStatusFilter(filter.value)}
              className={cn(
                "inline-flex min-h-11 min-w-11 items-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors",
                statusFilter === filter.value
                  ? "border-accent/50 bg-accent/10 text-accent"
                  : "border-line bg-panel/50 text-fg-3 hover:text-fg",
              )}
            >
              {filter.label}
              {!loading && !error ? (
                <span className="numeral rounded-full bg-scrim/20 px-1.5 py-0.5 text-xs">{filter.count}</span>
              ) : null}
            </button>
          ))}
        </div>
      </section>
      {!canWrite && <p role="status" className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-fg-2">{bi("읽기 전용: 공지사항은 조회할 수 있으며 변경은 관리자만 할 수 있어요.", "Read-only: announcements are visible; only administrators can change them.")}</p>}

      {error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-bad/30 bg-bad/10 p-4 text-sm text-bad"
          role="alert"
        >
          <span>{error}</span>
          <button
            type="button"
            className={adminButtonClass("ghost")}
            onClick={() => void loadData(true)}
          >
            {t("admin.ui.retry")}
          </button>
        </div>
      ) : null}

      {!loading && items.length > 0 ? (
        <AdminConsoleVisualHud
          title={bi("공지사항 운영 상태 분포", "Announcement operational status mix")}
          alertActive={items.some((item) => item.level === "critical" && item.isActive)}
          segments={[
            { id: "active", label: statusLabels.active, count: statusCounts.active, tone: "good" },
            { id: "scheduled", label: statusLabels.scheduled, count: statusCounts.scheduled, tone: "warn" },
            {
              id: "closed",
              label: `${statusLabels.expired}·${statusLabels.inactive}`,
              count: statusCounts.expired + statusCounts.inactive,
              tone: "muted",
            },
          ]}
        />
      ) : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="skeleton h-36 rounded-2xl" />
          ))}
        </div>
      ) : error && filteredItems.length === 0 ? null : filteredItems.length === 0 ? (
        <AdminEmptyState
          icon={<Megaphone size={20} />}
          title={
            items.length === 0
              ? t("admin.announcements.empty")
              : copy.announcements.emptyFiltered
          }
        >
          {canWrite && items.length === 0 ? (
            <button
              type="button"
              onClick={openCreate}
              className={adminButtonClass("accent")}
            >
              <Plus size={14} />
              {copy.announcements.create}
            </button>
          ) : null}
        </AdminEmptyState>
      ) : (
        <div className="grid gap-4">
          {filteredItems.map((item) => {
            const status = getAnnouncementOperationalStatus(item);
            return (
              <article
                key={item.id}
                className={cn(
                  "rounded-2xl border p-5 transition-[background-color,border-color,color,transform,opacity]",
                  status === "active"
                    ? "border-line-strong/80 bg-card/80 shadow-md"
                    : "border-line/60 bg-canvas/40",
                )}
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-xs font-bold uppercase tracking-wider",
                          ANNOUNCEMENT_LEVEL_TONE[item.level],
                        )}
                      >
                        {item.level}
                      </span>
                      <span
                        className={cn(
                          "rounded-md border px-2 py-0.5 text-xs font-semibold",
                          STATUS_TONE[status],
                        )}
                      >
                        {statusLabels[status]}
                      </span>
                      <span className="rounded-md border border-line-strong bg-raised px-2 py-0.5 font-mono text-xs text-fg-2">
                        {item.placement}
                      </span>
                      <span className="text-xs text-fg-3">
                        {copy.announcements.targetPrefix}: {item.targetRole}
                      </span>
                    </div>

                    <h3 className="pt-1 text-base font-bold text-fg">
                      {item.title}
                    </h3>
                    {item.content ? (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-2">
                        {item.content}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs text-fg-3">
                      <span>
                        {copy.announcements.createdPrefix}: {formatDate(item.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock size={12} />
                        {item.startsAt
                          ? new Date(item.startsAt).toLocaleString()
                          : copy.announcements.noStart}
                        {" → "}
                        {item.endsAt
                          ? new Date(item.endsAt).toLocaleString()
                          : copy.announcements.noEnd}
                      </span>
                    </div>
                  </div>

                  {canWrite && <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className={adminButtonClass("ghost")}
                    >
                      <Edit3 size={13} />
                      {copy.announcements.editAction}
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicate(item)}
                      className={adminButtonClass("ghost")}
                    >
                      <Copy size={13} />
                      {copy.announcements.duplicateAction}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleAnnouncement(item)}
                      className={adminButtonClass("ghost")}
                      aria-label={copy.announcements.activeToggle}
                      aria-pressed={item.isActive}
                    >
                      {item.isActive ? (
                        <ToggleRight size={18} className="text-good" />
                      ) : (
                        <ToggleLeft size={18} className="text-fg-3" />
                      )}
                      {item.isActive
                        ? copy.announcements.statusActive
                        : copy.announcements.statusInactive}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(item)}
                      className={adminButtonClass("danger")}
                    >
                      <Trash2 size={13} />
                      {copy.common.delete}
                    </button>
                  </div>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <AdminAnnouncementEditorDialog
        draft={canWrite ? draft : null}
        setDraft={setDraft}
        saving={saving}
        scheduleError={scheduleError}
        onClose={closeEditor}
        onSubmit={saveAnnouncement}
        copy={copy}
        t={t}
      />

      <AdminDialog
        open={canWrite && deleting != null}
        onClose={() => {
          if (!deleteBusy) setDeleting(null);
        }}
        title={copy.announcements.deleteConfirmTitle}
        description={copy.announcements.deleteConfirmDesc}
        busy={deleteBusy}
        closeLabel={copy.common.close}
        footer={
          <>
            <button
              type="button"
              className={adminButtonClass("ghost")}
              onClick={() => setDeleting(null)}
              disabled={deleteBusy}
            >
              {copy.common.cancel}
            </button>
            <button
              type="button"
              className={adminButtonClass("danger")}
              onClick={() => void deleteAnnouncement()}
              disabled={deleteBusy}
            >
              {deleteBusy ? copy.common.saving : copy.common.delete}
            </button>
          </>
        }
      >
        <p className="rounded-xl border border-line bg-panel/50 p-4 text-sm text-fg-2">
          {deleting?.title}
        </p>
      </AdminDialog>
    </div>
  );
}
