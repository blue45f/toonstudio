"use no memo";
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
} from "./studio-bg3d-camera-matrix";

export interface StudioUnifiedStageCameraMatrixPanelProps {
  readonly matrixShot: StageCameraShotSizeId;
  readonly matrixAngle: StageCameraAngleId;
  readonly matrixOrbit: StageCameraOrbitDirId;
  readonly matrixLens: StageCameraLensCategoryId;
  readonly busy: boolean;
  readonly onApply: (patch: Partial<{
    readonly shotId: StageCameraShotSizeId;
    readonly angleId: StageCameraAngleId;
    readonly orbitId: StageCameraOrbitDirId;
    readonly lensId: StageCameraLensCategoryId;
  }>) => void;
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

const COMPASS_DEG_TO_ORBIT: Readonly<Record<number, StageCameraOrbitDirId>> = {
  0: "front",
  45: "front-right",
  90: "right",
  135: "back-right",
  180: "back",
  225: "back-left",
  270: "left",
  315: "front-left",
};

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
    <details data-testid="unified-camera-4axis-matrix-details" className="mt-2.5 rounded-lg border border-line bg-card">
      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
        <span>{bt("4축 구도 매트릭스 (샷 × 앵글 × 8방위 × 렌즈)", "4-Axis Shot × Angle × Orbit × Lens Matrix")}</span>
      </summary>
      <div className="space-y-2.5 border-t border-line p-2.5">
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-3">{bt("샷 크기 (7종)", "Shot Size")}</span>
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
                  "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixShot === shot.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg",
                )}
              >
                <ShotTypeFrameSvg shotId={SHOT_TO_SVG_ID[shot.id]} className="h-4 w-[22px] shrink-0" />
                <span>{bt(shot.labelKo, shot.labelEn)}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-3">{bt("카메라 앵글 (5종)", "Angle")}</span>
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
                  "inline-flex min-h-9 items-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixAngle === ang.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg",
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
          <span className="mb-1 block text-xs font-medium text-fg-3">{bt("8방향 방위", "8-Way Orbit")}</span>
          <div className="flex flex-wrap items-center gap-2.5">
            <EightWayCompassSvg
              activeAzimuthDeg={ORBIT_TO_COMPASS_DEG[matrixOrbit]}
              onSelectAzimuthDeg={
                busy
                  ? undefined
                  : (deg) => {
                      const nextOrbit = COMPASS_DEG_TO_ORBIT[deg];
                      if (nextOrbit) onApply({ orbitId: nextOrbit });
                    }
              }
            />
            <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
              {STAGE_CAMERA_ORBIT_SPECS.map((orb) => (
                <button
                  key={orb.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={matrixOrbit === orb.id}
                  data-testid={`unified-matrix-orbit-${orb.id}`}
                  onClick={() => onApply({ orbitId: orb.id })}
                  className={cn(
                    "min-h-8 rounded-md border px-1.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                    matrixOrbit === orb.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg",
                  )}
                >
                  {bt(orb.labelKo, orb.labelEn)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium text-fg-3">{bt("렌즈 화각 (3종)", "Lens")}</span>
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
                  "inline-flex min-h-9 items-center justify-center gap-1 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                  matrixLens === len.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2 hover:text-fg",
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
