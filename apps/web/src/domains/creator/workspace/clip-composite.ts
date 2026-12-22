/**
 * `.clip` 폴더의 불투명도와 합성 모드를 안의 레이어에 나눠 준다.
 *
 * CSP는 폴더의 내용을 빈 그림에 따로 합친 뒤, 그 결과를 폴더의 불투명도와 합성 모드로 바탕에 얹는다. 클리핑 묶음도 기준과 함께 따로 합쳐 기준의 것으로
 * 얹는다. Studio의 그룹에는 불투명도도 합성 모드도 없고 요소마다 페이지에 바로 얹히므로, PSD 가져오기처럼 레이어마다 얹을 값을 구한다.
 *
 * - 불투명도는 바깥 폴더의 것을 모두 곱한다.
 * - 따로 합치는 폴더에서 맨 아래에 보이는 레이어는 섞일 바탕이 없으므로, 합성 모드를 일반으로 본다.
 * - 일반 합성인 레이어는 자신을 자르는 기준의 합성 모드를, 기준이 없으면 자신을 담은 폴더의 합성 모드를 따른다. 통과 폴더는 없는 것으로 본다.
 *
 * 보이는 레이어가 하나뿐인 폴더는 CSP와 똑같이 그려진다. 여럿이면 서로 겹친 곳에서 아래 레이어가 비치거나 함께 섞인다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { isClipLayerShown } from "./clip-coverage";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { isClipOpacityConsumed } from "./clip-layer-color";

export interface ClipComposite {
  /** 레이어 자신의 불투명도. */
  readonly ownOpacityOf: (layer: ClipLayer) => number;
  /** 바깥 폴더의 것까지 곱한 불투명도. */
  readonly opacityOf: (layer: ClipLayer) => number;
  /** 얹을 때 쓸 CSP 합성 모드. 일반 합성이면 null이다. */
  readonly modeOf: (layer: ClipLayer) => string | null;
  /** 폴더나 클리핑 기준의 불투명도·합성 모드를 나눠 받은 레이어가 여럿이라, 겹친 곳이 원본과 다를 수 있는지. */
  readonly isSpread: (layer: ClipLayer) => boolean;
}

/** 스스로 그리는 것이 없는 종류. */
const UNDRAWN_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["folder", "frame-folder", "adjustment", "audio", "story-info"]);

const hasOwnMode = ({ compositeMode, passThrough }: ClipLayer): boolean =>
  !passThrough && compositeMode !== null && compositeMode !== "normal" && compositeMode !== "pass-through";

/** 무언가를 그리는 레이어인지. 픽셀이 없는 것을 아는 레이어는 뺀다. */
const isDrawn = (layer: ClipLayer): boolean =>
  !UNDRAWN_KINDS.has(layer.kind) && (layer.storedBlocks !== 0 || layer.vector !== null || layer.text !== null || (layer.initialPixel?.[3] ?? 0) > 0);

export function createClipComposite(layers: readonly ClipLayer[]): ClipComposite {
  /** 레이어와 그 안의 레이어가 끝나는 순번. 여기부터가 아래 레이어다. */
  const ends = layers.map((_layer, index) => index + 1);
  /** 폴더마다, 켜면 맨 아래에 보일 레이어의 순번과 보일 레이어의 수. 폴더 자신의 숨김은 보지 않는다. */
  const lowest = new Map<number, number>();
  const drawn = new Map<number, number>();
  /** 켜면 그 위에 클리핑된 레이어가 보일 기준. */
  const clippedBases = new Set<number>();
  for (const layer of [...layers].reverse()) {
    if (layer.parentIndex !== null) ends[layer.parentIndex] = Math.max(ends[layer.parentIndex] ?? 0, ends[layer.index] ?? 0);
    if (!isDrawn(layer)) continue;
    // 클리핑된 레이어와 그런 폴더에 든 레이어 아래에는 늘 기준이 있다.
    let overBase = false;
    for (const step of [layer, ...clipEnclosingFolders(layers, layer)]) {
      if (step !== layer) {
        drawn.set(step.index, (drawn.get(step.index) ?? 0) + 1);
        if (!overBase && !lowest.has(step.index)) lowest.set(step.index, layer.index);
      }
      if (!isClipLayerShown(layers, step)) break;
      if (step.clipBase === null) continue;
      overBase = true;
      clippedBases.add(step.clipBase);
    }
  }

  /** 레이어를 따로 합치는 가장 안쪽 폴더. */
  const isolatedFolder = (layer: ClipLayer): ClipLayer | undefined => clipEnclosingFolders(layers, layer).find(({ passThrough }) => !passThrough);

  const modeOf = (layer: ClipLayer): string | null => {
    const base = layer.clipBase === null ? undefined : layers[layer.clipBase];
    const folder = isolatedFolder(layer);
    if (hasOwnMode(layer)) {
      const hasBackdrop = base !== undefined || folder === undefined || (lowest.get(folder.index) ?? -1) >= (ends[layer.index] ?? 0);
      if (hasBackdrop) return layer.compositeMode;
    }
    const outer = base ?? folder;
    return outer === undefined ? null : modeOf(outer);
  };

  const ownOpacityOf = (layer: ClipLayer): number => (isClipOpacityConsumed(layer) ? 1 : layer.opacity);

  return {
    ownOpacityOf,
    opacityOf: (layer) => {
      const outer = clipEnclosingFolders(layers, layer).reduce((product, { opacity }) => product * opacity, 1);
      return outer < 1 ? Math.round(ownOpacityOf(layer) * outer * 1000) / 1000 : ownOpacityOf(layer);
    },
    modeOf,
    isSpread: (layer) => (ownOpacityOf(layer) < 1 || hasOwnMode(layer)) && ((drawn.get(layer.index) ?? 0) > 1 || clippedBases.has(layer.index)),
  };
}
