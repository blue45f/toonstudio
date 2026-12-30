/**
 * 카메라 막대의 렌즈(35mm 환산 초점거리) 조절.
 *
 * 알약 버튼에 지금 초점거리를 보여 주고, 누르면 렌즈 창이 열린다.
 * - 로그 눈금 슬라이더(12~200mm): 끌 때만 표준 초점거리 눈금에 붙는다. 화살표는 1mm, Shift+화살표와
 *   PageUp·PageDown은 다음 표준 초점거리, Home·End는 양 끝으로 간다.
 * - 숫자 입력(0.1mm 단위)과 세로 화각 표시, 표준 초점거리 버튼.
 * - 「피사체 크기 유지」 스위치: 렌즈를 바꿀 때 카메라를 시선 축으로 옮겨 캐릭터의 화면 크기를 지킨다.
 *
 * 좁은 화면에서는 세부 카메라 격자 안에 두 칸을 차지하는 줄로 펼치고, md 이상에서는 카메라 막대 아래에
 * 겹쳐 띄워 캔버스 크기를 바꾸지 않는다. 숫자가 바뀌는 문구는 번역 키가 늘지 않도록 고정 문구와 숫자를 따로 잇는다.
 */
import { Aperture } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import {
  CHARACTER_LENS_MAX_MM,
  CHARACTER_LENS_MIN_MM,
  CHARACTER_LENS_SLIDER_STEPS,
  CHARACTER_LENS_STANDARD_MM,
  characterLensFocalAtSliderPosition,
  characterLensSliderPosition,
  formatCharacterLensFocal,
  formatCharacterLensFov,
  normalizeCharacterLensFocal,
  roundCharacterLensFocal,
  snapCharacterLensFocal,
  stepCharacterLensFocal,
} from "./character-camera-lens";
import { useCharacterShaperLensSettings } from "./character-sculpt-session-settings";
import { pushCharacterShaperKeyLayer } from "./character-sculpt-ui-model";
import { useCharacterCameraLens } from "./use-character-camera-lens";

import type { CharacterLensStepSize } from "./character-camera-lens";
import type { CharacterLensApplyStatus } from "./use-character-camera-lens";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { KeyboardEvent } from "react";

import { Switch } from "@/shared/components/ui/switch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 표준 눈금 표시 위치(슬라이더 손잡이 폭 16px를 뺀 트랙 위 비율). */
const TICK_THUMB_PX = 16;

interface KeyStep {
  readonly direction: 1 | -1;
  readonly size: CharacterLensStepSize;
}

/**
 * 키보드 조절 규칙. 처리하지 않는 키는 null. 숫자 입력(`horizontal` 거짓)에서는 좌우 화살표와 Home·End가
 * 글자 사이 이동이라 건드리지 않는다.
 */
function lensKeyStep(event: KeyboardEvent<HTMLInputElement>, horizontal: boolean): KeyStep | "min" | "max" | null {
  if (!horizontal && ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return null;
  switch (event.key) {
    case "ArrowUp":
    case "ArrowRight": return { direction: 1, size: event.shiftKey ? "standard" : "fine" };
    case "ArrowDown":
    case "ArrowLeft": return { direction: -1, size: event.shiftKey ? "standard" : "fine" };
    case "PageUp": return { direction: 1, size: "standard" };
    case "PageDown": return { direction: -1, size: "standard" };
    case "Home": return "min";
    case "End": return "max";
    default: return null;
  }
}

export function CharacterCameraLensControl({ h, disabled }: {
  readonly h: StudioVrmPoserHost;
  readonly disabled: boolean;
}) {
  const bt = useBilingual("CharacterCameraLensControl");
  const lens = useCharacterCameraLens(h, disabled);
  const { setFocal, focalMm: currentFocalMm } = lens;
  const { keepSubjectSize, setKeepSubjectSize } = useCharacterShaperLensSettings();
  const panelId = useId();
  const numberId = useId();
  const ticksId = useId();
  const helpId = useId();
  const keepLabelId = useId();
  const keepHelpId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  /** 손가락·마우스로 끄는 중일 때만 눈금에 붙인다(보조 기술의 한 칸 이동이 눈금에 갇히지 않게). */
  const pointerDragRef = useRef(false);
  /** Esc로 창을 닫을 때 입력 중이던 숫자는 적용하지 않는다. */
  const discardDraftRef = useRef(false);
  // 조작이 잠기면(캡처·모델 준비 중) 창을 닫는다. 잠금이 풀려도 저절로 다시 열리지 않게 한다.
  if (disabled && open) {
    draftRef.current = null;
    setDraft(null);
    setOpen(false);
  }
  const showPanel = open && !disabled;

  const apply = useCallback((focalMm: number) => {
    draftRef.current = null;
    setDraft(null);
    setFocal(focalMm, keepSubjectSize);
  }, [setFocal, keepSubjectSize]);
  const commitDraft = useCallback(() => {
    if (discardDraftRef.current) {
      discardDraftRef.current = false;
      return;
    }
    const pending = draftRef.current;
    if (pending !== null) apply(normalizeCharacterLensFocal(pending, currentFocalMm));
  }, [apply, currentFocalMm]);

  useEffect(() => {
    if (!showPanel) return;
    discardDraftRef.current = false;
    sliderRef.current?.focus({ preventScroll: true });
  }, [showPanel]);

  useEffect(() => {
    if (!showPanel) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      // Pointer capture runs before browser blur; consume the draft while the input still exists.
      commitDraft();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    const release = pushCharacterShaperKeyLayer((event) => {
      if (event.key !== "Escape") return false;
      event.preventDefault();
      event.stopImmediatePropagation();
      discardDraftRef.current = true;
      draftRef.current = null;
      setDraft(null);
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
      return true;
    }, window);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      release();
    };
  }, [showPanel, commitDraft]);

  const focalLabel = formatCharacterLensFocal(lens.focalMm);
  const fovLabel = formatCharacterLensFov(lens.fovDeg);
  const fovCaption = bt("세로 화각", "Vertical field of view");
  const valueText = `${focalLabel} · ${fovCaption} ${fovLabel}`;
  const toggle = () => {
    if (!open) {
      lens.beginSession();
      lens.syncFromCamera();
    } else {
      commitDraft();
    }
    setOpen((value) => !value);
  };
  const handleStepKey = (event: KeyboardEvent<HTMLInputElement>, base: number, horizontal: boolean) => {
    const step = lensKeyStep(event, horizontal);
    if (step === null) return;
    event.preventDefault();
    if (step === "min") apply(CHARACTER_LENS_MIN_MM);
    else if (step === "max") apply(CHARACTER_LENS_MAX_MM);
    else apply(stepCharacterLensFocal(base, step.direction, step.size));
  };
  const draftFocal = () => (draft === null ? lens.focalMm : normalizeCharacterLensFocal(draft, lens.focalMm));
  const beginPointerDrag = () => {
    pointerDragRef.current = true;
    const end = () => {
      pointerDragRef.current = false;
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };
  const statusText = describeStatus(lens.status, keepSubjectSize, bt);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="shaper-camera-lens-toggle"
        aria-expanded={showPanel}
        aria-controls={showPanel ? panelId : undefined}
        aria-label={`${bt("렌즈 초점거리", "Lens focal length")} ${focalLabel}`}
        title={bt("렌즈 초점거리를 바꿔요. 12mm는 광각, 200mm는 망원이에요.", "Change the lens focal length. 12mm is wide; 200mm is telephoto.")}
        disabled={disabled}
        onClick={toggle}
        onFocus={lens.syncFromCamera}
        onPointerEnter={lens.syncFromCamera}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold tabular-nums [word-break:keep-all]",
          "transition-[border-color,background-color,color] duration-150 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
          STUDIO_FOCUS_RING,
          showPanel ? "border-accent bg-accent-soft text-accent" : "border-line/70 bg-card text-fg-2 hover:bg-raised hover:text-fg",
        )}
      >
        <Aperture size={13} aria-hidden />
        <span>{focalLabel}</span>
      </button>
      {showPanel ? (
        <div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={bt("렌즈 설정", "Lens settings")}
          data-character-lens-panel="true"
          className={cn(
            "col-span-2 min-w-0 space-y-2 rounded-2xl border border-line/70 bg-panel p-2.5 text-xs text-fg-2 shadow-sm max-md:basis-full",
            "md:absolute md:left-2 md:top-full md:z-40 md:mt-1 md:max-h-[min(24rem,70dvh)] md:w-[22rem] md:max-w-[calc(100%-1rem)] md:overflow-y-auto md:shadow-lg",
          )}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <label htmlFor={numberId} className="shrink-0 font-semibold text-fg">{bt("초점거리(mm)", "Focal length (mm)")}</label>
            <input
              id={numberId}
              type="number"
              inputMode="decimal"
              min={CHARACTER_LENS_MIN_MM}
              max={CHARACTER_LENS_MAX_MM}
              step={0.1}
              value={draft ?? String(roundCharacterLensFocal(lens.focalMm))}
              aria-describedby={helpId}
              data-testid="shaper-camera-focal-input"
              onChange={(event) => {
                draftRef.current = event.currentTarget.value;
                setDraft(event.currentTarget.value);
              }}
              onBlur={commitDraft}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitDraft();
                  return;
                }
                handleStepKey(event, draftFocal(), false);
              }}
              className={cn("min-h-11 w-20 min-w-0 rounded-lg border border-line bg-card px-2 text-right text-xs tabular-nums text-fg", STUDIO_FOCUS_RING)}
            />
            <span className="min-w-0 tabular-nums text-fg-3" data-testid="shaper-camera-fov-readout">{fovCaption} {fovLabel}</span>
          </div>
          <div className="relative min-w-0 pb-4">
            <input
              ref={sliderRef}
              type="range"
              min={0}
              max={CHARACTER_LENS_SLIDER_STEPS}
              step={1}
              list={ticksId}
              value={Math.round(characterLensSliderPosition(lens.focalMm))}
              aria-label={bt("렌즈 초점거리", "Lens focal length")}
              aria-valuetext={valueText}
              aria-describedby={helpId}
              data-testid="shaper-camera-focal-slider"
              onPointerDown={beginPointerDrag}
              onChange={(event) => {
                const focal = characterLensFocalAtSliderPosition(Number(event.currentTarget.value));
                apply(pointerDragRef.current ? snapCharacterLensFocal(focal) : roundCharacterLensFocal(focal));
              }}
              onKeyDown={(event) => handleStepKey(event, lens.focalMm, true)}
              className={cn("block min-h-11 w-full min-w-0 cursor-pointer accent-accent", STUDIO_FOCUS_RING)}
            />
            <datalist id={ticksId}>
              {CHARACTER_LENS_STANDARD_MM.map((mm) => (
                <option key={mm} value={Math.round(characterLensSliderPosition(mm))} label={formatCharacterLensFocal(mm)} />
              ))}
            </datalist>
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-4 text-xs tabular-nums text-fg-3">
              {CHARACTER_LENS_STANDARD_MM.map((mm) => {
                const fraction = characterLensSliderPosition(mm) / CHARACTER_LENS_SLIDER_STEPS;
                return (
                  <span
                    key={mm}
                    className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
                    style={{ left: `calc(${fraction} * (100% - ${TICK_THUMB_PX}px) + ${TICK_THUMB_PX / 2}px)` }}
                  >
                    {mm}
                  </span>
                );
              })}
            </div>
          </div>
          <p id={helpId} className="text-xs text-fg-3">
            {bt(
              "화살표는 1mm, Shift+화살표나 PageUp·PageDown은 다음 표준 초점거리로 움직여요. 35mm 필름 세로 24mm 기준이에요.",
              "Arrows move 1mm; Shift+arrows or PageUp/PageDown jump to the next standard focal length. Based on the 24mm height of 35mm film.",
            )}
          </p>
          <div role="group" aria-label={bt("표준 초점거리", "Standard focal lengths")} className="grid grid-cols-4 gap-1 md:grid-cols-7">
            {CHARACTER_LENS_STANDARD_MM.map((mm) => {
              const active = Math.abs(lens.focalMm - mm) < 0.05;
              return (
                <button
                  key={mm}
                  type="button"
                  aria-pressed={active}
                  onClick={() => apply(mm)}
                  className={cn(
                    "min-h-11 min-w-0 rounded-lg border px-1 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none",
                    STUDIO_FOCUS_RING,
                    active ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {formatCharacterLensFocal(mm)}
                </button>
              );
            })}
          </div>
          <div className="space-y-0.5 border-t border-line/70 pt-2">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <label
                id={keepLabelId}
                htmlFor={`${panelId}-keep-size`}
                className="cursor-pointer text-xs font-semibold text-fg"
              >
                {bt("피사체 크기 유지", "Keep subject size")}
              </label>
              <Switch
                id={`${panelId}-keep-size`}
                checked={keepSubjectSize}
                aria-labelledby={keepLabelId}
                aria-describedby={keepHelpId}
                data-testid="shaper-camera-lens-keep-size"
                onCheckedChange={setKeepSubjectSize}
              />
            </div>
            <p id={keepHelpId} className="text-xs text-fg-3">
              {bt(
                "렌즈를 바꿀 때 카메라를 앞뒤로 옮겨 캐릭터의 화면 크기를 지켜요. 광각일수록 원근이 과장되고 망원일수록 눌려 보여요.",
                "Moves the camera along its view axis so the character keeps its on-screen size. Wide lenses exaggerate perspective; long lenses flatten it.",
              )}
            </p>
          </div>
          <p role="status" aria-live="polite" className="min-h-4 text-xs text-fg-2" data-testid="shaper-camera-lens-status">
            {statusText}
          </p>
        </div>
      ) : null}
    </>
  );
}

function describeStatus(
  status: CharacterLensApplyStatus | null, keepSubjectSize: boolean, bt: (ko: string, en: string) => string,
): string {
  switch (status) {
    case null: return "";
    case "subject": return bt("캐릭터의 화면 크기를 지키도록 카메라를 옮겼어요.", "Moved the camera to keep the character's on-screen size.");
    case "target": return bt("궤도 회전 중심을 기준으로 화면 크기를 지켰어요.", "Kept the on-screen size around the orbit center.");
    case "clamped": return bt(
      "캐릭터 안으로 들어가지 않도록 카메라를 앞에서 멈췄어요. 피사체가 조금 작게 보여요.",
      "Stopped the camera in front of the character, so it looks slightly smaller.",
    );
    case "fov-only": return keepSubjectSize
      ? bt("카메라를 옮길 기준이 없어 화각만 바꿨어요.", "No reference point to move the camera, so only the field of view changed.")
      : bt("화각만 바꿨어요. 카메라 위치는 그대로예요.", "Changed the field of view only; the camera stays in place.");
    case "no-camera": return bt("3D 카메라가 아직 없어 초점거리를 적용하지 않았어요.", "There is no 3D camera yet, so the focal length was not applied.");
  }
}
