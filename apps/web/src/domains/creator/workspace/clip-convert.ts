/**
 * `.clip` 문서를 Studio 편집 가능 요소로 변환한다.
 *
 * `packages/studio-format-gateway`의 청크형 SQLite 코덱이 읽은
 * `ClipDocumentImportResult`를 받아 Studio `El`·`LayerGroup`으로 바꾼다.
 * PSD·ORA 가져오기(`studio-psd-import-types.ts`, `studio-archive-import-apply.ts`)와
 * 같은 약속을 따른다.
 * - 래스터는 이미지 요소(데이터 URL PNG), 폴더는 그룹, 벡터는 선 요소,
 *   텍스트는 텍스트 요소, 색조 보정은 조정 요소, 채움은 페이지를 덮는 사각형으로
 *   바꾼다. 컷 틀 폴더는 내용을 자르는 컷과 그 위의 테두리 선도 만든다.
 * - 변환할 수 없는 요소는 버리지 않고 `skipped`에 남겨 손실 보고에 쓴다.
 *   (원본 유지: 래스터가 있으면 렌더 캐시 이미지로 남기고, 없으면 건너뜀으로 기록한다.)
 * - 합성 모드는 캔버스 합성 모드에 맞춘다. 없는 모드는 가장 가까운 것으로 바꾸고
 *   건너뜀으로 기록한다.
 * - 순수 변환기: PNG 인코딩만 `encodeRgba`로 주입받는다(테스트에서 스텁으로 바꾼다).
 */
import type { ClipDocumentImportResult, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { mapClipColor, recolorClipPixels, type ClipRgb } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { createClipPacer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-pacing";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import { STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER } from "../project/project-file";
import { convertClipAdjustment } from "./clip-adjustment-convert";
import { clipColorPatchElement, coverClipArt, type ClipCoveredArt } from "./clip-art-cover";
import { applyClipBlendColors, clipBlendMode, type ClipBlendMode } from "./clip-blend-mode";
import { createClipComposite } from "./clip-composite";
import { createClipCoverage, isClipLayerShown, type ClipFrameShape } from "./clip-coverage";
import { clipHexColor, type ClipElementMeta } from "./clip-element-meta";
import { clipFillArt, clipFillPainter } from "./clip-fill-layer-convert";
import { clipEnclosingFolders, clipFolderGroup, splitClipGroupRuns } from "./clip-folder-groups";
import { clipFrameArt, clipFramePanel, clipFrameRing } from "./clip-frame-convert";
import {
  clipCoverMaskSrc,
  clipLayerImage,
  clipLayerTransforms,
  type ClipImageContext,
  type StudioClipRgbaEncoder,
} from "./clip-image-convert";
import { bundleClipInk, CLIP_BUNDLE_POINTS } from "./clip-ink-bundle";
import { clipLayerColors, clipOwnOpacity } from "./clip-layer-color";
import { createClipPictures, type StudioClipLayerMedia } from "./clip-layer-picture";
import { multiplyClipPlanes, type ClipCover, type ClipPlane } from "./clip-plane";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { clipTimelineNotes } from "./clip-timeline-convert";
import { clipArtElement, clipLinePieces, clipVectorArt, type ClipArtPiece, type ClipVectorContext } from "./clip-vector-convert";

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

/** 키프레임의 변환을 적용하지 못하는 종류. */
const UNMOVED_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["vector", "text", "fill", "frame-folder"]);

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function displayName(layer: ClipLayer): string {
  return layer.name.trim().length > 0 ? layer.name : `${layer.kind} 레이어`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("CLIP 변환이 취소됐어요.", "AbortError");
}

/** 한 페이지의 획이 이보다 많으면 묶어 가져온다. */
const SEPARATE_STROKES = 1_000;
/** 겹친 곳이 진해지면 안 되는 레이어(반투명하거나 섞는 레이어)에서 요소 하나에 넣는 점의 수. 실시간 동기화가 받는 크기 안에서 되도록 크게 둔다. */
const BLENDED_BUNDLE_POINTS = 1_000;

/** 컷 틀 폴더에서 나온 컷과, 페이지에서의 모양. */
interface ClipFrame {
  readonly panel: El;
  readonly shape: ClipFrameShape;
}

/** 이어지고 있는 클리핑 묶음. */
interface ClipRun {
  /** 기준 레이어의 순번. */
  readonly base: number;
  /** 기준 위에 쌓은 클리핑된 요소의 수. */
  readonly size: number;
}

/**
 * `.clip` 문서를 Studio 요소·그룹으로 변환한다. 레이어 배열 순서(깊이 우선,
 * 같은 폴더 안에서는 위쪽이 먼저)를 뒤집어 Studio 요소 순서(뒤쪽이 먼저)로 만든다.
 */
export async function convertClipDocumentToStudioElements(
  document: ClipDocumentImportResult,
  options: StudioClipConvertOptions,
): Promise<StudioClipConvertResult> {
  throwIfAborted(options.signal);
  const canvasWidth = document.canvas.width;
  const canvasHeight = document.canvas.height;
  const scale = canvasWidth > 0 ? Math.min(1, options.canvasWidth / canvasWidth) : 1;
  const pageWidth = Math.max(1, Math.round(canvasWidth * scale));
  const pageHeight = Math.max(1, Math.round(canvasHeight * scale));

  const skipped: StudioClipConvertSkipEntry[] = [];
  // 폴더 순번 → 그룹. 요소가 하나라도 든 폴더만 결과에 남는다.
  const folderGroups = new Map<number, LayerGroup>();
  // 컷 틀 폴더 순번 → 컷. 내용이 ID로 가리키므로 본 변환보다 먼저 모두 만든다.
  const frames = new Map<number, ClipFrame>();
  const placedFrames = new Set<number>();
  // 벡터 레이어 순번 → 옮긴 그림. 다른 레이어를 자르는 데 쓰는 레이어만 담는다.
  const arts = new Map<number, readonly ClipArtPiece[]>();
  const elements: El[] = [];
  /** Studio의 클리핑으로 이을 수 있는 묶음. 기준에서 요소가 하나만 나왔고 그 위에 클리핑된 요소만 쌓였을 때만 있다. */
  let clipRun: ClipRun | null = null;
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
  const composite = createClipComposite(document.layers);

  /** 레이어를 얹는 법. `pixels`는 레이어를 그림으로 옮길 때 화면에 보이는 화소다. */
  const blendOf = (layer: ClipLayer, pixels?: Uint8Array): ClipBlendMode =>
    clipBlendMode(composite.modeOf(layer), pixels === undefined ? undefined : { pixels, opacity: clipOwnOpacity(layer), isClipBase: coverage.isWithinBase(layer) });

  /** 레이어의 획·도형·글자에 쓸 색. 레이어 컬러와 표현색을 걸고, 얹는 법에 맞춘다. */
  const colorOf = (layer: ClipLayer): ((color: ClipRgb) => string) => {
    const colors = clipLayerColors(document.layers, layer, "drawn");
    const isInverted = blendOf(layer).colors === "inverted";
    return (color) => {
      const { r, g, b } = mapClipColor(color, colors);
      return clipHexColor(isInverted ? { r: 255 - r, g: 255 - g, b: 255 - b } : { r, g, b });
    };
  };
  const vectorContext = (layer: ClipLayer): ClipVectorContext => ({
    scale,
    offsetX: layer.placement.layerOffsetX,
    offsetY: layer.placement.layerOffsetY,
    brushStyles: document.brushStyles,
    fillStyles: document.fillStyles,
    budget,
    colorOf: colorOf(layer),
    pace,
  });

  const { mediaByLayerIndex } = options;
  const pictures = createClipPictures({ layers: document.layers, canvas: document.canvas, mediaByLayerIndex, pace });
  const coverage = createClipCoverage({
    layers: document.layers,
    canvas: document.canvas,
    scale,
    pictures,
    mediaByLayerIndex,
    artOf: (index) => arts.get(index),
    frameOf: (index) => frames.get(index)?.shape,
    pace,
  });

  /**
   * 레이어에서 나올 요소 `count`개를 Studio의 클리핑으로 자를 수 있는지. Studio는 같은 그룹에서 바로 아래로 이어진 클리핑 묶음의 맨 아래 요소 하나를
   * 기준으로 삼는다. 이렇게 자른 레이어는 기준을 가리는 폴더의 마스크와 불투명도까지 기준에서 물려받는다. `directly`면 기준 바로 위일 때만 참이다.
   */
  const canClip = (layer: ClipLayer, count: number, directly = false): boolean =>
    count === 1 && clipRun !== null && layer.clipBase === clipRun.base && (!directly || clipRun.size === 0);

  /** 레이어의 요소들을 앞에 쌓는다. */
  const place = (layer: ClipLayer, added: readonly El[]): void => {
    elements.push(...added);
    summary.converted += added.length;
    if (added[0]?.clipBelow === true) clipRun = clipRun === null ? null : { ...clipRun, size: clipRun.size + 1 };
    else if (added.length > 0) clipRun = added.length === 1 ? { base: layer.index, size: 0 } : null;
  };

  /** 클리핑의 기준은 있는데 그 모양을 몰라 자르지 못하면 알린다. */
  const noteUnknownBase = (layer: ClipLayer, kind: string): void => {
    const base = layer.clipBase === null ? undefined : document.layers[layer.clipBase];
    if (base !== undefined && coverage.isShapeUnknown(base)) skip(layer, kind, "클리핑의 기준이 된 레이어의 모양을 알 수 없어 자르지 않고 가져왔어요.");
  };

  /** 도형과 선에서 `plane`이 가린 곳을 뺀다. */
  const coverArt = (pieces: readonly ClipArtPiece[], plane: ClipPlane | null): Promise<ClipCoveredArt> | ClipCoveredArt =>
    plane === null ? { pieces, notes: [] } : coverClipArt(pieces, { grid: coverage.grid, plane }, budget.erase, pace);

  const artElements = async (pieces: ClipCoveredArt["pieces"], meta: ClipElementMeta): Promise<readonly El[]> => {
    const made: El[] = [];
    const factory = { createId: options.createId, meta };
    for (const piece of pieces) made.push(piece.kind === "patch" ? await clipColorPatchElement(piece.patch, factory, options.encodeRgba) : clipArtElement(piece, factory));
    return made;
  };

  const strokeCount = document.layers.flatMap(({ vector }) => vector?.lists ?? []).reduce((sum, { role, objects }) => (role === "stroke" ? sum + objects.length : sum), 0);
  /** 묶은 획의 수와, 묶어서 나온 요소의 수. */
  const bundled = { strokes: 0, elements: 0 };

  /** 벡터 레이어의 그림에서 `plane`이 가린 곳을 뺀다. 획이 많거나 겹친 곳이 진해지면 안 되면 획을 묶는다. `separate`는 묶기 전의 조각 수다. */
  const layArt = async (layer: ClipLayer, pieces: readonly ClipArtPiece[], plane: ClipPlane | null): Promise<ClipCoveredArt & { readonly separate: number }> => {
    const covered = await coverArt(pieces, plane);
    const separate = covered.pieces.length;
    const isBlended = composite.opacityOf(layer, clipOwnOpacity(layer)) < 1 || blendOf(layer).canvas !== undefined;
    if (!isBlended && strokeCount <= SEPARATE_STROKES) return { ...covered, separate };
    return { ...covered, pieces: await bundleClipInk(covered.pieces, isBlended ? BLENDED_BUNDLE_POINTS : CLIP_BUNDLE_POINTS, pace), separate };
  };

  /** 레이어를 가리는 모양 전부. 바깥에서 가리는 것이 없으면 null이고, 그때는 레이어 자신의 마스크만 있을 수 있다. */
  const coverOf = async (layer: ClipLayer, clipped: boolean): Promise<ClipCover | null> => {
    const outer = await coverage.surroundings(layer, clipped);
    const plane = outer === null ? null : multiplyClipPlanes(outer, await coverage.ownMask(layer));
    return plane === null ? null : { grid: coverage.grid, plane };
  };

  /** 켜진 레이어 마스크가 조금이라도 가리는지. 마스크 값을 읽지 못했으면 가린다고 본다. */
  const isHiddenByMask = (layer: ClipLayer): boolean => {
    if (layer.mask === null || !layer.mask.enabled) return false;
    const values = mediaByLayerIndex.get(layer.index)?.mask?.data ?? layer.mask.values;
    return layer.mask.defaultValue < 255 || values === null || values.some((value) => value < 255);
  };

  /**
   * 이미지가 아닌 요소들을 쌓는다. 마스크는 Studio에서 이미지 요소에만 적용되고, 클리핑은 바로 앞 요소 하나만 기준으로 삼아 요소가 여럿이면 서로를
   * 자른다. 그래서 가리는 것을 적용하지 못하면 알린다.
   */
  const placeUnmasked = async (layer: ClipLayer, kind: string, added: readonly El[]): Promise<void> => {
    if (added.length > 0) {
      const clipped = added[0]?.clipBelow === true;
      if (layer.clipBase !== null && !clipped) skip(layer, kind, "아래 레이어에 맞춰 자르는 클리핑은 이미지가 아닌 요소에 적용할 수 없어 빼고 가져왔어요.");
      if (isHiddenByMask(layer)) skip(layer, kind, "레이어 마스크는 편집 요소에 적용할 수 없어 가린 부분까지 가져왔어요.");
      if (!clipped && (await coverage.surroundings(layer, false)) !== null) skip(layer, kind, "폴더의 마스크와 클리핑은 편집 요소에 적용할 수 없어 가린 부분까지 가져왔어요.");
    }
    place(layer, added);
  };

  const groupOfFolder = (folder: ClipLayer): LayerGroup => {
    const group = folderGroups.get(folder.index) ?? clipFolderGroup(document.layers, folder, options.createId());
    folderGroups.set(folder.index, group);
    return group;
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

  const metadata = (layer: ClipLayer, clipBelow = false, blend = blendOf(layer)): ClipElementMeta => {
    const folder = layer.parentIndex === null ? undefined : document.layers[layer.parentIndex];
    if (blend.note !== null && !blendModeReported.has(layer.index)) {
      blendModeReported.add(layer.index);
      skip(layer, "합성 모드", blend.note);
    }
    const own = blend.colors === "premultiplied" ? 1 : clipOwnOpacity(layer);
    const opacity = clipBelow ? own : composite.opacityOf(layer, own);
    const meta: ClipElementMeta = {
      name: displayName(layer),
      // 폴더의 숨김은 그룹에 적는다. 요소마다 적으면 폴더를 다시 켤 때 요소를 하나하나 켜야 한다.
      hidden: isClipLayerShown(document.layers, layer) ? undefined : true,
      locked: layer.editLocked ? true : undefined,
      opacity: opacity < 1 ? opacity : undefined,
      blendMode: blend.canvas,
      groupId: folder === undefined ? undefined : groupOfFolder(folder).id,
      ...frameClip(layer),
      clipBelow: clipBelow ? true : undefined,
      alphaLocked: layer.transparencyLocked ? true : undefined,
    };
    return meta;
  };

  const images: ClipImageContext = { layers: document.layers, scale, pictures, mediaByLayerIndex, encodeRgba: options.encodeRgba };

  /** 레이어의 저장된 그림을 이미지 요소로 쌓는다. 그림이 없으면 false다. */
  const placeImage = async (layer: ClipLayer): Promise<boolean> => {
    const notes = new Set<string>();
    const clipBelow = canClip(layer, 1);
    const image = await clipLayerImage(layer, images, notes, { coverOf: async () => (clipBelow ? null : coverOf(layer, true)), blendOf: (pixels) => blendOf(layer, pixels) });
    if (image === null) return false;
    for (const note of notes) skip(layer, "이미지", note);
    if (!clipBelow) noteUnknownBase(layer, "이미지");
    const { src, maskSrc, maskEnabled, box, blend } = image;
    place(layer, [{ id: options.createId(), type: "image", src, ...box, ...metadata(layer, clipBelow, blend), maskSrc, maskEnabled } as El]);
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
      panel: clipFramePanel(outline, options.createId(), { name: displayName(layer), groupId: groupOfFolder(layer).id }),
      shape: { ring: clipFrameRing(outline), borders: clipLinePieces(borders) },
    });
  }

  /** 레이어가 든 컷 가운데 아직 놓지 않은 것을 바깥 것부터 놓는다. 그래서 컷은 폴더의 맨 뒤에 온다. */
  const placeFrames = (layer: ClipLayer): void => {
    const around = [...clipEnclosingFolders(document.layers, layer)].reverse();
    for (const { index } of layer.kind === "frame-folder" ? [...around, layer] : around) {
      const frame = frames.get(index);
      if (frame === undefined || placedFrames.has(index)) continue;
      placedFrames.add(index);
      elements.push(frame.panel);
      clipRun = null;
      summary.converted += 1;
      summary.frame += 1;
    }
  };

  // 뒤쪽 레이어부터 앞으로 쌓는다(Studio 요소 순서는 뒤쪽이 먼저).
  const ordered = [...document.layers].reverse();
  for (const layer of ordered) {
    throwIfAborted(options.signal);
    placeFrames(layer);
    if (UNMOVED_KINDS.has(layer.kind) && clipLayerTransforms(document.layers, layer).length > 0) {
      skip(layer, "타임라인", "키프레임의 이동·크기·회전은 이미지로 가져온 레이어에만 적용돼서, 이 레이어는 변환 전 자리에 놓았어요.");
    }
    if (coverage.hidingFolders.has(layer.index)) skip(layer, "폴더", "폴더의 마스크와 클리핑은 폴더에 남지 않고, 안에 든 이미지마다 마스크로 나눠 적었어요.");
    if (layer.effectiveVisible && composite.isSpread(layer)) {
      const isFolder = layer.kind === "folder" || layer.kind === "frame-folder";
      skip(layer, isFolder ? "폴더" : "클리핑", isFolder
        ? "폴더의 불투명도와 합성 모드는 안에 든 레이어마다 나눠 적용했어요. 레이어끼리 겹친 곳의 색이 원본과 다를 수 있어요."
        : "이 레이어에 클리핑한 레이어를 하나로 합치지 않고 따로 얹었어요. 이 레이어의 불투명도나 합성 모드 때문에 겹친 곳의 색이 원본과 다를 수 있어요.");
    }
    if (layer.drawColorEnabled && layer.effectiveVisible && layer.kind !== "paper") {
      const isFolder = layer.kind === "folder" || layer.kind === "frame-folder";
      skip(layer, "레이어 컬러", `레이어 컬러는 ${isFolder ? "폴더 안의 레이어" : "레이어"}에 입혀 가져왔어요. Studio에서는 끄거나 바꿀 수 없어요.`);
    }
    if (layer.outputAttribute === 1 && layer.effectiveVisible) skip(layer, "밑그림", "밑그림 레이어는 CSP에서 내보낼 때 빠지지만, Studio에서는 함께 내보내져요.");
    if (layer.kind === "folder") continue;
    if (layer.kind === "frame-folder") {
      // 폴더는 내용보다 뒤에 나오므로, 여기서 넣는 테두리는 내용 위에 온다.
      const frame = frames.get(layer.index);
      if (frame === undefined) continue;
      const meta: ClipElementMeta = { ...metadata(layer), name: `${displayName(layer)} 테두리`, groupId: groupOfFolder(layer).id };
      const borders = await coverArt(frame.shape.borders, await coverage.surroundings(layer, true));
      for (const note of borders.notes) skip(layer, "컷 틀 폴더", note);
      elements.push(...(await artElements(borders.pieces, meta)));
      clipRun = null;
      summary.converted += borders.pieces.length;
      continue;
    }
    if (layer.kind === "paper") {
      skip(layer, "용지", "용지 레이어는 캔버스 배경으로 가져오지 않았어요.");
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

    if (layer.effectsAttached) {
      skip(layer, "레이어 효과", "테두리·톤·텍스처 같은 레이어 효과는 적용하지 않고 원본 픽셀로 가져왔어요.");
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
      // Studio의 보정은 바로 아래 요소 하나에만 클리핑된다. 기준 위에 다른 요소가 쌓였으면 기준의 모양을 마스크로 적어 묶음 전체를 보정한다.
      const clipBelow = canClip(layer, 1, true);
      const masked = layer.clipBase !== null && !clipBelow;
      const plane = multiplyClipPlanes(masked ? await coverage.surroundings(layer, true) : null, await coverage.ownMask(layer));
      if (masked) noteUnknownBase(layer, "색조 보정");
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
        ...metadata(layer, clipBelow),
        // 보정의 마스크는 페이지 전체에 펼쳐진다.
        maskSrc: plane === null ? undefined : await clipCoverMaskSrc({ x: 0, y: 0, width: canvasWidth, height: canvasHeight }, [], { grid: coverage.grid, plane }, options.encodeRgba),
      } as El]);
      summary.adjustment += 1;
      continue;
    }

    if (layer.kind === "fill") {
      const painter = clipFillPainter(layer);
      if (painter === null) {
        skip(layer, "채움", "채움 설정을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      recolorClipPixels(painter.colors, clipLayerColors(document.layers, layer, "drawn"));
      const blend = blendOf(layer, painter.colors);
      applyClipBlendColors({ pixels: painter.colors, opacity: clipOwnOpacity(layer) }, blend.colors);
      const clipBelow = canClip(layer, 1);
      const plane = multiplyClipPlanes(clipBelow ? null : await coverage.surroundings(layer, true), await coverage.ownMask(layer));
      const { fields, note } = await clipFillArt(painter, { grid: coverage.grid, plane, scale, page: { width: pageWidth, height: pageHeight }, encodeRgba: options.encodeRgba });
      if (note !== null) skip(layer, "채움", note);
      if (!clipBelow) noteUnknownBase(layer, "채움");
      place(layer, [{ id: options.createId(), ...fields, ...metadata(layer, clipBelow, blend) } as El]);
      summary.fill += 1;
      continue;
    }

    if (layer.kind === "text") {
      const groups = layer.text?.groups ?? [];
      if (groups.length === 0) {
        skip(layer, "텍스트", (await placeImage(layer)) ? "글자 내용을 읽지 못해 그린 글자 이미지로 가져왔어요." : "글자 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      const meta = metadata(layer, canClip(layer, groups.filter(({ text }) => text.trim().length > 0).length));
      const added: El[] = [];
      let colorNoted = false;
      for (const group of groups) {
        const text = group.text.trim();
        if (text.length === 0) continue;
        const fontSizePx = group.fontSizePt === null
          ? 24
          : Math.max(6, Math.round((group.fontSizePt * document.canvas.resolution) / 72));
        let x = 0;
        let y = 0;
        let w = pageWidth;
        if (group.imageOrigin !== null && group.size !== null) {
          x = Math.round(group.imageOrigin.x * scale);
          y = Math.round(group.imageOrigin.y * scale);
          w = Math.max(1, Math.round(group.size.width * scale));
        } else if (group.bounds !== null) {
          // 말풍선 안 묶음의 bounds는 말풍선 중심 기준 상대 좌표라 레이어 오프셋을
          // 더하지 않는다. 말풍선이 없으면 레이어 오프셋을 더한다.
          const originX = group.balloonIndex !== null && group.balloonIndex > 0
            ? 0
            : layer.placement.layerOffsetX;
          const originY = group.balloonIndex !== null && group.balloonIndex > 0
            ? 0
            : layer.placement.layerOffsetY;
          x = Math.round((originX + group.bounds.left) * scale);
          y = Math.round((originY + group.bounds.top) * scale);
          w = Math.max(1, Math.round((group.bounds.right - group.bounds.left + 1) * scale));
        }
        const layout = group.layout;
        const rotation = layout === null ? 0 : Math.round(layout.rotationDegrees);
        const skewX = layout === null ? undefined : clampInt(Math.round(layout.skewXDegrees), -60, 60);
        const skewY = layout === null ? undefined : clampInt(Math.round(layout.skewYDegrees), -60, 60);
        added.push({
          id: options.createId(),
          type: "text",
          text,
          x,
          y,
          width: w,
          fontSize: fontSizePx,
          fill: colorOf(layer)({ r: 0, g: 0, b: 0 }),
          rotation,
          ...(group.fontName !== null ? { font: group.fontName } : {}),
          ...(layout?.vertical === true ? { vertical: true } : {}),
          ...(skewX !== undefined && skewX !== 0 ? { skewX } : {}),
          ...(skewY !== undefined && skewY !== 0 ? { skewY } : {}),
          ...meta,
        } as El);
        if (group.fontName === null) {
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글꼴 정보가 없어 기본 글꼴로 가져왔어요." });
          summary.skipped += 1;
        }
        if (!colorNoted) {
          colorNoted = true;
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글자 색은 원본에서 읽지 못해 검정으로 가져왔어요." });
          summary.skipped += 1;
        }
        if (layout !== null && (layout.flipHorizontal || layout.flipVertical)) {
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글자의 뒤집기는 가져오지 않았어요." });
          summary.skipped += 1;
        }
        if (layout !== null && (Math.abs(layout.skewXDegrees) > 60 || Math.abs(layout.skewYDegrees) > 60)) {
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글자 기울기가 Studio 범위(±60°)를 넘어 60°로 맞췄어요." });
          summary.skipped += 1;
        }
        if (group.textTruncated) {
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글자가 한도를 넘어 잘렸어요." });
          summary.skipped += 1;
        }
        summary.text += 1;
      }
      await placeUnmasked(layer, "텍스트", added);
      continue;
    }

    if (layer.kind === "vector") {
      const lists = layer.vector?.lists ?? [];
      if (lists.length === 0) {
        skip(layer, "벡터", (await placeImage(layer)) ? "벡터 내용을 읽지 못해 그린 이미지로 가져왔어요." : "벡터 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      if (layer.vector?.listsTruncated === true) skip(layer, "벡터", "벡터 목록이 한도를 넘어 일부가 빠졌을 수 있어요.");
      if (lists.some((list) => list.truncated)) skip(layer, "벡터", "벡터 목록이 잘려 일부 획이 빠졌을 수 있어요.");
      const art = await clipVectorArt(lists, vectorContext(layer));
      if (coverage.isWithinBase(layer)) arts.set(layer.index, art.pieces);
      const mask = art.pieces.length === 0 ? null : await coverage.ownMask(layer);
      let covered = await layArt(layer, art.pieces, mask);
      const clipBelow = canClip(layer, covered.pieces.length);
      const outer = clipBelow || art.pieces.length === 0 ? null : await coverage.surroundings(layer, true);
      if (outer !== null) covered = await layArt(layer, art.pieces, multiplyClipPlanes(outer, mask));
      for (const note of [...art.notes, ...covered.notes]) skip(layer, "벡터", note);
      if (!clipBelow && art.pieces.length > 0) noteUnknownBase(layer, "벡터");
      place(layer, await artElements(covered.pieces, metadata(layer, clipBelow)));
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

  if (elements.length > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER) {
    skipped.push({ layerName: "문서", kind: "요소 수", reason: `가져온 요소가 ${elements.length.toLocaleString("ko-KR")}개라 프로젝트를 저장할 수 없어요. 한 페이지에 ${STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER.toLocaleString("ko-KR")}개까지 저장되니 요소를 줄여 주세요.` });
    summary.skipped += 1;
  }

  return {
    ...splitClipGroupRuns(elements, new Map([...folderGroups.values()].map((group) => [group.id, group])), options.createId),
    skipped,
    summary,
  };
}
