import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { ConfettiBurst, CountUp } from "./fortune-fx";
import { ELEMENT_COLORS, ELEMENT_KO, type FortuneResult } from "./fortune-page-data";
import { FortuneCategoryBars } from "./FortuneCategoryBars";
import { FortuneLuckyFacts } from "./FortuneLuckyFacts";

const GAUGE_LENGTH = 2 * Math.PI * 48;

function ScoreGauge({ score, tx }: { score: number; tx: (source: string) => string }) {
  return (
    <div className="relative grid h-28 w-28 shrink-0 place-items-center sm:row-span-2 sm:h-36 sm:w-36">
      {/* 고득점 축포 */}
      {score >= 85 && <ConfettiBurst count={28} />}
      <svg viewBox="0 0 112 112" className="absolute inset-0 h-full w-full -rotate-90" fill="none" aria-hidden="true">
        <circle cx="56" cy="56" r="48" className="stroke-line/50" strokeWidth="9" />
        <circle
          cx="56"
          cy="56"
          r="48"
          style={{ stroke: "var(--char-accent)" }}
          strokeWidth="9"
          strokeDasharray={GAUGE_LENGTH}
          strokeDashoffset={GAUGE_LENGTH * (1 - score / 100)}
          strokeLinecap="round"
        />
      </svg>
      <p className="relative flex flex-col items-center">
        <CountUp value={score} className="font-display text-4xl font-extrabold leading-none text-fg sm:text-5xl" />
        <span className="mt-1 text-xs font-semibold text-fg-3">{tx("오늘의 점수")}</span>
      </p>
    </div>
  );
}

/** 내 사주에서 온 두 이름표. 누르면 행운 색·방향을 고른 까닭이 열린다. */
function SajuTags({ result, tx }: { result: FortuneResult; tx: (source: string) => string }) {
  if (!result.luckyElement || !result.saju) return null;
  const element = ELEMENT_KO[result.luckyElement] ?? result.luckyElement;
  const tag = "inline-flex items-center gap-1.5 rounded-full bg-raised px-2.5 py-1 text-xs text-fg-2";
  return (
    <details className="group/saju">
      <summary
        title={tx("행운 색·방향을 고른 까닭")}
        className="inline-flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-1.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
      >
        <span className={tag}>
          {tx("일주")} <strong className="text-fg">{result.saju.dayPillar.kanKorean}{result.saju.dayPillar.jiKorean}</strong>
        </span>
        <span className={tag}>
          <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", ELEMENT_COLORS[element[0]]?.dot ?? "bg-fg-3")} />
          {tx("보완 기운")} <strong className="text-fg">{element}</strong>
        </span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 text-fg-3 transition-transform group-open/saju:rotate-180 motion-reduce:transition-none" />
      </summary>
      <p className="pb-2 text-xs leading-relaxed text-fg-2">
        {tx("내 사주에서 오늘 보완하면 좋은 기운이에요. 행운 색과 방향을 여기에 맞췄어요.")}
      </p>
    </details>
  );
}

/** 오늘의 운세 결과 — 점수, 행운 네 가지, 네 갈래 운을 상자 없이 여백과 가는 선으로 나눈다. */
export function FortuneTodayResult({ result, headline, actions, tx }: {
  readonly result: FortuneResult;
  readonly headline: string;
  readonly actions: ReactNode;
  readonly tx: (source: string) => string;
}) {
  const today = result.today;
  if (!today) return null;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2 lg:items-center lg:gap-10">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-3 sm:gap-x-7">
          <ScoreGauge score={today.score} tx={tx} />
          <div className="min-w-0 sm:self-end">
            <p className="text-lg font-bold leading-snug text-fg [word-break:keep-all] sm:text-xl">{tx(headline)}</p>
            <SajuTags result={result} tx={tx} />
          </div>
          <div className="col-span-2 sm:col-span-1 sm:col-start-2 sm:self-start">{actions}</div>
        </div>
        <FortuneLuckyFacts
          color={today.color}
          direction={today.direction}
          time={today.time}
          luckyNumber={today.luckyNumber}
          tx={tx}
          className="border-t border-line/60 pt-6 lg:border-l lg:border-t-0 lg:py-3 lg:pl-10"
        />
      </div>
      {result.categories && (
        <FortuneCategoryBars scores={result.categories} tx={tx} className="border-t border-line/60 pt-6 sm:grid-cols-4" />
      )}
    </div>
  );
}
