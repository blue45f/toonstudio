/**
 * 선택 워크벤치의 "안쪽 플래시" 상자. 선택 경계에서 안쪽으로 뻗는 선을 현재 색으로 고른 그림 레이어에 굽는다.
 * 그리기 단추·안내·모양 번호는 늘 보이고 슬라이더는 접힌 "설정" 아래에 둔다. 설정은 이 상자가 떠 있는 동안만
 * 기억한다(다시 열면 기본값과 모양 1번). 선택이나 그림이 바뀌면 진행 중인 그리기를 취소한다.
 */
import { ChevronDown, Dices, LoaderCircle, RotateCcw, SunMedium } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_SELECTION_INNER_FLASH_I18N_KO } from "./studio-selection-inner-flash-i18n";
import {
  clampStudioSelectionInnerFlashSlider,
  nextStudioSelectionInnerFlashSeed,
  STUDIO_SELECTION_INNER_FLASH_DEFAULTS,
  STUDIO_SELECTION_INNER_FLASH_RANGES,
  STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS,
  type StudioSelectionInnerFlashOptions,
  type StudioSelectionInnerFlashSliderKey,
} from "./studio-selection-inner-flash-options";

import { StudioSliderRow } from "../studio-panel-ui";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import type { StudioSelectionBorderDrawOutcome } from "./studio-selection-border-draw-apply";
import type { StudioSelectionBorderDrawHandler } from "./useStudioSelectionBorderDraw";
import type { PixelSelection } from "../studio-selection-tools";

type Key = keyof typeof STUDIO_SELECTION_INNER_FLASH_I18N_KO;

export interface StudioSelectionInnerFlashControlsProps {
  readonly selection: PixelSelection | null;
  readonly imageSource: string | null;
  readonly color: string;
  readonly disabled: boolean;
  readonly onDraw: StudioSelectionBorderDrawHandler;
  readonly onRunningChange: (running: boolean) => void;
  /** `warn`은 하지 못한 일이라는 뜻이다. */
  readonly onStatus: (text: string, warn?: boolean) => void;
}

const OUTCOME_KEYS: Readonly<Record<Exclude<StudioSelectionBorderDrawOutcome, "applied" | "cancelled">, Key>> = {
  empty: "studio.selectionInnerFlash.empty",
  stale: "studio.selectionInnerFlash.stale",
  locked: "studio.selectionInnerFlash.locked",
  refused: "studio.selectionInnerFlash.locked",
  failed: "studio.selectionInnerFlash.failed",
};

/** 워크벤치 경계 스무딩 프리셋 단추와 같은 모양에 아이콘 자리만 더했다. */
const SMALL_BUTTON_CLASS =
  "inline-flex min-h-8 items-center gap-1 rounded-md border border-line bg-card px-1.5 text-xs font-medium text-fg-2 transition hover:border-accent/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11";

export function StudioSelectionInnerFlashControls({
  selection,
  imageSource,
  color,
  disabled,
  onDraw,
  onRunningChange,
  onStatus,
}: StudioSelectionInnerFlashControlsProps) {
  const t = useT();
  const text = (key: Key, params?: Readonly<Record<string, string | number>>) =>
    params ? t(key, params, STUDIO_SELECTION_INNER_FLASH_I18N_KO[key]) : t(key, STUDIO_SELECTION_INNER_FLASH_I18N_KO[key]);
  const settingsId = useId();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<StudioSelectionInnerFlashOptions>(STUDIO_SELECTION_INNER_FLASH_DEFAULTS);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const runningChangeRef = useRef(onRunningChange);
  useEffect(() => {
    runningChangeRef.current = onRunningChange;
  });

  useEffect(() => () => {
    if (!abortRef.current) return;
    abortRef.current.abort();
    abortRef.current = null;
    setRunning(false);
    runningChangeRef.current(false);
  }, [selection, imageSource]);

  const draw = async () => {
    if (disabled || running) return;
    const flash = options;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    onRunningChange(true);
    onStatus(text("studio.selectionInnerFlash.drawing"));
    try {
      const outcome = await onDraw({ kind: "inner-flash", color, flash }, controller.signal);
      // 반영하면 그림이 바뀌어 위 정리가 먼저 돌 수 있으므로, 반영 알림은 취소 여부와 상관없이 남긴다.
      if (outcome === "applied") {
        onStatus(text("studio.selectionInnerFlash.applied", { seed: flash.seed }));
      } else if (outcome !== "cancelled" && abortRef.current === controller) {
        onStatus(text(OUTCOME_KEYS[outcome]), true);
      }
    } catch {
      if (abortRef.current === controller) onStatus(text("studio.selectionInnerFlash.failed"), true);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunning(false);
        onRunningChange(false);
      }
    }
  };

  const setSlider = (key: StudioSelectionInnerFlashSliderKey, next: number) =>
    setOptions((current) => ({ ...current, [key]: clampStudioSelectionInnerFlashSlider(key, next) }));

  return (
    <div className="space-y-2 rounded-lg border border-line/80 bg-bg/35 p-2.5" data-studio-selection-inner-flash="true">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg-2">{text("studio.selectionInnerFlash.title")}</span>
        <button
          type="button"
          className="inline-flex min-h-8 items-center gap-1 rounded-md px-1.5 text-xs text-fg-3 transition hover:text-fg pointer-coarse:min-h-11 max-lg:min-h-11"
          aria-expanded={open}
          aria-controls={open ? settingsId : undefined}
          aria-label={text("studio.selectionInnerFlash.settingsAria")}
          onClick={() => setOpen((value) => !value)}
        >
          {text("studio.selectionInnerFlash.settings")}
          <ChevronDown className={cn("size-3.5 transition", open && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <p className="text-xs leading-relaxed text-fg-3">{text("studio.selectionInnerFlash.hint")}</p>
      {open ? (
        <div id={settingsId} className="space-y-1.5">
          {STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS.map((key) => {
            const range = STUDIO_SELECTION_INNER_FLASH_RANGES[key];
            return (
              <StudioSliderRow
                key={key}
                label={text(`studio.selectionInnerFlash.${key}`)}
                min={range.min}
                max={range.max}
                step={range.step}
                value={options[key]}
                disabled={running}
                onChange={(next) => setSlider(key, next)}
              />
            );
          })}
          <button
            type="button"
            className={SMALL_BUTTON_CLASS}
            disabled={running}
            onClick={() => setOptions((current) => ({ ...STUDIO_SELECTION_INNER_FLASH_DEFAULTS, seed: current.seed }))}
            aria-label={text("studio.selectionInnerFlash.resetAria")}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {text("studio.selectionInnerFlash.reset")}
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-fg-3">{text("studio.selectionInnerFlash.pattern", { seed: options.seed })}</span>
        <button
          type="button"
          className={SMALL_BUTTON_CLASS}
          disabled={running}
          onClick={() => setOptions((current) => ({ ...current, seed: nextStudioSelectionInnerFlashSeed(current.seed) }))}
          aria-label={text("studio.selectionInnerFlash.rerollAria")}
        >
          <Dices className="size-3.5" aria-hidden="true" />
          {text("studio.selectionInnerFlash.reroll")}
        </button>
      </div>
      <button
        type="button"
        className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-medium text-fg-2 transition hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 pointer-coarse:min-h-11 max-lg:min-h-11"
        disabled={disabled || running}
        onClick={() => void draw()}
        aria-label={text("studio.selectionInnerFlash.drawAria", { color })}
      >
        {running
          ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
          : <SunMedium className="size-3.5" aria-hidden="true" />}
        <span className="size-3 rounded-sm border border-line" style={{ backgroundColor: color }} aria-hidden="true" />
        {text("studio.selectionInnerFlash.draw")}
      </button>
    </div>
  );
}
