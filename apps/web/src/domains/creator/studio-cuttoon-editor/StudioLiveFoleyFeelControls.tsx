import { Brush, Cpu, Gauge, PenTool, Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  cycleStudioTactileReliefMode,
  getStudioTactileReliefMode,
  hydrateInteractiveStudioTactileReliefMode,
  subscribeStudioTactileReliefMode,
  type StudioTactileReliefMode,
} from "../brush/studio-tactile-physical-relief-runtime";
import {
  isStudioSupergapRuntimeHubOpen,
  STUDIO_SUPERGAP_RUNTIME_HUB_PANEL_ID,
  subscribeStudioSupergapRuntimeHubOpen,
  toggleStudioSupergapRuntimeHub,
} from "../runtime-leaves/studio-capability-runtime-hub-lazy-bridge";
import { clearStudioDynamicCoverageCommittedCache } from "../studio-dynamic-brush-coverage-renderer";

import {
  cycleLiveFoleyPreset,
  cycleStudioPressureCurvePreset,
  getLiveFoleyState,
  getStudioLiveStrokeFoleyController,
  getStudioPressureCurvePreset,
  subscribeLiveFoleyState,
  subscribeStudioPressureCurve,
  type StudioFoleyPresetId,
  type StudioLiveFoleyState,
  type StudioPressureCurvePreset,
} from "./studio-live-stroke-foley-bridge";
import {
  cycleLiveNibVfxMode,
  getLiveNibVfxMode,
  subscribeLiveNibVfxMode,
  type NibTactileVfxMode,
} from "./studio-live-nib-vfx-bridge";

export interface StudioLiveFoleyFeelControlsProps {
  readonly blocked: boolean;
  readonly blockedReason?: string;
  readonly blockedReasonId: string;
  /** 상단 퀵 바처럼 별도 필압 칩이 있을 때 중복 필압 감도 칩을 숨긴다(단독 호출 기본값 false). */
  readonly hidePressureChip?: boolean;
  /** 이 단추들에는 단축키가 없으므로 `keycap`은 늘 비워서 부른다. */
  readonly onPushCue?: (keycap: string, label: string, value?: string) => void;
}

function formatFoleyPresetShort(
  preset: StudioFoleyPresetId,
  bt: (ko: string, en: string) => string,
): string {
  if (preset === "lively-asmr") return bt("ASMR", "ASMR");
  if (preset === "silent-focus") return bt("무음", "Muted");
  return bt("차분함", "Quiet");
}

function formatPressureCurveShort(
  preset: StudioPressureCurvePreset,
  bt: (ko: string, en: string) => string,
): string {
  if (preset === "soft") return bt("가볍게", "Soft");
  if (preset === "firm") return bt("강하게", "Firm");
  return bt("표준", "Standard");
}

function formatNibVfxModeShort(
  mode: NibTactileVfxMode,
  bt: (ko: string, en: string) => string,
): string {
  if (mode === "vivid") return bt("생생함", "Vivid");
  if (mode === "off") return bt("끔", "Off");
  return bt("은은함", "Subtle");
}

function formatTactileReliefShort(
  mode: StudioTactileReliefMode,
  bt: (ko: string, en: string) => string,
): string {
  if (mode === "vivid") return bt("강조", "Vivid");
  if (mode === "off") return bt("끔", "Off");
  return bt("입체", "Sculpted");
}

/**
 * 빠른 드로잉 인체공학 바의 원클릭 필기음(슥삭 Foley) · 필기감 FX · 필압 감도 커브 사이클 버튼.
 * Calm Atelier 토큰(`.studio-drawing-ergonomics-chip`, 44px 터치 타깃, `word-break: keep-all`)을 따른다.
 */
export function StudioLiveFoleyFeelControls({
  blocked,
  blockedReason,
  blockedReasonId,
  hidePressureChip = false,
  onPushCue,
}: StudioLiveFoleyFeelControlsProps) {
  const bt = useBilingual("studio.drawingClarity");
  const [foleyState, setFoleyState] = useState<StudioLiveFoleyState>(() => getLiveFoleyState());
  const [pressureCurve, setPressureCurve] = useState<StudioPressureCurvePreset>(() =>
    getStudioPressureCurvePreset(),
  );
  const [nibVfxMode, setNibVfxMode] = useState<NibTactileVfxMode>(() => getLiveNibVfxMode());
  const [tactileReliefMode, setTactileReliefMode] = useState<StudioTactileReliefMode>(() =>
    getStudioTactileReliefMode(),
  );
  const [supergapHubOpen, setSupergapHubOpen] = useState<boolean>(() =>
    isStudioSupergapRuntimeHubOpen(),
  );

  useEffect(() => subscribeLiveFoleyState(setFoleyState), []);
  useEffect(() => subscribeStudioPressureCurve(setPressureCurve), []);
  useEffect(() => subscribeLiveNibVfxMode(setNibVfxMode), []);
  useEffect(() => subscribeStudioSupergapRuntimeHubOpen(setSupergapHubOpen), []);
  useEffect(() => {
    setTactileReliefMode(hydrateInteractiveStudioTactileReliefMode());
    return subscribeStudioTactileReliefMode(setTactileReliefMode);
  }, []);

  const foleyShort = formatFoleyPresetShort(foleyState.preset, bt);
  const pressureShort = formatPressureCurveShort(pressureCurve, bt);
  const nibVfxShort = formatNibVfxModeShort(nibVfxMode, bt);
  const tactileReliefShort = formatTactileReliefShort(tactileReliefMode, bt);
  const foleyActive = !foleyState.muted && foleyState.preset !== "silent-focus";

  return (
    <>
      <button
        type="button"
        className="studio-drawing-ergonomics-chip [word-break:keep-all]"
        aria-pressed={foleyActive}
        data-studio-foley-preset={foleyState.preset}
        data-studio-aux-control="true"
        onClick={() => {
          const next = cycleLiveFoleyPreset();
          if (!next.muted && next.preset !== "silent-focus") {
            const foley = getStudioLiveStrokeFoleyController();
            foley.prewarmContextFromGesture();
            foley.triggerUiMicroFoley("tool-switch", { intensity01: next.preset === "lively-asmr" ? 0.95 : 0.72 });
          }
          onPushCue?.("", bt("필기음", "Sound"), formatFoleyPresetShort(next.preset, bt));
        }}
        data-tooltip={bt("필기음", "Drawing sound")}
        data-tooltip-description={bt("누를 때마다 차분함·생생함·무음으로 바뀌어요.", "Each press steps Quiet, Vivid, Muted.")}
      >
        {foleyState.preset === "silent-focus" ? (
          <VolumeX size={17} aria-hidden />
        ) : foleyState.preset === "lively-asmr" ? (
          <Volume2 size={17} aria-hidden />
        ) : (
          <Volume1 size={17} aria-hidden />
        )}
        <span>
          <span className="studio-drawing-ergonomics-compact-prefix">{`${bt("필기음", "Sound")} · `}</span>
          {foleyShort}
        </span>
      </button>

      <button
        type="button"
        className="studio-drawing-ergonomics-chip [word-break:keep-all]"
        aria-pressed={nibVfxMode !== "off"}
        data-studio-nib-vfx-mode={nibVfxMode}
        data-studio-aux-control="true"
        data-studio-compact-icon-chip="true"
        onClick={() => {
          const next = cycleLiveNibVfxMode();
          onPushCue?.("", bt("펜촉 효과", "Nib feel"), formatNibVfxModeShort(next, bt));
        }}
        data-tooltip={bt("펜촉 효과", "Nib feel")}
        data-tooltip-description={bt("누를 때마다 은은함·생생함·끔으로 바뀌어요.", "Each press steps Subtle, Vivid, Off.")}
      >
        <PenTool size={17} aria-hidden />
        <span>{`${bt("펜촉 효과", "Nib feel")} · ${nibVfxShort}`}</span>
      </button>

      <button
        type="button"
        className="studio-drawing-ergonomics-chip [word-break:keep-all]"
        aria-pressed={tactileReliefMode !== "off"}
        data-studio-tactile-relief-mode={tactileReliefMode}
        data-studio-aux-control="true"
        data-studio-compact-icon-chip="true"
        onClick={() => {
          const next = cycleStudioTactileReliefMode();
          clearStudioDynamicCoverageCommittedCache();
          onPushCue?.("", bt("실물 질감", "Tactile relief"), formatTactileReliefShort(next, bt));
        }}
        data-tooltip={bt("실물 질감", "Tactile")}
        data-tooltip-description={bt("누를 때마다 입체·강조·끔으로 바뀌어요.", "Each press steps Sculpted, Vivid, Off.")}
      >
        <Brush size={17} aria-hidden />
        <span>{`${bt("실물 질감", "Tactile")} · ${tactileReliefShort}`}</span>
      </button>

      <button
        type="button"
        className="studio-drawing-ergonomics-chip [word-break:keep-all]"
        aria-expanded={supergapHubOpen}
        aria-controls={STUDIO_SUPERGAP_RUNTIME_HUB_PANEL_ID}
        data-studio-supergap-hub-trigger="true"
        data-studio-aux-control="true"
        data-studio-compact-icon-chip="true"
        onClick={(event) => {
          const nextOpen = toggleStudioSupergapRuntimeHub(event.currentTarget);
          onPushCue?.(
            "",
            bt("엔진 상태", "Engine status"),
            nextOpen ? bt("열림", "Open") : bt("닫힘", "Closed"),
          );
        }}
        data-tooltip={bt("엔진 상태", "Engine status")}
        data-tooltip-description={bt("그리기 엔진 연결과 진단을 봐요.", "Shows drawing engine connection and diagnostics.")}
      >
        <Cpu size={17} aria-hidden />
        <span>{bt("엔진 상태", "Engine status")}</span>
      </button>

      {hidePressureChip ? null : (
        <button
          type="button"
          className="studio-drawing-ergonomics-chip [word-break:keep-all]"
          disabled={blocked}
          aria-pressed={pressureCurve !== "standard"}
          aria-describedby={blocked && blockedReason ? blockedReasonId : undefined}
          data-studio-disabled-reason={blocked && blockedReason ? blockedReason : undefined}
          data-studio-pressure-curve={pressureCurve}
          data-studio-aux-control="true"
          onClick={() => {
            const next = cycleStudioPressureCurvePreset();
            onPushCue?.("", bt("필압 감도", "Pressure feel"), formatPressureCurveShort(next, bt));
          }}
          data-tooltip={bt("필압 감도", "Pressure")}
          data-tooltip-description={blocked ? undefined : bt("누를 때마다 표준·가볍게·강하게로 바뀌어요.", "Each press steps Standard, Soft, Firm.")}
        >
          <Gauge size={17} aria-hidden />
          <span>{`${bt("필압 감도", "Pressure")} · ${pressureShort}`}</span>
        </button>
      )}
    </>
  );
}
