import { ChevronRight, Plus } from "lucide-react";

import {
  STUDIO_LAYER_NAVIGATOR_COARSE_TARGET as coarseTarget,
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
} from "./studio-layer-navigator-row-ui";

import type { LayerGroup } from "./layers";
import { resolveNextArtistLayerName } from "./studio-drawing-layer-name";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 만들어지는 레이어 이름은 원고 데이터라 한국어 그대로 두고, 버튼에 보이는 말만 영어 짝을 둔다. */
const STUDIO_ARTIST_LAYER_PRESETS = [
  { name: "배경", en: "Background" },
  { name: "밑색", en: "Flats" },
  { name: "명암", en: "Shading" },
  { name: "선화", en: "Line art" },
  { name: "하이라이트", en: "Highlights" },
] as const;

export interface StudioLayerQuickCreateBarProps {
  readonly groups: readonly LayerGroup[];
  readonly disabled: boolean;
  readonly onCreateLayer: (name: string) => void;
  /** 지금 레이어 안에 그리고 있을 때만 준다. 대상을 비워 레이어 밖에 그리게 한다. */
  readonly onLeaveLayer?: () => void;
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
  onLeaveLayer,
}: StudioLayerQuickCreateBarProps) {
  const bt = useBilingual("studio.layerQuickCreate");
  return (
    <div
      data-studio-layer-quick-create-bar="true"
      className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 pb-0.5"
      role="group"
      aria-label={bt("새 그리기 레이어 빠르게 추가", "Quick-add drawing layers")}
    >
      <button
        type="button"
        disabled={disabled}
        data-studio-layer-quick-create="true"
        onClick={() => onCreateLayer(resolveNextArtistLayerName(groups))}
        className={cn(
          "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-accent/55 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors duration-150 [word-break:keep-all] hover:border-accent hover:bg-accent hover:text-on-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
          coarseTarget,
          focusRing,
        )}
      >
        <Plus size={14} aria-hidden />
        <span>{bt("새 그리기 그룹", "New drawing group")}</span>
      </button>
      {onLeaveLayer ? (
        <button
          type="button"
          disabled={disabled}
          onClick={onLeaveLayer}
          className={cn(
            "inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 [word-break:keep-all] hover:border-accent/50 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
            coarseTarget,
            focusRing,
          )}
        >
          {bt("레이어 밖에 그리기", "Draw outside layers")}
        </button>
      ) : null}
      <details data-testid="layer-quick-presets-details" className="group min-w-0 flex-1">
        <summary
          className={cn(
            "inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 select-none [word-break:keep-all] hover:bg-raised hover:text-fg transition-colors duration-150 motion-reduce:transition-none",
            focusRing,
          )}
        >
          <ChevronRight
            size={13}
            aria-hidden
            className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
          />
          <span>{bt("단계별 레이어 빠른 추가", "Add layers by stage")}</span>
        </summary>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {STUDIO_ARTIST_LAYER_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              disabled={disabled}
              data-studio-layer-preset-create={preset.name}
              onClick={() => onCreateLayer(resolveNextArtistLayerName(groups, preset.name))}
              aria-label={bt(`${preset.name} 레이어 추가`, `Add ${preset.en} layer`)}
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 [word-break:keep-all] hover:border-accent/50 hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
                coarseTarget,
                focusRing,
              )}
            >
              {bt(preset.name, preset.en)}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
