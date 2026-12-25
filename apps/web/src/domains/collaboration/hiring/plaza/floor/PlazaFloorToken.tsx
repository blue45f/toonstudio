/**
 * 바닥 위 토큰: 크리에이터 전신 아바타(스튜디오 무대 모드) / 추상 도장(도면 모드) · 무리(+N) · 모집 쪽지 · 걷는 '나'.
 * 다른 사람 토큰은 자리 좌표로 한 번 그리고(memo) 움직이지 않는다. 위치는 transform으로만 놓는다.
 * 알림 반경 강조(data-alert)는 엔진이 DOM 속성으로 켜고 끈다.
 */

import { Clock, Users } from "lucide-react";
import { memo } from "react";
import type { Ref } from "react";

import { PlazaPersonGlyph } from "../PlazaPersonGlyph";
import { PlazaAvatarFigure } from "../avatar/PlazaAvatarFigure";
import { resolveArchetypeForRole } from "../avatar/plaza-avatar-catalog";
import { PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import type {
  PlazaAvatarArchetypeId,
  PlazaEmoteId,
  PlazaFacing,
  PlazaPerson,
  PlazaVisualMode,
  PlazaZoneId,
  Provenance,
  SyncState,
} from "../plaza-types";

const LABEL_BASE_CLASS =
  "pointer-events-none absolute left-1/2 top-full max-w-24 -translate-x-1/2 truncate whitespace-nowrap text-[12px] leading-4 text-fg [paint-order:stroke_fill] [-webkit-text-stroke:2px_var(--color-canvas)]";

const LABEL_CLASS = `${LABEL_BASE_CLASS} mt-1`;
const ME_BLUEPRINT_LABEL_CLASS = `${LABEL_BASE_CLASS} mt-0.5`;

const STUDIO_LABEL_BASE_CLASS =
  "pointer-events-none absolute left-1/2 top-full max-w-28 -translate-x-1/2 truncate whitespace-nowrap rounded-full border border-line-strong bg-canvas px-2 py-0.5 text-[11px] font-semibold leading-4 text-fg";

const PERSON_STUDIO_LABEL_CLASS = `${STUDIO_LABEL_BASE_CLASS} mt-1.5`;
const ME_STUDIO_LABEL_CLASS = `${STUDIO_LABEL_BASE_CLASS} mt-2.5 border-accent text-fg`;

const BUBBLE_BASE_CLASS =
  "pointer-events-none absolute bottom-full left-1/2 z-[6] -translate-x-1/2 rounded-xl border border-accent bg-raised px-2.5 py-1 text-xs font-medium text-fg shadow-[var(--elevation-1)]";

const BUBBLE_TAIL_CLASS =
  "pointer-events-none absolute left-1/2 top-full -mt-[3.5px] size-1.5 -translate-x-1/2 rotate-45 border-b border-r border-accent bg-raised";

const SIGNBOARD_BASE_CLASS =
  "pointer-events-none absolute bottom-full left-1/2 z-[5] max-w-36 -translate-x-1/2 truncate whitespace-nowrap rounded-md border border-line-strong bg-canvas px-1.5 py-0.5 text-xs font-medium text-fg";

export interface PersonTokenProps {
  readonly person: PlazaPerson;
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly ariaLabel: string;
  readonly showLabel: boolean;
  /** 고른 자리가 있을 때: 맞는 사람 = accent 고리, 아닌 사람 = 흐리게. */
  readonly match: "match" | "dim" | null;
  readonly visualMode?: PlazaVisualMode;
  readonly bubbleText?: string | null;
  readonly emoteId?: PlazaEmoteId | null;
  readonly onPick: (personId: string) => void;
  readonly tokenRef: (personId: string, el: HTMLElement | null) => void;
}

export const PersonToken = memo(function PersonToken({
  person,
  x,
  y,
  label,
  ariaLabel,
  showLabel,
  match,
  visualMode = "studio",
  bubbleText = null,
  emoteId = null,
  onPick,
  tokenRef,
}: PersonTokenProps) {
  const example = person.provenance === "example";
  const isStudio = visualMode === "studio";
  const archetypeId = resolveArchetypeForRole(person.roleCode, person.avatarArchetype);
  const activeEmote = emoteId ?? person.emoteId ?? null;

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
      className="group absolute left-0 top-0 flex size-12 items-center justify-center rounded-full hover:z-[7] focus-visible:z-[7]"
      style={{ transform: `translate(${x - 24}px, ${y - 24}px)`, opacity: match === "dim" ? 0.4 : undefined }}
    >
      {isStudio && bubbleText ? (
        <span aria-hidden="true" data-plaza-speech-bubble="person" data-user-content="true" className={`${BUBBLE_BASE_CLASS} mb-1.5`}>
          <span className="block max-w-40 truncate whitespace-nowrap">{bubbleText}</span>
          <span aria-hidden="true" data-plaza-speech-tail="true" className={BUBBLE_TAIL_CLASS} />
        </span>
      ) : isStudio && person.headline ? (
        <span
          aria-hidden="true"
          data-plaza-signboard="person"
          data-user-content={example ? undefined : "true"}
          className={`${SIGNBOARD_BASE_CLASS} mb-1.5`}
        >
          {person.headline}
        </span>
      ) : null}

      <span aria-hidden="true" className="pointer-events-none absolute inset-0.5 rounded-full opacity-0 ring-2 ring-accent/35 transition-opacity duration-150 group-hover:opacity-100 motion-reduce:transition-none" />
      {match === "match" ? <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full border-[1.5px] border-accent" /> : null}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0.5 rounded-full border-2 border-line-strong opacity-0 group-data-[alert=true]:opacity-100" />
      {isStudio ? (
        <PlazaAvatarFigure
          archetypeId={archetypeId}
          availability={person.availability}
          freshness={person.freshness}
          facing={person.facing ?? "down"}
          pose="work"
          emoteId={activeEmote}
          kind={example ? "example" : "person"}
          size={54}
        />
      ) : (
        <PlazaPersonGlyph roleCode={person.roleCode} availability={person.availability} freshness={person.freshness} kind={example ? "example" : "person"} size={40} />
      )}
      {showLabel ? (
        <span aria-hidden="true" className={isStudio ? PERSON_STUDIO_LABEL_CLASS : LABEL_CLASS} data-user-content={example ? undefined : "true"}>
          {label}
        </span>
      ) : null}
    </button>
  );
});

export interface CrowdTokenProps {
  readonly x: number;
  readonly y: number;
  readonly count: number;
  readonly visualMode?: PlazaVisualMode;
  readonly zone?: PlazaZoneId;
  readonly ariaLabel: string;
  readonly onPick: () => void;
}

export function CrowdToken({
  x,
  y,
  count,
  visualMode = "studio",
  zone = "production-ip",
  ariaLabel,
  onPick,
}: CrowdTokenProps) {
  const isStudio = visualMode === "studio";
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
      {isStudio ? (
        <span
          aria-hidden="true"
          className="inline-flex min-h-7 items-center gap-1 rounded-full border border-line-strong bg-raised px-2 py-0.5 text-[11px] font-semibold tabular-nums text-fg shadow-[var(--elevation-1)]"
        >
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: PLAZA_ZONE_PIGMENT[zone] }} />
          <Users size={11} strokeWidth={1.7} className="shrink-0 text-fg-2" />
          <span>+{count}</span>
        </span>
      ) : (
        <>
          <svg aria-hidden="true" focusable="false" width={44} height={40} viewBox="0 0 44 40" className="absolute">
            <circle cx={18} cy={20} r={15} strokeWidth={1.5} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
            <circle cx={26} cy={20} r={15} strokeWidth={1.5} style={{ fill: "var(--color-canvas)", stroke: "var(--color-line-strong)" }} />
          </svg>
          <span aria-hidden="true" className="relative text-[12px] font-medium tabular-nums text-fg">
            +{count}
          </span>
        </>
      )}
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
  readonly linkedFormal?: boolean;
  readonly visualMode?: PlazaVisualMode;
  readonly ariaLabel: string;
  readonly onPick: () => void;
  readonly noteRef?: Ref<HTMLButtonElement>;
  readonly noteKey: string;
}

/** 24×28 압정 원고 메모(오른쪽 위 접힌 모서리 + 황동 압정) + 숫자. 급함 = 상단 주홍 띠 · 보내는 중 = 시계 · 실패·빈 자리 표시 = 점선. */
export function NoteToken({
  kind,
  x,
  y,
  figure,
  urgent,
  sync,
  provenance,
  selected,
  linkedFormal = false,
  visualMode = "studio",
  ariaLabel,
  onPick,
  noteRef,
  noteKey,
}: NoteTokenProps) {
  const dashed = kind === "placeholder" || sync === "failed" || provenance === "example";
  const pending = kind === "note" && (sync === "pending" || sync === "slow");
  const isStudio = visualMode === "studio";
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
      className="group absolute left-0 top-0 flex size-11 origin-center items-center justify-center transition-[transform,translate] duration-150 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0"
      style={{ transform: `translate(${x - 22}px, ${y - 22}px)` }}
    >
      <svg aria-hidden="true" focusable="false" width={isStudio ? 26 : 22} height={isStudio ? 30 : 26} viewBox="-2 -3 24 29" className="absolute">
        {isStudio && kind !== "placeholder" ? (
          <path d="M 2 3 H 17 L 21 7 V 25 H 2 Z" style={{ fill: "var(--color-fg)", opacity: 0.12 }} />
        ) : null}
        {kind === "placeholder" ? (
          <path
            d="M 0 1 H 16 L 20 5 V 24 H 0 Z"
            className="opacity-25 transition-opacity duration-150 group-hover:opacity-80 motion-reduce:transition-none"
            style={{ fill: "var(--color-canvas)" }}
          />
        ) : null}
        <path
          d="M 0 1 H 16 L 20 5 V 24 H 0 Z M 16 1 V 5 H 20"
          strokeWidth={selected ? 2 : 1.15}
          strokeDasharray={dashed ? "3 2" : undefined}
          strokeLinejoin="round"
          className={kind === "placeholder" ? "transition-colors duration-150 group-hover:[stroke:var(--color-accent)] motion-reduce:transition-none" : undefined}
          style={{
            fill: kind === "placeholder" ? "none" : isStudio ? "var(--color-card)" : "var(--color-canvas)",
            stroke: selected ? "var(--color-accent)" : urgent && kind === "note" ? "var(--color-accent)" : "var(--color-line-strong)",
          }}
        />
        {isStudio && kind !== "placeholder" ? (
          <circle
            cx={9}
            cy={1}
            r={2.5}
            strokeWidth={0.9}
            style={{ fill: urgent ? "var(--color-accent)" : "var(--color-warn)", stroke: "var(--color-fg)" }}
          />
        ) : null}
        {urgent && kind === "note" ? (
          <line x1={2} y1={4.5} x2={13} y2={4.5} strokeWidth={2.5} style={{ stroke: isStudio ? "var(--color-accent)" : "var(--color-fg)" }} />
        ) : null}
        {linkedFormal && kind === "note" ? <circle cx={15.5} cy={19.5} r={2.5} style={{ fill: "var(--color-accent)" }} /> : null}
      </svg>
      {pending ? (
        <Clock aria-hidden="true" size={12} strokeWidth={1.5} className="relative mt-1.5 text-fg-2" />
      ) : kind === "placeholder" ? (
        <span
          aria-hidden="true"
          data-plaza-note-plus="true"
          className="relative mt-0.5 text-sm font-semibold leading-none text-fg-2 transition-colors duration-150 group-hover:text-accent motion-reduce:transition-none"
        >
          +
        </span>
      ) : (
        <span aria-hidden="true" className="relative mt-1.5 text-xs font-semibold leading-none tabular-nums text-fg">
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
  readonly visualMode?: PlazaVisualMode;
  readonly archetypeId?: PlazaAvatarArchetypeId;
  readonly facing?: PlazaFacing;
  readonly moving?: boolean;
  readonly headline?: string;
  readonly bubbleText?: string | null;
  readonly emoteId?: PlazaEmoteId | null;
}

/**
 * 걷는 나: 스튜디오 무대에서는 전신 크리에이터 아바타 + 머리 위 말풍선/간판, 도면 모드에서는 원형 도장 + 6px 진행 방향 홈.
 * 둘레 반경 64px 점선 원은 걷는 동안만(엔진이 data-moving을 켠다), 멈추면 120ms에 사라진다.
 */
export function MeToken({
  meRef,
  label,
  roleCode,
  visualMode = "studio",
  archetypeId,
  facing = "down",
  moving = false,
  headline = "",
  bubbleText = null,
  emoteId = null,
}: MeTokenProps) {
  const isStudio = visualMode === "studio";
  const resolvedArchetype = resolveArchetypeForRole(roleCode, archetypeId);

  return (
    <div
      ref={meRef}
      data-plaza-me="true"
      data-moving="false"
      data-facing={facing}
      className="group absolute left-0 top-0 flex size-10 items-center justify-center [touch-action:none] will-change-transform"
    >
      {isStudio && bubbleText ? (
        <span aria-hidden="true" data-plaza-speech-bubble="me" data-user-content="true" className={`${BUBBLE_BASE_CLASS} mb-3`}>
          <span className="block max-w-40 truncate whitespace-nowrap">{bubbleText}</span>
          <span aria-hidden="true" data-plaza-speech-tail="true" className={BUBBLE_TAIL_CLASS} />
        </span>
      ) : isStudio && headline ? (
        <span aria-hidden="true" data-plaza-signboard="me" data-user-content="true" className={`${SIGNBOARD_BASE_CLASS} mb-2.5`}>
          {headline}
        </span>
      ) : null}

      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 size-32 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-line opacity-0 transition-opacity duration-[120ms] group-data-[moving=true]:opacity-100 motion-reduce:transition-none"
        data-plaza-me-radius="true"
      />
      {!isStudio ? (
        <span aria-hidden="true" data-plaza-me-notch="true" className="pointer-events-none absolute inset-0">
          <svg width={8} height={10} viewBox="0 0 8 10" className="absolute -right-2 top-1/2 -translate-y-1/2" focusable="false">
            <path d="M 0 0 L 7 5 L 0 10 Z" style={{ fill: "var(--color-fg)" }} />
          </svg>
        </span>
      ) : null}
      {isStudio ? (
        <PlazaAvatarFigure
          archetypeId={resolvedArchetype}
          facing={facing}
          moving={moving}
          pose="idle"
          emoteId={emoteId}
          kind="me"
          size={56}
        />
      ) : (
        <PlazaPersonGlyph roleCode={roleCode} availability={null} kind="me" size={40} />
      )}
      <span aria-hidden="true" className={isStudio ? ME_STUDIO_LABEL_CLASS : ME_BLUEPRINT_LABEL_CLASS}>
        {label}
      </span>
    </div>
  );
}
