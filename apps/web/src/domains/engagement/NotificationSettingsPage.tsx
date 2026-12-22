import { engagementStatusText } from "./engagement-status-i18n";
import { r44EngagementStatusText } from "./r44-cat1-status-i18n";
import { BellOff, FileSpreadsheet, Search, Compass } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router-dom";

import { useEngagement } from "./engagement-store";
import {
  NOTIFICATION_CATEGORY_META,
  NOTIFICATION_CATEGORY_ORDER,
} from "./notification-categories";
import { buildNotificationSettingsCsv } from "./notification-settings-csv";
import { useRoleNotificationSettings } from "./use-role-notification-settings";

import type { EngagementNotificationCategory } from "./engagement-model";
import type { CreatorRoleNotificationEvent } from "@/shared/lib/creator-role-workspace-contract";

import Link from "@/shared/navigation/router-link";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { SwitchIndicator } from "@/shared/components/ui/switch";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

const ESSENTIAL_CATEGORIES: ReadonlySet<EngagementNotificationCategory> = new Set([
  "release",
  "production",
  "system",
]);

function useEngagementHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useEngagement.persist.onFinishHydration(cb),
    () => useEngagement.persist.hasHydrated(),
    () => false,
  );
}

function CategorySwitch({
  category,
  enabled,
  onChange,
  disabled = false,
}: {
  readonly category: EngagementNotificationCategory;
  readonly enabled: boolean;
  readonly onChange: (category: EngagementNotificationCategory, enabled: boolean) => void;
  readonly disabled?: boolean;
}) {
  const meta = NOTIFICATION_CATEGORY_META[category];
  const Icon = meta.icon;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      disabled={disabled}
      onClick={() => onChange(category, !enabled)}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        enabled ? "border-line bg-card" : "border-line/70 bg-panel/60",
      )}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-lg",
          enabled ? "bg-accent-soft text-accent" : "bg-raised text-fg-3",
        )}
      >
        <Icon size={16} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-bold", enabled ? "text-fg" : "text-fg-3")}>
          {meta.label}
        </span>
        <span className="block text-xs leading-4 text-fg-3">{meta.description}</span>
      </span>
      <SwitchIndicator checked={enabled} />
    </button>
  );
}

const ROLE_NOTIFICATION_EVENT_ORDER: readonly CreatorRoleNotificationEvent[] = [
  "assignment",
  "handoff-ready",
  "review-request",
  "revision-request",
  "deadline-risk",
  "unassigned-work",
  "approval-needed",
  "publish-risk",
  "canon-change",
  "question",
];

const ROLE_NOTIFICATION_EVENT_LABELS: Readonly<Record<CreatorRoleNotificationEvent, string>> = {
  assignment: "담당 업무 배정",
  "handoff-ready": "선행 작업·인계 준비",
  "review-request": "검수 요청",
  "revision-request": "수정 요청",
  "deadline-risk": "일정 지연 위험",
  "unassigned-work": "담당자 없는 업무",
  "approval-needed": "승인 대기",
  "publish-risk": "연재·납품 위험",
  "canon-change": "설정·대본 변경",
  question: "담당자 질문",
};

function RoleNotificationSummary() {
  const { settings, state, reload } = useRoleNotificationSettings();
  const disabledEvents = settings
    ? ROLE_NOTIFICATION_EVENT_ORDER.filter((event) => settings[event] === false)
    : [];
  const enabledCount = ROLE_NOTIFICATION_EVENT_ORDER.length - disabledEvents.length;

  return (
    <section aria-label="직군 알림 안내" className="mt-4 rounded-2xl border border-line bg-panel/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-fg">직군 알림 (제작 알림에 함께 적용)</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-fg-3">
            종류별·직군 설정 중 한쪽이라도 끄면 목록과 뱃지에서 숨겨져요(저장 알림 유지).
          </p>
        </div>
        <Link
          href="/settings/role?tab=workspace"
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 shrink-0" })}
        >
          내 직군 · 작업환경에서 바꾸기
        </Link>
      </div>
      {settings ? (
        <div className="mt-3">
          <p className="text-xs font-bold text-fg-2">
            지금은 제작 알림 종류 {ROLE_NOTIFICATION_EVENT_ORDER.length}개 중 {enabledCount}개가 켜져 있어요.
          </p>
          {disabledEvents.length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="직군 알림에서 꺼진 종류">
              {disabledEvents.map((event) => (
                <li
                  key={event}
                  className="inline-flex items-center rounded-full border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-fg-3"
                >
                  {ROLE_NOTIFICATION_EVENT_LABELS[event]} 끔
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : state === "error" ? (
        <div className="mt-3">
          <p role="alert" className="text-xs leading-5 text-danger">
            {engagementStatusText(
              "engagement.status.notificationSettings.roleLoadFailed",
              "직군 알림 설정을 불러오지 못했어요. 지금은 직군으로 거르지 않고 모든 제작 알림을 보여줘요.",
            )}
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            className={buttonClass({ variant: "outline", size: "sm", className: "mt-2 min-h-11" })}
          >
            {engagementStatusText("engagement.status.notificationSettings.retry", "다시 시도")}
          </button>
        </div>
      ) : state === "loading" ? (
        <p role="status" className="mt-3 text-xs leading-5 text-fg-3">
          {engagementStatusText("engagement.status.notificationSettings.roleLoading", "직군 알림 설정을 불러오는 중이에요…")}
        </p>
      ) : state === "signed-out" ? (
        <p className="mt-3 text-xs leading-5 text-fg-3">
          로그인하면 직군 알림이 적용돼요. 지금은 직군으로 거르지 않고 모든 제작 알림을 보여줘요.
        </p>
      ) : (
        <p className="mt-3 text-xs leading-5 text-fg-3">
          아직 직군을 정하지 않아 직군 알림이 적용되지 않아요. 직군을 정하면 제작 알림을 맡은 일 중심으로 줄일 수 있어요.
        </p>
      )}
    </section>
  );
}

export function NotificationSettingsPage() {
  useDocumentTitle("알림 설정");
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const heroCopy = resolveAtelierHorizonHeroLocale("notification-settings", lang);
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryQuery = searchParams.get("q") ?? "";

  const categorySettings = useEngagement((state) => state.notificationCategorySettings);
  const setNotificationCategoryEnabled = useEngagement((state) => state.setNotificationCategoryEnabled);
  const hydrated = useEngagementHydrated();
  const enabledCategoryCount = NOTIFICATION_CATEGORY_ORDER.filter(
    (category) => categorySettings[category] !== false,
  ).length;
  const disabledCategoryCount = NOTIFICATION_CATEGORY_ORDER.length - enabledCategoryCount;
  const essentialEnabledCount = NOTIFICATION_CATEGORY_ORDER.filter(
    (category) => ESSENTIAL_CATEGORIES.has(category) && categorySettings[category] !== false,
  ).length;

  const visibleCategories = useMemo(() => {
    const needle = categoryQuery.trim().toLowerCase();
    if (!needle) return NOTIFICATION_CATEGORY_ORDER;
    return NOTIFICATION_CATEGORY_ORDER.filter((category) => {
      const meta = NOTIFICATION_CATEGORY_META[category];
      return `${category} ${meta.label} ${meta.description}`.toLowerCase().includes(needle);
    });
  }, [categoryQuery]);

  const updateQuery = (nextQ: string) => {
    const next = new URLSearchParams(searchParams);
    if (!nextQ.trim()) next.delete("q");
    else next.set("q", nextQ);
    setSearchParams(next, { replace: true });
  };

  const applyEssentialPreset = () => {
    for (const category of NOTIFICATION_CATEGORY_ORDER) {
      setNotificationCategoryEnabled(category, ESSENTIAL_CATEGORIES.has(category));
    }
  };

  const applyMuteAllPreset = () => {
    for (const category of NOTIFICATION_CATEGORY_ORDER) {
      setNotificationCategoryEnabled(category, false);
    }
  };

  const exportCsv = () => {
    const csv = buildNotificationSettingsCsv(categorySettings);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-notification-settings-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  return (
    <Container size="wide" className="py-8 sm:py-12">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link href="/notifications" className="inline-flex min-h-11 items-center text-sm font-bold text-accent">
          ← 알림 센터
        </Link>
        <Link href="/settings" className="inline-flex min-h-11 items-center text-sm font-bold text-accent">
          설정 홈
        </Link>
      </div>
      <header className="mb-5 mt-3">
        <div className="max-w-3xl">
          <p className="eyebrow text-accent">알림 설정</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">알림 설정</h1>
          <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            어떤 알림을 받을지 종류별로 정해요.
          </p>
        </div>
      </header>

      <div className="mb-6">
        <AtelierPageVisualHero
          {...heroCopy}
          testId="notification-settings-atelier-hero"
          disclosureCount={2}
        >
          <p className="m-0">
            {isKo
              ? "끈 종류는 목록·뱃지에서만 숨겨지며 기존 알림은 유지돼요."
              : "Muted categories are hidden from the list and badge while keeping existing notifications."}
          </p>
          <p className="m-0">
            {isKo
              ? "직군 알림 설정과 함께 적용되며, 한쪽이라도 끄면 해당 제작 알림을 숨겨요."
              : "Role alert rules combine with category switches so turning off either side hides matching alerts."}
          </p>
        </AtelierPageVisualHero>
      </div>

      <section aria-label="알림 종류별 설정" className="rounded-2xl border border-line bg-panel/60 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-fg">종류별 알림 받기</h2>
            <p className="mt-1 text-xs leading-5 text-fg-3">
              끄면 해당 종류의 알림은 목록과 알림 뱃지에서 숨겨져요. 저장된 알림은 삭제되지 않아요.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {hydrated ? (
              <p role="status" className="mr-1 text-xs font-bold text-fg-2">
                {NOTIFICATION_CATEGORY_ORDER.length}개 중 {enabledCategoryCount}개 켜짐
              </p>
            ) : null}
            <button
              type="button"
              disabled={!hydrated}
              onClick={() => {
                for (const category of NOTIFICATION_CATEGORY_ORDER) {
                  setNotificationCategoryEnabled(category, true);
                }
              }}
              className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11" })}
            >
              전부 켜기
            </button>
            <button
              type="button"
              data-testid="notification-preset-essential"
              disabled={!hydrated}
              onClick={applyEssentialPreset}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1" })}
            >
              <Compass size={13} aria-hidden="true" />
              핵심만 받기
            </button>
            <button
              type="button"
              data-testid="notification-preset-mute-all"
              disabled={!hydrated}
              onClick={applyMuteAllPreset}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1" })}
            >
              <BellOff size={13} aria-hidden="true" />
              모두 끄기
            </button>
            <button
              type="button"
              data-testid="notification-settings-export-csv"
              disabled={!hydrated}
              onClick={exportCsv}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1" })}
            >
              <FileSpreadsheet size={13} aria-hidden="true" />
              설정 CSV
            </button>
          </div>
        </div>

        <SurfaceTelemetryAudioHud
          testId="notification-settings-telemetry-hud"
          title="알림 수신 채널 분포"
          summaryBadge={`전체 ${NOTIFICATION_CATEGORY_ORDER.length}종`}
          locale="ko"
          className="mt-3"
          segments={[
            { id: "on", label: "수신 켜짐", value: enabledCategoryCount, unit: "종", tone: "good" },
            { id: "essential", label: "핵심 활성", value: essentialEnabledCount, unit: "종", tone: "accent" },
            { id: "off", label: "수신 꺼짐", value: disabledCategoryCount, unit: "종", tone: "muted" },
          ]}
        />

        <div className="mt-3 max-w-xs">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
            <input
              type="search"
              data-testid="notification-category-search"
              value={categoryQuery}
              onChange={(event) => updateQuery(event.target.value)}
              placeholder="알림 종류·설명 검색"
              aria-label="알림 종류·설명 검색"
              className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
            />
          </label>
        </div>

        {hydrated && enabledCategoryCount === 0 ? (
          <p role="alert" className="mt-3 text-xs leading-5 text-warn">
            {r44EngagementStatusText(
              "r44cat1.engagement.notificationSettings.allCategoriesOff",
              "지금은 모든 종류가 꺼져 있어 알림 센터에 새 알림이 표시되지 않아요. 필요한 종류만 골라 켜도 돼요.",
            )}
          </p>
        ) : null}
        {!hydrated ? (
          <p role="status" className="mt-3 text-xs leading-5 text-fg-3">
            {engagementStatusText(
              "engagement.status.notificationSettings.savedLoading",
              "저장된 알림 설정을 불러오는 중이에요…",
            )}
          </p>
        ) : null}
        {visibleCategories.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line bg-card/50 p-5 text-center text-xs text-fg-3">
            검색어와 일치하는 알림 종류가 없어요.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2" aria-busy={!hydrated}>
            {visibleCategories.map((category) => (
              <CategorySwitch
                key={category}
                category={category}
                enabled={categorySettings[category] !== false}
                disabled={!hydrated}
                onChange={setNotificationCategoryEnabled}
              />
            ))}
          </div>
        )}
      </section>

      <RoleNotificationSummary />
    </Container>
  );
}
