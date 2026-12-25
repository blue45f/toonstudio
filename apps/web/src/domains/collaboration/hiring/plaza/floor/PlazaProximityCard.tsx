/**
 * 바닥 카드: 사람 카드(전신 크리에이터 아바타 · 한줄 간판 · 실시간 말풍선 · 말 걸기 · 자리에 넣기 → 확인 줄)와 칸 카드.
 * 비모달 group이라 초점을 가져가지 않는다. 카드에는 채움이 없고 확인 줄의 [넣기]만 그 순간의 주 단추다.
 * 가로형은 토큰에 붙는 떠 있는 카드(그림자 하나), 세로형은 무대 아랫단 띠(그림자 없음).
 */

import { X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";

import { PlazaFitMeter } from "../PlazaFitMeter";
import { PlazaPersonGlyph } from "../PlazaPersonGlyph";
import { PlazaCastPortrait } from "../avatar/PlazaCastPortrait";
import { resolveArchetypeForRole } from "../avatar/plaza-avatar-catalog";
import { availabilityCopyKey, gateReasonCopyKey, usePlazaCopy, writeErrorCopyKey } from "../plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_PIGMENT } from "../plaza-guild-icons";
import { PLAZA_ZONE_ROOM_ART } from "../plaza-room-art-catalog";
import type {
  FitAxis,
  InviteGate,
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

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const BUTTON = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line-strong bg-canvas px-3 text-[13px] font-medium text-fg hover:border-fg-3 ${FOCUS}`;
const COMPACT_BUTTON = `inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-line-strong bg-canvas px-2.5 text-xs font-medium text-fg hover:border-fg-3 ${FOCUS}`;
const CLOSE_BUTTON = `inline-flex size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-fg-2 transition-colors duration-150 hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS}`;
const PRIMARY = `inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-accent px-3 text-[13px] font-semibold text-on-accent ${FOCUS}`;
const COMPACT_PRIMARY = `inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-accent px-2.5 text-xs font-semibold text-on-accent ${FOCUS}`;

interface Frame {
  readonly cardRef?: Ref<HTMLDivElement>;
  readonly variant: "float" | "band";
  readonly x: number;
  readonly y: number;
  readonly animate: boolean;
  readonly label: string;
  readonly onEscape: () => void;
  readonly children: ReactNode;
}

function CardFrame({ cardRef, variant, x, y, animate, label, onEscape, children }: Frame) {
  const inner = useRef<HTMLDivElement | null>(null);
  const attachRef = useCallback(
    (node: HTMLDivElement | null) => {
      inner.current = node;
      if (typeof cardRef === "function") cardRef(node);
      else if (cardRef && typeof cardRef === "object") (cardRef as { current: HTMLDivElement | null }).current = node;
    },
    [cardRef],
  );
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
  }, [variant]);
  const float = variant === "float";
  if (!float) {
    return (
      <div
        ref={attachRef}
        role="group"
        aria-label={label}
        data-plaza-card={variant}
        className="absolute inset-x-2 bottom-2 z-10 flex min-h-16 max-h-[calc(100%-16px)] flex-wrap items-center gap-x-2.5 gap-y-1.5 overflow-y-auto overscroll-contain rounded-xl border border-line bg-raised px-2.5 py-1.5 [word-break:keep-all]"
      >
        {children}
      </div>
    );
  }
  return (
    <div
      className="absolute left-0 top-0 z-10"
      style={{ transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`, width: CARD_WIDTH_PX }}
    >
      <div
        ref={attachRef}
        role="group"
        aria-label={label}
        data-plaza-card={variant}
        className="flex flex-col gap-2 rounded-xl border border-line bg-raised p-3 shadow-[var(--elevation-2)] [word-break:keep-all]"
      >
        {children}
      </div>
    </div>
  );
}

export interface PersonCardProps {
  readonly cardRef?: Ref<HTMLDivElement>;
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
  readonly onTalk: () => void;
  readonly onAssignIntent: () => void;
  readonly onConfirm: () => Promise<void>;
  readonly onCancelConfirm: () => void;
  readonly onClose: () => void;
}

export function PlazaPersonCard(props: PersonCardProps) {
  const { pc, krw, roleShort, toolLabel } = usePlazaCopy();
  const { person, gate, confirmOpen, visualMode = "studio", bubbleText = null } = props;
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
  const isBand = props.variant === "band";
  const archetypeId = resolveArchetypeForRole(person.roleCode, person.avatarArchetype);
  const cutRateKrw = person.cutRateKrw !== undefined && person.cutRateKrw > 0 ? person.cutRateKrw : null;

  if (isBand) {
    return (
      <CardFrame cardRef={props.cardRef} variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={person.name} onEscape={confirmOpen ? props.onCancelConfirm : props.onClose}>
        <div className="flex w-full min-w-0 flex-col gap-1.5" data-plaza-person-band="compact">
          <div className="flex w-full min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {isStudio ? (
                <PlazaCastPortrait archetypeId={archetypeId} size={32} />
              ) : (
                <PlazaPersonGlyph roleCode={person.roleCode} availability={person.availability} freshness={person.freshness} kind={example ? "example" : "person"} size={28} />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-4 text-fg" data-user-content={example ? undefined : "true"}>
                  {person.name}
                </p>
                <p className="truncate text-[11px] leading-4 text-fg-2 tabular-nums">
                  {roleShort(person.roleCode)} · {pc(availabilityCopyKey(person.availability))}
                  {cutRateKrw !== null ? ` · ${pc("card.rate", { amount: krw(cutRateKrw) })}` : ""}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="plaza-proximity-card-close"
              aria-label={pc("hud.close")}
              onClick={props.onClose}
              className={CLOSE_BUTTON}
            >
              <X size={16} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          {example ? <p className="w-full truncate text-[11px] leading-4 text-fg-3">{pc("card.exampleNote")}</p> : null}
          {bubbleText ? (
            <p className="w-full truncate rounded-md border border-accent/50 bg-accent-soft px-2 py-0.5 text-[11px] font-medium leading-4 text-fg" data-user-content="true">
              {bubbleText}
            </p>
          ) : null}
          {props.fit && props.axes.length > 0 ? (
            <div className="flex items-center">
              <PlazaFitMeter fit={props.fit} axes={props.axes} />
            </div>
          ) : null}
          {confirmOpen ? (
            <div className="flex flex-col gap-1" data-plaza-assign-confirm="true">
              <div className="-my-1 flex items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]">
                <span className="shrink-0 text-[11px] text-fg-2">
                  {busy ? pc(phase === "slow" ? "assign.slow" : "assign.sending") : pc("assign.confirm")}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirm()}
                  className={primary ? COMPACT_PRIMARY : COMPACT_BUTTON}
                  data-plaza-primary={primary ? "true" : undefined}
                >
                  {phase === "failed" ? pc("act.retry") : pc("assign.yes")}
                </button>
                <button type="button" ref={cancelRef} disabled={busy} onClick={props.onCancelConfirm} className={COMPACT_BUTTON}>
                  {pc("assign.no")}
                </button>
              </div>
              {phase === "failed" && error ? (
                <p role="alert" className="text-[11px] leading-4 text-fg">
                  {pc("assign.fail")} · {pc(writeErrorCopyKey(error))}
                </p>
              ) : null}
            </div>
          ) : (
            <div className={`-my-1 flex items-center gap-1.5 py-1 ${gate.ok ? "overflow-x-auto [scrollbar-width:none]" : "flex-wrap"}`}>
              <button type="button" onClick={props.onTalk} className={COMPACT_BUTTON}>
                {pc("card.talk")}
              </button>
              {gate.ok ? (
                <button type="button" ref={assignRef} onClick={props.onAssignIntent} className={COMPACT_BUTTON}>
                  {pc("card.assign")}
                </button>
              ) : (
                <span className="min-w-0 flex-1 text-[11px] leading-4 text-fg-3 [word-break:keep-all]" data-plaza-assign-blocked={gate.reason}>
                  {pc(gateReasonCopyKey(gate.reason))}
                </span>
              )}
            </div>
          )}
        </div>
      </CardFrame>
    );
  }

  return (
    <CardFrame cardRef={props.cardRef} variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={person.name} onEscape={confirmOpen ? props.onCancelConfirm : props.onClose}>
      {example ? <p className="w-full text-[12px] leading-4 text-fg-3">{pc("card.exampleNote")}</p> : null}
      <div className="flex w-full min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {isStudio ? (
            <PlazaCastPortrait archetypeId={archetypeId} size={36} />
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
        <button
          type="button"
          data-testid="plaza-proximity-card-close"
          aria-label={pc("hud.close")}
          onClick={props.onClose}
          className={CLOSE_BUTTON}
        >
          <X size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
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
      {cutRateKrw !== null ? (
        <p className="text-[12px] leading-4 text-fg-2 tabular-nums">{pc("card.rate", { amount: krw(cutRateKrw) })}</p>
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
  readonly cardRef?: Ref<HTMLDivElement>;
  readonly variant: "float" | "band";
  readonly x: number;
  readonly y: number;
  readonly animate: boolean;
  readonly zone: PlazaZoneId;
  readonly peopleCount: number;
  readonly visualMode?: PlazaVisualMode;
  readonly onCompose: () => void;
  readonly onPresence: () => void;
  readonly onSeePeople: () => void;
  readonly onClose: () => void;
}

export function PlazaZoneCard(props: ZoneCardProps) {
  const { pc, zoneLabel } = usePlazaCopy();
  const { visualMode = "studio" } = props;
  const isStudio = visualMode === "studio";
  const isBand = props.variant === "band";
  const name = zoneLabel(props.zone);
  const empty = props.peopleCount === 0;
  const roomArt = PLAZA_ZONE_ROOM_ART[props.zone];
  const ZoneIcon = PLAZA_GUILD_ICONS[props.zone];
  const pigment = PLAZA_ZONE_PIGMENT[props.zone];
  const [imgSrc, setImgSrc] = useState(roomArt.src);

  useEffect(() => {
    setImgSrc(roomArt.src);
  }, [roomArt.src]);

  const titleText = empty ? pc("zone.emptyCard", { zone: name }) : pc("zone.peopleCard", { zone: name, n: props.peopleCount });

  if (isBand) {
    return (
      <CardFrame cardRef={props.cardRef} variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={name} onEscape={props.onClose}>
        <div className="flex w-full items-center gap-2.5" data-plaza-zone-band="compact">
          {isStudio ? (
            <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-line bg-card [forced-colors:hidden]">
              <img
                src={imgSrc}
                alt={pc(roomArt.altKey)}
                width={80}
                height={56}
                loading="lazy"
                decoding="async"
                onError={() => {
                  if (imgSrc !== roomArt.fallbackSrc) setImgSrc(roomArt.fallbackSrc);
                }}
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div
              aria-hidden="true"
              data-plaza-zone-blueprint={props.zone}
              className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-line-strong bg-canvas text-fg-2"
            >
              <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: pigment }} />
              <ZoneIcon size={20} strokeWidth={1.5} aria-hidden="true" />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-start justify-between gap-1">
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="truncate text-[13px] font-semibold leading-4 text-fg" data-plaza-zone-card={props.zone}>
                  {titleText}
                </p>
                <p className="truncate text-[11px] leading-4 text-fg-2">{pc(roomArt.craftSummaryKey)}</p>
              </div>
              <button
                type="button"
                data-testid="plaza-proximity-card-close"
                aria-label={pc("hud.close")}
                onClick={props.onClose}
                className={CLOSE_BUTTON}
              >
                <X size={16} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
              {empty ? null : (
                <button type="button" onClick={props.onSeePeople} className={COMPACT_BUTTON}>
                  {pc("zone.seePeople")}
                </button>
              )}
              <button type="button" onClick={props.onCompose} className={COMPACT_BUTTON}>
                {pc("zone.compose")}
              </button>
              {empty ? (
                <button type="button" onClick={props.onPresence} className={COMPACT_BUTTON}>
                  {pc("zone.presence")}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </CardFrame>
    );
  }

  return (
    <CardFrame cardRef={props.cardRef} variant={props.variant} x={props.x} y={props.y} animate={props.animate} label={name} onEscape={props.onClose}>
      {isStudio ? (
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
      ) : (
        <div
          aria-hidden="true"
          data-plaza-zone-blueprint={props.zone}
          className="relative flex h-12 w-full items-center gap-2 overflow-hidden rounded-lg border border-dashed border-line-strong bg-canvas px-3 text-fg-2"
        >
          <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: pigment }} />
          <ZoneIcon size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
          <span className="truncate text-xs font-medium text-fg-2">{pc(roomArt.craftSummaryKey)}</span>
        </div>
      )}
      <div className="flex w-full items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-[14px] font-semibold leading-5 text-fg" data-plaza-zone-card={props.zone}>
            {titleText}
          </p>
          {isStudio ? <p className="text-xs leading-4 text-fg-2">{pc(roomArt.craftSummaryKey)}</p> : null}
        </div>
        <button
          type="button"
          data-testid="plaza-proximity-card-close"
          aria-label={pc("hud.close")}
          onClick={props.onClose}
          className={CLOSE_BUTTON}
        >
          <X size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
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
