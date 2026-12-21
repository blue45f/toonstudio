/**
 * 3D 블로킹 실시간 핀홀 카메라 뷰파인더 모니터 SVG
 * (3분할 구도선 · 수평선 · 1/2/3점 건축 소실점 투시 자 보조선 · 컷어웨이 고스트 벽 ·
 * 깊이 정렬 마네킹 · 얇은 렌즈 피사계 심도 보케 · 천문 태양 고도/색온도 & 히치콕 돌리 줌).
 */
import { Box, Camera, Compass, Download, FileCode2, Lightbulb, MoveHorizontal, Sun } from "lucide-react";
import { useMemo, useState } from "react";
import type { PlotrLightingMoodId, StoryThreeDBlockingState } from "./story-beat-types";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import {
  buildBlenderFourPythonStageScript,
  solveEpisodeCameraRigTrajectory,
} from "./story-three-d-camera-rig-blender";
import {
  exportThreeDBlockingStageGlbBytes,
  triggerStoryGlbDownload,
} from "./story-three-d-glb-exporter";
import {
  auditThreeDHeadroomAndLeadRoom,
  autoFrameThreeDHeadroomAndLeadRoom,
  exportThreeDHeadroomLeadRoomGuideSvg,
} from "./story-three-d-headroom-leadroom-composer";
import { solveThreeDStageLightingRig } from "./story-three-d-lighting-rig";
import {
  analyzeThreeDPhotometricRig,
  balanceThreeDActorSeparationAndFraming,
  exportThreeDPhotometricRigJson,
} from "./story-three-d-photometric-ies-rig";
import { projectThreeDBlockingViewfinder } from "./story-three-d-perspective-camera";
import { auditThreeDViewfinderOptics } from "./story-three-d-shot-composer";
import {
  DOLLY_ZOOM_LENS_PRESETS,
  SOLAR_TIME_PRESETS,
  solveDollyZoomBlockingState,
  solvePhysicalSolarEphemeris,
} from "./story-three-d-solar-and-dollyzoom";
import {
  ANALYTIC_THREE_D_SHOT_PRESETS,
  exportThreeDStageOpenUsda,
  solveAnalyticShotBlockingPreset,
} from "./story-three-d-scene-usda-exporter";
import {
  exportThreeDPerspectiveRulerSvg,
  solveThreeDVanishingPerspective,
  type PerspectiveAxisId,
} from "./story-three-d-vanishing-perspective";

export interface StoryThreeDViewfinderSvgProps {
  readonly state: StoryThreeDBlockingState;
  readonly lightingMood?: PlotrLightingMoodId;
  readonly onChangeState?: (
    updater: (prev: StoryThreeDBlockingState) => StoryThreeDBlockingState,
  ) => void;
}

const AXIS_RULER_STROKE: Readonly<Record<PerspectiveAxisId, string>> = Object.freeze({
  x: "oklch(0.62 0.19 22)",
  z: "oklch(0.58 0.17 254)",
  y: "oklch(0.62 0.16 152)",
});

const DEFAULT_SOLAR_HOUR: Readonly<Record<PlotrLightingMoodId, number>> = Object.freeze({
  sunny: 12.5,
  sunset: 17.75,
  rain: 15.5,
  "neon-night": 22.0,
});

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function StoryThreeDViewfinderSvg({
  state,
  lightingMood = "sunset",
  onChangeState,
}: StoryThreeDViewfinderSvgProps) {
  const [showPerspectiveRuler, setShowPerspectiveRuler] = useState(true);
  const [solarHourOverride, setSolarHourOverride] = useState<number | null>(null);
  const activeSolarHour = solarHourOverride ?? DEFAULT_SOLAR_HOUR[lightingMood];

  const solar = useMemo(
    () => solvePhysicalSolarEphemeris({ solarHour: activeSolarHour }),
    [activeSolarHour],
  );
  const effectiveMood = solarHourOverride !== null ? solar.recommendedMood : lightingMood;

  const projected = useMemo(() => projectThreeDBlockingViewfinder(state, 240, 160), [state]);
  const optics = useMemo(() => auditThreeDViewfinderOptics(state, 2.4), [state]);
  const perspective = useMemo(
    () => solveThreeDVanishingPerspective(state, 240, 160),
    [state],
  );
  const lightingRig = useMemo(
    () => solveThreeDStageLightingRig(state, effectiveMood, 240, 160),
    [state, effectiveMood],
  );
  const photometry = useMemo(
    () => analyzeThreeDPhotometricRig(state, effectiveMood),
    [state, effectiveMood],
  );
  const rigTraj = useMemo(() => solveEpisodeCameraRigTrajectory(null, state, 4), [state]);
  const headroom = useMemo(() => auditThreeDHeadroomAndLeadRoom(state, 240, 160), [state]);
  const { viewWidth: w, viewHeight: h } = projected;

  const handleExportPhotometricRigJson = () => {
    const json = exportThreeDPhotometricRigJson(state, effectiveMood);
    triggerStoryTextDownload(
      `photometric-3point-rig-${state.focalLengthMm}mm.rig.json`,
      json,
      "application/json;charset=utf-8",
    );
  };

  const handleExportRulerSvg = () => {
    const svg = exportThreeDPerspectiveRulerSvg(state, 960, 640);
    triggerStoryTextDownload(
      `perspective-ruler-${perspective.mode}.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
    );
  };

  const handleExportStageGlb = () => {
    const glbBytes = exportThreeDBlockingStageGlbBytes(state, {
      sceneName: `StoryStage_${state.focalLengthMm}mm`,
      lightingMood: effectiveMood,
    });
    triggerStoryGlbDownload(`blocking-stage-${state.focalLengthMm}mm.glb`, glbBytes);
  };

  const handleExportBlenderPy = () => {
    const py = buildBlenderFourPythonStageScript(state, {
      lightingMood: effectiveMood,
      solarHour: activeSolarHour,
    });
    triggerStoryTextDownload(
      `blender4-camera-rig-${state.focalLengthMm}mm.py`,
      py,
      "text/x-python;charset=utf-8",
    );
  };

  const handleExportOpenUsda = () => {
    const usda = exportThreeDStageOpenUsda(state, {
      stageName: `StoryStage_${state.focalLengthMm}mm`,
      lightingMood: effectiveMood,
    });
    triggerStoryTextDownload(
      `blocking-stage-${state.focalLengthMm}mm.usda`,
      usda,
      "text/plain;charset=utf-8",
    );
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-fg-2 tabular-nums">
        <span className="font-semibold text-fg">실시간 카메라 뷰파인더</span>
        <span
          data-testid="story-3d-perspective-mode-badge"
          className="rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent"
        >
          {perspective.modeLabelKo}
        </span>
      </div>
      <div
        data-testid="story-3d-viewfinder-optics-badge"
        className={`text-xs tabular-nums ${optics.isOccludedWarning ? "font-semibold text-warn" : "text-fg-2"}`}
      >
        화각 {projected.fovHorizontalDeg}° · 삼분할 {optics.thirdsAlignmentScore}점 · 보케{" "}
        {optics.backgroundBokehRadiusPx}px ·{" "}
        <span data-testid="story-3d-lighting-setup-badge" className="font-semibold text-fg">
          {lightingRig.patternLabelKo}
        </span>
        {optics.isOccludedWarning ? " · 가림 주의" : ""}
      </div>
      <div
        data-testid="story-3d-solar-ephemeris-badge"
        className="flex flex-wrap items-center gap-1.5 text-xs text-fg-2 tabular-nums"
      >
        <Sun className="size-3.5 text-accent" aria-hidden="true" />
        <span>
          {solar.phaseLabelKo} · 고도 {solar.solarElevationDeg}° · {solar.colorTemperatureKelvin}K · 그림자{" "}
          {solar.groundShadowLengthRatio}x
        </span>
        <span
          data-testid="story-3d-photometric-ratio-badge"
          className={`rounded border px-1.5 py-0.5 font-semibold ${
            photometry.hasActorCapsuleCollision
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-line bg-card text-fg"
          }`}
        >
          Key:Fill {photometry.keyToFillRatio}:1 · 간격 {photometry.interActorDistanceUnits}u
        </span>
        <span
          data-testid="story-3d-headroom-leadroom-badge"
          className={`rounded border px-1.5 py-0.5 font-semibold ${
            headroom.isFramingBalanced ? "border-line bg-card text-fg" : "border-warn/45 bg-warn/10 text-warn"
          }`}
        >
          {headroom.summaryKo}
        </span>
      </div>

      <svg
        role="img"
        aria-label={`카메라 렌즈 원근 뷰파인더: 수평 화각 ${projected.fovHorizontalDeg}도, ${perspective.modeLabelKo}`}
        data-testid="story-3d-camera-viewfinder"
        viewBox={`0 0 ${w} ${h}`}
        className="block aspect-[3/2] w-full overflow-hidden rounded-xl border border-line bg-panel"
      >
        <rect x={0} y={0} width={w} height={projected.horizonY} fill={solar.skyDomeOklch} opacity={0.28} />
        <line x1={0} y1={projected.horizonY} x2={w} y2={projected.horizonY} stroke="var(--color-line)" strokeWidth={1} />

        {showPerspectiveRuler ? (
          <g data-testid="story-3d-perspective-ruler-overlay" opacity={0.62}>
            {perspective.rulerRays.map((ray, rIdx) => (
              <line
                key={`ray-${rIdx}`}
                x1={ray.x1}
                y1={ray.y1}
                x2={ray.x2}
                y2={ray.y2}
                stroke={AXIS_RULER_STROKE[ray.axis]}
                strokeWidth={0.75}
                strokeDasharray="2.5 2"
              />
            ))}
            {perspective.vanishingPoints.map((vp) =>
              !vp.isInfinite && vp.x !== null && vp.y !== null && vp.inFrame ? (
                <circle
                  key={`vp-${vp.axis}`}
                  cx={vp.x}
                  cy={vp.y}
                  r={3.8}
                  fill="none"
                  stroke={AXIS_RULER_STROKE[vp.axis]}
                  strokeWidth={1.5}
                />
              ) : null,
            )}
          </g>
        ) : null}

        {projected.lines.map((ln, idx) => (
          <line
            key={idx}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            stroke={ln.kind === "eyeline" ? "var(--color-accent)" : ln.kind === "grid" ? "var(--color-line)" : "var(--color-fg-2)"}
            strokeWidth={ln.kind === "wall" && !ln.ghosted ? 1.7 : 0.9}
            strokeDasharray={ln.ghosted || ln.kind === "eyeline" ? "3 3" : undefined}
            opacity={ln.ghosted ? 0.45 : ln.kind === "grid" ? 0.5 : 0.85}
          />
        ))}

        <g data-testid="story-3d-ground-cast-shadows" opacity={0.28}>
          {lightingRig.shadows.map((sh) => (
            <line
              key={`shadow-${sh.actorId}`}
              data-testid={`viewfinder-cast-shadow-${sh.actorId}`}
              x1={sh.footX}
              y1={sh.footY}
              x2={sh.tipX}
              y2={sh.tipY}
              stroke="var(--color-fg)"
              strokeWidth={sh.spreadPx}
              strokeLinecap="round"
            />
          ))}
        </g>

        {projected.actorsBackToFront.map((actor) => {
          const fill = actor.id === "actor-a" ? "oklch(0.50 0.17 340)" : "oklch(0.48 0.16 250)";
          const isFocused = actor.id === optics.focusActorId;
          const torsoTopY = actor.neckY;
          const torsoH = Math.max(6, actor.hipY - torsoTopY);
          return (
            <g
              key={actor.id}
              data-testid={`viewfinder-mannequin-${actor.id}`}
              opacity={isFocused ? 1 : Math.max(0.68, 1 - optics.backgroundBokehRadiusPx * 0.03)}
            >
              {!isFocused && optics.backgroundBokehRadiusPx >= 1.2 ? (
                <circle cx={actor.headX} cy={actor.headY} r={actor.headRadiusPx + optics.backgroundBokehRadiusPx} fill={fill} opacity={0.2} />
              ) : null}
              <line x1={actor.hipX} y1={actor.hipY} x2={actor.footX} y2={actor.footY} stroke={fill} strokeWidth={Math.max(2, actor.headRadiusPx * 0.42)} strokeLinecap="round" />
              <rect
                x={actor.headX - actor.shoulderHalfWidthPx}
                y={torsoTopY}
                width={actor.shoulderHalfWidthPx * 2}
                height={torsoH}
                rx={Math.min(8, actor.shoulderHalfWidthPx * 0.45)}
                fill={fill}
                fillOpacity={0.86}
                stroke="var(--color-card)"
                strokeWidth={1.2}
              />
              <circle cx={actor.headX} cy={actor.headY} r={actor.headRadiusPx} fill={fill} stroke={isFocused ? "var(--color-accent)" : "var(--color-card)"} strokeWidth={isFocused ? 1.8 : 1.4} />
              <line x1={actor.headX} y1={actor.headY} x2={actor.gazeTargetX} y2={actor.gazeTargetY} stroke="var(--color-fg)" strokeWidth={1.3} />
              <text x={actor.headX} y={actor.headY + 3.2} textAnchor="middle" fill="var(--plotr-svg-overlay-fg)" fontSize={Math.max(8, Math.min(12, actor.headRadiusPx * 0.9))} fontWeight={700}>
                {actor.tag}
              </text>
            </g>
          );
        })}

        <g stroke="var(--color-fg-3)" strokeWidth={0.6} strokeDasharray="2 3" opacity={0.45}>
          <line x1={w / 3} y1={0} x2={w / 3} y2={h} />
          <line x1={(w * 2) / 3} y1={0} x2={(w * 2) / 3} y2={h} />
          <line x1={0} y1={h / 3} x2={w} y2={h / 3} />
          <line x1={0} y1={(h * 2) / 3} x2={w} y2={(h * 2) / 3} />
        </g>
      </svg>

      <div role="group" aria-label="천문 태양 시각 조명 프리셋" className="flex flex-wrap items-center gap-1">
        {SOLAR_TIME_PRESETS.map((sp) => {
          const active = Math.abs(activeSolarHour - sp.solarHour) < 0.2;
          return (
            <button
              key={sp.id}
              type="button"
              data-testid={`story-3d-solar-preset-${sp.id}`}
              aria-pressed={active}
              onClick={() => setSolarHourOverride(sp.solarHour)}
              className={`${BTN} ${active ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:text-fg"}`}
            >
              {sp.labelKo}
            </button>
          );
        })}
      </div>

      {onChangeState ? (
        <div className="space-y-1">
          <div role="group" aria-label="해석적 OTS 및 투샷 카메라 구도 프리셋" className="flex flex-wrap items-center gap-1">
            {ANALYTIC_THREE_D_SHOT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`story-3d-analytic-shot-${preset.id}`}
                onClick={() =>
                  onChangeState((prev) => solveAnalyticShotBlockingPreset(prev, preset.id).nextState)
                }
                className={`${BTN} border-accent/40 bg-accent-soft text-accent`}
              >
                <Camera className="size-3" aria-hidden="true" />
                <span>{preset.labelKo}</span>
              </button>
            ))}
          </div>
          <div role="group" aria-label="히치콕 돌리 줌 및 배우 간격 프리셋" className="flex flex-wrap items-center gap-1">
            {DOLLY_ZOOM_LENS_PRESETS.map((dz) => (
              <button
                key={dz.id}
                type="button"
                data-testid={`story-3d-dollyzoom-${dz.id}`}
                onClick={() =>
                  onChangeState((prev) => solveDollyZoomBlockingState(prev, dz.focalLengthMm).nextState)
                }
                className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
              >
                <Camera className="size-3 text-accent" aria-hidden="true" />
                <span>{dz.labelKo}</span>
              </button>
            ))}
            <button
              type="button"
              data-testid="story-3d-balance-actor-separation-btn"
              onClick={() =>
                onChangeState((prev) => balanceThreeDActorSeparationAndFraming(prev, effectiveMood).nextState)
              }
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <MoveHorizontal className="size-3 text-accent" aria-hidden="true" />
              <span>배우 간격·중심 정렬</span>
            </button>
            <button
              type="button"
              data-testid="story-3d-autoframe-headroom-btn"
              onClick={() => onChangeState((prev) => autoFrameThreeDHeadroomAndLeadRoom(prev).nextState)}
              className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
            >
              <Camera className="size-3 text-accent" aria-hidden="true" />
              <span>헤드룸·리드룸 보정</span>
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="story-3d-toggle-perspective-ruler-btn"
          aria-pressed={showPerspectiveRuler}
          onClick={() => setShowPerspectiveRuler((prev) => !prev)}
          className={`${BTN} ${showPerspectiveRuler ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2"}`}
        >
          <Compass className="size-3.5" aria-hidden="true" />
          <span>소실점 투시 자</span>
        </button>
        <button type="button" data-testid="story-3d-export-perspective-svg-btn" onClick={handleExportRulerSvg} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>투시 자(.svg)</span>
        </button>
        <button type="button" data-testid="story-3d-export-stage-glb-btn" onClick={handleExportStageGlb} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <Box className="size-3.5 text-accent" aria-hidden="true" />
          <span>3D 무대(.glb)</span>
        </button>
        <button type="button" data-testid="story-3d-export-openusda-btn" onClick={handleExportOpenUsda} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <Box className="size-3.5 text-accent" aria-hidden="true" />
          <span>OpenUSD(.usda)</span>
        </button>
        <button type="button" data-testid="story-3d-export-blender-py-btn" onClick={handleExportBlenderPy} title={`배우 최소 유격 ${rigTraj.minActorClearanceMeters}m`} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <FileCode2 className="size-3.5 text-accent" aria-hidden="true" />
          <span>블렌더 리그(.py)</span>
        </button>
        <button type="button" data-testid="story-3d-export-photometric-rig-btn" onClick={handleExportPhotometricRigJson} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <Lightbulb className="size-3.5 text-accent" aria-hidden="true" />
          <span>3점 조명 리그(.json)</span>
        </button>
        <button type="button" data-testid="story-3d-export-headroom-svg-btn" onClick={() => triggerStoryTextDownload(`headroom-leadroom-${state.focalLengthMm}mm.headroom.svg`, exportThreeDHeadroomLeadRoomGuideSvg(state), "image/svg+xml;charset=utf-8")} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>헤드룸 가이드(.svg)</span>
        </button>
      </div>
    </div>
  );
}
