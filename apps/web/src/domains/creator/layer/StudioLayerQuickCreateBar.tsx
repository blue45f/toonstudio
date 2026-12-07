import { ChevronRight, Plus } from "lucide-react";

import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
} from "./studio-layer-navigator-row-ui";

import type { LayerGroup } from "../studio-layers";

import { cn } from "@/shared/lib/utils";

const STUDIO_ARTIST_LAYER_PRESETS = [
  "배경",
  "밑색",
  "명암",
  "선화",
  "하이라이트",
] as const;

function resolveNextArtistLayerName(
  groups: readonly LayerGroup[],
  preferredBase?: string,
): string {
  const existingNames = new Set(groups.map((group) => group.name.trim()));
  if (preferredBase) {
    const trimmed = preferredBase.trim();
    if (!existingNames.has(trimmed)) return trimmed;
    let suffix = 2;
    while (existingNames.has(`${trimmed} ${suffix}`)) suffix += 1;
    return `${trimmed} ${suffix}`;
  }
  let index = groups.length + 1;
  while (existingNames.has(`레이어 ${index}`)) index += 1;
  return `레이어 ${index}`;
}

export interface StudioLayerQuickCreateBarProps {
  readonly groups: readonly LayerGroup[];
  readonly disabled: boolean;
  readonly onCreateLayer: (name: string) => void;
}

/**
 * 상업 일러스트·웹툰 작가용 새 그리기 레이어 생성 바.
 * 핵심 `+ 새 레이어`만 상시 노출하고 5대 공정 프리셋(배경 · 밑색 · 명암 · 선화 · 하이라이트)은
 * `<details>`(단계별 레이어 빠른 추가)로 접어 레이어 트리 세로 공간을 확보한다.
 */
export function StudioLayerQuickCreateBar({
  groups,
  disabled,
  onCreateLayer,
}: StudioLayerQuickCreateBarProps) {
  return (
    <div
      data-studio-layer-quick-create-bar="true"
      className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 pb-0.5"
      role="group"
      aria-label="새 그리기 레이어 빠르게 추가"
    >
      <button
        type="button"
        disabled={disabled}
        data-studio-layer-quick-create="true"
        onClick={() => onCreateLayer(resolveNextArtistLayerName(groups))}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-accent/55 bg-accent-soft px-3 text-xs font-semibold text-accent active:scale-[0.98] transition-colors duration-150 [word-break:keep-all] hover:border-accent hover:bg-accent hover:text-on-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
          coarseTarget,
          focusRing,
        )}
      >
        <Plus size={14} aria-hidden />
        <span>새 레이어</span>
      </button>
      <details data-testid="layer-quick-presets-details" className="group min-w-0 flex-1">
        <summary
          className={cn(
            "inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 select-none [word-break:keep-all] hover:bg-raised hover:text-fg active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
            focusRing,
          )}
        >
          <ChevronRight
            size={13}
            aria-hidden
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
          />
          <span>단계별 레이어 빠른 추가</span>
        </summary>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {STUDIO_ARTIST_LAYER_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={disabled}
              data-studio-layer-preset-create={preset}
              onClick={() => onCreateLayer(resolveNextArtistLayerName(groups, preset))}
              aria-label={`${preset} 레이어 추가`}
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-line bg-card px-3 text-xs font-medium text-fg-2 active:scale-[0.98] transition-colors duration-150 [word-break:keep-all] hover:border-accent/50 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                coarseTarget,
                focusRing,
              )}
            >
              {preset}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
