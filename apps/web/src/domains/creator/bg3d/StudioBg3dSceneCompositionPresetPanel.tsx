import { Camera, Check } from "lucide-react";
import { useId, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  STUDIO_BG3D_CONTROL_BUTTON,
  studioBg3dClassNames as cx,
} from "./studio-bg3d-editor-ui";
import {
  STUDIO_BG3D_CC0_BACKDROP_CATEGORIES,
  STUDIO_BG3D_CC0_BACKDROP_PLATE_CATALOG,
  getStudioBg3dScenePresetBackdropPlates,
  listStudioBg3dCc0BackdropPlatesByCategory,
  type StudioBg3dCc0BackdropCategory,
  type StudioBg3dCc0BackdropPlateEntry,
} from "./studio-bg3d-cc0-backdrop-plate-catalog";
import {
  getStudioBg3dGenreScenePackBundleLink,
  listStudioBg3dGenreScenePackBundleLinks,
  validateStudioBg3dGenreScenePackBundleLinks,
} from "./studio-bg3d-genre-scene-pack-links";
import { getStudioBg3dHdriLightingPreset } from "./studio-bg3d-hdri-lighting-presets";
import {
  STUDIO_BG3D_SCENE_GENRES,
  applyStudioBg3dSceneCompositionPreset,
  listStudioBg3dSceneCompositionPresets,
  resolveStudioBg3dSceneCompositionPreset,
  type StudioBg3dSceneCompositionApplyResult,
  type StudioBg3dSceneCompositionPreset,
  type StudioBg3dSceneGenreId,
} from "./studio-bg3d-scene-composition-presets";

import type {
  StudioBg3dCameraSettings,
  StudioBg3dLightingSettings,
} from "./studio-bg3d-scene-document";

export interface StudioBg3dSceneCompositionPresetPanelProps {
  readonly camera: StudioBg3dCameraSettings;
  readonly lighting: StudioBg3dLightingSettings;
  readonly exposure: number;
  readonly disabled?: boolean;
  /**
   * 씬팩 선택 1회로 계산된 카메라+조명+노출(+날씨·태양 시각 연동 값)을 호스트가
   * 씬 문서와 히스토리에 한 번에 반영한다. 부분 적용 콜백은 받지 않는다.
   */
  readonly onApplyScenePack: (result: StudioBg3dSceneCompositionApplyResult) => void;
}

/** 위에서 본 카메라 위치 다이어그램: 가운데 점이 피사체, 바깥 점이 카메라(방위각 위치). */
function CameraAngleThumbnail({
  preset,
  selected,
}: {
  readonly preset: StudioBg3dSceneCompositionPreset;
  readonly selected: boolean;
}) {
  const azimuth = (preset.thumbnail.azimuthDeg * Math.PI) / 180;
  const radius = 26;
  const cameraX = 40 + Math.sin(azimuth) * radius;
  const cameraY = 34 + Math.cos(azimuth) * radius;
  const lightingPreset = getStudioBg3dHdriLightingPreset(preset.lightingPresetId);
  const swatch = lightingPreset?.swatch;
  return (
    <span
      className="relative block h-16 w-full overflow-hidden rounded-md"
      style={
        swatch
          ? { background: `linear-gradient(160deg, ${swatch[0]} 0%, ${swatch[2]} 100%)` }
          : undefined
      }
      aria-hidden
    >
      <svg viewBox="0 0 80 68" className="h-full w-full">
        <circle cx={40} cy={34} r={radius} fill="none" stroke="currentColor" strokeOpacity={0.25} />
        <line
          x1={40}
          y1={34}
          x2={cameraX}
          y2={cameraY}
          stroke="currentColor"
          strokeOpacity={0.5}
          strokeDasharray="3 3"
        />
        <circle cx={40} cy={34} r={4} fill="currentColor" fillOpacity={0.85} />
        <circle
          cx={cameraX}
          cy={cameraY}
          r={5}
          fill={selected ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth={1.5}
        />
      </svg>
      <span className="absolute bottom-1 left-1 rounded-full bg-scrim/45 px-1.5 py-0.5 text-xs font-semibold text-on-scrim">
        {preset.thumbnail.framingLabelKo} · {preset.camera.fovDegrees}°
      </span>
      <span className="absolute right-1 top-1 rounded-full bg-scrim/45 px-1.5 py-0.5 text-xs font-semibold text-on-scrim">
        {preset.thumbnail.elevationDeg}°
      </span>
    </span>
  );
}

/**
 * 배경 카메라 구도 프리셋 + 장르 씬팩 패널.
 * 장르 칩으로 거른 뒤 카드(카메라 앵글 썸네일)를 한 번 누르면 카메라와 조명이 함께 적용된다.
 */
export function StudioBg3dSceneCompositionPresetPanel({
  camera,
  lighting,
  exposure,
  disabled = false,
  onApplyScenePack,
}: StudioBg3dSceneCompositionPresetPanelProps) {
  const id = useId().replaceAll(":", "");
  const copy = useBilingual("bg3d-scene-composition-presets");
  const [genreId, setGenreId] = useState<StudioBg3dSceneGenreId | null>(null);
  const [backdropOpen, setBackdropOpen] = useState(false);
  const [backdropCategory, setBackdropCategory] = useState<StudioBg3dCc0BackdropCategory | null>(null);
  const [selectedBackdropId, setSelectedBackdropId] = useState<string | null>(null);
  const [failedPlateIds, setFailedPlateIds] = useState<ReadonlySet<string>>(() => new Set());
  const activePreset = resolveStudioBg3dSceneCompositionPreset({ camera, lighting, exposure });
  const presets = listStudioBg3dSceneCompositionPresets(genreId);
  const visibleBackdrops = listStudioBg3dCc0BackdropPlatesByCategory(backdropCategory);
  const genreBundleLinks = listStudioBg3dGenreScenePackBundleLinks(genreId);
  const genreBundleLinkErrors = validateStudioBg3dGenreScenePackBundleLinks();
  const genreTotalPlaceable = genreBundleLinks.reduce(
    (sum, link) => sum + link.totalPlaceable,
    0,
  );

  const apply = (preset: StudioBg3dSceneCompositionPreset) => {
    const result = applyStudioBg3dSceneCompositionPreset(
      { camera, lighting, exposure },
      preset.id,
    );
    if (result) onApplyScenePack(result);
  };

  const applyBackdropLighting = (plate: StudioBg3dCc0BackdropPlateEntry) => {
    setSelectedBackdropId(plate.id);
    const lightingPreset = getStudioBg3dHdriLightingPreset(plate.recommendedLightingPresetId);
    if (!lightingPreset) return;
    onApplyScenePack({
      presetId: plate.id,
      camera,
      lighting: lightingPreset.lighting,
      exposure: lightingPreset.exposure,
      weatherPresetId: lightingPreset.weatherPresetId,
      sunTimeHours: lightingPreset.sunTimeHours,
    });
  };

  return (
    <section
      data-testid="bg3d-scene-composition-presets"
      aria-labelledby={`${id}-title`}
      className="mt-4 rounded-lg border border-line bg-card px-3 pb-3 pt-3 [word-break:keep-all]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${id}-title`} className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Camera size={13} aria-hidden />
            {copy("장르 씬팩", "Genre scene packs")}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
            {copy(
              "카메라와 조명을 함께 적용해요.",
              "Applies camera and lighting together.",
            )}
          </p>
        </div>
        <span
          data-testid="bg3d-scene-pack-genre-bundle-summary"
          title={
            genreBundleLinkErrors.length === 0
              ? `번들 정합성 검증 완료 · 씬팩 ${genreBundleLinks.length}종 연동`
              : genreBundleLinkErrors.join(", ")
          }
          className="shrink-0 rounded-full bg-raised px-2 py-1 text-xs font-semibold tabular-nums text-fg-3"
        >
          {copy(
            `번들 ${genreTotalPlaceable.toLocaleString("ko-KR")}종`,
            `${genreTotalPlaceable.toLocaleString("en-US")} assets`,
          )}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={copy("장르", "Genre")}>
        <button
          type="button"
          aria-pressed={genreId === null}
          disabled={disabled}
          onClick={() => setGenreId(null)}
          className={cx(
            "min-h-11 min-w-11 rounded-full border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg-2",
            genreId === null && "border-accent/60 bg-accent-soft text-accent",
          )}
        >
          {copy("전체", "All")}
        </button>
        {STUDIO_BG3D_SCENE_GENRES.map((genre) => (
          <button
            key={genre.id}
            type="button"
            aria-pressed={genreId === genre.id}
            disabled={disabled}
            onClick={() => setGenreId(genre.id)}
            className={cx(
              "min-h-11 min-w-11 rounded-full border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg-2",
              genreId === genre.id && "border-accent/60 bg-accent-soft text-accent",
            )}
          >
            {copy(genre.labelKo, genre.labelEn)}
          </button>
        ))}
      </div>

      <div className="mt-2 grid min-w-0 grid-cols-2 gap-1.5" role="group" aria-labelledby={`${id}-title`}>
        {presets.map((preset) => {
          const selected = preset.id === activePreset?.id;
          const lightingPreset = getStudioBg3dHdriLightingPreset(preset.lightingPresetId);
          const bundleLink = getStudioBg3dGenreScenePackBundleLink(preset.id);
          const backdropPlates = getStudioBg3dScenePresetBackdropPlates(preset.id);
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={copy(
                `${preset.labelKo} 씬팩 적용 (카메라+조명)`,
                `Apply ${preset.labelEn} scene pack (camera + lighting)`,
              )}
              aria-pressed={selected}
              title={copy(preset.tooltipKo, preset.tooltipEn)}
              disabled={disabled}
              data-testid={`bg3d-scene-composition-preset-${preset.id}`}
              className={cx(
                STUDIO_BG3D_CONTROL_BUTTON,
                "relative min-w-0 flex-col items-stretch gap-1.5 border-line bg-panel px-2.5 pb-2 pt-2 text-left text-fg-2 hover:bg-raised hover:text-fg",
                selected && "border-accent/60 bg-accent-soft text-accent",
              )}
              onClick={() => apply(preset)}
            >
              <CameraAngleThumbnail preset={preset} selected={selected} />
              <span className="flex min-w-0 items-center justify-between gap-1.5">
                <span className="truncate text-xs font-bold">
                  {copy(preset.labelKo, preset.labelEn)}
                </span>
                {selected ? <Check size={12} className="shrink-0" aria-hidden /> : null}
              </span>
              <span className="line-clamp-2 min-h-[1.75rem] text-xs leading-snug text-fg-3">
                {copy(preset.descriptionKo, preset.descriptionEn)}
              </span>
              <span className="flex flex-wrap items-center gap-1 tabular-nums">
                {lightingPreset ? (
                  <span className="w-fit rounded-full bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-3">
                    {copy(
                      `조명: ${lightingPreset.labelKo}`,
                      `Lighting: ${lightingPreset.labelEn}`,
                    )}
                  </span>
                ) : null}
                {bundleLink ? (
                  <span
                    data-testid={`bg3d-scene-pack-bundle-link-${preset.id}`}
                    title={bundleLink.packs.map((pack) => pack.packTitle).join(" · ")}
                    className="w-fit rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent"
                  >
                    {copy(
                      `번들 팩 ${bundleLink.packs.length}종 · 소재 ${bundleLink.totalPlaceable}개`,
                      `${bundleLink.packs.length} bundle packs · ${bundleLink.totalPlaceable} assets`,
                    )}
                  </span>
                ) : null}
                {backdropPlates.length > 0 ? (
                  <span
                    data-testid={`bg3d-scene-pack-backdrop-${preset.id}`}
                    title={backdropPlates.map((plate) => plate.labelKo).join(" · ")}
                    className="w-fit rounded-full bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-3"
                  >
                    {copy(
                      `2K 배경 플레이트 ${backdropPlates.length}종`,
                      `${backdropPlates.length} 2K backdrop plates`,
                    )}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {/* Collapsible 39 CC0 2K Backdrop Plate Browser (single-depth disclosure) */}
      <details
        open={backdropOpen}
        data-testid="bg3d-cc0-backdrop-plate-picker"
        className="mt-3 border-t border-line pt-2"
      >
        <summary
          data-testid="bg3d-cc0-backdrop-plate-toggle"
          onClick={(event) => {
            event.preventDefault();
            if (!disabled) setBackdropOpen((prev) => !prev);
          }}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent marker:content-none"
        >
          <span className="tabular-nums">
            {copy(
              `2K 배경 플레이트 (${STUDIO_BG3D_CC0_BACKDROP_PLATE_CATALOG.length}종)`,
              `2K backdrop plates (${STUDIO_BG3D_CC0_BACKDROP_PLATE_CATALOG.length})`,
            )}
          </span>
          <span className="shrink-0 text-xs font-semibold text-accent">
            {backdropOpen ? copy("접기", "Hide") : copy("열기", "Open")}
          </span>
        </summary>

        <div className="mt-2 space-y-2 pt-1">
          <div className="flex flex-wrap gap-1" role="group" aria-label={copy("배경 플레이트 분류", "Backdrop plate category")}>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={backdropCategory === null}
              onClick={() => setBackdropCategory(null)}
              className={cx(
                "min-h-11 min-w-11 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                backdropCategory === null
                  ? "border-accent/60 bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-3",
              )}
            >
              {copy(`전체 (${STUDIO_BG3D_CC0_BACKDROP_PLATE_CATALOG.length})`, `All (${STUDIO_BG3D_CC0_BACKDROP_PLATE_CATALOG.length})`)}
            </button>
            {STUDIO_BG3D_CC0_BACKDROP_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                disabled={disabled}
                aria-pressed={backdropCategory === cat.id}
                data-testid={`bg3d-cc0-backdrop-cat-${cat.id}`}
                onClick={() => setBackdropCategory(cat.id)}
                className={cx(
                  "min-h-11 min-w-11 rounded-full border px-2 py-0.5 text-xs font-semibold",
                  backdropCategory === cat.id
                    ? "border-accent/60 bg-accent-soft text-accent"
                    : "border-line bg-panel text-fg-3",
                )}
              >
                {copy(cat.labelKo, cat.labelEn)}
              </button>
            ))}
          </div>
          <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
            {visibleBackdrops.map((plate) => {
              const isSelected = selectedBackdropId === plate.id;
              const imgFailed = failedPlateIds.has(plate.id);
              return (
                <button
                  key={plate.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={isSelected}
                  data-testid={`bg3d-cc0-backdrop-item-${plate.id}`}
                  onClick={() => applyBackdropLighting(plate)}
                  className={cx(
                    "flex min-h-11 flex-col gap-1 rounded-md border p-1.5 text-left transition-colors motion-reduce:transition-none",
                    isSelected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:bg-raised",
                  )}
                >
                  {!imgFailed ? (
                    <img
                      src={plate.previewUrl}
                      alt={plate.labelKo}
                      width={320}
                      height={180}
                      loading="lazy"
                      decoding="async"
                      onError={() => setFailedPlateIds((prev) => new Set(prev).add(plate.id))}
                      className="h-12 w-full rounded object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-12 w-full items-center justify-center rounded bg-raised text-xs text-fg-3"
                    >
                      2K
                    </span>
                  )}
                  <span className="truncate text-xs font-bold">{plate.labelKo}</span>
                  <span className="text-xs tabular-nums text-fg-3">
                    2048×1152 · {plate.recommendedLightingPresetId}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </details>

      <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
        {copy(
          "환경 이미지: Poly Haven (CC0)",
          "Environment images: Poly Haven (CC0)",
        )}
      </p>
    </section>
  );
}
