/**
 * 바닥 카드: 사람 카드(전신 크리에이터 아바타 · 한줄 간판 · 실시간 말풍선 · 말 걸기 · 자리에 넣기 → 확인 줄)와 칸 카드.
 * 비모달 group이라 초점을 가져가지 않는다. 카드에는 채움이 없고 확인 줄의 [넣기]만 그 순간의 주 단추다.
 * 가로형은 토큰에 붙는 떠 있는 카드(그림자 하나), 세로형은 무대 아랫단 띠(그림자 없음).
 */

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { PlazaFitMeter } from "../PlazaFitMeter";
import { PlazaPersonGlyph } from "../PlazaPersonGlyph";
import { PlazaAvatarFigure } from "../avatar/PlazaAvatarFigure";
import { resolveArchetypeForRole } from "../avatar/plaza-avatar-catalog";
import { availabilityCopyKey, gateReasonCopyKey, usePlazaCopy, writeErrorCopyKey } from "../plaza-copy";
import { PLAZA_ZONE_ROOM_ART } from "../plaza-room-art-catalog";
import type {
  FitAxis,
  InviteGate,
  PlazaEmoteId,
  PlazaFit,
  PlazaPerson,
  PlazaPrimaryId,
  PlazaVisualMode,
  PlazaWriteError,
  PlazaZoneId,
} from "../plaza-types";

export const CARD_WIDTH_PX = 252;
const SLOW_MS = 12_000;
const WRITE_ERRORS: readonly PlazaWriteError[] = ["slot-full", "not-found", "rejected", "server", "offline", "timeout"];

/** onAssign이 던진 값에서 사유 코드를 꺼낸다(문자열 또는 { error | code } 객체). 모르면 server. */
function writeErrorOf(err: unknown): PlazaWriteError {
  const pick = (v: unknown) => (typeof v === "string" && (WRITE_ERRORS as readonly string[]).includes(v) ? (v as PlazaWriteError) : null);
  if (pick(err)) return pick(err) as PlazaWriteError;
  if (typeof err === "object" && err !== null) {
    const rec = err as { error?: unknown; code?: unknown; message?: unknown };
    return pick(rec.error) ?? pick(rec.code) ?? pick(rec.message) ?? "server";
  }
  return "server";
}

const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-canvas px-3 text-[13px] font-medium text-fg hover:border-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-accent px-3 text-[13px] font-semibold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

interface Frame {
  readonly variant: "float" | "band";
  readonly x: number;
  readonly y: number;
  readonly animate: boolean;
  readonly label: string;
  readonly onEscape: () => void;
  readonly children: ReactNode;
}

function CardFrame({ variant, x, y, animate, label, onEscape, children }: Frame) {
  const inner = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!animate || !el || typeof el.animate !== "function") return;
    el.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 140, easing: "cubic-bezier(0.2, 0, 0, 1)" });
  }, [animate]);
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.isComposing) return;
    event.stopPropagation();
    onEscape();
  });
  useEffect(() => {
    const card = inner.current;
    if (!card) return;
    const onKeyDown = (event: KeyboardEvent) => closeOnEscape(event);
    card.addEventListener("keydown", onKeyDown);
    return () => card.removeEventListener("keydown", onKeyDown);
  }, []);
  const float = variant === "float";
  return (
    <div
      className={float ? "absolute left-0 top-0 z-10" : "absolute inset-x-2 bottom-2 z-10"}
      style={float ? { transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`, width: CARD_WIDTH_PX } : undefined}
    >
      <div
        ref={inner}
        role="group"
        aria-label={label}
        data-plaza-card={variant}
        className={
          float
            ? "flex flex-col gap-2 rounded-xl border border-line bg-raised p-3 shadow-[var(--elevation-2)] [word-break:keep-all]"
            : "flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-raised px-3 py-2 [word-break:keep-all]"
        }
      >
        {children}
      </div>
    </div>
  );
}

export interface PersonCardProps {
  readonly variant: "float" | "band";
  readonly x: number;
  readonly y: number;
  readonly animate: boolean;
  readonly person: PlazaPerson;
  readonly fit: PlazaFit | undefined;
  readonly axes: readonly FitAxis[];
  readonly gate: InviteGate;
  readonly confirmOpen: boolean;
  readonly primaryId: PlazaPrimaryId | null;
  readonly visualMode?: PlazaVisualMode;
  readonly bubbleText?: string | null;
  readonly emoteId?: PlazaEmoteId | null;
  readonly onTalk: () => void;
  readonly onAssignIntent: () => void;
  readonly onConfirm: () => Promise<void>;
  readonly onCancelConfirm: () => void;
  readonly onClose: () => void;
}

export function PlazaPersonCard(props: PersonCardProps) {
  const { pc, krw, roleShort, toolLabel } = usePlazaCopy();
  const { person, gate, confirmOpen, visualMode = "blueprint", bubbleText = null, emoteId = null } = props;
  const [phase, setPhase] = useState<"idle" | "sending" | "slow" | "failed">("idle");
  const [error, setError] = useState<PlazaWriteError | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const assignRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (confirmOpen) cancelRef.current?.focus();
    else if (wasOpen.current) assignRef.current?.focus();
    wasOpen.current = confirmOpen;
  }, [confirmOpen]);

  const confirm = async () => {
    setPhase("sending");
    setError(null);
    const timer = window.setTimeout(() => setPhase((p) => (p === "sending" ? "slow" : p)), SLOW_MS);
    try {
      await props.onConfirm();
      setPhase("idle");
    } catch (err) {
      setError(writeErrorOf(err));
      setPhase("failed");
    } finally {
      window.clearTimeout(timer);
    }
  };

  const example = person.provenance === "example";
  const busy = phase === "sending" || phase === "slow";
  const primary = props.primaryId === "assign-confirm";
  const isStudio = visualMode === "studio";
  const archetypeId = resolveArchetypeForRole(person.roleCode, person.avatarArchetype);

  return (
    <CardFrame variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={person.name} onEscape={confirmOpen ? props.onCancelConfirm : props.onClose}>
      {example ? <p className="w-full text-[12px] leading-4 text-fg-3">{pc("card.exampleNote")}</p> : null}
      <div className="flex min-w-0 items-center gap-2.5">
        {isStudio ? (
          <PlazaAvatarFigure
            archetypeId={archetypeId}
            availability={person.availability}
            freshness={person.freshness}
            facing={person.facing ?? "down"}
            emoteId={emoteId ?? person.emoteId ?? null}
            kind={example ? "example" : "person"}
            size={46}
          />
        ) : (
          <PlazaPersonGlyph roleCode={person.roleCode} availability={person.availability} freshness={person.freshness} kind={example ? "example" : "person"} size={28} />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold leading-5 text-fg" data-user-content={example ? undefined : "true"}>
            {person.name}
          </p>
          <p className="text-[12px] leading-4 text-fg-2">
            {roleShort(person.roleCode)} · {pc(availabilityCopyKey(person.availability))}
          </p>
          {person.headline ? (
            <p className="mt-0.5 truncate text-xs leading-4 text-fg-3" data-user-content={example ? undefined : "true"}>
              {person.headline}
            </p>
          ) : null}
        </div>
      </div>
      {person.tools.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1" data-plaza-person-tools="">
          {person.tools.slice(0, 3).map((tool) => (
            <span
              key={tool}
              className="rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-fg-2"
            >
              {toolLabel(tool)}
            </span>
          ))}
        </div>
      ) : null}
      {bubbleText ? (
        <p className="w-full truncate rounded-lg border border-accent/50 bg-accent-soft px-2 py-1 text-xs font-medium text-fg" data-user-content="true">
          {bubbleText}
        </p>
      ) : null}
      {props.fit && props.axes.length > 0 ? <PlazaFitMeter fit={props.fit} axes={props.axes} /> : null}
      {person.cutRateKrw !== undefined && person.cutRateKrw > 0 ? (
        <p className="text-[12px] leading-4 text-fg-2 tabular-nums">{pc("card.rate", { amount: krw(person.cutRateKrw) })}</p>
      ) : null}
      {confirmOpen ? (
        <div className="flex flex-wrap items-center gap-2" data-plaza-assign-confirm="true">
          <span className="text-[12px] text-fg-2">{busy ? pc(phase === "slow" ? "assign.slow" : "assign.sending") : pc("assign.confirm")}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm()}
            className={primary ? PRIMARY : BUTTON}
            data-plaza-primary={primary ? "true" : undefined}
          >
            {phase === "failed" ? pc("act.retry") : pc("assign.yes")}
          </button>
          <button type="button" ref={cancelRef} disabled={busy} onClick={props.onCancelConfirm} className={BUTTON}>
            {pc("assign.no")}
          </button>
          {phase === "failed" && error ? (
            <p role="alert" className="w-full text-[12px] text-fg">
              {pc("assign.fail")} · {pc(writeErrorCopyKey(error))}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={props.onTalk} className={BUTTON}>
            {pc("card.talk")}
          </button>
          {gate.ok ? (
            <button type="button" ref={assignRef} onClick={props.onAssignIntent} className={BUTTON}>
              {pc("card.assign")}
            </button>
          ) : (
            <span className="text-[12px] leading-4 text-fg-3" data-plaza-assign-blocked={gate.reason}>
              {pc(gateReasonCopyKey(gate.reason))}
            </span>
          )}
        </div>
      )}
    </CardFrame>
  );
}

export interface ZoneCardProps {
  readonly variant: "float" | "band";
  readonly x: number;
  readonly y: number;
  readonly animate: boolean;
  readonly zone: PlazaZoneId;
  readonly peopleCount: number;
  readonly onCompose: () => void;
  readonly onPresence: () => void;
  readonly onSeePeople: () => void;
  readonly onClose: () => void;
}

export function PlazaZoneCard(props: ZoneCardProps) {
  const { pc, zoneLabel } = usePlazaCopy();
  const name = zoneLabel(props.zone);
  const empty = props.peopleCount === 0;
  const roomArt = PLAZA_ZONE_ROOM_ART[props.zone];
  const [imgSrc, setImgSrc] = useState(roomArt.src);

  useEffect(() => {
    setImgSrc(roomArt.src);
  }, [roomArt.src]);

  return (
    <CardFrame variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={name} onEscape={props.onClose}>
      <div className="w-full overflow-hidden rounded-lg border border-line bg-card [forced-colors:hidden]">
        <img
          src={imgSrc}
          alt={pc(roomArt.altKey)}
          width={320}
          height={180}
          loading="lazy"
          decoding="async"
          onError={() => {
            if (imgSrc !== roomArt.fallbackSrc) setImgSrc(roomArt.fallbackSrc);
          }}
          className="aspect-video w-full object-cover"
        />
      </div>
      <div className="flex w-full flex-col gap-0.5">
        <p className="text-[14px] font-semibold leading-5 text-fg" data-plaza-zone-card={props.zone}>
          {empty ? pc("zone.emptyCard", { zone: name }) : pc("zone.peopleCard", { zone: name, n: props.peopleCount })}
        </p>
        <p className="text-xs leading-4 text-fg-2">{pc(roomArt.craftSummaryKey)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {empty ? null : (
          <button type="button" onClick={props.onSeePeople} className={BUTTON}>
            {pc("zone.seePeople")}
          </button>
        )}
        <button type="button" onClick={props.onCompose} className={BUTTON}>
          {pc("zone.compose")}
        </button>
        {empty ? (
          <button type="button" onClick={props.onPresence} className={BUTTON}>
            {pc("zone.presence")}
          </button>
        ) : null}
      </div>
    </CardFrame>
  );
}
