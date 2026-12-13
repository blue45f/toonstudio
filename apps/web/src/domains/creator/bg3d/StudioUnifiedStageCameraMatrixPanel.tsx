"use no memo";
import { ArrowDownRight, ArrowUpRight, BookmarkPlus, Camera, ChevronDown, Orbit, RotateCcw, ScanFace, UsersRound } from "lucide-react";
import { useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  CameraAngleDiagramSvg,
  EightWayCompassSvg,
  LensFovConeSvg,
  ShotTypeFrameSvg,
} from "../components/StudioShotAngleVisualGuide";
import {
  STAGE_CAMERA_ANGLE_SPECS,
  STAGE_CAMERA_LENS_SPECS,
  STAGE_CAMERA_ORBIT_SPECS,
  STAGE_CAMERA_SHOT_SPECS,
  type StageCameraAngleId,
  type StageCameraLensCategoryId,
  type StageCameraOrbitDirId,
  type StageCameraShotSizeId,
  type StageCameraMatrixSelection,
} from "./studio-bg3d-camera-matrix";

import {
  composeStageCamera, resolveStageCast,
  type resolveStageCameraSubjects,
  type StageCameraComposition,
} from "./studio-bg3d-camera-composition";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import type { StageDialoguePair } from "./useStageDialoguePair";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

const FRONT: StageCameraMatrixSelection = {
  shotId: "full", angleId: "eye-level", orbitId: "front", lensId: "standard",
};
const COMPOSITIONS = [
  { id: "front", ko: "정면", en: "Front", icon: ScanFace, view: FRONT },
  { id: "threeQuarter", ko: "3/4 시점", en: "3/4 view", icon: Orbit, view: { ...FRONT, orbitId: "front-right" } },
  { id: "high", ko: "위에서 보기", en: "High angle", icon: ArrowDownRight, view: { ...FRONT, angleId: "high" } },
  { id: "low", ko: "아래에서 보기", en: "Low angle", icon: ArrowUpRight, view: { ...FRONT, angleId: "low" } },
  { id: "dialogue", ko: "대화 투샷", en: "Two-shot", icon: UsersRound, view: "dialogue" },
  { id: "reset", ko: "카메라 초기화", en: "Reset camera", icon: RotateCcw, view: "reset" },
] as const;

interface StageFramingProps {
  readonly dialoguePair?: StageDialoguePair;
  readonly h: StudioUnifiedStageHostLike;
  readonly subjects: ReturnType<typeof resolveStageCameraSubjects>;
  readonly busy: boolean;
  readonly onApplied: () => void;
}

export function StudioUnifiedStageFramingPanel({ h, subjects, busy, onApplied, dialoguePair }: StageFramingProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [matrix, setMatrix] = useState(FRONT);
  const [error, setError] = useState<string | null>(null);
  const { selected, pair } = subjects;
  const dialogueReady = pair.length === 2 && pair.every((actor) => actor.status === "ready");
  const singleReady = !selected || selected.status === "ready";
  const unavailable = selected?.status === "unavailable" || pair.some((actor) => actor.status === "unavailable");
  const apply = (composition: StageCameraComposition) => {
    if (busy || !h.updateCameraLens) return;
    const live = composition === "dialogue" && dialoguePair ? resolveStageCast(h, dialoguePair.selection) : subjects;
    if (composition === "dialogue" && pair.some((actor, index) => actor.key !== live.pair[index]?.key)) {
      setError(bt("선택한 인물이 바뀌었어요. 다시 골라 주세요.", "The cast changed. Choose again."));
      return;
    }
    const view = composeStageCamera(h, live, composition);
    if (!view) {
      setError(composition === "dialogue"
        ? bt("두 인물이 화면에 보이도록 서로 떨어뜨려 배치해 주세요.", "Place both visible actors apart.")
        : bt("모델이 화면에 표시된 뒤 구도를 다시 선택해 주세요.", "Try again once the model is visible."));
      return;
    }
    // 뷰포트를 먼저 움직이면 호스트가 실행 취소용 이전 카메라를 읽을 수 없다.
    if (h.updateCameraLens((previous) => ({ ...previous, ...view })) === false) {
      setError(bt("현재 작업이 끝난 뒤 다시 시도해 주세요.", "Try again when the current operation ends."));
      return;
    }
    setError(null);
    if (composition === "dialogue") dialoguePair?.remember();
    setMatrix(typeof composition === "string" ? FRONT : composition);
    onApplied();
  };

  return (
    <section className="min-w-0 px-3.5 py-3.5 [word-break:keep-all]" aria-labelledby="unified-stage-angles-heading">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <h3 id="unified-stage-angles-heading" className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
          <Camera size={16} className="text-accent" aria-hidden />
          {bt("카메라 구도", "Camera framing")}
        </h3>
        <button
          type="button"
          disabled={busy || !h.captureCurrentShot}
          onClick={() => h.captureCurrentShot?.()}
          className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-2.5 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
        >
          <BookmarkPlus size={15} aria-hidden />
          {bt("현재 구도 저장", "Save shot")}
        </button>
      </div>
      <p data-testid="unified-camera-subject" className="my-2 text-xs leading-5 text-fg-2">
        {bt("촬영 대상", "Subject")} · <strong className="text-fg [overflow-wrap:anywhere]">{selected?.label || bt("장면 중심", "Stage center")}</strong>
      </p>
      {dialoguePair && <StudioStageDialoguePairPicker dialoguePair={dialoguePair} busy={busy} />}
      <div className="grid grid-cols-2 gap-1.5">
        {COMPOSITIONS.map(({ id, ko, en, icon: Icon, view }) => (
          <button
            key={id}
            type="button"
            disabled={busy || !h.updateCameraLens || (id === "dialogue" ? !dialogueReady : id !== "reset" && !singleReady)}
            data-testid={`unified-camera-${id}`}
            onClick={() => apply(view)}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-1.5 py-1.5 text-xs font-semibold text-fg hover:border-accent focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
              id === "dialogue" || id === "front" ? "border-accent/45 bg-accent-soft" : "border-line bg-card hover:bg-raised",
            )}
          >
            <Icon size={16} className="shrink-0 text-accent" aria-hidden />
            {bt(ko, en)}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-5 text-fg-2 [overflow-wrap:anywhere]" role="status">
        {error ?? (unavailable
          ? bt("원고에서 연결한 인물을 불러올 수 없어요. 인물 탭에서 연결을 확인해 주세요.", "Check the linked actor in the cast tab.")
          : !singleReady || (pair.length === 2 && !dialogueReady)
            ? bt("연결 인물이 화면에 표시되면 구도를 선택할 수 있어요.", "Wait until the linked actor is visible.")
            : dialogueReady
              ? `${bt("대화 투샷", "Two-shot")} · ${pair.map((actor) => actor.label).join(" · ")}`
              : bt("인물 두 명을 배치하면 대화 투샷을 쓸 수 있어요.", "Place two actors for a two-shot."))}
      </p>

      <StudioUnifiedStageCameraMatrixPanel
        matrixShot={matrix.shotId}
        matrixAngle={matrix.angleId}
        matrixOrbit={matrix.orbitId}
        matrixLens={matrix.lensId}
        busy={busy || !h.updateCameraLens || !singleReady}
        onApply={(patch) => apply({ ...matrix, ...patch })}
      />
      {h.savedShots && h.savedShots.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {h.savedShots.map((shot, idx) => (
            <button
              key={shot.id}
              type="button"
              disabled={busy || !h.applySavedShot}
              onClick={() => h.applySavedShot?.(shot.id)}
              className="min-h-11 min-w-11 max-w-full rounded-md border border-line bg-card px-2.5 text-xs font-semibold tabular-nums text-fg-2 hover:border-accent hover:text-fg [overflow-wrap:anywhere]"
            >
              {shot.name || `${bt("저장 컷", "Shot")} #${idx + 1}`}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export interface StudioUnifiedStageCameraMatrixPanelProps {
  readonly matrixShot: StageCameraShotSizeId;
  readonly matrixAngle: StageCameraAngleId;
  readonly matrixOrbit: StageCameraOrbitDirId;
  readonly matrixLens: StageCameraLensCategoryId;
  readonly busy: boolean;
  readonly onApply: (patch: Partial<StageCameraMatrixSelection>) => void;
}

const SHOT_TO_SVG_ID: Readonly<Record<StageCameraShotSizeId, string>> = {
  "extreme-closeup": "ecu",
  closeup: "cu",
  bust: "mcu",
  waist: "ms",
  knee: "mws",
  full: "ws",
  long: "ews",
};

const ORBIT_TO_COMPASS_DEG: Readonly<Record<StageCameraOrbitDirId, number>> = {
  front: 0,
  "front-right": 45,
  right: 90,
  "back-right": 135,
  back: 180,
  "back-left": 225,
  left: 270,
  "front-left": 315,
};

const ORBIT_LAYOUT: readonly (StageCameraOrbitDirId | null)[] = [
  "front-left", "front", "front-right",
  "left", null, "right",
  "back-left", "back", "back-right",
];

/** 4축 원클릭 카메라 구도 매트릭스 (샷 크기 · 앵글 · 8방위 · 렌즈). */
export function StudioUnifiedStageCameraMatrixPanel({
  matrixShot,
  matrixAngle,
  matrixOrbit,
  matrixLens,
  busy,
  onApply,
}: StudioUnifiedStageCameraMatrixPanelProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");

  return (
    <details data-testid="unified-camera-4axis-matrix-details" className="group mt-2.5 rounded-lg border border-line bg-card">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
        <span>{bt("샷 크기 · 높이 · 방향 · 렌즈", "Shot size · Height · Direction · Lens")}</span>
        <ChevronDown aria-hidden size={16} className="shrink-0 group-open:rotate-180" />
      </summary>
      <div className="space-y-2.5 border-t border-line p-2.5">
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-2">{bt("샷 크기", "Shot Size")}</span>
          <div className="flex flex-wrap gap-1">
            {STAGE_CAMERA_SHOT_SPECS.map((shot) => (
              <button
                key={shot.id}
                type="button"
                disabled={busy}
                aria-pressed={matrixShot === shot.id}
                data-testid={`unified-matrix-shot-${shot.id}`}
                onClick={() => onApply({ shotId: shot.id })}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixShot === shot.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg",
                )}
              >
                <ShotTypeFrameSvg shotId={SHOT_TO_SVG_ID[shot.id]} className="h-4 w-[22px] shrink-0" />
                <span>{bt(shot.labelKo, shot.labelEn)}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-2">{bt("카메라 높이", "Angle")}</span>
          <div className="flex flex-wrap gap-1">
            {STAGE_CAMERA_ANGLE_SPECS.map((ang) => (
              <button
                key={ang.id}
                type="button"
                disabled={busy}
                aria-pressed={matrixAngle === ang.id}
                data-testid={`unified-matrix-angle-${ang.id}`}
                onClick={() => onApply({ angleId: ang.id })}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixAngle === ang.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg",
                )}
              >
                <CameraAngleDiagramSvg
                  angleId={ang.id === "birds-eye" ? "high" : ang.id}
                  className="h-4 w-[22px] shrink-0"
                />
                <span>{bt(ang.labelKo, ang.labelEn)}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-2">{bt("촬영 방향", "Camera direction")}</span>
          <div className="grid grid-cols-3 gap-1">
            {ORBIT_LAYOUT.map((id) => {
              if (!id) return (
                <EightWayCompassSvg
                  key="compass"
                  label={bt("선택한 촬영 방향", "Selected camera direction")}
                  className="m-auto aspect-square w-full max-w-24"
                  activeAzimuthDeg={ORBIT_TO_COMPASS_DEG[matrixOrbit]}
                />
              );
              const orb = STAGE_CAMERA_ORBIT_SPECS.find((item) => item.id === id)!;
              return (
                <button
                  key={orb.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={matrixOrbit === orb.id}
                  aria-label={bt(`${orb.labelKo} 방향에서 촬영`, `Shoot from ${orb.labelEn}`)}
                  data-testid={`unified-matrix-orbit-${orb.id}`}
                  onClick={() => onApply({ orbitId: orb.id })}
                  className={cn(
                    "min-h-11 min-w-11 rounded-md border px-1.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                    matrixOrbit === orb.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg",
                  )}
                >
                  {bt(orb.labelKo, orb.labelEn)}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-2">{bt("렌즈 화각", "Lens")}</span>
          <div className="grid grid-cols-3 gap-1">
            {STAGE_CAMERA_LENS_SPECS.map((len) => (
              <button
                key={len.id}
                type="button"
                disabled={busy}
                aria-pressed={matrixLens === len.id}
                data-testid={`unified-matrix-lens-${len.id}`}
                onClick={() => onApply({ lensId: len.id })}
                className={cn(
                  "inline-flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-md border px-1 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixLens === len.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2 hover:text-fg",
                )}
              >
                <LensFovConeSvg focalKind={len.id} className="h-4 w-[22px] shrink-0" />
                <span>{bt(len.labelKo, len.labelEn)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </details>
  );
}
