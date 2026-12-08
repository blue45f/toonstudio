/**
 * 다중 캐릭터 합성 · Verlet 스프링 물리 · 3점 조명/비율 스튜디오 패널.
 *
 * `/studio/poser` 페이지에 직접 연결되어 1~4인 3D 스테이지 충돌 방지,
 * 5종 2인 상호작용 프리셋, 3D 소품 스냅 슬롯, 머리카락·의상 물리,
 * 3점 조명 동기화, 해부학 가이드 및 크로키 타이머를 제공한다.
 */

import { ArrowUpRight, Download, Eye, Layers, LocateFixed, ShieldCheck, Sun, Users, Wind } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { Link, useInRouterContext } from "react-router-dom";

import {
  CROQUIS_TIMER_PRESETS,
  DEFAULT_SPRING_PARAMS,
  INTERACTION_PRESETS,
  LIGHTING_MOOD_SPECS,
  MAX_HEAD_COUNT,
  MIN_HEAD_COUNT,
  STAGE_PROP_CATALOG,
  addActorToStage,
  applyInteractionPreset,
  attachPropToStage,
  buildCutLightingSync,
  buildStageExportSnapshot,
  createMultiActorStage,
  detectStageAabbOverlaps,
  removeActorFromStage,
  removePropFromStage,
  resolveStageCollisions,
  simulateSpringClothHair,
  updateActorProportion,
  type InteractionPresetId,
  type LightingMoodId,
  type MultiActorStageState,
  type PropSnapSlot,
  type SpringChainKind,
} from "./multi-actor-physics-compositor";
import { MultiActorPhysicsDisclosureDrawers } from "./MultiActorPhysicsDisclosureDrawers";
import { MultiActorStageSvgPreview } from "./MultiActorStageSvgPreview";
import {
  HAND_QUICK_GRIP_PRESETS,
  syncMultiHandPoseTargets,
  type MultiHandGripPresetId,
  type MultiHandSyncMode,
} from "../bg3d/studio-head-guide-and-hand-sync";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const LIGHTING_MOOD_IDS: readonly LightingMoodId[] = [
  "morning-sun",
  "sunset-backlight",
  "night-neon",
  "indoor-fluorescent",
];

export interface MultiActorPhysicsCompositorPanelProps {
  readonly isKo: boolean;
  readonly externalLightingMoodRequest?: { readonly moodId: LightingMoodId; readonly nonce: number };
  readonly externalHandGripRequest?: { readonly gripId: MultiHandGripPresetId; readonly syncAllActors: boolean; readonly nonce: number };
  readonly onApplyPrimaryProportion?: (payload: {
    readonly headCount: number;
    readonly heightCm: number;
    readonly shoulderWidth: number;
  }) => void;
}

function SafeRouteLink({
  to,
  testId,
  className,
  children,
}: {
  readonly to: string;
  readonly testId: string;
  readonly className: string;
  readonly children: ReactNode;
}): ReactElement {
  return useInRouterContext() ? (
    <Link to={to} data-testid={testId} className={className}>
      {children}
    </Link>
  ) : (
    <a href={to} data-testid={testId} className={className}>
      {children}
    </a>
  );
}

export function MultiActorPhysicsCompositorPanel({
  isKo,
  externalLightingMoodRequest,
  externalHandGripRequest,
  onApplyPrimaryProportion,
}: MultiActorPhysicsCompositorPanelProps): ReactElement {
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);

  const [stage, setStage] = useState<MultiActorStageState>(() =>
    createMultiActorStage({ presetId: "face-to-face", actorCount: 2 }),
  );
  const [windSpeedMs, setWindSpeedMs] = useState<number>(DEFAULT_SPRING_PARAMS.windSpeedMs);
  const [windAngleDeg, setWindAngleDeg] = useState<number>(DEFAULT_SPRING_PARAMS.windAngleDeg);
  const [gravityMs2, setGravityMs2] = useState<number>(DEFAULT_SPRING_PARAMS.gravityMs2);
  const [stiffness, setStiffness] = useState<number>(DEFAULT_SPRING_PARAMS.stiffness);
  const [damping, setDamping] = useState<number>(DEFAULT_SPRING_PARAMS.damping);
  const [enabledChains, setEnabledChains] = useState<readonly SpringChainKind[]>(
    DEFAULT_SPRING_PARAMS.enabledChains,
  );
  const [lightingMood, setLightingMood] = useState<LightingMoodId>("morning-sun");
  const [anatomyGuideEnabled, setAnatomyGuideEnabled] = useState<boolean>(false);

  const [selectedPropCatalogId, setSelectedPropCatalogId] = useState<string>(
    STAGE_PROP_CATALOG[0]?.catalogId ?? "cafe-round-table",
  );
  const [selectedSnapSlot, setSelectedSnapSlot] = useState<PropSnapSlot>("floorSnap");

  const [croquisPresetId, setCroquisPresetId] = useState<"30s" | "60s" | "120s">("60s");
  const [croquisRemainingSec, setCroquisRemainingSec] = useState<number>(60);
  const [croquisRunning, setCroquisRunning] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string>("");
  const [multiHandGrip, setMultiHandGrip] = useState<MultiHandGripPresetId>("open-hand");
  const [multiHandMode, setMultiHandMode] = useState<MultiHandSyncMode>("mirrored");
  const [dioramaPreset, setDioramaPreset] = useState<"classroom" | "cafe" | "alley" | "office">("classroom");
  const [dioramaTransform, setDioramaTransform] = useState<{
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yawDeg: number;
    readonly scale: number;
  }>({ x: 0, y: 0, z: 0, yawDeg: 0, scale: 1 });

  useEffect(() => {
    void import("../wasm64-runtime-bridge/wasm64-extended-suite-loader")
      .then((m) => m.warmStudioWasm64ExtendedSuiteRuntime())
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!externalLightingMoodRequest || externalLightingMoodRequest.nonce <= 0) return;
    setLightingMood(externalLightingMoodRequest.moodId);
  }, [externalLightingMoodRequest]);

  useEffect(() => {
    if (!externalHandGripRequest || externalHandGripRequest.nonce <= 0) return;
    setMultiHandGrip(externalHandGripRequest.gripId);
    setMultiHandMode(externalHandGripRequest.syncAllActors ? "parallel" : "mirrored");
  }, [externalHandGripRequest]);

  const syncedHandPlan = useMemo(
    () => syncMultiHandPoseTargets({
      presetId: multiHandGrip,
      syncMode: multiHandMode,
      targets: stage.actors.map((actor) => ({
        actorId: actor.id,
        actorLabel: isKo ? actor.labelKo : actor.labelEn,
        side: "both" as const,
      })),
    }),
    [isKo, stage.actors, multiHandGrip, multiHandMode],
  );

  useEffect(() => {
    if (!croquisRunning) return;
    const timer = window.setInterval(() => {
      setCroquisRemainingSec((prev) => {
        if (prev <= 1) {
          setCroquisRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [croquisRunning]);

  const selectedActor =
    stage.actors.find((actor) => actor.id === stage.selectedActorId) ?? stage.actors[0];

  const remainingCollisions = useMemo(
    () => detectStageAabbOverlaps(stage.actors, stage.props).length,
    [stage.actors, stage.props],
  );

  const springPhysics = useMemo(() => {
    const actor = selectedActor ?? createMultiActorStage({ actorCount: 1 }).actors[0];
    if (!actor) throw new Error("Default stage actor missing");
    return simulateSpringClothHair(actor, {
      windAngleDeg,
      windSpeedMs,
      gravityMs2,
      stiffness,
      damping,
      enabledChains,
    });
  }, [selectedActor, windAngleDeg, windSpeedMs, gravityMs2, stiffness, damping, enabledChains]);

  const lighting = useMemo(() => buildCutLightingSync(stage, lightingMood), [stage, lightingMood]);

  const exportSnapshot = useMemo(
    () => buildStageExportSnapshot({ stage, springPhysics, lighting, anatomyGuideEnabled }),
    [stage, springPhysics, lighting, anatomyGuideEnabled],
  );

  const activePreset =
    INTERACTION_PRESETS.find((preset) => preset.id === stage.presetId) ?? INTERACTION_PRESETS[0];

  const handleSelectPreset = (presetId: InteractionPresetId) => {
    setStage((prev) => applyInteractionPreset(prev, presetId).stage);
  };

  const handleUpdateHeadCount = (nextHeadCount: number) => {
    if (!selectedActor) return;
    const solved = updateActorProportion(stage, selectedActor.id, { headCount: nextHeadCount });
    setStage(solved.stage);
    const updated = solved.stage.actors.find((item) => item.id === selectedActor.id);
    if (updated && onApplyPrimaryProportion) {
      onApplyPrimaryProportion({
        headCount: updated.proportion.headCount,
        heightCm: updated.proportion.heightCm,
        shoulderWidth: updated.proportion.shoulderRatio,
      });
    }
  };

  const handleToggleChain = (kind: SpringChainKind) => {
    setEnabledChains((prev) => {
      if (prev.includes(kind)) {
        return prev.length > 1 ? prev.filter((item) => item !== kind) : prev;
      }
      return [...prev, kind];
    });
  };

  const handleSelectCroquisPreset = (id: "30s" | "60s" | "120s") => {
    const found = CROQUIS_TIMER_PRESETS.find((item) => item.id === id);
    if (!found) return;
    setCroquisPresetId(id);
    setCroquisRemainingSec(found.seconds);
    setCroquisRunning(false);
  };

  const handleExportJson = () => {
    const json = JSON.stringify(exportSnapshot, null, 2);
    try {
      if (typeof URL.createObjectURL === "function") {
        const blob = new Blob([json], { type: "application/json" });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = `toonstudio-multi-actor-stage-${stage.presetId}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(href);
      }
    } catch {
      // 다운로드 API 미지원 환경에서도 상태 안내를 유지한다.
    }
    setExportStatus(
      pickLang(
        `스테이지 JSON 준비됨 (${exportSnapshot.actorCount}인 · 소품 ${exportSnapshot.propCount}개 · SpringBone ${springPhysics.chains.length}체인)`,
        `Stage JSON exported (${exportSnapshot.actorCount} actors · ${exportSnapshot.propCount} props · ${springPhysics.chains.length} SpringBone chains)`,
      ),
    );
  };

  return (
    <section
      data-testid="multi-actor-physics-compositor"
      aria-label={pickLang(
        "다중 캐릭터 3D 합성 · 스프링 물리 · 조명 비율 스튜디오",
        "Multi-actor 3D stage, spring physics, and lighting studio",
      )}
      className="atelier-surface-card flex w-full flex-col gap-3 rounded-2xl border border-line bg-card p-3 shadow-[var(--atelier-elevation-dock)] sm:p-4 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Users size={16} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden />
            <h2 className="text-sm font-semibold text-fg">
              {pickLang("3D 다중 캐릭터 합성 · 스프링 물리 스튜디오", "3D Multi-Actor Stage & Spring Physics Studio")}
            </h2>
            <span
              data-testid="multi-actor-collision-badge"
              className={`inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums ${
                remainingCollisions === 0 ? "text-good" : "text-bad"
              }`}
            >
              <ShieldCheck size={13} strokeWidth={1.75} aria-hidden />
              <span>{pickLang(`충돌 ${remainingCollisions}건`, `${remainingCollisions} collisions`)}</span>
            </span>
          </div>
          <p className="text-xs text-fg-2">
            {activePreset ? (isKo ? activePreset.summaryKo : activePreset.summaryEn) : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <SafeRouteLink
            to="/studio/easy-comic"
            testId="multi-actor-link-easy-comic"
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:border-accent hover:text-fg ${MOTION_PRESS}`}
          >
            <span>{pickLang("쉬운 웹툰 제작실", "Easy Comic Studio")}</span>
            <ArrowUpRight size={13} aria-hidden />
          </SafeRouteLink>
          <SafeRouteLink
            to="/studio/bg3d"
            testId="multi-actor-link-bg3d"
            className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 hover:border-accent hover:text-fg ${MOTION_PRESS}`}
          >
            <span>{pickLang("3D 배경 스테이지", "3D Background Stage")}</span>
            <ArrowUpRight size={13} aria-hidden />
          </SafeRouteLink>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="flex flex-col gap-2.5 xl:col-span-7">
          <MultiActorStageSvgPreview
            isKo={isKo}
            stage={stage}
            springPhysics={springPhysics}
            lighting={lighting}
            anatomyGuideEnabled={anatomyGuideEnabled}
            onSelectActor={(actorId) => setStage((prev) => ({ ...prev, selectedActorId: actorId }))}
          />
          <div
            data-testid="multi-actor-lighting-readout"
            className="atelier-surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs tabular-nums text-fg-2"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
              <Sun size={14} className="text-warn" aria-hidden />
              <span>{isKo ? lighting.labelKo : lighting.labelEn}</span>
            </span>
            <span>
              {`Key ${lighting.lights[0].kelvin}K (${lighting.lights[0].azimuthDeg}°/${lighting.lights[0].elevationDeg}°) · Fill ${lighting.lights[1].kelvin}K · Rim ${lighting.lights[2].kelvin}K`}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-3 xl:col-span-5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("2인 상호작용 프리셋", "Two-Actor Interaction Presets")}
            </span>
            <div role="group" aria-label={pickLang("2인 상호작용 포즈 프리셋", "Two-actor interaction presets")} className="fx-swipe-snap-rail min-w-0 max-w-full items-center gap-1.5 pb-0.5 pr-6">
              {INTERACTION_PRESETS.map((preset) => {
                const active = stage.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`interaction-preset-${preset.id}`}
                    aria-pressed={active}
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`min-h-11 shrink-0 rounded-lg border px-2.5 py-1.5 text-xs ${
                      active
                        ? "!border-accent bg-accent font-semibold text-on-accent"
                        : "border-line bg-card font-medium text-fg-2 hover:border-line-strong hover:text-fg"
                    } ${MOTION_PRESS}`}
                  >
                    {isKo ? preset.labelKo : preset.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedActor ? (
            <div className="atelier-surface-card flex flex-col gap-1.5 rounded-lg border border-line bg-card p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div role="group" aria-label={pickLang("편집 캐릭터 선택", "Select actor")} className="flex flex-wrap gap-1">
                  {stage.actors.map((actor) => {
                    const active = actor.id === selectedActor.id;
                    return (
                      <button
                        key={actor.id}
                        type="button"
                        data-testid={`select-stage-actor-${actor.id}`}
                        aria-pressed={active}
                        onClick={() => setStage((prev) => ({ ...prev, selectedActorId: actor.id }))}
                        className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                          active
                            ? "border-accent bg-accent-soft font-semibold text-accent"
                            : "border-line bg-panel text-fg-2 hover:text-fg"
                        } ${MOTION_PRESS}`}
                      >
                        {isKo ? actor.labelKo : actor.labelEn}
                      </button>
                    );
                  })}
                </div>
                <span data-testid="selected-actor-proportion-readout" className="font-mono text-xs font-semibold tabular-nums text-fg">
                  {pickLang(
                    `${selectedActor.proportion.headCount.toFixed(1)}등신 · ${selectedActor.proportion.heightCm}cm`,
                    `${selectedActor.proportion.headCount.toFixed(1)} heads · ${selectedActor.proportion.heightCm}cm`,
                  )}
                </span>
              </div>

              <label className="flex flex-col gap-1 text-xs text-fg-2">
                <span>{pickLang("등신 비율 (5.0 SD ~ 8.0 리얼)", "Body Proportion (5.0 SD – 8.0 Realistic)")}</span>
                <input
                  type="range"
                  data-testid="actor-headcount-slider"
                  min={MIN_HEAD_COUNT}
                  max={MAX_HEAD_COUNT}
                  step={0.1}
                  value={selectedActor.proportion.headCount}
                  onChange={(event) => handleUpdateHeadCount(Number(event.target.value))}
                  className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
                />
              </label>
            </div>
          ) : null}

          <div className="atelier-surface-card grid grid-cols-1 gap-2 rounded-lg border border-line bg-card p-2.5 sm:grid-cols-3">
            <div className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex items-center justify-between gap-1">
                <label htmlFor="multi-actor-wind-speed" className="inline-flex items-center gap-1">
                  <Wind size={13} aria-hidden />
                  <span>{pickLang("바람", "Wind")}</span>
                </label>
                <strong className="font-mono tabular-nums text-fg">{`${windSpeedMs.toFixed(1)}m/s`}</strong>
              </div>
              <input
                id="multi-actor-wind-speed"
                type="range"
                data-testid="spring-wind-speed-slider"
                min={0}
                max={18}
                step={0.5}
                value={windSpeedMs}
                onChange={(event) => setWindSpeedMs(Number(event.target.value))}
                className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
              />
            </div>

            <div className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex items-center justify-between gap-1">
                <label htmlFor="multi-actor-gravity">{pickLang("중력", "Gravity")}</label>
                <strong className="font-mono tabular-nums text-fg">{gravityMs2.toFixed(1)}</strong>
              </div>
              <input
                id="multi-actor-gravity"
                type="range"
                data-testid="spring-gravity-slider"
                min={2}
                max={16}
                step={0.5}
                value={gravityMs2}
                onChange={(event) => setGravityMs2(Number(event.target.value))}
                className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
              />
            </div>

            <div className="flex flex-col gap-1 text-xs text-fg-2">
              <div className="flex items-center justify-between gap-1">
                <label htmlFor="multi-actor-stiffness">{pickLang("스프링 강성", "Stiffness")}</label>
                <strong className="font-mono tabular-nums text-fg">{stiffness.toFixed(2)}</strong>
              </div>
              <input
                id="multi-actor-stiffness"
                type="range"
                data-testid="spring-stiffness-slider"
                min={0.1}
                max={1.0}
                step={0.05}
                value={stiffness}
                onChange={(event) => setStiffness(Number(event.target.value))}
                className="min-h-11 w-full accent-[var(--ui-palette-accent)]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-fg-2">
              {pickLang("3점 컷 조명 동기화", "3-Point Cut Lighting Mood")}
            </span>
            <div role="group" aria-label={pickLang("3점 컷 조명 분위기", "3-point lighting mood")} className="fx-swipe-snap-rail min-w-0 max-w-full items-center gap-1.5 pb-0.5 pr-6">
              {LIGHTING_MOOD_IDS.map((moodId) => {
                const spec = LIGHTING_MOOD_SPECS[moodId];
                const active = lightingMood === moodId;
                return (
                  <button
                    key={moodId}
                    type="button"
                    data-testid={`lighting-mood-${moodId}`}
                    aria-pressed={active}
                    onClick={() => setLightingMood(moodId)}
                    className={`min-h-11 shrink-0 rounded-lg border px-3 py-1.5 text-xs ${
                      active
                        ? "!border-accent bg-accent-soft font-semibold text-accent"
                        : "border-line bg-card font-medium text-fg-2 hover:border-line-strong hover:text-fg"
                    } ${MOTION_PRESS}`}
                  >
                    {isKo ? spec.labelKo : spec.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="toggle-anatomy-guide-btn"
              aria-pressed={anatomyGuideEnabled}
              onClick={() => setAnatomyGuideEnabled((prev) => !prev)}
              className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold ${
                anatomyGuideEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
              } ${MOTION_PRESS}`}
            >
              <Eye size={14} aria-hidden />
              <span>{pickLang("근육·관절 가이드", "Muscle & Joint Guide")}</span>
            </button>

            <button
              type="button"
              data-testid="export-stage-json-btn"
              onClick={handleExportJson}
              className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent px-3 py-2 text-xs font-semibold text-on-accent hover:opacity-90 ${MOTION_PRESS}`}
            >
              <Download size={14} aria-hidden />
              <span>{pickLang("스테이지 JSON 내보내기", "Export Stage JSON")}</span>
            </button>
          </div>

          {exportStatus ? (
            <p role="status" data-testid="multi-actor-export-status" className="text-xs text-fg-2">
              {exportStatus}
            </p>
          ) : null}
        </div>
      </div>

      <details data-testid="compositor-multi-hand-and-graph-details" className="rounded-xl border border-line bg-panel px-3 py-2">
        <summary className="min-h-11 flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-fg-2 hover:text-fg">
          <span>{pickLang("다중 3D 손 동시 포징 · 통합 공간 정렬", "Multi-Hand Simultaneous Posing & Stage Alignment")}</span>
          <span className="tabular-nums text-fg-3">
            {pickLang(`${syncedHandPlan.syncedActorCount}쌍 손 동기화됨`, `${syncedHandPlan.syncedActorCount} hand pairs synced`)}
          </span>
        </summary>
        <div className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {HAND_QUICK_GRIP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`compositor-hand-grip-${preset.id}`}
                aria-pressed={multiHandGrip === preset.id}
                onClick={() => setMultiHandGrip(preset.id)}
                className={`min-h-11 rounded-lg border px-2.5 text-xs ${
                  multiHandGrip === preset.id
                    ? "border-accent bg-accent-soft font-semibold text-accent"
                    : "border-line bg-card text-fg-2 hover:text-fg"
                } ${MOTION_PRESS}`}
              >
                {pickLang(preset.labelKo, preset.labelEn)}
              </button>
            ))}
            <button
              type="button"
              data-testid="compositor-hand-sync-mode-btn"
              onClick={() => setMultiHandMode((prev) => (prev === "mirrored" ? "parallel" : "mirrored"))}
              className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
            >
              {multiHandMode === "mirrored" ? pickLang("대칭(Mirror) 모드", "Mirror Mode") : pickLang("동일(Parallel) 모드", "Parallel Mode")}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="compositor-unified-side-by-side-btn"
              onClick={() => setStage((prev) => resolveStageCollisions({
                ...prev,
                actors: prev.actors.map((actor, idx) => ({
                  ...actor,
                  position: [Number(((idx - (prev.actors.length - 1) / 2) * 0.9).toFixed(3)), 0, 0],
                  yawDeg: 0,
                })),
              }).stage)}
              className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
            >
              {pickLang("나란히 정렬(Y=0)", "Side-by-Side Align (Y=0)")}
            </button>
            <button
              type="button"
              data-testid="compositor-unified-separate-btn"
              onClick={() => setStage((prev) => resolveStageCollisions(prev).stage)}
              className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
            >
              {pickLang("겹침 충돌 띄우기", "Separate Overlaps")}
            </button>
          </div>
          <div className="mt-1 space-y-2 border-t border-line pt-2" data-testid="compositor-diorama-placement-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
                <Layers size={13} aria-hidden />
                <span>{pickLang("배경 디오라마 자유 배치 (같은 3D 공간)", "Background Diorama Free Placement")}</span>
              </span>
              <select
                aria-label={pickLang("배경 디오라마 프리셋", "Background diorama preset")}
                data-testid="compositor-diorama-preset-select"
                value={dioramaPreset}
                onChange={(e) => setDioramaPreset(e.currentTarget.value as typeof dioramaPreset)}
                className="min-h-9 rounded-lg border border-line bg-card px-2 text-xs text-fg"
              >
                <option value="classroom">{pickLang("학교 교실", "Classroom")}</option>
                <option value="cafe">{pickLang("카페 실내", "Cafe Interior")}</option>
                <option value="office">{pickLang("오피스", "Office")}</option>
                <option value="alley">{pickLang("도시 골목", "City Alley")}</option>
              </select>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {([
                { key: "x", label: "X (m)", step: 0.1, min: -12, max: 12 },
                { key: "y", label: "Y (m)", step: 0.1, min: -4, max: 6 },
                { key: "z", label: "Z (m)", step: 0.1, min: -12, max: 12 },
                { key: "yawDeg", label: pickLang("회전 (°)", "Yaw (°)"), step: 5, min: -180, max: 180 },
                { key: "scale", label: pickLang("크기 (×)", "Scale (×)"), step: 0.05, min: 0.5, max: 2.5 },
              ] as const).map((field) => (
                <label key={field.key} className="flex flex-col gap-0.5 text-xs text-fg-3">
                  <span>{field.label}</span>
                  <input
                    type="number"
                    step={field.step}
                    min={field.min}
                    max={field.max}
                    aria-label={field.label}
                    data-testid={`compositor-diorama-${field.key}`}
                    value={dioramaTransform[field.key]}
                    onChange={(event: FormEvent<HTMLInputElement>) => {
                      const val = Number(event.currentTarget.value);
                      if (!Number.isFinite(val)) return;
                      setDioramaTransform((prev) => ({ ...prev, [field.key]: val }));
                    }}
                    className="min-h-9 w-full rounded-lg border border-line bg-card px-2 text-xs tabular-nums text-fg"
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="compositor-diorama-ground-snap-btn"
                onClick={() => {
                  setDioramaTransform((prev) => ({ ...prev, y: 0 }));
                  setStage((prev) => ({
                    ...prev,
                    actors: prev.actors.map((actor) => ({ ...actor, position: [actor.position[0], 0, actor.position[2]] })),
                  }));
                  setExportStatus(pickLang("배경과 출연진 바닥 높이(Y=0)를 맞췄어요.", "Aligned diorama and cast to floor Y=0."));
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:text-fg ${MOTION_PRESS}`}
              >
                <LocateFixed size={13} aria-hidden />
                <span>{pickLang("배경·캐릭터 바닥 자동 맞춤 (Y=0)", "Ground Stage & Cast (Y=0)")}</span>
              </button>
              <button
                type="button"
                data-testid="compositor-handoff-to-bg3d-btn"
                onClick={() => {
                  try {
                    window.sessionStorage.setItem("toonstudio.stage.poser-bg3d-handoff", JSON.stringify({
                      dioramaPreset,
                      dioramaTransform,
                      actorCount: stage.actors.length,
                      actors: stage.actors.map((a) => ({ id: a.id, position: a.position, yawDeg: a.yawDeg })),
                      lightingMood,
                      savedAt: Date.now(),
                    }));
                    setExportStatus(pickLang("통합 3D 무대 배치를 세션에 전달했어요. 3D 배경 스테이지에서 이어서 편집하세요.", "Staged layout in session for 3D Background Stage."));
                  } catch {
                    setExportStatus(pickLang("세션 전달을 저장하지 못했어요.", "Could not write session handoff."));
                  }
                }}
                className={`inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent/45 bg-accent-soft px-2.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent ${MOTION_PRESS}`}
              >
                <span>{pickLang("3D 배경 편집기로 배치 전달", "Send Layout to BG3D")}</span>
              </button>
            </div>
          </div>
        </div>
      </details>

      <MultiActorPhysicsDisclosureDrawers
        isKo={isKo}
        stage={stage}
        selectedActor={selectedActor}
        springPhysics={springPhysics}
        selectedPropCatalogId={selectedPropCatalogId}
        selectedSnapSlot={selectedSnapSlot}
        windAngleDeg={windAngleDeg}
        damping={damping}
        enabledChains={enabledChains}
        croquisPresetId={croquisPresetId}
        croquisRemainingSec={croquisRemainingSec}
        croquisRunning={croquisRunning}
        onAddActor={() => setStage((prev) => addActorToStage(prev).stage)}
        onRemoveSelectedActor={() => {
          if (!selectedActor) return;
          setStage((prev) => removeActorFromStage(prev, selectedActor.id).stage);
        }}
        onResolveCollisions={() => setStage((prev) => resolveStageCollisions(prev).stage)}
        onChangeShoulderRatio={(ratio) => {
          if (!selectedActor) return;
          setStage((prev) => updateActorProportion(prev, selectedActor.id, { shoulderRatio: ratio }).stage);
        }}
        onChangeLimbRatio={(ratio) => {
          if (!selectedActor) return;
          setStage((prev) => updateActorProportion(prev, selectedActor.id, { limbRatio: ratio }).stage);
        }}
        onSelectPropCatalogId={setSelectedPropCatalogId}
        onSelectSnapSlot={setSelectedSnapSlot}
        onAttachProp={() =>
          setStage((prev) =>
            attachPropToStage(prev, {
              catalogId: selectedPropCatalogId,
              snapSlot: selectedSnapSlot,
              actorId: prev.selectedActorId,
            }).stage,
          )
        }
        onRemoveProp={(propId) => setStage((prev) => removePropFromStage(prev, propId).stage)}
        onChangeWindAngle={setWindAngleDeg}
        onChangeDamping={setDamping}
        onToggleChain={handleToggleChain}
        onSelectCroquisPreset={handleSelectCroquisPreset}
        onToggleCroquisRunning={() => setCroquisRunning((prev) => !prev)}
        onResetCroquis={() => {
          const found = CROQUIS_TIMER_PRESETS.find((item) => item.id === croquisPresetId);
          setCroquisRunning(false);
          setCroquisRemainingSec(found?.seconds ?? 60);
        }}
      />
    </section>
  );
}
