/**
 * 24시간 띠: 위 줄 = 내 작업 시간(서울 기준, 이 기기에 저장), 아래 줄 = 상대 작업 시간(상대 UTC 오프셋 + 하루 10–22시 가정).
 * 겹치는 칸은 꽉 채우고, 한쪽만 일하는 칸은 테두리만, 둘 다 쉬는 칸은 비운다.
 * 시간대를 아는 사람에게만 그린다 — 부르는 쪽이 utcOffsetHours 가 있을 때만 이 부품을 쓴다.
 */

import { useId, useState } from "react";

import { usePlazaCopy } from "./plaza-copy";
import { computeDayOverlap, readMyHours, writeMyHours } from "./plaza-people-model";
import type { PlazaWorkHours } from "./plaza-people-model";

export interface PlazaDayBandProps {
  readonly utcOffsetHours: number;
  /** 예시 인물의 설정값이면 "예시 설정값" 꼬리를 붙인다. */
  readonly example: boolean;
}

const CELL_W = 10;
const ROW_H = 7;

function BandRow({ cells, other, y }: { readonly cells: readonly boolean[]; readonly other: readonly boolean[]; readonly y: number }) {
  return (
    <>
      {cells.map((on, hour) => {
        if (!on) return null;
        const overlap = other[hour];
        return (
          <rect
            key={hour}
            data-plaza-band-cell={overlap ? "overlap" : "own"}
            x={hour * CELL_W + 0.5}
            y={y + 0.5}
            width={CELL_W - 2}
            height={ROW_H - 1}
            strokeWidth={1}
            style={overlap ? { fill: "var(--color-good)", stroke: "var(--color-good)" } : { fill: "none", stroke: "var(--color-line-strong)" }}
          />
        );
      })}
    </>
  );
}

export function PlazaDayBand({ utcOffsetHours, example }: PlazaDayBandProps) {
  const { pc, pair } = usePlazaCopy();
  const bt = (ko: string, en: string) => pair({ ko, en });
  const [myHours, setMyHours] = useState<PlazaWorkHours>(readMyHours);
  const [editing, setEditing] = useState(false);
  const id = useId();
  const overlap = computeDayOverlap(myHours, utcOffsetHours);
  const sentence = overlap.range
    ? pc("band.overlap", { h: overlap.hours, a: overlap.range.from, b: overlap.range.to })
    : bt("겹치는 작업 시간이 없어요", "No overlapping work hours");

  const update = (next: PlazaWorkHours) => {
    if (next.start === next.end) return;
    setMyHours(next);
    writeMyHours(next);
  };

  const hourOptions = Array.from({ length: 25 }, (_, h) => h);
  const selectClass =
    "min-h-11 rounded-lg border border-line bg-canvas px-2 text-sm text-fg tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  return (
    <div data-testid="plaza-day-band" className="flex flex-col gap-1.5">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
          <svg
            role="img"
            aria-label={sentence}
            viewBox={`0 0 ${24 * CELL_W} 16`}
            preserveAspectRatio="none"
            className="block h-4 w-full min-w-0"
            focusable="false"
          >
            <BandRow cells={overlap.mine} other={overlap.theirs} y={0} />
            <BandRow cells={overlap.theirs} other={overlap.mine} y={ROW_H + 2} />
          </svg>
          <div
            aria-hidden="true"
            data-plaza-day-ticks=""
            className="flex items-center justify-between text-[11px] leading-none text-fg-3 tabular-nums"
          >
            <span>0</span>
            <span>6</span>
            <span>12</span>
            <span>18</span>
            <span>24</span>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={editing}
          aria-controls={`${id}-hours`}
          onClick={() => setEditing((v) => !v)}
          className="min-h-11 min-w-11 shrink-0 rounded-lg px-2 text-sm text-fg-2 underline-offset-4 hover:text-fg hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {pc("band.edit")}
        </button>
      </div>
      <p className="text-sm text-fg-2 tabular-nums [word-break:keep-all]" aria-hidden="true">
        {sentence}
      </p>
      <p className="text-xs text-fg-3 [word-break:keep-all]">
        {pc("band.assume")}
        {example ? <span data-plaza-band-example=""> · {pc("band.example")}</span> : null}
      </p>
      {editing ? (
        <div id={`${id}-hours`} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-fg-3">
            {bt("내 작업 시작(서울)", "My start (Seoul)")}
            <select className={selectClass} value={myHours.start} onChange={(e) => update({ ...myHours, start: Number(e.target.value) })}>
              {hourOptions.slice(0, 24).map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-fg-3">
            {bt("내 작업 끝(서울)", "My end (Seoul)")}
            <select className={selectClass} value={myHours.end} onChange={(e) => update({ ...myHours, end: Number(e.target.value) })}>
              {hourOptions.slice(1).map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}
