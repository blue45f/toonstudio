import { ArrowRight, Clock3, Users } from "lucide-react";
import { useState } from "react";

import {
  ENGINEERING_HUB_TRACKS,
  ENGINEERING_QUICK_COURSES,
  ENGINEERING_READER_ROLES,
  hubTrackItemHref,
  hubTrackItemIcon,
  hubTrackItemLabel,
  type EngineeringHubTrack,
  type EngineeringHubTrackItem,
  type EngineeringQuickCourse,
  type EngineeringReaderRoleId,
} from "./engineering-hub-tracks";
import { findEngineeringPage } from "./engineering-tech-pages";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("EngineeringTrackHub", ko, en);

function trackItemMeta(item: EngineeringHubTrackItem): string {
  if (item.kind === "companion") return bi(item.badge.ko, item.badge.en);
  const page = findEngineeringPage(item.pageId);
  if (page.readingMinutes) {
    return formatI18nTemplate(String(bi("약 {value0}분", "~{value0}m")), { value0: page.readingMinutes });
  }
  if (page.talkMinutes) {
    return formatI18nTemplate(String(bi("발표 {value0}분", "{value0}m talk")), { value0: page.talkMinutes });
  }
  return "";
}

function QuickCourseCard({
  course,
  highlighted,
}: {
  readonly course: EngineeringQuickCourse;
  readonly highlighted: boolean;
}) {
  return (
    <li className="flex">
      <div
        data-quick-course={course.id}
        data-highlighted={highlighted ? "true" : undefined}
        className={cx(
          "relative flex w-full flex-col gap-3 overflow-hidden rounded-2xl p-5 transition-colors",
          highlighted
            ? "bg-[var(--color-accent-soft)] ring-1 ring-inset ring-[var(--color-accent)]"
            : "bg-raised/60 hover:bg-raised/85",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg-2">
            <Clock3 size={13} aria-hidden="true" />
            {bi(course.durationBadge.ko, course.durationBadge.en)}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-fg-3">
            <Users size={13} aria-hidden="true" />
            {bi(course.audience.ko, course.audience.en)}
          </span>
        </div>

        <div className="grid gap-1.5">
          <h3 className="text-lg font-bold tracking-tight text-fg">
            {bi(course.title.ko, course.title.en)}
          </h3>
          <p className="text-sm leading-6 text-fg-2">
            {bi(course.summary.ko, course.summary.en)}
          </p>
          <p className="text-xs leading-5 text-fg-3">
            {bi(course.scopeNote.ko, course.scopeNote.en)}
          </p>
        </div>

        <div className="mt-auto grid gap-2 border-t border-line/60 pt-3">
          <Link
            href={course.primaryHref}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-strong bg-card px-4 py-2.5 text-sm font-bold text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
          >
            {bi(course.primaryLabel.ko, course.primaryLabel.en)}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <div className="flex flex-wrap gap-2">
            {course.companionLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-card/85 px-3 py-2 text-xs font-bold text-fg-2 transition-colors hover:bg-card hover:text-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {bi(link.label.ko, link.label.en)}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}

function HubTrackCard({
  track,
  highlighted,
 }: {
  readonly track: EngineeringHubTrack;
  readonly highlighted: boolean;
}) {
  const TrackIcon = track.icon;
  const headingId = `engineering-hub-track-${track.id}`;

  return (
    <li className="flex">
      <section
        aria-labelledby={headingId}
        data-hub-track={track.id}
        data-highlighted={highlighted ? "true" : undefined}
        className={cx(
          "relative flex w-full flex-col gap-4 overflow-hidden rounded-3xl border p-5 transition-colors sm:p-6",
          highlighted
            ? "border-accent bg-card"
            : "border-line/70 bg-panel/65",
        )}
      >
        <header className="grid gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TrackIcon size={20} className="text-accent" aria-hidden="true" />
            <span className="text-xs font-bold text-fg-3">
              {bi(track.audience.ko, track.audience.en)}
            </span>
          </div>
          <h3 id={headingId} className="mt-1 text-xl font-bold tracking-tight text-fg">
            {bi(track.label.ko, track.label.en)}
          </h3>
          <p className="text-sm leading-6 text-fg-2">
            {bi(track.summary.ko, track.summary.en)}
          </p>
        </header>

        <ul className="mt-auto grid gap-2">
          {track.items.map((item) => {
            const href = hubTrackItemHref(item);
            const label = hubTrackItemLabel(item);
            const Icon = hubTrackItemIcon(item);
            const meta = trackItemMeta(item);
            return (
              <li key={href}>
                <Link
                  href={href}
                  className={cx(
                    "group flex min-h-11 items-center gap-3 rounded-2xl bg-raised/60 px-3.5 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    "hover:bg-[var(--color-accent-soft)]",
                  )}
                >
                  <span
                    className={cx(
                      "grid size-8 shrink-0 place-items-center rounded-xl bg-card/85 text-fg-3 transition-colors",
                      "group-hover:text-[var(--color-accent)]",
                    )}
                  >
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={cx(
                          "text-sm font-bold text-fg transition-colors",
                          "group-hover:text-[var(--color-accent)]",
                        )}
                      >
                        {bi(label.ko, label.en)}
                      </span>
                      {meta ? (
                        <span className="rounded-full bg-card/85 px-2 py-0.5 text-xs font-bold text-fg-2">
                          {meta}
                        </span>
                      ) : null}
                    </span>
                    <span className="block text-xs leading-5 text-fg-3">
                      {bi(item.roleSummary.ko, item.roleSummary.en)}
                    </span>
                  </span>
                  <ArrowRight
                    size={15}
                    className={cx(
                      "shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none",
                      "group-hover:text-[var(--color-accent)]",
                    )}
                    aria-hidden="true"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </li>
  );
}

/**
 * 12개 기술 페이지 + 경쟁 비교(`/about/compare`)를 4개 직관적 트랙과
 * 3분/15분/30분 목적별 1클릭 코스로 묶어 주는 통합 허브.
 */
export function EngineeringTrackHub({ className }: { readonly className?: string }) {
  useBilingualI18nRevision();
  const [selectedRole, setSelectedRole] = useState<EngineeringReaderRoleId>("all");

  const activeRole = selectedRole === "all"
    ? undefined
    : ENGINEERING_READER_ROLES.find((role) => role.id === selectedRole);

  return (
    <section
      className={cx("grid gap-8", className)}
      aria-labelledby="engineering-track-hub-title"
      data-engineering-track-hub=""
    >
      <div className="grid gap-4">
        <div className="grid gap-2">
          <h2 id="engineering-track-hub-title" className="text-lg font-bold text-fg">
            {bi("목적에 맞춰 바로 가기", "Jump in by purpose")}
          </h2>
          <p className="max-w-3xl text-sm leading-6 text-fg-2">
            {bi(
              "역할을 고르거나 3분, 15분, 30분 코스로 들어갑니다.",
              "Pick a role, or take a 3, 15 or 30-minute course.",
            )}
          </p>
        </div>

        <div className="grid gap-3">
          <div
            role="group"
            aria-label={bi("역할별 바로가기", "Quick jump by role")}
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              aria-pressed={selectedRole === "all"}
              onClick={() => setSelectedRole("all")}
              className={cx(
                "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-4 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                selectedRole === "all"
                  ? "border-accent bg-card text-fg"
                  : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg",
              )}
            >
              {bi("전체 역할", "All roles")}
            </button>
            {ENGINEERING_READER_ROLES.map((role) => {
              const active = selectedRole === role.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedRole(active ? "all" : role.id)}
                  className={cx(
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-4 py-2 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    active
                      ? "border-accent bg-card text-fg"
                      : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg",
                  )}
                >
                  {bi(role.label.ko, role.label.en)}
                </button>
              );
            })}
          </div>

          {activeRole ? (
            <div
              role="region"
              aria-label={bi("선택한 역할 추천 바로가기", "Recommended links for selected role")}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--color-accent-soft)] px-4 py-3"
            >
              <p className="text-sm font-bold text-fg">
                {bi(activeRole.question.ko, activeRole.question.en)}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {activeRole.quickLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-card px-3.5 py-2 text-xs font-bold text-[var(--color-accent)] transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {bi(link.label.ko, link.label.en)}
                    <ArrowRight size={13} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <ol aria-label={bi("목적별 읽기 코스", "One-click reading courses")} className="grid gap-4 lg:grid-cols-3">
          {ENGINEERING_QUICK_COURSES.map((course) => (
            <QuickCourseCard
              key={course.id}
              course={course}
              highlighted={activeRole?.courseId === course.id}
            />
          ))}
        </ol>
      </div>

      <ul aria-label={bi("주제별 문서", "Documents by topic")} className="grid gap-4 md:grid-cols-2">
        {ENGINEERING_HUB_TRACKS.map((track) => (
          <HubTrackCard
            key={track.id}
            track={track}
            highlighted={activeRole?.trackId === track.id}
          />
        ))}
      </ul>
    </section>
  );
}
