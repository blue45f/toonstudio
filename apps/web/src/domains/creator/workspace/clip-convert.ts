/**
 * `.clip` 문서를 Studio 편집 가능 요소로 변환한다.
 *
 * `packages/studio-format-gateway`의 청크형 SQLite 코덱이 읽은
 * `ClipDocumentImportResult`를 받아 Studio `El`·`LayerGroup`으로 바꾼다.
 * PSD·ORA 가져오기(`studio-psd-import-types.ts`, `studio-archive-import-apply.ts`)와
 * 같은 약속을 따른다.
 * - 래스터는 이미지 요소(데이터 URL PNG), 폴더는 그룹, 벡터는 선 요소,
 *   텍스트는 말풍선과 텍스트 요소, 색조 보정은 조정 요소, 채움은 페이지를 덮는
 *   사각형으로 바꾼다. 컷 틀 폴더는 내용을 자르는 컷과 그 위의 테두리 선도 만든다.
 * - 변환할 수 없는 요소는 버리지 않고 `skipped`에 남겨 손실 보고에 쓴다.
 *   (원본 유지: 래스터가 있으면 렌더 캐시 이미지로 남기고, 없으면 건너뜀으로 기록한다.)
 * - 합성 모드는 캔버스 합성 모드에 맞춘다. 없는 모드는 가장 가까운 것으로 바꾸고
 *   건너뜀으로 기록한다.
 * - 내용을 한 장으로 합쳐 얹어야 하는 폴더와 레이어는 그룹에 합성 폴더로 적는다
 *   (`clip-composed-folders.ts`).
 * - 레이어 효과는 테두리(`clip-edge-convert.ts`), 톤(`clip-tone-convert.ts`), 수채 경계(`clip-water-edge-convert.ts`), 오버레이 텍스처
 *   (`clip-overlay-texture-convert.ts`)를 옮긴다.
 * - 순수 변환기: PNG 인코딩만 `encodeRgba`로 주입받는다(테스트에서 스텁으로 바꾼다).
 */
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import type { ClipDocumentImportResult, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { clipDrawnLimits, mapClipColor, recolorClipPixels, type ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipLayerEdge } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint";
import { createClipPacer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-pacing";
import type { ClipOverlayTexture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-overlay-texture";
import { clipToneShare } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import { convertClipAdjustment } from "./clip-adjustment-convert";
import { clipIsolatedFolder, mustReachClipLayer, reachesFromClipGroup } from "./clip-adjustment-scope";
import { clipColorPatchElement, clipCutout, clipRingVisibility, coverClipArt, type ClipCoveredArt, type ClipRingVisibility } from "./clip-art-cover";
import { bakeClipAlpha, clipBlendMode, type ClipBlendMode } from "./clip-blend-mode";
import { findClipComposedFolders } from "./clip-composed-folders";
import { createClipComposite } from "./clip-composite";
import { createClipCoverage, isClipLayerShown, type ClipFrameShape } from "./clip-coverage";
import { CLIP_EDGE_NOTE, clipEdgeReach, clipShownEdge, dimClipEdgeUnder, isClipMaskedBeforeEffects, type ClipBakedEffect } from "./clip-edge-convert";
import { clipHexColor, type ClipElementMeta } from "./clip-element-meta";
import { clipFillArt, clipFillPainter } from "./clip-fill-layer-convert";
import { clipEnclosingFolders, createClipGroups, isClipFillReference, isClipFolder, splitClipGroupRuns } from "./clip-folder-groups";
import { clipFrameArt, clipFramePanel, clipFrameRing } from "./clip-frame-convert";
import { clipCoverMaskSrc, clipLayerImage, type ClipImageContext, type ClipLayerImage, type StudioClipRgbaEncoder } from "./clip-image-convert";
import { bundleClipInk, CLIP_BUNDLE_POINTS } from "./clip-ink-bundle";
import { clipLayerColors, clipOwnOpacity, clipEffectSourceColors } from "./clip-layer-color";
import { clipDraftRole, clipLayerNotes } from "./clip-layer-notes";
import { createClipPictures, type StudioClipLayerMedia } from "./clip-layer-picture";
import { clipShownLine } from "./clip-line-convert";
import { CLIP_TEXTURE_BLANK_NOTE, clipTextureImages, createClipTextures } from "./clip-overlay-texture-convert";
import { clipPictureElement } from "./clip-page-picture";
import { clipShownArea, paintClipArt, paintClipFill, type ClipPaintedLayer } from "./clip-painted-layer";
import { clipPaperElement, findClipPaper, isClipPaperMixed, recolorsClipPaper } from "./clip-paper-convert";
import { multiplyClipPlanes, type ClipCover, type ClipPlane } from "./clip-plane";
import { createClipRunState } from "./clip-run-state";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { clipTextArt, countClipTextArt, splitClipBubbles } from "./clip-text-convert";
import { clipTimelineNotes } from "./clip-timeline-convert";
import { createClipTones } from "./clip-tone-convert";
import { clipDrawElement, clipLinePieces, clipVectorArt, type ClipArtPiece, type ClipVectorContext } from "./clip-vector-convert";
import { clipRimmedFillArea, clipShownWaterEdge } from "./clip-water-edge-convert";

export interface StudioClipConvertSkipEntry {
  /** 건너뛴 레이어 이름(없으면 종류로 표기). */
  readonly layerName: string;
  /** 건너뛴 요소 종류(레이어 종류 또는 세부 요소). */
  readonly kind: string;
  /** 사용자가 읽을 이유. */
  readonly reason: string;
}

export interface StudioClipConvertOptions {
  /** 가져올 페이지의 캔버스 너비(px). 높이는 원본 비율로 맞춘다. */
  readonly canvasWidth: number;
  /** 요소·그룹 id 생성기. */
  readonly createId: () => string;
  /** 레이어 index → 픽셀·마스크 원본. `pixelSink`가 모은 값이다. */
  readonly mediaByLayerIndex: ReadonlyMap<number, StudioClipLayerMedia>;
  /** RGBA → 데이터 URL PNG 인코더. */
  readonly encodeRgba: StudioClipRgbaEncoder;
  readonly signal?: AbortSignal;
}

export interface StudioClipConvertResult {
  /** 페이지의 배경이 될 용지. 용지가 없거나 숨겼으면 null이다. */
  readonly paper: {
    readonly color: string;
    /** 맨 아래에 놓을, 용지와 같은 색의 사각형. 용지에도 걸리는 합성 모드나 보정이 있을 때만 만든다. */
    readonly element: El | null;
  } | null;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  /** 변환하지 않고 기록만 남긴 요소. */
  readonly skipped: readonly StudioClipConvertSkipEntry[];
  readonly summary: {
    readonly layers: number;
    readonly converted: number;
    readonly skipped: number;
    readonly raster: number;
    readonly vector: number;
    readonly text: number;
    readonly adjustment: number;
    readonly fill: number;
    /** 내용을 자르는 컷. */
    readonly frame: number;
  };
}

function displayName(layer: ClipLayer): string {
  return layer.name.trim().length > 0 ? layer.name : `${layer.kind} 레이어`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("CLIP 변환이 취소됐어요.", "AbortError");
}

/** 한 페이지의 획이 이보다 많으면 묶어 가져온다. */
const SEPARATE_STROKES = 1_000;
/** 겹친 곳이 진해지면 안 되는데 한 장으로 합쳐 얹지도 못하는 레이어에서 요소 하나에 넣는 점의 수. 실시간 동기화가 받는 크기 안에서 되도록 크게 둔다. */
const BLENDED_BUNDLE_POINTS = 1_000;

/** 컷 틀 폴더에서 나온 컷과, 페이지에서의 모양. */
interface ClipFrame {
  readonly panel: El;
  readonly shape: ClipFrameShape;
}

/** 레이어 하나에서 나온 요소들. */
interface ClipLayerParts {
  /** 레이어를 얹는 법. 적지 않으면 레이어의 합성 모드를 따른다. */
  readonly blend?: ClipBlendMode;
  /** 테두리를 두를 것. 적지 않으면 레이어 전체에 두른다. */
  readonly edged?: readonly ClipArtPiece[];
  /** `make`가 만들 요소의 수. */
  readonly count: number;
  readonly make: (meta: ClipElementMeta) => Promise<readonly El[]>;
}

/** `.clip` 문서를 Studio 요소·그룹으로 변환한다. 레이어 배열 순서(깊이 우선, 같은 폴더 안에서는 위쪽이 먼저)를 뒤집어 Studio 요소 순서(뒤쪽이 먼저)로 만든다. */
export async function convertClipDocumentToStudioElements(
  source: ClipDocumentImportResult,
  options: StudioClipConvertOptions,
): Promise<StudioClipConvertResult> {
  throwIfAborted(options.signal);
  const textures = createClipTextures(source.layers, source.canvas);
  const { layers, toneOf } = createClipTones(textures.layers, source.canvas);
  const document = { ...source, layers };
  const canvasWidth = document.canvas.width;
  const canvasHeight = document.canvas.height;
  const scale = canvasWidth > 0 ? Math.min(1, options.canvasWidth / canvasWidth) : 1;
  const pageWidth = Math.max(1, Math.round(canvasWidth * scale));
  const pageHeight = Math.max(1, Math.round(canvasHeight * scale));

  const skipped: StudioClipConvertSkipEntry[] = [];
  // 컷 틀 폴더 순번 → 컷. 내용이 ID로 가리키므로 본 변환보다 먼저 모두 만든다.
  const frames = new Map<number, ClipFrame>();
  const placedFrames = new Set<number>();
  // 벡터·텍스트 레이어 순번 → 옮긴 그림. 다른 레이어를 자르거나 폴더의 테두리를 두르는 데 쓰는 레이어만 담는다.
  const arts = new Map<number, readonly ClipArtPiece[]>();
  const elements: El[] = [];
  /** 요소마다 그것이 나온 레이어. 자르기만 하는 컷은 넣지 않는다. */
  const owners = new Map<El, ClipLayer>();
  const runs = createClipRunState();
  /** 클리핑된 레이어를 따로 얹었다고 알린 기준. */
  const spreadBases = new Set<number>();
  // `metadata()`는 한 레이어에서 여러 번 불릴 수 있어(픽셀 폴백 등) 합성 모드의
  // 안내를 레이어당 한 번만 기록한다.
  const blendModeReported = new Set<number>();
  const summary = {
    layers: document.layers.length,
    converted: 0,
    skipped: 0,
    raster: 0,
    vector: 0,
    text: 0,
    adjustment: 0,
    fill: 0,
    frame: 0,
  };

  const skip = (layer: ClipLayer, kind: string, reason: string): void => {
    skipped.push({ layerName: displayName(layer), kind, reason });
    summary.skipped += 1;
  };

  for (const reason of clipTimelineNotes(document)) {
    skipped.push({ layerName: "타임라인", kind: "타임라인", reason });
    summary.skipped += 1;
  }

  const budget = createClipVectorBudget();
  const rest = createClipPacer(undefined);
  const pace = async (): Promise<void> => {
    throwIfAborted(options.signal);
    await rest();
    throwIfAborted(options.signal);
  };
  const paper = findClipPaper(document.layers);
  const composed = findClipComposedFolders(document.layers);
  const composite = createClipComposite(document.layers, composed.folders);
  /** 레이어를 얹는 법. `isPicture`는 레이어를 그림 한 장으로 옮기는지다. */
  const blendOf = (layer: ClipLayer, isPicture = false): ClipBlendMode => {
    const isJoined = runs.isJoined(layer);
    // 알파로 다른 레이어를 자르는 그림은 알파를 지켜야 한다. 기준에 이은 레이어의 알파는 묶음의 모양을 바꾸지 않는다.
    return clipBlendMode(composite.modeOf(layer, isJoined), isPicture && (isJoined || !coverage.isWithinBase(layer)));
  };

  /** 화소마다 걸어 옮기는 효과. 있으면 레이어를 원본 해상도의 그림으로 옮긴다. */
  const bakedOf = (layer: ClipLayer): ClipBakedEffect => {
    if (textures.textureOf(layer) !== null) return "texture";
    return toneOf(layer) !== null || [clipShownWaterEdge, clipShownLine].some((shown) => shown(document.layers, layer, document.canvas) !== null) ? "merged" : null;
  };

  /** 레이어의 획·도형·글자·채움에 걸 색: 레이어 컬러와 표현색이다. */
  const drawnColors = (layer: ClipLayer) => (bakedOf(layer) === null ? clipLayerColors(document.layers, layer, "drawn") : clipEffectSourceColors(layer));
  const colorOf = (layer: ClipLayer): ((color: ClipRgb) => string) => {
    const colors = drawnColors(layer);
    return (color) => clipHexColor(mapClipColor(color, colors));
  };
  /** 획을 칠한 그림에 `colorOf`와 같은 색을 건다. */
  const recolorOf = (layer: ClipLayer): ((pixels: Uint8Array) => void) => {
    const colors = drawnColors(layer);
    return (pixels) => recolorClipPixels(pixels, colors);
  };
  const vectorContext = (layer: ClipLayer): ClipVectorContext => ({
    scale,
    canvas: document.canvas,
    needsPicture: bakedOf(layer) !== null,
    offsetX: layer.placement.layerOffsetX,
    offsetY: layer.placement.layerOffsetY,
    brushStyles: document.brushStyles,
    brushPictures: document.brushPictures,
    fillStyles: document.fillStyles,
    ...clipDrawnLimits(layer),
    budget,
    colorOf: colorOf(layer),
    recolor: recolorOf(layer),
    pace,
  });

  const { mediaByLayerIndex } = options;
  const pictures = createClipPictures({ layers: document.layers, canvas: document.canvas, mediaByLayerIndex, needsCanvas: (layer) => bakedOf(layer) !== null, pace });
  const coverage = createClipCoverage({
    layers: document.layers,
    canvas: document.canvas,
    scale,
    pictures,
    mediaByLayerIndex,
    artOf: (index) => arts.get(index),
    frameOf: (index) => frames.get(index)?.shape,
    inkShareOf: (layer) => {
      const tone = toneOf(layer);
      return tone === null ? 1 : clipToneShare(tone);
    },
    isOverlay: (layer) => bakedOf(layer) === "texture",
    isJoined: runs.isJoined,
    homeOf: composed.homeOf,
    hasPaper: paper !== null,
    pace,
  });

  const push = (layer: ClipLayer, added: readonly El[]): void => {
    // 그림이 된 획도 채우기가 살필 선이다. 선으로 남은 획은 Studio가 늘 살핀다.
    if (isClipFillReference(document.layers, layer)) for (const element of added) if (element.type === "image") element.fillReference = true;
    elements.push(...added);
    for (const element of added) owners.set(element, layer);
    summary.converted += added.length;
  };

  /** 레이어의 요소들을 앞에 쌓는다. `isJoined`면 Studio의 클리핑으로 기준에 이은 것이고, `isOne`이면 요소 하나이거나 한 장으로 합치는 그룹 하나다. */
  const place = (layer: ClipLayer, added: readonly El[], isJoined = added[0]?.clipBelow === true, isOne = added.length === 1): void => {
    push(layer, added);
    if (added.length === 0) return;
    if (isJoined) {
      runs.join();
      return;
    }
    // 켠 레이어인데 모두 가려져 숨긴 요소만 나왔으면 Studio에는 자를 기준이 없다.
    runs.start(layer, isOne && (added.some(({ hidden }) => hidden !== true) || !isClipLayerShown(document.layers, layer)));
    for (const base of layer.effectiveVisible && isClipLayerShown(document.layers, layer) ? composite.spreadBases(layer, runs.isJoined) : []) {
      if (spreadBases.has(base.index)) continue;
      spreadBases.add(base.index);
      skip(base, "클리핑", "이 레이어에 클리핑한 레이어를 하나로 합치지 않고 따로 얹었어요. 이 레이어의 불투명도나 합성 모드 때문에 겹친 곳의 색이 원본과 다를 수 있어요.");
    }
  };

  /** 클리핑의 기준은 있는데 그 모양을 몰라 자르지 못하면 알린다. */
  const noteUnknownBase = (layer: ClipLayer, kind: string): void => {
    const base = layer.clipBase === null ? undefined : document.layers[layer.clipBase];
    if (base !== undefined && coverage.isShapeUnknown(base)) skip(layer, kind, "클리핑의 기준이 된 레이어의 모양을 알 수 없어 자르지 않고 가져왔어요.");
  };

  /** 도형과 선과 그림에서 `plane`이 가린 곳을 뺀다. */
  const coverArt = (pieces: readonly ClipArtPiece[], plane: ClipPlane | null): Promise<ClipCoveredArt> | ClipCoveredArt =>
    plane === null ? { pieces, notes: [] } : coverClipArt(pieces, { grid: coverage.grid, plane }, budget.erase, pace);

  const artElements = async (pieces: ClipCoveredArt["pieces"], meta: ClipElementMeta): Promise<readonly El[]> => {
    const made: El[] = [];
    const factory = { createId: options.createId, meta };
    for (const piece of pieces) {
      if (piece.kind === "patch") made.push(await clipColorPatchElement(piece.patch, factory, options.encodeRgba));
      else if (piece.kind === "picture") made.push(await clipPictureElement(piece.picture, piece.opacity, factory, options.encodeRgba));
      else made.push(clipDrawElement(piece, factory));
    }
    return made;
  };

  const strokeCount = document.layers.flatMap(({ vector }) => vector?.lists ?? []).reduce((sum, { role, objects }) => (role === "stroke" ? sum + objects.length : sum), 0);
  /** 묶은 획의 수와, 묶어서 나온 요소의 수. */
  const bundled = { strokes: 0, elements: 0 };

  /** 벡터 레이어의 그림에서 `plane`이 가린 곳을 뺀다. 획이 많거나 겹친 곳이 진해지면 안 되면 획을 묶는다. `separate`는 묶기 전의 조각 수다. */
  const layArt = async (layer: ClipLayer, pieces: readonly ClipArtPiece[], plane: ClipPlane | null): Promise<ClipCoveredArt & { readonly separate: number }> => {
    const covered = await coverArt(pieces, plane);
    const separate = covered.pieces.length;
    const isBlended = !composed.hasRoom(layer) && (composite.opacityOf(layer, clipOwnOpacity(layer)) < 1 || blendOf(layer).mode !== undefined);
    if (!isBlended && strokeCount <= SEPARATE_STROKES) return { ...covered, separate };
    return { ...covered, pieces: await bundleClipInk(covered.pieces, isBlended ? BLENDED_BUNDLE_POINTS : CLIP_BUNDLE_POINTS, pace), separate };
  };

  /** 레이어를 가리는 모양 전부. 바깥에서 가리는 것이 없으면 null이고, 그때는 레이어 자신의 마스크만 있을 수 있다. */
  const coverOf = async (layer: ClipLayer, clipped: boolean): Promise<ClipCover | null> => {
    // 결은 아래에 그려진 것이 있는 곳에만 비친다.
    const outer = multiplyClipPlanes(await coverage.surroundings(layer, clipped), bakedOf(layer) === "texture" ? await coverage.groundOf(layer) : null);
    // 효과보다 먼저 거는 마스크는 그림에 이미 걸려 있다.
    const plane = outer === null ? null : multiplyClipPlanes(outer, isClipMaskedBeforeEffects(layer, bakedOf(layer) === "merged") ? null : await coverage.ownMask(layer));
    return plane === null ? null : { grid: coverage.grid, plane };
  };

  /** 레이어가 든 컷들. 안쪽 컷부터 바깥으로 간다. */
  const framesAround = (layer: ClipLayer): readonly ClipFrame[] =>
    clipEnclosingFolders(document.layers, layer).flatMap(({ index }) => frames.get(index) ?? []);

  /** 레이어의 요소를 자를 컷. 컷 밖 요소는 자리가 컷과 겹쳐도 잘리지 않게 적어 둔다. */
  const frameClip = (layer: ClipLayer): Pick<ClipElementMeta, "frameClipId" | "noClip"> => {
    // 보정은 같은 그룹의 요소에만 걸리는데 그 요소들이 이미 컷에 잘려 있다. 컷을 적으면 실시간 동기화도 거부한다.
    if (layer.kind === "adjustment") return {};
    const frame = framesAround(layer)[0];
    if (frame !== undefined) return { frameClipId: frame.panel.id };
    return frames.size > 0 ? { noClip: true } : {};
  };

  /** 레이어나 폴더를 얹는 값. `own`은 자기 불투명도다. */
  const laidOf = (layer: ClipLayer, clipBelow: boolean, blend = blendOf(layer), own = blend.isBaked ? 1 : clipOwnOpacity(layer)): Omit<StudioCompositeFolder, "id"> => {
    if (blend.note !== null && !blendModeReported.has(layer.index)) {
      blendModeReported.add(layer.index);
      skip(layer, "합성 모드", blend.note);
    }
    const opacity = clipBelow ? own : composite.opacityOf(layer, own);
    return {
      ...(blend.mode === undefined ? {} : { blendMode: blend.mode }),
      ...(opacity < 1 ? { opacity } : {}),
      ...(clipBelow ? { clipBelow } : {}),
    };
  };
  const groups = createClipGroups({
    layers: document.layers,
    composed: composed.folders,
    laidOf: (folder) => laidOf(folder, runs.isJoined(folder)),
    createId: options.createId,
  });

  const metadata = (layer: ClipLayer, laid: Omit<StudioCompositeFolder, "id">): ClipElementMeta => {
    const folder = layer.parentIndex === null ? undefined : document.layers[layer.parentIndex];
    return {
      name: displayName(layer),
      // 폴더의 숨김은 그룹에 적는다. 요소마다 적으면 폴더를 다시 켤 때 요소를 하나하나 켜야 한다.
      hidden: isClipLayerShown(document.layers, layer) ? undefined : true,
      locked: layer.editLocked ? true : undefined,
      opacity: laid.opacity,
      blendMode: laid.blendMode,
      groupId: folder === undefined ? undefined : groups.idOf(folder),
      ...frameClip(layer),
      clipBelow: laid.clipBelow,
      alphaLocked: layer.transparencyLocked ? true : undefined, layerRole: clipDraftRole(document.layers, layer),
    };
  };

  /**
   * 보정이 걸릴 레이어가 모두 보정과 같은 그룹에 이어져 있는지. 그룹 안의 보정은 그룹의 요소를 한 장으로 합쳐 일반 합성으로 얹으므로, 폴더에 합성 모드가
   * 있으면 그룹 안에 두지 않는다.
   */
  const reachesInGroup = (layer: ClipLayer, folder: ClipLayer | undefined, groupId: string | undefined): boolean => {
    if (groupId !== undefined && folder !== undefined && composite.modeOf(folder) !== null) return false;
    // 용지는 그룹에 들지 않는다.
    if (groupId !== undefined && paper !== null && recolorsClipPaper(document.layers, paper, layer)) return false;
    return reachesFromClipGroup(groupId, elements, (element) => {
      const owner = owners.get(element);
      return owner !== undefined && element.hidden !== true && owner.effectiveVisible && mustReachClipLayer(document.layers, layer, owner);
    });
  };

  /**
   * CSP가 테두리와 그림을 합쳐 한 번에 얹는 레이어인지. 테두리가 그림의 불투명도를 따르거나 다른 레이어를 자르는 기준이면 그렇고, 아니면 테두리와 그림을 하나씩
   * 얹는다.
   */
  const isEdgeLaidOnce = (layer: ClipLayer): boolean => clipLayerEdge(layer)?.followsOpacity === true || composed.isBase(layer);

  /** 테두리를 옮긴 방법을 알린다. 합성 모드가 걸린 레이어를 CSP와 다르게 얹으면 겹친 곳의 색이 달라진다. `isOnce`는 테두리와 그림을 합쳐 한 번에 얹는지다. */
  const noteEdge = (layer: ClipLayer, how: "joined" | "beneath", isOnce: boolean): void => {
    skip(layer, "레이어 효과", CLIP_EDGE_NOTE[how]);
    if (composite.modeOf(layer, runs.isJoined(layer)) !== null && isEdgeLaidOnce(layer) !== isOnce) skip(layer, "레이어 효과", CLIP_EDGE_NOTE.blended);
  };

  /**
   * 레이어 아래에 놓을 테두리. `pieces`를 주면 레이어 전체가 아니라 그것들에만 두른다. `isOnce`면 레이어의 그림과 한 장으로 합쳐 얹는다. 두를 것이 없으면 비어
   * 있다.
   */
  const edgeElements = async (layer: ClipLayer, meta: ClipElementMeta, isOnce: boolean, pieces?: readonly ClipArtPiece[]): Promise<readonly El[]> => {
    const edge = clipShownEdge(document.layers, layer);
    const isJoined = runs.isJoined(layer);
    const beneath = edge === null ? null : await coverage.edgeBeneath(layer, !isJoined, pieces);
    if (edge === null || beneath === null) return [];
    const own = clipOwnOpacity(layer);
    const outer = isJoined ? 1 : composite.opacityOf(layer, 1);
    const shares = edge.followsOpacity ? { inner: 1, outer: own * outer } : { inner: own, outer };
    const plane = isOnce ? beneath.edge : dimClipEdgeUnder(beneath.edge, beneath.content, shares);
    const cutout = clipCutout({ grid: coverage.grid, plane });
    if (cutout === null) return [];
    noteEdge(layer, "beneath", isOnce);
    const factory = { createId: options.createId, meta: { ...meta, name: `${displayName(layer)} 테두리` } };
    return [await clipColorPatchElement({ color: edge.color, opacity: 1, cutout }, factory, options.encodeRgba)];
  };

  /**
   * 레이어 하나에서 나온 요소들을 쌓는다. 다른 레이어를 자르는 기준이거나 불투명도·합성 모드가 있는 레이어는 CSP처럼 한 장으로 합쳐 얹도록 레이어의 그룹에 담는다.
   * 요소가 하나뿐이면 그 요소에 바로 적는다.
   */
  const placeParts = async (layer: ClipLayer, { blend, edged, count, make }: ClipLayerParts): Promise<void> => {
    const isJoined = runs.isJoined(layer);
    const laid = laidOf(layer, isJoined, blend);
    const meta = metadata(layer, laid);
    const isEdgeInside = clipLayerEdge(layer) !== null && isEdgeLaidOnce(layer);
    const isMixed = laid.opacity !== undefined || laid.blendMode !== undefined;
    const isOne = count + (isEdgeInside ? 1 : 0) > 1 && (composed.isBase(layer) || isMixed) && composed.hasRoom(layer);
    // 숨김과 잠금은 그룹에 적는다.
    const inside: ClipElementMeta = !isOne ? meta : { name: meta.name, groupId: groups.createFor(layer, laid), ...frameClip(layer), alphaLocked: meta.alphaLocked, layerRole: meta.layerRole };
    const isEdgeOnce = isOne && isEdgeInside;
    const edges = await edgeElements(layer, isEdgeOnce ? inside : meta, isEdgeOnce, edged);
    const parts = await make(inside);
    place(layer, [...edges, ...parts], isJoined, isOne ? isEdgeOnce || edges.length === 0 : edges.length + parts.length === 1);
  };

  /** 폴더 순번 → 폴더의 내용에서 나온 첫 요소의 자리. */
  const folderStarts = new Map<number, number>();
  /** 폴더에서 나와 폴더의 내용과 함께 놓는 요소에 적을 것. 폴더의 숨김은 그룹에 있고, 합성 폴더의 값은 폴더에 있다. */
  const folderMetadata = (folder: ClipLayer): ClipElementMeta =>
    ({ ...metadata(folder, composed.folders.has(folder.index) ? {} : laidOf(folder, false)), groupId: groups.idOf(folder), hidden: undefined });

  /** 폴더의 테두리를 폴더의 내용 아래에 끼워 넣는다. */
  const placeFolderEdge = async (folder: ClipLayer): Promise<void> => {
    const start = folderStarts.get(folder.index);
    if (start === undefined || clipLayerEdge(folder) === null) return;
    // 폴더 안의 보정은 폴더의 테두리에 걸리지 않는다. 보정이 닿는 곳에는 테두리를 두지 않는다.
    const isComposed = composed.folders.has(folder.index);
    const groupId = groups.idOf(folder);
    const isAdjusted = elements.slice(start).some((element) => element.type === "adjustment" && (element.groupId === groupId || (isComposed && composed.homeOf(owners.get(element) ?? folder) === folder)));
    const laid = laidOf(folder, runs.isJoined(folder));
    const isMixed = laid.opacity !== undefined || laid.blendMode !== undefined;
    const isInside = !isAdjusted && (!isComposed || !isMixed || isEdgeLaidOnce(folder));
    const [edge] = await edgeElements(folder, isInside ? folderMetadata(folder) : metadata(folder, laid), isInside && isComposed);
    if (edge === undefined) return;
    elements.splice(start, 0, edge);
    owners.set(edge, folder);
    summary.converted += 1;
  };

  /** 폴더를 켰을 때 보이는 요소인지. */
  const isShownWithin = (folder: ClipLayer, element: El): boolean => {
    const owner = owners.get(element);
    if (owner === undefined || element.hidden === true) return false;
    const path = [owner, ...clipEnclosingFolders(document.layers, owner)];
    return path.slice(0, path.indexOf(folder)).every((step) => isClipLayerShown(document.layers, step));
  };

  /** 폴더의 내용을 모두 놓았다. 폴더에 클리핑된 레이어를 이을 수 있는지 정한다. */
  const closeFolder = (folder: ClipLayer): void => {
    const inside = elements.slice(folderStarts.get(folder.index) ?? elements.length);
    const isShown = inside.some((element) => isShownWithin(folder, element));
    if (composed.folders.has(folder.index)) runs.leave(folder, inside.length === 0 ? "empty" : isShown ? "shown" : "hidden");
    // 하나뿐인 요소는 폴더의 모양 그대로다.
    else if (inside.length === 1 && isShown) runs.start(folder, true);
  };

  const images: ClipImageContext = { layers: document.layers, canvas: document.canvas, scale, pictures, toneOf, mediaByLayerIndex, encodeRgba: options.encodeRgba, pace };

  const imageElement = (layer: ClipLayer, { src, maskSrc, maskEnabled, box, blend, opacity }: ClipLayerImage, clipBelow: boolean): El =>
    ({ id: options.createId(), type: "image", src, ...box, ...metadata(layer, laidOf(layer, clipBelow, blend, opacity)), maskSrc, maskEnabled }) as El;

  /** 레이어의 그림을 오버레이 텍스처의 결로 바꿔 쌓는다. 그림이 없으면 false다. */
  const placeTexture = async (layer: ClipLayer, texture: ClipOverlayTexture, painted?: ClipPaintedLayer): Promise<boolean> => {
    const picture = painted === undefined ? await pictures.pictureOf(layer) : { ...painted, transforms: [] };
    if (picture === null) return false;
    const clipBelow = runs.isJoined(layer);
    const made = await clipTextureImages(texture, layer, picture, images, clipBelow ? null : await coverOf(layer, true));
    if (made.length === 0) skip(layer, "레이어 효과", CLIP_TEXTURE_BLANK_NOTE);
    place(layer, made.map((image) => ({ ...imageElement(layer, image, clipBelow), name: `${displayName(layer)} ${image.label}` })), clipBelow, false);
    summary.raster += made.length;
    return true;
  };

  /** 레이어의 저장된 그림이나 새로 칠한 그림을 이미지 요소로 쌓는다. 그림이 없으면 false다. */
  const placeImage = async (layer: ClipLayer, painted?: ClipPaintedLayer): Promise<boolean> => {
    for (const note of textures.notesOf(layer)) skip(layer, "레이어 효과", note);
    const texture = textures.textureOf(layer);
    if (texture !== null) return placeTexture(layer, texture, painted);
    const notes = new Set<string>();
    const clipBelow = runs.isJoined(layer);
    const image = await clipLayerImage(layer, images, notes, {
      painted,
      coverOf: async () => (clipBelow ? null : coverOf(layer, true)),
      blend: blendOf(layer, true),
      groundOf: async () => {
        const plane = await coverage.groundOf(layer);
        return plane === null ? null : { grid: coverage.grid, plane };
      },
    });
    if (image === null) return false;
    for (const note of notes) skip(layer, "이미지", note);
    if (image.isEdged) noteEdge(layer, "joined", true);
    for (const note of image.effectNotes) skip(layer, "레이어 효과", note);
    if (!clipBelow) noteUnknownBase(layer, "이미지");
    place(layer, [imageElement(layer, image, clipBelow)]);
    summary.raster += 1;
    return true;
  };

  for (const layer of document.layers) {
    if (layer.kind !== "frame-folder") continue;
    await pace();
    const notes = new Set<string>();
    const objects = (layer.vector?.lists ?? []).filter(({ role }) => role === "balloon").flatMap((list) => list.objects);
    const { layerOffsetX, layerOffsetY, maskOffsetX, maskOffsetY } = layer.placement;
    // CSP는 틀을 레이어의 그림이 아니라 마스크에 그린다. 그래서 자리도 마스크의 오프셋을 따른다.
    const placement = { ...vectorContext(layer), offsetX: layerOffsetX + maskOffsetX, offsetY: layerOffsetY + maskOffsetY };
    const { outline, borders } = clipFrameArt(objects, placement, notes);
    for (const note of notes) skip(layer, "컷 틀 폴더", note);
    if (outline === null) {
      skip(layer, "컷 틀 폴더", "컷 틀 모양을 읽지 못해 일반 폴더로 가져왔어요. 내용이 틀 밖까지 보일 수 있어요.");
      continue;
    }
    if (framesAround(layer).length > 0) skip(layer, "컷 틀 폴더", "다른 컷 틀 안에 든 컷이라, 안쪽 내용은 안쪽 틀로만 잘랐어요.");
    frames.set(layer.index, {
      panel: clipFramePanel(outline, options.createId(), { name: displayName(layer), groupId: groups.idOf(layer) }),
      shape: { ring: clipFrameRing(outline), borders: clipLinePieces(borders) },
    });
  }

  /** 폴더의 컷을 아직 놓지 않았으면 놓는다. 그래서 컷은 폴더의 맨 뒤에 온다. */
  const placeFrame = ({ index }: ClipLayer): void => {
    const frame = frames.get(index);
    if (frame === undefined || placedFrames.has(index)) return;
    placedFrames.add(index);
    elements.push(frame.panel);
    runs.interrupt();
    summary.converted += 1;
    summary.frame += 1;
  };

  /** 폴더의 내용을 놓기 시작한다. 폴더는 내용보다 뒤에 나오므로 맨 아래 레이어를 만났을 때 부른다. */
  const openFolder = (folder: ClipLayer): void => {
    if (folderStarts.has(folder.index)) return;
    folderStarts.set(folder.index, elements.length);
    if (composed.folders.has(folder.index)) runs.enter(folder);
    placeFrame(folder);
  };

  // 뒤쪽 레이어부터 앞으로 쌓는다(Studio 요소 순서는 뒤쪽이 먼저).
  const ordered = [...document.layers].reverse();
  for (const layer of ordered) {
    throwIfAborted(options.signal);
    for (const folder of [...clipEnclosingFolders(document.layers, layer)].reverse()) openFolder(folder);
    placeFrame(layer);
    if (layer === paper?.layer) continue;
    if (layer.kind === "paper" && !layer.effectiveVisible) {
      skip(layer, "용지", "숨긴 용지는 가져오지 않았어요.");
      continue;
    }
    const fate = { isHiding: coverage.hidingFolders.has(layer.index), isSpread: composite.isSpread(layer), baked: bakedOf(layer) };
    for (const { kind, reason } of clipLayerNotes(document.layers, layer, fate)) skip(layer, kind, reason);
    if (isClipFolder(layer)) {
      await placeFolderEdge(layer);
      const frame = frames.get(layer.index);
      if (frame !== undefined) {
        // 폴더는 내용보다 뒤에 나오므로, 여기서 넣는 컷 테두리는 내용 위에 온다.
        const meta: ClipElementMeta = { ...folderMetadata(layer), name: `${displayName(layer)} 테두리` };
        const borders = await coverArt(frame.shape.borders, await coverage.surroundings(layer, !runs.isJoined(layer)));
        for (const note of borders.notes) skip(layer, "컷 틀 폴더", note);
        push(layer, await artElements(borders.pieces, meta));
        runs.interrupt();
      }
      closeFolder(layer);
      continue;
    }
    if (layer.kind === "story-info") {
      skip(layer, "작품 정보", "작품 정보 레이어는 메타데이터라 요소로 가져오지 않았어요.");
      continue;
    }
    if (layer.kind === "audio") {
      skip(layer, "오디오", "오디오 레이어의 소리는 가져오지 않았어요.");
      continue;
    }
    if (layer.kind === "other") {
      if (!(await placeImage(layer))) skip(layer, "알 수 없는 레이어", "종류를 알 수 없는 레이어라 가져오지 않았어요.");
      continue;
    }

    if (layer.kind === "adjustment") {
      if (layer.adjustment === null) {
        skip(layer, "색조 보정", "색조 보정 설정을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      if (layer.adjustment.kind === null) {
        skip(layer, "색조 보정", `알 수 없는 색조 보정 종류(번호 ${layer.adjustment.typeCode})라 가져오지 않았어요.`);
        continue;
      }
      if (layer.adjustment.parameters === null) {
        skip(layer, "색조 보정", "색조 보정 설정을 풀지 못해 가져오지 않았어요.");
        continue;
      }
      const converted = convertClipAdjustment(layer.adjustment.parameters);
      if (converted.status === "unsupported") {
        skip(layer, "색조 보정", converted.reason);
        continue;
      }
      for (const note of converted.adjustment.notes) {
        skipped.push({ layerName: displayName(layer), kind: "색조 보정", reason: note });
        summary.skipped += 1;
      }
      // Studio의 보정은 바로 아래에 놓인 것 하나에만 클리핑된다. 기준 위에 다른 것이 쌓였으면 기준의 모양을 마스크로 적어 묶음 전체를 보정한다.
      const clipBelow = runs.isNextToBase(layer);
      const masked = layer.clipBase !== null && !clipBelow;
      const meta = metadata(layer, laidOf(layer, clipBelow));
      const folder = clipIsolatedFolder(document.layers, layer);
      // 합성 폴더 안의 보정은 그룹과 상관없이 폴더에서 아래에 있는 것 모두에 걸린다.
      const isComposed = folder !== undefined && composed.folders.has(folder.index);
      const home = composed.homeOf(layer);
      // 그룹에 든 보정은 바로 아래에 있어도 다른 그룹의 것에는 걸리지 않는다.
      const isBaseApart = clipBelow && home === undefined && meta.groupId !== undefined && elements.at(-1)?.groupId !== meta.groupId;
      const isInGroup = !isBaseApart && (clipBelow || isComposed || reachesInGroup(layer, folder, meta.groupId));
      const outer = clipBelow ? null : isComposed ? await coverage.adjustedWithin(layer, folder, masked)
        : !isInGroup ? await coverage.adjusted(layer) : masked ? await coverage.surroundings(layer, true) : null;
      const plane = multiplyClipPlanes(outer, await coverage.ownMask(layer));
      const own = clipOwnOpacity(layer);
      if (masked) noteUnknownBase(layer, "색조 보정");
      if (!isInGroup) skip(layer, "색조 보정", "아래에 있는 레이어에 모두 걸리도록 보정을 폴더 밖에 두었어요. 폴더를 숨기거나 옮겨도 이 보정은 따라가지 않아요.");
      place(layer, [{
        id: options.createId(),
        type: "adjustment",
        x: 0,
        y: 0,
        width: pageWidth,
        height: pageHeight,
        rotation: 0,
        adjustment: converted.adjustment.kind,
        parameters: converted.adjustment.parameters,
        clipToBelow: clipBelow,
        ...meta,
        // 그룹 안의 보정은 폴더의 불투명도로 옅어진 요소를 바꾸므로 자기 불투명도만 쓴다. 그룹 밖에 둔 보정은 폴더의 값을 스스로 지닌다.
        ...(isComposed ? {} : isInGroup
          ? { opacity: own < 1 ? own : undefined }
          : {
            groupId: home === undefined ? undefined : groups.idOf(home),
            hidden: meta.hidden ?? (layer.effectiveVisible ? undefined : true),
            locked: meta.locked ?? (clipEnclosingFolders(document.layers, layer).some(({ editLocked }) => editLocked) ? true : undefined),
          }),
        // 보정의 마스크는 페이지 전체에 펼쳐진다.
        maskSrc: plane === null ? undefined : await clipCoverMaskSrc({ x: 0, y: 0, width: canvasWidth, height: canvasHeight }, [], { grid: coverage.grid, plane }, options.encodeRgba),
      } as El]);
      summary.adjustment += 1;
      continue;
    }

    if (layer.kind === "fill" || layer.kind === "paper") {
      const painter = clipFillPainter(layer);
      if (painter === null) {
        skip(layer, "채움", "채움 설정을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      recolorClipPixels(painter.colors, drawnColors(layer));
      const clipBelow = runs.isJoined(layer);
      const plane = multiplyClipPlanes(clipBelow ? null : await coverage.surroundings(layer, true), await coverage.ownMask(layer));
      const area = toneOf(layer) !== null ? clipShownArea(plane === null ? null : { grid: coverage.grid, plane }, document.canvas, scale)
        : bakedOf(layer) === "texture" ? clipShownArea(null, document.canvas, scale)
          : bakedOf(layer) === "merged" ? clipRimmedFillArea(layer, painter.colors, document.canvas) : null;
      if (area !== null && (await placeImage(layer, await paintClipFill(painter, area, pace)))) continue;
      let blend = blendOf(layer, true);
      // 채움의 색은 자리마다 달리 바꿀 수 없다. 투명한 곳에도 보이면 알파를 색에 넣지 않는다.
      const ground = blend.isBaked ? await coverage.groundOf(layer) : null;
      if (ground?.some((value, cell) => value < 255 && plane?.[cell] !== 0)) blend = blendOf(layer);
      if (blend.isBaked) bakeClipAlpha(painter.colors, clipOwnOpacity(layer));
      const { fields, note } = await clipFillArt(painter, { grid: coverage.grid, plane, scale, page: { width: pageWidth, height: pageHeight }, encodeRgba: options.encodeRgba });
      if (note !== null) skip(layer, "채움", note);
      if (!clipBelow) noteUnknownBase(layer, "채움");
      await placeParts(layer, { blend, count: 1, make: async (meta) => [{ id: options.createId(), ...fields, ...meta } as El] });
      summary.fill += 1;
      continue;
    }

    if (layer.kind === "text") {
      const notes = new Set<string>();
      const edge = clipShownEdge(document.layers, layer);
      const art = clipTextArt(layer, {
        ...vectorContext(layer),
        resolution: document.canvas.resolution,
        picture: mediaByLayerIndex.get(layer.index)?.pixels,
        edge: edge === null ? null : { width: clipEdgeReach(edge) * scale, color: clipHexColor(edge.color) },
      }, notes);
      const isEmpty = countClipTextArt(art) === 0;
      if (isEmpty && (layer.text?.groups ?? []).length === 0) {
        skip(layer, "텍스트", (await placeImage(layer)) ? "글자 내용을 읽지 못해 그린 글자 이미지로 가져왔어요." : "글자 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      const balloons = [...art.art, ...art.bubbles.flatMap((bubble) => bubble.art)];
      if (coverage.isShapeUsed(layer)) arts.set(layer.index, balloons);
      const clipBelow = runs.isJoined(layer);
      const plane = isEmpty ? null : multiplyClipPlanes(clipBelow ? null : await coverage.surroundings(layer, true), await coverage.ownMask(layer));
      const visibilityOf = (ring: readonly number[]): ClipRingVisibility => clipRingVisibility(ring, plane === null ? null : { grid: coverage.grid, plane });
      const { art: pieces, bubbles, labels } = splitClipBubbles(art, visibilityOf);
      const covered = await coverArt(pieces, plane);
      const lettering = [...bubbles, ...labels].map(({ fields, ring }) => ({ fields, visibility: visibilityOf(ring) }));
      if (lettering.some(({ visibility }) => visibility === "some")) notes.add("글자에는 마스크나 클리핑을 적용할 수 없어 가린 글자까지 가져왔어요.");
      if (lettering.some(({ visibility }) => visibility === "none")) notes.add("마스크나 클리핑에 모두 가려진 글자는 숨겨 두었어요.");
      for (const note of [...notes, ...covered.notes]) skip(layer, "텍스트", note);
      if (!clipBelow && !isEmpty) noteUnknownBase(layer, "텍스트");
      await placeParts(layer, {
        edged: balloons,
        count: covered.pieces.length + lettering.length,
        make: async (meta) => [
          ...(await artElements(covered.pieces, meta)),
          ...lettering.map(({ fields, visibility }): El => ({ id: options.createId(), ...fields, ...meta, ...(visibility === "none" ? { hidden: true } : {}) })),
        ],
      });
      summary.text += lettering.length;
      continue;
    }

    if (layer.kind === "vector") {
      const lists = layer.vector?.lists ?? [];
      if (lists.length === 0) {
        skip(layer, "벡터", (await placeImage(layer)) ? "벡터 내용을 읽지 못해 그린 이미지로 가져왔어요." : layer.vector?.listsTruncated === false ? "빈 레이어라 가져올 획이 없어요." : "벡터 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      if (layer.vector?.listsTruncated === true) skip(layer, "벡터", "벡터 목록이 한도를 넘어 일부가 빠졌을 수 있어요.");
      if (lists.some((list) => list.truncated)) skip(layer, "벡터", "벡터 목록이 잘려 일부 획이 빠졌을 수 있어요.");
      const art = await clipVectorArt(lists, vectorContext(layer));
      if (coverage.isShapeUsed(layer)) arts.set(layer.index, art.pieces);
      if (bakedOf(layer) !== null) {
        for (const note of art.notes) skip(layer, "벡터", note);
        const painted = await paintClipArt(art.pieces, { scale, canvas: document.canvas, pace });
        if (painted !== null) await placeImage(layer, painted);
        continue;
      }
      const clipBelow = runs.isJoined(layer);
      const plane = art.pieces.length === 0 ? null : multiplyClipPlanes(clipBelow ? null : await coverage.surroundings(layer, true), await coverage.ownMask(layer));
      const covered = await layArt(layer, art.pieces, plane);
      for (const note of [...art.notes, ...covered.notes]) skip(layer, "벡터", note);
      if (!clipBelow && art.pieces.length > 0) noteUnknownBase(layer, "벡터");
      await placeParts(layer, { edged: art.pieces, count: covered.pieces.length, make: (meta) => artElements(covered.pieces, meta) });
      summary.vector += covered.pieces.length;
      if (covered.pieces.length < covered.separate) {
        bundled.strokes += covered.separate;
        bundled.elements += covered.pieces.length;
      }
      continue;
    }

    // raster / model3d / image-material / keyframe: 저장된 픽셀을 이미지로 가져온다.
    if (await placeImage(layer)) {
      if (layer.kind === "model3d") skip(layer, "3D", "3D 모델은 편집 객체가 아니라 그린 이미지로 가져왔어요.");
      if (layer.expressionColor !== null && layer.expressionColor.mode !== "color") {
        skipped.push({ layerName: displayName(layer), kind: "표현색", reason: "그레이·모노크롬 표현색은 남지 않아요. 보이는 색 그대로 일반 이미지로 가져왔어요." });
        summary.skipped += 1;
      }
      continue;
    }
    skip(
      layer,
      "래스터",
      layer.storedBlocks === 0
        ? "빈 레이어라 가져올 픽셀이 없어요."
        : "픽셀을 읽지 못해 가져오지 않았어요.",
    );
  }

  if (bundled.strokes > 0) {
    skipped.push({ layerName: "벡터 레이어", kind: "벡터", reason: `색이 같은 획을 묶어 가져왔어요(획 ${bundled.strokes.toLocaleString("ko-KR")}개 → 요소 ${bundled.elements.toLocaleString("ko-KR")}개). 묶인 획은 함께 움직이고 하나씩 고칠 수 없어요.` });
    summary.skipped += 1;
  }

  return {
    ...splitClipGroupRuns(elements, groups.finish(), options.createId),
    paper: paper === null ? null : {
      color: clipHexColor(paper.color),
      element: isClipPaperMixed(document.layers, paper) ? clipPaperElement(paper, options.createId(), { width: pageWidth, height: pageHeight }, frames.size > 0) : null,
    },
    skipped,
    summary,
  };
}
