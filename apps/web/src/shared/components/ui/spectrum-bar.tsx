import { useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

import { InkBarMultiples } from "@/shared/components/manuscript/chart/InkBarMultiples";
import { InkChartPlate } from "@/shared/components/manuscript/chart/InkChartPlate";
import { SplitTape } from "@/shared/components/manuscript/chart/SplitTape";
import { SpectrumSplitBar } from "@/shared/components/manuscript/chart/SpectrumSplitBar";
import type { Bi, StampKind } from "@/shared/components/manuscript/core/print-types";
import { useRoutePlate } from "@/shared/components/manuscript/core/route-plate";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";
import { useInView } from "@/shared/hooks/use-in-view";
import { cn } from "@/shared/lib/utils";

const GENRES_LABEL: Bi = { ko: "장르", en: "Genres" };
const SPECTRUM_LABEL: Bi = { ko: "장르 스펙트럼", en: "Genre spectrum" };

/**
 * 장르 띠 — 작품의 장르를 같은 몫의 구간으로(먹 / 판 망점 70% / 판 망점 30% …). 장르가 없으면 그리지 않는다.
 * 6px 미만은 카드 가장자리용 가는 띠, 그 이상은 구간 이름이 칸 안에 찍힌 분할 막대.
 * interactive 면 슬라이더: 포인터로 짚거나 화살표·Home·End 로 구간을 옮기면 그 장르 이름이 뜬다.
 */
export function GenreSpectrum({
  genres,
  className,
  height = 4,
  interactive = false,
  label,
}: {
  genres: string[];
  className?: string;
  height?: number;
  /** 짚기(플레이헤드 + 장르 이름) 켜기 */
  interactive?: boolean;
  /** 슬라이더 접근 이름 */
  label?: string;
}) {
  const { text } = usePrintCopy();
  const plate = useRoutePlate();
  const [active, setActive] = useState<number | null>(null);
  const list = genres.map((genre) => genre.trim()).filter(Boolean);
  if (list.length === 0) return null;
  const last = list.length - 1;
  const current = active ?? 0;

  function onMove(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const ratio = Math.min(0.9999, Math.max(0, (event.clientX - rect.left) / rect.width));
    setActive(Math.floor(ratio * list.length));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(last, current + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, current - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else return;
    event.preventDefault();
    setActive(next);
  }

  const art = height < 6
    ? <SplitTape count={list.length} plate={plate} height={height} active={active ?? undefined} />
    : (
      <SpectrumSplitBar
        bare
        plate={plate}
        rows={[{ label: GENRES_LABEL, unit: { ko: "", en: "" }, parts: list.map((genre) => ({ label: { ko: genre, en: genre }, value: 1 })) }]}
      />
    );

  if (!interactive) {
    return <div className={cn("w-full", className)} aria-hidden={height < 6 ? true : undefined}>{art}</div>;
  }
  return (
    <div
      className={cn("relative w-full cursor-ew-resize touch-pan-y", className)}
      onPointerMove={onMove}
      onPointerLeave={() => setActive(null)}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      role="slider"
      tabIndex={0}
      aria-label={label ?? `${text(SPECTRUM_LABEL)}: ${list.join(", ")}`}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={current}
      aria-valuetext={list[current]}
    >
      <div aria-hidden="true">{art}</div>
      {active !== null ? (
        <span
          className="pointer-events-none absolute -top-7 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg shadow-sm"
          style={{ left: `${Math.min(92, Math.max(8, ((active + 0.5) / list.length) * 100))}%` }}
          aria-hidden="true"
        >
          {list[active]}
        </span>
      ) : null}
    </div>
  );
}

const RATING_SCORES = [5, 4, 3, 2, 1] as const;
// 점수는 숫자만(예전과 같은 글자 수). "점수" 는 표 머리와 그림 접근 이름이 맡는다.
const RATING_CATEGORIES: readonly Bi[] = RATING_SCORES.map((score) => ({ ko: `${score}`, en: `${score}` }));
const RATING_METRIC: Bi = { ko: "점수별 비율", en: "Share by score" };
const RATING_HEAD: readonly Bi[] = [{ ko: "점수", en: "Score" }, { ko: "비율", en: "Share" }];
const formatShare = (value: number) => `${Math.round(value)}%`;

/** 점수별 비율(%, 5점 → 1점). 음수·비유한 값은 0으로 막고, 합이 0이면 모두 0. */
function ratingShares(dist: readonly number[]): number[] {
  const safe = RATING_SCORES.map((score) => {
    const value = dist[score - 1];
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  });
  const total = safe.reduce((sum, value) => sum + value, 0);
  return safe.map((value) => (total > 0 ? (value / total) * 100 : 0));
}

/** 평점 분포 — 도표 판 안의 작은 배수 막대 한 판(5점 → 1점, 가장 많은 점수만 판 망점). */
export function DistributionBars({
  dist,
  className,
  stamp,
}: {
  dist: [number, number, number, number, number];
  className?: string;
  /** 정직 도장(예: 추정값이면 "estimate"). */
  stamp?: StampKind;
}) {
  const { text } = usePrintCopy();
  const plate = useRoutePlate();
  const shares = ratingShares(dist);
  const top = Math.max(...shares);
  const emphasis = top > 0 ? shares.indexOf(top) : undefined;
  return (
    <InkChartPlate
      plate={plate}
      stamp={stamp}
      className={className}
      table={{ head: RATING_HEAD, rows: RATING_CATEGORIES.map((category, i) => [text(category), formatShare(shares[i])]) }}
    >
      <InkBarMultiples
        plate={plate}
        metrics={[{ key: "share", label: RATING_METRIC, values: shares, format: formatShare }]}
        categories={RATING_CATEGORIES}
        emphasisIndex={emphasis}
      />
    </InkChartPlate>
  );
}

// 단일 미터 (트렌드/완독률/몰입지수). 라벨 + 값. 화면에 들어오면 채워진다. 값 0 은 빈 트랙.
export function MeterBar({
  value,
  max = 100,
  label,
  color = "var(--color-accent)",
  className,
  suffix = "",
}: {
  value: number;
  max?: number;
  label?: string;
  color?: string;
  className?: string;
  suffix?: string;
}) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const ratio = Number.isFinite(value) && Number.isFinite(max) && max > 0 ? value / max : 0;
  const pct = Math.max(0, Math.min(100, ratio * 100));
  return (
    <div ref={ref} className={cn("flex flex-col gap-1", className)}>
      {label && (
        <div className="flex items-baseline justify-between">
          <span className="text-xs text-fg-2">{label}</span>
          <span className="numeral text-xs text-fg">
            {value}
            {suffix}
          </span>
        </div>
      )}
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-raised">
        {pct > 0 ? (
          <div
            className="absolute inset-y-0 left-0 origin-left rounded-full transition-transform duration-[800ms] ease-out-expo"
            style={{
              width: `${pct}%`,
              backgroundColor: color,
              transform: inView ? "scaleX(1)" : "scaleX(0)",
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
