/** `.clip` 변환기 시험들이 함께 쓰는 문서·레이어·벡터 객체 픽스처. */
import { STUDIO_COMPOSITE_PATH_MAX_DEPTH, type StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import type { ClipBrushPictures, ClipBrushTipImage } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import {
  CLIP_BRUSH_EFFECTOR_COLUMNS,
  CLIP_BRUSH_EFFECTOR_FLAG,
  CLIP_BRUSH_INTEGER_DEFAULTS,
  CLIP_BRUSH_VALUE_DEFAULTS,
  type ClipBrushEffector,
  type ClipBrushEffectorColumn,
  type ClipBrushIntegerColumn,
  type ClipBrushStyle,
  type ClipBrushValueColumn,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import {
  CLIP_VECTOR_OBJECT_FLAG,
  CLIP_VECTOR_POINT_VALUE,
  type ClipDocumentImportResult,
  type ClipFillStyle,
  type ClipLayer,
  type ClipLayerEffects,
  type ClipLayerKind,
  type ClipVectorList,
  type ClipVectorObject,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipLayerMaterial } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-material";
import type { ClipTextFormat, ClipTextGroup, ClipTextLayout, ClipTextSpans } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-types";
import type { El } from "../studio-element-model";
import type { StudioClipConvertResult } from "./clip-convert";

const CANVAS = {
  id: 1,
  unit: "px" as const,
  unitCode: 0,
  widthValue: 1000,
  heightValue: 800,
  resolution: 72,
  width: 1000,
  height: 800,
  sizeSource: "pixel-unit" as const,
  rootFolderId: 1,
  defaultColorType: 0,
  channelBytes: 1,
};

export function clipLayer(partial: Partial<ClipLayer> & { readonly index: number; readonly kind: ClipLayerKind }): ClipLayer {
  return {
    id: partial.index + 1,
    parentIndex: null,
    depth: 0,
    layerType: 0,
    name: `레이어 ${partial.index + 1}`,
    uuid: null,
    visible: true,
    effectiveVisible: true,
    visibilityRaw: 1,
    editLocked: false,
    transparencyLocked: false,
    positionLocked: false,
    imageLocked: false,
    lockRaw: 0,
    clipToBelow: false,
    clipBase: null,
    outputAttribute: 0,
    folderFlags: 0,
    folderCollapsed: false,
    fillReference: false,
    opacity: 1,
    opacityRaw: 256,
    compositeRaw: 0,
    compositeMode: "normal",
    passThrough: false,
    placement: {
      layerOffsetX: 0,
      layerOffsetY: 0,
      renderOffsetX: 0,
      renderOffsetY: 0,
      maskOffsetX: 0,
      maskOffsetY: 0,
      maskRenderOffsetX: 0,
      maskRenderOffsetY: 0,
      drawToRenderOffscreenType: null,
    },
    drawColor: null,
    drawColorEnabled: false,
    drawSubColor: null,
    previewColor: null,
    expressionColor: null,
    extent: null,
    colorMode: null,
    initialPixel: null,
    pixels: null,
    storedBlocks: null,
    mask: null,
    text: null,
    vector: null,
    effectsAttached: false,
    masksBeforeEffects: false,
    effects: null,
    adjustment: null,
    gradient: null,
    material: null,
    timeline: null,
    timelineHidden: false,
    transform: null,
    maskTransform: null,
    ...partial,
  };
}

/** 더 겹칠 수 없는 만큼 겹친 합성 폴더에 하나씩 깔아 두는 그림의 이름. */
export const CLIP_DEEP_GROUND = "바닥";

/**
 * 한 그룹에 적을 수 있는 만큼 겹친 합성 폴더의 맨 안쪽에 `layers`를 넣는다. 거기에 든 폴더와 레이어는 한 장으로 더 합칠 수 없다. 폴더는 저마다 불투명도가 있고,
 * 맨 아래에 그림이 하나 깔려 있다.
 */
export function clipWithinDeepFolders(layers: readonly ClipLayer[]): readonly ClipLayer[] {
  const depth = STUDIO_COMPOSITE_PATH_MAX_DEPTH;
  const folders = Array.from({ length: depth }, (_value, index) => clipLayer({ index, kind: "folder", parentIndex: index === 0 ? null : index - 1, opacity: 0.5 }));
  const inside = layers.map((layer) => ({
    ...layer,
    index: layer.index + depth,
    parentIndex: layer.parentIndex === null ? depth - 1 : layer.parentIndex + depth,
    clipBase: layer.clipBase === null ? null : layer.clipBase + depth,
  }));
  const grounds = folders.map((_folder, step) =>
    clipLayer({ index: depth + layers.length + step, kind: "raster", name: CLIP_DEEP_GROUND, parentIndex: depth - 1 - step, extent: { x: 0, y: 0, width: 1, height: 1 }, pixels: Uint8Array.of(0, 0, 0, 255), storedBlocks: 1 }));
  return [...folders, ...inside, ...grounds];
}

/** 요소가 든 그룹의 합성 폴더. 바깥부터 오고, ID는 뺀다. */
export function clipCompositePathOf({ groups }: Pick<StudioClipConvertResult, "groups">, element: El | undefined): readonly Omit<StudioCompositeFolder, "id">[] {
  const path = element === undefined ? undefined : groups.find(({ id }) => id === element.groupId)?.compositePath;
  return (path ?? []).map(({ blendMode, opacity, clipBelow }) => ({
    ...(blendMode === undefined ? {} : { blendMode }),
    ...(opacity === undefined ? {} : { opacity }),
    ...(clipBelow === undefined ? {} : { clipBelow }),
  }));
}

export function clipDocument(layers: readonly ClipLayer[], styles: Partial<Pick<ClipDocumentImportResult, "brushStyles" | "brushPictures" | "fillStyles">> = {}): ClipDocumentImportResult {
  return {
    format: "clip-document",
    specProfile: "clip-secondary-spec",
    canvas: CANVAS,
    timeline: null,
    layers,
    previewPng: null,
    warnings: [],
    unsupported: [],
    diagnosticCounts: { warnings: {}, unsupported: {} },
    source: { byteLength: 1234, sha256: "00".repeat(32) },
    brushStyles: null,
    brushPictures: null,
    fillStyles: null,
    rulers: null,
    printFrames: null,
    ...styles,
  };
}

export const stubEncoder = async (rgba: Uint8Array, width: number, height: number): Promise<string> =>
  `data:image/png;base64,STUB-${width}x${height}-${rgba.length}`;

/** 획을 옮기는 문맥에서, 끝 모양 그림도 레이어의 색도 없는 칸들. */
export const CLIP_PLAIN_PAINT = { brushPictures: null, isAliased: false, isCoverageOnly: false, recolor: () => {} } as const;

/** 부를 때마다 `id-1`, `id-2`, …를 준다. */
export function clipIds(): () => string {
  let next = 0;
  return () => `id-${(next += 1)}`;
}

/** 벡터 점 하나. 적지 않은 칸은 효과가 없는 값이다. */
export interface ClipPointSpec {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly flags?: number;
  /** 폭 배율. */
  readonly width?: number;
}

type ObjectOverrides = Partial<Omit<ClipVectorObject, "points" | "kind">>;

function vectorObject(kind: ClipVectorObject["kind"], points: readonly ClipPointSpec[], overrides: ObjectOverrides): ClipVectorObject {
  const { stride, width, opacity, fade } = CLIP_VECTOR_POINT_VALUE;
  const values = new Float32Array(points.length * stride);
  points.forEach((point, index) => {
    values[index * stride + width] = point.width ?? 1;
    values[index * stride + opacity] = 1;
    values[index * stride + fade] = 1;
  });
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    kind,
    headerSize: 88,
    commonSize: 72,
    pointSize: 88,
    commonPointSize: 88,
    flags: 0,
    curve: "polyline",
    closed: false,
    bounds: { left: Math.floor(Math.min(...xs)), top: Math.floor(Math.min(...ys)), right: Math.ceil(Math.max(...xs)) + 1, bottom: Math.ceil(Math.max(...ys)) + 1 },
    mainColor: { r: 0, g: 0, b: 0 },
    subColor: { r: 255, g: 255, b: 255 },
    opacity: 1,
    redraw: null,
    brushStyleId: null,
    brushSize: null,
    fillStyleId: null,
    lineSize: null,
    balloonFlags: null,
    seed: 0,
    ...overrides,
    points: {
      count: points.length,
      x: Float64Array.from(xs),
      y: Float64Array.from(ys),
      flags: Uint32Array.from(points, ({ flags }) => flags ?? 0),
      pressure: Float32Array.from(points, ({ pressure }) => pressure ?? 1),
      controls: null,
      details: { values, segmentBounds: new Int32Array(points.length * 4), randomState: new Uint32Array(points.length), tipCounter: new Int32Array(points.length) },
    },
  };
}

/** 획. `brushSize`는 반지름이다. */
export const clipStroke = (points: readonly ClipPointSpec[], brushSize = 5, overrides: ObjectOverrides = {}): ClipVectorObject =>
  vectorObject("stroke", points, { brushStyleId: 1, brushSize, ...overrides });

/** 닫힌 채움 객체. */
export const clipFill = (points: readonly ClipPointSpec[], overrides: ObjectOverrides = {}): ClipVectorObject =>
  vectorObject("fill", points, { closed: true, flags: CLIP_VECTOR_OBJECT_FLAG.closed, fillStyleId: 1, ...overrides });

/** 닫힌 말풍선. 테두리는 주 색, 안쪽은 보조 색이고 `lineSize`는 반지름이다. */
export const clipBalloon = (points: readonly ClipPointSpec[], balloonFlags: number, overrides: ObjectOverrides = {}): ClipVectorObject =>
  vectorObject("balloon", points, {
    closed: true,
    flags: CLIP_VECTOR_OBJECT_FLAG.closed | CLIP_VECTOR_OBJECT_FLAG.balloon,
    brushStyleId: 1,
    fillStyleId: 1,
    lineSize: 2,
    balloonFlags,
    ...overrides,
  });

/** 왼쪽 위 (left, top)에서 시계 방향으로 도는 사각형의 네 점. */
export const clipBox = (left: number, top: number, right: number, bottom: number): readonly ClipPointSpec[] => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
];

export const clipVectorList = (role: ClipVectorList["role"], objects: readonly ClipVectorObject[]): ClipVectorList => ({
  id: 1,
  role,
  objects,
  pointCount: objects.reduce((sum, { points }) => sum + points.count, 0),
  truncated: false,
});

const NO_EFFECT: ClipBrushEffector = {
  flags: 0,
  pressureMin: 0,
  tiltMin: 0,
  tiltMax: 1,
  velocityMin: 0,
  randomMin: 0,
  fadeMin: 0,
  pressureGraphId: null,
  tiltGraphId: null,
  velocityGraphId: null,
  pressureGraph: null,
  tiltGraph: null,
  velocityGraph: null,
};

/** 필압 따위와 상관없이 기본값을 그대로 쓰는 효과. 흐름처럼 켜야 쓰이는 값에 준다. */
export const CLIP_BASE_EFFECT: ClipBrushEffector = { ...NO_EFFECT, flags: CLIP_BRUSH_EFFECTOR_FLAG.enabled };

/** 필압만큼 크기가 줄어드는 효과(필압 0이면 0, 1이면 그대로). */
export const CLIP_SIZE_BY_PRESSURE: ClipBrushEffector = {
  ...NO_EFFECT,
  flags: CLIP_BRUSH_EFFECTOR_FLAG.enabled | CLIP_BRUSH_EFFECTOR_FLAG.pressure,
  pressureGraphId: 1,
  pressureGraph: { id: 1, x: Float64Array.of(0, 1), y: Float64Array.of(0, 1) },
};

/** 굳은 원을 촘촘히 찍는 설정. 폭이 브러시 크기 그대로인 불투명한 선이 된다. */
export function clipBrushStyle(
  integers: Partial<Record<ClipBrushIntegerColumn, number>> = {},
  values: Partial<Record<ClipBrushValueColumn, number>> = {},
  effectors: Partial<Record<ClipBrushEffectorColumn, ClipBrushEffector>> = {},
): ClipBrushStyle {
  return {
    id: 1,
    effectors: { ...(Object.fromEntries(CLIP_BRUSH_EFFECTOR_COLUMNS.map((column) => [column, NO_EFFECT])) as Record<ClipBrushEffectorColumn, ClipBrushEffector>), ...effectors },
    values: { ...CLIP_BRUSH_VALUE_DEFAULTS, ...values },
    integers: { ...CLIP_BRUSH_INTEGER_DEFAULTS, StyleFlag: 0, AntiAlias: 0, AutoIntervalType: 4, ...integers },
    dualStyleId: 0,
    dualStyle: null,
  };
}

/** 겹쳐 찍어도 진해지지 않는, 진하기가 `flow`인 설정. */
export const clipFaintBrushStyle = (flow: number, integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}): ClipBrushStyle =>
  clipBrushStyle({ StyleFlag: 0x1000, ...integers }, { FlowBase: flow }, { FlowEffector: CLIP_BASE_EFFECT });

/** 모든 화소가 같은 끝 모양 그림. */
export function clipTipImage(width: number, height: number, [gray, alpha]: readonly [gray: number, alpha: number] = [0, 255]): ClipBrushTipImage {
  return { id: 1, width, height, data: Uint8Array.from({ length: width * height * 4 }, (_value, index) => (index % 4 === 3 ? alpha : gray)), isColored: false };
}

/** 1번 끝 모양 묶음 하나. 적힌 차례대로 되풀이해 쓴다. */
export const clipTipPictures = (...images: readonly (ClipBrushTipImage | null)[]): ClipBrushPictures => ({ tips: new Map([[1, { id: 1, order: 0, flips: 0, images }]]), textures: new Map() });
/** 어디나 불투명도가 `alpha`인 종이 질감 하나. 번호는 7이다. */
export const clipFlatTexture = (alpha: number): ClipBrushPictures => ({ tips: new Map(), textures: new Map([[7, { id: 7, width: 1, height: 1, alpha: Uint8Array.of(alpha) }]]) });
/** 덮임에서 종이 질감 7의 불투명도(÷ 255)를 빼는 설정. 획을 다 쌓은 뒤에 건다. */
export const CLIP_SUBTRACT_TEXTURE = { TexturePattern: 7, TextureFlag: 0x101, TextureComposite: 2 } as const;

/** 1번 끝 모양 묶음의 그림을 획을 따라 이어 붙이는 리본 설정. */
export const clipRibbonStyle = (integers: Partial<Record<ClipBrushIntegerColumn, number>> = {}): ClipBrushStyle =>
  clipBrushStyle({ StyleFlag: 0x30, PatternStyle: 1, AntiAlias: 1, ...integers }, { RotationBase: 0 });

/** 기본 서식(검은 글자, `start` 맞춤, 줄 간격 0)에서 바꿀 값만 적는다. */
export const clipTextFormat = ({ spans, ...overrides }: Partial<Omit<ClipTextFormat, "spans">> & { readonly spans?: Partial<ClipTextSpans> } = {}): ClipTextFormat => ({
  bold: false,
  italic: false,
  underline: false,
  strikeout: false,
  color: { r: 0, g: 0, b: 0 },
  align: "start",
  lineSpace: { mode: "gap", gapPt: 0, percent: 100 },
  edge: null,
  ...overrides,
  spans: { font: [], align: [], lineSpace: [], letterSpace: [], scale: [], underline: [], strikeout: [], outline: [], horizontalInVertical: [], ruby: [], ...spans },
});

/** 변환이 없는 가로쓰기 배치에서 바꿀 값만 적는다. */
export const clipTextLayout = (overrides: Partial<ClipTextLayout> = {}): ClipTextLayout => ({
  rotationDegrees: 0,
  skewXDegrees: 0,
  skewYDegrees: 0,
  flipHorizontal: false,
  flipVertical: false,
  rendererVersion: 1000,
  alignmentOffset: false,
  alignmentMode: 0,
  vertical: false,
  modernLayout: false,
  background: false,
  ...overrides,
});

/** 말풍선 없이 캔버스 (50, 30)에 100×20으로 그려 둔 글자 묶음. */
export const clipTextGroup = (text: string, overrides: Partial<ClipTextGroup> = {}): ClipTextGroup => ({
  text,
  textTruncated: false,
  fontSizePt: 12,
  fontName: "나눔고딕",
  fontPostScriptName: null,
  bounds: { left: 50, top: 30, right: 149, bottom: 49 },
  balloonIndex: 0,
  renderedOffscreenId: 1,
  size: { width: 100, height: 20 },
  cornersCentipixels: null,
  records: [],
  layout: clipTextLayout(),
  format: clipTextFormat(),
  imageOrigin: { x: 50, y: 30 },
  ...overrides,
});

export const clipFillStyle = (overrides: Partial<ClipFillStyle> = {}): ClipFillStyle => ({ id: 1, styleFlags: 0, antiAlias: 0, compositeMode: 0, textureDensity: 1, ...overrides });

/** 켜진 테두리 효과 하나. 굵기 2, 검정에서 바꿀 값만 적는다. */
export const clipEdgeEffects = (edge: Partial<NonNullable<ClipLayerEffects["edge"]>> = {}): { readonly effectsAttached: true; readonly effects: ClipLayerEffects } => ({
  effectsAttached: true,
  effects: {
    version: 2,
    enabled: ["edge"],
    edge: { enabled: true, width: 2, color: { r: 0, g: 0, b: 0 }, antiAlias: true, followsOpacity: false, followsPreviewColor: false, ...edge },
    tone: null,
    textureMap: null,
    waterEdge: null,
    line: null,
  },
});

/** 켜진 수채 경계 하나. 닿는 거리 3px, 불투명도 50%, 어둡기 20%인 표준에서 바꿀 값만 적는다. */
export const clipWaterEdgeEffects = (waterEdge: Partial<NonNullable<ClipLayerEffects["waterEdge"]>> = {}): { readonly effectsAttached: true; readonly effects: ClipLayerEffects } => ({
  effectsAttached: true,
  effects: {
    ...clipEdgeEffects().effects,
    enabled: ["water-edge"],
    waterEdge: { edgeType: 1, radius: 3, opacity: 50, darkness: 20, blurWidth: 0, style: 0, strength: 100, vividness: 50, ...waterEdge },
  },
});

/** 켜진 오버레이 텍스처 하나. 강도 50%, 평균 농도 128에서 바꿀 값만 적는다. */
export const clipTextureEffects = (textureMap: Partial<NonNullable<ClipLayerEffects["textureMap"]>> = {}): { readonly effectsAttached: true; readonly effects: ClipLayerEffects } => ({
  effectsAttached: true,
  effects: { ...clipEdgeEffects({ enabled: false }).effects, enabled: ["texture-map"], textureMap: { enabled: true, effectRate: 50, averageDensity: 128, ...textureMap } },
});

/** 켜진 선 추출 하나. CSP가 새 레이어에 적는 값에서 바꿀 값만 적는다. */
export const clipLineEffects = (line: Partial<NonNullable<ClipLayerEffects["line"]>> = {}): { readonly effectsAttached: true; readonly effects: ClipLayerEffects } => ({
  effectsAttached: true,
  effects: {
    ...clipEdgeEffects({ enabled: false }).effects,
    enabled: line.enabled === false ? [] : ["line"],
    line: {
      enabled: true, black: { enabled: true, threshold: 240 }, posterize: { enabled: false, levels: [] }, smooths: false, widthTune: 0,
      algorithm: 0, threshold: 15, canny: { high: 5, low: 5 }, directions: [true, true, true, true], ...line,
    },
  },
});

/** 레이어 화소 좌표의 (0, 0)에 제 크기로 놓인 소재. `original`에는 원본을 캔버스에 놓는 법을 넣는다. */
export const clipMaterial = (partial: Partial<ClipLayerMaterial> & Pick<ClipLayerMaterial, "width" | "height" | "original">): ClipLayerMaterial => ({
  shape: "place",
  shapeCode: 1,
  tile: null,
  scaleX: 1,
  scaleY: 1,
  rotationDegrees: 0,
  center: { x: 0, y: 0 },
  position: { x: 0, y: 0 },
  qualityCode: 3,
  reducesPerspective: true,
  columns: 2,
  rows: 2,
  vertices: [],
  ...partial,
});

/** 톤 하나만 켠 레이어 효과. 간격이 5px인 곧은 원 망점이고, 농도를 그림의 색에서 가져온다. */
export const clipToneEffects = (tone: Partial<NonNullable<ClipLayerEffects["tone"]>> = {}): { readonly effectsAttached: true; readonly effects: ClipLayerEffects } => ({
  effectsAttached: true,
  effects: {
    version: 2,
    enabled: ["tone"],
    edge: null,
    tone: { enabled: true, resolution: 300, dotShape: 1, densitySource: 0, fixedDensity: 50, frequency: 60, angle: 0, noise: { size: 100, stretch: 0 }, offset: { x: 0, y: 0 }, calculation: 200, reflectLayerOpacity: null, posterize: null, ...tone },
    textureMap: null,
    waterEdge: null,
    line: null,
  },
});
