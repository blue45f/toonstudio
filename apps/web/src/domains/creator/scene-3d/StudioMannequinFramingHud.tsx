/**
 * Studio 3D 데생 인형 — VRM 4-View 카메라 프레이밍·4분할 사면도·만화 원근 화각(FOV)·3점 조명 안내.
 *
 * `StudioMannequinCameraSection.tsx`의 동결 줄 수 기준선(<= 262줄, r4frz 계약)을 엄격히 지키면서
 * 4분할 사면도(All-Sides Quad View)와 만화 원근 화각(15°~85°) 및 모바일 44px 터치 타깃을 제공한다.
 */

import { Grid2x2 } from "lucide-react";
import type { ReactElement } from "react";

import { LensFovConeSvg } from "../components/StudioShotAngleVisualGuide";
import { StudioSliderRow, StudioToggleChip } from "../studio-panel-ui";
import { BLEND_AI_SCALE_GUIDES, VRM_FRAMING_PRESETS } from "./studio-gen3d-ecosystem-engine";
import {
  STUDIO_MANNEQUIN_FOV_DEFAULT_DEG,
  STUDIO_MANNEQUIN_FOV_MAX_DEG,
  STUDIO_MANNEQUIN_FOV_MIN_DEG,
  STUDIO_MANNEQUIN_LENS_PRESETS,
} from "./studio-mannequin-quad-view";
import type { StudioMannequinCameraOrbit } from "./perspective/studio-mannequin-camera-presets";
import type { StudioMannequinProjection } from "./studio-mannequin-scene";

export interface StudioMannequinFramingHudProps {
  readonly selectedOrbit?: StudioMannequinCameraOrbit | null;
  readonly projection?: StudioMannequinProjection;
  readonly quadView?: boolean;
  readonly onToggleQuadView?: (next: boolean) => void;
  readonly cameraFovDeg?: number;
  readonly onCameraFovChange?: (fovDeg: number, orbit?: StudioMannequinCameraOrbit) => void;
}

export function StudioMannequinFramingHud({
  selectedOrbit,
  projection = "perspective",
  quadView = false,
  onToggleQuadView,
  cameraFovDeg = STUDIO_MANNEQUIN_FOV_DEFAULT_DEG,
  onCameraFovChange,
}: StudioMannequinFramingHudProps): ReactElement {
  return (
    <div className="space-y-2.5">
      <div
        data-testid="mannequin-vrm-blendai-camera-hud"
        className="space-y-1.5 rounded-lg border border-line/70 bg-card/80 p-2 text-xs"
      >
        <div className="font-semibold text-fg">
          4방향 인물 구도 · 실측 비율 · 3점 조명
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="4방향 카메라 구도">
          {VRM_FRAMING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`mannequin-vrm-cam-${preset.id}`}
              aria-pressed={selectedOrbit === preset.orbit && cameraFovDeg === preset.fovDeg}
              disabled={!onCameraFovChange}
              onClick={() => onCameraFovChange?.(preset.fovDeg, preset.orbit)}
              title={preset.descriptionKo}
              className="min-h-6 rounded-md border border-line bg-panel px-2 py-0.5 text-xs text-fg-2 transition-colors hover:border-accent hover:bg-accent-soft hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:min-h-11 pointer-coarse:px-2.5"
            >
              {preset.labelKo} ({preset.fovDeg}°)
            </button>
          ))}
        </div>
        <div className="text-xs text-fg-3">
          배경 스케일 기준:{" "}
          {BLEND_AI_SCALE_GUIDES.map((g) => `${g.labelKo} ${g.meters}m`).join(" · ")}
        </div>
        <details className="rounded-md border border-line/60 px-2 py-1 text-xs text-fg-3">
          <summary className="cursor-pointer font-medium text-fg-2">전문가 기술 정보</summary>
          <p className="mt-1">4방향 사면도 규격 · 주광:보조광:역광 조명 비율 = 3:1:1.5</p>
        </details>
      </div>

      {onToggleQuadView ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-card/50 px-2.5 py-2">
          <StudioToggleChip
            active={quadView}
            onClick={() => onToggleQuadView(!quadView)}
            title="투시, 정면, 측면, 탑뷰 4개 각도를 한 화면에서 동시에 조작·검증해요"
          >
            <Grid2x2 size={12} aria-hidden /> 4분할 사면도 {quadView ? "ON" : "OFF"}
          </StudioToggleChip>
          <span role="status" aria-live="polite" className="text-xs text-fg-3">
            {quadView ? "각 사분면에서 직접 관절·IK 조작 가능" : "단일 뷰포트 모드"}
          </span>
        </div>
      ) : null}

      {onCameraFovChange && projection === "perspective" ? (
        <div className="space-y-1.5 rounded-xl border border-line/70 bg-card/50 p-2.5">
          <StudioSliderRow
            label="만화 원근 넓이(화각)"
            min={STUDIO_MANNEQUIN_FOV_MIN_DEG}
            max={STUDIO_MANNEQUIN_FOV_MAX_DEG}
            step={1}
            value={Math.round(cameraFovDeg)}
            onChange={onCameraFovChange}
            readout={`${Math.round(cameraFovDeg)}°`}
          />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="렌즈 화각 프리셋">
            {STUDIO_MANNEQUIN_LENS_PRESETS.map((lens) => (
              <StudioToggleChip
                key={lens.id}
                active={Math.abs(cameraFovDeg - lens.fovDeg) <= 1}
                onClick={() => onCameraFovChange(lens.fovDeg)}
                title={lens.desc}
              >
                <span className="inline-flex items-center gap-1">
                  <LensFovConeSvg focalMm={lens.fovDeg >= 55 ? 18 : lens.fovDeg <= 28 ? 85 : 35} className="h-4 w-6 shrink-0" />
                  <span>{lens.label}</span>
                </span>
              </StudioToggleChip>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
