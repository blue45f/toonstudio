import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { DeskTone } from "./ProductionDesk";
import { DESK_ART } from "./production-desk-art";
import { ProductionAvatar } from "./production-ui";
import "./production-desk.css";

export interface DeskStop {
  readonly id: string;
  readonly label: string;
  readonly picture: string;
  readonly tone: DeskTone;
  /** 동그라미 귀퉁이의 숫자나 표시. */
  readonly mark?: ReactNode;
}

/** 그림 동그라미 하나. 테두리 색과 귀퉁이 표시가 상태를 말한다. */
export function DeskStopFace({ stop }: { readonly stop: DeskStop }) {
  return (
    <span className="desk-stop" data-tone={stop.tone}>
      <span className="desk-stop__face">
        <img src={stop.picture} alt="" width={128} height={128} decoding="async" />
        {stop.mark ?? (stop.tone === "good" ? <Check className="size-3.5" strokeWidth={3.5} aria-hidden="true" /> : null) ? (
          <span className="desk-stop__mark">{stop.mark ?? <Check className="size-3.5" strokeWidth={3.5} aria-hidden="true" />}</span>
        ) : null}
      </span>
      <span className="desk-stop__name">{stop.label}</span>
    </span>
  );
}

/** 왼쪽에서 오른쪽으로 이어지는 길. 세 칸마다 다음 줄로 넘어간다. */
export function DeskRoad({ label, stops }: { readonly label: string; readonly stops: readonly DeskStop[] }) {
  return (
    <div className="desk-road" role="img" aria-label={label}>
      {stops.map((stop) => <DeskStopFace key={stop.id} stop={stop} />)}
    </div>
  );
}

const STRIP_CELLS = 40;

/** 표지 옆에 회차마다 원고 칸을 놓고, 짜 둔 만큼 칠한다. */
export function PlanningArt({ coverUrl, episodes }: {
  readonly coverUrl: string | null;
  readonly episodes: readonly { readonly id: string; readonly number: number; readonly done: number; readonly target: number }[];
}) {
  const bt = useBilingual("PlanningArt");
  if (episodes.length === 0 && !coverUrl) return <ScenePanel scene="planboard" ratio="photo" decorative className="w-full max-w-lg" />;
  return (
    <div className="flex w-full max-w-2xl items-center justify-center gap-5 sm:gap-8">
      <img
        src={coverUrl ?? DESK_ART.story}
        alt=""
        className="aspect-[3/4] w-2/5 max-w-56 rounded-xl object-cover"
        decoding="async"
      />
      <div className="grid min-w-0 flex-1 gap-4">
        {episodes.map((episode) => {
          const filled = episode.target > 0 ? Math.min(STRIP_CELLS, Math.ceil((episode.done / episode.target) * STRIP_CELLS)) : 0;
          return (
            <div
              key={episode.id}
              role="img"
              aria-label={formatI18nTemplate(bt("{v0}화 컷 {v1}/{v2}", "Ep. {v0} cuts {v1}/{v2}"), { v0: episode.number, v1: episode.done, v2: episode.target })}
            >
              <p className="mb-1.5 flex items-baseline justify-between gap-2 text-sm font-semibold text-fg">
                {formatI18nTemplate(bt("{v0}화", "Ep. {v0}"), { v0: episode.number })}
                <span className="font-normal tabular-nums text-fg-2">{episode.done}/{episode.target}</span>
              </p>
              <span className="grid grid-cols-10 gap-0.5 sm:gap-1" aria-hidden="true">
                {Array.from({ length: STRIP_CELLS }, (_, index) => (
                  <span key={index} className={cn("aspect-[4/3] rounded-sm border", index < filled ? "border-accent bg-accent" : "border-line-strong bg-card")} />
                ))}
              </span>
            </div>
          );
        })}
        {episodes.length === 0 ? <img src={DESK_ART.blank} alt="" className="w-full rounded-xl object-cover" decoding="async" /> : null}
      </div>
    </div>
  );
}

/** 이야기 → (꾸러미 준비도) → 받는 공정. */
export function HandoffArt({ fromLabel, toLabel, toPicture, percent, blocked, label }: {
  readonly fromLabel: string;
  readonly toLabel: string;
  readonly toPicture: string;
  readonly percent: number;
  readonly blocked: number;
  readonly label: string;
}) {
  const tone: DeskTone = blocked ? "bad" : "good";
  return (
    <div role="img" aria-label={label} className="grid w-full max-w-2xl grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1fr)] items-center gap-2 [--stop-size:5.5rem] sm:[--stop-size:9rem]">
      <DeskStopFace stop={{ id: "from", label: fromLabel, picture: DESK_ART.story, tone: "good" }} />
      <span className="relative grid place-items-center pb-7">
        <span className="absolute inset-x-[-0.5rem] top-[calc(50%-0.875rem)] border-t-2 border-dashed border-line-strong" />
        <svg viewBox="0 0 80 80" className="relative w-20 sm:w-28" aria-hidden="true">
          <circle cx="40" cy="40" r="36" fill="var(--color-card)" stroke="var(--color-line-strong)" strokeWidth="6" />
          <circle
            cx="40" cy="40" r="36" fill="none" stroke={blocked ? "var(--color-bad)" : "var(--color-good)"} strokeWidth="6"
            pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 40 40)" strokeLinecap="round"
          />
          <text x="40" y="48" textAnchor="middle" fontSize="24" fontWeight="750" fill="var(--color-fg)">{blocked ? `!${blocked}` : percent}</text>
        </svg>
      </span>
      <DeskStopFace stop={{ id: "to", label: toLabel, picture: toPicture, tone: tone === "bad" ? "none" : "wait", mark: tone === "bad" ? undefined : "→" }} />
    </div>
  );
}

export interface FaceSeat { readonly id: string; readonly name: string; readonly role: string; readonly picture: string; readonly active: boolean }

/** 맡은 일 그림 위에 사람 얼굴표가 앉는다. */
export function TeamArt({ label, seats, max = 9 }: { readonly label: string; readonly seats: readonly FaceSeat[]; readonly max?: number }) {
  const shown = seats.length > max ? seats.slice(0, max - 1) : seats;
  return (
    <ul aria-label={label} className="grid w-full max-w-2xl grid-cols-3 gap-x-2 gap-y-4 [--stop-size:3.75rem] sm:gap-y-6 sm:[--stop-size:6rem]">
      {shown.map((seat) => (
        <li key={seat.id} className={cn("desk-stop", seat.active ? null : "opacity-50")} title={seat.role}>
          <span className="desk-stop__face">
            <img src={seat.picture} alt="" width={128} height={128} decoding="async" />
            <ProductionAvatar name={seat.name} size="sm" className="absolute -bottom-1 -right-1" />
          </span>
          <span className="desk-stop__name">{seat.name}</span>
        </li>
      ))}
      {seats.length > max ? (
        <li className="desk-stop">
          <span className="desk-stop__face desk-stop__face--rest">+{seats.length - shown.length}</span>
          <span className="desk-stop__name" aria-hidden="true">{" "}</span>
        </li>
      ) : null}
    </ul>
  );
}

export interface RightsRow { readonly id: string; readonly name: string; readonly cells: readonly DeskTone[] }

const CELL_CLASS: Readonly<Record<DeskTone, string>> = {
  good: "bg-good text-canvas", wait: "bg-warn text-canvas", bad: "bg-bad text-canvas", none: "border border-dashed border-line-strong",
};
const CELL_MARK: Readonly<Record<DeskTone, string>> = { good: "✓", wait: "?", bad: "!", none: "" };

/** 사람마다 권리 도장이 찍혔는지 보는 칸. */
export function RightsArt({ columns, rows, toneLabel }: {
  readonly columns: readonly { readonly id: string; readonly label: string; readonly picture: string }[];
  readonly rows: readonly RightsRow[];
  readonly toneLabel: (tone: DeskTone) => string;
}) {
  const bt = useBilingual("RightsArt");
  return (
    <table className="w-full max-w-xl table-fixed border-separate border-spacing-2">
      <caption className="sr-only">{bt("사람별 권리 확인", "Rights checks by person")}</caption>
      <thead>
        <tr>
          <td className="w-1/4" />
          {columns.map((column) => (
            <th key={column.id} scope="col" className="pb-1 text-center text-sm font-semibold text-fg">
              <img src={column.picture} alt="" className="mx-auto mb-1.5 size-12 rounded-xl object-cover sm:size-20" decoding="async" />
              <span className="block truncate">{column.label}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row" className="truncate pr-1 text-left text-sm font-semibold text-fg">{row.name}</th>
            {row.cells.map((tone, index) => (
              <td key={columns[index]?.id ?? index} className={cn("h-12 rounded-xl text-center text-xl font-bold sm:h-16", CELL_CLASS[tone])}>
                <span aria-hidden="true">{CELL_MARK[tone]}</span>
                <span className="sr-only">{toneLabel(tone)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface TimelineDot { readonly id: string; readonly lane: string; readonly title: string; readonly mine: boolean }

/** 사람마다 한 줄. 왼쪽이 먼저, 오른쪽이 최근이다. */
export function ActivityArt({ label, lanes, dots, from, to }: {
  readonly label: string;
  readonly lanes: readonly { readonly id: string; readonly name: string }[];
  readonly dots: readonly TimelineDot[];
  readonly from: string;
  readonly to: string;
}) {
  return (
    <div role="img" aria-label={label} className="grid w-full max-w-2xl gap-3 sm:gap-5">
      {lanes.map((lane) => (
        <div key={lane.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
          <span className="flex min-w-0 flex-col items-center gap-1 sm:flex-row sm:gap-2">
            <ProductionAvatar name={lane.name} size="lg" />
            <span className="max-w-full truncate text-xs font-semibold text-fg sm:text-sm">{lane.name}</span>
          </span>
          <span className="relative grid h-14 items-center" style={{ gridTemplateColumns: `repeat(${Math.max(1, dots.length)}, minmax(0, 1fr))` }}>
            <span className="absolute inset-x-0 top-1/2 border-t-2 border-line" />
            {dots.map((dot, index) => dot.lane === lane.id ? (
              <span key={dot.id} title={dot.title} style={{ gridColumn: index + 1, gridRow: 1 }} className={cn("relative mx-auto size-4 rounded-full sm:size-6", dot.mine ? "bg-accent" : "bg-fg-2")} />
            ) : null)}
          </span>
        </div>
      ))}
      <p className="ml-[5.25rem] flex justify-between text-sm tabular-nums text-fg-2 sm:ml-[7.75rem]"><span>{from}</span><span>{to}</span></p>
    </div>
  );
}
