import { Clock, Compass, Palette } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import { clockWedge, luckyBearing, luckyHours, luckySwatch } from "./fortune-lucky";

const RING = "h-12 w-12 text-fg-2";

function Swatch({ color }: { color: string }) {
  const fill = luckySwatch(color);
  if (!fill) return <Palette className="h-8 w-8 text-fg-2" />;
  return <span className="block h-11 w-11 rounded-full border-2 border-line-strong" style={{ background: fill }} />;
}

function CompassDial({ direction }: { direction: string }) {
  const bearing = luckyBearing(direction);
  if (bearing === null) return <Compass className="h-8 w-8 text-fg-2" />;
  return (
    <svg viewBox="0 0 48 48" className={RING} fill="none">
      <circle cx="24" cy="24" r="21" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
      <path d="M24 3v6" stroke="currentColor" strokeWidth="3" />
      <path d="M45 24h-4M24 45v-4M3 24h4" stroke="currentColor" strokeOpacity="0.6" strokeWidth="2" />
      <g transform={`rotate(${bearing} 24 24)`}>
        <path d="M24 9l6 15H18z" className="fill-accent" />
        <path d="M24 37l6-13H18z" fill="currentColor" fillOpacity="0.3" />
      </g>
    </svg>
  );
}

function ClockDial({ time }: { time: string }) {
  const hours = luckyHours(time);
  if (!hours) return <Clock className="h-8 w-8 text-fg-2" />;
  return (
    <svg viewBox="0 0 48 48" className={RING} fill="none">
      <path d={clockWedge(hours.from, hours.to, 24, 20)} className="fill-accent" />
      <circle cx="24" cy="24" r="21" stroke="currentColor" strokeOpacity="0.45" strokeWidth="2" />
      <path d="M24 3v5M45 24h-4M24 45v-4M3 24h4" stroke="currentColor" strokeWidth="2" />
      <circle cx="24" cy="24" r="2.5" fill="currentColor" />
    </svg>
  );
}

function Fact({ glyph, label, value, full }: { glyph: ReactNode; label: string; value?: string; full?: string }) {
  return (
    <li className="flex min-w-0 flex-col items-center text-center" title={full}>
      <span className="grid h-12 w-12 place-items-center" aria-hidden={value ? true : undefined}>{glyph}</span>
      <span className="mt-2 text-xs text-fg-3">{label}</span>
      {value ? <span className="text-sm font-bold text-fg [word-break:keep-all]">{value}</span> : null}
    </li>
  );
}

/** 행운 색·방향·시간·숫자를 견본·나침반·시계·숫자로 보여 준다. 없는 값은 자리를 만들지 않는다. */
export function FortuneLuckyFacts({ color, direction, time, luckyNumber, tx, className }: {
  readonly color: string;
  readonly direction?: string;
  readonly time?: string;
  readonly luckyNumber: number;
  readonly tx: (source: string) => string;
  readonly className?: string;
}) {
  const hours = time ? luckyHours(time) : null;
  const shortTime = hours ? `${tx(hours.half)} ${hours.from}–${hours.to}${tx("시")}` : time;
  return (
    <ul aria-label={tx("오늘의 행운")} className={cn("grid auto-cols-fr grid-flow-col gap-2", className)}>
      <Fact glyph={<Swatch color={color} />} label={tx("행운 색")} value={tx(color)} />
      {direction ? <Fact glyph={<CompassDial direction={direction} />} label={tx("행운 방향")} value={tx(direction)} /> : null}
      {time ? <Fact glyph={<ClockDial time={time} />} label={tx("행운 시간")} value={shortTime} full={time} /> : null}
      <Fact
        glyph={<span className="font-display text-4xl font-extrabold leading-none text-fg">{luckyNumber}</span>}
        label={tx("행운 숫자")}
      />
    </ul>
  );
}
