import { ChevronDown, Cpu } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  getStudioTactileReliefMode,
  hydrateInteractiveStudioTactileReliefMode,
  setStudioTactileReliefMode,
  subscribeStudioTactileReliefMode,
} from "../brush/studio-tactile-physical-relief-runtime";
import {
  getStudioRebelleEnvironment,
  setStudioRebelleEnvironment,
  subscribeStudioRebelleEnvironment,
  type StudioMetallicFoilId,
} from "../brush/studio-rebelle-physics-store";
import { RebelleLightAnglePreviewSvg } from "../brush/StudioRebelleVisualWidgets";
import type { StudioTactileReliefMode } from "../brush/studio-tactile-physical-relief-runtime";
import type { PressureCurvePresetId } from "../drawing/studio-pressure-curve-and-colordrop";
import {
  isStudioSupergapRuntimeHubOpen,
  STUDIO_SUPERGAP_RUNTIME_HUB_PANEL_ID,
  subscribeStudioSupergapRuntimeHubOpen,
  toggleStudioSupergapRuntimeHub,
} from "../runtime-leaves/studio-capability-runtime-hub-lazy-bridge";
import { clearStudioDynamicCoverageCommittedCache } from "../studio-dynamic-brush-coverage-renderer";
import { StudioDrawingOptionGlyph } from "./StudioDrawingOptionGlyph";
import type { StudioDrawingErgonomicsSymmetryType } from "./studio-drawing-ergonomics-presets";
import {
  getLiveFoleyState,
  getStudioLiveStrokeFoleyController,
  setLiveFoleyPreset,
  subscribeLiveFoleyState,
} from "./studio-live-stroke-foley-bridge";
import type { StudioFoleyPresetId } from "./studio-live-stroke-foley-bridge";
import { getLiveNibVfxMode, setLiveNibVfxMode, subscribeLiveNibVfxMode } from "./studio-live-nib-vfx-bridge";
import type { NibTactileVfxMode } from "./studio-live-nib-vfx-bridge";

import "./StudioDrawingOptionSegments.css";

interface StudioOptionSegment<T extends string> {
  readonly value: T;
  readonly label: string;
}

/**
 * 누를 때마다 값이 돌던 조작을 값이 모두 보이는 분절 단추로 바꾼다(APG 라디오 그룹).
 * Tab은 그룹 하나에 한 번 머물고, 방향키·Home·End로 옮기면서 바로 고른다.
 */
function StudioOptionSegmentGroup<T extends string>({
  id,
  label,
  value,
  segments,
  onChange,
  disabled = false,
  describedBy,
  addon,
}: {
  readonly id: string;
  readonly label: string;
  /** 이름 칸 아래 작은 그림(광원 방향·박 색). 접근 이름에는 넣지 않는다. */
  readonly addon?: ReactNode;
  readonly value: T;
  readonly segments: readonly StudioOptionSegment<T>[];
  readonly onChange: (next: T) => void;
  readonly disabled?: boolean;
  readonly describedBy?: string;
}) {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(0, segments.findIndex((segment) => segment.value === value));
  const choose = (index: number) => {
    const next = segments[(index + segments.length) % segments.length];
    if (!next) return;
    refs.current[(index + segments.length) % segments.length]?.focus({ preventScroll: true });
    if (next.value !== value) onChange(next.value);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) choose(index + step);
    else if (event.key === "Home") choose(0);
    else if (event.key === "End") choose(segments.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="studio-drawing-option-segments" data-studio-option-segments={id}>
      <div className="studio-drawing-option-segments-head">
        <span id={labelId} className="studio-drawing-option-segments-label">{label}</span>
        {addon ? <span aria-hidden="true" className="studio-drawing-option-segments-addon">{addon}</span> : null}
      </div>
      <div role="radiogroup" aria-labelledby={labelId} aria-describedby={describedBy} aria-disabled={disabled || undefined} className="studio-drawing-option-segments-row">
        {segments.map((segment, index) => {
          const checked = index === selectedIndex;
          return (
            <button
              key={segment.value}
              ref={(node) => { refs.current[index] = node; }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              disabled={disabled}
              data-studio-option-segment={segment.value}
              title={segment.label}
              className="studio-drawing-option-segment"
              onClick={() => { if (!checked) onChange(segment.value); }}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              <StudioDrawingOptionGlyph group={id} value={segment.value} />
              <span className="sr-only">{segment.label}</span>
            </button>
          );
        })}
      </div>
      {/* 보이는 글자는 지금 고른 값 하나. 값 자체는 라디오가 읽으므로 두 번 낭독하지 않는다. */}
      <span aria-hidden="true" className="studio-drawing-option-segments-value" data-studio-option-value={id}>{segments[selectedIndex]?.label}</span>
    </div>
  );
}

const FOLEY_ORDER: readonly StudioFoleyPresetId[] = ["silent-focus", "quiet-atelier", "lively-asmr"];

/** `옵션` 팝오버 안의 값 고르기: 손떨림 보정·필압·대칭(세션 값)과 필기음·펜촉 효과·실물 질감(전역 상태). */
export function StudioDrawingOptionSegments({
  blocked,
  blockedReasonId,
  stabilizer,
  onStabilizer,
  pressurePreset,
  onPressurePreset,
  symmetry,
  onSymmetry,
  onPushCue,
  drawMode = "pen",
  moreActiveCount,
  children,
}: {
  readonly blocked: boolean;
  readonly blockedReasonId?: string;
  readonly stabilizer: number;
  readonly onStabilizer: (next: number) => void;
  readonly pressurePreset: PressureCurvePresetId;
  readonly onPressurePreset: (next: PressureCurvePresetId) => void;
  readonly symmetry?: string;
  readonly onSymmetry?: (next: StudioDrawingErgonomicsSymmetryType) => void;
  readonly onPushCue?: (keycap: string, label: string, value?: string) => void;
  /** 손에 든 도구. 그 도구에 해당하는 줄을 위에 둔다(지우개는 필기음·펜촉 효과를 아래로). */
  readonly drawMode?: string;
  /** 접힌 `더보기` 안에서 켜져 있는 개수. */
  readonly moreActiveCount: number;
  /** `더보기` 안에 함께 접어 두는 도우미 켬/끔. */
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const [foley, setFoley] = useState<StudioFoleyPresetId>(() => getLiveFoleyState().preset);
  const [nib, setNib] = useState<NibTactileVfxMode>(() => getLiveNibVfxMode());
  const [tactile, setTactile] = useState<StudioTactileReliefMode>(() => getStudioTactileReliefMode());
  useEffect(() => {
    setTactile(hydrateInteractiveStudioTactileReliefMode());
    const stops = [
      subscribeLiveFoleyState((state) => setFoley(state.preset)),
      subscribeLiveNibVfxMode(setNib),
      subscribeStudioTactileReliefMode(setTactile),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
  const describedBy = blocked ? blockedReasonId : undefined;
  const symmetryValue: StudioDrawingErgonomicsSymmetryType = !symmetry || symmetry === "off" ? "none" : (symmetry as StudioDrawingErgonomicsSymmetryType);
  const foleySegments: readonly StudioOptionSegment<StudioFoleyPresetId>[] = FOLEY_ORDER.map((value) => ({
    value,
    label: value === "silent-focus" ? bt("무음", "Muted") : value === "lively-asmr" ? bt("생생함", "Vivid") : bt("차분함", "Quiet"),
  }));
  const feelRows = (
    <>
      <StudioOptionSegmentGroup<StudioFoleyPresetId>
        id="foley"
        label={bt("필기음", "Sound")}
        value={foley}
        segments={foleySegments}
        onChange={(next) => {
          const state = setLiveFoleyPreset(next);
          if (!state.muted && next !== "silent-focus") {
            const controller = getStudioLiveStrokeFoleyController();
            controller.prewarmContextFromGesture();
            controller.triggerUiMicroFoley("tool-switch", { intensity01: next === "lively-asmr" ? 0.95 : 0.72 });
          }
          onPushCue?.("F", bt("필기음", "Sound"), foleySegments.find((segment) => segment.value === next)?.label);
        }}
      />
      <StudioOptionSegmentGroup<NibTactileVfxMode>
        id="nib-vfx"
        label={bt("펜촉 효과", "Nib feel")}
        value={nib}
        segments={[
          { value: "off", label: bt("끔", "Off") },
          { value: "subtle", label: bt("은은함", "Subtle") },
          { value: "vivid", label: bt("생생함", "Vivid") },
        ]}
        onChange={(next) => { setLiveNibVfxMode(next); }}
      />
    </>
  );
  return (
    <div className="studio-drawing-option-segments-stack" data-studio-option-segments-stack="true" data-studio-option-tool={drawMode}>
      <StudioOptionSegmentGroup
        id="stabilizer"
        label={bt("손떨림 보정", "Stabilizer")}
        value={String(Math.max(0, Math.min(3, Math.round(stabilizer))))}
        segments={[
          { value: "0", label: bt("끔", "Off") },
          { value: "1", label: bt("약함", "Low") },
          { value: "2", label: bt("표준", "Std") },
          { value: "3", label: bt("강함", "High") },
        ]}
        onChange={(next) => onStabilizer(Number(next))}
        disabled={blocked}
        describedBy={describedBy}
      />
      <StudioOptionSegmentGroup<PressureCurvePresetId>
        id="pressure"
        label={bt("필압", "Pressure")}
        value={pressurePreset}
        segments={[
          { value: "linear", label: bt("표준", "Linear") },
          { value: "soft-ink", label: bt("부드러움", "Soft") },
          { value: "firm-gpen", label: bt("단단함", "Firm") },
          { value: "expressive-brush", label: bt("강약", "Expressive") },
        ]}
        onChange={onPressurePreset}
        disabled={blocked}
        describedBy={describedBy}
      />
      {onSymmetry ? <StudioOptionSegmentGroup<StudioDrawingErgonomicsSymmetryType>
        id="symmetry"
        label={bt("대칭", "Symmetry")}
        value={symmetryValue}
        segments={[
          { value: "none", label: bt("끔", "Off") },
          { value: "vertical", label: bt("좌우", "Left/right") },
          { value: "horizontal", label: bt("상하", "Up/down") },
          { value: "radial", label: bt("방사", "Radial") },
          { value: "kaleidoscope", label: bt("만화경", "Kaleidoscope") },
          { value: "silk", label: bt("실크", "Silk") },
        ]}
        onChange={onSymmetry}
      /> : null}
      <details className="studio-drawing-option-material studio-drawing-option-more" data-studio-option-more="true">
        <summary aria-label={moreActiveCount > 0 ? bt(`더보기 · ${moreActiveCount}개 켜짐`, `More · ${moreActiveCount} on`) : bt("더보기", "More")}>
          <span>{bt("더보기", "More")}</span>
          {moreActiveCount > 0 ? <span className="studio-drawing-option-material-count" data-studio-option-more-count={moreActiveCount}>{moreActiveCount}</span> : null}
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="studio-drawing-option-material-chevron" />
        </summary>
        <div className="studio-drawing-option-material-body">
          {drawMode === "eraser" ? null : feelRows}
          <StudioDrawingMaterialFold tactileRow={(
            <StudioOptionSegmentGroup<StudioTactileReliefMode>
              id="tactile"
              label={bt("실물 질감", "Tactile")}
              value={tactile}
              segments={[
                { value: "off", label: bt("끔", "Off") },
                { value: "sculpted", label: bt("입체", "Sculpted") },
                { value: "vivid", label: bt("강조", "Vivid") },
              ]}
              onChange={(next) => {
                setStudioTactileReliefMode(next);
                clearStudioDynamicCoverageCommittedCache();
              }}
            />
          )} tactileOn={tactile !== "off"} />
          {drawMode === "eraser" ? feelRows : null}
          {children ? <div className="studio-drawing-option-more-tools">{children}</div> : null}
        </div>
      </details>
    </div>
  );
}

type LightAnglePresetId = "top-left" | "top" | "top-right" | "rim";
const LIGHT_PRESET_ANGLES: Readonly<Record<LightAnglePresetId, { az: number; el: number }>> = {
  "top-left": { az: -137, el: 35 },
  top: { az: -90, el: 48 },
  "top-right": { az: -45, el: 35 },
  rim: { az: 60, el: 22 },
};

/** 박 종류별 작은 색 견본(이름 칸 아래). 저장소 의미 토큰만 쓴다. */
const FOIL_SWATCH_CLASS: Readonly<Record<StudioMetallicFoilId, string>> = {
  none: "border-line bg-panel",
  gold: "border-warn bg-warn",
  silver: "border-line-strong bg-fg-3",
  emerald: "border-good bg-good",
  "rose-gold": "border-bad bg-bad",
};

/**
 * 재질·광원(실물 질감·실물 광원·메탈릭 박)은 접힘 하나로 모은다. 닫힌 머리에 켜진 개수를 보이고,
 * 펼치면 다른 줄과 같은 이름 | 값 두 칸 격자로 그린다. 값과 동작은 그대로다.
 */
function StudioDrawingMaterialFold({ tactileRow, tactileOn }: { readonly tactileRow: ReactNode; readonly tactileOn: boolean }) {
  const bt = useBilingual("studio.drawingClarity");
  const [rebelleEnv, setRebelleEnv] = useState(() => getStudioRebelleEnvironment());
  useEffect(() => subscribeStudioRebelleEnvironment(() => setRebelleEnv(getStudioRebelleEnvironment())), []);
  const currentPreset: LightAnglePresetId =
    Math.abs(rebelleEnv.lightAzimuthDeg - -90) < 20 ? "top"
      : Math.abs(rebelleEnv.lightAzimuthDeg - -45) < 25 ? "top-right"
        : rebelleEnv.lightAzimuthDeg > 0 ? "rim"
          : "top-left";
  const activeCount = (tactileOn ? 1 : 0) + (rebelleEnv.metallicPigment !== "none" ? 1 : 0);
  return (
    <details className="studio-drawing-option-material" data-studio-option-material="true">
      <summary aria-label={activeCount > 0 ? bt(`재질 · ${activeCount}개 켜짐`, `Material · ${activeCount} on`) : bt("재질", "Material")}>
        <span>{bt("재질", "Material")}</span>
        {activeCount > 0 ? <span className="studio-drawing-option-material-count" data-studio-option-material-count={activeCount}>{activeCount}</span> : null}
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="studio-drawing-option-material-chevron" />
      </summary>
      <div className="studio-drawing-option-material-body">
        {tactileRow}
        <StudioOptionSegmentGroup<LightAnglePresetId>
          id="light-angle"
          label={bt("실물 광원", "Light")}
          addon={<RebelleLightAnglePreviewSvg azimuthDeg={rebelleEnv.lightAzimuthDeg} elevationDeg={rebelleEnv.lightElevationDeg} />}
          value={currentPreset}
          segments={[
            { value: "top-left", label: bt("좌상", "Left") },
            { value: "top", label: bt("상단", "Top") },
            { value: "top-right", label: bt("우상", "Right") },
            { value: "rim", label: bt("역광", "Rim") },
          ]}
          onChange={(preset) => {
            const { az, el } = LIGHT_PRESET_ANGLES[preset];
            setStudioRebelleEnvironment({ lightAzimuthDeg: az, lightElevationDeg: el });
            clearStudioDynamicCoverageCommittedCache();
          }}
        />
        <StudioOptionSegmentGroup<StudioMetallicFoilId>
          id="metallic-pigment"
          label={bt("메탈릭 박", "Foil")}
          addon={<span className={`studio-drawing-option-foil-swatch ${FOIL_SWATCH_CLASS[rebelleEnv.metallicPigment]}`} data-foil-id={rebelleEnv.metallicPigment} />}
          value={rebelleEnv.metallicPigment}
          segments={[
            { value: "none", label: bt("끔", "Off") },
            { value: "gold", label: bt("금박", "Gold") },
            { value: "silver", label: bt("은박", "Silver") },
            { value: "emerald", label: bt("에메랄드", "Emerald") },
            { value: "rose-gold", label: bt("로즈골드", "Rose") },
          ]}
          onChange={(next) => {
            setStudioRebelleEnvironment({ metallicPigment: next });
            clearStudioDynamicCoverageCommittedCache();
          }}
        />
      </div>
    </details>
  );
}

/** 엔진 연결 상태 열기. 켬/끔 순환이 아닌 패널 열기라 칩 그대로 둔다. */
export function StudioDrawingEngineStatusChip() {
  const bt = useBilingual("studio.drawingClarity");
  const [open, setOpen] = useState(() => isStudioSupergapRuntimeHubOpen());
  useEffect(() => subscribeStudioSupergapRuntimeHubOpen(setOpen), []);
  return (
    <button
      type="button"
      className="studio-drawing-ergonomics-chip"
      aria-expanded={open}
      aria-controls={STUDIO_SUPERGAP_RUNTIME_HUB_PANEL_ID}
      data-studio-supergap-hub-trigger="true"
      data-studio-aux-control="true"
      data-tooltip={bt("엔진 상태", "Engine status")}
      data-tooltip-description={bt("그리기 엔진 연결과 진단을 봐요.", "Shows drawing engine connection and diagnostics.")}
      onClick={(event) => { toggleStudioSupergapRuntimeHub(event.currentTarget); }}
    >
      <Cpu size={17} strokeWidth={1.75} aria-hidden />
      <span>{bt("엔진 상태", "Engine status")}</span>
    </button>
  );
}
