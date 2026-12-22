/**
 * `.clip` 폴더의 불투명도와 합성 모드를 안의 레이어에 나눠 준다.
 *
 * CSP는 폴더의 내용을 빈 그림에 따로 합친 뒤, 그 결과를 폴더의 불투명도와 합성 모드로 바탕에 얹는다. Studio의 그룹에는 불투명도도 합성 모드도 없고
 * 요소마다 페이지에 바로 얹히므로, PSD 가져오기처럼 레이어마다 얹을 값을 구한다. 클리핑 묶음도 CSP는 기준과 함께 따로 합쳐 기준의 불투명도와 합성
 * 모드로 얹는다. Studio의 클리핑으로 이은 레이어는 화면도 그렇게 합치므로 자기 값만 쓰고, 잇지 못해 따로 얹는 레이어만 기준의 값을 나눠 받는다.
 *
 * - 불투명도는 바깥 폴더의 것을 모두 곱한다.
 * - 따로 합치는 폴더에서 맨 아래에 보이는 레이어는 섞일 바탕이 없으므로, 합성 모드를 일반으로 본다.
 * - 일반 합성인 레이어는 자신을 자르는 기준의 합성 모드를, 기준이 없으면 자신을 담은 폴더의 합성 모드를 따른다. 통과 폴더는 없는 것으로 본다.
 *
 * 보이는 레이어가 하나뿐인 폴더는 CSP와 똑같이 그려진다. 여럿이면 서로 겹친 곳에서 아래 레이어가 비치거나 함께 섞인다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipIsolatedFolder } from "./clip-adjustment-scope";
import { isClipLayerShown } from "./clip-coverage";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { clipOwnOpacity } from "./clip-layer-color";

export interface ClipComposite {
  /** 바깥 폴더의 것까지 곱한 불투명도. `own`은 레이어 자신의 불투명도다. */
  readonly opacityOf: (layer: ClipLayer, own: number) => number;
  /** 얹을 때 쓸 CSP 합성 모드. 일반 합성이면 null이다. `isRun`이면 Studio의 클리핑으로 기준에 이은 레이어로 본다. */
  readonly modeOf: (layer: ClipLayer, isRun?: boolean) => string | null;
  /** 폴더의 불투명도·합성 모드를 나눠 받은 레이어가 여럿이라, 겹친 곳이 원본과 다를 수 있는지. */
  readonly isSpread: (folder: ClipLayer) => boolean;
  /** 레이어를 기준과 한 장으로 합치지 않고 따로 얹으면 색이 달라질 수 있는 기준들. 기준의 불투명도나 합성 모드를 나눠 받기 때문이다. */
  readonly spreadBases: (layer: ClipLayer) => readonly ClipLayer[];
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
      if (step.clipBase !== null) overBase = true;
    }
  }

  const modeOf = (layer: ClipLayer, isRun = false): string | null => {
    // 보정은 아래에 그려진 것을 바꿀 뿐이라, 폴더나 기준의 합성 모드를 나눠 받지 않는다.
    if (layer.kind === "adjustment") return hasOwnMode(layer) ? layer.compositeMode : null;
    const base = layer.clipBase === null ? undefined : layers[layer.clipBase];
    const folder = clipIsolatedFolder(layers, layer);
    if (hasOwnMode(layer)) {
      const hasBackdrop = base !== undefined || folder === undefined || (lowest.get(folder.index) ?? -1) >= (ends[layer.index] ?? 0);
      if (hasBackdrop) return layer.compositeMode;
    }
    if (isRun) return null;
    const outer = base ?? folder;
    return outer === undefined ? null : modeOf(outer);
  };

  const isPlain = (layer: ClipLayer): boolean => clipOwnOpacity(layer) >= 1 && !hasOwnMode(layer);

  return {
    opacityOf: (layer, own) => {
      const outer = clipEnclosingFolders(layers, layer).reduce((product, { opacity }) => product * opacity, 1);
      return outer < 1 ? Math.round(own * outer * 1000) / 1000 : own;
    },
    modeOf,
    isSpread: (folder) => !isPlain(folder) && (drawn.get(folder.index) ?? 0) > 1,
    spreadBases: (layer) => [layer, ...clipEnclosingFolders(layers, layer)].flatMap(({ clipBase }) => {
      const base = clipBase === null ? undefined : layers[clipBase];
      return base === undefined || isPlain(base) ? [] : [base];
    }),
  };
}
