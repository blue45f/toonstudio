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
 * 실시간 픽셀 미리보기는 없다 — 브러시 반경 커서만 드래그 중 표시되고, 실제 혼색은 드래그(한
 * 스트로크) 종료 시 한 번에 적용된다(smudge/dodge-burn 과 동일한 "제스처 1회 = 커밋 1회" 관례
 * → undo 1스텝).
 *
 * 완전히 controlled — 내부 비즈니스 상태 없음(StudioSmudgePanel/StudioDodgeBurnPanel 과 동일
 * 관례). busy/disabled 잠금은 StudioDodgeBurnPanel 의 locked 규약을 따른다.
 *
 * "섞는 방식"(RGB 평균·분광 물감·잠재 안료·빨노파 색상환)은 mixModel/onMixModelChange 를 넘기면 그 값을 쓰고,
 * 생략하면 `brush/studio-wet-mix-model` 의 탭 단위 선택을 직접 읽고 쓴다(호스트가 획을 보낼 때 같은 값을 읽는다).
 */
import { Droplets } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";

import {
  WET_MIX_HARDNESS_RANGE,
  WET_MIX_PICKUP_RANGE,
  WET_MIX_RADIUS_RANGE,
  WET_MIX_STRENGTH_RANGE,
  WET_MIX_WETNESS_RANGE,
} from "./brush/studio-wet-mix";
import {
  getStudioWetMixModelPreference,
  setStudioWetMixModelPreference,
  STUDIO_WET_MIX_MODELS,
  subscribeStudioWetMixModelPreference,
  type StudioWetMixModel,
} from "./brush/studio-wet-mix-model";
import {
  getStudioWetMixTexturePreference,
  setStudioWetMixTexturePreference,
  subscribeStudioWetMixTexturePreference,
} from "./brush/studio-wet-mix-texture";
import { STUDIO_WET_MIX_TEXTURE_I18N_KO as TEXTURE_KO } from "./brush/studio-wet-mix-texture-i18n";
import {
  getStudioRebelleEnvironment,
  setStudioRebelleEnvironment,
  subscribeStudioRebelleEnvironment,
  triggerStudioWetPaperDryPulse,
  triggerStudioWetPaperRewetPulse,
} from "./brush/studio-rebelle-physics-store";
import { RebelleGravityCompassSvg } from "./brush/StudioRebelleVisualWidgets";
import { StudioSliderRow, StudioToggleChip } from "./studio-panel-ui";
import { studioRetouchToolHelp } from "./studio-retouch-help";
import { StudioRetouchQuickGuide } from "./StudioRetouchQuickGuide";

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
  /** 스트로크 커밋(픽셀 재인코딩) 진행 중 — 컨트롤을 잠그고 스피너를 표시한다. */
  busy?: boolean;
  /** 대상 없음/잠금 등 상위 게이트 — 모든 컨트롤을 비활성화한다. */
  disabled?: boolean;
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

/** 섞는 방식 칩의 짧은 이름과 설명(설명은 선택된 방식 아래 한 줄과 title 로 보여 준다). */
const STUDIO_WET_MIX_MODEL_COPY: Readonly<Record<StudioWetMixModel, { label: string; description: string }>> =
  Object.freeze({
    lerp: { label: "RGB 평균", description: "지금까지 쓰던 방식이에요. 두 색의 RGB 값을 그대로 평균해요." },
    "spectral-wgm": { label: "분광 물감", description: "빛의 파장별 반사율로 섞어서 실제 물감처럼 깊고 어둡게 섞여요." },
    "latent-pigment": {
      label: "잠재 안료",
      description: "안료 농도로 섞어서 파랑과 노랑을 섞으면 초록이 돼요. 처음 쓸 때 혼합표를 한 번 만들어요.",
    },
    ryb: { label: "빨노파 색상환", description: "빨강, 노랑, 파랑 전통 색상환을 따라 섞어요." },
  });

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
  busy = false,
  disabled = false,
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
  const modelLegendId = useId();
  const help = studioRetouchToolHelp("wet-mix");
  const locked = disabled || busy;
  const [mixModel, changeMixModel] = useWetMixModel(mixModelProp, onMixModelChange);
  const t = useT();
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
  const [tiltOpen, setTiltOpen] = useState(false);

  return (
    <section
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
            aria-label="현재 칠할 색"
            title="현재 그리기 색이에요. 이 색이 안료로 섞여요."
            data-testid="wet-mix-paint-swatch"
            className="size-3.5 shrink-0 rounded-md border border-line/50 shadow-[inset_0_1px_0_oklch(0.97_0.01_85/0.25),0_1px_2px_oklch(0.1_0.01_70/0.25)] ring-1 ring-scrim/10"
            style={{ backgroundColor: paintColor }}
          />
        </span>
      </div>

      <StudioToggleChip
        active={active}
        disabled={locked}
        onClick={onToggleActive}
        aria-label={`${help.actionName} ${active ? "끄기" : "켜기"}`}
        title={`${help.summary} 결과는 손을 뗄 때 한 획으로 반영돼요.`}
      >
        <span className="inline-flex items-center gap-1">
          <Droplets className="size-3" aria-hidden />
          {active ? "섞어 칠하기 끝내기" : "섞어 칠하기 시작"}
        </span>
      </StudioToggleChip>

      <StudioSliderRow
        label="브러시 크기"
        min={WET_MIX_RADIUS_RANGE.min}
        max={WET_MIX_RADIUS_RANGE.max}
        step={WET_MIX_RADIUS_RANGE.step}
        value={radius}
        disabled={locked}
        onChange={onRadiusChange}
        readout={`${radius}px`}
      />

      <StudioSliderRow
        label="칠하는 양"
        min={WET_MIX_STRENGTH_RANGE.min}
        max={WET_MIX_STRENGTH_RANGE.max}
        step={WET_MIX_STRENGTH_RANGE.step}
        value={strength}
        disabled={locked}
        onChange={onStrengthChange}
        readout={`${strength}%`}
      />

      <StudioSliderRow
        label="바닥색 섞기"
        min={WET_MIX_WETNESS_RANGE.min}
        max={WET_MIX_WETNESS_RANGE.max}
        step={WET_MIX_WETNESS_RANGE.step}
        value={wetness}
        disabled={locked}
        onChange={onWetnessChange}
        readout={`${wetness}%`}
      />

      <StudioSliderRow
        label="색 줍기"
        min={WET_MIX_PICKUP_RANGE.min}
        max={WET_MIX_PICKUP_RANGE.max}
        step={WET_MIX_PICKUP_RANGE.step}
        value={pickup}
        disabled={locked}
        onChange={onPickupChange}
        readout={`${pickup}%`}
      />

      <StudioSliderRow
        label="가장자리 단단함"
        min={WET_MIX_HARDNESS_RANGE.min}
        max={WET_MIX_HARDNESS_RANGE.max}
        step={WET_MIX_HARDNESS_RANGE.step}
        value={hardness}
        disabled={locked}
        onChange={onHardnessChange}
        readout={`${Math.round(hardness * 100)}%`}
      />
      <p className="text-[11px] leading-snug text-fg-3 [word-break:keep-all]">
        칠하는 양(새 색)과 바닥색 섞기·색 줍기(이전 색 끌어오기)를 조절해 자연스럽게 블렌딩해요.
      </p>

      {/* Procreate Wet Mix › Dilution·Charge·Grade·Blur·Blur Jitter·Wetness Jitter: 탭 단위 선택이라 호스트가 획을 보낼 때 읽는다. */}
      {(["dilution", "charge", "grade", "blur", "blurJitter", "wetnessJitter"] as const).map((key) => (
        <StudioSliderRow
          key={key}
          label={t(`studio.wetMixTexture.${key}`, TEXTURE_KO[`studio.wetMixTexture.${key}`])}
          min={0}
          max={100}
          step={1}
          value={Math.round(texture[key] * 100)}
          disabled={locked}
          onChange={(value) => setStudioWetMixTexturePreference({ [key]: value / 100 })}
          readout={`${Math.round(texture[key] * 100)}%`}
        />
      ))}

      <div role="group" aria-labelledby={modelLegendId} className="space-y-1" data-testid="wet-mix-model-group">
        <p id={modelLegendId} className="text-xs text-fg-2">섞는 방식</p>
        <div className="flex flex-wrap gap-1">
          {STUDIO_WET_MIX_MODELS.map((model) => (
            <StudioToggleChip
              key={model}
              active={mixModel === model}
              disabled={locked}
              onClick={() => changeMixModel(model)}
              aria-label={`섞는 방식: ${STUDIO_WET_MIX_MODEL_COPY[model].label}`}
              title={STUDIO_WET_MIX_MODEL_COPY[model].description}
            >
              {STUDIO_WET_MIX_MODEL_COPY[model].label}
            </StudioToggleChip>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-fg-3 text-pretty" data-testid="wet-mix-model-description">
          {STUDIO_WET_MIX_MODEL_COPY[mixModel].description}
        </p>
      </div>

      <StudioRetouchQuickGuide
        toolId="wet-mix"
        active={active}
        busy={busy}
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
          <span>중력 번짐 기울기 · 건조 조절</span>
          <span className="rounded-md bg-raised px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-3">
            {rebelleEnv.tiltXDeg === 0 && rebelleEnv.tiltYDeg === 0
              ? rebelleEnv.dryingMode === "dry" ? "건조" : rebelleEnv.dryingMode === "rewet" ? "재적심" : "수평"
              : `${rebelleEnv.tiltXDeg}°/${rebelleEnv.tiltYDeg}°`}
          </span>
        </summary>
        {tiltOpen ? (
          <div className="space-y-2 pt-1">
            <RebelleGravityCompassSvg tiltXDeg={rebelleEnv.tiltXDeg} tiltYDeg={rebelleEnv.tiltYDeg} />
            <StudioSliderRow
              label="좌우 기울기"
              min={-60}
              max={60}
              step={1}
              value={rebelleEnv.tiltXDeg}
              disabled={locked}
              onChange={(value) => setStudioRebelleEnvironment({ tiltXDeg: value })}
              readout={`${rebelleEnv.tiltXDeg}°`}
            />
            <StudioSliderRow
              label="상하 기울기"
              min={-60}
              max={60}
              step={1}
              value={rebelleEnv.tiltYDeg}
              disabled={locked}
              onChange={(value) => setStudioRebelleEnvironment({ tiltYDeg: value })}
              readout={`${rebelleEnv.tiltYDeg}°`}
            />
            <div className="flex flex-wrap gap-1.5">
              <StudioToggleChip
                active={rebelleEnv.dryingMode === "dry"}
                disabled={locked}
                onClick={() => triggerStudioWetPaperDryPulse()}
                aria-label="종이 말리기"
              >
                말리기
              </StudioToggleChip>
              <StudioToggleChip
                active={rebelleEnv.dryingMode === "rewet"}
                disabled={locked}
                onClick={() => triggerStudioWetPaperRewetPulse()}
                aria-label="종이 다시 적시기"
              >
                다시 적시기
              </StudioToggleChip>
              <StudioToggleChip
                active={rebelleEnv.tiltXDeg === 0 && rebelleEnv.tiltYDeg === 0 && rebelleEnv.dryingMode === "auto"}
                disabled={locked}
                onClick={() => setStudioRebelleEnvironment({ tiltXDeg: 0, tiltYDeg: 0, dryingMode: "auto" })}
                aria-label="기울기 및 건조 초기화"
              >
                수평 복원
              </StudioToggleChip>
            </div>
          </div>
        ) : null}
      </details>
    </section>
  );
}
