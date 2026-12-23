// 수익화 i18n 네임스페이스는 셸 번들에서 분리됨 — 페이지 평가 시점에 동기 등록한다.
import { ensureMonetizationI18n } from "@/domains/monetization/public/i18n";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Database,
  FileSpreadsheet,
  Gauge,
  RefreshCw,
  UploadCloud,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  getMembershipOperationsOverview,
  markMembershipNoticeSeen,
  type MembershipOperationsOverview,
} from "@/platform/membership-operations-client";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { Container } from "@/shared/components/section";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { LoadingState } from "@/shared/components/LoadingState";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { MEMBERSHIP_PLAN_POLICIES } from "@toonstudio/contracts/membership-wallet";

import { buildMembershipUsageCsv } from "./membership-usage-csv";

ensureMonetizationI18n();

export type MembershipNoticeFilter = "all" | "unseen";

function useNumberLocale(): Intl.NumberFormat {
  const lang = useI18n((state) => state.lang);
  const locale = lang === "ko" ? "ko-KR" : "en-US";
  return useMemo(() => new Intl.NumberFormat(locale), [locale]);
}

function formatBytes(bytes: number, number: Intl.NumberFormat): string {
  if (bytes >= 1_000_000_000) {
    return `${number.format(bytes / 1_000_000_000)} GB`;
  }
  if (bytes >= 1_000_000) {
    return `${number.format(bytes / 1_000_000)} MB`;
  }
  return `${number.format(Math.max(0, Math.round(bytes / 1_000)))} KB`;
}

function percent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 100)));
}

export function MembershipUsagePage() {
  const t = useBilingual("MembershipUsagePage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang === "ko";
  const locale = isKo ? "ko-KR" : "en-US";
  const number = useNumberLocale();
  const userId = useApp((state) => state.userId);
  const [searchParams, setSearchParams] = useSearchParams();
  const noticeFilter: MembershipNoticeFilter =
    searchParams.get("noticeFilter") === "unseen" ? "unseen" : "all";
  const remainingOnly = searchParams.get("remainingOnly") === "1";

  const [overview, setOverview] = useState<MembershipOperationsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ackBusy, setAckBusy] = useState(false);

  const activityLabels: Record<string, string> = {
    "creator.work.created": t("새 작품 만들기", "Create a new work"),
    "creator.work.published": t("작품 공개", "Publish a work"),
    "community.post.created": t("커뮤니티 글", "Community post"),
    "community.comment.created": t("댓글", "Comment"),
    "fortune.used": t("운세", "Fortune"),
    "playground.used": t("놀이터", "Playground"),
  };

  const load = useCallback(async () => {
    try {
      setError(null);
      setOverview(await getMembershipOperationsOverview());
    } catch {
      setError(t("멤버십 사용량을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not load membership usage. Please try again later."));
    }
  }, [t]);

  useEffect(() => {
    if (!userId) {
      setOverview(null);
      return;
    }
    void load();
  }, [userId, load]);

  const unseen = useMemo(
    () => overview?.notices.filter((notice) => !notice.seenAt) ?? [],
    [overview],
  );

  const visibleActivities = useMemo(() => {
    const entries = Object.entries(overview?.activityRewards ?? {});
    return remainingOnly ? entries.filter(([, usage]) => usage.remaining > 0) : entries;
  }, [overview, remainingOnly]);

  const visibleNotices = useMemo(() => {
    const list = overview?.notices ?? [];
    return noticeFilter === "unseen" ? list.filter((notice) => !notice.seenAt) : list;
  }, [noticeFilter, overview]);

  const updateUsageParams = (patch: {
    noticeFilter?: MembershipNoticeFilter;
    remainingOnly?: boolean;
  }) => {
    const next = new URLSearchParams(searchParams);
    const nextNotice = patch.noticeFilter ?? noticeFilter;
    const nextRemaining = patch.remainingOnly ?? remainingOnly;
    if (nextNotice === "all") next.delete("noticeFilter");
    else next.set("noticeFilter", nextNotice);
    if (!nextRemaining) next.delete("remainingOnly");
    else next.set("remainingOnly", "1");
    setSearchParams(next, { replace: true });
  };

  const acknowledgeAllUnseen = async () => {
    if (unseen.length === 0 || ackBusy) return;
    setAckBusy(true);
    try {
      await Promise.all(unseen.map((notice) => markMembershipNoticeSeen(notice.id)));
      await load();
    } finally {
      setAckBusy(false);
    }
  };

  const exportSnapshotCsv = () => {
    if (!overview) return;
    const csv = buildMembershipUsageCsv(overview, isKo);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-membership-usage-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  if (!userId) {
    return (
      <Container size="prose" className="space-y-5 py-10 sm:py-16 [word-break:keep-all]">
        <header className="flex items-center gap-2.5">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <Gauge size={20} aria-hidden />
          </div>
          <h1 className="m-0 text-2xl font-bold text-fg">
            {t("내 멤버십 사용량", "My membership usage")}
          </h1>
        </header>
        <AtelierPageVisualHero
          imageSrc="/brand/atelier-page-heroes/hero-membership-usage.webp"
          imageAlt={t(
            "클라우드 저장공간 게이지와 일일 업로드, 활동 포인트 현황을 한눈에 보는 일러스트",
            "Illustration showing a storage usage gauge, daily uploads, and activity points overview",
          )}
          eyebrow={t("멤버십 사용량", "MEMBERSHIP USAGE")}
          title={t("용량·포인트 한눈에 보기", "Storage & points at a glance")}
          subtitle={t(
            "저장공간·일일 업로드·활동 포인트를 바로 확인해요.",
            "Check your storage, daily uploads, and activity points right away.",
          )}
          chips={[
            { label: t("보존 정책", "Retention"), value: t("자동 삭제 없음", "No auto-delete") },
            { label: t("확인 항목", "Tracked"), value: t("용량 · 포인트", "Storage · points") },
          ]}
          primaryAction={
            <button
              type="button"
              onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "membership-usage", mode: "login" })}
              className={buttonClass({ className: "min-h-11" })}
            >
              {t("로그인하기", "Sign in")}
            </button>
          }
          disclosureLabel={t("이용·보존 정책 안내", "Usage & retention guide")}
          disclosureCount={1}
        >
          <p className="m-0">
            {t(
              "저장공간과 활동 포인트 사용량은 로그인 후 확인할 수 있어요.",
              "You can check your storage and activity point usage after signing in.",
            )}
          </p>
        </AtelierPageVisualHero>
      </Container>
    );
  }

  return (
    <Container className="py-8 sm:py-14 [word-break:keep-all]">
      <header className="mb-4 flex items-center gap-2.5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
          <Gauge size={20} aria-hidden />
        </div>
        <h1 className="m-0 text-2xl font-bold text-fg">
          {t("내 멤버십 사용량", "My membership usage")}
        </h1>
      </header>

      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-membership-usage.webp"
        imageAlt={t(
          "클라우드 저장공간 게이지와 일일 업로드, 활동 포인트 현황을 한눈에 보는 일러스트",
          "Illustration showing a storage usage gauge, daily uploads, and activity points overview",
        )}
        eyebrow={t("멤버십 사용량", "MEMBERSHIP USAGE")}
        title={t("용량·포인트 한눈에 보기", "Storage & points at a glance")}
        subtitle={t(
          "저장공간·일일 업로드·활동 포인트를 바로 확인해요.",
          "Check your storage, daily uploads, and activity points right away.",
        )}
        chips={
          overview
            ? [
                { label: t("저장공간", "Storage"), value: `${percent(overview.storage.usageRatio)}%` },
                { label: t("오늘 업로드", "Uploaded"), value: formatBytes(overview.upload.todayBytes, number) },
                {
                  label: t("플랜", "Plan"),
                  value: MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label.toUpperCase(),
                },
              ]
            : [
                { label: t("보존 정책", "Retention"), value: t("자동 삭제 없음", "No auto-delete") },
                { label: t("조회 범위", "Scope"), value: t("용량 · 업로드 · 알림", "Storage · uploads · notices") },
              ]
        }
        disclosureLabel={t("저장공간·한도·보존 정책 안내", "Storage, limits & retention policy")}
        disclosureCount={overview ? 3 : 1}
      >
        <p className="m-0">
          {t(
            "서버 저장공간·일일 업로드·활동 포인트를 확인하며 한도 초과 시에도 기존 데이터는 보존돼요.",
            "Track storage, daily uploads, and activity points; existing data is never auto-deleted.",
          )}
        </p>
        {overview ? (
          <>
            <p className="m-0 tabular-nums">
              {t(
                `저장공간 ${percent(overview.storage.usageRatio)}% 사용 (${MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label}) · 오늘 남은 업로드 ${formatBytes(overview.upload.remainingTodayBytes, number)} · 파일 1개 최대 ${formatBytes(overview.upload.fileMaxBytes, number)}`,
                `Storage ${percent(overview.storage.usageRatio)}% used (${MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label}) · Remaining today: ${formatBytes(overview.upload.remainingTodayBytes, number)} · Max per file: ${formatBytes(overview.upload.fileMaxBytes, number)}`,
              )}
            </p>
            <p className="m-0 tabular-nums">
              {overview.membership.daysUntilExpiry === null
                ? t("현재 만료 예정이 없어요.", "No expiry scheduled right now.")
                : t(
                    `멤버십 만료까지 ${overview.membership.daysUntilExpiry}일 남았어요.`,
                    `${overview.membership.daysUntilExpiry} days remaining until expiry.`,
                  )}
            </p>
          </>
        ) : null}
      </AtelierPageVisualHero>

      {error ? (
        <div
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-bad/30 bg-bad/5 p-4"
          role="alert"
        >
          <p className="text-sm text-bad">{error}</p>
          <button
            type="button"
            onClick={() => { void load(); }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line px-3.5 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised"
          >
            <RefreshCw size={14} aria-hidden />
            {t("다시 시도", "Try again")}
          </button>
        </div>
      ) : null}

      {!overview && !error ? (
        <LoadingState
          variant="cards"
          cardCount={3}
          label={t("멤버십 사용량을 불러오는 중…", "Loading membership usage…")}
          className="mt-8"
        />
      ) : null}

      {overview ? (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-testid="membership-usage-refresh"
              onClick={() => { void load(); }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              <RefreshCw size={14} aria-hidden />
              {t("현황 새로고침", "Refresh usage")}
            </button>
            <button
              type="button"
              data-testid="membership-usage-export-csv"
              onClick={exportSnapshotCsv}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              <FileSpreadsheet size={14} aria-hidden />
              {t("사용량 스냅샷 CSV 저장", "Export usage CSV")}
            </button>
          </div>

          <section className="mt-4 grid gap-4 lg:grid-cols-3">
            <article className="rounded-3xl border border-line bg-panel p-5">
              <Database size={20} className="text-accent" aria-hidden />
              <dl className="m-0 mt-3 space-y-1">
                <dt className="text-xs font-bold text-fg-3">{t("저장공간", "Storage")}</dt>
                <dd className="m-0 text-2xl font-bold text-fg tabular-nums">
                  {formatBytes(overview.storage.totalBytes, number)}
                  <span className="ml-2 text-sm font-semibold text-fg-3">
                    / {formatBytes(overview.storage.limitBytes, number)}
                  </span>
                </dd>
              </dl>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-raised"
                role="progressbar"
                aria-label={t("저장공간 사용량", "Storage usage")}
                aria-valuenow={percent(overview.storage.usageRatio)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width]"
                  style={{ width: `${percent(overview.storage.usageRatio)}%` }}
                />
              </div>
              <span className="mt-2 block text-xs text-fg-3 tabular-nums">
                {t(`${percent(overview.storage.usageRatio)}% 사용 · ${MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label}`, `${percent(overview.storage.usageRatio)}% used · ${MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label}`)}
              </span>
            </article>

            <article className="rounded-3xl border border-line bg-panel p-5">
              <UploadCloud size={20} className="text-accent" aria-hidden />
              <dl className="m-0 mt-3 space-y-1">
                <dt className="text-xs font-bold text-fg-3">{t("오늘 업로드", "Uploaded today")}</dt>
                <dd className="m-0 text-2xl font-bold text-fg tabular-nums">
                  {formatBytes(overview.upload.todayBytes, number)}
                  <span className="ml-2 text-sm font-semibold text-fg-3">
                    / {formatBytes(overview.upload.dailyLimitBytes, number)}
                  </span>
                </dd>
              </dl>
              <span className="mt-3 block text-xs text-fg-3 tabular-nums">
                {t(`오늘 남은 용량 ${formatBytes(overview.upload.remainingTodayBytes, number)}`, `Remaining today: ${formatBytes(overview.upload.remainingTodayBytes, number)}`)}
              </span>
            </article>

            <article className="rounded-3xl border border-line bg-panel p-5">
              <CalendarClock size={20} className="text-accent" aria-hidden />
              <dl className="m-0 mt-3 space-y-1">
                <dt className="text-xs font-bold text-fg-3">{t("멤버십 상태", "Membership status")}</dt>
                <dd className="m-0 text-2xl font-bold uppercase text-fg">
                  {MEMBERSHIP_PLAN_POLICIES[overview.membership.planId].label}
                </dd>
              </dl>
              <span className="mt-3 block text-xs text-fg-3 tabular-nums">
                {overview.membership.daysUntilExpiry === null
                  ? t("현재 만료 예정 없음", "No expiry scheduled")
                  : t(`만료까지 ${overview.membership.daysUntilExpiry}일`, `${overview.membership.daysUntilExpiry} days until expiry`)}
              </span>
            </article>
          </section>

          <SurfaceTelemetryAudioHud
            testId="membership-usage-telemetry-hud"
            audioButtonTestId="membership-usage-audio-btn"
            locale={isKo ? "ko" : "en"}
            className="mt-4"
            title={t("저장공간·적립·알림 요약", "Storage, rewards & notice pulse")}
            summaryBadge={`${percent(overview.storage.usageRatio)}%`}
            segments={[
              { id: "storage", label: t("저장소 점유", "Storage used"), value: percent(overview.storage.usageRatio), unit: "%", tone: overview.storage.status === "normal" ? "good" : "warn" },
              { id: "rewards", label: t("남은 적립", "Open rewards"), value: Object.values(overview.activityRewards).filter((u) => u.remaining > 0).length, tone: "accent" },
              { id: "notices", label: t("미확인 공지", "Unread notices"), value: unseen.length, tone: unseen.length > 0 ? "warn" : "muted" },
            ]}
          />

          {overview.storage.status !== "normal" ? (
            <section className="mt-5 rounded-3xl border border-warn/35 bg-warn/5 p-5">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 shrink-0 text-warn" size={20} aria-hidden />
                <div className="min-w-0 flex-1">
                  <h2 className="m-0 font-bold text-fg">
                    {overview.storage.status === "warning"
                      ? t("저장공간 한도에 가까워지고 있어요.", "You are approaching your storage limit.")
                      : overview.storage.status === "grace"
                        ? t("현재 멤버십 저장공간 한도를 초과했어요.", "You have exceeded your membership storage limit.")
                        : t("새 업로드가 제한된 상태예요.", "New uploads are currently restricted.")}
                  </h2>
                  <details className="group mt-2 rounded-xl border border-warn/25 bg-card/60 px-3 py-0.5">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      <span>{t("데이터 보존·유예 기준 보기", "Retention & grace details")}</span>
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
                      />
                    </summary>
                    <p className="m-0 border-t border-warn/20 py-2.5 text-xs leading-6 text-fg-2">
                      {t("기존 작품과 파일은 자동 삭제되지 않아요. 새 업로드는 한도 이하로 정리될 때까지 제한될 수 있어요.", "Existing works and files are never deleted automatically. New uploads may be restricted until usage is back under the limit.")}
                      {overview.storage.graceEndsAt
                        ? t(` 데이터 보존 유예 상태 기준일: ${new Date(overview.storage.graceEndsAt).toLocaleDateString(locale)}.`, ` Data retention grace reference date: ${new Date(overview.storage.graceEndsAt).toLocaleDateString(locale)}.`)
                        : ""}
                    </p>
                  </details>
                </div>
              </div>
            </section>
          ) : null}

          <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_1fr]">
            <section aria-labelledby="membership-activity-title" className="rounded-3xl border border-line bg-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gauge size={18} className="text-accent" aria-hidden />
                  <h2 id="membership-activity-title" className="text-xl font-bold text-fg">{t("오늘의 활동 포인트", "Today's activity points")}</h2>
                </div>
                {Object.keys(overview.activityRewards).length > 0 ? (
                  <button
                    type="button"
                    data-testid="membership-activity-remaining-only"
                    aria-pressed={remainingOnly}
                    onClick={() => updateUsageParams({ remainingOnly: !remainingOnly })}
                    className={cn(
                      "min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors",
                      remainingOnly
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:border-accent/45",
                    )}
                  >
                    {t("적립 가능만", "Remaining only")}
                  </button>
                ) : null}
              </div>
              {Object.keys(overview.activityRewards).length === 0 ? (
                <ActionableEmptyState
                  art="none"
                  icon={Gauge}
                  className="mt-5 p-4 sm:p-5"
                  title={t("오늘 적립할 수 있는 활동이 없어요", "No earning activities today")}
                  description={t("작품을 만들거나 커뮤니티에 참여하면 이곳에 활동 포인트 현황이 표시돼요.", "Create a work or join the community and your activity point status will appear here.")}
                  primary={{ href: "/studio", label: t("스튜디오 열기", "Open Studio") }}
                />
              ) : visibleActivities.length === 0 ? (
                <p className="mt-5 rounded-2xl border border-dashed border-line bg-card/45 p-5 text-center text-sm text-fg-2">
                  {t("남은 적립 횟수가 있는 활동이 없어요.", "No activities have remaining reward quota today.")}
                </p>
              ) : (
                <div className="mt-5 space-y-3">
                  {visibleActivities.map(([key, usage]) => (
                    <div key={key} className="rounded-2xl border border-line bg-card/45 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-bold text-fg">
                          {activityLabels[key] ?? key}
                        </span>
                        <span className="text-xs font-bold text-accent">
                          {t(`${usage.remaining}회 남음`, `${usage.remaining} left`)}
                        </span>
                      </div>
                      <span className="mt-1 block text-xs text-fg-3 tabular-nums">
                        {t(`오늘 ${usage.used} / ${usage.limit}회 적립`, `Earned ${usage.used} / ${usage.limit} today`)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="membership-notices-title" className="rounded-3xl border border-line bg-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell size={18} className="text-accent" aria-hidden />
                  <h2 id="membership-notices-title" className="text-xl font-bold text-fg">{t("멤버십 알림", "Membership notices")}</h2>
                </div>
                {overview.notices.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div role="group" aria-label={t("알림 표시 필터", "Notice filter")} className="flex gap-1">
                      {([
                        ["all", `${t("전체", "All")} (${overview.notices.length})`],
                        ["unseen", `${t("미확인", "Unread")} (${unseen.length})`],
                      ] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          data-testid={`membership-notice-filter-${key}`}
                          aria-pressed={noticeFilter === key}
                          onClick={() => updateUsageParams({ noticeFilter: key })}
                          className={cn(
                            "min-h-11 rounded-full border px-3 text-xs font-semibold transition-colors",
                            noticeFilter === key
                              ? "border-accent bg-accent text-on-accent"
                              : "border-line bg-card text-fg-2 hover:border-accent/45",
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {unseen.length > 0 ? (
                      <button
                        type="button"
                        data-testid="membership-ack-all-notices"
                        disabled={ackBusy}
                        onClick={() => { void acknowledgeAllUnseen(); }}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent/10 px-3 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 disabled:opacity-50"
                      >
                        <CheckCheck size={14} aria-hidden />
                        {t("모두 확인 처리", "Acknowledge all")}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {overview.notices.length === 0 ? (
                <div className="mt-5 flex items-center gap-2 rounded-2xl bg-card/45 p-4 text-sm text-fg-2">
                  <CheckCircle2 size={18} className="text-good" aria-hidden />
                  {t("확인할 알림이 없어요.", "No notices to review.")}
                </div>
              ) : visibleNotices.length === 0 ? (
                <div className="mt-5 flex items-center gap-2 rounded-2xl bg-card/45 p-4 text-sm text-fg-2">
                  <CheckCircle2 size={18} className="text-good" aria-hidden />
                  {t("확인하지 않은 알림이 없어요.", "All notices have been acknowledged.")}
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {visibleNotices.map((notice) => (
                    <button
                      key={notice.id}
                      type="button"
                      className="min-h-11 w-full rounded-2xl border border-line bg-card/45 p-4 text-left disabled:opacity-60"
                      disabled={Boolean(notice.seenAt)}
                      onClick={async () => {
                        await markMembershipNoticeSeen(notice.id);
                        await load();
                      }}
                    >
                      <span className="text-sm font-bold text-fg">
                        {notice.type === "membership_expiring"
                          ? t("멤버십 만료 예정", "Membership expiring soon")
                          : notice.type === "storage_warning"
                            ? t("저장공간 80% 이상 사용", "Storage over 80% used")
                            : notice.type === "storage_read_only"
                              ? t("저장공간 업로드 제한", "Storage uploads restricted")
                              : t("저장공간 한도 초과", "Storage limit exceeded")}
                      </span>
                      <span className="mt-1 block text-xs text-fg-3">
                        {new Date(notice.createdAt).toLocaleString(locale)}
                        {notice.seenAt ? t(" · 확인함", " · Seen") : t(" · 눌러서 확인", " · Tap to acknowledge")}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/membership"
              className="inline-flex min-h-11 items-center rounded-xl border border-line-strong px-4 text-sm font-bold text-fg"
            >
              {t("전체 멤버십 정책", "Full membership policy")}
            </Link>
            <Link
              to="/account/points"
              className="inline-flex min-h-11 items-center rounded-xl border border-line-strong px-4 text-sm font-bold text-fg"
            >
              {t("포인트 지갑 보기", "Open points wallet")}
            </Link>
            <Link
              to="/studio"
              className="inline-flex min-h-11 items-center rounded-xl bg-fg px-4 text-sm font-bold text-canvas"
            >
              {t("Studio로 이동", "Go to Studio")}
            </Link>
          </div>
        </>
      ) : null}
    </Container>
  );
}

export default MembershipUsagePage;
