/**
 * `.clip` 용지 레이어를 페이지의 배경색으로 옮긴다.
 *
 * CSP의 용지는 맨 아래에 놓인 레이어라, 위에서 섞는 합성 모드와 색조 보정이 용지의 색에도 걸린다. Studio의 페이지 배경은 요소와 따로 그려져 아무것도
 * 걸리지 않는다. 그래서 용지의 색에 따라 달라지거나 용지의 색을 바꾸는 레이어가 있을 때만, 같은 색의 사각형을 잠가서 맨 아래에 함께 놓는다. 사각형은
 * 페이지를 모두 덮어 빈 곳을 누르면 그것이 골라지고 레이어 목록에도 보이므로, 놓지 않아도 같은 그림이 나오면 놓지 않는다.
 *
 * 용지의 색을 그대로 두는 보정은 놓을 까닭으로 보지 않는다. 이런 보정은 획의 반투명한 가장자리처럼 용지가 비치는 곳에서만 원본과 조금 다르다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { applyAdjustmentKindPixels } from "../layer/studio-adjustment-composite-executor";
import type { El } from "../studio-element-model";
import { convertClipAdjustment } from "./clip-adjustment-convert";
import { clipIsolatedFolder } from "./clip-adjustment-scope";
import { hasClipOwnMode, isClipLayerDrawn } from "./clip-composite";
import { clipHexColor } from "./clip-element-meta";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { clipOwnOpacity, clipPaperColor } from "./clip-layer-color";

export interface ClipPaper {
  readonly layer: ClipLayer;
  readonly color: ClipRgb;
}

/** 흰 바탕에 얹으면 바탕이 없을 때와 색이 같은 합성 모드. 바탕을 곱하거나 어두운 쪽을 고르므로 흰색이 드러나지 않는다. */
const UNCHANGED_ON_WHITE: ReadonlySet<string> = new Set(["multiply", "darken", "darker-color", "linear-burn"]);

/** 페이지의 배경으로 옮길 용지: 보이는 것 가운데 맨 아래에 있고, 섞거나 가리는 것 없이 페이지를 모두 덮는 것. */
export function findClipPaper(layers: readonly ClipLayer[]): ClipPaper | null {
  const layer = layers.findLast((candidate) => candidate.effectiveVisible && (candidate.kind === "paper" || isClipLayerDrawn(candidate)));
  if (layer?.kind !== "paper" || layer.parentIndex !== null || layer.clipBase !== null) return null;
  if (clipOwnOpacity(layer) < 1 || hasClipOwnMode(layer) || layer.mask?.enabled === true) return null;
  return { layer, color: clipPaperColor(layer) };
}

/** 용지 위에 바로 얹히는 레이어인지. 따로 합치는 폴더의 내용과 다른 레이어에 클리핑된 것은 용지를 보지 못한다. */
const isOverPaper = (layers: readonly ClipLayer[], { layer: { index } }: ClipPaper, layer: ClipLayer): boolean =>
  layer.effectiveVisible && clipIsolatedFolder(layers, layer) === undefined
  && [layer, ...clipEnclosingFolders(layers, layer)].every(({ clipBase }) => clipBase === null || clipBase === index);

/** 보정이 용지에 걸려 용지의 색을 바꾸는지. Studio 조정으로 옮긴 결과로 보며, 옮기지 못하는 보정은 바꾸지 않는다. */
export function recolorsClipPaper(layers: readonly ClipLayer[], paper: ClipPaper, layer: ClipLayer): boolean {
  const parameters = layer.adjustment?.parameters ?? null;
  if (parameters === null || !isOverPaper(layers, paper, layer)) return false;
  const converted = convertClipAdjustment(parameters);
  if (converted.status !== "converted") return false;
  const color = [paper.color.r, paper.color.g, paper.color.b];
  const image = { data: Uint8ClampedArray.of(...color, 255), width: 1, height: 1 };
  applyAdjustmentKindPixels(image, converted.adjustment.kind, converted.adjustment.parameters);
  // 옮기며 생기는 한 단계의 차이는 바꾼 것으로 치지 않는다.
  return hasClipOwnMode(layer) || color.some((value, channel) => Math.abs((image.data[channel] ?? value) - value) > 1);
}

/** 용지의 색에 따라 달라지거나 용지의 색을 바꾸는 레이어가 있는지. */
export function isClipPaperMixed(layers: readonly ClipLayer[], paper: ClipPaper): boolean {
  const { r, g, b } = paper.color;
  const isWhite = r === 255 && g === 255 && b === 255;
  const isMixing = (layer: ClipLayer): boolean =>
    hasClipOwnMode(layer) && !(isWhite && UNCHANGED_ON_WHITE.has(layer.compositeMode ?? "")) && isOverPaper(layers, paper, layer);
  return layers.some((layer) => (layer.kind === "adjustment" ? recolorsClipPaper(layers, paper, layer) : isMixing(layer)));
}

/** 용지와 같은 색으로 페이지를 덮는 사각형. `noClip`이면 컷에 잘리지 않게 적는다. */
export function clipPaperElement({ layer, color }: ClipPaper, id: string, page: { readonly width: number; readonly height: number }, noClip: boolean): El {
  return {
    id, type: "draw", kind: "rect", points: [0, 0, page.width, page.height], fill: clipHexColor(color), stroke: "transparent", strokeWidth: 1,
    name: layer.name.trim() || "용지", locked: true, ...(noClip ? { noClip } : {}),
  };
}
