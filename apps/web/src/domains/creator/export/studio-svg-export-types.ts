import type { StudioCrdtBrushEraseExtension } from "@toonstudio/contracts/studio-crdt-authoring/element-projection";
import type { StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";
import type { StudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import type { StudioBrushEngineProgramSet } from "../brush/studio-brush-engine-program-set";
import type { StudioStampBrushTuning } from "../brush/studio-brush-stamp-engine";
import type { StudioBrushTipAlphaMap } from "../brush/studio-brush-tip-stamp";
import type { StudioInkPressureModel } from "../brush/studio-ink-pressure-model";
import type { StudioPaperSubstrateModel } from "../brush/studio-paper-substrate-model";
import type { StudioStrokePaintModel } from "../brush/studio-stroke-paint-model";
import type {
  ShapeParams,
  StrokeStyle,
} from "../brush/studio-stroke-shapes";
import type { BubbleTailSpec } from "../lettering/studio-bubble-path";
import type { StudioBubbleWords } from "../lettering/studio-bubble-words";
import type { StudioRubySpanInput } from "../lettering/studio-dialogue-ruby-layout";
import type { StudioLineLayout } from "../lettering/studio-line-layout";
import type { ShapeFlowLayout } from "../lettering/studio-text-shape-flow";
import type { TextPathConfig } from "../lettering/studio-text-path";
import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { BubbleVariant } from "../studio-assets";
import type { CalligraphyTipSettings } from "../brush/brush";
import type { StudioGradientSpec } from "../workspace/gradient-engine";
import type { LayerGroup } from "../layer/layers";
import type { StudioMaterialMinimumDiameterRatio, StudioMaterialPressureModel } from "../brush/material-pressure-model";
import type { StudioPatternSpec } from "../workspace/pattern-fill";
import type { StudioSketchStyle } from "../workspace/rough-shape";
import type { SkewFields } from "../workspace/skew";

/** 모든 요소가 공유하는 레이어 메타(El 인터섹션과 동일 필드). */
export interface SvgElMeta {
  frameClipId?: string;
  name?: string;
  hidden?: boolean;
  locked?: boolean;
  noClip?: boolean;
  opacity?: number;
  blendMode?: string;
  lockAspect?: boolean;
  groupId?: string;
  clipBelow?: boolean;
}

export interface SvgImageElLike extends SvgElMeta, SkewFields, ImageFilterFields {
  id: string;
  type: "image";
  src: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  flipped?: boolean;
  flippedY?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowOpacity?: number;
  cornerRadius?: number;
}

export interface SvgTextElLike extends SvgElMeta, SkewFields {
  id: string;
  type: "text";
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fill: string;
  rotation: number;
  font?: string;
  stroke?: string;
  strokeWidth?: number;
  paintOrder?: "fill" | "stroke";
  letterSpacing?: number;
  lineHeight?: number;
  vertical?: boolean;
  align?: "left" | "center" | "right";
  fontStyle?: "normal" | "bold" | "italic" | "bold italic";
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowOpacity?: number;
  fillType?: "solid" | "gradient";
  gradientColorStart?: string;
  gradientColorEnd?: string;
  gradientDirection?: "vertical" | "horizontal";
  gradient?: StudioGradientSpec;
  flowInsideCircle?: boolean;
  flowInsideTriangle?: boolean;
  flowEllipseHeight?: number;
  wrapInBox?: boolean;
  /** 닫힌 도형 안에 글자를 흘릴 때 그 도형의 id. */
  flowShapeId?: string;
  flowShiftX?: number;
  flowShiftY?: number;
  baselineShift?: number;
  dominantBaseline?: "alphabetic" | "central" | "hanging" | "ideographic";
  alignmentBaseline?: "alphabetic" | "central" | "hanging";
  rangeFormats?: readonly import("../studio-element-model").StudioDialogueRangeFormat[];
  glyphOffsets?: readonly { readonly dx: number; readonly dy: number }[];
  dynamicText?: boolean;
  textPath?: TextPathConfig;
  rubySpans?: readonly StudioRubySpanInput[];
  textBackgroundEnabled?: boolean;
  textBackgroundColor?: string;
  textBackgroundAlpha?: number;
  textBackgroundPaddingPx?: number;
  textHorizontalRatio?: number;
  textVerticalRatio?: number;
  stickyNoteFill?: string;
}

export interface SvgBubbleElLike extends SvgElMeta {
  id: string;
  type: "bubble";
  variant: BubbleVariant;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  textFill: string;
  rotation: number;
  tail?: "left" | "right" | "none";
  tailDirection?: "bottom" | "top" | "left" | "right";
  extraTails?: BubbleTailSpec[];
  dynamicText?: boolean;
  font?: string;
  fontSize?: number;
  lineHeight?: number;
  vertical?: boolean;
  align?: "left" | "center" | "right";
  fontStyle?: "normal" | "bold" | "italic" | "bold italic";
  tailXRatio?: number;
  tailHeight?: number;
  tailBase?: number;
  tailBend?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  outlineStyle?: "rough" | "wobbly";
  gradient?: StudioGradientSpec;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowOpacity?: number;
  starAmplitude?: number;
  starPoints?: number;
  customShapePoints?: number[];
  autoShrinkText?: boolean;
  autoShrinkMinFontSize?: number;
  rangeFormats?: readonly import("../studio-element-model").StudioDialogueRangeFormat[];
  rubySpans?: readonly StudioRubySpanInput[];
  textHorizontalRatio?: number;
  textVerticalRatio?: number;
}

export interface SvgFrameElLike extends SvgElMeta {
  id: string;
  type: "frame";
  x: number;
  y: number;
  width: number;
  height: number;
  bg?: string;
  bgColor?: string;
  stroke?: string;
  strokeWidth?: number;
  dashStyle?: "solid" | "dashed";
  points?: number[];
}

export interface SvgStickerElLike extends SvgElMeta, SkewFields {
  id: string;
  type: "sticker";
  text: string;
  x: number;
  y: number;
  fontSize: number;
  rotation: number;
}

export interface SvgDrawElLike extends SvgElMeta {
  id: string;
  type: "draw";
  kind?: "freehand" | "line" | "rect" | "ellipse" | "star" | "arrow" | "triangle" | "polygon";
  mode?: "pen" | "eraser";
  points: number[];
  stroke: string;
  strokeWidth: number;
  fill?: string;
  fillRule?: "nonzero" | "evenodd";
  gradient?: StudioGradientSpec;
  pattern?: StudioPatternSpec;
  brush?: string;
  brushCatalogId?: string;
  outlineStroke?: unknown;
  pressures?: number[];
  pressureModel?: StudioInkPressureModel;
  paperModel?: StudioPaperSubstrateModel;
  wetPaperEnvironment?: StudioWetPaperEnvironment;
  materialPressureModel?: StudioMaterialPressureModel;
  materialMinimumDiameterRatio?: StudioMaterialMinimumDiameterRatio;
  paintModel?: StudioStrokePaintModel;
  eraseWithBrush?: StudioCrdtBrushEraseExtension;
  sampleSpacing?: number;
  stampPipeline?: "causal-walker-v2";
  stamp?: StudioStampBrushTuning;
  watercolorPipeline?: "causal-walker-v2";
  tiltXs?: number[];
  tiltYs?: number[];
  twists?: number[];
  speeds?: number[];
  tangentialPressures?: number[];
  brushDynamics?: StudioBrushDynamicsSettings;
  brushEnginePrograms?: StudioBrushEngineProgramSet;
  brushTip?: CalligraphyTipSettings;
  strokeStyle?: StrokeStyle;
  shapeParams?: ShapeParams;
  sketch?: StudioSketchStyle;
  symmetry?: {
    type: "none" | "vertical" | "horizontal" | "radial" | "kaleidoscope" | "silk" | "interval";
    centerX: number;
    centerY: number;
    radialCount?: number;
  };
}

export interface SvgFocusLinesElLike extends SvgElMeta {
  id: string;
  type: "focusLines";
  x: number;
  y: number;
  width: number;
  height: number;
  lineCount?: number;
  innerRadius?: number;
  outerRadius?: number;
  stroke?: string;
  strokeWidth?: number;
  noise?: number;
  rotation?: number;
  centerXRatio?: number;
  centerYRatio?: number;
}

export interface SvgSpeedLinesElLike extends SvgElMeta {
  id: string;
  type: "speedLines";
  x: number;
  y: number;
  width: number;
  height: number;
  lineCount?: number;
  direction?: "horizontal" | "vertical";
  stroke?: string;
  strokeWidth?: number;
  noise?: number;
  rotation?: number;
}

export type SvgExportEl =
  | SvgImageElLike
  | SvgTextElLike
  | SvgBubbleElLike
  | SvgFrameElLike
  | SvgStickerElLike
  | SvgDrawElLike
  | SvgFocusLinesElLike
  | SvgSpeedLinesElLike;

export type SvgExportTheme = "classic" | "soft" | "vivid";

/**
 * 젖은 종이 정착 베이크를 SVG 에 싣는 방식. "bake"(기본)는 캐시에 없으면 그 자리에서 굽되 내보내기 한 번의 작업량
 * 한도 안에서만 굽는다. "base-wash" 는 굽지 않고 베이스 워시를 낸다 — 렌더 경로에서 동기로 부르는 집계·미리보기처럼
 * 래스터 내용을 쓰지 않는 호출자용이다(굽기는 획 하나에 수백 ms 가 걸린다).
 */
export type SvgExportWetPaperBake = "bake" | "base-wash";

export interface SvgBubbleLettering {
  readonly words: StudioBubbleWords;
  /** 세로쓰기는 열로 놓으므로 없다. */
  readonly lines: { readonly layout: StudioLineLayout; readonly lift: number } | null;
}

/** 요소 id마다 미리 정한 줄과 글자 자리. */
export interface SvgLettering {
  readonly texts: ReadonlyMap<string, StudioLineLayout>;
  /** 원이나 삼각형 안에 흘린 글을 줄마다 나눈 것. */
  readonly flows: ReadonlyMap<string, string>;
  /** 다른 도형 안에 흘린 글의 줄과 자리. */
  readonly shapes: ReadonlyMap<string, ShapeFlowLayout>;
  readonly bubbles: ReadonlyMap<string, SvgBubbleLettering>;
}

export interface SvgExportPageInput {
  width: number;
  height: number;
  bg?: string;
  bgGrad?: readonly string[] | null;
  transparentBg?: boolean;
  elements: readonly SvgExportEl[];
  /** elements가 페이지의 일부일 때, 그 요소들을 자를 페이지의 컷. 없으면 elements 안의 컷이다. 여기 있는 컷은 그리지 않는다. */
  clipPanels?: readonly SvgFrameElLike[];
  groups?: readonly LayerGroup[];
  theme?: SvgExportTheme;
  /** 미리 정한 대사의 줄과 자리. 없으면 이 자리에서 잰다. 워커에는 글꼴이 없어 꼭 넘겨야 한다. */
  lettering?: SvgLettering;
  wetPaperBake?: SvgExportWetPaperBake;
  /**
   * 무엇을 그대로 옮길 수 있는지(`skipped`·`elementCount`)만 볼 때 켠다. 젖은 종이를 굽지 않고 브러시 질감 PNG도 만들지
   * 않으므로 나온 `svg`를 그림으로 쓰면 안 된다. 화면을 그리는 중이나 획을 그을 때마다 부르는 호출자용이다.
   */
  census?: boolean;
}

/**
 * skip 라벨 (A4 D4, R15 — §3.11): studio-svg-export.ts가 방출하는 코드는
 * 구조화 라벨({code, params})로 방출하고, 타 생산자(draw·elements·freehand)의
 * 라벨은 문자열 그대로 둔다. 표시는 표시 지점에서 리졸버로 해석한다.
 * 말풍선 변형은 params.variant="bubble"로 구분한다.
 */
export type SvgExportSkipLabel =
  | string
  | {
      readonly code: string;
      readonly params?: Readonly<Record<string, string>>;
    };

export interface SvgExportSkip {
  id: string;
  type: string;
  mode: "skipped" | "approximated";
  label: SvgExportSkipLabel;
}

export interface SvgExportResult {
  svg: string;
  skipped: SvgExportSkip[];
  fontFamilies: string[];
  caveats: string[];
  elementCount: number;
}

export const SVG_EXPORT_MIME = "image/svg+xml;charset=utf-8";

export function svgExportFileName(title: string): string {
  return `${title.trim() || "toonstudio-comic"}.svg`;
}

export interface ExportCtx {
  defs: string[];
  skips: SvgExportSkip[];
  fonts: Set<string>;
  theme: SvgExportTheme;
  lettering: SvgLettering;
  brushTextureAssets: Map<string, Readonly<{ symbolId: string; size: number }>>;
  brushTextureAssetsByAlphaMap: Map<
    StudioBrushTipAlphaMap,
    Readonly<{ symbolId: string; size: number }>
  >;
  brushTextureSerializedUtf16Bytes: number;
  r8EmbeddedRgbaBytes: number;
  seq: number;
  /** 젖은 종이 굽기 방식(없으면 "bake")과 이번 내보내기에서 쓴 굽기 작업량(격자 셀 × 스텝). */
  wetPaperBake?: SvgExportWetPaperBake;
  wetPaperCellSteps?: number;
  census?: boolean;
}
