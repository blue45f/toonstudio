/**
 * 사람 탭의 후보 한 줄: 전신 크리에이터 아바타(스튜디오 무대) / 추상 도장(도면) · 이름 / 직군 · 상태 · 한줄 간판 · 실시간 말풍선 · 미터 · 금액 · [자리에 넣기].
 * 줄을 누르면 펼침: 24시간 띠(시간대를 알 때만) · 신뢰 기록(서버 사람, 확인된 인계 3회 이상만) · 맞는/안 맞는 이유 · [말 걸기] [바닥에서 보기].
 * 점수 숫자는 없다. 줄 순서가 적합 순서다.
 */

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { PlazaAssignControl } from "./PlazaAssignControl";
import { PlazaDayBand } from "./PlazaDayBand";
import { PlazaFitMeter } from "./PlazaFitMeter";
import { PlazaPersonGlyph } from "./PlazaPersonGlyph";
import { PlazaAvatarFigure } from "./avatar/PlazaAvatarFigure";
import { PlazaCastPortrait } from "./avatar/PlazaCastPortrait";
import { resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { availabilityCopyKey, legendCopyKey, reasonCopyKey, usePlazaCopy, worstCopyKey } from "./plaza-copy";
import { PLAZA_ZONE_PIGMENT } from "./plaza-guild-icons";
import { pickRowReasons, showsTrust } from "./plaza-people-model";
import type {
  FitAxis,
  InviteGate,
  PlazaAvailability,
  PlazaEmoteId,
  PlazaFit,
  PlazaPerson,
  PlazaPrimaryId,
  PlazaVisualMode,
} from "./plaza-types";

export interface PlazaCandidateRowProps {
  readonly person: PlazaPerson;
  readonly fit: PlazaFit | undefined;
  readonly axes: readonly FitAxis[];
  readonly gate: InviteGate;
  /** 넣을 자리(내 모집에서 고른 빈자리). */
  readonly target: { readonly postId: string; readonly slotId: string } | null;
  readonly expanded: boolean;
  readonly primaryId: PlazaPrimaryId | null;
  readonly visualMode?: PlazaVisualMode;
  readonly bubbleText?: string | null;
  readonly emoteId?: PlazaEmoteId | null;
  readonly onToggle: (personId: string) => void;
  readonly onTalk: (personId: string) => void;
  readonly onShowOnFloor: (personId: string) => void;
  readonly onAssign: (personId: string) => Promise<void>;
  /** 화면 시각. 시험에서 고정한다. */
  readonly nowMs?: number;
}

const BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong px-3 text-sm text-fg [word-break:keep-all] transition-colors duration-150 hover:border-fg motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const AVAILABILITY_DOT: Readonly<Record<PlazaAvailability, string>> = {
  now: "var(--color-good)",
  "with-notice": "var(--color-accent)",
  "on-deadline": "var(--color-warn)",
};

const AVAILABILITY_BADGE: Readonly<Record<PlazaAvailability, string>> = {
  now: "border-[color-mix(in_srgb,var(--color-good)_40%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-good)_10%,var(--color-panel))] text-fg",
  "with-notice": "border-[color-mix(in_srgb,var(--color-accent)_40%,var(--color-line))] bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-panel))] text-fg",
  "on-deadline": "border-line bg-panel text-fg-2",
};

export function PlazaCandidateRow({
  person,
  fit,
  axes,
  gate,
  target,
  expanded,
  primaryId,
  visualMode = "studio",
  bubbleText = null,
  emoteId = null,
  onToggle,
  onTalk,
  onShowOnFloor,
  onAssign,
  nowMs,
}: PlazaCandidateRowProps) {
  const { pc, krw, roleLabel, toolLabel } = usePlazaCopy();
  const detailsId = useId();
  const isExample = person.provenance === "example";
  const isStudio = visualMode === "studio";
  const archetypeId = resolveArchetypeForRole(person.roleCode, person.avatarArchetype);
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    if (nowMs !== undefined || person.freshness !== "recent") return undefined;
    const syncTimer = window.setTimeout(() => setClockMs(Date.now()), 0);
    const interval = window.setInterval(() => setClockMs(Date.now()), 60_000);
    return () => {
      window.clearTimeout(syncTimer);
      window.clearInterval(interval);
    };
  }, [nowMs, person.freshness]);
  const effectiveNowMs = nowMs ?? clockMs;
  const minutesAgo = Math.max(1, Math.round((effectiveNowMs - person.updatedAtMs) / 60_000));
  const status =
    person.freshness === "recent"
      ? `${pc(availabilityCopyKey(person.availability))} · ${pc("av.recent", { n: minutesAgo })}`
      : pc(availabilityCopyKey(person.availability));
  const worst = fit && fit.worst && axes.includes(fit.worst.axis) ? fit.worst : undefined;
  const worstText = worst
    ? pc(worstCopyKey(worst), worst.amount === undefined ? undefined : { d: krw(worst.amount) })
    : null;
  const trust = showsTrust(person) ? person.trust : undefined;
  const reasons = fit ? pickRowReasons(fit, axes) : [];
  const topTools = person.tools.slice(0, 2);
  const gridCols = isStudio ? "grid-cols-[2.5rem_minmax(0,1fr)]" : "grid-cols-[1.75rem_minmax(0,1fr)]";

  return (
    <li
      data-plaza-person-row={person.id}
      data-provenance={person.provenance}
      data-expanded={expanded ? "true" : "false"}
      className={`relative border-b border-line pl-2.5 last:border-b-0 ${isExample ? "border-dashed" : ""}`}
    >
      <span
        aria-hidden="true"
        data-plaza-zone-pigment={person.zone}
        className="absolute inset-y-2 left-0 w-1 rounded-full"
        style={{ backgroundColor: PLAZA_ZONE_PIGMENT[person.zone] }}
      />
      <div className={`grid min-h-16 ${gridCols} gap-x-3 gap-y-1.5 py-2.5`}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => onToggle(person.id)}
          className={`col-span-2 grid min-h-11 w-full min-w-0 ${isStudio ? "grid-cols-[2.5rem_minmax(0,1fr)_auto]" : "grid-cols-[1.75rem_minmax(0,1fr)_auto]"} items-start gap-x-3 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
        >
          <span className="flex items-center justify-center pt-0.5">
            {isStudio ? (
              <PlazaAvatarFigure
                archetypeId={archetypeId}
                availability={person.availability}
                freshness={person.freshness}
                facing={person.facing ?? "down"}
                emoteId={emoteId ?? person.emoteId ?? null}
                kind={isExample ? "example" : "person"}
                size={38}
              />
            ) : (
              <PlazaPersonGlyph
                roleCode={person.roleCode}
                availability={person.availability}
                kind={isExample ? "example" : "person"}
                freshness={person.freshness}
                size={28}
              />
            )}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-fg" data-user-content={isExample ? undefined : ""}>
                {person.name}
              </span>
              <span
                data-plaza-availability-badge={person.availability}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none [word-break:keep-all] ${AVAILABILITY_BADGE[person.availability]}`}
              >
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: AVAILABILITY_DOT[person.availability] }}
                />
                {pc(legendCopyKey(person.availability))}
              </span>
              {isExample ? <span className="shrink-0 text-xs text-fg-3">{pc("ex.tag")}</span> : null}
            </span>
            <span className="text-xs text-fg-2 [word-break:keep-all]">
              {roleLabel(person.roleCode)} · {status}
            </span>
            {topTools.length > 0 ? (
              <span className="mt-0.5 flex flex-wrap items-center gap-1" data-plaza-row-tools="">
                {topTools.map((tool) => (
                  <span
                    key={tool}
                    className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11px] font-medium text-fg-2"
                  >
                    {toolLabel(tool)}
                  </span>
                ))}
              </span>
            ) : null}
            {person.headline ? (
              <span className="mt-0.5 truncate text-xs text-fg-3" data-user-content={isExample ? undefined : ""}>
                {person.headline}
              </span>
            ) : null}
            {bubbleText ? (
              <span className="mt-1 inline-flex max-w-full truncate rounded-md border border-accent/50 bg-accent-soft px-2 py-0.5 text-xs font-medium text-fg" data-user-content="">
                {bubbleText}
              </span>
            ) : null}
            {fit && axes.length > 0 ? (
              <span className="mt-1 flex items-center gap-2">
                <PlazaFitMeter fit={fit} axes={axes} />
                {worstText ? <span className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">{worstText}</span> : null}
              </span>
            ) : null}
          </span>
          <ChevronDown
            size={16}
            strokeWidth={1.5}
            aria-hidden="true"
            className={`mt-1 shrink-0 text-fg-3 motion-safe:transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>
        <div className="col-start-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {person.cutRateKrw !== undefined ? (
            <span className="text-sm text-fg-2 tabular-nums">{pc("card.rate", { amount: krw(person.cutRateKrw) })}</span>
          ) : null}
          <PlazaAssignControl personId={person.id} gate={gate} target={target} primaryId={primaryId} onAssign={onAssign} />
        </div>
        <div id={detailsId} hidden={!expanded} className="col-start-2 flex flex-col gap-3 pb-1 pt-1">
          {expanded ? (
            <>
              <div className="flex items-center gap-2.5 rounded-xl border border-line bg-canvas p-2.5">
                {isStudio ? (
                  <PlazaCastPortrait archetypeId={archetypeId} pose="work" size={48} />
                ) : (
                  <PlazaPersonGlyph roleCode={person.roleCode} availability={person.availability} size={28} />
                )}
                {person.tools.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1" data-plaza-candidate-tools="">
                    {person.tools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11px] font-medium text-fg-2"
                      >
                        {toolLabel(tool)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-fg-2 [word-break:keep-all]">
                    {roleLabel(person.roleCode)} · {status}
                  </span>
                )}
              </div>
              {person.utcOffsetHours !== undefined ? <PlazaDayBand utcOffsetHours={person.utcOffsetHours} example={isExample} /> : null}
              {trust ? (
                <div data-plaza-trust="" className="flex flex-col gap-0.5">
                  <p className="text-sm text-fg tabular-nums">
                    {trust.handoffs < 10
                      ? pc("trust.few", { k: trust.handoffs, j: Math.round((trust.onTimePct / 100) * trust.handoffs) })
                      : pc("trust.many", { p: Math.round(trust.onTimePct), q: Math.round(trust.cleanPassPct), k: trust.handoffs })}
                  </p>
                  <p className="text-xs text-fg-3 [word-break:keep-all]">{pc("trust.source")}</p>
                </div>
              ) : null}
              {reasons.length > 0 ? (
                <ul className="flex flex-col gap-0.5" data-plaza-reasons="">
                  {reasons.map((reason) => (
                    <li key={reason.code} className="text-sm text-fg-2 tabular-nums [word-break:keep-all]">
                      {pc(reasonCopyKey(reason.code), reason.amount === undefined ? undefined : { d: krw(reason.amount) })}
                    </li>
                  ))}
                </ul>
              ) : null}
              {isExample ? <p className="text-xs text-fg-3 [word-break:keep-all]">{pc("card.exampleNote")}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => onTalk(person.id)} className={BTN}>
                  {pc("card.talk")}
                </button>
                <button type="button" onClick={() => onShowOnFloor(person.id)} className={`${BTN} border-line text-fg-2`}>
                  {pc("people.showOnFloor")}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </li>
  );
}
