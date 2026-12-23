/**
 * `.clip` 레이어를 가리는 모양을 구한다.
 *
 * CSP에서는 폴더도 마스크를 갖고 다른 레이어에 클리핑되며, 폴더·벡터·채움 레이어가 클리핑의 기준이 된다. Studio의 마스크는 이미지 요소 하나에만 걸리고
 * 클리핑의 기준은 요소 하나뿐이라, 이 모듈이 그런 모양을 성긴 그림(`clip-plane.ts`)으로 그려 변환기가 레이어마다 마스크로 적게 한다.
 *
 * - 폴더 안의 레이어는 바깥 폴더마다 폴더의 마스크와, 폴더가 클리핑돼 있으면 그 기준에 가려진다.
 * - 클리핑된 레이어는 기준이 덮은 곳에만, 기준의 불투명도만큼 보인다. 기준이 폴더면 안에 든 레이어를 모두 합친 모양이다. 빈 기준은 아무것도 덮지
 *   않으므로 레이어가 보이지 않는다.
 * - 클리핑된 레이어는 기준 안에만 그려지므로, 폴더가 덮는 모양에는 넣지 않는다.
 * - 레이어 효과의 테두리도 레이어가 덮는 모양에 든다(`clip-edge-convert.ts`). 톤을 건 레이어는 점이 차지하는 넓이만큼 옅게 덮는 것으로 본다. 칸이 점보다
 *   커서 점 하나하나를 가릴 수 없기 때문이다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipLayerEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint";
import { invertClipTimelineTransform, type ClipTimelinePoint, type ClipTimelineTransform } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import { clipIsolatedFolder } from "./clip-adjustment-scope";
import { CLIP_BAKED_MODE } from "./clip-blend-mode";
import { clipEdgePlane } from "./clip-edge-convert";
import { clipEnclosingFolders, isClipFolder } from "./clip-folder-groups";
import { clipFillPainter, clipFillPlane } from "./clip-fill-layer-convert";
import { clipLayerTransforms } from "./clip-image-convert";
import { clipOwnOpacity, clipShownPixels } from "./clip-layer-color";
import type { ClipPictures, StudioClipLayerMedia } from "./clip-layer-picture";
import { paintClipPicture } from "./clip-page-picture";
import {
  clipImagePlane,
  clipPlaneGrid,
  fadeClipPlane,
  layClipPlane,
  multiplyClipPlanes,
  paintClipInk,
  paintClipRings,
  type ClipPlane,
  type ClipPlaneGrid,
} from "./clip-plane";
import type { ClipArtPiece } from "./clip-vector-convert";

/** 컷 틀 폴더의 틀(페이지 px)과 테두리. */
export interface ClipFrameShape {
  readonly ring: readonly number[];
  readonly borders: readonly ClipArtPiece[];
}

export interface ClipCoverageSource {
  readonly layers: readonly ClipLayer[];
  readonly canvas: { readonly width: number; readonly height: number };
  /** 원본 1px이 페이지에서 차지하는 길이. */
  readonly scale: number;
  readonly pictures: ClipPictures;
  /** 레이어의 마스크. */
  readonly mediaByLayerIndex: ReadonlyMap<number, StudioClipLayerMedia>;
  /** 벡터 레이어의 획과 도형, 텍스트 레이어의 말풍선. 요소로 옮기지 않은 레이어면 undefined이고, 저장된 그림을 쓴다. */
  readonly artOf: (index: number) => readonly ClipArtPiece[] | undefined;
  /** 컷으로 옮긴 폴더의 틀. */
  readonly frameOf: (index: number) => ClipFrameShape | undefined;
  /** 레이어의 모양에서 톤의 점이 차지하는 비율(0~1). 톤을 걸지 않은 레이어는 1이다. */
  readonly inkShareOf: (layer: ClipLayer) => number;
  /** 아래에 그려진 것의 색만 바꾸고 스스로는 아무것도 덮지 않는 레이어인지(오버레이 텍스처). */
  readonly isOverlay: (layer: ClipLayer) => boolean;
  /** 레이어를 Studio의 클리핑으로 기준에 잇는지. 폴더를 통째로 이었으면 안에 든 것을 기준의 모양으로 다시 자르지 않는다. */
  readonly isJoined: (layer: ClipLayer) => boolean;
  /** 레이어를 담은 가장 안쪽의 합성 폴더. */
  readonly homeOf: (layer: ClipLayer) => ClipLayer | undefined;
  /** 불투명한 용지가 페이지의 맨 아래에 깔려 있는지. */
  readonly hasPaper: boolean;
  readonly pace: () => Promise<void>;
}

export interface ClipCoverage {
  readonly grid: ClipPlaneGrid;
  /**
   * 레이어를 밖에서 가리는 모양: 바깥 폴더들의 마스크와 클리핑, 그리고 `clipped`면 레이어 자신의 클리핑. 가리는 것이 없으면 null이다.
   */
  readonly surroundings: (layer: ClipLayer, clipped: boolean) => Promise<ClipPlane | null>;
  /** 레이어 자신의 마스크. 없거나 꺼졌거나 아무것도 가리지 않으면 null이다. */
  readonly ownMask: (layer: ClipLayer) => Promise<ClipPlane | null>;
  /**
   * 그룹 밖에 둔 보정이 걸릴 모양: 보정을 밖에서 가리는 모양과 컷 틀, 그리고 따로 합치는 폴더 안이면 그 폴더에서 보정보다 아래에 있는 것들이 덮는 모양.
   * 보정 자신의 마스크는 넣지 않는다. 페이지 전체에 걸리면 null이다.
   */
  readonly adjusted: (adjustment: ClipLayer) => Promise<ClipPlane | null>;
  /**
   * 한 장으로 합치는 폴더 안에 둔 보정이 걸릴 모양: 그 폴더와 보정 사이에 낀 폴더들의 마스크와 클리핑, 그리고 `clipped`면 보정 자신의 클리핑. 바깥에서 가리는 것은
   * 폴더의 내용에 이미 걸려 있어 넣지 않는다.
   */
  readonly adjustedWithin: (adjustment: ClipLayer, folder: ClipLayer, clipped: boolean) => Promise<ClipPlane | null>;
  /**
   * 레이어 아래에 따로 놓을 테두리와, 그 위에 올 레이어의 모양. 둘 다 바깥에서 가리는 것과 레이어 자신의 마스크로 자른 것이다. `clipped`면 레이어의
   * 클리핑으로도 자른다. `pieces`를 주면 레이어 전체가 아니라 그것들에만 두른다. 두를 것이 없으면 null이다.
   */
  readonly edgeBeneath: (layer: ClipLayer, clipped: boolean, pieces?: readonly ClipArtPiece[]) => Promise<{ readonly edge: ClipPlane; readonly content: ClipPlane | null } | null>;
  /**
   * 레이어와 섞일 것이 덮는 모양. 용지가 깔린 페이지나 클리핑의 기준에 얹으면 바탕이 불투명하므로 null이다. 합성 폴더와 용지가 없는 페이지에서는 먼저 그려진
   * 것만 레이어와 섞인다.
   */
  readonly groundOf: (layer: ClipLayer) => Promise<ClipPlane | null>;
  /** 레이어의 알파가 다른 레이어를 자르는지: 클리핑의 기준이거나 그런 폴더에 들어 있다. 합성 폴더에 든 레이어는 그 폴더 안에서만 본다. */
  readonly isWithinBase: (layer: ClipLayer) => boolean;
  /** 레이어의 모양을 나중에 다시 쓰는지: 다른 레이어를 자르거나, 테두리를 두른 폴더에 들었거나, `groundOf`로 물을 레이어와 같은 합성 폴더에 들어 있다. */
  readonly isShapeUsed: (layer: ClipLayer) => boolean;
  /** 모양을 알 수 없는 레이어(그림이 저장되지 않은 글자 따위). 자르는 기준으로 삼지 못한다. */
  readonly isShapeUnknown: (layer: ClipLayer) => boolean;
  /** 지금까지 물은 레이어를 자신의 마스크나 클리핑으로 가린 폴더의 순번. */
  readonly hidingFolders: ReadonlySet<number>;
}

/** 들고 있는 그림의 최대 수. 폴더마다, 클리핑 기준마다 하나씩 든다. */
const MAX_KEPT_PLANES = 8;

/** 그림이 없어 다른 레이어를 가리지 못하는 종류. */
const SHAPELESS_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["adjustment", "audio", "story-info"]);

/** 폴더의 숨김을 뺀, 레이어 자신이 보이는지. 클리핑된 레이어는 기준이 숨으면 함께 숨는다. */
export function isClipLayerShown(layers: readonly ClipLayer[], layer: ClipLayer): boolean {
  const base = layer.clipBase === null ? undefined : layers[layer.clipBase];
  return [layer, ...(base === undefined ? [] : [base])].every(({ visible, timelineHidden }) => visible && !timelineHidden);
}

/** 변환들을 되돌리는 식. 바깥 것부터 되돌린다. */
function undoTransforms(transforms: readonly ClipTimelineTransform[]): ((point: ClipTimelinePoint) => ClipTimelinePoint) | null {
  return transforms.length === 0 ? null : (point) => transforms.reduceRight((moved, transform) => invertClipTimelineTransform(transform, moved), point);
}

export function createClipCoverage(source: ClipCoverageSource): ClipCoverage {
  const { layers, pictures, mediaByLayerIndex, pace } = source;
  const grid = clipPlaneGrid(source.canvas, source.scale);
  const bases = new Set(layers.flatMap(({ clipBase }) => clipBase ?? []));
  const asksGround = (layer: ClipLayer): boolean => layer.compositeMode === CLIP_BAKED_MODE || source.isOverlay(layer);
  /** 든 레이어의 모양을 모두 다시 쓰는 폴더. */
  const shapedFolders = new Set(layers.flatMap((layer) => [
    ...(isClipFolder(layer) && (bases.has(layer.index) || clipLayerEdge(layer) !== null) ? [layer] : []),
    ...(asksGround(layer) ? [source.homeOf(layer)] : []),
  ]));
  /** 용지가 없는 페이지에 바로 얹으며 `groundOf`로 물을 레이어가 있는지. 그러면 페이지에 든 레이어의 모양을 모두 다시 쓴다. */
  const isPageShaped = !source.hasPaper && layers.some((layer) => asksGround(layer) && source.homeOf(layer) === undefined);
  const hidingFolders = new Set<number>();
  /** 폴더에 바로 든 레이어. 페이지에 바로 든 것은 null에 담는다. */
  const children = new Map<number | null, ClipLayer[]>();
  for (const layer of layers) {
    const siblings = children.get(layer.parentIndex);
    if (siblings === undefined) children.set(layer.parentIndex, [layer]);
    else siblings.push(layer);
  }

  // 레이어를 뒤에서 앞으로 훑는 동안 같은 폴더와 같은 기준을 거듭 묻는다. 가장 오래 쓰지 않은 것부터 버린다.
  const kept = new Map<string, ClipPlane | null>();
  const keep = async (key: string, make: () => Promise<ClipPlane | null>): Promise<ClipPlane | null> => {
    const known = kept.get(key);
    const plane = known === undefined ? await make() : known;
    kept.delete(key);
    kept.set(key, plane);
    let surplus = [...kept.values()].filter((value) => value !== null).length - MAX_KEPT_PLANES;
    for (const [oldest, value] of kept) {
      if (surplus <= 0) break;
      if (value === null) continue;
      kept.delete(oldest);
      surplus -= 1;
    }
    return plane;
  };

  const ownMask = async (layer: ClipLayer): Promise<ClipPlane | null> => {
    const { mask } = layer;
    if (mask === null || !mask.enabled) return null;
    const media = mediaByLayerIndex.get(layer.index)?.mask ?? (mask.values === null ? undefined : { extent: mask.extent, data: mask.values });
    if (media === undefined || (mask.defaultValue === 255 && media.data.every((value) => value === 255))) return null;
    const outer = clipEnclosingFolders(layers, layer).flatMap(({ transform }) => transform ?? []);
    const toMask = undoTransforms([...(layer.maskTransform === null ? [] : [layer.maskTransform]), ...outer]);
    return clipImagePlane(grid, { ...media, stride: 1, channel: 0, outside: mask.defaultValue }, toMask, pace);
  };

  const isShapeUnknown = (layer: ClipLayer): boolean => {
    if (SHAPELESS_KINDS.has(layer.kind) || ["paper", "fill", "folder", "frame-folder"].includes(layer.kind)) return false;
    // 텍스트 레이어의 말풍선은 알아도 글자의 모양은 그림에만 있다.
    return (layer.kind === "text" || source.artOf(layer.index) === undefined) && !pictures.hasPicture(layer) && layer.storedBlocks !== 0;
  };

  /** 폴더나 페이지(null)에 든 레이어들이 덮는 모양. 폴더의 마스크는 넣지 않는다. `top`이 있으면 그보다 아래에 있는 레이어만 본다. */
  const contents = async (folder: ClipLayer | null, top?: ClipLayer): Promise<Uint8Array> => {
    const plane = new Uint8Array(grid.width * grid.height);
    const around = top === undefined ? [] : clipEnclosingFolders(layers, top);
    for (const child of children.get(folder?.index ?? null) ?? []) {
      const isAround = around.includes(child);
      if (top !== undefined && child.index <= top.index && !isAround) continue;
      if (child.clipBase !== null || SHAPELESS_KINDS.has(child.kind) || !isClipLayerShown(layers, child)) continue;
      const own = isAround ? multiplyClipPlanes(await contents(child, top), await ownMask(child)) : await coverage(child);
      if (own === null) plane.fill(255);
      else layClipPlane(plane, own, clipOwnOpacity(child));
    }
    return plane;
  };

  const panelPlane = ({ ring }: ClipFrameShape): Uint8Array => {
    const panel = new Uint8Array(grid.width * grid.height);
    paintClipRings(panel, grid, [ring], "nonzero", 1);
    return panel;
  };

  /** 레이어 자신의 마스크. 컷으로 옮긴 폴더는 컷의 틀이 마스크다. */
  const maskOf = async (layer: ClipLayer): Promise<ClipPlane | null> => {
    const frame = source.frameOf(layer.index);
    return frame === undefined ? ownMask(layer) : panelPlane(frame);
  };

  /** 도형과 선과 그림을 `plane`에 칠한다. */
  const paintArt = async (plane: Uint8Array, pieces: readonly ClipArtPiece[]): Promise<Uint8Array> => {
    for (const piece of pieces) {
      await pace();
      if (piece.kind === "shape") paintClipRings(plane, grid, [piece.shape.points], "evenodd", piece.shape.opacity);
      else if (piece.kind === "picture") paintClipPicture(plane, grid, piece.picture, piece.opacity);
      else paintClipInk(plane, grid, piece.ink, piece.opacity);
    }
    return plane;
  };

  /** 레이어가 그리는 모양. 마스크와 테두리는 넣지 않는다. 모든 곳을 덮으면 null이다. */
  const drawn = async (layer: ClipLayer): Promise<ClipPlane | null> => {
    if (source.isOverlay(layer)) return new Uint8Array(grid.width * grid.height);
    if (layer.kind === "fill" || layer.kind === "paper") {
      const painter = clipFillPainter(layer);
      return painter === null ? null : clipFillPlane(painter, grid);
    }
    if (isClipFolder(layer)) return contents(layer);
    const plane = new Uint8Array(grid.width * grid.height);
    const art = source.artOf(layer.index);
    // 텍스트 레이어의 그림에는 글자만 있다. 말풍선은 도형과 선으로 더한다.
    const picture = art === undefined || layer.kind === "text" ? await pictures.pictureOf(layer) : null;
    if (picture !== null) {
      const toImage = undoTransforms(clipLayerTransforms(layers, layer, picture.transforms));
      const shown = { extent: picture.extent, data: clipShownPixels(layer, picture.data) };
      plane.set(await clipImagePlane(grid, { ...shown, stride: 4, channel: 3, outside: 0 }, toImage, pace));
    }
    return paintArt(plane, art ?? []);
  };

  /** 톤을 건 모양. 테두리는 톤을 걸기 전의 모양에 두르므로 따로 옅게 한다. */
  const inked = (layer: ClipLayer, shape: ClipPlane | null): ClipPlane | null => {
    const share = source.inkShareOf(layer);
    return share >= 1 ? shape : fadeClipPlane(shape ?? new Uint8Array(grid.width * grid.height).fill(255), share);
  };

  /** 레이어가 그리는 모양 `shape`에 두른 테두리. 마스크로 자른 것이고, 두를 것이 없으면 null이다. */
  const edgeAround = async (layer: ClipLayer, shape: ClipPlane | null, mask: ClipPlane | null): Promise<ClipPlane | null> => {
    const edge = clipLayerEdge(layer);
    const inside = layer.masksBeforeEffects ? multiplyClipPlanes(shape, mask) : shape;
    const around = edge === null || inside === null ? null : await clipEdgePlane(inside, grid, edge, pace);
    return around === null || layer.masksBeforeEffects ? around : multiplyClipPlanes(around, mask);
  };

  /** 레이어가 덮는 모양. 레이어의 불투명도와 클리핑은 넣지 않는다. 모든 곳을 덮으면 null이다. */
  const coverage = async (layer: ClipLayer): Promise<ClipPlane | null> => {
    const [shape, mask] = [await drawn(layer), await maskOf(layer)];
    const inside = multiplyClipPlanes(inked(layer, shape), mask);
    const plane = await edgeAround(layer, shape, mask);
    if (plane !== null && inside !== null) layClipPlane(plane, inside, 1);
    const covered = plane ?? inside;
    // 컷의 테두리는 틀에 잘리지 않고 맨 위에 온다. 컷이면 `covered`는 틀을 곱한 새 그림이다.
    for (const border of source.frameOf(layer.index)?.borders ?? []) if (covered !== null && border.kind === "ink") paintClipInk(covered, grid, border.ink, border.opacity);
    return covered;
  };

  const edgeBeneath: ClipCoverage["edgeBeneath"] = async (layer, clipped, pieces) => {
    if (clipLayerEdge(layer) === null) return null;
    const shape = pieces === undefined ? await drawn(layer) : await paintArt(new Uint8Array(grid.width * grid.height), pieces);
    const mask = await maskOf(layer);
    const around = await edgeAround(layer, shape, mask);
    if (around === null) return null;
    const outer = await surroundings(layer, clipped);
    return { edge: multiplyClipPlanes(around, outer), content: multiplyClipPlanes(multiplyClipPlanes(inked(layer, shape), mask), outer) };
  };

  /** 클리핑의 기준이 덮는 모양. 기준을 찾지 못했거나 모양을 모르면 자르지 않는다. */
  const clipShape = async ({ clipBase }: ClipLayer): Promise<ClipPlane | null> => {
    const base = clipBase === null ? undefined : layers[clipBase];
    if (base === undefined || isShapeUnknown(base)) return null;
    return keep(`base ${base.index}`, async () => {
      const plane = await coverage(base);
      const opacity = clipOwnOpacity(base);
      return plane === null || opacity >= 1 ? plane : fadeClipPlane(plane, opacity);
    });
  };

  /** 폴더가 안의 것을 가리는 모양: 폴더의 클리핑과 마스크. */
  const folderCover = async (folder: ClipLayer): Promise<ClipPlane | null> => {
    // 컷으로 옮긴 틀은 컷이 자른다.
    const own = multiplyClipPlanes(source.isJoined(folder) ? null : await clipShape(folder), source.frameOf(folder.index) === undefined ? await ownMask(folder) : null);
    if (own !== null) hidingFolders.add(folder.index);
    return own;
  };

  /** 폴더 안의 모든 것을 가리는 모양. 바깥 폴더의 것까지 곱한다. */
  const folderShape = async (folder: ClipLayer): Promise<ClipPlane | null> =>
    keep(`folder ${folder.index}`, async () => {
      const own = await folderCover(folder);
      return multiplyClipPlanes(await surroundings(folder, false), own);
    });

  const surroundings = async (layer: ClipLayer, clipped: boolean): Promise<ClipPlane | null> => {
    const parent = layer.parentIndex === null ? undefined : layers[layer.parentIndex];
    const outer = parent === undefined ? null : await folderShape(parent);
    const clip = clipped ? await clipShape(layer) : null;
    if (outer === null || clip === null) return outer ?? clip;
    return keep(`folder ${layer.parentIndex} base ${layer.clipBase}`, async () => multiplyClipPlanes(outer, clip));
  };

  const adjusted = async (adjustment: ClipLayer): Promise<ClipPlane | null> => {
    let plane = await surroundings(adjustment, true);
    const isolated = clipIsolatedFolder(layers, adjustment);
    if (adjustment.clipBase === null && isolated !== undefined) plane = multiplyClipPlanes(plane, await contents(isolated, adjustment));
    for (const { index } of clipEnclosingFolders(layers, adjustment)) {
      const frame = source.frameOf(index);
      if (frame !== undefined) plane = multiplyClipPlanes(plane, panelPlane(frame));
    }
    return plane;
  };

  const adjustedWithin: ClipCoverage["adjustedWithin"] = async (adjustment, folder, clipped) => {
    let plane = clipped ? await clipShape(adjustment) : null;
    const path = clipEnclosingFolders(layers, adjustment);
    for (const step of path.slice(0, path.indexOf(folder))) {
      const frame = source.frameOf(step.index);
      plane = multiplyClipPlanes(plane, multiplyClipPlanes(await folderCover(step), frame === undefined ? null : panelPlane(frame)));
    }
    return plane;
  };

  const groundOf = async (layer: ClipLayer): Promise<ClipPlane | null> => {
    if (source.isJoined(layer)) return null;
    const home = source.homeOf(layer);
    return home === undefined && source.hasPaper ? null : contents(home ?? null, layer);
  };

  return {
    grid,
    surroundings,
    ownMask,
    adjusted,
    adjustedWithin,
    edgeBeneath,
    groundOf,
    isWithinBase: (layer) => {
      const path = [layer, ...clipEnclosingFolders(layers, layer)];
      const home = source.homeOf(layer);
      return path.slice(0, home === undefined ? path.length : path.indexOf(home)).some(({ index }) => bases.has(index));
    },
    isShapeUsed: (layer) => isPageShaped || bases.has(layer.index) || clipEnclosingFolders(layers, layer).some((folder) => shapedFolders.has(folder)),
    isShapeUnknown,
    hidingFolders,
  };
}
