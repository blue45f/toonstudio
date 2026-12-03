import {
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Gauge,
  Link2,
  RotateCcw,
  Target,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resourceStatusText } from "../resource-status-i18n";

import type { DailyTheme, KstDay } from "../now";
import { ACTION_BUTTON, PRIMARY_BUTTON } from "./config";

type CopyStatus = "idle" | "copied" | "error";

/** 머리말 보조 행동(복사·저장) — 모바일은 한 줄 3칸에 아이콘 위·라벨 아래, 넓은 화면은 가로 버튼. */
const QUICK_ACTION =
  "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-line bg-canvas/60 px-1 py-2 text-sm font-bold text-fg transition-colors hover:border-accent/55 hover:bg-accent-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none sm:min-h-11 sm:flex-row sm:gap-1.5 sm:px-4";

interface PaceStat {
  readonly icon: LucideIcon;
  readonly tone: string;
  readonly value: string;
  readonly label: string;
}

/**
 * 오늘의 영감 머리말 — 오늘의 장면(제목·한 줄 설명·분위기 태그), 바로 할 일 두 개(Studio 시작·다음 단계),
 * 보조 행동 세 개(브리프 복사·저장·링크 복사), 이번 주 페이스.
 * 오늘의 사물·연출 방식은 아래 5컷 미션과 장면 재료에 이미 있어 머리말에서 다시 그리지 않는다.
 */
export function NowSceneHero({
  selectedOffset,
  day,
  theme,
  streak,
  completedThisWeek,
  savedInArchive,
  progressPercent,
  nextStepLabel,
  isSaved,
  briefCopyStatus,
  linkCopyStatus,
  onCopyBrief,
  onToggleSaved,
  onCopyShareLink,
  onOpenNextStep,
  onBackToToday,
}: {
  selectedOffset: number;
  day: KstDay;
  theme: DailyTheme;
  streak: number;
  completedThisWeek: number;
  savedInArchive: number;
  progressPercent: number;
  nextStepLabel: string;
  isSaved: boolean;
  briefCopyStatus: CopyStatus;
  linkCopyStatus: CopyStatus;
  onCopyBrief: () => void;
  onToggleSaved: () => void;
  onCopyShareLink: () => void;
  /** "다음 단계" — 오늘 미션 탭의 진행률 카드로 이동한다. */
  onOpenNextStep: () => void;
  /** 지난 영감을 보고 있을 때만 전달 — 오늘 발행본으로 돌아간다. */
  onBackToToday?: () => void;
}) {
  const bt = useBilingual("NowSceneHero");
  const paceStats: readonly PaceStat[] = [
    { icon: Flame, tone: "text-warn", value: `${streak}${bt("일", "d")}`, label: bt("연속 완주", "Streak") },
    { icon: CheckCircle2, tone: "text-good", value: `${completedThisWeek}/7`, label: bt("최근 7일 완주", "Last 7 days") },
    { icon: Bookmark, tone: "text-accent", value: String(savedInArchive), label: bt("저장한 영감", "Saved") },
    { icon: Gauge, tone: "text-cool", value: `${progressPercent}%`, label: bt("선택한 날 진행률", "Day progress") },
  ];

  return (
    <section
      id="daily-spark"
      className="relative scroll-mt-28 overflow-hidden rounded-2xl border border-line bg-panel p-4 sm:p-8"
      aria-labelledby="daily-spark-title"
    >
      <div className="relative grid gap-6">
        <div className="flex min-w-0 flex-col justify-center">
          <p className="text-sm font-semibold text-fg-2">
            {selectedOffset === 0 ? bt("오늘의 장면", "Today's scene") : bt("지난 장면", "Past scene")} · {day.label}
          </p>
          <h2 id="daily-spark-title" className="mt-3 max-w-4xl text-balance break-keep font-display text-[1.75rem] font-bold leading-[1.15] tracking-tight text-fg sm:mt-4 sm:text-5xl">
            {theme.title}
          </h2>
          <p className="mt-2 max-w-2xl break-keep text-base leading-7 text-fg-2 sm:mt-3 sm:text-lg sm:leading-8">{theme.tagline}</p>
          <div className="mt-3 flex flex-wrap gap-2" aria-label={bt("분위기 태그로 레퍼런스 찾기", "Find references by mood")}>
            {theme.moods.map((mood) => (
              <Link
                key={mood}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-canvas/70 px-3.5 text-sm font-semibold text-fg-2 transition-colors hover:border-accent/45 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none"
                to={`/research/assets?q=${encodeURIComponent(mood)}&page=1`}
              >
                #{mood}
              </Link>
            ))}
          </div>

          <div className="mt-4 grid gap-2 sm:mt-6 sm:flex sm:flex-wrap">
            <Link className={PRIMARY_BUTTON} to="/studio" reloadDocument>
              {bt("Studio에서 시작", "Start in Studio")} <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <button type="button" className={ACTION_BUTTON} onClick={onOpenNextStep}>
              <Target size={16} aria-hidden="true" /> {bt("다음 단계", "Next step")} · {nextStepLabel}
            </button>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
            <button type="button" className={QUICK_ACTION} onClick={onCopyBrief}>
              {briefCopyStatus === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {briefCopyStatus === "copied" ? "브리프 복사됨" : "브리프 복사"}
            </button>
            {/* 좁은 화면 3칸에 맞춘 짧은 라벨 — 접근 가능한 이름은 보이는 라벨을 포함한 전체 문장. */}
            <button
              type="button"
              className={cn(QUICK_ACTION, isSaved && "border-accent/45 bg-accent-soft text-accent")}
              aria-pressed={isSaved}
              aria-label={isSaved ? "영감 저장 해제" : "영감 저장"}
              onClick={onToggleSaved}
            >
              <Bookmark size={16} fill={isSaved ? "currentColor" : "none"} aria-hidden="true" />
              {isSaved ? "저장 해제" : "영감 저장"}
            </button>
            <button
              type="button"
              className={QUICK_ACTION}
              aria-label={linkCopyStatus === "copied" ? "링크 복사됨" : "이 영감 링크 복사"}
              onClick={onCopyShareLink}
            >
              {linkCopyStatus === "copied" ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
              {linkCopyStatus === "copied" ? "링크 복사됨" : "링크 복사"}
            </button>
          </div>
          {onBackToToday ? (
            <button type="button" className={cn(ACTION_BUTTON, "mt-2 self-start")} onClick={onBackToToday}>
              <RotateCcw size={16} aria-hidden="true" /> 오늘로 돌아가기
            </button>
          ) : null}
          {briefCopyStatus === "copied" && (
            <span className="sr-only" role="status">
              브리프가 클립보드에 복사되었어요.
            </span>
          )}
          {linkCopyStatus === "copied" && (
            <span className="sr-only" role="status">
              날짜가 포함된 영감 링크가 클립보드에 복사되었어요.
            </span>
          )}
          {(briefCopyStatus === "error" || linkCopyStatus === "error") && (
            <p className="mt-3 text-sm font-semibold text-bad" role="alert">
              {resourceStatusText("resources.status.nowHero.copyFailed", "클립보드에 복사하지 못했어요. 브라우저 권한을 확인하세요.")}
            </p>
          )}
        </div>

      </div>

      <dl className="relative mt-4 grid grid-cols-4 gap-1 border-t border-line pt-3 sm:mt-6 sm:pt-4" aria-label="이번 주 창작 페이스">
        {paceStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="flex min-w-0 flex-col items-start gap-1 px-1 sm:px-3">
              <Icon size={18} className={stat.tone} aria-hidden="true" />
              {/* 의미 순서(이름 → 값)는 지키고, 화면에서는 값을 이름 위에 크게 보여 준다. */}
              <dt className="order-3 break-keep text-xs leading-4 text-fg-2 sm:text-sm">{stat.label}</dt>
              <dd className="order-2 font-display text-lg font-bold tabular-nums text-fg sm:text-2xl">{stat.value}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
