/**
 * `/studio/poser` 사진형 구도 프리셋 6종 갤러리 + 관절 직접 드래그 안내 + 접힌 세밀 조정 서랍.
 *
 * - 6종 썸네일은 외부 이미지 의존 없이 의미 토큰 기반 인라인 SVG로 그려 라이트·다크·고대비에서 깨지지 않는다.
 * - 실제 화각과 프리셋 조정을 제공하며, 절대 각도 입력이 연결되지 않은 항목은 사용 불가로 표시한다.
 */

import { ChevronDown, Hand, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useState, type ReactElement } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  DEFAULT_POSER_FINE_TUNE_VALUES,
  POSER_PHOTO_PRESETS,
  type PoserFineTuneValues,
  type PoserPhotoPreset,
  type PoserPhotoPresetId,
} from "./poser-photo-presets";
import type { PoserJointSolverId } from "./studio-poser-5lens-staging-bridge";

export interface PoserPhotoPresetGalleryProps {
  readonly activePresetId: PoserPhotoPresetId | null;
  readonly fineTune: PoserFineTuneValues;
  readonly activeSolverId: PoserJointSolverId;
  readonly onApplyPreset: (preset: PoserPhotoPreset) => void;
  readonly onChangeFineTune: (patch: Partial<PoserFineTuneValues>) => void;
  readonly onSelectSolver: (solverId: PoserJointSolverId) => void;
  readonly onResetFineTune: () => void;
}

const SOLVER_OPTIONS: readonly {
  readonly id: PoserJointSolverId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "com-gravity-balance", ko: "무게중심", en: "Balance" },
  { id: "clavicle-auto-twist", ko: "쇄골 연동", en: "Clavicle" },
  { id: "hand-grip-preset", ko: "손 파지", en: "Hand grip" },
] as const;

interface FineTuneSliderDef {
  readonly key: keyof PoserFineTuneValues;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: string;
  /** 직접 수치 입력용 런타임 계약이 아직 연결되지 않았다. */
  readonly unavailable?: true;
}

const CAMERA_FINE_TUNE_SLIDERS: readonly FineTuneSliderDef[] = [
  { key: "fovDeg", labelKo: "화각 (FOV)", labelEn: "FOV", min: 18, max: 75, step: 1, unit: "°" },
  { key: "cameraXDeg", labelKo: "카메라 각도 프리셋 (근사)", labelEn: "Camera angle preset (approx.)", min: -45, max: 60, step: 1, unit: "°" },
  { key: "cameraYDeg", labelKo: "카메라 Y 각도", labelEn: "Camera Y", min: -180, max: 180, step: 2, unit: "°", unavailable: true },
  { key: "cameraZDeg", labelKo: "카메라 Z 기울기", labelEn: "Camera Z", min: -30, max: 30, step: 1, unit: "°", unavailable: true },
];

const JOINT_AND_LIGHT_SLIDERS: readonly FineTuneSliderDef[] = [
  { key: "jointXDeg", labelKo: "관절 X 회전", labelEn: "Joint X", min: -90, max: 90, step: 1, unit: "°", unavailable: true },
  { key: "jointYDeg", labelKo: "관절 Y 회전", labelEn: "Joint Y", min: -90, max: 90, step: 1, unit: "°", unavailable: true },
  { key: "jointZDeg", labelKo: "관절 Z 회전", labelEn: "Joint Z", min: -90, max: 90, step: 1, unit: "°", unavailable: true },
  { key: "lightAzimuthDeg", labelKo: "조명 방위 프리셋 (근사)", labelEn: "Light azimuth preset (approx.)", min: -180, max: 180, step: 2, unit: "°" },
  { key: "lightElevationDeg", labelKo: "조명 고도 프리셋 (근사)", labelEn: "Light elevation preset (approx.)", min: 5, max: 85, step: 1, unit: "°" },
];

function PoserPhotoPresetThumbnailSvg({
  presetId,
  active,
}: {
  readonly presetId: PoserPhotoPresetId;
  readonly active: boolean;
}): ReactElement {
  const accentStroke = active ? "var(--color-accent)" : "var(--color-fg-2)";

  return (
    <svg
      viewBox="0 0 120 72"
      width="120"
      height="72"
      fill="none"
      aria-hidden="true"
      data-testid={`poser-photo-preset-svg-${presetId}`}
      className="h-14 w-full rounded-lg border border-line bg-canvas text-fg"
    >
      {/* 기본 구도 프레임 가이드 */}
      <rect x="4" y="4" width="112" height="64" rx="5" fill="var(--color-panel)" stroke="var(--color-line)" strokeWidth="1" />

      {presetId === "backlit-silhouette" ? (
        <>
          <circle cx="60" cy="31" r="22" fill="var(--color-warn)" fillOpacity="0.22" />
          <circle cx="60" cy="31" r="14" fill="var(--color-accent)" fillOpacity="0.28" />
          <path d="M60 9V4M41 16L36 12M79 16L84 12" stroke="var(--color-warn)" strokeOpacity="0.7" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="12" y1="60" x2="108" y2="60" stroke="var(--color-line-strong)" strokeWidth="1" />
          <circle cx="60" cy="21" r="5.5" fill="var(--color-canvas)" stroke="var(--color-warn)" strokeWidth="1.5" />
          <path
            d="M38 34L53 30L54 45L49 60H55L60 48L65 60H71L66 45L67 30L82 34"
            fill="var(--color-canvas)"
            stroke="var(--color-warn)"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </>
      ) : presetId === "dialogue-two-shot" ? (
        <>
          <line x1="40" y1="6" x2="40" y2="66" stroke="var(--color-line)" strokeDasharray="2.5 2.5" strokeWidth="0.9" />
          <line x1="80" y1="6" x2="80" y2="66" stroke="var(--color-line)" strokeDasharray="2.5 2.5" strokeWidth="0.9" />
          <line x1="36" y1="24" x2="84" y2="24" stroke={accentStroke} strokeOpacity="0.55" strokeDasharray="3 2" strokeWidth="1.1" />
          <circle cx="38" cy="24" r="6.5" fill="var(--color-accent)" fillOpacity="0.24" stroke={accentStroke} strokeWidth="1.5" />
          <path d="M23 64C25 46 30 39 38 39C46 39 51 46 53 64Z" fill="var(--color-fg-3)" fillOpacity="0.34" stroke={accentStroke} strokeWidth="1.4" />
          <circle cx="82" cy="25" r="6.2" fill="var(--color-cool)" fillOpacity="0.24" stroke="var(--color-fg-2)" strokeWidth="1.5" />
          <path d="M67 64C69 47 74 40 82 40C90 40 95 47 97 64Z" fill="var(--color-fg-3)" fillOpacity="0.28" stroke="var(--color-fg-2)" strokeWidth="1.4" />
        </>
      ) : presetId === "high-angle" ? (
        <>
          <path d="M12 16L44 64M108 16L76 64M16 34H104M26 50H94" stroke="var(--color-line)" strokeWidth="1" />
          <path d="M20 14L38 26M31 26L38 26L36 19" stroke={accentStroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <ellipse cx="60" cy="56" rx="16" ry="5" fill="var(--color-fg-3)" fillOpacity="0.22" />
          <circle cx="60" cy="27" r="7" fill="var(--color-accent)" fillOpacity="0.26" stroke={accentStroke} strokeWidth="1.5" />
          <path d="M47 38C47 34 73 34 73 38L68 54H52Z" fill="var(--color-fg-3)" fillOpacity="0.34" stroke="var(--color-fg-2)" strokeWidth="1.4" strokeLinejoin="round" />
        </>
      ) : presetId === "low-angle-portrait" ? (
        <>
          <line x1="8" y1="59" x2="112" y2="59" stroke="var(--color-line-strong)" strokeWidth="1" />
          <path d="M14 59L46 10M106 59L74 10" stroke="var(--color-line)" strokeDasharray="3 2" strokeWidth="1" />
          <path d="M20 56L36 42M29 42L36 42L35 49" stroke={accentStroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="60" cy="19" r="6.5" fill="var(--color-accent)" fillOpacity="0.26" stroke={accentStroke} strokeWidth="1.5" />
          <path d="M42 64L47 31C48 28 72 28 73 31L78 64Z" fill="var(--color-fg-3)" fillOpacity="0.36" stroke="var(--color-fg-2)" strokeWidth="1.5" strokeLinejoin="round" />
        </>
      ) : presetId === "front-neutral" ? (
        <>
          <line x1="8" y1="36" x2="112" y2="36" stroke="var(--color-line)" strokeDasharray="3 3" strokeWidth="1" />
          <line x1="60" y1="8" x2="60" y2="64" stroke="var(--color-line)" strokeDasharray="2 3" strokeWidth="1" />
          <circle cx="60" cy="17" r="5.5" fill="var(--color-accent)" fillOpacity="0.24" stroke={accentStroke} strokeWidth="1.5" />
          <path
            d="M49 26C49 24 71 24 71 26L73 43H68L67 62H62L60 47L58 62H53L52 43H47Z"
            fill="var(--color-fg-3)"
            fillOpacity="0.34"
            stroke="var(--color-fg-2)"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <line x1="10" y1="60" x2="110" y2="60" stroke="var(--color-line-strong)" strokeWidth="1" />
          <path d="M24 54H44M39 50L44 54L39 58" stroke={accentStroke} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="65" cy="17" r="5" fill="var(--color-accent)" fillOpacity="0.26" stroke={accentStroke} strokeWidth="1.5" />
          <path
            d="M64 23L61 40L72 59M61 40L52 59M63 27L74 37M63 27L52 35"
            stroke="var(--color-fg-2)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  );
}

export function PoserPhotoPresetGallery({
  activePresetId,
  fineTune,
  activeSolverId,
  onApplyPreset,
  onChangeFineTune,
  onSelectSolver,
  onResetFineTune,
}: PoserPhotoPresetGalleryProps): ReactElement {
  const bt = useBilingual("PoserPhotoPresetGallery");
  const [stripExpanded, setStripExpanded] = useState(true);
  const activePreset = POSER_PHOTO_PRESETS.find((preset) => preset.id === activePresetId) ?? null;

  return (
    <section
      data-testid="poser-photo-preset-gallery"
      aria-label={bt("사진형 구도 프리셋 및 관절 직접 드래그", "Photo composition presets and direct joint posing")}
      className="flex w-full min-w-0 flex-col gap-2 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          data-testid="poser-direct-drag-cue"
          className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg"
        >
          <Hand size={15} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("관절을 끌어 자세 바꾸기", "Drag joints to pose")}</span>
        </p>

        <div className="flex items-center gap-1.5">
          {activePreset ? (
            <span
              data-testid="poser-active-photo-preset-badge"
              className="rounded-md border border-line bg-card px-2 py-1 text-xs font-medium tabular-nums text-fg-2"
            >
              {bt(activePreset.labelKo, activePreset.labelEn)}
            </span>
          ) : null}
          <button
            type="button"
            data-testid="poser-photo-presets-toggle"
            aria-expanded={stripExpanded}
            onClick={() => setStripExpanded((prev) => !prev)}
            className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <span>{stripExpanded ? bt("프리셋 접기", "Hide presets") : bt("프리셋 보기", "Show presets")}</span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className={stripExpanded ? "rotate-180 transition-transform duration-150 motion-reduce:transition-none" : "transition-transform duration-150 motion-reduce:transition-none"}
            />
          </button>
        </div>
      </div>

      {stripExpanded ? (
        <div
          role="group"
          aria-label={bt("사진형 구도 프리셋 6종", "Six photo composition presets")}
          data-testid="poser-photo-preset-cards"
          className="flex min-w-0 w-full snap-x snap-mandatory gap-2 overflow-x-auto pb-1 lg:grid lg:grid-cols-6 lg:overflow-visible lg:pb-0"
        >
          {POSER_PHOTO_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            const title = bt(preset.labelKo, preset.labelEn);
            const caption = bt(preset.captionKo, preset.captionEn);
            const badge = bt(preset.badgeKo, preset.badgeEn);
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`poser-photo-preset-${preset.id}`}
                aria-pressed={active}
                title={caption}
                onClick={() => onApplyPreset(preset)}
                className={
                  active
                    ? "flex min-h-11 w-32 shrink-0 snap-start flex-col gap-1.5 rounded-xl border border-accent bg-accent-soft p-2 text-left text-fg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none lg:w-auto"
                    : "flex min-h-11 w-32 shrink-0 snap-start flex-col gap-1.5 rounded-xl border border-line bg-card p-2 text-left text-fg-2 transition-colors duration-150 hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none lg:w-auto"
                }
              >
                <PoserPhotoPresetThumbnailSvg presetId={preset.id} active={active} />
                <span className="block truncate text-xs font-semibold text-fg">{title}</span>
                <span className="block truncate text-xs tabular-nums text-fg-2">{badge}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <details
        data-testid="poser-fine-tune-disclosure"
        className="group rounded-xl border border-line bg-card"
      >
        <summary
          data-testid="poser-fine-tune-summary"
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-fg transition-colors duration-150 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal size={14} className="shrink-0 text-accent" aria-hidden="true" />
            <span>{bt("세밀 조정", "Fine-tune")}</span>
          </span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div
          data-testid="poser-fine-tune-content"
          className="flex flex-col gap-3 border-t border-line p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={bt("관절 보정 방식", "Joint balance mode")}
              className="flex flex-wrap items-center gap-1.5"
            >
              {SOLVER_OPTIONS.map((solver) => {
                const active = activeSolverId === solver.id;
                return (
                  <button
                    key={solver.id}
                    type="button"
                    data-testid={`poser-fine-tune-solver-${solver.id}`}
                    aria-pressed={active}
                    onClick={() => onSelectSolver(solver.id)}
                    className={
                      active
                        ? "min-h-11 min-w-11 rounded-lg border border-accent bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                        : "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                    }
                  >
                    {bt(solver.ko, solver.en)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="poser-fine-tune-reset"
              disabled={
                fineTune.fovDeg === DEFAULT_POSER_FINE_TUNE_VALUES.fovDeg
                && fineTune.cameraXDeg === DEFAULT_POSER_FINE_TUNE_VALUES.cameraXDeg
                && fineTune.cameraYDeg === DEFAULT_POSER_FINE_TUNE_VALUES.cameraYDeg
                && fineTune.cameraZDeg === DEFAULT_POSER_FINE_TUNE_VALUES.cameraZDeg
                && fineTune.jointXDeg === DEFAULT_POSER_FINE_TUNE_VALUES.jointXDeg
                && fineTune.jointYDeg === DEFAULT_POSER_FINE_TUNE_VALUES.jointYDeg
                && fineTune.jointZDeg === DEFAULT_POSER_FINE_TUNE_VALUES.jointZDeg
                && fineTune.lightAzimuthDeg === DEFAULT_POSER_FINE_TUNE_VALUES.lightAzimuthDeg
                && fineTune.lightElevationDeg === DEFAULT_POSER_FINE_TUNE_VALUES.lightElevationDeg
              }
              onClick={onResetFineTune}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{bt("수치 초기화", "Reset values")}</span>
            </button>
          </div>

          <p className="text-xs leading-relaxed text-fg-2">
            {bt("카메라 각도와 조명 수치는 프리셋을 고르는 근사 기준이에요. 정확한 각도로 이동하는 값은 아니에요.",
              "Camera angle and light values approximate preset selection; they do not set exact angles.")}
          </p>
          <p className="text-xs leading-relaxed text-fg-2">
            {bt("뷰포트에서 시점을 돌리고, 관절을 선택해 드래그하거나 회전 버튼으로 자세를 조정해 주세요. 직접 각도 수치 입력과 카메라 롤은 아직 지원되지 않아요.",
              "Orbit the viewport and select a joint to drag it or use the rotation buttons. Absolute angle entry and camera roll are not available yet.")}
          </p>
          <div className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-line pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {CAMERA_FINE_TUNE_SLIDERS.map((slider) => {
              const value = fineTune[slider.key];
              const label = bt(slider.labelKo, slider.labelEn);
              return (
                <label
                  key={slider.key}
                  className="flex min-w-0 flex-col gap-0.5 text-xs text-fg-2"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>{label}</span>
                    <strong className="font-mono font-semibold tabular-nums text-fg">
                      {slider.unavailable ? bt("미지원", "Unavailable") : `${Math.round(value)}${slider.unit}`}
                    </strong>
                  </span>
                  <input
                    type="range"
                    data-testid={`poser-fine-tune-slider-${slider.key}`}
                    aria-label={label}
                    disabled={slider.unavailable}
                    aria-valuetext={slider.unavailable ? bt("직접 수치 입력 미지원", "Numeric entry unavailable") : undefined}
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={value}
                    onChange={(event) => {
                      const next = Number(event.currentTarget.value);
                      if (!slider.unavailable && Number.isFinite(next)) onChangeFineTune({ [slider.key]: next });
                    }}
                    className="min-h-11 w-full accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-line pt-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {JOINT_AND_LIGHT_SLIDERS.map((slider) => {
              const value = fineTune[slider.key];
              const label = bt(slider.labelKo, slider.labelEn);
              return (
                <label
                  key={slider.key}
                  className="flex min-w-0 flex-col gap-0.5 text-xs text-fg-2"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>{label}</span>
                    <strong className="font-mono font-semibold tabular-nums text-fg">
                      {slider.unavailable ? bt("미지원", "Unavailable") : `${Math.round(value)}${slider.unit}`}
                    </strong>
                  </span>
                  <input
                    type="range"
                    data-testid={`poser-fine-tune-slider-${slider.key}`}
                    aria-label={label}
                    disabled={slider.unavailable}
                    aria-valuetext={slider.unavailable ? bt("직접 수치 입력 미지원", "Numeric entry unavailable") : undefined}
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={value}
                    onChange={(event) => {
                      const next = Number(event.currentTarget.value);
                      if (!slider.unavailable && Number.isFinite(next)) onChangeFineTune({ [slider.key]: next });
                    }}
                    className="min-h-11 w-full accent-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </details>
    </section>
  );
}
