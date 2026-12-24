/**
 * Studio Smudge Panel
 * 문지르기 브러시 컨트롤 — 켜면 메인 캔버스에서 선택된 이미지 위 드래그가 문지르기 스트로크로
 * 처리된다. 이 패널 자신은 드래그도 픽셀 블렌드도 하지 않는 순수 컨트롤(무장 토글 + 브러시
 * 크기·강도·가장자리 단단함 슬라이더 + 색 섞기 칩 + 브러시 모양 + 펜 필압)이다 — 실제 스트로크 수집·비동기 블렌드 적용은 StudioPage 의
 * onStageDown/onStageMove/onStageUp/applySmudgeStroke 가 담당한다(크롭·마술봉과 동일하게
 * "패널은 상태만 보여주고 캔버스 제스처는 상위가 처리").
 *
 * 긋는 동안 문질러지는 모습은 `cuttoon-edit/studio-host-retouch-live` 가 문서에 바로 보여 주고, 떼면 보이던 그대로 한 번에
 * 저장한다(획 1회 = 실행 취소 1단계).
 *
 * "색 섞기"(기본·물감)와 "가장자리 단단함"은 props 가 아니라 `brush/studio-smudge-mix-settings` 의 탭 단위 설정을 직접
 * 읽고 쓴다(호스트가 획을 보낼 때 같은 값을 읽고, 브라우저에 기억돼 다시 열어도 이어진다). 이 둘의 문구는
 * `brush/studio-smudge-mix-i18n` 의 번역 키로 읽고, 키가 없으면 거기 적힌 한국어 문구를 그대로 보여 준다.
 */
import { Blend } from "lucide-react";
import { useId, useRef, useState, useSyncExternalStore } from "react";

import {
  DEFAULT_STUDIO_BLEND_REFER_OPTIONS,
  normalizeStudioBlendReferOptions,
  type StudioBlendBrushSubMode,
  type StudioBlendReferLayerOptions,
} from "../brush/studio-blend-refer-layer";
import { STUDIO_SMUDGE_MIX_I18N_KO as MIX_KO } from "../brush/studio-smudge-mix-i18n";
import {
  getStudioSmudgeMixSettings,
  setStudioSmudgeMixSettings,
  STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE,
  STUDIO_SMUDGE_MIX_MODELS,
  subscribeStudioSmudgeMixSettings,
} from "../brush/studio-smudge-mix-settings";
import { useStudioInspectorRevealWhenActive } from "../inspector/inspector-focus-effect";
import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { studioRetouchToolHelp } from "./retouch-help";
import { retouchTips, type BrushInHand } from "./retouch-tip-choice";
import { SMUDGE_RADIUS_RANGE, SMUDGE_STRENGTH_RANGE } from "./smudge";
import { StudioRetouchPressureControls } from "./StudioRetouchPressureControls";
import { StudioRetouchTipControls } from "./StudioRetouchTipControls";
import { StudioRetouchQuickGuide } from "../StudioRetouchQuickGuide";

import type { ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";

export type StudioSmudgePanelProps = {
  /** 문지르기 브러시가 무장(켜짐) 상태인지. */
  active: boolean;
  /** 브러시 반경(캔버스 표시 px, SMUDGE_RADIUS_RANGE). */
  radius: number;
  /** 문지름 강도(%, SMUDGE_STRENGTH_RANGE). */
  strength: number;
  /** 문서 잠금 등 상위 게이트 — 제공되면 패널 전체를 잠그고 복구 안내를 표시한다. */
  disabled?: boolean;
  /** 그리기에서 고른 브러시. 넘기면 그 모양을 빌려 쓰는 "브러시 모양" 칸이 나온다. */
  drawingBrush?: BrushInHand;
  onToggleActive: () => void;
  onRadiusChange: (value: number) => void;
  onStrengthChange: (value: number) => void;
  onOpenTutorial?: () => void;
  /** 선택적 CSP 5.1.5 색 섞기 서브모드(문지르기/흐리기/선명화) 및 타 레이어 참조 설정. */
  blendOptions?: Partial<StudioBlendReferLayerOptions> | null;
  onBlendOptionsChange?: (next: StudioBlendReferLayerOptions) => void;
};

export function StudioSmudgePanel({
  active,
  radius,
  strength,
  disabled = false,
  drawingBrush,
  onToggleActive,
  onRadiusChange,
  onStrengthChange,
  onOpenTutorial,
  blendOptions,
  onBlendOptionsChange,
}: StudioSmudgePanelProps): ReactElement {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  useStudioInspectorRevealWhenActive(active, panelRef);
  const mixLegendId = useId();
  const help = studioRetouchToolHelp("smudge");
  const t = useT();
  const mixSettings = useSyncExternalStore(
    subscribeStudioSmudgeMixSettings,
    getStudioSmudgeMixSettings,
    getStudioSmudgeMixSettings,
  );
  // 빌려 온 브러시 모양은 제 가장자리로 그린다. 그동안 가장자리 단단함은 값을 지닌 채 쉰다.
  const readTip = () => retouchTips.get("smudge");
  const { shaped } = useSyncExternalStore(retouchTips.subscribe, readTip, readTip);
  // 색 섞기·가장자리 단단함 문구 한 줄. 키가 등록되지 않았으면 같은 키의 한국어 문구를 쓰고, values 는 문구의 {자리}를 채운다.
  const mixText = (key: keyof typeof MIX_KO, values?: Readonly<Record<string, string>>): string =>
    values ? t(key, values, MIX_KO[key]) : t(key, MIX_KO[key]);
  const [fallbackBlend, setFallbackBlend] = useState<StudioBlendReferLayerOptions>(
    DEFAULT_STUDIO_BLEND_REFER_OPTIONS,
  );
  const resolvedBlend = normalizeStudioBlendReferOptions(
    blendOptions ?? fallbackBlend,
  );
  const commitBlendOptions = (next: StudioBlendReferLayerOptions): void => {
    if (blendOptions === undefined) {
      setFallbackBlend(next);
    }
    onBlendOptionsChange?.(next);
  };

  return (
    <section
      ref={panelRef}
      className="mt-2.5 space-y-2 rounded-xl border border-line bg-card/45 p-2.5"
      aria-labelledby={titleId}
    >
      <div className="min-w-0">
        <h3
          id={titleId}
          aria-label={`${help.actionName} · ${help.technicalName}`}
          className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-semibold tracking-tight text-fg-2"
        >
          <Blend size={12} aria-hidden />
          {help.actionName}
          <span className="text-xs font-medium text-fg-3">{help.technicalName}</span>
        </h3>
        <p className="mt-0.5 text-xs leading-relaxed text-fg-3 text-pretty">
          {help.summary}
        </p>
      </div>

      <StudioToggleChip
        active={active}
        disabled={disabled}
        onClick={onToggleActive}
        aria-label={`${help.actionName} ${active ? "끄기" : "켜기"}`}
        title={`${help.summary} 긋는 동안 바로 보이고, 손을 떼면 한 획으로 저장돼요.`}
      >
        <span className="inline-flex items-center gap-1">
          <Blend className="size-3" aria-hidden />
          {active ? "색 밀기 끝내기" : "색 밀기 시작"}
        </span>
      </StudioToggleChip>

      <StudioSliderRow
        label="브러시 크기"
        min={SMUDGE_RADIUS_RANGE.min}
        max={SMUDGE_RADIUS_RANGE.max}
        step={SMUDGE_RADIUS_RANGE.step}
        value={radius}
        disabled={disabled}
        onChange={onRadiusChange}
        readout={`${radius}px`}
      />

      <StudioSliderRow
        label="밀기 강도"
        min={SMUDGE_STRENGTH_RANGE.min}
        max={SMUDGE_STRENGTH_RANGE.max}
        step={SMUDGE_STRENGTH_RANGE.step}
        value={strength}
        disabled={disabled}
        onChange={onStrengthChange}
        readout={`${strength}%`}
      />

      <StudioSliderRow
        label={mixText("studio.smudgeMix.hardness")}
        min={STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE.min}
        max={STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE.max}
        step={STUDIO_SMUDGE_HARDNESS_PERCENT_RANGE.step}
        value={mixSettings.hardnessPercent}
        disabled={disabled || shaped}
        onChange={(value) => setStudioSmudgeMixSettings({ hardnessPercent: value })}
        readout={`${mixSettings.hardnessPercent}%`}
      />

      {drawingBrush ? <StudioRetouchTipControls tool="smudge" drawingBrush={drawingBrush} hardness={mixSettings.hardnessPercent / 100} disabled={disabled} /> : null}

      <StudioRetouchPressureControls tool="smudge" disabled={disabled} />

      <div role="group" aria-labelledby={mixLegendId} className="space-y-1" data-testid="smudge-mix-model-group">
        <p id={mixLegendId} className="text-xs text-fg-2">{mixText("studio.smudgeMix.heading")}</p>
        <div className="flex flex-wrap gap-1">
          {STUDIO_SMUDGE_MIX_MODELS.map((model) => (
            <StudioToggleChip
              key={model}
              active={mixSettings.mixModel === model}
              disabled={disabled}
              onClick={() => setStudioSmudgeMixSettings({ mixModel: model })}
              aria-label={mixText("studio.smudgeMix.chipLabel", {
                label: mixText(`studio.smudgeMix.model.${model}.label`),
              })}
              title={mixText(`studio.smudgeMix.model.${model}.description`)}
            >
              {mixText(`studio.smudgeMix.model.${model}.label`)}
            </StudioToggleChip>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-fg-3 text-pretty" data-testid="smudge-mix-model-hint">
          {mixText("studio.smudgeMix.model.pigment.description")}
        </p>
      </div>

      <details
        data-studio-blend-refer-options="true"
        className="rounded-lg border border-line/65 bg-canvas/50 px-2.5 py-1.5 text-xs [word-break:keep-all]"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between font-semibold text-fg-2">
          <span>섞기 방식 · 다른 레이어 색 참조</span>
          <span className="text-xs text-fg-3">
            {resolvedBlend.subMode === "blur"
              ? "흐리기"
              : resolvedBlend.subMode === "sharpen"
                ? "선명화"
                : "문지르기"}
          </span>
        </summary>
        <div className="space-y-2 border-t border-line/50 pt-2">
          <label className="flex min-h-11 items-center justify-between gap-2">
            <span className="text-fg-2">브러시 동작</span>
            <select
              aria-label="브러시 동작"
              disabled={disabled}
              value={resolvedBlend.subMode}
              onChange={(e) =>
                commitBlendOptions({
                  ...resolvedBlend,
                  subMode: e.target.value as StudioBlendBrushSubMode,
                })
              }
              className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg disabled:opacity-50"
            >
              <option value="smudge">문질러 색 밀기</option>
              <option value="blur">경계 부드럽게 흐리기</option>
              <option value="sharpen">경계 또렷하게 살리기</option>
            </select>
          </label>
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-2">
            <span className="text-fg-2">보이는 다른 레이어 색 함께 참조</span>
            <input
              type="checkbox"
              aria-label="보이는 다른 레이어 색 함께 참조"
              disabled={disabled}
              checked={resolvedBlend.referVisibleLayers}
              onChange={(e) =>
                commitBlendOptions({
                  ...resolvedBlend,
                  referVisibleLayers: e.target.checked,
                })
              }
              className="size-4 accent-accent disabled:opacity-50"
            />
          </label>
        </div>
      </details>

      <StudioRetouchQuickGuide
        toolId="smudge"
        active={active}
        disabled={disabled}
        onOpenTutorial={onOpenTutorial}
      />
    </section>
  );
}
