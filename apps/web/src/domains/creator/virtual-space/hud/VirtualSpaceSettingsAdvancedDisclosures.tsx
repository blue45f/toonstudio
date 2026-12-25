import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceLightingPanel } from "../StudioVirtualSpaceLightingPanel";
import type { StudioVirtualStageKind } from "../office2d/studio-virtual-space-stage-mode";
import type { StudioVirtualRuntimeMetrics } from "../studio-virtual-space-observability";
import type { useStudioSpaceLighting } from "../use-studio-space-lighting";
import {
  StudioVirtualSpaceExperiencePanel,
  VirtualAtelierInteractiveStationsPanel,
} from "./space-lazy-panels";
import type { useSpacePreferences } from "./use-space-preferences";

export interface VirtualSpaceSettingsAdvancedDisclosuresProps {
  readonly stageKind?: StudioVirtualStageKind;
  readonly lighting: ReturnType<typeof useStudioSpaceLighting>;
  readonly experiencePreference: ReturnType<typeof useSpacePreferences>["experiencePreference"];
  readonly onSelectExperiencePreference: ReturnType<typeof useSpacePreferences>["selectExperiencePreference"];
  readonly runtimeMetrics: StudioVirtualRuntimeMetrics;
  readonly captureVirtualPhoto: () => void;
  readonly currentZoneId: string | null;
}

/**
 * 가상 스튜디오 테마·설정 패널의 고급 보조 도구(세부 조명 기구·화면 품질 스냅샷·아틀리에 6종 스테이션).
 * 첫 화면은 핵심 5종 공간 테마·화면 외관·시간대·주변 소리에 집중하고, 세부 제어는 접이식 공개로 정리한다.
 */
export function VirtualSpaceSettingsAdvancedDisclosures({
  stageKind,
  lighting,
  experiencePreference,
  onSelectExperiencePreference,
  runtimeMetrics,
  captureVirtualPhoto,
  currentZoneId,
}: VirtualSpaceSettingsAdvancedDisclosuresProps) {
  const bt = useBilingual("StudioVirtualSpaceExperience");
  const isOffice2d = stageKind === "office2d";
  const activeFixtures = lighting.lightFixtures.filter((fixture) => fixture.on).length;
  const totalFixtures = lighting.lightFixtures.length;

  return (
    <div className="my-2 flex flex-col gap-2 [word-break:keep-all]">
      {!isOffice2d ? (
        <details
          className="rounded-xl border border-line bg-card/70 p-2.5"
          data-testid="space-settings-lighting-disclosure"
        >
          <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-xs font-semibold text-fg">
            <span>{bt("세부 조명 기구 · 주야 주기", "Fine lighting fixtures & day cycle")}</span>
            {totalFixtures > 0 ? (
              <span className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[11px] font-medium text-fg-2 tabular-nums">
                {bt(`켜짐 ${activeFixtures}/${totalFixtures}`, `${activeFixtures}/${totalFixtures} on`)}
              </span>
            ) : null}
          </summary>
          <div className="mt-2.5">
            <StudioVirtualSpaceLightingPanel
              fixtures={lighting.lightFixtures}
              ambient={lighting.lightAmbient}
              hour={lighting.lightHour}
              hourOverride={lighting.lightHourOverride}
              onToggleFixture={lighting.toggleLightFixture}
              onDimmerChange={lighting.changeLightDimmer}
              onHourOverride={lighting.setLightHourOverride}
              onClearHourOverride={() => lighting.setLightHourOverride(null)}
              onApplyPreset={lighting.applyLightPreset}
              cycleEnabled={lighting.dayNightEnabled}
              cycleAutoLighting={lighting.lightAutoMode}
              onCycleAutoLightingChange={lighting.setLightAutoMode}
              cycleTimeOfDay={lighting.cycleTimeOfDay}
              cycleSpeedMs={lighting.dayNightSpeedMs}
              onToggleCycle={lighting.toggleDayNight}
              onCycleScrub={lighting.scrubDayNight}
              onCycleSpeedChange={lighting.changeDayNightSpeed}
            />
          </div>
        </details>
      ) : null}

      <details
        className="rounded-xl border border-line bg-card/70 p-2.5"
        data-testid="space-settings-experience-disclosure"
      >
        <summary className="flex min-h-11 cursor-pointer select-none items-center text-xs font-semibold text-fg">
          {isOffice2d
            ? bt("조작·대사 · 작업실 스냅샷", "Controls, dialogue & studio snapshot")
            : bt("화면 품질 · 작업실 스냅샷", "Display quality & studio snapshot")}
        </summary>
        <div className="mt-2.5">
          <StudioVirtualSpaceExperiencePanel
            stageKind={stageKind}
            value={experiencePreference}
            metrics={runtimeMetrics}
            onChange={onSelectExperiencePreference}
            onCapture={captureVirtualPhoto}
          />
        </div>
      </details>

      {!isOffice2d ? (
        <details
          className="rounded-xl border border-line bg-card/70 p-2.5"
          data-studio-atelier-stations="true"
        >
          <summary className="flex min-h-11 cursor-pointer select-none items-center text-xs font-semibold text-fg">
            {bt("아틀리에 6종 스테이션 · 바닥 발걸음 음향", "6 Atelier Stations · Floor Footstep Audio")}
          </summary>
          <div className="mt-2.5">
            <VirtualAtelierInteractiveStationsPanel currentZoneId={currentZoneId} />
          </div>
        </details>
      ) : null}
    </div>
  );
}
