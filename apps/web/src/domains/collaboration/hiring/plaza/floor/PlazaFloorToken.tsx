/**
 * 바닥 위 토큰: 사람(추상 도장) · 무리(+N) · 모집 쪽지 · 나. 얼굴·몸을 그리지 않는다.
 * 다른 사람 토큰은 자리 좌표로 한 번 그리고(memo) 움직이지 않는다. 위치는 transform으로만 놓는다.
 * 알림 반경 강조(data-alert)는 엔진이 DOM 속성으로 켜고 끈다.
 */

import { Clock } from "lucide-react";
import { memo } from "react";
import type { Ref } from "react";

import { PlazaPersonGlyph } from "../PlazaPersonGlyph";
import type { PlazaPerson, Provenance, SyncState } from "../plaza-types";

const LABEL_CLASS =
  "pointer-events-none absolute left-1/2 top-full mt-1 max-w-24 -translate-x-1/2 truncate whitespace-nowrap text-[12px] leading-4 text-fg [paint-order:stroke_fill] [-webkit-text-stroke:2px_var(--color-canvas)]";

export interface PersonTokenProps {
  readonly person: PlazaPerson;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly ariaLabel: string;
  readonly exampleTag: string;
  readonly showLabel: boolean;
  /** 고른 자리가 있을 때: 맞는 사람 = accent 고리, 아닌 사람 = 흐리게. */
  readonly match: "match" | "dim" | null;
  readonly onPick: (personId: string) => void;
  readonly tokenRef: (personId: string, el: HTMLElement | null) => void;
}

export const PersonToken = memo(function PersonToken({ person, x, y, label, ariaLabel, exampleTag, showLabel, match, onPick, tokenRef }: PersonTokenProps) {
  const example = person.provenance === "example";
  return (
    <button
      type="button"
      tabIndex={-1}
      ref={(el) => tokenRef(person.id, el)}
      aria-label={ariaLabel}
      data-plaza-token="person"
      data-plaza-person-id={person.id}
      data-provenance={person.provenance}
      data-match={match ?? undefined}
      onClick={() => onPick(person.id)}
      className="group absolute left-0 top-0 flex size-12 items-center justify-center rounded-full"
      style={{ transform: `translate(${x - 24}px, ${y - 24}px)`, opacity: match === "dim" ? 0.4 : undefined }}
    >
      {match === "match" ? <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full border-[1.5px] border-accent" /> : null}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0.5 rounded-full border-2 border-line-strong opacity-0 group-data-[alert=true]:opacity-100" />
      <PlazaPersonGlyph roleCode={person.roleCode} availability={person.availability} freshness={person.freshness} kind={example ? "example" : "person"} size={40} />
      {showLabel ? (
        <span aria-hidden="true" className={LABEL_CLASS} data-user-content={example ? undefined : "true"}>
          {label}
          {example ? <span className="block text-center text-[10px] leading-3 text-fg-3">{exampleTag}</span> : null}
        </span>
      ) : null}
    </button>
  );
});

export interface CrowdTokenProps {
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly ariaLabel: string;
  readonly onPick: () => void;
}

export function CrowdToken({ x, y, count, ariaLabel, onPick }: CrowdTokenProps) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={ariaLabel}
      data-plaza-token="crowd"
      onClick={onPick}
      className="absolute left-0 top-0 flex size-12 items-center justify-center"
      style={{ transform: `translate(${x - 24}px, ${y - 24}px)` }}
    >
      <svg aria-hidden="true" focusable="false" width={44} height={40} viewBox="0 0 44 40" className="absolute">
        <circle cx={18} cy={20} r={15} strokeWidth={1.5} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
        <circle cx={26} cy={20} r={15} strokeWidth={1.5} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
      </svg>
      <span aria-hidden="true" className="relative text-[12px] font-medium tabular-nums text-fg">
        +{count}
      </span>
    </button>
  );
}

export interface NoteTokenProps {
  readonly kind: "note" | "more" | "placeholder";
  readonly x: number;
  readonly y: number;
  /** 쪽지: 빈자리 수, 넘침: +N. */
  readonly figure: string;
  readonly urgent: boolean;
  readonly sync: SyncState;
  readonly provenance: Provenance;
  readonly selected: boolean;
  readonly ariaLabel: string;
  readonly onPick: () => void;
  readonly noteRef?: Ref<HTMLButtonElement>;
  readonly noteKey: string;
}

/** 20×24 종이(오른쪽 위 접힌 모서리 4px) + 숫자. 급함 = 위쪽 굵은 선 · 보내는 중 = 시계 · 실패·빈 자리 표시 = 점선. */
export function NoteToken({ kind, x, y, figure, urgent, sync, provenance, selected, ariaLabel, onPick, noteRef, noteKey }: NoteTokenProps) {
  const dashed = kind === "placeholder" || sync === "failed" || provenance === "example";
  const pending = kind === "note" && (sync === "pending" || sync === "slow");
  return (
    <button
      type="button"
      tabIndex={-1}
      ref={noteRef}
      aria-label={ariaLabel}
      data-plaza-token={kind === "placeholder" ? "note-placeholder" : "note"}
      data-plaza-note-key={noteKey}
      data-provenance={kind === "placeholder" ? undefined : provenance}
      data-sync={kind === "note" ? sync : undefined}
      data-selected={selected ? "true" : undefined}
      onClick={onPick}
      className="absolute left-0 top-0 flex size-11 origin-center items-center justify-center"
      style={{ transform: `translate(${x - 22}px, ${y - 22}px)` }}
    >
      <svg aria-hidden="true" focusable="false" width={22} height={26} viewBox="-1 -1 22 26" className="absolute">
        <path
          d="M 0 0 H 16 L 20 4 V 24 H 0 Z M 16 0 V 4 H 20"
          strokeWidth={selected ? 2 : 1}
          strokeDasharray={dashed ? "3 2" : undefined}
          strokeLinejoin="round"
          style={{ fill: kind === "placeholder" ? "none" : "var(--color-canvas)", stroke: selected ? "var(--color-accent)" : "var(--color-line-strong)" }}
        />
        {urgent && kind === "note" ? <line x1={2} y1={3} x2={13} y2={3} strokeWidth={2.5} style={{ stroke: "var(--color-fg)" }} /> : null}
      </svg>
      {pending ? (
        <Clock aria-hidden="true" size={12} strokeWidth={1.5} className="relative mt-1 text-fg-2" />
      ) : kind === "placeholder" ? null : (
        <span aria-hidden="true" className="relative mt-1 text-[11px] font-medium leading-none tabular-nums text-fg">
          {figure}
        </span>
      )}
    </button>
  );
}

export interface MeTokenProps {
  readonly meRef: (el: HTMLDivElement | null) => void;
  readonly label: string;
  readonly roleCode: PlazaPerson["roleCode"] | null;
}

/**
 * 걷는 나: 채운 원 + 진행 방향 쪽 6px 삼각 홈 + 이름표 "나".
 * 둘레 반경 64px 점선 원은 걷는 동안만(엔진이 data-moving을 켠다), 멈추면 120ms에 사라진다.
 */
export function MeToken({ meRef, label, roleCode }: MeTokenProps) {
  return (
    <div
      ref={meRef}
      data-plaza-me="true"
      data-moving="false"
      className="group absolute left-0 top-0 size-10 [touch-action:none] will-change-transform"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 size-32 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-line opacity-0 transition-opacity duration-[120ms] group-data-[moving=true]:opacity-100 motion-reduce:transition-none"
        data-plaza-me-radius="true"
      />
      <span aria-hidden="true" data-plaza-me-notch="true" className="pointer-events-none absolute inset-0">
        <svg width={8} height={10} viewBox="0 0 8 10" className="absolute -right-2 top-1/2 -translate-y-1/2" focusable="false">
          <path d="M 0 0 L 7 5 L 0 10 Z" style={{ fill: "var(--color-fg)" }} />
        </svg>
      </span>
      <PlazaPersonGlyph roleCode={roleCode} availability={null} kind="me" size={40} />
      <span aria-hidden="true" className={LABEL_CLASS}>
        {label}
      </span>
    </div>
  );
}
