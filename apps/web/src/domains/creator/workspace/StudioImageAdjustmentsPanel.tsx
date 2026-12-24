import { lazyRetry } from "@/shared/lib/lazy-retry";
import "../shading/studio-normal-lighting-i18n";
import { StudioNormalMapTransferProvider } from "../shading/StudioNormalMapTransferProvider";
import { studioLiveAdjustmentDescriptorError } from "../contracts/studio-work-asset-contract";
import { StudioLiveAdjustmentControls } from "../live/StudioLiveAdjustmentControls";
import { StudioLegacyFilterCompatibilityDrawer } from "../filter/StudioLegacyFilterCompatibilityDrawer";
import { studioLookPatchAtStrength } from "../filter/studio-look-strength";
import { ChevronDown } from "lucide-react";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { isIdentityCurveChannels, normalizeCurve } from "./curves";
import { createStudioEffectId } from "./effect-favorites";
import { isIdentityLevelsChannels, normalizeLevels } from "./levels";
import { allFiltersResetPatch, extractFilterFields, looksResetPatch } from "./looks";
import { applyPhotoWebtoonPreset, resetPhotoWebtoonPreset } from "./photo-webtoon-preset";
import { scrollStudioInspectorTargetIntoView, useStudioInspectorFocusRequest } from "../inspector/inspector-focus-effect";
import { getStudioShadingAssistRequestSnapshot, subscribeStudioShadingAssistRequest } from "../shading/studio-shading-assist-open-request";
import { useStudioHistogramSource } from "./useStudioHistogramSource";

import type { LayerStylePatch } from "../layer/studio-layer-styles";
import type { StudioShadingCommitOutcome, StudioShadingCommitRequest } from "../shading/studio-shading-layer-commit-plan";
import type { StudioShadingLayerContext } from "../shading/studio-shading-lineart-reference";
import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { CurvePoint, CurveRgbChannels } from "./curves";
import type { StudioEffectFavoriteState, StudioEffectId } from "./effect-favorites";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioInspectorFocusTarget } from "../studio-inspector-focus";
import type { LevelsParams, LevelsRgbChannels } from "./levels";
import type { StudioLook } from "./looks";
import type { StudioColorMatchAuthority } from "../image-adjustments/StudioColorMatchSection";
import type { ReactNode } from "react";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function createLookEffectId(lookId: string): StudioEffectId {
  return createStudioEffectId("look", lookId);
}

const StudioCurvePanel = lazyRetry(() => import("./StudioCurvePanel").then((mod) => ({ default: mod.StudioCurvePanel })), "StudioCurvePanel");
const StudioSmartFiltersPanel = lazyRetry(() => import("../StudioSmartFiltersPanel").then((mod) => ({ default: mod.StudioSmartFiltersPanel })), "StudioSmartFiltersPanel");
const StudioLayerStylePanel = lazyRetry(() => import("../layer/StudioLayerStylePanel").then((mod) => ({ default: mod.StudioLayerStylePanel })), "StudioLayerStylePanel");
const StudioLevelsPanel = lazyRetry(() => import("./StudioLevelsPanel").then((mod) => ({ default: mod.StudioLevelsPanel })), "StudioLevelsPanel");
const StudioLooksPanel = lazyRetry(() => import("../StudioLooksPanel").then((mod) => ({ default: mod.StudioLooksPanel })), "StudioLooksPanel");
const StudioPhotoWebtoonPresetPanel = lazyRetry(() => import("./StudioPhotoWebtoonPresetPanel").then((mod) => ({ default: mod.StudioPhotoWebtoonPresetPanel })), "StudioPhotoWebtoonPresetPanel");
const StudioLineCleanupAndDustSection = lazyRetry(() =>
  import("../filter/StudioLineCleanupAndDustSection").then((mod) => ({ default: mod.StudioLineCleanupAndDustSection })),
 "StudioLineCleanupAndDustSection");
const PhotoshopProStudioWorkbench = lazyRetry(() => import("../filter/camera-raw-layer-fx/RasterStudioWorkbench"), "PhotoshopProStudioWorkbench");

interface StudioImageAdjustmentsPanelProps {
  selected: ImageEl;
  readableImageSrc?: string | null;
  colorMatchAuthority?: StudioColorMatchAuthority;
  onSelectDust?: (selection: import("../studio-selection-tools").PixelSelection) => void;
  destructiveEditDisabledReason?: string | null;
  filterClipboard: Partial<ImageFilterFields> | null;
  onSetFilterClipboard: (value: Partial<ImageFilterFields> | null) => void;
  /** patchEl과 같은 계약(false = 거절). 레이어 퀵 액션은 이 반환값과 다시 그려진 selected로 반영을 확인한다. */
  onPatch: (patch: Partial<El>) => boolean | void;
  /** 자동 명암 결과(레이어 두 장·바로 합성)를 커밋 한 번으로 넣는다. 없으면 자동 명암 섹션을 그리지 않는다. */
  onCommitShading?: (request: StudioShadingCommitRequest) => StudioShadingCommitOutcome;
  /** 자동 명암 "선화 참조" 후보를 고를 문서 레이어(REA 10회차). */
  shadingLayers?: StudioShadingLayerContext;
  effectFavoriteState: StudioEffectFavoriteState;
  onToggleEffectFavorite: (effectId: StudioEffectId) => void;
  onRememberEffectRecent: (effectId: StudioEffectId) => void;
}

type DeferredAdjustmentSectionProps = Pick<StudioImageAdjustmentsPanelProps, "selected" | "onPatch">;

const StudioAutoAdjustSection = lazyRetry(async () => {
  const [panelMod, autoAdjust] = await Promise.all([
    import("../filter/StudioAutoAdjustPanel"),
    import("../filter/auto-adjust"),
  ]);
  const Panel = panelMod.StudioAutoAdjustPanel;
  function StudioAutoAdjustSection({ selected, onPatch }: DeferredAdjustmentSectionProps) {
    const value = autoAdjust.normalizeAutoAdjust(selected.autoAdjust);
    return (
      <Panel
        value={value}
        onPatch={(patch) =>
          onPatch({
            autoAdjust: autoAdjust.normalizeAutoAdjust({ ...value, ...patch }),
          } as Partial<El>)
        }
        onApplyPreset={(v) => onPatch({ autoAdjust: v } as Partial<El>)}
        onReset={() => onPatch({ autoAdjust: undefined } as Partial<El>)}
      />
    );
  }
  return { default: StudioAutoAdjustSection };
}, "StudioAutoAdjustSection");

const StudioColorMatchSection = lazyRetry(() =>
  import("../image-adjustments/StudioColorMatchSection").then((mod) => ({ default: mod.StudioColorMatchSection })),
  "StudioColorMatchSection");

const StudioShadingAssistWiredPanel = lazyRetry(() =>
  import("../shading/StudioShadingAssistWiredPanel").then((mod) => ({ default: mod.StudioShadingAssistWiredPanel })),
 "StudioShadingAssistWiredPanel");

const StudioNormalLightingPanel = lazyRetry(() =>
  import("../shading/StudioNormalLightingPanel").then((mod) => ({ default: mod.StudioNormalLightingPanel })),
 "StudioNormalLightingPanel");

function hasAdjustmentValue(value: unknown) {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function AdjustmentSection({
  title,
  defaultOpen = false,
  forceOpen = false,
  focusTarget = null,
  loadingLabel,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  /** 다른 곳의 단추가 이 구역을 가리킬 때 쓰는 이름. */
  focusTarget?: StudioInspectorFocusTarget | null;
  loadingLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  const rootRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLButtonElement>(null);
  useStudioInspectorFocusRequest(focusTarget, () => {
    setOpen(true);
    scrollStudioInspectorTargetIntoView(rootRef.current);
    globalThis.requestAnimationFrame?.(() => headerRef.current?.focus({ preventScroll: true }));
  });

  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  return (
    <section ref={rootRef} className="mt-3 border-t border-line/50 pt-3" data-inspector-section={focusTarget ?? undefined}>
      <button
        ref={headerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-lg px-1.5 py-1 text-left text-xs font-semibold text-fg transition-colors hover:bg-raised/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span>{title}</span>
        <ChevronDown
          size={14}
          aria-hidden
          className={open ? "shrink-0 rotate-180 transition-transform" : "shrink-0 transition-transform"}
        />
      </button>
      {open ? (
        <Suspense
          fallback={
            <div className="mt-2 rounded-lg border border-line bg-card/70 px-3 py-2 text-xs text-fg-3">
              {loadingLabel}
            </div>
          }
        >
          <div className="mt-2">{children}</div>
        </Suspense>
      ) : null}
    </section>
  );
}

export function StudioImageAdjustmentsPanel({
  selected, readableImageSrc, destructiveEditDisabledReason, onSelectDust, colorMatchAuthority,
  filterClipboard, onSetFilterClipboard, onPatch, onCommitShading, shadingLayers,
  effectFavoriteState, onToggleEffectFavorite, onRememberEffectRecent,
}: StudioImageAdjustmentsPanelProps) {
  // 채널(r/g/b) 곡선·레벨 필드(curveCh/levelsCh) — ImageEl 타입 선언에는 아직 없어
  // ImageFilterFields로 읽는다(런타임은 같은 요소 객체라 patchEl 스프레드로 그대로 왕복된다).
  const filterFields: ImageFilterFields = selected;
  // 히스토그램 원본 픽셀 — src 키 LRU 캐시라 선택/src 변경 시에만 디코드되고
  // 레벨·톤커브 두 패널이 같은 디코드 1회를 공유한다.
  const histogramSource = useStudioHistogramSource(selected.src);
  // 모드 패널·생성 큐 등의 "자동 명암 열기" 대기 요청이 있으면 섹션을 펼친다(요청은 섹션 패널이 꺼낸다).
  const shadingRequested = useSyncExternalStore(subscribeStudioShadingAssistRequest, getStudioShadingAssistRequestSnapshot, () => null);
  const t = useT();
  const bt = useBilingual("studio.imageAdjustments");
  const sectionLoading = t("studio.imageAdjustments.sectionLoading");
  const sectionTitle = {
    lookPreset: t("studio.imageAdjustments.section.lookPreset"),
    smartFilter: t("studio.imageAdjustments.section.smartFilter"),
    photoToonFilter: t("studio.imageAdjustments.section.photoToonFilter"),
    basicFilter: t("studio.imageAdjustments.section.basicFilter"),
    level: t("studio.imageAdjustments.section.level"),
    layerStyle: t("studio.imageAdjustments.section.layerStyle"),
    toneCurve: t("studio.imageAdjustments.section.toneCurve"),
    colorBalance: t("studio.imageAdjustments.section.colorBalance"),
    channelMixer: t("studio.imageAdjustments.section.channelMixer"),
    selectiveColor: t("studio.imageAdjustments.section.selectiveColor"),
    vibrance: t("studio.imageAdjustments.section.vibrance"),
    photoFilter: t("studio.imageAdjustments.section.photoFilter"),
    colorToAlpha: t("studio.imageAdjustments.section.colorToAlpha"),
    gradientMap: t("studio.imageAdjustments.section.gradientMap"),
    autoAdjust: t("studio.imageAdjustments.section.autoAdjust"),
    clarity: t("studio.imageAdjustments.section.clarity"),
    shadowHighlight: t("studio.imageAdjustments.section.shadowHighlight"),
    glow: t("studio.imageAdjustments.section.glow"),
    outline: t("studio.imageAdjustments.section.outline"),
    halftone: t("studio.imageAdjustments.section.halftone"),
    grain: t("studio.imageAdjustments.section.grain"),
    inkWash: t("studio.imageAdjustments.section.inkWash"),
    blurFx: t("studio.imageAdjustments.section.blurFx"),
    distort: t("studio.imageAdjustments.section.distort"),
    stylize: t("studio.imageAdjustments.section.stylize"),
    light: t("studio.imageAdjustments.section.light"),
    detail: t("studio.imageAdjustments.section.detail"),
    sketch: t("studio.imageAdjustments.section.sketch"),
    colorMatch: bt("색감 맞추기", "Match colors"),
    shadingAssist: bt("자동 명암", "Auto shading"),
  };
  if (selected.adjustmentLayer) return <>
    <StudioLiveAdjustmentControls selected={selected} onPatch={onPatch} />
    <Suspense fallback={<p role="status">{sectionLoading}</p>}>
      <StudioSmartFiltersPanel stack={selected.smartFilters} maxEntries={24}
        validateStack={(next) => studioLiveAdjustmentDescriptorError(selected, next)} onChange={(smartFilters) => onPatch({ smartFilters })} />
    </Suspense>
  </>;
  return (
    <>
      <AdjustmentSection title={sectionTitle.lookPreset} loadingLabel={sectionLoading} defaultOpen>
        <StudioLooksPanel
          onApplyLook={(look: StudioLook, strength: number) => {
            onRememberEffectRecent(createLookEffectId(look.id));
            onPatch({ ...looksResetPatch(), ...studioLookPatchAtStrength(look.patch, strength) } as Partial<El>);
          }}
          onCopy={() => onSetFilterClipboard(extractFilterFields(selected))}
          onPaste={() => {
            if (filterClipboard) onPatch({ ...allFiltersResetPatch(), ...filterClipboard } as Partial<El>);
          }}
          onResetAll={() => onPatch(allFiltersResetPatch() as Partial<El>)}
          canPaste={!!filterClipboard}
          favoriteState={effectFavoriteState}
          onToggleFavorite={onToggleEffectFavorite}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.smartFilter}
        focusTarget="image.smart-filters"
        loadingLabel={sectionLoading}
        defaultOpen
      >
        <StudioSmartFiltersPanel
          stack={selected.smartFilters}
          onChange={(smartFilters) => onPatch({ smartFilters } as Partial<El>)}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.photoToonFilter}
        loadingLabel={sectionLoading}
        defaultOpen
      >
        <StudioPhotoWebtoonPresetPanel
          onApplyPreset={(preset) => onPatch(applyPhotoWebtoonPreset(filterFields, preset.id) as Partial<El>)}
          onReset={() => onPatch(resetPhotoWebtoonPreset(filterFields) as Partial<El>)}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.level}
        loadingLabel={sectionLoading}
        defaultOpen
      >
        <StudioLevelsPanel
          histogramSource={histogramSource}
          value={normalizeLevels({
            blackPoint: selected.levelsBlack,
            whitePoint: selected.levelsWhite,
            gamma: selected.levelsGamma,
            outBlack: selected.levelsOutBlack,
            outWhite: selected.levelsOutWhite,
          })}
          channels={filterFields.levelsCh}
          onPatch={(patch) =>
            onPatch({
              ...(patch.blackPoint !== undefined ? { levelsBlack: patch.blackPoint } : {}),
              ...(patch.whitePoint !== undefined ? { levelsWhite: patch.whitePoint } : {}),
              ...(patch.gamma !== undefined ? { levelsGamma: patch.gamma } : {}),
              ...(patch.outBlack !== undefined ? { levelsOutBlack: patch.outBlack } : {}),
              ...(patch.outWhite !== undefined ? { levelsOutWhite: patch.outWhite } : {}),
            } as Partial<El>)
          }
          onChannelsChange={(ch: LevelsRgbChannels) => {
            // 전 채널이 항등이면 필드 자체를 비워 저장본을 깨끗하게 유지한다(없음=항등 하위호환).
            const patch: Partial<ImageFilterFields> = {
              levelsCh: isIdentityLevelsChannels(ch) ? undefined : ch,
            };
            onPatch(patch as Partial<El>);
          }}
          onApplyPreset={(p: LevelsParams) =>
            onPatch({
              levelsBlack: p.blackPoint,
              levelsWhite: p.whitePoint,
              levelsGamma: p.gamma,
              levelsOutBlack: p.outBlack,
              levelsOutWhite: p.outWhite,
            } as Partial<El>)
          }
          onReset={() => {
            const patch: Partial<ImageFilterFields> = {
              levelsBlack: undefined,
              levelsWhite: undefined,
              levelsGamma: undefined,
              levelsOutBlack: undefined,
              levelsOutWhite: undefined,
              levelsCh: undefined,
            };
            onPatch(patch as Partial<El>);
          }}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.layerStyle}
        focusTarget="image.layer-style"
        loadingLabel={sectionLoading}
        defaultOpen
      >
        <StudioLayerStylePanel
          values={selected as LayerStylePatch}
          onPatch={(patch) => onPatch(patch as Partial<El>)}
          outline={selected.outline}
          onOutlineChange={(next) => onPatch({ outline: next } as Partial<El>)}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.toneCurve}
        loadingLabel={sectionLoading}
        defaultOpen={hasAdjustmentValue(selected.curve) || hasAdjustmentValue(filterFields.curveCh)}
      >
        <StudioCurvePanel
          histogramSource={histogramSource}
          points={normalizeCurve(selected.curve)}
          channels={filterFields.curveCh}
          onChange={(pts: CurvePoint[]) => onPatch({ curve: pts } as Partial<El>)}
          onChannelsChange={(ch: CurveRgbChannels) => {
            // 전 채널이 항등이면 필드 자체를 비워 저장본을 깨끗하게 유지한다(없음=항등 하위호환).
            const patch: Partial<ImageFilterFields> = {
              curveCh: isIdentityCurveChannels(ch) ? undefined : ch,
            };
            onPatch(patch as Partial<El>);
          }}
          onReset={() => {
            const patch: Partial<ImageFilterFields> = { curve: undefined, curveCh: undefined };
            onPatch(patch as Partial<El>);
          }}
        />
      </AdjustmentSection>

      <AdjustmentSection
        title={sectionTitle.autoAdjust}
        loadingLabel={sectionLoading}
        forceOpen={hasAdjustmentValue(selected.autoAdjust)}
      >
        <StudioAutoAdjustSection selected={selected} onPatch={onPatch} />
      </AdjustmentSection>

      <AdjustmentSection title={sectionTitle.colorMatch} loadingLabel={sectionLoading}>
        <StudioColorMatchSection selected={selected} onPatch={onPatch}
          readableImageSrc={readableImageSrc ?? null} disabledReason={destructiveEditDisabledReason ?? null}
          authority={colorMatchAuthority ?? null} />
      </AdjustmentSection>

      <StudioNormalMapTransferProvider selected={selected} shadingLayers={shadingLayers} disabledReason={destructiveEditDisabledReason}>
      {onCommitShading ? (
        <AdjustmentSection title={sectionTitle.shadingAssist} loadingLabel={sectionLoading} forceOpen={shadingRequested !== null && shadingRequested.geometry !== "normal-map"}>
          <StudioShadingAssistWiredPanel selected={selected} readableImageSrc={readableImageSrc} onCommitShading={onCommitShading} destructiveEditDisabledReason={destructiveEditDisabledReason} shadingLayers={shadingLayers} />
        </AdjustmentSection>
      ) : null}

      {onCommitShading ? (
        <AdjustmentSection title={t("studio.normalLighting.title", "노멀맵 · 다중 광원")} loadingLabel={sectionLoading}
          forceOpen={shadingRequested?.geometry === "normal-map"}>
          <StudioNormalLightingPanel key={selected.id} selected={selected} readableImageSrc={readableImageSrc}
            onCommitShading={onCommitShading} destructiveEditDisabledReason={destructiveEditDisabledReason} shadingLayers={shadingLayers} />
        </AdjustmentSection>
      ) : null}

      </StudioNormalMapTransferProvider>

      <AdjustmentSection title={bt("선화 정리 · 먼지 제거 · 분위기 색감", "Clean line art · remove dust · mood colors")} loadingLabel={sectionLoading}>
        <StudioLineCleanupAndDustSection
          key={JSON.stringify([selected.id, selected.flipped, selected.flippedY])}
          imageSrc={readableImageSrc ?? selected.src}
          onSelectDustMask={onSelectDust && readableImageSrc ? async ({ mode, dustSize }, signal) => {
            const { selectStudioSmallRegions } = await import("../selection/studio-small-region-selection");
            const selection = await selectStudioSmallRegions(readableImageSrc, {
              kind: mode === "remove-from-white" ? "ink" : mode === "remove-from-transparency" ? "opaque" : "gap",
              maxExtent: dustSize ?? 3, flipX: selected.flipped, flipY: selected.flippedY,
            }, signal);
            signal.throwIfAborted();
            if (!selection) return false;
            onSelectDust(selection);
            return true;
          } : undefined}
          onCommitImageSrc={(src) => onPatch({ src })}
          onExtractGradientStops={(stops) => onPatch({ gradientMap: { stops: stops.map((s) => ({ pos: s.pos, color: s.color })) } })}
        />
      </AdjustmentSection>

      <AdjustmentSection title={bt("포토샵 프로 랩 열기", "Open pro photo lab")} loadingLabel={sectionLoading}>
        <PhotoshopProStudioWorkbench selected={selected} onPatch={onPatch} />
      </AdjustmentSection>

      <StudioLegacyFilterCompatibilityDrawer
        selected={selected}
        onPatch={onPatch}
        titles={sectionTitle}
        loadingLabel={sectionLoading}
        quickActionContext={{
          readableImageSrc,
          protectedSourceReason: destructiveEditDisabledReason,
          masterEditMode: shadingLayers?.masterEditMode,
        }}
      />
    </>
  );
}
