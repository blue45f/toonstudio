/**
 * `.clip` 폴더 가운데 내용을 한 장으로 합친 뒤 얹어야 CSP와 같아지는 것을 고른다.
 *
 * CSP는 통과 폴더가 아니면 폴더를 모두 따로 합친다(설계 문서 3.15절). Studio의 요소는 페이지에 하나씩 얹히고, 그룹에 합성 폴더(`compositePath`)를 적었을 때만
 * 한 장으로 합친다. 합성 폴더가 든 페이지는 GPU 화면이 맡지 못하므로, 하나씩 얹어도 같은 폴더에는 적지 않는다. 합치는 것은 이런 폴더다.
 *
 * - 다른 레이어를 자르는 기준인데 요소가 여럿 나온다.
 * - 다른 레이어에 클리핑돼 있다.
 * - 불투명도나 합성 모드가 있고, 보이는 것이 여럿이다. 하나씩 얹으면 서로 겹친 곳의 색이 달라진다.
 * - 안에 합성 모드가 있는 레이어가 있다. 폴더 밖의 그림과 섞이면 안 된다.
 * - 안에 보정이 있는데, Studio의 그룹에 두어서는 보정할 것에 모두 닿지 못한다.
 *
 * 통과 폴더는 바탕 위에 바로 그린다. 안에 합성 모드도, 바탕까지 바꾸는 보정도 없을 때만 따로 합친 것과 결과가 같으므로 그럴 때만 합친다.
 */
import { STUDIO_COMPOSITE_PATH_MAX_DEPTH } from "@toonstudio/contracts/studio-composite-folder";

import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint";
import { clipBlendMode } from "./clip-blend-mode";
import { createClipComposite, hasClipOwnMode, isClipLayerDrawn } from "./clip-composite";
import { isClipLayerShown } from "./clip-coverage";
import { clipEnclosingFolders, isClipFolder } from "./clip-folder-groups";
import { clipOwnOpacity } from "./clip-layer-color";

export interface ClipComposedFolders {
  /** 한 장으로 합쳐 얹을 폴더의 순번. */
  readonly folders: ReadonlySet<number>;
  /** 레이어를 담은 가장 안쪽의 합성 폴더. */
  readonly homeOf: (layer: ClipLayer) => ClipLayer | undefined;
  /** 보이는 레이어나 보정이 이 레이어에 클리핑돼 있는지. */
  readonly isBase: (layer: ClipLayer) => boolean;
  /** 레이어에서 나온 요소들도 한 장으로 합칠 수 있는지. 한 그룹이 적을 수 있는 합성 폴더의 겹 수에 걸리면 false다. */
  readonly hasRoom: (layer: ClipLayer) => boolean;
}

/** 요소가 여럿 나온다고 볼 수. 얼마나 많은지는 따지지 않는다. */
const MANY = 2;

const isReadAdjustment = ({ kind, adjustment }: ClipLayer): boolean => kind === "adjustment" && adjustment !== null && adjustment.parameters !== null;

export function findClipComposedFolders(layers: readonly ClipLayer[]): ClipComposedFolders {
  const folders = new Set<number>();
  // 바깥 폴더부터 정하므로, 안쪽 폴더를 볼 때는 바깥에서 물려받을 값이 정해져 있다.
  const composite = createClipComposite(layers, folders);
  const children = new Map<number, ClipLayer[]>();
  for (const layer of [...layers].reverse()) {
    if (layer.parentIndex !== null) children.set(layer.parentIndex, [...(children.get(layer.parentIndex) ?? []), layer]);
  }
  /** 폴더에 바로 든 레이어. 맨 아래부터 온다. */
  const childrenOf = ({ index }: ClipLayer): readonly ClipLayer[] => children.get(index) ?? [];
  const isShown = (layer: ClipLayer): boolean => isClipLayerShown(layers, layer);

  /** 켜면 무언가 그리는지. 레이어 자신의 숨김은 보지 않는다. */
  const isDrawing = (layer: ClipLayer): boolean =>
    isClipFolder(layer) ? layer.kind === "frame-folder" || childrenOf(layer).some((child) => isShown(child) && isDrawing(child)) : isClipLayerDrawn(layer);

  /** 레이어에서 나올 요소의 수. `onlyShown`이면 숨은 것과 스스로 그리지 않는 것을 뺀다. */
  const countPieces = (layer: ClipLayer, onlyShown: boolean): number => {
    const edge = clipLayerEdge(layer) === null ? 0 : 1;
    if (isClipFolder(layer)) {
      // 컷 틀 폴더에서는 틀과 테두리가 더 나온다. 틀은 보이지 않는다.
      const frame = layer.kind !== "frame-folder" ? 0 : onlyShown ? 1 : MANY;
      return childrenOf(layer).reduce((sum, child) => sum + (onlyShown && !isShown(child) ? 0 : countPieces(child, onlyShown)), edge + frame);
    }
    if (layer.kind === "adjustment") return onlyShown ? 0 : 1;
    if (!isClipLayerDrawn(layer)) return 0;
    if (layer.kind === "vector" || layer.kind === "text") return MANY;
    // 그림으로 옮기는 레이어의 테두리는 그림에 합쳐진다.
    return layer.kind === "fill" ? 1 + edge : 1;
  };

  /** 폴더에 바로 그려지는 것들. 맨 아래부터 온다. 통과 폴더는 펼치고, 숨은 것은 뺀다. */
  const stageOf = (folder: ClipLayer): readonly ClipLayer[] =>
    childrenOf(folder).filter(isShown).flatMap((child) => {
      if (isClipFolder(child) && child.passThrough) return stageOf(child);
      return isDrawing(child) || isReadAdjustment(child) ? [child] : [];
    });

  /** 보이는 레이어나 보정이 클리핑돼 있는 기준의 순번. */
  const bases = new Set(layers.map((layer) => (isShown(layer) && (isDrawing(layer) || isReadAdjustment(layer)) ? layer.clipBase : null)));
  const isBase = ({ index }: ClipLayer): boolean => bases.has(index);

  /** 자기 그룹에 따로 담길 레이어인지. 그러면 폴더의 그룹이 거기서 끊긴다. */
  const isApart = (layer: ClipLayer): boolean =>
    isClipFolder(layer) || (countPieces(layer, true) > 1 && (isBase(layer) || clipOwnOpacity(layer) < 1 || hasClipOwnMode(layer)));

  /** 레이어가 든 합성 폴더들. 안쪽부터 온다. */
  const homesOf = (layer: ClipLayer): readonly ClipLayer[] => clipEnclosingFolders(layers, layer).filter(({ index }) => folders.has(index));
  const hasRoom = (layer: ClipLayer): boolean => homesOf(layer).length < STUDIO_COMPOSITE_PATH_MAX_DEPTH;

  const isNeeded = (folder: ClipLayer): boolean => {
    const stage = stageOf(folder);
    if (!stage.some(isDrawing)) return false;
    const base = folder.clipBase === null ? undefined : layers[folder.clipBase];
    const mode = composite.modeOf(folder, base !== undefined);
    const isJoined = base !== undefined && isDrawing(base);
    const isMixed = (composite.opacityOf(folder, clipOwnOpacity(folder)) < 1 || mode !== null) && countPieces(folder, true) > 1;
    const beneath = (layer: ClipLayer): readonly ClipLayer[] => stage.slice(0, stage.indexOf(layer)).filter(isDrawing);
    const mixing = stage.filter((layer) => layer.clipBase === null && hasClipOwnMode(layer));
    const adjusting = stage.filter(({ kind }) => kind === "adjustment");
    const isOpen = ({ clipBase }: ClipLayer): boolean => clipBase === null;
    /** 보정할 것 가운데 보정과 다른 그룹에 놓일 것이 있는지. 클리핑된 보정은 같은 묶음만 바꾼다. */
    const isCutOff = (layer: ClipLayer): boolean =>
      beneath(layer)
        .filter((below) => isOpen(layer) || below.index === layer.clipBase || below.clipBase === layer.clipBase)
        .some((below) => below.parentIndex !== layer.parentIndex || isApart(below));
    if (folder.passThrough) return mixing.length === 0 && !adjusting.some(isOpen) && (isJoined || isMixed || adjusting.some(isCutOff));
    return isJoined || isMixed
      || (countPieces(folder, false) > 1 && isBase(folder))
      || mixing.some((layer) => beneath(layer).length > 0)
      || adjusting.some((layer) => (isOpen(layer) && mode !== null) || isCutOff(layer));
  };

  for (const folder of layers) {
    if (!isClipFolder(folder) || !folder.effectiveVisible || !hasRoom(folder)) continue;
    // 색을 미리 바꿔 두어야 하는 합성 모드는 폴더에 걸 수 없다.
    if (clipBlendMode(composite.modeOf(folder, folder.clipBase !== null)).colors === "kept" && isNeeded(folder)) folders.add(folder.index);
  }
  return { folders, homeOf: (layer) => homesOf(layer)[0], isBase, hasRoom };
}
