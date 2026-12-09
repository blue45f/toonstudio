"use no memo";
import { Compass, Eye, EyeOff, Film, MessageSquarePlus, Network, PenTool, SunMedium, Wand2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { getSharedShaderPipelinePrewarmer } from "@/shared/runtime/shader-pipeline-prewarmer";

import { stageUnified3dCameraGuide } from "../ai/studio-comfy-lineart-guide-bridge";
import { CHARACTER_CAMERA_FOCAL_PRESETS } from "../character-shaper/character-camera-optics-metrics";
import { STUDIO_3D_ACTION_LABELS } from "../studio-3d-ui/studio-3d-terminology";

import { StudioShotReverseCameraDropper } from "./StudioShotReverseCameraDropper";

import {
  computeStageCameraMatrixTransform,
  type StageCameraAngleId,
  type StageCameraLensCategoryId,
  type StageCameraOrbitDirId,
  type StageCameraShotSizeId,
} from "./studio-bg3d-camera-matrix";
import { StudioUnifiedStageCameraMatrixPanel } from "./StudioUnifiedStageCameraMatrixPanel";
import { STUDIO_BG3D_COMPOSITION_LENSES } from "./studio-bg3d-lens-composition";
import {
  STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS,
  type StudioBg3dWebtoonAtmospherePreset,
  type StudioBg3dWebtoonAtmospherePresetId,
} from "./studio-bg3d-lighting-studio";
import {
  STUDIO_STAGE_FORESHORTENING_PRESETS,
  computeForeshorteningCameraPlan,
} from "./studio-stage-anatomy-croquis";
import {
  STUDIO_STAGE_COMIC_EMOTION_SYMBOLS,
  STUDIO_STAGE_COMIC_PANEL_BEATS,
  buildCharacterGazeJointOverrides,
  projectComicOverlayAnchorsToNormalizedCut,
  solveCharacterGazeTrackingAngles,
  type ComicEmotionSymbolId,
  type ComicPanelBeatPreset,
} from "./studio-stage-comic-cut-director";
import {
  computeFocalCoupledOutlineWidthPx,
  verticalFovDegToFocalLengthMm,
} from "./studio-stage-focal-ink-coupling";
import {
  STUDIO_STAGE_ACTING_POSE_PRESETS,
  STUDIO_STAGE_EXPRESSION_PRESETS,
  buildStageExpressionMorphWeights,
  buildStagePoseJointOverrides,
} from "./studio-stage-pose-presets";
import { QUICK_CAMERA_ANGLES, type StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

import type { Bg3dWallCutawayConfig } from "./studio-bg3d-wall-cutaway-runtime";

import { StageDialogueAxisGuard } from "./StageDialogueAxisGuard";
import { StudioBg3dPerspectiveSyncControl } from "./StudioBg3dPerspectiveSyncControl";
import { suggestScrollBalloonOrder } from "./studio-stage-continuity";

type StageCastModels = NonNullable<StudioUnifiedStageHostLike["customModels"]>;

interface StageCameraSectionProps {
  readonly sceneCastModels: StageCastModels;
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly currentFov: number;
  readonly twoPointActive: boolean;
  readonly wallCutawayConfig?: Bg3dWallCutawayConfig;
  readonly onToggleWallCutaway?: () => void;
  readonly activeAtmosphereId?: StudioBg3dWebtoonAtmospherePresetId | null;
  readonly onApplyAtmosphere?: (preset: StudioBg3dWebtoonAtmospherePreset) => void;
}

/** 통합 3D 스테이지 3단계: 카메라·35mm 단렌즈·만화 컷 구도 감독·분위기 조명 섹션. */
export function StudioUnifiedStageShotSection({
  h,
  sceneCastModels,
  busy,
  currentFov,
  twoPointActive,
  wallCutawayConfig,
  onToggleWallCutaway,
  activeAtmosphereId,
  onApplyAtmosphere,
}: StageCameraSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [activeBeatId, setActiveBeatId] = useState<string | null>(null);
  const [matrixShot, setMatrixShot] = useState<StageCameraShotSizeId>("bust");
  const [matrixAngle, setMatrixAngle] = useState<StageCameraAngleId>("eye-level");
  const [matrixOrbit, setMatrixOrbit] = useState<StageCameraOrbitDirId>("front-left");
  const [matrixLens, setMatrixLens] = useState<StageCameraLensCategoryId>("standard");

  useEffect(() => {
    getSharedShaderPipelinePrewarmer().scheduleIdlePrewarm();
  }, []);

  const applyCameraMatrix = (patch: Partial<{
    readonly shotId: StageCameraShotSizeId;
    readonly angleId: StageCameraAngleId;
    readonly orbitId: StageCameraOrbitDirId;
    readonly lensId: StageCameraLensCategoryId;
  }>) => {
    const nextShot = patch.shotId ?? matrixShot;
    const nextAngle = patch.angleId ?? matrixAngle;
    const nextOrbit = patch.orbitId ?? matrixOrbit;
    const nextLens = patch.lensId ?? matrixLens;
    setMatrixShot(nextShot);
    setMatrixAngle(nextAngle);
    setMatrixOrbit(nextOrbit);
    setMatrixLens(nextLens);

    const subject = h.selectedCustomModel;
    const subjectCenter: readonly [number, number, number] | undefined = subject?.position
      ? [subject.position[0] ?? 0, subject.position[1] ?? 0, subject.position[2] ?? 0]
      : undefined;
    const subjectHeight = (subject?.scale?.[1] ?? 1) * 1.7;
    const camTransform = computeStageCameraMatrixTransform({
      shotId: nextShot,
      angleId: nextAngle,
      orbitId: nextOrbit,
      lensId: nextLens,
      subjectCenter,
      subjectHeightMeters: subjectHeight,
    });
    const baseCamera = (h.sceneBaseDocument?.camera as Record<string, unknown> | undefined) ?? {};
    const nextView = {
      ...baseCamera,
      position: [...camTransform.position] as [number, number, number],
      target: [...camTransform.target] as [number, number, number],
      fovDegrees: camTransform.fovDegrees,
    };
    const viewportApi = (
      h.viewportApiRef as { readonly current?: { readonly applyView?: (view: unknown) => boolean } | null } | undefined
    )?.current;
    viewportApi?.applyView?.(nextView);
    const commitCamera = h.commitCameraViewCommand as ((view: unknown, label?: string) => void) | undefined;
    commitCamera?.(nextView, "4축 카메라 구도");
    h.updateCameraLens?.((prev) => ({
      ...prev,
      position: [...camTransform.position],
      target: [...camTransform.target],
      fovDegrees: camTransform.fovDegrees,
    }));
  };

  const foreshorteningPlan = useMemo(
    () => computeForeshorteningCameraPlan(currentFov),
    [currentFov],
  );
  const equivalentFocalMm = useMemo(
    () => verticalFovDegToFocalLengthMm(currentFov),
    [currentFov],
  );

  const dialogueActors = [
    ...sceneCastModels.map((model) => ({ id: `model:${model.id}`, position: model.position, height: (model.scale?.[1] ?? 1) * 1.7 })),
    ...(h.sharedCharacters ?? []).map((actor) => ({ id: `shared:${actor.elementId}`, position: actor.stageTransform?.position, height: 1.7 })),
  ].filter((actor) => actor.position !== undefined)
    .sort((a, b) => a.id.localeCompare(b.id));
  const [actorA, actorB] = dialogueActors;
  const cameraPosition = h.sceneBaseDocument?.camera?.position;

  const applyGazeToSelectedActor = (mode: "camera" | "partner") => {
    const selected = h.selectedCustomModel;
    const joints = h.selectedModelJoints ?? [];
    if (!selected || joints.length === 0 || typeof h.updateCustomModelPose !== "function") return;

    const actorPos = selected.position ?? [0, 0, 0];
    const actorYaw = selected.rotation?.[1] ?? 0;
    const allModels = h.customModels ?? [];
    const partner = allModels.find((m) => m.id !== selected.id);
    const camPos = (h.sceneBaseDocument?.camera as { readonly position?: readonly [number, number, number] } | undefined)?.position
      ?? [0, 1.55, 2.8];

    const targetWorld: readonly [number, number, number] =
      mode === "partner" && partner?.position
        ? [partner.position[0], partner.position[1] + 1.52, partner.position[2]]
        : camPos;

    const gaze = solveCharacterGazeTrackingAngles({
      actorHeadWorld: [actorPos[0], actorPos[1] + 1.52, actorPos[2]],
      actorYawRadians: actorYaw,
      targetWorld,
    });
    const gazeOverrides = buildCharacterGazeJointOverrides(joints, gaze);
    if (gazeOverrides.length > 0) {
      const updatedKeys = new Set(gazeOverrides.map((item) => item.jointKey));
      h.updateCustomModelPose(selected.id, (current) => ({
        ...current,
        joints: [
          ...(current?.joints ?? []).filter((item) => !updatedKeys.has(item.jointKey)),
          ...gazeOverrides,
        ],
      }));
    }
  };

  const applyComicPanelBeat = (beat: ComicPanelBeatPreset) => {
    setActiveBeatId(beat.id);
    h.applyCameraPreset?.(beat.cameraPresetId);
    h.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: beat.fovDegrees }));
    if (beat.twoPointPerspective && !twoPointActive) {
      h.applyTwoPointPerspective?.();
    } else if (!beat.twoPointPerspective && twoPointActive) {
      h.resetTwoPointPerspective?.();
    }

    const selected = h.selectedCustomModel;
    const joints = h.selectedModelJoints ?? [];
    if (selected && joints.length > 0 && typeof h.updateCustomModelPose === "function") {
      const matchedPose = STUDIO_STAGE_ACTING_POSE_PRESETS.find((p) => p.id === beat.suggestedPoseId);
      if (matchedPose) {
        const poseOverrides = buildStagePoseJointOverrides(joints, matchedPose);
        if (poseOverrides.length > 0) {
          h.updateCustomModelPose(selected.id, () => ({ joints: poseOverrides }));
        }
      }
      if (beat.gazeTargetMode === "camera" || beat.gazeTargetMode === "partner") {
        applyGazeToSelectedActor(beat.gazeTargetMode);
      }
    }
  };

  return (
    <div className="divide-y divide-line">
      {/* 원클릭 웹툰 컷 구도 감독 + 시선 자동 추적 */}
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-comic-beats-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-comic-beats-heading" className="inline-flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <Film size={13} className="text-accent" aria-hidden />
            {bt("원클릭 만화 컷 구도 감독", "1-Click Comic Panel Staging")}
          </h3>
          <span className="text-xs font-semibold text-accent">{bt("카메라+시선 연동", "Cam + Gaze")}</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_STAGE_COMIC_PANEL_BEATS.map((beat) => {
            const active = activeBeatId === beat.id;
            return (
              <button
                key={beat.id}
                type="button"
                disabled={busy}
                aria-pressed={active}
                data-testid={`unified-comic-beat-${beat.id}`}
                onClick={() => applyComicPanelBeat(beat)}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-semibold text-accent">{beat.badgeKo}</span>
                <span className="text-xs font-semibold">{bt(beat.labelKo, beat.labelEn)}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy || !h.selectedCustomModel}
            data-testid="unified-gaze-camera-btn"
            onClick={() => applyGazeToSelectedActor("camera")}
            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:border-accent/55 hover:text-fg disabled:opacity-45 [word-break:keep-all]"
          >
            <Eye size={12} aria-hidden />
            {bt("선택 인물 카메라 응시", "Look at Camera")}
          </button>
          <button
            type="button"
            disabled={busy || !h.selectedCustomModel}
            data-testid="unified-gaze-partner-btn"
            onClick={() => applyGazeToSelectedActor("partner")}
            className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:border-accent/55 hover:text-fg disabled:opacity-45 [word-break:keep-all]"
          >
            <Eye size={12} aria-hidden />
            {bt("상대 인물 바라보기", "Look at Partner")}
          </button>
        </div>
        {actorA?.position && actorB?.position && cameraPosition ? (
          <StageDialogueAxisGuard
            key={JSON.stringify([h.cutWorkId, h.cutDocumentKey, actorA.id, actorB.id])}
            actorAWorld={actorA.position}
            actorBWorld={actorB.position}
            actorAHeightMeters={actorA.height}
            actorBHeightMeters={actorB.height}
            cameraPosition={cameraPosition}
            busy={busy}
          />
        ) : null}
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-lens-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-lens-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("웹툰 카메라 렌즈 · 원근 과장", "Camera Lens & Foreshortening")}
          </h3>
          <span
            data-testid="unified-lens-equivalent-readout"
            className="text-xs font-semibold tabular-nums text-fg-2"
          >
            ~{equivalentFocalMm}mm · {currentFov.toFixed(0)}° · ×{foreshorteningPlan.depthExaggerationRatio.toFixed(2)}
          </span>
        </div>

        <div className="mb-2 grid grid-cols-5 gap-1" role="group" aria-label={bt("35mm 광학 단렌즈 프리셋", "35mm Prime Lenses")}>
          {CHARACTER_CAMERA_FOCAL_PRESETS.map((focal) => {
            const active = Math.abs(currentFov - focal.fovDeg) < 1.2;
            return (
              <button
                key={focal.focalMm}
                type="button"
                disabled={busy}
                aria-pressed={active}
                data-testid={`unified-focal-preset-${focal.focalMm}`}
                title={`${focal.labelKo} (${focal.hintKo})`}
                onClick={() => {
                  h.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: focal.fovDeg }));
                }}
                className={cn(
                  "min-h-8 rounded-md border px-1 text-xs font-semibold tabular-nums transition-colors",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                {focal.focalMm}mm
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_BG3D_COMPOSITION_LENSES.map((lens) => {
            const active = Math.abs(currentFov - lens.fov) < 1.5;
            return (
              <button
                key={lens.fov}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  h.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: lens.fov }));
                }}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-semibold">
                  {lens.label} <span className="tabular-nums">{lens.fov}°</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          {STUDIO_STAGE_FORESHORTENING_PRESETS.slice(0, 2).map((preset) => {
            const active = Math.abs(currentFov - preset.verticalFovDeg) < 1.5;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                aria-pressed={active}
                data-testid={`unified-foreshortening-${preset.id}`}
                onClick={() => h.updateCameraLens?.((prev) => ({ ...prev, fovDegrees: preset.verticalFovDeg }))}
                className={cn(
                  "flex min-h-10 flex-col items-start justify-center rounded-lg border px-2.5 py-1 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-semibold text-accent">{preset.badgeKo}</span>
                <span className="text-xs font-semibold">{preset.labelKo}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-pressed={twoPointActive}
            disabled={busy}
            onClick={() => {
              if (twoPointActive) h.resetTwoPointPerspective?.();
              else h.applyTwoPointPerspective?.();
            }}
            className={cn(
              "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
              twoPointActive
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {bt("2점 투시 수직 고정", "2-Point Vertical Lock")}
          </button>
          {onToggleWallCutaway ? (
            <button
              type="button"
              aria-pressed={Boolean(wallCutawayConfig?.enabled)}
              onClick={onToggleWallCutaway}
              className={cn(
                "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                wallCutawayConfig?.enabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <EyeOff size={13} aria-hidden />
              {bt(STUDIO_3D_ACTION_LABELS.autoHideWalls, "Auto Wall Cutaway")}
            </button>
          ) : null}
        </div>
        {h.sceneBaseDocument?.camera ? (
          <StudioBg3dPerspectiveSyncControl
            camera={h.sceneBaseDocument.camera}
            exportAspectRatio={h.sceneBaseDocument.output?.exportAspectRatio ?? null}
            disabled={busy}
            compact
            onSyncCameraTo2dPerspective={h.onSyncCameraTo2dPerspective}
          />
        ) : null}
      </section>

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-angles-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-angles-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("구도 프리셋 · 컷 북마크", "Camera Angles & Saved Shots")}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={() => h.captureCurrentShot?.()}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-accent/50 bg-accent-soft px-2.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent"
          >
            {bt("+ 현재 구도 저장", "+ Save Shot")}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_CAMERA_ANGLES.map((angle) => (
            <button
              key={angle.id}
              type="button"
              disabled={busy}
              onClick={() => h.applyCameraPreset?.(angle.id)}
              className="min-h-10 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg [word-break:keep-all]"
            >
              {bt(angle.ko, angle.en)}
            </button>
          ))}
        </div>

        <StudioUnifiedStageCameraMatrixPanel
          matrixShot={matrixShot}
          matrixAngle={matrixAngle}
          matrixOrbit={matrixOrbit}
          matrixLens={matrixLens}
          busy={busy}
          onApply={applyCameraMatrix}
        />
        {Array.isArray(h.savedShots) && h.savedShots.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {h.savedShots.map((shot, idx: number) => (
              <button
                key={shot.id}
                type="button"
                onClick={() => h.applySavedShot?.(shot.id)}
                className="min-h-8 rounded-md border border-line bg-card px-2.5 text-xs font-semibold tabular-nums text-fg-2 hover:border-accent hover:text-accent"
              >
                {shot.name || `${bt("저장 컷", "Shot")} #${idx + 1}`}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <StudioShotReverseCameraDropper h={h} busy={busy} />

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-lighting-heading">
        <div className="mb-2 flex items-center gap-1.5">
          <SunMedium size={14} className="text-accent" aria-hidden />
          <h3 id="unified-stage-lighting-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("웹툰 시간대·분위기 조명", "Webtoon Atmosphere & Lighting")}
          </h3>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {STUDIO_BG3D_WEBTOON_ATMOSPHERE_PRESETS.map((preset) => {
            const active = activeAtmosphereId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => {
                  if (onApplyAtmosphere) onApplyAtmosphere(preset);
                  else h.applyWebtoonAtmospherePreset?.(preset);
                }}
                className={cn(
                  "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <span className="text-xs font-bold">{bt(preset.labelKo, preset.labelEn)}</span>
                <span className="text-xs text-fg-3">{bt(preset.weather.badgeKo, preset.weather.badgeEn)}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

interface StageInkSectionProps {
  readonly sceneCastModels: StageCastModels;
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly lineWidthPx: number;
  readonly controlIdPrefix: string;
  readonly onBakeToManuscriptCut?: () => void;
}

/** 통합 3D 스테이지 4단계: 실시간 선화·광학 초점 연동 펜 두께·만화 감정 기호·원고 굽기 섹션. */
export function StudioUnifiedStageInkSection({
  h,
  sceneCastModels,
  busy,
  lineWidthPx,
  controlIdPrefix,
  onBakeToManuscriptCut,
}: StageInkSectionProps) {
  const actorId = useAuthActorId();
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [emotionSymbolId, setEmotionSymbolId] = useState<ComicEmotionSymbolId>("none");
  const [guideStatus, setGuideStatus] = useState("");

  const focalCoupling = useMemo(() => {
    const cam = h.sceneBaseDocument?.camera as
      | {
          readonly position?: readonly [number, number, number];
          readonly target?: readonly [number, number, number];
          readonly fovDegrees?: number;
        }
      | undefined;
    return computeFocalCoupledOutlineWidthPx({
      verticalFovDeg: cam?.fovDegrees ?? 42,
      cameraPosition: cam?.position,
      cameraTarget: cam?.target,
    });
  }, [h.sceneBaseDocument?.camera]);

  const projectedOverlays = useMemo(() => {
    const customActors = sceneCastModels.map((m) => ({
      id: m.id,
      basePositionMeters: m.position ?? ([0, 0, 0] as const),
    }));
    const sharedActors = (h.sharedCharacters ?? []).map((sc) => ({
      id: sc.elementId,
      basePositionMeters: sc.stageTransform?.position ?? ([0, 0, 0] as const),
    }));
    const actors = [...customActors, ...sharedActors];
    if (actors.length === 0) return [];
    const cam = h.sceneBaseDocument?.camera as
      | {
          readonly position?: readonly [number, number, number];
          readonly target?: readonly [number, number, number];
          readonly fovDegrees?: number;
        }
      | undefined;
    return suggestScrollBalloonOrder(projectComicOverlayAnchorsToNormalizedCut({
      actors,
      cameraPosition: cam?.position ?? [0, 1.55, 3.2],
      cameraTarget: cam?.target ?? [0, 1.25, 0],
      verticalFovDeg: cam?.fovDegrees ?? 42,
      emotionSymbolId,
    }));
  }, [emotionSymbolId, sceneCastModels, h.sceneBaseDocument?.camera, h.sharedCharacters]);

  const handleSelectEmotionSymbol = (symbolId: ComicEmotionSymbolId, recommendedExpressionId: string) => {
    setEmotionSymbolId(symbolId);
    const selected = h.selectedCustomModel;
    const morphs = h.selectedModelMorphTargets ?? [];
    if (selected && morphs.length > 0 && typeof h.updateCustomModelMorph === "function") {
      const matched = STUDIO_STAGE_EXPRESSION_PRESETS.find((e) => e.id === recommendedExpressionId);
      if (matched) {
        const weights = buildStageExpressionMorphWeights(morphs, matched);
        h.updateCustomModelMorph(selected.id, () => ({ weights }));
      }
    }
  };

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-ink-style-heading">
        <div className="mb-2 flex items-center gap-1.5">
          <Compass size={14} className="text-accent" aria-hidden />
          <h3 id="unified-stage-ink-style-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("원고 컷 작화 출력 스타일", "Manuscript Output Style")}
          </h3>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            aria-pressed={!h.lineArtPreview && h.ltToneSettings?.type === "color"}
            onClick={() => {
              h.setLineArtPreview?.(false);
              h.updateLtToneSettings?.({ mode: "flat", type: "color", opacity: 1 });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("컬러+음영", "Color")}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(h.lineArtPreview) && h.ltToneSettings?.mode !== "none"}
            onClick={() => {
              h.setLineArtPreview?.(true);
              h.updateLtToneSettings?.({ mode: "cel", type: "grayscale", opacity: 0.92 });
              h.updateLtLineSettings?.({ enabled: true, depthEnabled: true, textureLineEnabled: false });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("선화+톤", "Line + Tone")}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(h.lineArtPreview) && h.ltToneSettings?.mode === "none"}
            onClick={() => {
              h.setLineArtPreview?.(true);
              h.updateLtToneSettings?.({ mode: "none" });
              h.updateLtLineSettings?.({ enabled: true, depthEnabled: true, textureLineEnabled: false });
            }}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("깨끗한 선화만", "Line Only")}
          </button>
        </div>

        <div className="mt-3">
          <label htmlFor={`${controlIdPrefix}-line-weight`} className="flex items-center justify-between text-xs text-fg-2">
            <span>{bt("외곽선 펜 두께", "Contour Line Weight")}</span>
            <span className="font-semibold tabular-nums text-fg">{lineWidthPx.toFixed(1)}px</span>
          </label>
          <input
            id={`${controlIdPrefix}-line-weight`}
            type="range"
            min={0.6}
            max={4.0}
            step={0.1}
            value={lineWidthPx}
            onChange={(event) =>
              h.updateLtLineSettings?.({
                enabled: true,
                widthPx: Number(event.currentTarget.value),
              })
            }
            className="mt-1 w-full accent-accent"
          />
          <button
            type="button"
            disabled={busy}
            data-testid="unified-ink-auto-focal-couple-btn"
            onClick={() =>
              h.updateLtLineSettings?.({
                enabled: true,
                widthPx: focalCoupling.recommendedWidthPx,
              })
            }
            className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold tabular-nums text-fg-2 transition-colors hover:border-accent/55 hover:bg-raised hover:text-fg disabled:opacity-45 [word-break:keep-all]"
          >
            <Wand2 size={12} className="text-accent" aria-hidden />
            {bt(focalCoupling.summaryKo, focalCoupling.summaryEn)}
          </button>
        </div>

        {onBakeToManuscriptCut ? (
          <button
            type="button"
            disabled={busy}
            onClick={onBakeToManuscriptCut}
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-xs font-bold text-on-accent transition-colors hover:bg-accent-2 disabled:opacity-45 [word-break:keep-all]"
          >
            <PenTool size={14} aria-hidden />
            {bt("배경+캐릭터 통합 컷 바로 굽기", "Bake Combined Stage to Cut")}
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy}
          data-testid="unified-stage-send-controlnet-guide-btn"
          onClick={() => {
            try {
              const cam = h.sceneBaseDocument?.camera;
              const staged = stageUnified3dCameraGuide({
                actorId,
                fovDegrees: cam?.fovDegrees,
                cameraPosition: cam?.position,
                cameraTarget: cam?.target,
                twoPointActive: Boolean(h.twoPointPerspectiveActive),
                actors: sceneCastModels.map((m) => ({
                  position: m.position,
                  heightMeters: (m.scale?.[1] ?? 1) * 1.7,
                })),
                cutLabel: h.cutDocumentKey,
              });
              setGuideStatus(bt(`ControlNet Lineart 가이드 전송됨 (${staged.width}×${staged.height})`, `Sent to ControlNet Lineart (${staged.width}×${staged.height})`));
            } catch (err) {
              setGuideStatus(err instanceof Error ? err.message : bt("가이드 전송 실패", "Guide handoff failed"));
            }
          }}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-bold text-accent transition-colors hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
        >
          <Network size={13} aria-hidden />
          {bt("현재 3D 카메라 구도 → ControlNet 가이드 전송", "Send 3D Camera Guide to ControlNet")}
        </button>
        {guideStatus ? (
          <p role="status" data-testid="unified-stage-controlnet-guide-status" className="mt-1.5 text-xs font-semibold text-fg-2">
            {guideStatus}
          </p>
        ) : null}
      </section>

      {/* 3D 머리 투영 기반 만화 감정 기호 · 말풍선 비침범 앵커 */}
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-comic-overlay-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-comic-overlay-heading" className="inline-flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <MessageSquarePlus size={13} className="text-accent" aria-hidden />
            {bt("만화 감정 기호 · 말풍선 가이드", "Comic Symbols & Balloon Anchors")}
          </h3>
          <span className="text-xs text-fg-3">{bt("얼굴 가림 방지", "Face-safe")}</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STUDIO_STAGE_COMIC_EMOTION_SYMBOLS.map((sym) => {
            const active = emotionSymbolId === sym.id;
            return (
              <button
                key={sym.id}
                type="button"
                disabled={busy}
                aria-pressed={active}
                data-testid={`unified-comic-symbol-${sym.id}`}
                onClick={() => handleSelectEmotionSymbol(sym.id, sym.recommendedExpressionId)}
                className={cn(
                  "min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                {bt(sym.labelKo, sym.labelEn)}
              </button>
            );
          })}
        </div>

        {projectedOverlays.length > 0 ? (
          <div
            data-testid="unified-comic-balloon-readout"
            className="mt-2.5 space-y-1 text-xs tabular-nums text-fg-3"
          >
            {projectedOverlays.slice(0, 2).map((ov) => (
              <p key={ov.actorId}>
                {bt(`말풍선 순서 ${ov.readingOrder} 추천:`, `Suggested balloon ${ov.readingOrder}:`)} (
                {Math.round(ov.balloonCenterUV[0] * 100)}%, {Math.round(ov.balloonCenterUV[1] * 100)}%) →{" "}
                {bt("꼬리", "tail")} ({Math.round(ov.balloonTailUV[0] * 100)}%,{" "}
                {Math.round(ov.balloonTailUV[1] * 100)}%)
              </p>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
