/**
 * Studio Wet Mix Panel
 * 혼색 브러시 컨트롤 — 켜면 메인 캔버스에서 선택된 이미지 위 드래그가 혼색 스트로크로 처리된다.
 * 현재 그리기 색을 칠하면서 지나간 자리의 바닥색을 붓에 머금어(묻힘율) 함께 섞어(혼색율) 얹는
 * CSP 색혼합 브러시 — 기존 스머지(밀기만)와 달리 새 안료를 얹을 수 있다.
 *
 * 이 패널 자신은 드래그도 픽셀 블렌드도 하지 않는 순수 컨트롤(무장 토글 + 크기·도포량·혼색율·
 * 묻힘율·경도 슬라이더)이다 — 실제 스트로크 수집·비동기 적용은 StudioPage 의
 * onStageDown/onStageMove/onStageUp/applyWetMixStroke 가 담당한다(문지르기·닷지/번과 동일하게
 * "패널은 상태만 보여주고 캔버스 제스처는 상위가 처리").
 *
 * 섞이는 색은 긋는 동안 그림의 제자리에 바로 보이고(`cuttoon-edit/studio-host-retouch-live`), 손을 떼면 보이던
 * 그대로 한 획으로 저장된다(실행 취소 1단계). 저장하는 동안에도 패널을 잠그지 않는다. 다음 획은 앞 획 위에 이어진다.
 *
 * 완전히 controlled — 내부 비즈니스 상태 없음(StudioSmudgePanel/StudioDodgeBurnPanel 과 동일
 * 관례). 문서가 잠기면 disabled 로 패널 전체를 잠근다.
 * 브러시 모양과 펜 필압만은 붓마다 기억하는 설정이라 각 칸이 저장소를 직접 읽고 쓴다.
 *
 * "섞는 방식"(RGB 평균·분광 물감·잠재 안료·빨노파 색상환)은 mixModel/onMixModelChange 를 넘기면 그 값을 쓰고,
 * 생략하면 `brush/studio-wet-mix-model` 의 탭 단위 선택을 직접 읽고 쓴다(호스트가 획을 보낼 때 같은 값을 읽는다).
 * 그 선택과 물감 질감 선택은 브라우저에 기억돼 다시 열어도 이어진다(`brush/studio-wet-mix-preference-storage`).
 *
 * 보이는 문구는 `brush/studio-wet-mix-panel-i18n`·`brush/studio-wet-mix-texture-i18n` 의 번역 키로 읽고, 키가 없으면 거기 적힌
 * 한국어 문구를 그대로 보여 준다. 도구 이름·요약은 `workspace/retouch-help` 의 값을 문구의 자리에 끼워 넣는다.
 */
import { Droplets } from "lucide-react";
import { useId, useRef, useState, useSyncExternalStore } from "react";

import {
  WET_MIX_HARDNESS_RANGE,
  WET_MIX_PICKUP_RANGE,
  WET_MIX_RADIUS_RANGE,
  WET_MIX_STRENGTH_RANGE,
  WET_MIX_WETNESS_RANGE,
} from "../brush/studio-wet-mix";
import {
  getStudioWetMixModelPreference,
  setStudioWetMixModelPreference,
  STUDIO_WET_MIX_MODELS,
  subscribeStudioWetMixModelPreference,
  type StudioWetMixModel,
} from "../brush/studio-wet-mix-model";
import { STUDIO_WET_MIX_PANEL_I18N_KO as PANEL_KO } from "../brush/studio-wet-mix-panel-i18n";
import {
  getStudioWetMixTexturePreference,
  setStudioWetMixTexturePreference,
  subscribeStudioWetMixTexturePreference,
} from "../brush/studio-wet-mix-texture";
import { STUDIO_WET_MIX_TEXTURE_I18N_KO as TEXTURE_KO } from "../brush/studio-wet-mix-texture-i18n";
import {
  getStudioRebelleEnvironment,
  setStudioRebelleEnvironment,
  subscribeStudioRebelleEnvironment,
  triggerStudioWetPaperDryPulse,
  triggerStudioWetPaperRewetPulse,
} from "../brush/studio-rebelle-physics-store";
import { RebelleGravityCompassSvg } from "../brush/StudioRebelleVisualWidgets";
import { useStudioInspectorRevealWhenActive } from "../inspector/inspector-focus-effect";
import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { studioRetouchToolHelp } from "./retouch-help";
import { retouchTips, type BrushInHand } from "./retouch-tip-choice";
import { StudioRetouchPressureControls } from "./StudioRetouchPressureControls";
import { StudioRetouchTipControls } from "./StudioRetouchTipControls";
import { StudioRetouchQuickGuide } from "../StudioRetouchQuickGuide";

import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";

export type StudioWetMixPanelProps = {
  /** 혼색 브러시가 무장(켜짐) 상태인지. */
  active: boolean;
  /** 브러시 반경(캔버스 표시 px, WET_MIX_RADIUS_RANGE). */
  radius: number;
  /** 도포량(%, WET_MIX_STRENGTH_RANGE) — 한 번 지날 때 얹히는 안료의 양. */
  strength: number;
  /** 혼색율(%, WET_MIX_WETNESS_RANGE) — 바닥색이 섞이는 비율(0=현재 색만). */
  wetness: number;
  /** 묻힘율(%, WET_MIX_PICKUP_RANGE) — 붓이 바닥색을 새로 머금는 속도. */
  pickup: number;
  /** 경도(0..1, WET_MIX_HARDNESS_RANGE) — 1=하드 엣지, 0=최대 페더. */
  hardness: number;
  /** 현재 그리기 색(CSS 색 문자열) — 어떤 안료가 섞이는지 스와치로 보여준다. */
  paintColor: string;
  /** 대상 없음/잠금 등 상위 게이트 — 모든 컨트롤을 비활성화한다. */
  disabled?: boolean;
  /** 그리기에서 고른 브러시. 넘기면 그 모양을 빌려 쓰는 "브러시 모양" 칸이 나온다. */
  drawingBrush?: BrushInHand;
  onToggleActive: () => void;
  onRadiusChange: (value: number) => void;
  onStrengthChange: (value: number) => void;
  onWetnessChange: (value: number) => void;
  onPickupChange: (value: number) => void;
  onHardnessChange: (value: number) => void;
  onOpenTutorial?: () => void;
  /** 섞는 방식. 생략하면 탭 단위 공유 선택(studio-wet-mix-model)을 쓴다. */
  mixModel?: StudioWetMixModel;
  onMixModelChange?: (value: StudioWetMixModel) => void;
};

type PanelTextKey = keyof typeof PANEL_KO;

function useWetMixModel(
  mixModel: StudioWetMixModel | undefined,
  onMixModelChange: ((value: StudioWetMixModel) => void) | undefined,
): readonly [StudioWetMixModel, (value: StudioWetMixModel) => void] {
  const shared = useSyncExternalStore(
    subscribeStudioWetMixModelPreference,
    getStudioWetMixModelPreference,
    getStudioWetMixModelPreference,
  );
  if (mixModel !== undefined) return [mixModel, onMixModelChange ?? (() => undefined)];
  return [shared, (value) => {
    setStudioWetMixModelPreference(value);
    onMixModelChange?.(value);
  }];
}

export function StudioWetMixPanel({
  active,
  radius,
  strength,
  wetness,
  pickup,
  hardness,
  paintColor,
  disabled = false,
  drawingBrush,
  onToggleActive,
  onRadiusChange,
  onStrengthChange,
  onWetnessChange,
  onPickupChange,
  onHardnessChange,
  onOpenTutorial,
  mixModel: mixModelProp,
  onMixModelChange,
}: StudioWetMixPanelProps): ReactElement {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  useStudioInspectorRevealWhenActive(active, panelRef);
  const modelLegendId = useId();
  const help = studioRetouchToolHelp("wet-mix");
  const [mixModel, changeMixModel] = useWetMixModel(mixModelProp, onMixModelChange);
  const t = useT();
  // 패널 문구 한 줄. 키가 등록되지 않았으면 같은 키의 한국어 문구를 쓰고, values 는 문구의 {자리}를 채운다.
  const text = (key: PanelTextKey, values?: Readonly<Record<string, string>>): string =>
    values ? t(key, values, PANEL_KO[key]) : t(key, PANEL_KO[key]);
  // 섞는 방식 칩의 짧은 이름과 설명(설명은 선택된 방식 아래 한 줄과 title 로 보여 준다).
  const modelLabel = (model: StudioWetMixModel): string => text(`studio.wetMix.model.${model}.label`);
  const modelDescription = (model: StudioWetMixModel): string => text(`studio.wetMix.model.${model}.description`);
  const texture = useSyncExternalStore(
    subscribeStudioWetMixTexturePreference,
    getStudioWetMixTexturePreference,
    getStudioWetMixTexturePreference,
  );
  const rebelleEnv = useSyncExternalStore(
    subscribeStudioRebelleEnvironment,
    getStudioRebelleEnvironment,
    getStudioRebelleEnvironment,
  );
  // 빌려 온 브러시 모양은 제 가장자리로 그린다. 그동안 가장자리 단단함은 값을 지닌 채 쉰다.
  const readTip = () => retouchTips.get("wet-mix");
  const { shaped } = useSyncExternalStore(retouchTips.subscribe, readTip, readTip);
  const [tiltOpen, setTiltOpen] = useState(false);

  return (
    <section
      ref={panelRef}
      className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5"
      aria-labelledby={titleId}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3
            id={titleId}
            aria-label={`${help.actionName} · ${help.technicalName}`}
            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold tracking-tight text-fg-2"
          >
            <Droplets size={12} aria-hidden />
            {help.actionName}
            <span className="text-xs font-medium text-fg-3">{help.technicalName}</span>
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3 text-pretty">
            {help.summary}
          </p>
        </div>
        <span className="flex shrink-0 items-center gap-1.5">
          <span
            role="img"
            aria-label={text("studio.wetMix.paintSwatchLabel")}
            title={text("studio.wetMix.paintSwatchHint")}
            data-testid="wet-mix-paint-swatch"
            className="size-3.5 shrink-0 rounded-md border border-line/50 shadow-[inset_0_1px_0_oklch(0.97_0.01_85/0.25),0_1px_2px_oklch(0.1_0.01_70/0.25)] ring-1 ring-scrim/10"
            style={{ backgroundColor: paintColor }}
          />
        </span>
      </div>

      <StudioToggleChip
        active={active}
        disabled={disabled}
        onClick={onToggleActive}
        aria-label={text(active ? "studio.wetMix.toggleOffLabel" : "studio.wetMix.toggleOnLabel", { name: help.actionName })}
        title={text("studio.wetMix.toggleHint", { summary: help.summary })}
      >
        <span className="inline-flex items-center gap-1">
          <Droplets className="size-3" aria-hidden />
          {text(active ? "studio.wetMix.stop" : "studio.wetMix.start")}
        </span>
      </StudioToggleChip>

      <StudioSliderRow
        label={text("studio.wetMix.radius")}
        min={WET_MIX_RADIUS_RANGE.min}
        max={WET_MIX_RADIUS_RANGE.max}
        step={WET_MIX_RADIUS_RANGE.step}
        value={radius}
        disabled={disabled}
        onChange={onRadiusChange}
        readout={`${radius}px`}
      />

      <StudioSliderRow
        label={text("studio.wetMix.strength")}
        min={WET_MIX_STRENGTH_RANGE.min}
        max={WET_MIX_STRENGTH_RANGE.max}
        step={WET_MIX_STRENGTH_RANGE.step}
        value={strength}
        disabled={disabled}
        onChange={onStrengthChange}
        readout={`${strength}%`}
      />

      <StudioSliderRow
        label={text("studio.wetMix.wetness")}
        min={WET_MIX_WETNESS_RANGE.min}
        max={WET_MIX_WETNESS_RANGE.max}
        step={WET_MIX_WETNESS_RANGE.step}
        value={wetness}
        disabled={disabled}
        onChange={onWetnessChange}
        readout={`${wetness}%`}
      />

      <StudioSliderRow
        label={text("studio.wetMix.pickup")}
        min={WET_MIX_PICKUP_RANGE.min}
        max={WET_MIX_PICKUP_RANGE.max}
        step={WET_MIX_PICKUP_RANGE.step}
        value={pickup}
        disabled={disabled}
        onChange={onPickupChange}
        readout={`${pickup}%`}
      />

      <StudioSliderRow
        label={text("studio.wetMix.hardness")}
        min={WET_MIX_HARDNESS_RANGE.min}
        max={WET_MIX_HARDNESS_RANGE.max}
        step={WET_MIX_HARDNESS_RANGE.step}
        value={hardness}
        disabled={disabled || shaped}
        onChange={onHardnessChange}
        readout={`${Math.round(hardness * 100)}%`}
      />
      <p className="text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
        {text("studio.wetMix.blendHint")}
      </p>

      {drawingBrush ? <StudioRetouchTipControls tool="wet-mix" drawingBrush={drawingBrush} hardness={hardness} disabled={disabled} /> : null}

      <StudioRetouchPressureControls tool="wet-mix" disabled={disabled} />

      {/* Procreate Wet Mix › Dilution·Charge·Grade·Blur·Blur Jitter·Wetness Jitter: 탭 단위 선택이라 호스트가 획을 보낼 때 읽는다. */}
      {(["dilution", "charge", "grade", "blur", "blurJitter", "wetnessJitter"] as const).map((key) => (
        <StudioSliderRow
          key={key}
          label={t(`studio.wetMixTexture.${key}`, TEXTURE_KO[`studio.wetMixTexture.${key}`])}
          min={0}
          max={100}
          step={1}
          value={Math.round(texture[key] * 100)}
          disabled={disabled}
          onChange={(value) => setStudioWetMixTexturePreference({ [key]: value / 100 })}
          readout={`${Math.round(texture[key] * 100)}%`}
        />
      ))}

      <div role="group" aria-labelledby={modelLegendId} className="space-y-1" data-testid="wet-mix-model-group">
        <p id={modelLegendId} className="text-xs text-fg-2">{text("studio.wetMix.modelHeading")}</p>
        <div className="flex flex-wrap gap-1">
          {STUDIO_WET_MIX_MODELS.map((model) => (
            <StudioToggleChip
              key={model}
              active={mixModel === model}
              disabled={disabled}
              onClick={() => changeMixModel(model)}
              aria-label={text("studio.wetMix.modelChipLabel", { label: modelLabel(model) })}
              title={modelDescription(model)}
            >
              {modelLabel(model)}
            </StudioToggleChip>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-fg-3 text-pretty" data-testid="wet-mix-model-description">
          {modelDescription(mixModel)}
        </p>
      </div>

      <StudioRetouchQuickGuide
        toolId="wet-mix"
        active={active}
        disabled={disabled}
        onOpenTutorial={onOpenTutorial}
      />

      <details
        open={tiltOpen}
        onToggle={(event) => setTiltOpen(event.currentTarget.open)}
        data-testid="wet-mix-gravity-tilt-section"
        className="rounded-xl border border-line/70 bg-panel/50 p-2.5 space-y-2"
      >
        <summary className="flex min-h-10 cursor-pointer items-center justify-between text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>{text("studio.wetMix.paperEnvironment.title")}</span>
          <span className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-3">
            {rebelleEnv.tiltXDeg === 0 && rebelleEnv.tiltYDeg === 0
              ? text(
                  rebelleEnv.dryingMode === "dry"
                    ? "studio.wetMix.paperEnvironment.statusDry"
                    : rebelleEnv.dryingMode === "rewet"
                      ? "studio.wetMix.paperEnvironment.statusRewet"
                      : "studio.wetMix.paperEnvironment.statusLevel",
                )
              : `${rebelleEnv.tiltXDeg}°/${rebelleEnv.tiltYDeg}°`}
          </span>
        </summary>
        {tiltOpen ? (
          <div className="space-y-2 pt-1">
            <p data-testid="wet-mix-paper-environment-hint" className="text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
              {text("studio.wetMix.paperEnvironment.nextStrokeHint")}
            </p>
            <RebelleGravityCompassSvg tiltXDeg={rebelleEnv.tiltXDeg} tiltYDeg={rebelleEnv.tiltYDeg} />
            <StudioSliderRow
              label={text("studio.wetMix.paperEnvironment.tiltX")}
              min={-60}
              max={60}
              step={1}
              value={rebelleEnv.tiltXDeg}
              disabled={disabled}
              onChange={(value) => setStudioRebelleEnvironment({ tiltXDeg: value })}
              readout={`${rebelleEnv.tiltXDeg}°`}
            />
            <StudioSliderRow
              label={text("studio.wetMix.paperEnvironment.tiltY")}
              min={-60}
              max={60}
              step={1}
              value={rebelleEnv.tiltYDeg}
              disabled={disabled}
              onChange={(value) => setStudioRebelleEnvironment({ tiltYDeg: value })}
              readout={`${rebelleEnv.tiltYDeg}°`}
            />
            <div className="flex flex-wrap gap-1.5">
              <StudioToggleChip
                active={rebelleEnv.dryingMode === "dry"}
                disabled={disabled}
                onClick={() => (rebelleEnv.dryingMode === "dry" ? setStudioRebelleEnvironment({ dryingMode: "auto" }) : triggerStudioWetPaperDryPulse())}
                aria-label={text("studio.wetMix.paperEnvironment.dryLabel")}
              >
                {text("studio.wetMix.paperEnvironment.dry")}
              </StudioToggleChip>
              <StudioToggleChip
                active={rebelleEnv.dryingMode === "rewet"}
                disabled={disabled}
                onClick={() => (rebelleEnv.dryingMode === "rewet" ? setStudioRebelleEnvironment({ dryingMode: "auto" }) : triggerStudioWetPaperRewetPulse())}
                aria-label={text("studio.wetMix.paperEnvironment.rewetLabel")}
              >
                {text("studio.wetMix.paperEnvironment.rewet")}
              </StudioToggleChip>
              <StudioToggleChip
                active={rebelleEnv.tiltXDeg === 0 && rebelleEnv.tiltYDeg === 0 && rebelleEnv.dryingMode === "auto"}
                disabled={disabled}
                onClick={() => setStudioRebelleEnvironment({ tiltXDeg: 0, tiltYDeg: 0, dryingMode: "auto" })}
                aria-label={text("studio.wetMix.paperEnvironment.resetLabel")}
              >
                {text("studio.wetMix.paperEnvironment.reset")}
              </StudioToggleChip>
            </div>
          </div>
        ) : null}
      </details>
    </section>
  );
}
