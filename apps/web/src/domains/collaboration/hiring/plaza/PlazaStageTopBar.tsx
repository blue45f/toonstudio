/**
 * 구인 광장 무대 상단 분위기·캐릭터 조절 바([data-plaza-stage-slot] 내부 최상단, 바닥 그림 바깥).
 * - 1번 구역 간판·미니맵·명소와 절대 겹치지 않으며, 보기 전환(캐릭터/원고 도면)·6대 아틀리에 배경·내 캐릭터 8종 원클릭 전환·3단 채광을 노출한다.
 * - `h1~h3` 및 `data-plaza-primary`를 쓰지 않으며, 모든 문구는 `usePlazaCopy()`로 제공해 영어 모드 한글 0자를 보장한다.
 */

import { ChevronDown, ChevronLeft, ChevronRight, Compass, Layers, Moon, Sun, Sunset, X } from "lucide-react";
import { memo, useCallback, useEffect, useId, useRef, useState } from "react";

import { PLAZA_AVATAR_ARCHETYPES, getArchetypeSpec, getStageThemeSpec } from "./avatar/plaza-avatar-catalog";
import { PLAZA_CAST_IDLE_URL } from "./avatar/plaza-cast-sprites";
import { usePlazaCopy } from "./plaza-copy";
import type { PlazaAvatarArchetypeId, PlazaLightingId, PlazaStageThemeId, PlazaVisualMode } from "./plaza-types";

export interface PlazaStageTopBarProps {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly lightingId: PlazaLightingId;
  readonly archetypeId?: PlazaAvatarArchetypeId;
  readonly onChangeVisualMode: (mode: PlazaVisualMode) => void;
  readonly onChangeTheme: (themeId: PlazaStageThemeId) => void;
  readonly onChangeLighting: (lightingId: PlazaLightingId) => void;
  readonly onChangeArchetype?: (archetypeId: PlazaAvatarArchetypeId) => void;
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

const LIGHTING_ITEMS = [
  { id: "daylight" as const, copyKey: "lighting.daylight" as const, Icon: Sun },
  { id: "golden" as const, copyKey: "lighting.golden" as const, Icon: Sunset },
  { id: "night" as const, copyKey: "lighting.night" as const, Icon: Moon },
] as const;

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const PILL = `inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS}`;

export const PlazaStageTopBar = memo(function PlazaStageTopBar({
  visualMode,
  themeId,
  lightingId,
  archetypeId = "line-artist",
  onChangeVisualMode,
  onChangeTheme,
  onChangeLighting,
  onChangeArchetype,
}: PlazaStageTopBarProps) {
  const { pc } = usePlazaCopy();
  const isStudio = visualMode === "studio";
  const [charOpen, setCharOpen] = useState(false);
  const [railScroll, setRailScroll] = useState<{
    readonly hasOverflow: boolean;
    readonly canPrev: boolean;
    readonly canNext: boolean;
  }>({ hasOverflow: false, canPrev: false, canNext: false });
  const rootRef = useRef<HTMLDivElement>(null);
  const themeRailRef = useRef<HTMLDivElement>(null);
  const prevThemeIdRef = useRef<PlazaStageThemeId | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const activeArchetype = getArchetypeSpec(archetypeId);

  const syncRailScroll = useCallback(() => {
    const el = themeRailRef.current;
    if (!el) {
      setRailScroll((prev) =>
        prev.hasOverflow || prev.canPrev || prev.canNext ? { hasOverflow: false, canPrev: false, canNext: false } : prev,
      );
      return;
    }
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const hasOverflow = maxScroll > 2;
    const canPrev = hasOverflow && el.scrollLeft > 2;
    const canNext = hasOverflow && el.scrollLeft < maxScroll - 2;
    setRailScroll((prev) =>
      prev.hasOverflow === hasOverflow && prev.canPrev === canPrev && prev.canNext === canNext
        ? prev
        : { hasOverflow, canPrev, canNext },
    );
  }, []);

  const scrollThemeRailBy = useCallback(
    (deltaX: number, behavior: ScrollBehavior = "auto") => {
      const el = themeRailRef.current;
      if (!el) return false;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      if (maxScroll <= 1) return false;
      const nextLeft = Math.max(0, Math.min(maxScroll, el.scrollLeft + deltaX));
      if (nextLeft === el.scrollLeft) return false;
      if (typeof el.scrollBy === "function") {
        el.scrollBy({ left: deltaX, behavior });
      } else {
        el.scrollLeft = nextLeft;
      }
      syncRailScroll();
      return true;
    },
    [syncRailScroll],
  );

  const scrollThemeRailStep = useCallback(
    (direction: -1 | 1) => {
      const el = themeRailRef.current;
      if (!el) return;
      const step = Math.max(140, Math.round(el.clientWidth * 0.65));
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollThemeRailBy(direction * step, reduced ? "auto" : "smooth");
    },
    [scrollThemeRailBy],
  );

  useEffect(() => {
    if (!isStudio && charOpen) setCharOpen(false);
  }, [isStudio, charOpen]);

  useEffect(() => {
    if (!isStudio) {
      syncRailScroll();
      return undefined;
    }
    const el = themeRailRef.current;
    if (!el) return undefined;
    syncRailScroll();
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      if (el.scrollWidth <= el.clientWidth + 1) return;
      if (scrollThemeRailBy(event.deltaY, "auto")) {
        event.preventDefault();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", syncRailScroll);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(syncRailScroll);
      observer.observe(el);
    }
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", syncRailScroll);
      observer?.disconnect();
    };
  }, [isStudio, syncRailScroll, scrollThemeRailBy]);

  useEffect(() => {
    const prev = prevThemeIdRef.current;
    prevThemeIdRef.current = themeId;
    if (!isStudio || prev === null || prev === themeId) return;
    const activeButton = themeRailRef.current?.querySelector<HTMLElement>(`[data-testid="plaza-topbar-theme-${themeId}"]`);
    if (activeButton && typeof activeButton.scrollIntoView === "function") {
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      activeButton.scrollIntoView({ inline: "nearest", block: "nearest", behavior: reduced ? "auto" : "smooth" });
    }
    syncRailScroll();
  }, [isStudio, themeId, syncRailScroll]);

  useEffect(() => {
    if (!charOpen) return undefined;
    popoverRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && !popoverRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setCharOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        event.stopPropagation();
        setCharOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key === "Tab" && popoverRef.current) {
        const active = document.activeElement;
        if (!active || !popoverRef.current.contains(active)) return;
        const focusables = [...popoverRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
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
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [charOpen]);

  return (
    <div ref={rootRef} className="relative z-20 shrink-0">
      <div className="relative">
        <div
          role="group"
          aria-label={pc("topbar.region")}
          data-testid="plaza-stage-topbar"
          className={`flex items-center gap-1.5 overflow-x-auto border-b border-line bg-panel px-2 py-1.5 [scrollbar-width:none] xl:flex-nowrap xl:overflow-x-visible ${isStudio ? "max-xl:pr-7" : ""}`}
        >
          {/* 보기 전환: 캐릭터 무대 / 원고 도면 (왼쪽 고정) */}
          <div role="group" aria-label={pc("hud.view")} className="inline-flex shrink-0 items-center gap-1">
            {(["studio", "blueprint"] as const).map((mode) => {
              const active = visualMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  data-testid={`plaza-topbar-mode-${mode}`}
                  aria-pressed={active}
                  onClick={() => onChangeVisualMode(mode)}
                  className={`${PILL} ${
                    active
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  {mode === "studio" ? (
                    <Compass size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-accent" />
                  ) : (
                    <Layers size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-2" />
                  )}
                  <span>{pc(mode === "studio" ? "stage.modeStudio" : "stage.modeBlueprint")}</span>
                </button>
              );
            })}
          </div>

          {isStudio ? (
            <>
              <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />

              {/* 6대 아틀리에 배경 원클릭 전환(xl+ 중앙 스크롤 레일 + 좌우 스크롤 화살표 + 오른쪽 페이드, 모바일·태블릿은 바 전체 가로 스크롤) */}
              <div className="relative flex items-center max-xl:shrink-0 xl:min-w-0 xl:flex-1">
                {railScroll.hasOverflow ? (
                  <button
                    type="button"
                    data-testid="plaza-topbar-theme-scroll-prev"
                    aria-label={pc("theme.scrollPrev")}
                    title={pc("theme.scrollPrev")}
                    disabled={!railScroll.canPrev}
                    onClick={() => scrollThemeRailStep(-1)}
                    className={`mr-1 hidden size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-card hover:text-fg disabled:opacity-40 motion-reduce:transition-none xl:inline-flex ${FOCUS}`}
                  >
                    <ChevronLeft size={15} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                ) : null}
                <div
                  ref={themeRailRef}
                  role="group"
                  aria-label={pc("theme.pick")}
                  data-plaza-theme-rail="true"
                  onScroll={syncRailScroll}
                  className="flex min-w-0 flex-1 items-center gap-1 xl:-my-1 xl:overflow-x-auto xl:py-1 xl:pr-6 xl:[scrollbar-width:none]"
                >
                  {ORDERED_STAGE_THEMES.map((preset) => {
                    const active = themeId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`plaza-topbar-theme-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => onChangeTheme(preset.id)}
                        className={`${PILL} ${
                          active
                            ? "border-fg bg-card font-semibold text-fg"
                            : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                        }`}
                      >
                        <span>{pc(preset.copyKey)}</span>
                      </button>
                    );
                  })}
                </div>
                <span
                  aria-hidden="true"
                  data-plaza-scroll-fade="themes"
                  className={`pointer-events-none absolute inset-y-0 hidden w-6 xl:block ${railScroll.hasOverflow ? "right-12" : "right-0"}`}
                  style={{ background: "linear-gradient(to left, var(--color-panel), transparent)" }}
                />
                {railScroll.hasOverflow ? (
                  <button
                    type="button"
                    data-testid="plaza-topbar-theme-scroll-next"
                    aria-label={pc("theme.scrollNext")}
                    title={pc("theme.scrollNext")}
                    disabled={!railScroll.canNext}
                    onClick={() => scrollThemeRailStep(1)}
                    className={`ml-1 hidden size-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-card hover:text-fg disabled:opacity-40 motion-reduce:transition-none xl:inline-flex ${FOCUS}`}
                  >
                    <ChevronRight size={15} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              {/* 내 캐릭터 + 3단 채광 (xl+ 오른쪽 고정) */}
              <div className="inline-flex shrink-0 items-center gap-1.5">
                {onChangeArchetype ? (
                  <>
                    <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />
                    <button
                      ref={triggerRef}
                      type="button"
                      data-testid="plaza-topbar-character-btn"
                      aria-expanded={charOpen}
                      aria-controls={charOpen ? popoverId : undefined}
                      aria-label={`${pc("avatar.pick")}: ${pc(activeArchetype.copyKey)}`}
                      onClick={() => setCharOpen((prev) => !prev)}
                      className={`${PILL} ${
                        charOpen
                          ? "border-accent bg-accent-soft font-semibold text-fg"
                          : "border-line bg-canvas text-fg hover:border-line-strong hover:bg-card"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="size-6 shrink-0 rounded-md border border-line bg-panel bg-contain bg-center bg-no-repeat [forced-colors:hidden]"
                        style={{ backgroundImage: `url('${PLAZA_CAST_IDLE_URL[archetypeId]}')` }}
                      />
                      <span>{pc(activeArchetype.copyKey)}</span>
                      <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-2" />
                    </button>
                  </>
                ) : null}

                <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />

                {/* 3단 채광 원클릭 전환 */}
                <div role="group" aria-label={pc("hud.lighting")} className="inline-flex shrink-0 items-center gap-1">
                  {LIGHTING_ITEMS.map(({ id, copyKey, Icon }) => {
                    const active = lightingId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-testid={`plaza-topbar-lighting-${id}`}
                        aria-pressed={active}
                        title={pc(copyKey)}
                        onClick={() => onChangeLighting(id)}
                        className={`${PILL} min-w-11 justify-center ${
                          active
                            ? "border-accent bg-accent-soft font-semibold text-fg"
                            : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                        }`}
                      >
                        <Icon size={14} strokeWidth={1.6} aria-hidden="true" className="shrink-0" />
                        <span className="hidden 2xl:inline">{pc(copyKey)}</span>
                        <span className="sr-only 2xl:hidden">{pc(copyKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : null}
        </div>
        {isStudio ? (
          <span
            aria-hidden="true"
            data-plaza-scroll-fade="bar"
            className="pointer-events-none absolute bottom-px right-0 top-0 w-6 xl:hidden"
            style={{ background: "linear-gradient(to left, var(--color-panel), transparent)" }}
          />
        ) : null}
      </div>

      {/* 내 캐릭터 8종 원클릭 선택 팝오버(가로 스크롤 컨테이너 바깥에 배치해 잘림 방지) */}
      {isStudio && charOpen && onChangeArchetype ? (
        <div
          ref={popoverRef}
          id={popoverId}
          role="dialog"
          aria-label={pc("avatar.pick")}
          data-testid="plaza-topbar-character-popover"
          className="absolute right-2 top-full mt-1.5 max-h-[min(320px,calc(100dvh-180px))] w-[min(340px,calc(100%-16px))] overflow-y-auto overscroll-contain rounded-xl border border-line-strong bg-raised p-2.5 shadow-[var(--elevation-2)] [word-break:keep-all]"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-fg">{pc("avatar.pick")}</span>
            <button
              type="button"
              aria-label={pc("hud.close")}
              onClick={() => {
                setCharOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
              className={`inline-flex size-11 items-center justify-center rounded-lg text-fg-2 hover:bg-card hover:text-fg ${FOCUS}`}
            >
              <X size={15} strokeWidth={1.6} aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {PLAZA_AVATAR_ARCHETYPES.map((arch) => {
              const selected = arch.id === archetypeId;
              return (
                <button
                  key={arch.id}
                  type="button"
                  data-testid={`plaza-topbar-character-opt-${arch.id}`}
                  aria-pressed={selected}
                  onClick={() => {
                    onChangeArchetype(arch.id);
                    setCharOpen(false);
                    triggerRef.current?.focus({ preventScroll: true });
                  }}
                  className={`flex min-h-11 items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors duration-150 motion-reduce:transition-none ${FOCUS} ${
                    selected
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="size-8 shrink-0 rounded-md border border-line bg-panel bg-contain bg-bottom bg-no-repeat [forced-colors:hidden]"
                    style={{ backgroundImage: `url('${PLAZA_CAST_IDLE_URL[arch.id]}')` }}
                  />
                  <span className="truncate">{pc(arch.copyKey)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
});
