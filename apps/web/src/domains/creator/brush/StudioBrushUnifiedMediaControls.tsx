import { ChevronDown, Droplets, Layers, PenTool } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
  getStudioRebelleEnvironment,
  setStudioRebelleEnvironment,
  STUDIO_METALLIC_FOIL_PRESETS,
  subscribeStudioRebelleEnvironment,
  type StudioMetallicFoilId,
} from "./studio-rebelle-physics-store";
import { clearStudioDynamicCoverageCommittedCache } from "../studio-dynamic-brush-coverage-renderer";

import {
  MANGA_NIB_PERSONALITY_PROFILES,
  type MangaNibPersonalityId,
} from "@toonstudio/studio-brush-platform/natural-media";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { STUDIO_SPECTRAL_WGM_COLOR_MIX_PROGRAM_ID } from "../workspace/spectral-wgm-mix";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import { updateStudioBrushDynamicsColorDynamics } from "./studio-brush-dynamics-editor";
import {
  studioBrushEngineProgramSetWithOil,
  studioOilProgramSetForBrush,
  type StudioBrushEngineProgramSet,
} from "./studio-brush-engine-program-set";
import type { StudioBrushUnifiedMediaPhysics } from "./studio-brush-studio-constants";
import { DEFAULT_STUDIO_SCATTER_COUNT, MAX_STUDIO_SCATTER_COUNT } from "./studio-brush-scatter-count";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_BRUSH_BLEND_GROUPS, isStudioBrushBlendMode } from "./studio-brush-composite-settings";
import { RangeRow, ToggleRow } from "./StudioBrushSettingRows";

import { cn } from "@/shared/lib/utils";

const NIB_PERSONALITY_IDS: readonly MangaNibPersonalityId[] = [
  "g-pen",
  "maru-pen",
  "kabura-pen",
  "school-pen",
  "fude-brush-pen",
] as const;

export interface StudioBrushUnifiedMediaControlsProps {
  readonly brushId: string;
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly onSettingsChange: (next: NormalizedStudioBrushDynamicsSettings) => void;
  readonly enginePrograms?: StudioBrushEngineProgramSet | null;
  readonly onEngineProgramsChange?: (next: StudioBrushEngineProgramSet | null) => void;
  readonly mediaPhysics: StudioBrushUnifiedMediaPhysics;
  readonly onMediaPhysicsChange: (patch: Partial<StudioBrushUnifiedMediaPhysics>) => void;
  readonly defaultOpen?: boolean;
}

/**
 * 코어·자연매체 브러시까지 전 241종 브러시에서 일관되게 편집할 수 있는
 * 접기/펼치기형 통합 물성 패널 (임파스토 깊이 · 38밴드 KM 습식 혼색 · 딥펜 레일로딩).
 */
export function StudioBrushUnifiedMediaControls({
  brushId,
  settings,
  onSettingsChange,
  enginePrograms,
  onEngineProgramsChange,
  mediaPhysics,
  onMediaPhysicsChange,
  defaultOpen = false,
}: StudioBrushUnifiedMediaControlsProps) {
  const bt = useBilingual("StudioBrushUnifiedMediaControls");
  const rebelleEnv = useSyncExternalStore(
    subscribeStudioRebelleEnvironment,
    getStudioRebelleEnvironment,
    getStudioRebelleEnvironment,
  );
  const spectralWetActive =
    settings.colorDynamics.pigmentMixProgramId === STUDIO_SPECTRAL_WGM_COLOR_MIX_PROGRAM_ID
    || mediaPhysics.wetMixStrength > 0;
  const oilPrograms = enginePrograms?.oil ?? studioOilProgramSetForBrush(brushId);
  const activeCount =
    (mediaPhysics.impastoDepth > 0 || oilPrograms.impastoRelief ? 1 : 0)
    + (spectralWetActive ? 1 : 0)
    + (mediaPhysics.railroadEnabled ? 1 : 0);

  const selectedNib = MANGA_NIB_PERSONALITY_PROFILES[mediaPhysics.nibPersonality];

  const handleToggleImpastoRelief = (enabled: boolean) => {
    onMediaPhysicsChange({ impastoDepth: enabled ? Math.max(0.45, mediaPhysics.impastoDepth) : 0 });
    if (onEngineProgramsChange) {
      onEngineProgramsChange(
        studioBrushEngineProgramSetWithOil(enginePrograms, {
          ...oilPrograms,
          impastoRelief: enabled,
        }),
      );
    }
  };

  const handleImpastoDepthChange = (impastoDepth: number) => {
    onMediaPhysicsChange({ impastoDepth });
    if (onEngineProgramsChange) {
      onEngineProgramsChange(
        studioBrushEngineProgramSetWithOil(enginePrograms, {
          ...oilPrograms,
          impastoRelief: impastoDepth > 0,
        }),
      );
    }
  };

  const handleToggleSpectralWetMix = (enabled: boolean) => {
    const nextMix = enabled ? Math.max(0.45, mediaPhysics.wetMixStrength) : 0;
    onMediaPhysicsChange({ wetMixStrength: nextMix });
    onSettingsChange(
      updateStudioBrushDynamicsColorDynamics(settings, {
        foregroundBackgroundMix: nextMix,
        pigmentMixProgramId: enabled ? STUDIO_SPECTRAL_WGM_COLOR_MIX_PROGRAM_ID : null,
      }),
    );
  };

  const handleWetMixStrengthChange = (wetMixStrength: number) => {
    onMediaPhysicsChange({ wetMixStrength });
    onSettingsChange(
      updateStudioBrushDynamicsColorDynamics(settings, {
        foregroundBackgroundMix: wetMixStrength,
        pigmentMixProgramId: wetMixStrength > 0 ? STUDIO_SPECTRAL_WGM_COLOR_MIX_PROGRAM_ID : null,
      }),
    );
  };

  return (
    <>
        <label className="flex items-center justify-between gap-3 text-xs text-fg">
          {bt("새 획의 혼합 모드", "New stroke blend mode")}
          <select className={cn("min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg", STUDIO_FOCUS_RING)}
            value={settings.strokeBlendMode ?? "source-over"}
            onChange={(event) => {
              const { strokeBlendMode: _previous, ...rest } = settings;
              const mode = event.currentTarget.value;
              onSettingsChange(isStudioBrushBlendMode(mode) ? { ...rest, strokeBlendMode: mode } : rest);
            }}>
            {STUDIO_BRUSH_BLEND_GROUPS.map((group) => (
              <optgroup key={group.id} label={bt(group.ko, group.en)}>
                {group.modes.map((mode) => <option key={mode.id} value={mode.id}>{bt(mode.ko, mode.en)}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        {brushId === "web-scatter-stamp" && <>
          <RangeRow label={bt("입력 지점당 스탬프 수", "Stamps per point")} min={1} max={MAX_STUDIO_SCATTER_COUNT} step={1}
            value={settings.scatterCount?.count ?? DEFAULT_STUDIO_SCATTER_COUNT}
            display={String(settings.scatterCount?.count ?? DEFAULT_STUDIO_SCATTER_COUNT)}
            onChange={(count) => onSettingsChange({ ...settings, scatterCount: { count, jitter: settings.scatterCount?.jitter ?? 0 } })} />
          <RangeRow label={bt("스탬프 수 편차", "Stamp count jitter")} min={0} max={1} step={0.05}
            value={settings.scatterCount?.jitter ?? 0} display={`${Math.round((settings.scatterCount?.jitter ?? 0) * 100)}%`}
            onChange={(jitter) => onSettingsChange({ ...settings, scatterCount: { count: settings.scatterCount?.count ?? DEFAULT_STUDIO_SCATTER_COUNT, jitter } })} />
        </>}
    <details
      open={defaultOpen}
      data-studio-brush-unified-media="true"
      className="group rounded-xl border border-line bg-card/45"
    >
      <summary
        className={cn(
          "flex min-h-12 cursor-pointer list-none items-center justify-between gap-2.5 px-3 py-2 text-xs font-bold text-fg select-none [&::-webkit-details-marker]:hidden",
          STUDIO_FOCUS_RING,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Layers size={15} className="shrink-0 text-accent" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold text-fg">
              자연매체 물감 질감 (두께감 · 물감 섞기 · 펜촉 갈라짐)
            </span>
            <span className="block truncate text-xs font-normal text-fg-3">
              모든 브러시에 물감 두께, 자연 혼색, 펜 갈라짐 표현을 더해요
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
            {activeCount > 0 ? `${activeCount}개 활성` : "기본"}
          </span>
          <ChevronDown
            size={15}
            className="text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden
          />
        </span>
      </summary>

      <div className="space-y-3 border-t border-line p-3">
        {/* 1. 임파스토 깊이 & 유화 릴리프 */}
        <div className="space-y-2 rounded-xl border border-line/70 bg-panel/60 p-2.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Layers size={14} className="text-accent" aria-hidden />
            임파스토 물감 두께
          </p>
          <ToggleRow
            label="임파스토 릴리프 사용"
            description="쌓인 물감 능선에 광원 하이라이트와 그림자를 표현해요"
            checked={oilPrograms.impastoRelief || mediaPhysics.impastoDepth > 0}
            onChange={handleToggleImpastoRelief}
          />
          <RangeRow
            label="임파스토 깊이"
            value={mediaPhysics.impastoDepth}
            min={0}
            max={1}
            step={0.05}
            display={`${Math.round(mediaPhysics.impastoDepth * 100)}%`}
            hint="높을수록 붓자국 능선이 두껍고 입체적으로 살아나요"
            onChange={handleImpastoDepthChange}
          />
          <RangeRow
            label="질감 광원 방향"
            value={rebelleEnv.lightAzimuthDeg}
            min={-180}
            max={180}
            step={5}
            display={`${rebelleEnv.lightAzimuthDeg}°`}
            hint="유화 능선과 메탈릭 반사광이 비추는 방위각"
            onChange={(lightAzimuthDeg) => {
              setStudioRebelleEnvironment({ lightAzimuthDeg });
              clearStudioDynamicCoverageCommittedCache();
            }}
          />
          <RangeRow
            label="광원 고도각"
            value={rebelleEnv.lightElevationDeg}
            min={15}
            max={82}
            step={1}
            display={`${rebelleEnv.lightElevationDeg}°`}
            hint="낮을수록 붓결 그림자가 길게 살아나요"
            onChange={(lightElevationDeg) => {
              setStudioRebelleEnvironment({ lightElevationDeg });
              clearStudioDynamicCoverageCommittedCache();
            }}
          />
          <div role="radiogroup" aria-label="메탈릭 안료 반사맵" className="grid grid-cols-5 gap-1">
            {(["none", "gold", "silver", "emerald", "rose-gold"] as const).map((foilId: StudioMetallicFoilId) => {
              const activeFoil = rebelleEnv.metallicPigment === foilId;
              const labelKo = foilId === "none" ? "일반" : foilId === "rose-gold" ? "로즈골드" : foilId === "gold" ? "금박" : foilId === "silver" ? "은박" : "에메랄드";
              return (
                <button
                  key={foilId}
                  type="button"
                  role="radio"
                  aria-checked={activeFoil}
                  title={foilId === "none" ? "일반 비금속 안료" : STUDIO_METALLIC_FOIL_PRESETS[foilId].label}
                  onClick={() => {
                    setStudioRebelleEnvironment({ metallicPigment: foilId });
                    clearStudioDynamicCoverageCommittedCache();
                  }}
                  className={cn(
                    "min-h-11 rounded-lg border px-1.5 text-[11px] font-semibold transition-colors",
                    STUDIO_FOCUS_RING,
                    activeFoil ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {labelKo}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. 물감 번짐 섞기 */}
        <div className="space-y-2 rounded-xl border border-line/70 bg-panel/60 p-2.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Droplets size={14} className="text-accent" aria-hidden />
            물감 번짐 섞기
          </p>
          <ToggleRow
            label="실제 물감처럼 색 섞기"
            description="파랑과 노랑을 섞었을 때 탁해지지 않고 선명한 초록색이 나와요"
            checked={spectralWetActive}
            onChange={handleToggleSpectralWetMix}
          />
          <RangeRow
            label="물감 번짐 섞기 강도"
            value={mediaPhysics.wetMixStrength}
            min={0}
            max={1}
            step={0.05}
            display={`${Math.round(mediaPhysics.wetMixStrength * 100)}%`}
            hint="현재 색과 바닥 색이 젖은 상태에서 자연스럽게 섞이는 정도예요"
            onChange={handleWetMixStrengthChange}
          />
        </div>

        {/* 3. 딥펜 갈라짐 */}
        <div className="space-y-2 rounded-xl border border-line/70 bg-panel/60 p-2.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <PenTool size={14} className="text-accent" aria-hidden />
            펜을 세게 눌렀을 때 잉크 두 줄로 갈라짐
          </p>
          <ToggleRow
            label="딥펜 레일로딩 사용"
            description="강한 필압으로 닙이 벌어질 때 중앙 잉크 막이 갈라지는 물리 표현"
            checked={mediaPhysics.railroadEnabled}
            onChange={(railroadEnabled) => onMediaPhysicsChange({ railroadEnabled })}
          />
          {mediaPhysics.railroadEnabled ? (
            <>
              <div
                role="radiogroup"
                aria-label="딥펜 닙 물리 성향"
                className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
              >
                {NIB_PERSONALITY_IDS.map((id) => {
                  const profile = MANGA_NIB_PERSONALITY_PROFILES[id];
                  const active = mediaPhysics.nibPersonality === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() =>
                        onMediaPhysicsChange({
                          nibPersonality: id,
                          railroadThreshold: profile.railroadThresholdRatio,
                        })
                      }
                      className={cn(
                        "min-h-11 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors",
                        STUDIO_FOCUS_RING,
                        active
                          ? "border-accent bg-accent-soft text-fg"
                          : "border-line bg-card text-fg-2 hover:bg-raised",
                      )}
                    >
                      {profile.labelKo}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs leading-relaxed text-fg-3">{selectedNib.characterSummaryKo}</p>
              <RangeRow
                label="레일로딩 갈라짐 임계 필압"
                value={mediaPhysics.railroadThreshold}
                min={0.2}
                max={0.98}
                step={0.02}
                display={`${Math.round(mediaPhysics.railroadThreshold * 100)}%`}
                hint="이 필압 이상으로 누르면 두 갈래 잉크 선이 분리돼요"
                onChange={(railroadThreshold) => onMediaPhysicsChange({ railroadThreshold })}
              />
            </>
          ) : null}
        </div>
      </div>
    </details>
    </>
  );
}
