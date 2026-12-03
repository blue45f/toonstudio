import { ArrowDown, ArrowUp } from "lucide-react";

import type { LayerItemReorderDirection } from "../studio-layers";

import { studioLayerReorderEdgeMessage } from "./studio-layer-reorder-edges";
import type { StudioLayerReorderEdges } from "./studio-layer-reorder-edges";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const COPY_SCOPE = "StudioLayerReorderControls";

/** 행 메뉴의 '위로 옮기기 · 아래로 옮기기'. 한 손가락으로도 순서를 바꿀 수 있는 길이다. */
export function StudioLayerMoveButtons({
  label,
  edges,
  disabled,
  disabledReason,
  className,
  onMove,
}: {
  readonly label: string;
  readonly edges: StudioLayerReorderEdges;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly className: string;
  readonly onMove: (direction: LayerItemReorderDirection) => void;
}) {
  const up = translateBilingualPair(COPY_SCOPE, "위로 옮기기", "Move up");
  const down = translateBilingualPair(COPY_SCOPE, "아래로 옮기기", "Move down");
  return (
    <>
      <button
        type="button"
        disabled={disabled || edges.top}
        onClick={() => onMove("forward")}
        className={className}
        aria-label={`${label} ${up}`}
        title={disabledReason ?? (edges.top ? studioLayerReorderEdgeMessage(edges.scope, "up") : undefined)}
        data-studio-layer-move="up"
      >
        <ArrowUp size={13} aria-hidden /> {up}
      </button>
      <button
        type="button"
        disabled={disabled || edges.bottom}
        onClick={() => onMove("backward")}
        className={className}
        aria-label={`${label} ${down}`}
        title={disabledReason ?? (edges.bottom ? studioLayerReorderEdgeMessage(edges.scope, "down") : undefined)}
        data-studio-layer-move="down"
      >
        <ArrowDown size={13} aria-hidden /> {down}
      </button>
    </>
  );
}

/** 끌기 전 안내. 마우스에서는 핸들, 터치에서는 길게 누르기·⋯ 메뉴 — 실제로 되는 조작만 적는다. */
export function StudioLayerReorderIdleHint() {
  return (
    <>
      <span className="[@media(pointer:fine)]:hidden" data-studio-layer-reorder-hint="touch">
        {translateBilingualPair(COPY_SCOPE, "길게 눌러 끌거나 ⋯에서 위·아래로 옮기기", "Press and hold to drag, or use ⋯ to move up or down")}
      </span>
      <span className="hidden [@media(pointer:fine)]:inline" data-studio-layer-reorder-hint="pointer">
        {translateBilingualPair(COPY_SCOPE, "핸들을 끌어 순서 변경 · 레이어 가운데는 클리핑, 그룹 가운데는 소속", "Drag the handle to reorder · drop on a layer's middle to clip, a group's middle to move inside")}
      </span>
    </>
  );
}
