/**
 * Studio Photo Filter Panel
 * 선택된 이미지의 포토 필터(Photo Filter) 보정 인스펙터 — 원클릭 색조 프리셋 +
 * 필터 색 + 농도(density) 슬라이더 + 광도 유지(preserveLuminosity) 체크박스.
 * studio-photo-filter 엔진의 PhotoFilter를 props로 읽고 onPatch/onApplyPreset/onReset으로만 쓴다.
 * 아래 "고급 웹 필터 · 퀵 액션 스위트"는 펼칠 때만 불러온다. 웹 필터 프리셋은 예시 픽셀 미리보기만 바꾸고(포토 필터
 * 값도 건드리지 않는다), 퀵 액션은 quickActionHost가 가리키는 선택 레이어를 실제로 바꾼다(REA 16회차).
 */
import { RotateCcw } from "lucide-react";
import { Suspense, useState } from "react";

import { StudioCanonicalFilterNotice } from "../filter/StudioCanonicalFilterNotice";
import { StudioSliderRow, StudioSwatchChip } from "../studio-panel-ui";
import {
  isIdentityPhotoFilter,
  PHOTO_FILTER_DENSITY_RANGE,
  PHOTO_FILTER_PRESETS,
  type PhotoFilter,
  normalizePhotoFilter,
} from "./photo-filter";

import type { StudioLayerQuickActionContext, StudioLayerQuickActionHost } from "../filter/StudioLayerQuickActionsSection";
import type { El, ImageEl } from "../studio-element-model";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyStudioPhotoshopFeatureSuitePanel = lazyRetry(
  () => import("../filter/StudioRasterFeatureSuitePanel").then((m) => ({ default: m.StudioPhotoshopFeatureSuitePanel })),
  "StudioPhotoshopFeatureSuitePanel",
);

export function StudioPhotoFilterPanel({
  value,
  onPatch,
  onApplyPreset,
  onReset,
  quickActionHost,
}: {
  value: PhotoFilter;
  onPatch: (patch: Partial<PhotoFilter>) => void;
  onApplyPreset: (v: PhotoFilter) => void;
  onReset: () => void;
  /** 스위트의 레이어 퀵 액션이 바꿀 선택 레이어와 쓰기 경로. 없으면 퀵 액션은 이유와 함께 꺼진다. */
  quickActionHost?: StudioLayerQuickActionHost | null;
}): React.ReactElement {
  // 농도 0(보정 없음)이면 리셋 비활성 + "없음" 프리셋 칩을 활성으로 표시.
  const isIdentity = isIdentityPhotoFilter(value);
  const [featureSuiteOpen, setFeatureSuiteOpen] = useState(false);

  return (
    <div className="space-y-2">
      {/* 헤더 + 항등 복귀 */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg-3 uppercase tracking-wider">포토 필터 (Photo Filter)</p>
        <button
          type="button"
          onClick={onReset}
          disabled={isIdentity}
          className={buttonClass({ size: "sm", variant: "quiet" })}
          title="포토 필터를 제거하고 색조 없는 원본으로 되돌립니다."
        >
          <RotateCcw className="size-3.5" />
          원본으로
        </button>
      </div>

      {/* 원클릭 색조 프리셋 칩 — 절대값으로 덮어쓴다(누적 아님). 스와치는 프리셋 색으로 칠한다. */}
      <div className="flex flex-wrap gap-1.5">
        {PHOTO_FILTER_PRESETS.map((preset) => (
          <StudioSwatchChip
            key={preset.id}
            color={preset.value.color}
            label={preset.label}
            active={preset.id === "none" && isIdentity}
            title={preset.tip}
            onClick={() => onApplyPreset(preset.value)}
          />
        ))}
      </div>

      {/* 필터 색 — input[type=color]는 빈 값 불가라 항상 #rrggbb를 들고 있다. */}
      <label className="flex items-center gap-2 text-xs text-fg-2">
        필터 색
        <input
          type="color"
          value={value.color}
          onChange={(e) => onPatch({ color: e.target.value })}
          className="h-7 w-7 cursor-pointer rounded border border-line bg-card"
        />
      </label>

      {/* 농도(density) 슬라이더 — 범위는 PHOTO_FILTER_DENSITY_RANGE에서. 0이면 항등. */}
      <StudioSliderRow
        label="농도 (Density)"
        min={PHOTO_FILTER_DENSITY_RANGE.min}
        max={PHOTO_FILTER_DENSITY_RANGE.max}
        step={PHOTO_FILTER_DENSITY_RANGE.step}
        value={value.density}
        onChange={(n) => onPatch({ density: n })}
        readout={`${value.density}%`}
      />

      {/* 광도 유지 — 켜면 색조 적용 후 픽셀 밝기를 원본 휘도로 되돌린다. */}
      <label className="flex items-center gap-1.5 text-xs text-fg-2 cursor-pointer">
        <input
          type="checkbox"
          checked={value.preserveLuminosity}
          onChange={(e) => onPatch({ preserveLuminosity: e.target.checked })}
          className="size-3.5 accent-accent cursor-pointer"
        />
        광도 유지 (Preserve Luminosity)
      </label>
      <details
        onToggle={(event) => setFeatureSuiteOpen(event.currentTarget.open)}
        className="rounded-xl border border-line bg-card/80"
      >
        <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
          고급 웹 필터 · 퀵 액션 스위트
        </summary>
        {featureSuiteOpen ? (
          <div className="space-y-2 border-t border-line p-2.5">
            <Suspense fallback={<p className="text-xs text-fg-3">고급 웹 필터 스위트를 준비하고 있어요.</p>}>
              <LazyStudioPhotoshopFeatureSuitePanel quickActionHost={quickActionHost} />
            </Suspense>
          </div>
        ) : null}
      </details>
      <StudioCanonicalFilterNotice panelId="StudioPhotoFilterPanel" />
    </div>
  );
}

export interface StudioPhotoFilterSectionProps {
  readonly selected: ImageEl;
  /** patchEl과 같은 계약(false = 거절). 퀵 액션은 거절을 보고 실패로 알린다. */
  readonly onPatch: (patch: Partial<El>) => boolean | void;
  /** 포토 필터 스위트의 레이어 퀵 액션이 쓸 읽기 주소·보호 이유·마스터 편집 여부. */
  readonly quickActionContext?: StudioLayerQuickActionContext;
}

/**
 * 레거시 호환 서랍의 포토 필터 칸. 공용 StudioImageFilterSection과 같은 값 정규화·적용을 하되, 스위트의 레이어 퀵 액션이
 * 선택 레이어와 patchEl의 거절 신호(false)를 받아야 해서 패널에 quickActionHost를 직접 넘긴다.
 */
export function StudioPhotoFilterSection({ selected, onPatch, quickActionContext }: StudioPhotoFilterSectionProps) {
  const value = normalizePhotoFilter(selected.photoFilter);
  return (
    <StudioPhotoFilterPanel
      value={value}
      onPatch={(patch) => {
        onPatch({ photoFilter: normalizePhotoFilter({ ...value, ...patch }) });
      }}
      onApplyPreset={(next) => {
        onPatch({ photoFilter: next });
      }}
      onReset={() => {
        onPatch({ photoFilter: undefined });
      }}
      quickActionHost={{ ...quickActionContext, selected, onPatch }}
    />
  );
}
