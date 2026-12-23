import { Plus, Trash2 } from "lucide-react";

import {
  MANIFEST_BUILDER_3D_PRESET_RECIPE_ID,
  MANIFEST_BUILDER_BRUSH_FAMILY_OPTIONS,
  MANIFEST_BUILDER_CC0_2D_OPTIONS,
  MANIFEST_BUILDER_CC0_3D_MODEL_OPTIONS,
  MANIFEST_BUILDER_FILTER_OPTIONS,
  MANIFEST_BUILDER_ORIGINAL_2D_OPTIONS,
  MANIFEST_BUILDER_TEMPLATE_OPTIONS,
  type ManifestBuilderVerifiedAssetOption,
} from "../models/market-multi-kind-manifest";

import type { CreatorMarketplaceResourceKind } from "@/shared/lib/creator-marketplace-resource-contract";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface MarketMultiKindPayloadFieldsProps {
  readonly kind: CreatorMarketplaceResourceKind;
  readonly origin: "original" | "permissive";
  readonly swatches: readonly string[];
  readonly newSwatch: string;
  readonly onNewSwatchChange: (next: string) => void;
  readonly onAddSwatch: () => void;
  readonly onRemoveSwatch: (hex: string) => void;
  readonly filterEngine: string;
  readonly filterStrength: number;
  readonly filterWarmth: number;
  readonly onFilterEngineChange: (next: string) => void;
  readonly onFilterStrengthChange: (next: number) => void;
  readonly onFilterWarmthChange: (next: number) => void;
  readonly templateId: string;
  readonly onTemplateIdChange: (next: string) => void;
  readonly brushPresetFamily: string;
  readonly brushSize: number;
  readonly brushSmoothing: number;
  readonly onBrushPresetFamilyChange: (next: string) => void;
  readonly onBrushSizeChange: (next: number) => void;
  readonly onBrushSmoothingChange: (next: number) => void;
  readonly recipeMode: "procedural-recipe" | "builtin-ref";
  readonly recipeId: string;
  readonly detailLevel: number;
  readonly onRecipeModeChange: (next: "procedural-recipe" | "builtin-ref") => void;
  readonly onRecipeIdChange: (next: string) => void;
  readonly onSelectVerifiedAsset: (option: ManifestBuilderVerifiedAssetOption) => void;
  readonly onDetailLevelChange: (next: number) => void;
}

const INPUT_CLASS =
  "mt-1 block min-h-11 w-full rounded-lg border border-line bg-card px-2.5 text-base text-fg sm:text-xs";
const MONO_INPUT_CLASS =
  "mt-1 block min-h-11 w-full rounded-lg border border-line bg-card px-2.5 font-mono text-base text-fg tabular-nums sm:text-xs";

export function MarketMultiKindPayloadFields({
  kind,
  origin,
  swatches,
  newSwatch,
  onNewSwatchChange,
  onAddSwatch,
  onRemoveSwatch,
  filterEngine,
  filterStrength,
  filterWarmth,
  onFilterEngineChange,
  onFilterStrengthChange,
  onFilterWarmthChange,
  templateId,
  onTemplateIdChange,
  brushPresetFamily,
  brushSize,
  brushSmoothing,
  onBrushPresetFamilyChange,
  onBrushSizeChange,
  onBrushSmoothingChange,
  recipeMode,
  recipeId,
  detailLevel,
  onRecipeModeChange,
  onRecipeIdChange,
  onSelectVerifiedAsset,
  onDetailLevelChange,
}: MarketMultiKindPayloadFieldsProps) {
  const t = useBilingual("MarketMultiKindManifestBuilder");

  const verifiedOptions: readonly ManifestBuilderVerifiedAssetOption[] =
    kind === "3d-asset"
      ? MANIFEST_BUILDER_CC0_3D_MODEL_OPTIONS
      : kind === "asset"
        ? origin === "permissive"
          ? MANIFEST_BUILDER_CC0_2D_OPTIONS
          : MANIFEST_BUILDER_ORIGINAL_2D_OPTIONS
        : [
            {
              id: MANIFEST_BUILDER_3D_PRESET_RECIPE_ID,
              label: t(
                "Studio 3D 절차형 스타터 키트 (기본 내장)",
                "Studio 3D procedural starter kit",
              ),
            },
          ];

  const selectedVerifiedOption = verifiedOptions.find((opt) => opt.id === recipeId);

  return (
    <div className="rounded-xl border border-accent/25 bg-panel/60 p-3.5">
      {kind === "palette" ? (
        <div className="space-y-2.5">
          <strong className="block text-xs font-bold text-fg">
            {t("팔레트 컬러 스와치 구성", "Palette hex swatches")} ({swatches.length}/64)
          </strong>
          <div className="flex flex-wrap items-center gap-1.5">
            {swatches.map((hex) => (
              <span
                key={hex}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2 py-1 font-mono text-xs text-fg"
              >
                <span
                  aria-hidden="true"
                  className="size-3.5 rounded border border-line"
                  style={{ backgroundColor: hex }}
                />
                {hex}
                {swatches.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`${hex} 색상 제거`}
                    onClick={() => onRemoveSwatch(hex)}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-fg-3 hover:text-bad focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="color"
              aria-label={t("추가할 스와치 색상 선택", "Pick swatch color")}
              value={/^#[0-9a-f]{6}$/iu.test(newSwatch) ? newSwatch : "#1f4435"}
              onChange={(event) => onNewSwatchChange(event.target.value.toLowerCase())}
              className="h-11 w-12 cursor-pointer rounded border border-line bg-card p-0.5"
            />
            <input
              value={newSwatch}
              onChange={(event) => onNewSwatchChange(event.target.value.toLowerCase())}
              aria-label={t("추가할 스와치 HEX 코드", "New swatch HEX code")}
              className="min-h-11 w-28 rounded border border-line bg-card px-2 font-mono text-base text-fg sm:text-xs"
            />
            <button
              type="button"
              onClick={onAddSwatch}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1 text-xs" })}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {t("색상 추가", "Add swatch")}
            </button>
          </div>
        </div>
      ) : kind === "filter" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-semibold text-fg">
            {t("필터 파이프라인 엔진", "Filter engine")}
            <select
              value={filterEngine}
              onChange={(event) => onFilterEngineChange(event.target.value)}
              className={INPUT_CLASS}
            >
              {MANIFEST_BUILDER_FILTER_OPTIONS.map((spec) => (
                <option key={spec.id} value={spec.id}>
                  {spec.label} ({spec.id})
                </option>
              ))}
              <option value="color-grade">color-grade (색보정)</option>
              <option value="halftone-screen">halftone-screen (스크린톤)</option>
              <option value="bloom-atmosphere">bloom-atmosphere (발광·무드)</option>
              <option value="ink-contrast">ink-contrast (선화 대비)</option>
            </select>
          </label>
          <label className="block text-xs font-semibold text-fg">
            {t("적용 강도 (%)", "Strength (%)")}: {filterStrength}%
            <input
              type="range"
              min={5}
              max={100}
              value={filterStrength}
              onChange={(event) => onFilterStrengthChange(Number(event.target.value))}
              className="mt-2 block min-h-11 w-full cursor-pointer"
            />
          </label>
          <label className="block text-xs font-semibold text-fg">
            {t("색온도 오프셋", "Warmth offset")}: {filterWarmth}
            <input
              type="range"
              min={-50}
              max={50}
              value={filterWarmth}
              onChange={(event) => onFilterWarmthChange(Number(event.target.value))}
              className="mt-2 block min-h-11 w-full cursor-pointer"
            />
          </label>
        </div>
      ) : kind === "template" ? (
        <label className="block text-xs font-semibold text-fg">
          {t("장면 템플릿 선택 (Studio 검증 템플릿)", "Scene template (Studio verified)")}
          <select
            value={
              MANIFEST_BUILDER_TEMPLATE_OPTIONS.some((opt) => opt.id === templateId)
                ? templateId
                : MANIFEST_BUILDER_TEMPLATE_OPTIONS[0].id
            }
            onChange={(event) => onTemplateIdChange(event.target.value)}
            className={INPUT_CLASS}
          >
            {MANIFEST_BUILDER_TEMPLATE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} ({option.id})
              </option>
            ))}
          </select>
        </label>
      ) : kind === "brush" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-semibold text-fg">
            {t("브러시 엔진 프리셋", "Brush engine preset")}
            <select
              value={
                MANIFEST_BUILDER_BRUSH_FAMILY_OPTIONS.some((opt) => opt.id === brushPresetFamily)
                  ? brushPresetFamily
                  : "gpen"
              }
              onChange={(event) => onBrushPresetFamilyChange(event.target.value)}
              className={INPUT_CLASS}
            >
              {MANIFEST_BUILDER_BRUSH_FAMILY_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-fg">
            {t("기본 브러시 크기 (px)", "Default size (px)")}
            <input
              type="number"
              min={1}
              max={200}
              value={brushSize}
              onChange={(event) => {
                const next = Number(event.target.value);
                onBrushSizeChange(Number.isFinite(next) && next >= 1 ? Math.min(200, next) : 1);
              }}
              className={MONO_INPUT_CLASS}
            />
          </label>
          <label className="block text-xs font-semibold text-fg">
            {t("손떨림 보정 기본값", "Stabilization")}
            <input
              type="number"
              min={0}
              max={100}
              value={brushSmoothing}
              onChange={(event) => {
                const next = Number(event.target.value);
                onBrushSmoothingChange(Number.isFinite(next) ? Math.max(0, Math.min(100, next)) : 0);
              }}
              className={MONO_INPUT_CLASS}
            />
          </label>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block text-xs font-semibold text-fg">
              {t("전달 모드", "Delivery mode")}
              <select
                value={recipeMode}
                onChange={(event) =>
                  onRecipeModeChange(event.target.value as "procedural-recipe" | "builtin-ref")
                }
                className={INPUT_CLASS}
              >
                <option value="procedural-recipe">procedural-recipe (절차형 레시피)</option>
                <option value="builtin-ref">builtin-ref (내장 런타임 참조)</option>
              </select>
            </label>
            <label className="block text-xs font-semibold text-fg">
              {t("Studio 검증 소재 선택", "Studio verified reference")}
              <select
                value={selectedVerifiedOption?.id ?? verifiedOptions[0]?.id ?? ""}
                onChange={(event) => {
                  const chosen = verifiedOptions.find((opt) => opt.id === event.target.value);
                  if (chosen) onSelectVerifiedAsset(chosen);
                }}
                className={INPUT_CLASS}
              >
                {verifiedOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {recipeMode === "procedural-recipe" ? (
              <label className="block text-xs font-semibold text-fg">
                {t("디테일 단계 (1~5)", "Detail level (1–5)")}
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={detailLevel}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    onDetailLevelChange(
                      Number.isFinite(next) && next >= 1 ? Math.min(5, next) : 1,
                    );
                  }}
                  className={MONO_INPUT_CLASS}
                />
              </label>
            ) : (
              <label className="block text-xs font-semibold text-fg">
                {t("레시피 / 런타임 슬러그", "Recipe / runtime slug")}
                <input
                  value={recipeId}
                  onChange={(event) => onRecipeIdChange(event.target.value)}
                  className={MONO_INPUT_CLASS}
                />
              </label>
            )}
          </div>
          {kind === "3d-asset" ? (
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {t(
                "검수된 CC0 3D 모델을 고르면 출처 URL과 CC0 사용권이 자동으로 맞춰져 Studio 3D 편집기에서 바로 열려요.",
                "Selecting a verified CC0 3D model syncs its source URL and CC0 license so it opens directly in Studio 3D.",
              )}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
