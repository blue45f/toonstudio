/**
 * 내 상태 알리기 시트. 맥락 칸 위에 뜨는 모달(폰은 바닥 시트): role="dialog" aria-modal, 초점 가두기, 닫으면 연 단추로 복귀.
 * 서버가 빈 값을 기본값으로 채우므로(도구 clip-studio-ex · 금액 15,000) 도구 1–5개 · 금액 5,000원 이상을 꼭 보낸다.
 * 캐릭터 보기에서 쓰는 캐릭터·머리 위 간판도 여기 한 곳에서 고른다(무대 설정에는 지금 값만 보인다).
 */

import { Minus, Plus, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";

import { PlazaPersonGlyph } from "./PlazaPersonGlyph";
import { PlazaRolePicker } from "./PlazaRolePicker";
import { PlazaAvatarFigure } from "./avatar/PlazaAvatarFigure";
import { PLAZA_AVATAR_ARCHETYPES, resolveArchetypeForRole } from "./avatar/plaza-avatar-catalog";
import { TOOL_ORDER, availabilityCopyKey, legendCopyKey, usePlazaCopy } from "./plaza-copy";
import { zoneOfRole } from "./plaza-guild-icons";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import type {
  ExtendedWebtoonRoleCode,
  PlazaActor,
  PlazaAvailability,
  PlazaAvatarArchetypeId,
  PlazaData,
  PlazaLiveness,
  PlazaPrimaryId,
  PlazaSelf,
  PlazaZoneId,
  WebtoonProductionTool,
} from "./plaza-types";

export interface PlazaPresenceSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly actor: PlazaActor;
  readonly self: PlazaSelf;
  readonly liveness: PlazaLiveness;
  readonly primaryId: PlazaPrimaryId | null;
  readonly initialZone?: PlazaZoneId | null;
  readonly archetypeId?: PlazaAvatarArchetypeId;
  readonly headline?: string;
  readonly onChangeArchetype?: (id: PlazaAvatarArchetypeId) => void;
  readonly onApplyHeadline?: (headline: string) => void;
  readonly onSubmit: PlazaData["setSelf"];
  readonly onLeave: PlazaData["leavePlaza"];
}

export const PLAZA_SELF_MIN_RATE = 5_000;
export const PLAZA_SELF_MAX_TOOLS = 5;
const DEFAULT_RATE = 18_000;
const STATUSES: readonly PlazaAvailability[] = ["now", "with-notice", "on-deadline"];
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Problem = "role" | "toolsMin" | "rate" | "toolsMax" | "fail" | "offline" | null;

const BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-sm [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PlazaPresenceSheet(props: PlazaPresenceSheetProps) {
  if (!props.open) return null;
  return <PresenceDialog {...props} />;
}

function PresenceDialog({
  onClose,
  actor,
  self,
  liveness,
  primaryId,
  initialZone,
  archetypeId,
  headline = "",
  onChangeArchetype,
  onApplyHeadline,
  onSubmit,
  onLeave,
}: PlazaPresenceSheetProps) {
  const { pc, pair, krw, roleLabel, toolLabel } = usePlazaCopy();
  const bt = (ko: string, en: string) => pair({ ko, en });
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [roleCode, setRoleCode] = useState<ExtendedWebtoonRoleCode | null>(self.roleCode);
  const [availability, setAvailability] = useState<PlazaAvailability>(self.availability ?? "now");
  const [tools, setTools] = useState<readonly WebtoonProductionTool[]>(self.tools.slice(0, PLAZA_SELF_MAX_TOOLS));
  const [rate, setRate] = useState<number>(self.cutRateKrw !== undefined && self.cutRateKrw > 0 ? self.cutRateKrw : DEFAULT_RATE);
  const [selectedArchetype, setSelectedArchetype] = useState<PlazaAvatarArchetypeId>(() =>
    resolveArchetypeForRole(self.roleCode, archetypeId),
  );
  const [signDraft, setSignDraft] = useState<string>(headline);
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const isGuest = !actor.userId;
  const hasStudioCustomizer = Boolean(onChangeArchetype);
  const name = actor.displayName || (actor.userId ? pc("self.fallbackName", { id: actor.userId.slice(0, 4) }) : "");

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    return () => {
      const back = opener.current;
      if (back && back.isConnected) back.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const nodes = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => !n.closest("[hidden]"));
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const toggleTool = (tool: WebtoonProductionTool) => {
    if (tools.includes(tool)) {
      setTools(tools.filter((t) => t !== tool));
      if (problem === "toolsMax") setProblem(null);
      return;
    }
    if (tools.length >= PLAZA_SELF_MAX_TOOLS) {
      setProblem("toolsMax");
      return;
    }
    setTools([...tools, tool]);
    if (problem === "toolsMax" || problem === "toolsMin") setProblem(null);
  };

  const submit = async () => {
    if (busy) return;
    if (!roleCode) return setProblem("role");
    if (tools.length === 0) return setProblem("toolsMin");
    if (!Number.isFinite(rate) || rate < PLAZA_SELF_MIN_RATE) return setProblem("rate");
    if (liveness === "offline") return setProblem("offline");
    setProblem(null);
    setBusy(true);
    let failed = false;
    try {
      onChangeArchetype?.(selectedArchetype);
      onApplyHeadline?.(signDraft);
      await onSubmit({ roleCode, availability, tools, cutRateKrw: Math.round(rate) });
    } catch {
      failed = true;
    }
    setBusy(false);
    if (failed) setProblem("fail");
    else onClose();
  };

  const problemText: Record<Exclude<Problem, null>, string> = {
    role: bt("직군을 골라 주세요", "Pick a role"),
    toolsMin: pc("self.toolsMin"),
    toolsMax: pc("self.toolsMax"),
    rate: pc("self.rateMin"),
    fail: pc("self.fail"),
    offline: pc("err.offline"),
  };
  const filled = primaryId === "presence-submit";
  const previewZone = roleCode ? zoneOfRole(roleCode) : (initialZone ?? "character-art");
  const previewArt = PLAZA_ZONE_ROOM_ART[previewZone];

  return (
    <div className="fixed inset-0 z-50 flex items-end md:absolute md:inset-auto md:inset-y-0 md:right-0 md:w-[min(380px,100%)] md:items-stretch" data-testid="plaza-presence-sheet">
      <div aria-hidden="true" className="absolute inset-0 bg-canvas/70" onClick={onClose} />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- 모달 시트가 Esc 닫기와 Tab 가두기를 받는다(APG dialog). */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="relative flex max-h-[85dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-raised shadow-[var(--elevation-2)] md:max-h-none md:rounded-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="pt-2.5 text-base font-semibold text-fg [word-break:keep-all]">
            {isGuest ? pc("self.open") : pc("self.title")}
          </h2>
          <button type="button" aria-label={bt("닫기", "Close")} onClick={onClose} className={`${BTN} text-fg-2 hover:text-fg`}>
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        {isGuest ? (
          <div className="flex flex-col items-start gap-3 px-4 py-4">
            <p className="text-sm text-fg-2 [word-break:keep-all]">{pc("self.guest")}</p>
            <button
              type="button"
              onClick={() => requestAuthModalOpen({ reason: "protected-action", source: "plaza-presence" })}
              className={`${BTN} border border-line-strong text-fg hover:border-fg`}
            >
              {pc("self.login")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-5 px-4 py-4">
            <div
              className="relative overflow-hidden rounded-xl border border-line bg-canvas"
              data-plaza-self-preview=""
            >
              {hasStudioCustomizer ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-25 [forced-colors:hidden]"
                  style={{ backgroundImage: `url('${previewArt.src}')` }}
                />
              ) : null}
              <div className="relative flex items-center gap-3 bg-panel/85 p-3">
                {hasStudioCustomizer ? (
                  <PlazaAvatarFigure
                    archetypeId={selectedArchetype}
                    availability={availability}
                    kind="me"
                    size={54}
                  />
                ) : (
                  <PlazaPersonGlyph roleCode={roleCode} availability={availability} size={28} />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                  <span className="truncate font-semibold text-fg" data-user-content="">{name}</span>
                  {signDraft.trim() ? (
                    <span
                      className="inline-flex max-w-full truncate rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 text-xs font-medium text-fg"
                      data-user-content=""
                    >
                      {signDraft.trim()}
                    </span>
                  ) : null}
                  <span className="text-xs text-fg-2 [word-break:keep-all]">
                    {[roleCode ? roleLabel(roleCode) : null, pc(availabilityCopyKey(availability)), tools.map(toolLabel).join(", ") || null,
                      rate >= PLAZA_SELF_MIN_RATE ? pc("card.rate", { amount: krw(rate) }) : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
              </div>
            </div>

            {hasStudioCustomizer ? (
              <div className="flex flex-col gap-3 rounded-lg border border-line bg-canvas p-3">
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1.5 text-xs font-semibold text-fg">{pc("avatar.pick")}</legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {PLAZA_AVATAR_ARCHETYPES.map((arch) => {
                      const active = selectedArchetype === arch.id;
                      return (
                        <button
                          key={arch.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedArchetype(arch.id)}
                          className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs ${active ? "border-accent bg-accent-soft font-semibold text-fg" : "border-line text-fg-2 hover:border-line-strong hover:text-fg"}`}
                        >
                          <PlazaAvatarFigure archetypeId={arch.id} size={24} />
                          <span className="truncate">{pc(arch.copyKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${titleId}-signboard`} className="text-xs font-semibold text-fg">
                    {pc("hud.signboard")}
                  </label>
                  <input
                    id={`${titleId}-signboard`}
                    type="text"
                    maxLength={48}
                    value={signDraft}
                    placeholder={pc("hud.signboardPh")}
                    onChange={(event) => setSignDraft(event.target.value)}
                    className="min-h-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </div>
              </div>
            ) : null}

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold text-fg">{pc("compose.role")}</legend>
              <PlazaRolePicker value={roleCode} onChange={setRoleCode} initialZone={initialZone} compact idPrefix="plaza-self" />
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold text-fg">{pc("self.status")}</legend>
              <div className="grid grid-cols-3 gap-2" data-plaza-legend="">
                {STATUSES.map((av) => (
                  <button
                    key={av}
                    type="button"
                    aria-pressed={availability === av}
                    onClick={() => setAvailability(av)}
                    className={`${BTN} flex-col gap-1 border py-2 ${availability === av ? "border-fg text-fg" : "border-line text-fg-2 hover:border-line-strong"}`}
                  >
                    <PlazaPersonGlyph roleCode={roleCode} availability={av} size={20} />
                    <span className="text-xs">{pc(legendCopyKey(av))}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor={`${titleId}-rate`} className="text-sm font-semibold text-fg">{pc("self.rate")}</label>
              <div className="flex items-center gap-2">
                <button type="button" aria-label={pc("compose.rateDown")} onClick={() => setRate((r) => Math.max(PLAZA_SELF_MIN_RATE, r - 1_000))} className={`${BTN} border border-line text-fg`}>
                  <Minus size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <input
                  id={`${titleId}-rate`}
                  type="number"
                  inputMode="numeric"
                  min={PLAZA_SELF_MIN_RATE}
                  step={1_000}
                  value={Number.isFinite(rate) ? rate : ""}
                  aria-invalid={problem === "rate" || undefined}
                  onChange={(e) => setRate(e.target.value === "" ? Number.NaN : Number(e.target.value))}
                  className="min-h-11 w-32 rounded-lg border border-line bg-canvas px-3 text-base text-fg tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <button type="button" aria-label={pc("compose.rateUp")} onClick={() => setRate((r) => (Number.isFinite(r) ? r : PLAZA_SELF_MIN_RATE) + 1_000)} className={`${BTN} border border-line text-fg`}>
                  <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-semibold text-fg">{pc("self.tools")}</legend>
              <div className="flex flex-wrap gap-2">
                {TOOL_ORDER.map((tool) => (
                  <button
                    key={tool}
                    type="button"
                    aria-pressed={tools.includes(tool)}
                    data-plaza-tool={tool}
                    onClick={() => toggleTool(tool)}
                    className={`${BTN} border ${tools.includes(tool) ? "border-fg text-fg" : "border-line text-fg-2 hover:border-line-strong"}`}
                  >
                    {toolLabel(tool)}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="flex flex-col gap-1 text-xs text-fg-3 [word-break:keep-all]">
              <p>{pc("self.where")}</p>
              <p>{pc("self.linger")}</p>
            </div>

            <p role="status" data-plaza-self-problem={problem ?? undefined} className="text-sm text-bad [word-break:keep-all]">
              {problem ? problemText[problem] : ""}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-plaza-primary={filled ? "true" : undefined}
                aria-disabled={busy || undefined}
                onClick={() => void submit()}
                className={`${BTN} ${filled ? "bg-accent text-on-accent" : "border border-line-strong text-fg"}`}
              >
                {busy ? pc("self.submitting") : pc("self.submit")}
              </button>
              {self.visible ? (
                <button type="button" onClick={() => { onLeave(); onClose(); }} className={`${BTN} border border-line text-fg-2 hover:text-fg`}>
                  {pc("self.turnOff")}
                </button>
              ) : null}
            </div>
            {self.visible ? <p className="text-xs text-fg-3 [word-break:keep-all]">{pc("self.offNote")}</p> : null}
          </div>
        )}
      </div>
    </div>
  );
}
