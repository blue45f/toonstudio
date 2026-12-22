/**
 * `.clip` 문서를 Studio 편집 가능 요소로 변환한다.
 *
 * `packages/studio-format-gateway`의 청크형 SQLite 코덱이 읽은
 * `ClipDocumentImportResult`를 받아 Studio `El`·`LayerGroup`으로 바꾼다.
 * PSD·ORA 가져오기(`studio-psd-import-types.ts`, `studio-archive-import-apply.ts`)와
 * 같은 약속을 따른다.
 * - 래스터는 이미지 요소(데이터 URL PNG), 폴더는 그룹, 벡터는 선 요소,
 *   텍스트는 텍스트 요소, 색조 보정은 조정 요소로 바꾼다. 컷 틀 폴더는 내용을
 *   자르는 컷과 그 위의 테두리 선도 만든다.
 * - 변환할 수 없는 요소는 버리지 않고 `skipped`에 남겨 손실 보고에 쓴다.
 *   (원본 유지: 래스터가 있으면 렌더 캐시 이미지로 남기고, 없으면 건너뜀으로 기록한다.)
 * - 합성 모드는 ORA와 같은 규칙으로 캔버스 합성 모드에 맞춘다. 맞지 않는 모드는
 *   `source-over`로 바꾸고 건너뜀으로 기록한다.
 * - 순수 변환기: PNG 인코딩만 `encodeRgba`로 주입받는다(테스트에서 스텁으로 바꾼다).
 */
import type {
  ClipDocumentImportResult,
  ClipExtent,
  ClipLayer,
  ClipLayerGradient,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { createClipPacer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-pacing";
import type { El } from "../studio-element-model";
import type { StudioGradientSpec } from "./gradient-engine";
import type { LayerGroup } from "../layer/layers";
import { convertClipAdjustment } from "./clip-adjustment-convert";
import { clipHexColor, type ClipElementMeta } from "./clip-element-meta";
import { clipEnclosingFolders, clipFolderGroup, splitClipGroupRuns } from "./clip-folder-groups";
import { clipFrameArt, clipFramePanel, type ClipFrameArt } from "./clip-frame-convert";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { clipTimelineNotes } from "./clip-timeline-convert";
import { clipInkElement, convertClipVectorLists, type ClipVectorContext } from "./clip-vector-convert";

/** 변환기가 받는 레이어 하나의 픽셀·마스크 원본(가져오기 싱크가 모은 값). */
export interface StudioClipLayerMedia {
  /** RGBA8(직선 알파, 가로 우선). `extent` 사각형만큼이다. */
  readonly pixels?: { readonly extent: ClipExtent; readonly data: Uint8Array };
  /** 마스크 값(픽셀당 1바이트). `extent` 사각형만큼이다. */
  readonly mask?: { readonly extent: ClipExtent; readonly data: Uint8Array };
}

/** RGBA 버퍼를 데이터 URL PNG로 인코딩한다(주입 지점). */
export type StudioClipRgbaEncoder = (
  rgba: Uint8Array,
  width: number,
  height: number,
) => Promise<string>;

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

/** CSP 합성 모드 id → 캔버스 합성 모드. ORA와 같은 규칙이다. */
const CLIP_BLEND_MODES: Readonly<Record<string, string>> = {
  multiply: "multiply",
  screen: "screen",
  overlay: "overlay",
  darken: "darken",
  lighten: "lighten",
  "color-dodge": "color-dodge",
  "color-burn": "color-burn",
  "hard-light": "hard-light",
  "soft-light": "soft-light",
  difference: "difference",
  exclusion: "exclusion",
  hue: "hue",
  saturation: "saturation",
  color: "color",
  luminosity: "luminosity",
  add: "lighter",
  "glow-add": "lighter",
};

/** 캔버스 합성 모드가 없어 근사로 바꾸는 CSP 합성 모드. */
const CLIP_BLEND_APPROXIMATIONS: Readonly<Record<string, string>> = {
  "glow-dodge": "발광 닷지",
  "linear-burn": "리니어 번",
  "vivid-light": "비비드 라이트",
  "linear-light": "리니어 라이트",
  "pin-light": "핀 라이트",
  "hard-mix": "하드 믹스",
  divide: "나누기",
  subtract: "빼기",
  "darker-color": "어두운 색",
  "lighter-color": "밝은 색",
};

function clampInt(value: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, value)));
}

function displayName(layer: ClipLayer): string {
  return layer.name.trim().length > 0 ? layer.name : `${layer.kind} 레이어`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("CLIP 변환이 취소됐어요.", "AbortError");
}

/** 마스크 값을 레이어 크기 RGBA(흰색 + 알파)로 합성한다. 마스크 바깥은 기본값으로 채운다. */
export function composeClipLayerMaskRgba(
  layer: ClipLayer,
  mask: { readonly extent: ClipExtent; readonly data: Uint8Array },
): { readonly data: Uint8Array; readonly width: number; readonly height: number } | null {
  const extent = layer.extent;
  if (extent === null || extent.width <= 0 || extent.height <= 0) return null;
  const data = new Uint8Array(extent.width * extent.height * 4);
  // 기본값으로 채운다(마스크가 덮지 않는 곳).
  for (let index = 0; index < extent.width * extent.height; index += 1) {
    data[index * 4] = 255;
    data[index * 4 + 1] = 255;
    data[index * 4 + 2] = 255;
    data[index * 4 + 3] = layer.mask?.defaultValue ?? 255;
  }
  const offsetX = mask.extent.x - extent.x;
  const offsetY = mask.extent.y - extent.y;
  for (let y = 0; y < mask.extent.height; y += 1) {
    const targetY = y + offsetY;
    if (targetY < 0 || targetY >= extent.height) continue;
    for (let x = 0; x < mask.extent.width; x += 1) {
      const targetX = x + offsetX;
      if (targetX < 0 || targetX >= extent.width) continue;
      const sourceIndex = y * mask.extent.width + x;
      const targetIndex = targetY * extent.width + targetX;
      data[targetIndex * 4 + 3] = mask.data[sourceIndex] ?? 255;
    }
  }
  return { data, width: extent.width, height: extent.height };
}

/** 레벨·커브 기록 0번 마스터, 1·2·3번 빨강·초록·파랑(R1 확정, 설계 문서 3.10절). */
function clipGradientToStudioSpec(
  gradient: ClipLayerGradient,
): { readonly spec: StudioGradientSpec; readonly notes: readonly string[] } | null {
  if (gradient.stops === null || gradient.stops.length === 0) return null;
  const shape = gradient.shape;
  let angleDeg = 180;
  if (shape !== null && shape.kind === "linear") {
    const dx = shape.end.x - shape.start.x;
    const dy = shape.end.y - shape.start.y;
    if (dx !== 0 || dy !== 0) {
      // CSS 각도 규약: 0°=위쪽, 90°=오른쪽, 시계방향.
      angleDeg = (Math.round((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
    }
  }
  const stops = gradient.stops
    .map((stop) => ({ offset: Math.round(stop.position * 100) / 100, color: clipHexColor(stop.color) }))
    .sort((left, right) => left.offset - right.offset);
  const spec: StudioGradientSpec = {
    type: shape?.kind === "circle" ? "radial" : "linear",
    angleDeg,
    stops: stops.length >= 2 ? stops : [
      { offset: 0, color: stops[0]?.color ?? "#000000" },
      { offset: 1, color: stops[0]?.color ?? "#ffffff" },
    ],
  };
  return { spec, notes: ["채움 그라데이션의 보간 곡선은 Studio 근사로 적용돼요."] };
}

/** 컷 틀 폴더에서 나온 컷과 테두리. */
interface ClipFrame {
  readonly panel: El;
  readonly borders: ClipFrameArt["borders"];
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
  const elements: El[] = [];
  // `metadata()`는 한 레이어에서 여러 번 불릴 수 있어(픽셀 폴백 등) 합성 모드
  // 건너뜀을 레이어당 한 번만 기록한다.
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
  const vectorContext = (layer: ClipLayer): ClipVectorContext => ({
    scale,
    offsetX: layer.placement.layerOffsetX,
    offsetY: layer.placement.layerOffsetY,
    brushStyles: document.brushStyles,
    fillStyles: document.fillStyles,
    budget,
    pace,
  });

  /** 켜진 레이어 마스크가 조금이라도 가리는지. 마스크 값을 읽지 못했으면 가린다고 본다. */
  const isHiddenByMask = (layer: ClipLayer): boolean => {
    if (layer.mask === null || !layer.mask.enabled) return false;
    const values = options.mediaByLayerIndex.get(layer.index)?.mask?.data ?? layer.mask.values;
    return layer.mask.defaultValue < 255 || values === null || values.some((value) => value < 255);
  };

  /**
   * 레이어 하나에서 나온 편집 요소들을 넣는다. 레이어 마스크는 Studio에서 이미지 요소에만 적용되고, 클리핑은 바로 앞 요소 하나만 기준으로 삼아 요소가
   * 여럿이면 서로를 자른다. 그래서 마스크는 붙이지 않고, 여럿일 때는 클리핑도 뺀다.
   */
  const pushLayerElements = (layer: ClipLayer, kind: string, added: readonly El[]): void => {
    const unclip = layer.clipToBelow && added.length > 1;
    if (unclip) skip(layer, kind, "아래 레이어에 맞춰 자르는 클리핑은 요소가 여러 개인 레이어에 적용할 수 없어 빼고 가져왔어요.");
    if (added.length > 0 && isHiddenByMask(layer)) skip(layer, kind, "레이어 마스크는 편집 요소에 적용할 수 없어 가린 부분까지 가져왔어요.");
    elements.push(...(unclip ? added.map((element): El => ({ ...element, clipBelow: undefined })) : added));
    summary.converted += added.length;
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

  const metadata = (layer: ClipLayer, maskSrc?: string): ClipElementMeta => {
    const folder = layer.parentIndex === null ? undefined : document.layers[layer.parentIndex];
    let blendMode: string | undefined;
    if (!layer.passThrough && layer.compositeMode !== null && layer.compositeMode !== "normal") {
      const mapped = CLIP_BLEND_MODES[layer.compositeMode];
      if (mapped !== undefined) {
        blendMode = mapped;
      } else if (!blendModeReported.has(layer.index)) {
        blendModeReported.add(layer.index);
        const label = CLIP_BLEND_APPROXIMATIONS[layer.compositeMode] ?? layer.compositeMode;
        skip(layer, "합성 모드", `합성 모드(${label})는 Studio에 없어 일반 합성으로 가져왔어요.`);
      }
    }
    const meta: ClipElementMeta = {
      name: displayName(layer),
      // 폴더의 숨김은 그룹에 적는다. 요소마다 적으면 폴더를 다시 켤 때 요소를 하나하나 켜야 한다.
      hidden: !layer.visible || layer.timelineHidden ? true : undefined,
      locked: layer.editLocked ? true : undefined,
      opacity: layer.opacity < 1 ? layer.opacity : undefined,
      blendMode,
      groupId: folder === undefined ? undefined : groupOfFolder(folder).id,
      ...frameClip(layer),
      clipBelow: layer.clipToBelow ? true : undefined,
      alphaLocked: layer.transparencyLocked ? true : undefined,
      maskSrc,
      maskEnabled: layer.mask !== null && !layer.mask.enabled ? false : undefined,
    };
    return meta;
  };

  const maskSrcForLayer = async (layer: ClipLayer): Promise<string | undefined> => {
    if (layer.mask === null) return undefined;
    const media = options.mediaByLayerIndex.get(layer.index);
    const maskMedia = media?.mask;
    if (maskMedia === undefined) {
      if (layer.mask.values !== null) {
        const composed = composeClipLayerMaskRgba(layer, { extent: layer.mask.extent, data: layer.mask.values });
        if (composed !== null) return options.encodeRgba(composed.data, composed.width, composed.height);
      }
      return undefined;
    }
    const composed = composeClipLayerMaskRgba(layer, maskMedia);
    if (composed === null) return undefined;
    return options.encodeRgba(composed.data, composed.width, composed.height);
  };

  const pixelSrcForLayer = async (layer: ClipLayer): Promise<string | undefined> => {
    const media = options.mediaByLayerIndex.get(layer.index);
    const pixelMedia = media?.pixels;
    if (pixelMedia !== undefined) {
      return options.encodeRgba(pixelMedia.data, pixelMedia.extent.width, pixelMedia.extent.height);
    }
    if (layer.pixels !== null && layer.extent !== null) {
      return options.encodeRgba(layer.pixels, layer.extent.width, layer.extent.height);
    }
    return undefined;
  };

  const imageElementForLayer = async (layer: ClipLayer): Promise<El | null> => {
    const src = await pixelSrcForLayer(layer);
    if (src === undefined || layer.extent === null) return null;
    const maskSrc = await maskSrcForLayer(layer);
    return {
      id: options.createId(),
      type: "image",
      src,
      x: Math.round(layer.extent.x * scale),
      y: Math.round(layer.extent.y * scale),
      width: Math.max(1, Math.round(layer.extent.width * scale)),
      height: Math.max(1, Math.round(layer.extent.height * scale)),
      rotation: 0,
      ...metadata(layer, maskSrc),
    } as El;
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
    frames.set(layer.index, { panel: clipFramePanel(outline, options.createId(), { name: displayName(layer), groupId: groupOfFolder(layer).id }), borders });
  }

  /** 레이어가 든 컷 가운데 아직 놓지 않은 것을 바깥 것부터 놓는다. 그래서 컷은 폴더의 맨 뒤에 온다. */
  const placeFrames = (layer: ClipLayer): void => {
    const around = [...clipEnclosingFolders(document.layers, layer)].reverse();
    for (const { index } of layer.kind === "frame-folder" ? [...around, layer] : around) {
      const frame = frames.get(index);
      if (frame === undefined || placedFrames.has(index)) continue;
      placedFrames.add(index);
      elements.push(frame.panel);
      summary.converted += 1;
      summary.frame += 1;
    }
  };

  // 뒤쪽 레이어부터 앞으로 쌓는다(Studio 요소 순서는 뒤쪽이 먼저).
  const ordered = [...document.layers].reverse();
  for (const layer of ordered) {
    throwIfAborted(options.signal);
    placeFrames(layer);
    if (layer.kind === "folder") continue;
    if (layer.kind === "frame-folder") {
      // 폴더는 내용보다 뒤에 나오므로, 여기서 넣는 테두리는 내용 위에 온다.
      const frame = frames.get(layer.index);
      if (frame === undefined) continue;
      const meta: ClipElementMeta = { ...metadata(layer), name: `${displayName(layer)} 테두리`, groupId: groupOfFolder(layer).id };
      for (const { ink, color, density } of frame.borders) elements.push(clipInkElement(ink, color, density, { createId: options.createId, meta }));
      summary.converted += frame.borders.length;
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
    if (layer.kind === "other") {
      const element = await imageElementForLayer(layer);
      if (element !== null) {
        elements.push(element);
        summary.converted += 1;
        summary.raster += 1;
        continue;
      }
      skip(layer, "알 수 없는 레이어", "종류를 알 수 없는 레이어라 가져오지 않았어요.");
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
      elements.push({
        id: options.createId(),
        type: "adjustment",
        x: 0,
        y: 0,
        width: pageWidth,
        height: pageHeight,
        rotation: 0,
        adjustment: converted.adjustment.kind,
        parameters: converted.adjustment.parameters,
        clipToBelow: layer.clipToBelow,
        ...metadata(layer),
      } as El);
      summary.converted += 1;
      summary.adjustment += 1;
      continue;
    }

    if (layer.kind === "fill") {
      const maskSrc = await maskSrcForLayer(layer);
      const meta = metadata(layer, maskSrc);
      if (layer.gradient?.solidFill !== undefined && layer.gradient?.solidFill !== null) {
        const color = clipHexColor(layer.gradient.solidFill);
        elements.push({
          id: options.createId(),
          type: "draw",
          points: [0, 0, pageWidth, 0, pageWidth, pageHeight, 0, pageHeight, 0, 0],
          stroke: color,
          strokeWidth: 1,
          fill: color,
          ...meta,
        } as El);
        summary.converted += 1;
        summary.fill += 1;
        continue;
      }
      const gradient = layer.gradient === null ? null : clipGradientToStudioSpec(layer.gradient);
      if (gradient !== null) {
        elements.push({
          id: options.createId(),
          type: "draw",
          points: [0, 0, pageWidth, 0, pageWidth, pageHeight, 0, pageHeight, 0, 0],
          stroke: gradient.spec.stops[0]?.color ?? "#000000",
          strokeWidth: 1,
          fill: gradient.spec.stops[0]?.color ?? "#000000",
          gradient: gradient.spec,
          ...meta,
        } as El);
        for (const note of gradient.notes) {
          skipped.push({ layerName: displayName(layer), kind: "채움", reason: note });
          summary.skipped += 1;
        }
        summary.converted += 1;
        summary.fill += 1;
        continue;
      }
      skip(layer, "채움", "채움 설정을 읽지 못해 가져오지 않았어요.");
      continue;
    }

    if (layer.kind === "text") {
      const maskSrc = await maskSrcForLayer(layer);
      const meta = metadata(layer, maskSrc);
      const groups = layer.text?.groups ?? [];
      if (groups.length === 0) {
        const element = await imageElementForLayer(layer);
        if (element !== null) {
          elements.push(element);
          skipped.push({ layerName: displayName(layer), kind: "텍스트", reason: "글자 내용을 읽지 못해 그린 글자 이미지로 가져왔어요." });
          summary.skipped += 1;
          summary.converted += 1;
          summary.raster += 1;
          continue;
        }
        skip(layer, "텍스트", "글자 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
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
        elements.push({
          id: options.createId(),
          type: "text",
          text,
          x,
          y,
          width: w,
          fontSize: fontSizePx,
          fill: "#000000",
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
        summary.converted += 1;
        summary.text += 1;
      }
      continue;
    }

    if (layer.kind === "vector") {
      const lists = layer.vector?.lists ?? [];
      if (lists.length === 0) {
        const element = await imageElementForLayer(layer);
        if (element !== null) {
          elements.push(element);
          skip(layer, "벡터", "벡터 내용을 읽지 못해 그린 이미지로 가져왔어요.");
          summary.converted += 1;
          summary.raster += 1;
          continue;
        }
        skip(layer, "벡터", "벡터 내용을 읽지 못해 가져오지 않았어요.");
        continue;
      }
      if (layer.vector?.listsTruncated === true) skip(layer, "벡터", "벡터 목록이 한도를 넘어 일부가 빠졌을 수 있어요.");
      if (lists.some((list) => list.truncated)) skip(layer, "벡터", "벡터 목록이 잘려 일부 획이 빠졌을 수 있어요.");
      const converted = await convertClipVectorLists(lists, vectorContext(layer), { createId: options.createId, meta: metadata(layer) });
      for (const note of converted.notes) skip(layer, "벡터", note);
      pushLayerElements(layer, "벡터", converted.elements);
      summary.vector += converted.elements.length;
      continue;
    }

    // raster / model3d / image-material / keyframe: 저장된 픽셀을 이미지로 가져온다.
    const element = await imageElementForLayer(layer);
    if (element !== null) {
      elements.push(element);
      if (layer.kind === "model3d" || layer.kind === "image-material") {
        skipped.push({ layerName: displayName(layer), kind: "3D·소재", reason: "3D 모델·이미지 소재는 편집 객체가 아니라 그린 이미지로 가져왔어요." });
        summary.skipped += 1;
      }
      if (layer.kind === "keyframe") {
        skipped.push({ layerName: displayName(layer), kind: "타임라인", reason: "애니메이션 키프레임은 가져오지 않고 해당 순간의 그린 이미지로 가져왔어요." });
        summary.skipped += 1;
      }
      if (layer.expressionColor !== null && layer.expressionColor.mode !== "color") {
        skipped.push({ layerName: displayName(layer), kind: "표현색", reason: "그레이·모노크롬 표현색은 회색 이미지로 가져왔어요." });
        summary.skipped += 1;
      }
      summary.converted += 1;
      summary.raster += 1;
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

  return {
    ...splitClipGroupRuns(elements, new Map([...folderGroups.values()].map((group) => [group.id, group])), options.createId),
    skipped,
    summary,
  };
}
