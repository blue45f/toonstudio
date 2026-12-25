/**
 * 무대 조작 두 개: [무대 설정]과 [반응] 팝오버. 예전 조작 줄의 기능(보기 전환·바탕 무늬·효과음·반응 6·외침 문장)을 전부 남기고 자리만 옮겼다.
 * - 캐릭터·간판은 내 상태 시트 한 곳에서 고른다. 여기서는 지금 값을 보이고 시트를 연다.
 * - 외침 문장은 보내지 않는다. 대화 탭 입력창에 넣고, 보내기는 대화 탭의 범위를 말하는 단추에서 한다.
 * - 위치는 부르는 쪽이 정한다(무대 안 오른쪽 위). 팝오버는 오른쪽 끝에 맞춰 아래로 열린다.
 * - 제목 태그(h1~h3)와 `data-plaza-primary`를 쓰지 않는다(셸의 주 단추 규칙).
 */

import { Award, Check, Coffee, Compass, Heart, MessageSquareText, Moon, PenTool, SlidersHorizontal, SmilePlus, Stamp, Sun, Sunset, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { usePlazaStore } from "../plaza-store";
import type { PlazaAvatarArchetypeId, PlazaEmoteId, PlazaLightingId, PlazaStageThemeId, PlazaVisualMode } from "../plaza-types";

import { PLAZA_EMOTE_SPECS, getArchetypeSpec, getStageThemeSpec } from "./plaza-avatar-catalog";
import { PLAZA_CAST_IDLE_URL } from "./plaza-cast-sprites";
import { openPlazaTalkInput, usePlazaStageStore } from "./plaza-stage-store";

export interface PlazaStageHudProps {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId?: PlazaLightingId;
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly headline: string;
  readonly soundEnabled: boolean;
  /** 받기만 한다. 같은 브라우저의 다른 탭은 사람이 아니라 세지 않는다. */
  readonly peerCount?: number;
  /** 받기만 한다(늘 0). */
  readonly fountainBuffSecLeft?: number;
  readonly stageToast: string | null;
  readonly onChangeVisualMode: (mode: PlazaVisualMode) => void;
  readonly onChangeTheme: (themeId: PlazaStageThemeId) => void;
  readonly onChangeLighting?: (lightingId: PlazaLightingId) => void;
  /** 받기만 한다. 캐릭터는 내 상태 시트에서 고른다. */
  readonly onChangeArchetype?: (id: PlazaAvatarArchetypeId) => void;
  /** 받기만 한다. 간판은 내 상태 시트에서 단다. */
  readonly onApplyHeadline?: (headline: string) => void;
  readonly onToggleSound: () => void;
  readonly onTriggerEmote: (emoteId: PlazaEmoteId) => void;
  /** 외침 문장을 대화 입력창에 넣는다(보내지 않는다). */
  readonly onSendQuickBubble: (text: string) => void;
}

const STAGE_THEME_ORDER: readonly PlazaStageThemeId[] = [
  "creator-plaza",
  "hanok-atelier",
  "sunset-rooftop",
  "seoul-editorial",
  "romance-conservatory",
  "cyber-neon",
];
const ORDERED_STAGE_THEMES = STAGE_THEME_ORDER.map((id) => getStageThemeSpec(id));
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const LIGHTING_OPTIONS = [
  { id: "daylight" as const, copyKey: "lighting.daylight" as const, Icon: Sun },
  { id: "golden" as const, copyKey: "lighting.golden" as const, Icon: Sunset },
  { id: "night" as const, copyKey: "lighting.night" as const, Icon: Moon },
] as const;

const EMOTE_ICONS: Readonly<Record<PlazaEmoteId, LucideIcon>> = Object.freeze({
  "sparkle-focus": Compass,
  "ink-slash": PenTool,
  "coffee-cheers": Coffee,
  "heart-synergy": Heart,
  "victory-jump": Award,
  "pd-stamp": Stamp,
});

const SHOUTOUT_PRESETS = [
  { id: "ink", chipKey: "shout.chip1", textKey: "shout.preset1" },
  { id: "color", chipKey: "shout.chip2", textKey: "shout.preset2" },
  { id: "bg3d", chipKey: "shout.chip3", textKey: "shout.preset3" },
  { id: "ready", chipKey: "shout.chip4", textKey: "shout.preset4" },
] as const;

type OpenPanel = "settings" | "react" | null;

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const RADIUS = "rounded-[var(--site-control-radius,0.625rem)]";
const TRIGGER = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 ${RADIUS} border border-line-strong bg-canvas px-2.5 text-sm text-fg transition-colors duration-150 hover:bg-card motion-reduce:transition-none ${FOCUS}`;
const ITEM = `inline-flex min-h-11 items-center gap-1.5 ${RADIUS} border border-line bg-canvas px-2.5 text-left text-sm text-fg transition-colors duration-150 hover:border-line-strong hover:bg-card motion-reduce:transition-none ${FOCUS}`;
const LABEL = "text-xs font-medium text-fg-2";

export function PlazaStageHud(props: PlazaStageHudProps) {
  const { pc } = usePlazaCopy();
  const baseId = useId();
  const guest = usePlazaStageStore((s) => s.guest);
  const noticeKind = usePlazaStageStore((s) => s.notice?.kind ?? null);
  const [open, setOpen] = useState<OpenPanel>(null);
  const [place, setPlace] = useState<{ readonly up: boolean; readonly maxHeight: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const reactTriggerRef = useRef<HTMLButtonElement>(null);

  // 열기 전에 자리를 잰다: 아래가 모자라고 위가 더 넓으면 위로 연다. 무대 안이면 무대 가장자리, 아니면 사이트 머리와 화면 아래(폰 하단 탭 위)까지만 쓴다.
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = (open === "settings" ? settingsTriggerRef.current : reactTriggerRef.current)?.getBoundingClientRect();
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const slot = rootRef.current?.closest("[data-plaza-stage-slot]")?.getBoundingClientRect();
    const tabsTop = document.querySelector("nav.site-bottom-tabs")?.getBoundingClientRect().top;
    const viewportBottom = tabsTop && tabsTop > 0 && tabsTop < window.innerHeight ? tabsTop : window.innerHeight;
    const headerBottom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--site-header-height")) || 60;
    const below = Math.floor((slot ? slot.bottom : viewportBottom) - trigger.bottom - 12);
    const above = Math.floor(trigger.top - (slot ? slot.top : headerBottom) - 12);
    const up = panel.scrollHeight > below && above > below;
    setPlace({ up, maxHeight: Math.max(160, up ? above : below) });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const trigger = open === "settings" ? settingsTriggerRef.current : reactTriggerRef.current;
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        target &&
        !panelRef.current?.contains(target) &&
        !settingsTriggerRef.current?.contains(target) &&
        !reactTriggerRef.current?.contains(target)
      ) {
        setOpen(null);
      }
    };
    // Escape는 팝오버 안에 초점이 있을 때만 닫고 여는 단추로 초점을 돌린다. Tab/Shift+Tab은 팝오버 내부에 있을 때만 순환한다.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (event.isComposing || !panelRef.current?.contains(document.activeElement)) return;
        event.stopPropagation();
        setOpen(null);
        trigger?.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Tab" && panelRef.current) {
        const active = document.activeElement;
        if (!active || !panelRef.current.contains(active)) return;
        const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
          if (active === first) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = (returnFocus: boolean) => {
    const trigger = open === "settings" ? settingsTriggerRef.current : reactTriggerRef.current;
    setOpen(null);
    if (returnFocus) trigger?.focus({ preventScroll: true });
  };
  const toggle = (panel: Exclude<OpenPanel, null>) => setOpen((current) => (current === panel ? null : panel));

  const archetypeLabel = pc(getArchetypeSpec(props.archetypeId).copyKey);
  const panelId = `${baseId}-panel`;
  const studio = props.visualMode === "studio";
  const renderToast = (embedded: boolean) =>
    props.stageToast ? (
      <div
        role="alert"
        data-testid="plaza-stage-toast"
        data-plaza-toast-placement={embedded ? "popover" : "floating"}
        className={
          embedded
            ? "flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas py-0.5 pl-3 pr-0.5 text-xs text-fg"
            : "absolute bottom-full right-0 z-[25] mb-1.5 flex w-[min(20rem,calc(100vw-2rem))] items-center justify-between gap-2 rounded-xl border border-line bg-raised py-0.5 pl-3 pr-0.5 text-xs text-fg shadow-[var(--elevation-2)]"
        }
      >
        <span className="min-w-0 flex-1">{props.stageToast}</span>
        {noticeKind === "appearance" ? (
          <button type="button" onClick={() => usePlazaStageStore.getState().retryAppearance()} className={`inline-flex min-h-11 shrink-0 items-center ${RADIUS} px-2 text-xs font-medium text-fg underline-offset-4 hover:underline ${FOCUS}`}>
            {pc("hud.retry")}
          </button>
        ) : null}
        <button type="button" aria-label={pc("hud.dismiss")} onClick={() => usePlazaStageStore.getState().clearNotice()} className={`inline-flex size-11 shrink-0 items-center justify-center ${RADIUS} text-fg-2 hover:text-fg ${FOCUS}`}>
          <X aria-hidden="true" size={14} strokeWidth={1.5} />
        </button>
      </div>
    ) : null;

  return (
    <div ref={rootRef} data-testid="plaza-stage-hud" className="relative flex flex-col items-end gap-1.5 text-fg [word-break:keep-all]">
      <div className="flex items-center gap-1.5">
        <button
          ref={settingsTriggerRef}
          type="button"
          data-testid="plaza-stage-settings-trigger"
          aria-haspopup="dialog"
          aria-expanded={open === "settings"}
          aria-controls={open === "settings" ? panelId : undefined}
          aria-label={pc("hud.settings")}
          onClick={() => toggle("settings")}
          className={TRIGGER}
        >
          <SlidersHorizontal aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" />
          <span aria-hidden="true" className="hidden sm:inline">{pc("hud.settings")}</span>
        </button>
        <button
          ref={reactTriggerRef}
          type="button"
          data-testid="plaza-stage-react-trigger"
          aria-haspopup="dialog"
          aria-expanded={open === "react"}
          aria-controls={open === "react" ? panelId : undefined}
          aria-label={pc("hud.react")}
          onClick={() => toggle("react")}
          className={TRIGGER}
        >
          <SmilePlus aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" />
          <span aria-hidden="true" className="hidden sm:inline">{pc("hud.react")}</span>
        </button>
      </div>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={pc(open === "settings" ? "hud.settings" : "hud.react")}
          data-testid={open === "settings" ? "plaza-stage-settings" : "plaza-stage-react"}
          data-plaza-popover-place={place?.up ? "up" : "down"}
          style={place ? { maxHeight: place.maxHeight } : undefined}
          className={`absolute right-0 z-30 ${place?.up ? "bottom-full mb-1.5" : "top-full mt-1.5"} flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-xl border border-line bg-raised p-3 text-left shadow-[var(--elevation-2)]`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-fg">{pc(open === "settings" ? "hud.settings" : "hud.react")}</p>
            <button type="button" aria-label={pc("hud.close")} onClick={() => close(true)} className={`inline-flex size-11 items-center justify-center ${RADIUS} text-fg-2 hover:text-fg ${FOCUS}`}>
              <X aria-hidden="true" size={16} strokeWidth={1.5} />
            </button>
          </div>
          {renderToast(true)}
          {open === "settings" ? (
            <>
              <Field label={pc("hud.view")}>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["studio", "blueprint"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`plaza-visual-mode-${mode}`}
                      aria-pressed={props.visualMode === mode}
                      onClick={() => props.onChangeVisualMode(mode)}
                      className={`${ITEM} justify-center ${props.visualMode === mode ? "border-fg font-medium" : "text-fg-2"}`}
                    >
                      {props.visualMode === mode ? <Check aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0" /> : null}
                      {pc(mode === "studio" ? "stage.modeStudio" : "stage.modeBlueprint")}
                    </button>
                  ))}
                </div>
              </Field>
              {studio ? (
                <>
                  <Field label={pc("theme.pick")} htmlFor={`${baseId}-theme`}>
                    <select
                      id={`${baseId}-theme`}
                      data-testid="plaza-theme-select"
                      value={props.themeId}
                      onChange={(event) => props.onChangeTheme(event.target.value as PlazaStageThemeId)}
                      className={`min-h-11 w-full ${RADIUS} border border-line bg-canvas px-2.5 text-sm text-fg ${FOCUS}`}
                    >
                      {ORDERED_STAGE_THEMES.map((theme) => (
                        <option key={theme.id} value={theme.id}>
                          {pc(theme.copyKey)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {props.onChangeLighting ? (
                    <Field label={pc("hud.lighting")}>
                      <div data-testid="plaza-lighting-picker" className="grid grid-cols-3 gap-1.5">
                        {LIGHTING_OPTIONS.map(({ id, copyKey, Icon }) => {
                          const active = (props.lightingId ?? "daylight") === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              data-testid={`plaza-lighting-${id}`}
                              aria-pressed={active}
                              onClick={() => props.onChangeLighting?.(id)}
                              className={`${ITEM} justify-center px-1.5 text-xs ${active ? "border-accent bg-accent-soft font-semibold text-fg" : "text-fg-2"}`}
                            >
                              <Icon aria-hidden="true" size={14} strokeWidth={1.6} className="shrink-0" />
                              <span className="truncate">{pc(copyKey)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </Field>
                  ) : null}
                </>
              ) : null}
              <Field label={pc("hud.look")}>
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-canvas p-2">
                  <span
                    aria-hidden="true"
                    data-plaza-stage-look-sprite={props.archetypeId}
                    className="size-10 shrink-0 rounded-md border border-line bg-panel bg-contain bg-bottom bg-no-repeat [forced-colors:hidden]"
                    style={{ backgroundImage: `url('${PLAZA_CAST_IDLE_URL[props.archetypeId]}')` }}
                  />
                  <p className="min-w-0 flex-1 text-sm text-fg" data-testid="plaza-stage-look">
                    {archetypeLabel} · <span data-user-content={props.headline ? "true" : undefined}>{props.headline || pc("hud.noSign")}</span>
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="plaza-stage-edit-look"
                  onClick={() => {
                    setOpen(null);
                    usePlazaStore.getState().openSheet("presence");
                  }}
                  className={`${ITEM} mt-1.5 w-full justify-center`}
                >
                  {pc("hud.editLook")}
                </button>
              </Field>
              <div className="flex items-center justify-between gap-2">
                <span className={LABEL}>{pc("hud.sound")}</span>
                <button type="button" data-testid="plaza-sound-toggle" aria-pressed={props.soundEnabled} onClick={props.onToggleSound} className={`${ITEM} min-w-20 justify-center`}>
                  {pc(props.soundEnabled ? "hud.soundOn" : "hud.soundOff")}
                </button>
              </div>
            </>
          ) : (
            <>
              <div role="group" aria-label={pc("emote.label")} className="flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-1.5">
                  {PLAZA_EMOTE_SPECS.map((emote) => {
                    const EmoteIcon = EMOTE_ICONS[emote.id];
                    return (
                      <button key={emote.id} type="button" data-testid={`plaza-emote-btn-${emote.id}`} onClick={() => props.onTriggerEmote(emote.id)} className={`${ITEM} justify-between`}>
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <EmoteIcon aria-hidden="true" size={14} strokeWidth={1.7} className="shrink-0" style={{ color: emote.toneVar }} />
                          <span className="truncate">{pc(emote.copyKey)}</span>
                        </span>
                        <kbd className="font-mono text-xs text-fg-3 pointer-coarse:hidden">⇧{emote.shortcut}</kbd>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-fg-2" data-testid="plaza-react-scope">{pc(guest ? "hud.reactGuest" : "hud.reactScope")}</p>
              </div>
              <div role="group" aria-label={pc("shout.presetsLabel")} data-testid="plaza-shout-presets" className="flex flex-col gap-1.5 border-t border-line pt-3">
                <span className={LABEL}>{pc("shout.presetsLabel")}</span>
                <div className="flex flex-wrap gap-1.5">
                  {SHOUTOUT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`plaza-shout-preset-${preset.id}`}
                      onClick={() => {
                        setOpen(null);
                        props.onSendQuickBubble(pc(preset.textKey));
                      }}
                      className={ITEM}
                    >
                      {pc(preset.chipKey)}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="plaza-shout-write-own"
                    onClick={(event) => {
                      const origin = event.currentTarget;
                      setOpen(null);
                      openPlazaTalkInput(origin);
                    }}
                    className={`${ITEM} border-transparent text-fg-2`}
                  >
                    <MessageSquareText aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0" />
                    {pc("hud.writeOwn")}
                  </button>
                </div>
                <p className="text-xs text-fg-2">{pc(guest ? "hud.draftGuest" : "hud.draftNote")}</p>
              </div>
            </>
          )}
        </div>
      ) : null}

      {open ? null : renderToast(false)}
    </div>
  );
}

function Field({ label, htmlFor, children }: { readonly label: string; readonly htmlFor?: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={LABEL}>
          {label}
        </label>
      ) : (
        <span className={LABEL}>{label}</span>
      )}
      {children}
    </div>
  );
}
