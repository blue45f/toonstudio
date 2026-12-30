/**
 * StudioColorHarmoniesPanel.tsx
 *
 * Interactive Color Harmonies Panel benchmarking Adobe Color & Procreate.
 * Provides 6 harmony rules (Complementary, Analogous, Triadic, Split-Complementary, Tetradic, Monochromatic)
 * with real-time recalculation, continuous gradient preview ribbons, and one-click color selection.
 */

import { Check, LockKeyhole, Compass, UnlockKeyhole } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import {
  getAllHarmonies,
  type HarmonyMode,
} from "../studio-color-harmony-engine";
import { normalizeHexColor } from "./color-utils";
import {
  GAMUT_MASK_PRESETS,
  applyGamutSelection,
  clampHexToGamut,
  getGamutMaskPreset,
  isHexInGamut,
  mixStepHexes,
} from "./gamut-mask";
import { gamutName, harmonyInLanguage } from "./color-window-names";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioColorHarmoniesPanelProps {
  readonly value: string;
  readonly onSelectColor: (hex: string) => void;
  readonly onSaveAsPalette?: (name: string, colors: string[]) => void;
  /** An asynchronous persistence host owns its success/failure feedback. */
  readonly saveFeedbackExternally?: boolean;
}

function navigationIndex(event: KeyboardEvent<HTMLButtonElement>, index: number, count: number): number | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.key === "Home") return 0;
  if (event.key === "End") return count - 1;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") return (index + 1) % count;
  if (event.key === "ArrowLeft" || event.key === "ArrowUp") return (index - 1 + count) % count;
  return null;
}

export function StudioColorHarmoniesPanel({
  value,
  onSelectColor,
  onSaveAsPalette,
  saveFeedbackExternally = false,
}: StudioColorHarmoniesPanelProps) {
  const [activeMode, setActiveMode] = useState<HarmonyMode>("complementary");
  const [lockedBase, setLockedBase] = useState<string | null>(null);
  const [swatchIndex, setSwatchIndex] = useState<number | null>(null);
  const [savedBadge, setSavedBadge] = useState(false);
  const [gamutMaskId, setGamutMaskId] = useState<string | null>(null);
  const [luminosityLocked, setLuminosityLocked] = useState(false);
  const [mixerEndHex, setMixerEndHex] = useState<string | null>(null);
  const [mixerStepCount, setMixerStepCount] = useState(5);
  const [mixerSavedBadge, setMixerSavedBadge] = useState(false);
  const panelId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const swatchRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const savedTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mixerTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentColor = normalizeHexColor(value) ?? "#000000";
  const baseColor = lockedBase ?? currentColor;
  const activeGamutMask = getGamutMaskPreset(gamutMaskId);
  const currentInGamut = activeGamutMask === null || isHexInGamut(currentColor, activeGamutMask);

  const harmonies = getAllHarmonies(baseColor);
  const selectedHarmony = harmonies.find((h) => h.mode === activeMode) ?? harmonies[0];
  /** 후보를 누르면 실제로 적용되는 색(색역·명도 조정 반영). 표시·선택 판정 모두 이 값을 쓴다. */
  const adjustPick = (hex: string): string =>
    applyGamutSelection(currentColor, hex, {
      mask: activeGamutMask,
      luminosityLocked,
    }).hex;
  const matchesCurrent = (hex: string): boolean => adjustPick(hex).toLowerCase() === currentColor;
  const focusedColor = swatchIndex === null ? undefined : selectedHarmony.colors[swatchIndex];
  // Equal-color slots remain distinct radio choices. Prefer the user's focused matching slot,
  // but never mark a slot checked when its applied color no longer matches the controlled value.
  const selectedIndex = swatchIndex !== null && focusedColor !== undefined && matchesCurrent(focusedColor)
    ? swatchIndex
    : selectedHarmony.colors.findIndex(matchesCurrent);
  const baseIndex = selectedHarmony.colors.findIndex((hex) => hex.toLowerCase() === baseColor);
  const focusIndex = Math.min(swatchIndex ?? Math.max(0, selectedIndex), selectedHarmony.colors.length - 1);

  useEffect(() => {
    setSavedBadge(false);
    setMixerSavedBadge(false);
    if (savedTimeout.current !== null) clearTimeout(savedTimeout.current);
    savedTimeout.current = null;
    if (mixerTimeout.current !== null) clearTimeout(mixerTimeout.current);
    mixerTimeout.current = null;
    return () => {
      if (savedTimeout.current !== null) clearTimeout(savedTimeout.current);
      if (mixerTimeout.current !== null) clearTimeout(mixerTimeout.current);
    };
  }, [baseColor, activeMode, gamutMaskId]);

  const bt = useBilingual("studio.colorHarmony");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const shownHarmony = harmonyInLanguage(bt, selectedHarmony);

  const selectMode = (mode: HarmonyMode) => {
    setActiveMode(mode);
    setSwatchIndex(null);
  };

  const selectSwatch = (index: number) => {
    setSwatchIndex(index);
    onSelectColor(adjustPick(selectedHarmony.colors[index]!));
  };

  const mixerEnd = mixerEndHex ?? selectedHarmony.colors[selectedHarmony.colors.length - 1] ?? baseColor;
  const mixerSteps = mixStepHexes(baseColor, mixerEnd, mixerStepCount, activeGamutMask);

  const handleSaveMixerPalette = () => {
    if (!onSaveAsPalette) return;
    onSaveAsPalette(say("단계 믹서: {from} → {to}", "Step mix: {from} → {to}", { from: baseColor, to: mixerEnd }), [...mixerSteps]);
    if (saveFeedbackExternally) return;
    setMixerSavedBadge(true);
    if (mixerTimeout.current !== null) clearTimeout(mixerTimeout.current);
    mixerTimeout.current = setTimeout(() => {
      mixerTimeout.current = null;
      setMixerSavedBadge(false);
    }, 1800);
  };

  const handleSavePalette = () => {
    if (!selectedHarmony || !onSaveAsPalette) return;
    const name = say("배색: {name} ({color})", "Harmony: {name} ({color})", { name: shownHarmony.label.split(" (")[0] ?? "", color: baseColor });
    onSaveAsPalette?.(name, [...selectedHarmony.colors]);
    if (saveFeedbackExternally) return;
    setSavedBadge(true);
    if (savedTimeout.current !== null) clearTimeout(savedTimeout.current);
    savedTimeout.current = setTimeout(() => {
      savedTimeout.current = null;
      setSavedBadge(false);
    }, 1800);
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-card/40 p-1.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-fg-2">
          <span aria-hidden className="size-4 shrink-0 rounded border border-line-strong" style={{ backgroundColor: baseColor }} />
          {bt("기준", "Base")} <span className="font-mono" data-studio-harmony-base>{baseColor}</span>
        </span>
        <button
          type="button"
          aria-label={bt("배색 기준 고정", "Lock base color")}
          aria-pressed={lockedBase !== null}
          onClick={() => setLockedBase(lockedBase === null ? currentColor : null)}
          className="flex min-h-11 items-center gap-1 rounded-lg border border-line px-2 text-xs text-fg-2 hover:bg-raised aria-pressed:border-accent/60 aria-pressed:bg-accent-soft aria-pressed:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {lockedBase === null ? <UnlockKeyhole className="size-3.5" aria-hidden /> : <LockKeyhole className="size-3.5" aria-hidden />}
          {/* 보이는 글자가 접근 이름에 들어 있어야 한다(WCAG 2.5.3). 상태가 바뀌어도 글자와 이름은 그대로 두고 aria-pressed·아이콘·색으로 알린다. */}
          {bt("기준 고정", "Lock base")}
        </button>
        {lockedBase !== null && (
          <button
            type="button"
            disabled={baseColor === currentColor}
            onClick={() => setLockedBase(currentColor)}
            className="min-h-11 rounded-lg border border-line px-2 text-xs text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            {bt("현재 색을 기준으로", "Use the current color as base")}
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-fg-3">
        {lockedBase === null ? bt("현재 색에 맞춰 배색해요. 기준을 고정하면 같은 배색의 색들을 이어서 고를 수 있어요.", "Matches the current color. Lock the base to keep picking from the same harmony.") : bt("색을 골라도 기준색과 배색은 그대로예요.", "The base color and harmony stay as they are when you pick a color.")}
      </p>
      {/* Gamut mask & luminosity lock — selection-time filters over the schemes */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-card/40 p-1.5">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={bt("색역 마스크", "Color range")}>
          <span className="px-1 text-xs font-medium text-fg-2">{bt("색역", "Range")}</span>
          <button
            type="button"
            aria-pressed={gamutMaskId === null}
            onClick={() => setGamutMaskId(null)}
            className={`min-h-11 rounded-lg border px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
              gamutMaskId === null ? "border-accent/40 bg-accent/10 font-semibold text-accent" : "border-line text-fg-2 hover:bg-raised"
            }`}
          >
            {bt("제한 없음", "No limit")}
          </button>
          {GAMUT_MASK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={gamutMaskId === preset.id}
              onClick={() => setGamutMaskId(gamutMaskId === preset.id ? null : preset.id)}
              className={`min-h-11 rounded-lg border px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                gamutMaskId === preset.id ? "border-accent/40 bg-accent/10 font-semibold text-accent" : "border-line text-fg-2 hover:bg-raised"
              }`}
            >
              {gamutName(bt, preset)}
            </button>
          ))}
          <button
            type="button"
            aria-label={bt("명도 잠금", "Lock brightness")}
            aria-pressed={luminosityLocked}
            onClick={() => setLuminosityLocked(!luminosityLocked)}
            className={`ml-auto flex min-h-11 items-center gap-1 rounded-lg border px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
              luminosityLocked ? "border-accent/40 bg-accent/10 font-semibold text-accent" : "border-line text-fg-2 hover:bg-raised"
            }`}
          >
            {luminosityLocked ? <LockKeyhole className="size-3.5" aria-hidden /> : <UnlockKeyhole className="size-3.5" aria-hidden />}
            {luminosityLocked ? bt("명도 고정됨", "Brightness locked") : bt("명도 잠금", "Lock brightness")}
          </button>
        </div>
        {(activeGamutMask !== null || luminosityLocked) && (
          <p className="px-1 text-xs leading-relaxed text-fg-3">
            {activeGamutMask !== null && say("색역 «{range}» 안의 색만 고를 수 있어요. 배색 후보가 색역 밖이면 색역 안에서 가장 가까운 색으로 맞춰 적용해요. ", "You can pick only colors within “{range}”. A harmony color outside it moves to the nearest color inside. ", { range: gamutName(bt, activeGamutMask) })}
            {luminosityLocked && bt("명도 잠금을 켜면 색을 바꿔도 지금 명도가 유지돼요. 색역과 함께 켜면 명도를 지킨 채 색역 안으로 맞춰요.", "With brightness locked, a new color keeps this brightness. With a range too, the color moves inside it at the same brightness.")}
          </p>
        )}
        {activeGamutMask !== null && !currentInGamut && (
          <div className="flex flex-wrap items-center gap-1.5 px-1">
            <span role="status" className="text-xs text-fg-2">{bt("현재 색이 색역 밖에 있어요.", "The current color is outside the range.")}</span>
            <button
              type="button"
              onClick={() => onSelectColor(clampHexToGamut(currentColor, activeGamutMask))}
              className="min-h-11 rounded-lg border border-accent/40 bg-accent/10 px-2 text-xs font-semibold text-accent hover:bg-accent/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              {bt("현재 색을 색역 안으로 맞추기", "Move the current color inside")}
            </button>
          </div>
        )}
      </div>
      {/* Visual Harmony Ribbon Preview */}
      <div className="relative overflow-hidden rounded-lg border border-line/60 p-1 bg-raised/40 shadow-inner">
        <div
          className="h-2.5 w-full rounded-md shadow-inner transition-[background-color,border-color,color,transform,opacity] duration-300"
          style={{
            background:
              selectedHarmony.colors.length > 1
                ? `linear-gradient(to right, ${selectedHarmony.colors.join(", ")})`
                : selectedHarmony.colors[0] ?? baseColor,
          }}
        />
      </div>

      {/* Harmony Mode Pills (6 Rules) */}
      <div
        role="tablist"
        aria-label={bt("색상 조화 규칙", "Harmony rules")}
        className="grid grid-cols-3 gap-1 rounded-xl border border-line/70 bg-raised/50 p-1"
      >
        {harmonies.map((harmony) => harmonyInLanguage(bt, harmony)).map((h, index) => {
          const isActive = h.mode === activeMode;
          return (
            <button
              key={h.mode}
              type="button"
              role="tab"
              id={`${panelId}-${h.mode}`}
              aria-controls={panelId}
              aria-selected={isActive}
              aria-label={h.label}
              tabIndex={isActive ? 0 : -1}
              ref={(node) => { tabRefs.current[index] = node; }}
              onClick={() => selectMode(h.mode)}
              onKeyDown={(event) => {
                const next = navigationIndex(event, index, harmonies.length);
                if (next === null) return;
                event.preventDefault();
                event.stopPropagation();
                selectMode(harmonies[next]!.mode);
                tabRefs.current[next]?.focus();
              }}
              className={`min-h-11 rounded-lg px-1.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                isActive
                  ? "bg-card text-accent font-semibold shadow-sm border border-accent/40 scale-[1.02]"
                  : "text-fg-3 hover:bg-card/60 hover:text-fg"
              }`}
            >
              {h.label.split(" (")[0]}
            </button>
          );
        })}
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${activeMode}`} className="flex flex-col gap-2.5">
      {/* Description & Angle guide */}
      <div className="flex items-center justify-between px-0.5">
        <p className="text-xs leading-relaxed text-fg-3">
          {shownHarmony.description}
        </p>
        <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-xs font-mono font-semibold text-accent">
          {say("{count}색 조화", "{count} colors", { count: selectedHarmony.colors.length })}
        </span>
      </div>

      {/* Swatches Grid with Painter Chips */}
      <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5" role="radiogroup" aria-label={bt("조화 배색 목록", "Harmony colors")}>
        {selectedHarmony.colors.map((hex, idx) => {
          const isSelected = idx === selectedIndex;
          const isBase = idx === baseIndex;
          const appliedHex = adjustPick(hex);
          const adjusted = appliedHex.toLowerCase() !== hex.toLowerCase();
          return (
            <div key={`${activeMode}-slot-${idx}`} className="flex flex-col items-center gap-1">
              <button
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={adjusted ? say("조화 색상 {hex} 선택, 실제로는 {applied} 적용", "Harmony color {hex}, applied as {applied}", { hex, applied: appliedHex }) : say("조화 색상 {hex} 선택", "Harmony color {hex}", { hex })}
                tabIndex={idx === focusIndex ? 0 : -1}
                ref={(node) => { swatchRefs.current[idx] = node; }}
                onFocus={() => setSwatchIndex(idx)}
                onClick={() => selectSwatch(idx)}
                onKeyDown={(event) => {
                  const next = navigationIndex(event, idx, selectedHarmony.colors.length);
                  if (next === null) return;
                  event.preventDefault();
                  event.stopPropagation();
                  selectSwatch(next);
                  swatchRefs.current[next]?.focus();
                }}
                className={`group relative size-11 cursor-pointer rounded-xl border border-line-strong shadow-md transition-[background-color,border-color,color,transform,opacity] duration-150 hover:-translate-y-0.5 hover:shadow-lg active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none ${
                  isSelected ? "ring-2 ring-accent ring-offset-2 ring-offset-panel" : ""
                }`}
                style={{ backgroundColor: hex }}
              >
                {/* Glossy top reflection */}
                <span
                  className="pointer-events-none absolute inset-x-0 top-0 h-1/2 rounded-t-xl opacity-30"
                  style={{
                    background: "linear-gradient(180deg, rgba(255,255,255,0.8) 0%, transparent 100%)",
                  }}
                />
                {isSelected && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Check className="size-4 text-on-scrim drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]" aria-hidden />
                  </span>
                )}
                {isBase && !isSelected && (
                  <span className="absolute bottom-1 right-1 size-1.5 rounded-full bg-card shadow-[0_0_2px_rgba(0,0,0,0.8)]" />
                )}
              </button>
              <div className="flex flex-col items-center">
                <span className="font-mono text-xs font-medium text-fg-2 tracking-tight">{hex}</span>
                {adjusted ? (
                  <span className="font-mono text-xs text-accent">{say("적용 {hex}", "Uses {hex}", { hex: appliedHex })}</span>
                ) : null}
                <span className="text-xs text-fg-3">{isBase ? bt("기준색", "Base") : say("조화 {order}", "Match {order}", { order: idx + 1 })}</span>
              </div>
            </div>
          );
        })}
      </div>
      </div>

      {/* Step mixer: intermediate colors between the base and an end color */}
      <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-card/40 p-1.5">
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="text-xs font-medium text-fg-2">{bt("단계 믹서", "Step mixer")}</span>
          <span aria-hidden className="size-4 shrink-0 rounded border border-line-strong" style={{ backgroundColor: baseColor }} />
          <span className="font-mono text-xs text-fg-3">{baseColor}</span>
          <span aria-hidden className="text-xs text-fg-3">→</span>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={bt("믹서 끝 색", "Mixer end color")}>
            {selectedHarmony.colors.map((hex) => (
              <button
                key={`mixer-end-${hex}`}
                type="button"
                aria-label={say("믹서 끝 색 {hex}", "Mixer end color {hex}", { hex })}
                aria-pressed={mixerEnd === hex}
                onClick={() => setMixerEndHex(hex)}
                className={`size-8 rounded-lg border border-line-strong shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                  mixerEnd === hex ? "ring-2 ring-accent ring-offset-2 ring-offset-panel" : ""
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1" role="group" aria-label={bt("믹서 단계 수", "Number of steps")}>
            {[3, 5, 7].map((count) => (
              <button
                key={`mixer-steps-${count}`}
                type="button"
                aria-pressed={mixerStepCount === count}
                onClick={() => setMixerStepCount(count)}
                className={`min-h-11 rounded-lg border px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                  mixerStepCount === count ? "border-accent/40 bg-accent/10 font-semibold text-accent" : "border-line text-fg-2 hover:bg-raised"
                }`}
              >
                {say("{count}단계", "{count} steps", { count })}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 px-1" role="group" aria-label={bt("믹서 단계색 목록", "Mixed colors")}>
          {mixerSteps.map((hex, idx) => (
            <div key={`mixer-step-${idx}`} className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                aria-label={say("믹서 단계색 {hex} 선택", "Mixed color {hex}", { hex })}
                onClick={() => onSelectColor(adjustPick(hex))}
                className="size-9 rounded-lg border border-line-strong shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                style={{ backgroundColor: hex }}
              />
              <span className="font-mono text-xs text-fg-3">{hex}</span>
            </div>
          ))}
        </div>
        {onSaveAsPalette && (
          <button
            type="button"
            aria-label={bt("믹서 단계색을 내 팔레트로 저장", "Save the mixed colors to my palettes")}
            onClick={handleSaveMixerPalette}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 hover:border-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Compass className="size-3" aria-hidden />
            {mixerSavedBadge ? bt("단계색을 팔레트에 저장했어요!", "Saved the mixed colors!") : bt("믹서 단계색을 내 팔레트로 저장", "Save the mixed colors to my palettes")}
          </button>
        )}
        <span role="status" aria-label={bt("믹서 팔레트 저장 상태", "Mixer save status")} aria-live="polite" className="sr-only">{mixerSavedBadge ? bt("믹서 단계색을 내 팔레트에 저장했어요.", "Saved the mixed colors to my palettes.") : ""}</span>
      </div>

      {/* Save as Palette action */}
      {onSaveAsPalette && (
        <button
          type="button"
          aria-label={bt("이 조화 배색을 내 팔레트로 저장", "Save this harmony to my palettes")}
          onClick={handleSavePalette}
          className="mt-1 flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 hover:border-accent/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Compass className="size-3" aria-hidden />
          {savedBadge ? bt("내 팔레트에 저장했어요!", "Saved to my palettes!") : bt("이 조화 배색을 내 팔레트로 저장", "Save this harmony to my palettes")}
        </button>
      )}
      <span role="status" aria-label={bt("팔레트 저장 상태", "Palette save status")} aria-live="polite" className="sr-only">{savedBadge ? bt("내 팔레트에 저장했어요.", "Saved to my palettes.") : ""}</span>
    </div>
  );
}
