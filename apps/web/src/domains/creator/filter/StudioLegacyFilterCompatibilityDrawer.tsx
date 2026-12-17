/**
 * 개별 레거시 필터 호환 서랍(Legacy Filter Compatibility Drawer).
 *
 * 스마트 필터 스택(`StudioSmartFiltersPanel`)·레이어 스타일(`StudioLayerStylePanel`)과
 * 기능이 겹치는 21개 개별 필드 인스펙터 패널을 단일 접이식 호환 서랍으로 통합한다.
 * - 신규 작업에서는 접힌 상태를 유지해 인스펙터 최상위 중복 노출을 제거한다.
 * - 기존 저장 문서에 레거시 필드가 하나라도 남아 있으면 적용 건수 배지와 함께 자동 전개해
 *   100% 하위 호환 편집을 보장한다.
 */
import { ChevronDown } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";

import type { StudioLayerQuickActionContext } from "./StudioLayerQuickActionsSection";
import type { El, ImageEl } from "../studio-element-model";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioImageFilterPanel = lazyRetry(
  () => import("../workspace/StudioImageFilterPanel").then((mod) => ({ default: mod.StudioImageFilterPanel })),
  "StudioImageFilterPanel",
);

const StudioColorBalanceSection = lazyRetry(
  () => import("../color/StudioColorBalancePanel").then((mod) => ({ default: mod.StudioColorBalanceSection })),
  "StudioColorBalanceSection",
);

const StudioChannelMixerSection = lazyRetry(
  () => import("../workspace/StudioChannelMixerPanel").then((mod) => ({ default: mod.StudioChannelMixerSection })),
  "StudioChannelMixerSection",
);

const StudioSelectiveHslSection = lazyRetry(
  () => import("../workspace/StudioSelectiveHslPanel").then((mod) => ({ default: mod.StudioSelectiveHslSection })),
  "StudioSelectiveHslSection",
);

const StudioVibranceSection = lazyRetry(
  () => import("../workspace/StudioVibrancePanel").then((mod) => ({ default: mod.StudioVibranceSection })),
  "StudioVibranceSection",
);

const StudioPhotoFilterSection = lazyRetry(
  () => import("../workspace/StudioPhotoFilterPanel").then((mod) => ({ default: mod.StudioPhotoFilterSection })),
  "StudioPhotoFilterSection",
);

const StudioColorToAlphaSection = lazyRetry(
  () => import("../color/StudioColorToAlphaPanel").then((mod) => ({ default: mod.StudioColorToAlphaSection })),
  "StudioColorToAlphaSection",
);

const StudioGradientMapSection = lazyRetry(
  () => import("../workspace/StudioGradientMapPanel").then((mod) => ({ default: mod.StudioGradientMapSection })),
  "StudioGradientMapSection",
);

const StudioClaritySection = lazyRetry(
  () => import("../workspace/StudioClarityPanel").then((mod) => ({ default: mod.StudioClaritySection })),
  "StudioClaritySection",
);

const StudioShadowHighlightSection = lazyRetry(
  () => import("../workspace/StudioShadowHighlightPanel").then((mod) => ({ default: mod.StudioShadowHighlightSection })),
  "StudioShadowHighlightSection",
);

const StudioGlowSection = lazyRetry(
  () => import("../workspace/StudioGlowPanel").then((mod) => ({ default: mod.StudioGlowSection })),
  "StudioGlowSection",
);

const StudioOutlineSection = lazyRetry(
  () => import("../workspace/StudioOutlinePanel").then((mod) => ({ default: mod.StudioOutlineSection })),
  "StudioOutlineSection",
);

const StudioHalftoneSection = lazyRetry(
  () => import("./StudioHalftonePanel").then((mod) => ({ default: mod.StudioHalftoneSection })),
  "StudioHalftoneSection",
);

const StudioGrainSection = lazyRetry(
  () => import("../workspace/StudioGrainPanel").then((mod) => ({ default: mod.StudioGrainSection })),
  "StudioGrainSection",
);

const StudioInkWashSection = lazyRetry(
  () => import("../brush/StudioInkWashPanel").then((mod) => ({ default: mod.StudioInkWashSection })),
  "StudioInkWashSection",
);

const StudioBlurSection = lazyRetry(
  () => import("../workspace/StudioBlurPanel").then((mod) => ({ default: mod.StudioBlurSection })),
  "StudioBlurSection",
);

const StudioDistortSection = lazyRetry(
  () => import("../workspace/StudioDistortPanel").then((mod) => ({ default: mod.StudioDistortSection })),
  "StudioDistortSection",
);

const StudioStylizeSection = lazyRetry(
  () => import("../workspace/StudioStylizePanel").then((mod) => ({ default: mod.StudioStylizeSection })),
  "StudioStylizeSection",
);

const StudioLightSection = lazyRetry(
  () => import("../workspace/StudioLightPanel").then((mod) => ({ default: mod.StudioLightSection })),
  "StudioLightSection",
);

const StudioDetailSection = lazyRetry(
  () => import("../workspace/StudioDetailPanel").then((mod) => ({ default: mod.StudioDetailSection })),
  "StudioDetailSection",
);

const StudioSketchSection = lazyRetry(
  () => import("../workspace/StudioSketchPanel").then((mod) => ({ default: mod.StudioSketchSection })),
  "StudioSketchSection",
);

function hasLegacyValue(value: unknown): boolean {
  if (value == null || value === false) return false;
  if (typeof value === "number") return value !== 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function hasBasicImageFilterFields(selected: ImageEl): boolean {
  return (
    hasLegacyValue(selected.blur)
    || hasLegacyValue(selected.brightness)
    || hasLegacyValue(selected.contrast)
    || hasLegacyValue(selected.grayscale)
    || hasLegacyValue(selected.sepia)
    || hasLegacyValue(selected.screentone)
    || hasLegacyValue(selected.lineart)
    || hasLegacyValue(selected.chromatic)
    || hasLegacyValue(selected.posterize)
    || hasLegacyValue(selected.noise)
    || hasLegacyValue(selected.saturation)
    || hasLegacyValue(selected.hue)
    || hasLegacyValue(selected.temperature)
    || hasLegacyValue(selected.sharpen)
    || hasLegacyValue(selected.pixelate)
    || hasLegacyValue(selected.inkThreshold)
    || hasLegacyValue(selected.invert)
    || hasLegacyValue(selected.duotoneShadow)
    || hasLegacyValue(selected.duotoneHighlight)
  );
}

function LegacySubsection({
  title,
  forceOpen = false,
  loadingLabel,
  children,
}: {
  readonly title: string;
  readonly forceOpen?: boolean;
  readonly loadingLabel: string;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(forceOpen);

  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);

  return (
    <div className="border-t border-line/40 pt-2 first:border-t-0 first:pt-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-xs font-medium text-fg-2 hover:bg-raised/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span>{title}</span>
        <ChevronDown
          size={13}
          aria-hidden
          className={open ? "shrink-0 rotate-180 transition-transform" : "shrink-0 transition-transform"}
        />
      </button>
      {open ? (
        <Suspense
          fallback={
            <div className="mt-1.5 rounded-lg border border-line bg-card/70 px-2.5 py-1.5 text-xs text-fg-3">
              {loadingLabel}
            </div>
          }
        >
          <div className="mt-1.5">{children}</div>
        </Suspense>
      ) : null}
    </div>
  );
}

export interface StudioLegacyFilterTitles {
  readonly basicFilter: string;
  readonly colorBalance: string;
  readonly channelMixer: string;
  readonly selectiveColor: string;
  readonly vibrance: string;
  readonly photoFilter: string;
  readonly colorToAlpha: string;
  readonly gradientMap: string;
  readonly clarity: string;
  readonly shadowHighlight: string;
  readonly glow: string;
  readonly outline: string;
  readonly halftone: string;
  readonly grain: string;
  readonly inkWash: string;
  readonly blurFx: string;
  readonly distort: string;
  readonly stylize: string;
  readonly light: string;
  readonly detail: string;
  readonly sketch: string;
}

export function StudioLegacyFilterCompatibilityDrawer({
  selected,
  onPatch,
  titles,
  loadingLabel,
  quickActionContext,
}: {
  readonly selected: ImageEl;
  readonly onPatch: (patch: Partial<El>) => boolean | void;
  readonly titles: StudioLegacyFilterTitles;
  readonly loadingLabel: string;
  /** 포토 필터 스위트의 레이어 퀵 액션이 쓸 읽기 주소·보호 이유·마스터 편집 여부. */
  readonly quickActionContext?: StudioLayerQuickActionContext;
}): React.ReactElement {
  const basicActive = hasBasicImageFilterFields(selected);
  const activeFlags = [
    basicActive,
    hasLegacyValue(selected.colorBalance),
    hasLegacyValue(selected.channelMixer),
    hasLegacyValue(selected.selectiveHsl),
    hasLegacyValue(selected.vibrance),
    hasLegacyValue(selected.photoFilter),
    hasLegacyValue(selected.colorToAlpha),
    hasLegacyValue(selected.gradientMap),
    hasLegacyValue(selected.clarity),
    hasLegacyValue(selected.shadowHighlight),
    hasLegacyValue(selected.glow),
    hasLegacyValue(selected.halftone),
    hasLegacyValue(selected.grain),
    hasLegacyValue(selected.inkWash),
    hasLegacyValue(selected.blurFx),
    hasLegacyValue(selected.distort),
    hasLegacyValue(selected.stylize),
    hasLegacyValue(selected.light),
    hasLegacyValue(selected.detail),
    hasLegacyValue(selected.sketch),
  ];
  const activeLegacyCount = activeFlags.filter(Boolean).length;
  const [open, setOpen] = useState(activeLegacyCount > 0);

  useEffect(() => {
    if (activeLegacyCount > 0) setOpen(true);
  }, [activeLegacyCount]);

  return (
    <section
      data-studio-legacy-filter-drawer="true"
      className="mt-3 rounded-xl border border-line/70 bg-card/35 p-2.5"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left text-xs font-semibold text-fg-2 transition-colors hover:bg-raised/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">개별 레거시 필터 · 기존 문서 호환 (21종)</span>
          {activeLegacyCount > 0 ? (
            <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-accent">
              적용 중 {activeLegacyCount}
            </span>
          ) : null}
        </span>
        <ChevronDown
          size={14}
          aria-hidden
          className={open ? "shrink-0 rotate-180 transition-transform" : "shrink-0 transition-transform"}
        />
      </button>
      <p className="mt-1 px-1.5 text-xs leading-relaxed text-fg-3">
        신규 보정은 위 스마트 필터(비파괴 86종)를 권장해요. 기존 문서에 저장된 개별 필터 값만 여기서 이어서 수정할 수 있어요.
      </p>
      {open ? (
        <div className="mt-2.5 space-y-2 border-t border-line/50 pt-2">
          <LegacySubsection title={titles.basicFilter} loadingLabel={loadingLabel} forceOpen={basicActive}>
            <StudioImageFilterPanel values={selected} onPatch={(patch) => onPatch(patch as Partial<El>)} />
          </LegacySubsection>
          <LegacySubsection title={titles.blurFx} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.blurFx)}>
            <StudioBlurSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.clarity} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.clarity)}>
            <StudioClaritySection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.detail} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.detail)}>
            <StudioDetailSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.distort} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.distort)}>
            <StudioDistortSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.photoFilter} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.photoFilter)}>
            <StudioPhotoFilterSection selected={selected} onPatch={onPatch} quickActionContext={quickActionContext} />
          </LegacySubsection>
          <LegacySubsection title={titles.colorBalance} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.colorBalance)}>
            <StudioColorBalanceSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.channelMixer} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.channelMixer)}>
            <StudioChannelMixerSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.selectiveColor} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.selectiveHsl)}>
            <StudioSelectiveHslSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.vibrance} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.vibrance)}>
            <StudioVibranceSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.colorToAlpha} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.colorToAlpha)}>
            <StudioColorToAlphaSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.gradientMap} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.gradientMap)}>
            <StudioGradientMapSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.shadowHighlight} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.shadowHighlight)}>
            <StudioShadowHighlightSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.glow} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.glow)}>
            <StudioGlowSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.outline} loadingLabel={loadingLabel} forceOpen={false}>
            <StudioOutlineSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.halftone} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.halftone)}>
            <StudioHalftoneSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.grain} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.grain)}>
            <StudioGrainSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.inkWash} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.inkWash)}>
            <StudioInkWashSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.stylize} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.stylize)}>
            <StudioStylizeSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.light} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.light)}>
            <StudioLightSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
          <LegacySubsection title={titles.sketch} loadingLabel={loadingLabel} forceOpen={hasLegacyValue(selected.sketch)}>
            <StudioSketchSection selected={selected} onPatch={onPatch} />
          </LegacySubsection>
        </div>
      ) : null}
    </section>
  );
}
