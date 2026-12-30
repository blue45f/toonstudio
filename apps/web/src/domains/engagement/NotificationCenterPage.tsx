import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { engagementStatusText } from "./engagement-status-i18n";
import { r45EngagementStatusText } from "./r45-cat1-status-i18n";
import {
  Archive,
  BellRing,
  CheckCheck,
  ChevronDown,
  Clock3,
  Ellipsis,
  ExternalLink,
  Eye,
  FolderKanban,
  ListFilter,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import type { EngagementNotification, EngagementNotificationCategory } from "./engagement-model";
import {
  NOTIFICATION_DATE_BUCKET_LABEL,
  groupNotificationsByDate,
  notificationDisplayText,
} from "./engagement-model";
import { NOTIFICATION_CATEGORY_META } from "./notification-categories";
import { activeEngagementNotifications, useEngagement, useEngagementHydrated } from "./engagement-store";
import { isHiddenByRoleNotificationSettings } from "./role-notification-filter";
import { useNotificationClock } from "./use-notification-clock";
import { useRoleNotificationSettings } from "./use-role-notification-settings";

import Link from "@/shared/navigation/router-link";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { LoadingState } from "@/shared/components/LoadingState";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type Filter = "all" | "unread" | "archived" | EngagementNotificationCategory;

const VALID_FILTERS: readonly Filter[] = [
  "all",
  "unread",
  "release",
  "availability",
  "production",
  "market",
  "community",
  "system",
  "archived",
];

function parseNotificationFilter(raw: string | null): Filter {
  return raw && (VALID_FILTERS as readonly string[]).includes(raw) ? (raw as Filter) : "all";
}

const DATE_TIME = new Intl.DateTimeFormat("ko-KR", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** 방금 도착한 알림으로 표시할 기준(분). */
const NEW_NOTIFICATION_MINUTES = 60;
/** 한 번에 렌더하는 알림 수 — 무제한 렌더 방지용 페이지 크기. */
const PAGE_SIZE = 50;

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? DATE_TIME.format(date) : value;
}

function isNewNotification(item: EngagementNotification, now: number): boolean {
  if (item.readAt || now <= 0) return false;
  const createdAt = Date.parse(item.createdAt);
  return Number.isFinite(createdAt) && createdAt >= now - NEW_NOTIFICATION_MINUTES * 60_000;
}

/** 카드 스캔을 방해하지 않도록 읽기·나중에·보관을 모아 둔 오버플로우 메뉴. */
function CardOverflowMenu({
  read,
  archived,
  onToggleRead,
  onSnooze,
  onArchive,
  t,
}: {
  readonly read: boolean;
  readonly archived: boolean;
  readonly onToggleRead: () => void;
  readonly onSnooze: () => void;
  readonly onArchive: () => void;
  readonly t: (ko: string, en: string) => string;
}) {
  const menuItemClass = cn(
    "flex min-h-11 w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-3 text-left text-sm font-semibold text-fg [word-break:keep-all]",
    "outline-none transition-colors data-[highlighted]:bg-raised motion-reduce:transition-none",
  );

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={t("알림 옵션", "Notification options")}
          className={buttonClass({ variant: "ghost", size: "icon", className: "size-11 shrink-0" })}
        >
          <Ellipsis size={17} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          loop
          aria-label={t("알림 옵션", "Notification options")}
          className="z-[90] w-48 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line-strong bg-card p-1 shadow-xl"
        >
          <DropdownMenu.Item onSelect={onToggleRead} className={menuItemClass}>
            <CheckCheck size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
            {read ? t("안 읽음으로", "Mark as unread") : t("읽음으로", "Mark as read")}
          </DropdownMenu.Item>
          {!archived ? (
            <>
              <DropdownMenu.Item onSelect={onSnooze} className={menuItemClass}>
                <Clock3 size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
                {t("하루 뒤", "Remind me tomorrow")}
              </DropdownMenu.Item>
              <DropdownMenu.Item onSelect={onArchive} className={menuItemClass}>
                <Archive size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
                {t("보관", "Archive")}
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function NotificationCard({
  notification,
  isNew,
  onToggleRead,
  onSnooze,
  onArchive,
}: {
  readonly notification: EngagementNotification;
  readonly isNew: boolean;
  readonly onToggleRead: () => void;
  readonly onSnooze: () => void;
  readonly onArchive: () => void;
}) {
  const display = notificationDisplayText(notification);
  const meta = NOTIFICATION_CATEGORY_META[notification.category];
  const Icon = meta.icon;
  const read = Boolean(notification.readAt);
  const t = useBilingual("domains.engagement.NotificationCenterPage");
  return (
    <article
      aria-label={display.title}
      className={cn(
        "min-w-0 rounded-2xl border bg-card p-4 transition-colors motion-reduce:transition-none sm:p-5",
        read ? "border-line" : "border-accent/35 ring-1 ring-accent/10",
      )}
    >
      <div className="flex items-start gap-3">
        <span className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl",
          read ? "bg-raised text-fg-3" : "bg-accent-soft text-accent",
        )}>
          <Icon size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-line bg-panel px-2 py-0.5 text-xs font-bold text-fg-3">{meta.label}</span>
            {notification.sourceKey.startsWith("hiatus-resume:") ? (
              <span
                data-testid="notification-hiatus-resume-badge"
                className="rounded-full border border-good/40 bg-good/15 px-2 py-0.5 text-xs font-bold text-good"
              >
                휴재 복귀
              </span>
            ) : null}
            <time className="text-xs tabular-nums text-fg-3" dateTime={notification.createdAt}>{formatTime(notification.createdAt)}</time>
            {isNew ? (
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-on-accent">새 알림</span>
            ) : null}
            {!read && !isNew ? <span role="img" className="size-2 rounded-full bg-accent" aria-label="읽지 않음" /> : null}
          </div>
          <h3 className="mt-2 text-base font-bold text-fg [word-break:keep-all] [overflow-wrap:anywhere]">{display.title}</h3>
          <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all] [overflow-wrap:anywhere]">{display.body}</p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <Link
              href={notification.href}
              aria-label={t(`${display.title} 열기`, `Open ${display.title}`)}
              onClick={() => {
                if (!read) onToggleRead();
              }}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
            >
              {t("열기", "Open")} <ExternalLink size={13} aria-hidden="true" />
            </Link>
            <CardOverflowMenu
              read={read}
              archived={Boolean(notification.archivedAt)}
              onToggleRead={onToggleRead}
              onSnooze={onSnooze}
              onArchive={onArchive}
              t={t}
            />
          </div>
        </div>
      </div>
    </article>
  );
}

export function NotificationCenterPage() {
  const t = useBilingual("domains.engagement.NotificationCenterPage");
  const lang = useI18n((state) => state.lang);
  const heroCopy = resolveAtelierHorizonHeroLocale("notification-center", lang);
  useDocumentTitle("알림 센터");
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const [searchParams, setSearchParams] = useSearchParams();
  // 복원이 끝나기 전에는 알림이 있는데도 빈 상태가 보일 수 있어 로딩으로 취급한다.
  const hydrated = useEngagementHydrated();
  const notifications = useEngagement((state) => state.notifications);
  const markNotificationRead = useEngagement((state) => state.markNotificationRead);
  const markAllNotificationsRead = useEngagement((state) => state.markAllNotificationsRead);
  const archiveNotification = useEngagement((state) => state.archiveNotification);
  const snoozeNotification = useEngagement((state) => state.snoozeNotification);
  const deleteArchivedNotifications = useEngagement((state) => state.deleteArchivedNotifications);
  const categorySettings = useEngagement((state) => state.notificationCategorySettings);
  const syncStatus = useEngagement((state) => state.notificationSyncStatus);
  const requestNotificationSyncRetry = useEngagement((state) => state.requestNotificationSyncRetry);
  const [filter, setFilter] = useState<Filter>(() => parseNotificationFilter(searchParams.get("filter")));
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") ?? "");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showRoleFiltered, setShowRoleFiltered] = useState(false);
  const [confirmingClearArchived, setConfirmingClearArchived] = useState(false);

  useEffect(() => {
    const nextFilter = parseNotificationFilter(searchParams.get("filter"));
    const nextQ = searchParams.get("q") ?? "";
    setFilter((current) => (current === nextFilter ? current : nextFilter));
    setSearchQuery((current) => (current === nextQ ? current : nextQ));
  }, [searchParams]);

  useEffect(() => {
    if (filter !== "archived") setConfirmingClearArchived(false);
  }, [filter]);

  const { settings: roleSettings } = useRoleNotificationSettings();
  const clockNow = useNotificationClock(notifications);
  const active = activeEngagementNotifications(notifications, clockNow);
  // 종류별 설정과 직군 설정은 서로 덮어쓰지 않고 숨김 방향으로만 합성한다.
  const roleHiddenCount = roleSettings
    ? active.filter((item) => categorySettings[item.category] !== false
      && isHiddenByRoleNotificationSettings(item, roleSettings)).length
    : 0;
  const enabledActive = active.filter((item) => categorySettings[item.category] !== false
    && (showRoleFiltered || !isHiddenByRoleNotificationSettings(item, roleSettings)));
  const unreadCount = enabledActive.filter((item) => !item.readAt).length;
  const readActiveItems = enabledActive.filter((item) => Boolean(item.readAt));
  const archivedCount = notifications.filter((item) => item.archivedAt).length;
  const disabledCategory: EngagementNotificationCategory | null = (
    filter !== "all" && filter !== "unread" && filter !== "archived"
    && categorySettings[filter] === false
  ) ? filter : null;

  // Search matches localized display text, so a locale change also invalidates the result.
  const visible = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return notifications
      .filter((item) => {
        if (filter === "archived") {
          if (!item.archivedAt) return false;
        } else {
          if (item.archivedAt) return false;
          if (item.snoozedUntil && Date.parse(item.snoozedUntil) > clockNow) return false;
          if (categorySettings[item.category] === false) return false;
          if (!showRoleFiltered && isHiddenByRoleNotificationSettings(item, roleSettings)) return false;
          if (filter === "unread" && item.readAt) return false;
          if (filter !== "all" && filter !== "unread" && item.category !== filter) return false;
        }
        if (needle) {
          const display = notificationDisplayText(item, lang);
          if (!`${display.title} ${display.body}`.toLowerCase().includes(needle)) return false;
        }
        return true;
      })
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }, [categorySettings, clockNow, filter, lang, notifications, roleSettings, searchQuery, showRoleFiltered]);

  const paged = visible.slice(0, visibleCount);
  const grouped = useMemo(() => groupNotificationsByDate(paged), [paged]);
  const remaining = visible.length - paged.length;

  const selectFilter = (value: Filter) => {
    setFilter(value);
    setVisibleCount(PAGE_SIZE);
    const next = new URLSearchParams(searchParams);
    if (value === "all") next.delete("filter");
    else next.set("filter", value);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  };

  const updateSearchQuery = (value: string) => {
    setSearchQuery(value);
    setVisibleCount(PAGE_SIZE);
    const next = new URLSearchParams(searchParams);
    const trimmed = value.trim();
    if (!trimmed) next.delete("q");
    else next.set("q", value);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  };

  const archiveAllRead = () => {
    for (const item of readActiveItems) {
      archiveNotification(item.id);
    }
  };

  const filters: readonly { value: Filter; label: string }[] = [
    { value: "all", label: t(`전체 ${enabledActive.length}`, `All ${enabledActive.length}`) },
    { value: "unread", label: t(`안 읽음 ${unreadCount}`, `Unread ${unreadCount}`) },
    { value: "release", label: t("연재", "Releases") },
    { value: "availability", label: t("가격·제공처", "Price & stores") },
    { value: "production", label: t("제작", "Production") },
    { value: "market", label: t("마켓", "Market") },
    { value: "system", label: t("서비스", "Service") },
    { value: "archived", label: t(`보관 ${archivedCount}`, `Archived ${archivedCount}`) },
  ];
  const moreItems: MoreItem[] = [
    { id: "notification-settings", label: t("알림 설정", "Notification settings"), icon: Settings2, to: "/settings/notifications" },
    { id: "follow-releases", label: t("연재 알림 켜기", "Follow releases"), icon: BellRing, to: "/library?tab=alerts" },
    ...(filter !== "archived" && readActiveItems.length > 0
      ? [{ id: "archive-read", label: t(`읽은 알림 보관 (${readActiveItems.length})`, `Archive read (${readActiveItems.length})`), icon: Archive, onSelect: archiveAllRead }]
      : []),
    ...(filter === "archived" && archivedCount > 0
      ? [{ id: "clear-archived", label: t("보관 알림 비우기", "Clear archived"), icon: Trash2, danger: true, onSelect: () => setConfirmingClearArchived(true) }]
      : []),
    { id: "projects", label: t("제작 프로젝트 보기", "Production projects"), icon: FolderKanban, to: "/production/projects" },
    { id: "sample", label: t("샘플 알림 흐름", "Sample notifications"), icon: Eye, to: "/production/projects/sample-project/overview" },
  ];

  const activeFilterLabel = filters.find((item) => item.value === filter)?.label ?? t("알림 필터", "Notification filter");
  const trimmedQuery = searchQuery.trim();
  const activeFilterSummary = filter !== "all" || trimmedQuery.length > 0
    ? [filter !== "all" ? activeFilterLabel : null, trimmedQuery.length > 0 ? `"${trimmedQuery}"` : null]
        .filter(Boolean)
        .join(" · ")
    : null;
  const loading = (syncStatus === "loading" || !hydrated) && enabledActive.length === 0;

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="bell"
        size="strip"
        title={t("알림", "Notifications")}
        titleId="notifications-title"
        corner={<SiteContextualSubNav pathnameOverride="/notifications" />}
        action={{
          label: t("모두 읽음", "Mark all read"),
          icon: CheckCheck,
          disabled: unreadCount === 0,
          onSelect: () => markAllNotificationsRead(enabledActive.filter((item) => !item.readAt).map((item) => item.id)),
        }}
        moreLabel={t("더보기", "More")}
        more={moreItems}
      />

      {confirmingClearArchived && archivedCount > 0 ? (
        <div role="alert" data-testid="notification-clear-archived-confirm" className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-bad/40 bg-bad/10 px-3 py-1.5">
          <span className="min-w-0 flex-1 text-sm font-semibold tabular-nums text-bad [word-break:keep-all]">
            {t(`보관 알림 ${archivedCount}개를 영구 삭제할까요?`, `Permanently delete ${archivedCount} archived notifications?`)}
          </span>
          <button
            type="button"
            data-testid="notification-clear-archived-submit"
            onClick={() => {
              deleteArchivedNotifications();
              setConfirmingClearArchived(false);
            }}
            className={buttonClass({ variant: "solid", size: "sm", className: "min-h-11 bg-bad text-on-accent hover:opacity-90" })}
          >
            {t("삭제 확인", "Confirm delete")}
          </button>
          <button
            type="button"
            data-testid="notification-clear-archived-cancel"
            onClick={() => setConfirmingClearArchived(false)}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
          >
            {t("취소", "Cancel")}
          </button>
        </div>
      ) : null}

      <p className="sr-only" role="status">{t(`읽지 않은 알림 ${unreadCount}개`, `${unreadCount} unread notifications`)}</p>

      <div className="mt-4">
        <AtelierPageVisualHero
          {...heroCopy}
          disclosureLabel={t("필터 분류 · 안내 보기", "Filter categories & notes")}
          testId="notification-center-atelier-hero"
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {t(
              "연재 일정·제공처 변화·제작 업무를 한곳에서 모아 보고, 실제 공개·가격은 제공처에서 확인해요.",
              "Review release schedules, store changes, and production updates in one inbox, and verify live pricing at each provider.",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {t(
              "8개 유형 필터와 키워드 검색은 주소에 함께 남아 같은 조건으로 다시 열 수 있어요.",
              "The 8 category filters and keyword query stay synced in the URL so you can reopen the same view.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <PageExtra>
      <SurfaceTelemetryAudioHud
        testId="notification-center-telemetry-hud"
        title={t("알림 상태 분포", "Notification status distribution")}
        summaryBadge={t(`표시 ${visible.length}건`, `${visible.length} shown`)}
        segments={[
          { id: "unread", label: t("안 읽음", "Unread"), value: unreadCount, unit: t("건", ""), tone: unreadCount > 0 ? "warn" : "good" },
          { id: "read", label: t("읽음", "Read"), value: readActiveItems.length, unit: t("건", ""), tone: "good" },
          { id: "archived", label: t("보관", "Archived"), value: archivedCount, unit: t("건", ""), tone: "cool" },
        ]}
      />
      </PageExtra>

      {syncStatus === "error" ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-warn/30 bg-warn/10 p-3">
          <TriangleAlert size={18} className="shrink-0 text-warn" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-fg [word-break:keep-all]">{engagementStatusText("engagement.status.notifications.loadLatestFailed", "최신 알림을 불러오지 못했어요")}</p>
            <p className="sr-only">{engagementStatusText("engagement.status.notifications.loadLatestHint", "저장된 알림은 그대로 볼 수 있어요. 네트워크를 확인하고 다시 시도해 주세요.")}</p>
          </div>
          <button
            type="button"
            onClick={requestNotificationSyncRetry}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            <RefreshCw size={13} aria-hidden="true" /> {engagementStatusText("engagement.status.notifications.retry", "다시 시도")}
          </button>
        </div>
      ) : null}

      {loading ? null : (
        <details
          data-testid="notification-filters-disclosure"
          className="group mt-4 rounded-2xl border border-line bg-panel/60"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2 text-sm font-bold text-fg [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="inline-flex min-w-0 items-center gap-2">
              <ListFilter size={16} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{t("세부 필터", "Detailed filters")}</span>
              {activeFilterSummary ? (
                <span className="truncate rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold tabular-nums text-accent">
                  {activeFilterSummary}
                </span>
              ) : null}
            </span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="flex flex-wrap items-center gap-2 border-t border-line p-3 sm:p-4">
            <MoreMenu
              label={t("알림 필터", "Notification filter")}
              icon={ListFilter}
              text={activeFilterLabel}
              items={filters.map((item) => ({
                id: item.value, label: item.label, active: filter === item.value, onSelect: () => selectFilter(item.value),
              }))}
            />
            <label className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
              <input
                type="search"
                data-testid="notification-search-input"
                value={searchQuery}
                onChange={(event) => updateSearchQuery(event.target.value)}
                placeholder={t("알림 검색", "Search")}
                aria-label={t("알림 제목·내용 검색", "Search notification title or body")}
                className="min-h-11 w-full rounded-xl border border-line bg-card pl-9 pr-3 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              />
            </label>
            {trimmedQuery.length > 0 ? (
              <button
                type="button"
                data-testid="notification-search-clear"
                aria-label={t("검색 지우기", "Clear search")}
                onClick={() => updateSearchQuery("")}
                className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 min-w-11 gap-1" })}
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </details>
      )}

      {roleSettings && roleHiddenCount > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel/60 px-4 py-3">
          <p className="min-w-0 flex-1 text-xs leading-5 tabular-nums text-fg-2 [word-break:keep-all]">
            {showRoleFiltered
              ? r45EngagementStatusText("r45cat1.engagement.notificationCenter.roleHiddenShowing", { count: roleHiddenCount }, "직군 알림 설정으로 숨길 제작 알림 {count}건을 함께 표시하고 있어요.")
              : r45EngagementStatusText("r45cat1.engagement.notificationCenter.roleHiddenNotice", { count: roleHiddenCount }, "직군 알림 설정으로 제작 알림 {count}건이 숨겨져 있어요. 숨긴 알림은 삭제되지 않아요.")}
          </p>
          <button
            type="button"
            aria-pressed={showRoleFiltered}
            onClick={() => setShowRoleFiltered((value) => !value)}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
          >
            {showRoleFiltered ? "직군 설정 적용" : "모두 보기"}
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-8 grid gap-3">
          <LoadingState label={engagementStatusText("engagement.status.notifications.loading", "알림을 불러오는 중")} className="rounded-2xl border border-line bg-card p-5" />
          <LoadingState label={engagementStatusText("engagement.status.notifications.loading", "알림을 불러오는 중")} className="rounded-2xl border border-line bg-card p-5" />
        </div>
      ) : disabledCategory ? (
        <div className="mt-10 text-center">
          <BellRing className="mx-auto size-9 text-fg-3" aria-hidden="true" />
          <h2 className="mt-3 font-bold text-fg [word-break:keep-all]">‘{NOTIFICATION_CATEGORY_META[disabledCategory].label}’ 알림이 꺼져 있어요</h2>
          <Link
            href="/settings/notifications"
            className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11 gap-1.5 [word-break:keep-all]" })}
          >
            <Settings2 size={14} aria-hidden="true" /> 알림 설정 열기
          </Link>
        </div>
      ) : visible.length === 0 ? (
        searchQuery.trim().length > 0 ? (
          <div
            role="status"
            data-testid="notification-search-empty"
            className="mt-10 text-center"
          >
            <Search className="mx-auto size-9 text-fg-3" aria-hidden="true" />
            <h2 className="mt-3 text-base font-bold text-fg [word-break:keep-all]">
              {t(`‘${searchQuery.trim()}’와 일치하는 알림이 없어요`, `No notifications match "${searchQuery.trim()}"`)}
            </h2>
            <button
              type="button"
              data-testid="notification-search-reset-cta"
              onClick={() => updateSearchQuery("")}
              className={buttonClass({ variant: "outline", size: "sm", className: "mt-4 min-h-11 [word-break:keep-all]" })}
            >
              {t("검색 초기화", "Reset search")}
            </button>
          </div>
        ) : (
          <div role="status" data-testid="notification-empty-state" className="mt-8">
            <ActionableEmptyState
              art="notifications"
              imageLoading="eager"
              icon={BellRing}
              title={
                filter === "archived"
                  ? engagementStatusText("engagement.status.notifications.archivedEmpty", "보관한 알림이 없어요")
                  : filter === "unread"
                    ? t("안 읽은 알림이 없어요", "Nothing unread")
                    : filter === "all"
                      ? engagementStatusText("engagement.status.notifications.empty", "아직 확인할 알림이 없어요")
                      : t("이 종류의 알림이 없어요", "Nothing of this kind yet")
              }
              description={
                filter === "archived"
                  ? t(
                    "읽고 정리한 알림을 보관하면 이곳에 차분히 모여 있어요.",
                    "Archived notifications rest quietly here once you clear them.",
                  )
                  : filter === "unread"
                    ? t(
                      "모든 소식을 챙겨 보셨어요. 새 소식이 오면 이곳에 차분히 모아 둘게요.",
                      "You're all caught up. New updates will wait quietly here.",
                    )
                    : filter === "all"
                      ? t(
                        "모든 소식을 챙겨 보셨어요. 새 회차나 작업 소식이 오면 이곳에 차분히 모아 둘게요.",
                        "You're all caught up. New episodes and studio updates will wait quietly here.",
                      )
                      : t(
                        "전체 알림으로 돌아가거나 관심 연재 알림을 켜 두실 수 있어요.",
                        "Switch back to all notifications or turn on release alerts.",
                      )
              }
              primary={
                filter !== "all" ? (
                  <button
                    type="button"
                    onClick={() => selectFilter("all")}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 [word-break:keep-all]" })}
                  >
                    {t("전체 알림 보기", "View all notifications")}
                  </button>
                ) : {
                  href: "/library?tab=alerts",
                  label: t("연재 알림 설정하기", "Set up release alerts"),
                }
              }
            />
          </div>
        )
      ) : (
        <div className="mt-6">
          {grouped.map((group) => (
            <section key={group.bucket} aria-label={NOTIFICATION_DATE_BUCKET_LABEL[group.bucket]} className="mb-6 last:mb-0">
              <h2 className="mb-3 flex items-center gap-2 text-xs font-bold tracking-wide text-fg-3 [word-break:keep-all]">
                {NOTIFICATION_DATE_BUCKET_LABEL[group.bucket]}
                <span className="rounded-full bg-raised px-2 py-0.5 text-xs tabular-nums text-fg-2">{group.items.length}</span>
              </h2>
              <div className="grid gap-3">
                {group.items.map((notification) => (
                  <NotificationCard
                    key={notification.id}
                    notification={notification}
                    isNew={isNewNotification(notification, clockNow)}
                    onToggleRead={() => markNotificationRead(notification.id, !notification.readAt)}
                    onSnooze={() => snoozeNotification(
                      notification.id,
                      new Date(Date.now() + 24 * 60 * 60 * 1_000).toISOString(),
                    )}
                    onArchive={() => archiveNotification(notification.id)}
                  />
                ))}
              </div>
            </section>
          ))}
          {remaining > 0 ? (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                className={buttonClass({ variant: "outline", className: "min-h-11 gap-1.5 [word-break:keep-all]" })}
              >
                더 보기 <span className="tabular-nums text-fg-3">남은 {remaining}개</span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </Container>
  );
}
