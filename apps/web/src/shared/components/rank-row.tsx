import { ChevronUp, ChevronDown, Minus, HelpCircle } from "lucide-react";
import { memo, useId, useState } from "react";

import { AdultOverlay } from "./adult-overlay";
import { PlatformTags } from "./availability";
import { CountUp } from "./count-up";
import { CoverImage } from "./cover-image";
import { SceneCoverArt } from "./scene-cover-art";
import { ScoreBreakdown } from "./score-breakdown";
import { GenreChip } from "./ui/chip";
import { RatingInline } from "./ui/stars";

import { STATUS_EN, TYPE_EN } from "@/shared/lib/catalog-names-en";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { ratingIsEstimated, statsAreEstimated } from "@/shared/lib/estimate";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { type RankedTitle, type RankAxis } from "@/shared/lib/ranking";
import { TYPE_LABEL, STATUS_LABEL } from "@/shared/lib/taxonomy";
import { cn, formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

// 미니 표지 썸네일
export function MiniPoster({
  title,
  className,
  priority = false,
}: {
  title: { id?: string; slug?: string; title: string; cover: [string, string]; type: string; genres?: readonly string[]; coverImage?: string; ageRating?: string };
  className?: string;
  priority?: boolean;
}) {
  const hasRenderableCover = isRenderableCoverUrl(title.coverImage);
  const miniFallback = (
    <span aria-hidden="true" data-cover-fallback="true" className="relative block size-full overflow-hidden">
      <SceneCoverArt seed={title.id || title.slug || title.title} />
    </span>
  );

  return (
    <span
      className={cn(
        "relative grid aspect-[3/4] place-items-center overflow-hidden rounded-md border border-[oklch(0.95_0.01_85/0.14)] font-display text-sm font-bold text-[oklch(0.97_0.012_85)] shadow-[inset_0_1px_0_oklch(1_0_0/0.12)]",
        title.type === "webnovel" && "font-serif",
        className
      )}
      style={{
        background: buildSafeCoverBackground({ cover: title.cover, genres: title.genres, angleDeg: 145 }),
      }}
    >
      {hasRenderableCover && title.coverImage ? (
        <CoverImage
          src={title.coverImage}
          alt=""
          priority={priority}
          fallback={miniFallback}
          srcSet={coverStandardSrcSet(title.coverImage)}
          sizes="3.5rem"
          className="absolute inset-0 size-full object-cover contrast-[1.03] saturate-[1.04]"
        />
      ) : (
        miniFallback
      )}
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,oklch(0.13_0.012_70/0.62),transparent_58%)]" />
      <span className="pointer-events-none absolute inset-x-1.5 top-1.5 h-px bg-[oklch(0.95_0.01_85/0.24)]" />
      {title.ageRating === "19" && <AdultOverlay compact hasCover={hasRenderableCover} />}
    </span>
  );
}

// 목록 진입 스태거 파라미터 — 첫 화면 분량(12행)까지만 순차 등장시키고, 이후 행은 즉시 표시한다.
// 200행짜리 긴 리스트에서 아래 행들이 하염없이 늦게 나타나는 느낌을 방지(캡 밖은 애니메이션 자체 생략).
// 등장 모션 자체는 ranking-board가 StaggerReveal(stepMs·limit)로 입히고, RankRow는
// 이 상수를 카운트업 게이팅에만 쓴다.
export const RANK_ENTRY_STAGGER_CAP = 12;
export const RANK_ENTRY_STAGGER_STEP_MS = 45;

function Delta({ delta }: { delta: number }) {
  const bt = useBilingual("RankRow");
  if (delta > 0)
    return (
      <span className="flex items-center text-xs font-semibold text-good tnum">
        <ChevronUp size={12} strokeWidth={3} aria-hidden="true" />
        <span aria-hidden="true">{delta}</span>
        <span className="sr-only">{bt(`${delta}계단 상승`, `Up ${delta}`)}</span>
      </span>
    );
  if (delta < 0)
    return (
      <span className="flex items-center text-xs font-semibold text-bad tnum">
        <ChevronDown size={12} strokeWidth={3} aria-hidden="true" />
        <span aria-hidden="true">{Math.abs(delta)}</span>
        <span className="sr-only">{bt(`${Math.abs(delta)}계단 하락`, `Down ${Math.abs(delta)}`)}</span>
      </span>
    );
  return (
    <span className="flex items-center">
      <Minus size={12} className="text-fg-3" aria-hidden="true" />
      <span className="sr-only">{bt("순위 변동 없음", "No change")}</span>
    </span>
  );
}

// memo — 보드의 다른 상태(필터·보기 방식 등)가 바뀌어도 이 행의 props
// (ranked 객체·axis·metric)가 같으면 재렌더하지 않는다. metric은 보드가
// useMemo로 축 단위 고정하므로 동일성이 유지된다.
export const RankRow = memo(function RankRow({
  ranked,
  axis = "popular",
  metric,
  className,
  entryIndex,
}: {
  ranked: RankedTitle;
  axis?: RankAxis;
  metric?: (t: RankedTitle["title"]) => {
    label: string;
    labelEn: string;
    value: string;
    /** 정수 지표(트렌드·몰입·완독률)일 때 진입 카운트업용 원시값. 없으면 문자열 그대로 표시. */
    countTo?: number;
    countSuffix?: string;
  };
  className?: string;
  /** 목록 진입 스태거 인덱스 — 캡(12) 미만이면 지표 카운트업. 등장 지연은 보드의 StaggerReveal이 담당한다. */
  entryIndex?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailId = useId();
  const { title, rank, delta } = ranked;
  const top3 = rank <= 3;
  const m = metric?.(title);
  const live = ranked.evidence?.liveMatched ? ranked.evidence : null;
  const t = useT();
  const bt = useBilingual("RankRow");
  // 추정 작품의 비-별점 지표(조회·관심·완독률·몰입·트렌드)엔 ≈ 표시.
  // 별점 축(rating·hidden)은 RatingInline이 이미 ≈를 붙이므로 중복 표기를 피한다.
  const estimated = statsAreEstimated(title);
  const metricEstimated = estimated && axis !== "rating" && axis !== "hidden";
  // 진입 스태거 대상(첫 화면 분량)만 카운트업 — 캡 밖 행은 즉시 정적 표시(rAF 낭비 방지).
  const staggered = entryIndex !== undefined && entryIndex < RANK_ENTRY_STAGGER_CAP;

  return (
    <div
      className={cn(
        "group/row flex flex-col rounded-xl border border-line/45 bg-card/35 transition-colors duration-150 hover:border-line hover:bg-card overflow-hidden",
        expanded && "border-accent/40 bg-card shadow-sm",
        className
      )}
    >
      {/* Main Row Content — 1열 48px 이상 + 2열 54px(3:4) 표지 썸네일, 누르는 곳은 작품 링크 하나, 산식 보기는 포인터·초점이 올 때만 */}
      <div className="relative grid grid-cols-[3rem_3.375rem_minmax(0,1fr)_auto] items-center gap-2.5 px-2.5 py-2.5 sm:grid-cols-[3.5rem_3.375rem_minmax(0,1fr)_auto] sm:gap-4 sm:px-3">
        {/* 순위 배지(표시 전용 — 중복 토글 제거) */}
        <div
          data-rank-row-badge={rank}
          className={cn(
            "relative flex min-h-11 w-full flex-col items-center justify-center rounded-[var(--layout-control-radius,0.625rem)] border px-1 py-1",
            top3 ? "border-accent/45 bg-accent/10 text-accent" : "border-line/70 bg-canvas/40 text-fg-3",
            expanded && "border-accent bg-accent-soft/40"
          )}
        >
          <span
            className={cn(
              "numeral tabular-nums leading-none",
              top3 ? "text-2xl sm:text-3xl text-accent" : "text-xl sm:text-2xl text-fg-3"
            )}
          >
            {rank}
          </span>
          <Delta delta={delta} />
          {top3 && (
            <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-accent shadow-[0_0_0_2px_oklch(0.205_0.01_66)]" />
          )}
        </div>

        <MiniPoster
          title={title}
          priority={entryIndex !== undefined && entryIndex < 6}
          className="w-[54px] shrink-0 transition-transform group-hover/row:scale-105"
        />

        {/* 줄 어디를 눌러도 작품으로 간다. */}
        <Link
          href={`/title/${title.slug}`}
          className="min-w-0 flex-1 outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
        >
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm font-semibold text-fg transition-colors group-hover/row:text-accent">
              {title.title}
            </h3>
            <span className="hidden shrink-0 rounded-full border border-line bg-canvas/45 px-1.5 py-0.5 text-xs font-medium uppercase tracking-wide text-fg-3 sm:inline-flex">
              {bt(TYPE_LABEL[title.type], TYPE_EN[title.type])}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <RatingInline value={title.stats.ratingAvg} estimated={ratingIsEstimated(title)} size="xs" />
            <span className="hidden text-xs text-fg-3 sm:inline">
              {title.author} · {bt(STATUS_LABEL[title.status], STATUS_EN[title.status])}
            </span>
            <PlatformTags availability={title.availability} max={2} />
            {live && (
              <span className="rounded-md border border-good/30 bg-good/10 px-1.5 py-0.5 text-xs font-medium text-good">
                LIVE #{live.liveRank} · {live.livePlatform}
              </span>
            )}
          </div>
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="hidden items-center gap-1.5 md:flex">
            {title.genres.slice(0, 2).map((g, index) => (
              <GenreChip key={`${g}-${index}`} genre={g} size="sm" className="hidden lg:inline-flex first:inline-flex" />
            ))}
          </div>
          
          <div className="text-right">
            <div className="numeral tnum text-sm text-fg font-semibold">
              {metricEstimated && <span className="text-fg-3" aria-hidden>≈</span>}
              {/* 정수 지표 + 스태거 구간이면 카운트업(첫 화면만 — 캡 밖 행은 정적 표시). */}
              {m?.countTo !== undefined && staggered ? (
                <CountUp value={m.countTo} suffix={m.countSuffix ?? ""} duration={0.85} />
              ) : m ? (
                m.value
              ) : (
                formatCount(title.stats.views)
              )}
            </div>
            <div className="text-xs text-fg-3">{m ? bt(m.label, m.labelEn) : t("ranking.metric.views")}</div>
          </div>
          {/* 줄에 포인터나 초점이 올 때만 나온다. 손가락 화면은 작품 자세히 화면의 산식 분해가 같은 일을 한다. */}
          <button
            type="button"
            data-testid="rank-row-why-btn"
            onClick={() => setExpanded(!expanded)}
            title={t("ranking.detailTitle")}
            aria-label={`${title.title} · ${bt("왜 이 순위?", "Why this rank?")}`}
            aria-expanded={expanded}
            aria-controls={detailId}
            className={cn(
              "relative z-10 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-fg-2 transition-opacity duration-150 hover:bg-raised hover:text-accent focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent group-hover/row:opacity-100 group-focus-within/row:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden",
              expanded ? "text-accent opacity-100" : "opacity-0"
            )}
          >
            <HelpCircle size={18} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Expanded Score breakdown panel — 8축 산식 분해 ScoreBreakdown 연동(중첩 카드 금지) */}
      {expanded ? (
        <div
          id={detailId}
          data-testid="rank-row-score-breakdown"
          className="border-t border-line/60 bg-canvas/45 px-3 py-3 text-xs rounded-b-xl animate-fade-in motion-reduce:animate-none"
        >
          {title.synopsis ? (
            <p className="mb-3 line-clamp-3 max-w-3xl leading-relaxed text-fg-2">{title.synopsis}</p>
          ) : null}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-accent text-xs tracking-[0.02em]">
              {t("ranking.breakdownTitle")}
            </span>
            <span className="font-mono text-xs text-fg-3 tabular-nums">
              {t("ranking.totalScore")}: <strong className="text-fg font-semibold">{ranked.score.toFixed(2)}</strong>
            </span>
          </div>
          <ScoreBreakdown title={title} axis={axis} allowAxisSwitch compact />
          <p className="mt-2 text-xs text-fg-3 leading-relaxed break-keep">
            {t("ranking.breakdownDescription")}
          </p>
        </div>
      ) : null}
    </div>
  );
});
