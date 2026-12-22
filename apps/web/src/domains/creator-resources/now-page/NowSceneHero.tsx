import { Bookmark, CheckCircle2, Flame, Gauge, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { DailyTheme, KstDay } from "../now";
import { ACTION_BUTTON } from "./config";

interface PaceStat {
  readonly icon: LucideIcon;
  readonly tone: string;
  readonly value: string;
  readonly label: string;
}

/**
 * 오늘의 장면 — 장면 제목만 본문에 둔다.
 * 한 줄 설명·분위기 태그·이번 주 페이스는 그림 귀퉁이 단추 안에, 다음 단계·복사·저장은 머리의 더보기에 있다.
 */
export function NowSceneHero({
  selectedOffset,
  day,
  theme,
  streak,
  completedThisWeek,
  savedInArchive,
  progressPercent,
}: {
  selectedOffset: number;
  day: KstDay;
  theme: DailyTheme;
  streak: number;
  completedThisWeek: number;
  savedInArchive: number;
  progressPercent: number;
}) {
  const bt = useBilingual("NowSceneHero");
  const paceStats: readonly PaceStat[] = [
    { icon: Flame, tone: "text-warn", value: `${streak}${bt("일", "d")}`, label: bt("연속 완주", "Streak") },
    { icon: CheckCircle2, tone: "text-good", value: `${completedThisWeek}/7`, label: bt("최근 7일 완주", "Last 7 days") },
    { icon: Bookmark, tone: "text-accent", value: String(savedInArchive), label: bt("저장한 영감", "Saved") },
    { icon: Gauge, tone: "text-cool", value: `${progressPercent}%`, label: bt("선택한 날 진행률", "Day progress") },
  ];

  return (
    <section id="daily-spark" className="flex scroll-mt-28 flex-wrap items-center justify-between gap-3" aria-labelledby="daily-spark-title">
      <h2 id="daily-spark-title" className="m-0 min-w-0 text-balance break-keep text-xl font-bold leading-snug text-fg sm:text-2xl">{theme.title}</h2>
      <PageExtra>
        <div className="grid gap-4">
          <div>
            <p className="m-0 text-sm font-semibold text-fg-2">
              {selectedOffset === 0 ? bt("오늘의 장면", "Today's scene") : bt("지난 장면", "Past scene")} · {day.label}
            </p>
            <p className="mb-0 mt-1 max-w-[60ch] break-keep text-base leading-7 text-fg">{theme.tagline}</p>
          </div>
          <div className="flex flex-wrap gap-2" aria-label={bt("분위기 태그로 레퍼런스 찾기", "Find references by mood")}>
            {theme.moods.map((mood) => (
              <Link key={mood} className={ACTION_BUTTON} to={`/research/assets?q=${encodeURIComponent(mood)}&page=1`}>#{mood}</Link>
            ))}
          </div>
          <dl className="m-0 grid grid-cols-4 gap-1" aria-label="이번 주 창작 페이스">
            {paceStats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="flex min-w-0 flex-col items-start gap-1">
                  <Icon size={18} className={stat.tone} aria-hidden="true" />
                  {/* 의미 순서(이름 → 값)는 지키고, 화면에서는 값을 이름 위에 크게 보여 준다. */}
                  <dt className="order-3 break-keep text-xs leading-4 text-fg-2">{stat.label}</dt>
                  <dd className="order-2 m-0 text-lg font-bold tabular-nums text-fg">{stat.value}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </PageExtra>
    </section>
  );
}
