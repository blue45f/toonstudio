/**
 * `.clip` 가져오기 진입점 — interchange 흐름에 `.clip`을 연결한다.
 *
 * `importStudioClipToFit(file)`이 `.clip` 파일을 읽어 Studio 편집 가능 요소로 바꾼 뒤
 * 손실 미리보기(`StudioInterchangeLossPreviewInput`)와 함께 돌려준다. 호출자는
 * 기존 interchange 확인 대화상자로 결과를 보여 주고, 확인되면
 * `prepareStudioDocumentInterchangeCommit`의 `clip` 종류로 페이지를 만든다.
 *
 * 흐름: 파일 바이트 → `importChunkedSqliteDocument`(청크형 SQLite 코덱, 픽셀은
 * `pixelSink`로 레이어마다 받아 PNG로 인코딩) → `convertClipDocumentToStudioElements`
 * → 손실 미리보기. 원본 `.clip` 파일은 프로젝트에 보관하지 않는다(PSD의 CAS 보관과
 * 달리 아직 연결하지 않음 — 후속 작업).
 */
import type {
  ClipDocumentImportResult,
  ClipDocumentLimits,
  ClipPixelDelivery,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  CLIP_BY_DESIGN_UNSUPPORTED_CODES,
  CLIP_DOCUMENT_LIMITS,
  ClipDocumentError,
  importChunkedSqliteDocument,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document";
import type { StudioPrintFrame } from "@toonstudio/contracts/studio-print-frame";
import type { StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import {
  convertClipDocumentToStudioElements,
  type StudioClipConvertResult,
  type StudioClipConvertSkipEntry,
} from "./clip-convert";
import type { StudioClipRgbaEncoder } from "./clip-image-convert";
import type { StudioClipLayerMedia } from "./clip-layer-picture";
import { CLIP_PRINT_FRAME_NOTICE, convertClipPrintFrames } from "./clip-print-frame-convert";
import { CLIP_RULER_NOTICE, convertClipRulers } from "./clip-ruler-convert";
import { CLIP_STROKE_NOTE } from "./clip-stroke-paint";
import { createClipSqliteOpener } from "./clip-sqlite-reader";
import type {
  StudioInterchangeLossConstraint,
  StudioInterchangeLossPreviewInput,
} from "./interchange-loss-preview";
import { encodeStudioLosslessCanvasSource } from "./lossless-canvas-source";
import { STUDIO_PROJECT_MAX_CANVAS_HEIGHT, STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER } from "../project/project-file";

export class StudioClipImportError extends Error {
  constructor(
    message: string,
    readonly code: "invalid-file" | "unsupported" | "limit" | "cancelled" | "decode",
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioClipImportError";
  }
}

export interface StudioClipImportOptions {
  readonly canvasWidth: number;
  readonly rulerTraversalBudget?: import("../../../../../../packages/studio-format-gateway/src/chunked-sqlite-rulers").ClipRulerTraversalBudget;
  /** 요소·그룹 id 생성기. */
  readonly createId: () => string;
  readonly maxEmbeddedBytes: number;
  /** sqlite-wasm 로더 주입(기본은 SUT 리더와 같은 로더). */
  readonly loadSqlite?: NonNullable<Parameters<typeof createClipSqliteOpener>[0]>["loadSqlite"];
  /** 코덱 호출 주입(테스트에서 스텁 문서로 바꾼다). */
  readonly readClipDocument?: (
    bytes: Uint8Array,
    options: {
      readonly limits?: Partial<ClipDocumentLimits>;
      readonly rulerTraversalBudget?: StudioClipImportOptions["rulerTraversalBudget"];
      readonly signal?: AbortSignal;
      readonly pixelSink: (delivery: ClipPixelDelivery) => void | Promise<void>;
    },
  ) => Promise<ClipDocumentImportResult>;
  /** RGBA → 데이터 URL PNG 인코더 주입(테스트에서 스텁으로 바꾼다). `share`는 가로와 세로를 줄이는 비율이고, 1이면 그대로 둔다. */
  readonly encodeRgba?: (rgba: Uint8Array, width: number, height: number, share: number) => Promise<string>;
  /** 페이지 1px에 두는 그림의 화소 수의 최대. 이보다 촘촘한 그림은 줄인다. 없으면 원본의 화소를 그대로 둔다. */
  readonly maxPictureDensity?: number;
  readonly limits?: Partial<ClipDocumentLimits>;
  readonly signal?: AbortSignal;
}

/** 코드가 같은 코덱 진단을 하나로 묶은 것. */
export interface StudioClipCodecNotice {
  readonly code: string;
  /** 처음 나온 진단의 글. */
  readonly message: string;
  readonly count: number;
  /** 읽지 못한 것인지. 아니면 보존 알림이다. */
  readonly isUnsupported: boolean;
}

export interface StudioClipImportResult {
  readonly fileName: string;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** 새 페이지로 가져올 때 배경이 될 용지. 지금 페이지에 얹을 때는 쓰지 않는다. */
  readonly paper: StudioClipConvertResult["paper"];
  /** 새 페이지로 가져올 때 페이지가 지닐 자. 지금 페이지에 얹을 때는 쓰지 않는다. 없으면 null이다. */
  readonly drawingAssist: StudioDrawingAssistDocument | null;
  /** 새 페이지로 가져올 때 페이지가 지닐 재단 안내선. 지금 페이지에 얹을 때는 쓰지 않는다. 없으면 null이다. */
  readonly printFrames: readonly StudioPrintFrame[] | null;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly skipped: readonly StudioClipConvertSkipEntry[];
  readonly summary: StudioClipConvertResult["summary"];
  /** `maxPictureDensity`에 맞추려고 줄인 그림이 있는지. */
  readonly hasReducedPictures: boolean;
  /** 코덱이 남긴 알림과 읽지 못한 것. 해석하지 않기로 한 것은 `skipped`가 알린다. */
  readonly codecNotices: readonly StudioClipCodecNotice[];
  /** 원본 파일(프로젝트에 보관하지 않고 결과에만 들고 간다). */
  readonly originalFile: File;
  readonly lossPreview: StudioInterchangeLossPreviewInput;
}

function createEncodingCanvas(width: number, height: number): { readonly canvas: HTMLCanvasElement; readonly context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new StudioClipImportError("캔버스 2D 컨텍스트를 만들지 못했어요.", "decode");
  }
  return { canvas, context };
}

/**
 * RGBA 버퍼를 데이터 URL PNG로 인코딩한다. 메인 스레드 캔버스를 쓴다(PSD 가져오기와
 * 같은 방식 — 원본 픽셀을 무손실 PNG로 한 번만 인코딩한다). `share`가 1보다 작으면
 * 가로와 세로를 그 비율로 줄여서 담는다.
 */
export async function encodeClipRgbaToDataUrl(
  rgba: Uint8Array,
  width: number,
  height: number,
  signal?: AbortSignal,
  share = 1,
): Promise<string> {
  if (typeof document === "undefined") {
    throw new StudioClipImportError("이 환경에서는 이미지 인코딩을 할 수 없어요.", "decode");
  }
  const { canvas, context } = createEncodingCanvas(width, height);
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  if (share >= 1) return encodeStudioLosslessCanvasSource(canvas, signal);
  const reduced = createEncodingCanvas(Math.max(1, Math.round(width * share)), Math.max(1, Math.round(height * share)));
  reduced.context.imageSmoothingQuality = "high";
  reduced.context.drawImage(canvas, 0, 0, reduced.canvas.width, reduced.canvas.height);
  // 다 쓴 큰 캔버스의 메모리를 바로 돌려준다.
  canvas.width = 0;
  canvas.height = 0;
  return encodeStudioLosslessCanvasSource(reduced.canvas, signal);
}

/** 줄여도 가로와 세로가 이 비율보다 크게 남는 그림은 줄이지 않는다. 다시 셈하면 흐려지기만 하고 크기는 거의 그대로다. */
const MIN_REDUCTION = 0.7;

/** 그림을 줄일 때 페이지 1px에 두는 화소 수. 표본에서 3부터는 원본보다 커지기도 했다(설계 문서 5.6절). */
export const CLIP_PICTURE_DENSITIES = [2, 1.5, 1] as const;

/** 그림을 얼마나 줄였는지 알리는 글. */
export const clipReductionNotice = (density: number): string => `큰 그림을 페이지 ${density === 1 ? "크기로" : `크기의 ${density}배로`} 줄였어요.`;

/** 화소 하나가 페이지에서 `pixel`px인 그림을 `maxDensity`에 맞춰 줄이는 비율. */
export function clipPictureShare(pixel: number | undefined, maxDensity: number | undefined): number {
  if (pixel === undefined || maxDensity === undefined) return 1;
  const share = pixel * maxDensity;
  return share > 0 && share < MIN_REDUCTION ? share : 1;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled");
  }
}

function resolveClipDocumentError(cause: unknown): StudioClipImportError {
  if (cause instanceof StudioClipImportError) return cause;
  if (cause instanceof ClipDocumentError) {
    if (cause.code === "aborted") {
      return new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled", { cause });
    }
    if (cause.code === "source-too-large" || cause.code === "limit-exceeded") {
      return new StudioClipImportError(
        ".clip 파일이 가져오기 한도를 넘어요. 파일을 나누거나 크기를 줄여 주세요.",
        "limit",
        { cause },
      );
    }
    return new StudioClipImportError(
      cause.message,
      "decode",
      { cause },
    );
  }
  if (cause instanceof DOMException && cause.name === "AbortError") {
    return new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled", { cause });
  }
  return new StudioClipImportError(
    ".clip 파일을 읽지 못했어요. 파일이 손상됐거나 지원하지 않는 형식일 수 있어요.",
    "decode",
    { cause },
  );
}

/**
 * 코덱 진단을 코드별로 묶는다. 해석하지 않기로 한 것(벡터 그리기, 보정 적용 따위)은 뺀다: 변환기가 옮겼거나 `skipped`로 알리므로, 함께 적으면 옮긴
 * 것까지 빠졌다고 말하게 된다.
 */
function groupCodecNotices(document: ClipDocumentImportResult): readonly StudioClipCodecNotice[] {
  const unsupported = document.unsupported.filter(({ code }) => !CLIP_BY_DESIGN_UNSUPPORTED_CODES.has(code));
  const notices = new Map<string, StudioClipCodecNotice>();
  for (const [issues, isUnsupported] of [[document.warnings, false], [unsupported, true]] as const) {
    for (const { code, message } of issues) {
      const known = notices.get(code);
      const isDropped = isUnsupported || code.startsWith("clip-ruler-") || code.startsWith("clip-print-frame-");
      notices.set(code, known === undefined ? { code, message, count: 1, isUnsupported: isDropped } : { ...known, count: known.count + 1 });
    }
  }
  return [...notices.values()];
}

/** 용지를 어떻게 옮기는지 알리는 말. 흰 용지는 알릴 것이 없어 null이다. */
export function clipPaperNotice(paper: StudioClipConvertResult["paper"]): string | null {
  if (paper === null || (paper.element === null && paper.color === "#ffffff")) return null;
  return paper.element === null ? "용지의 색은 페이지 배경으로 옮겨요." : "합성 모드나 색조 보정이 용지에도 걸려서, 용지와 같은 색의 잠긴 사각형을 맨 아래에 놓아요.";
}

/** 원본을 따로 보관하라는 말. */
export const CLIP_SOURCE_NOTICE = "원본 .clip 파일은 프로젝트에 보관되지 않아요. CSP에서 다시 열려면 원본 파일을 따로 보관해 주세요.";

/** 요소에 든 그림과 마스크의 크기(데이터 URL의 글자 수). */
export function clipEmbeddedBytes(elements: readonly El[]): number {
  return elements.reduce((total, element) => {
    const image = element as { readonly src?: unknown; readonly maskSrc?: unknown };
    return total
      + (typeof image.src === "string" ? image.src.length : 0)
      + (typeof image.maskSrc === "string" ? image.maskSrc.length : 0);
  }, 0);
}

/** 까닭별로 적는 레이어 이름의 최대 수. */
const MAX_NAMED_LAYERS = 3;

/** 까닭이 같은 손실을 한 줄로 묶는다. 레이어마다 한 줄씩 적으면 흔한 까닭이 다른 손실을 가린다. */
function groupSkippedLayers(skipped: readonly StudioClipConvertSkipEntry[]): readonly string[] {
  const names = new Map<string, string[]>();
  for (const { layerName, reason } of skipped) names.set(reason, [...(names.get(reason) ?? []), layerName]);
  return [...names].map(([reason, layers]) =>
    `${reason} · ${layers.slice(0, MAX_NAMED_LAYERS).join(", ")}${layers.length > MAX_NAMED_LAYERS ? ` 등 ${layers.length.toLocaleString("ko-KR")}개` : ""}`);
}

/**
 * `.clip` 문서 1건의 손실 미리보기를 만든다. PSD·ORA 미리보기와 같은
 * `StudioInterchangeLossPreviewInput` 형태라 기존 확인 대화상자를 그대로 쓴다.
 */
export function createStudioClipImportLossPreview(
  fileName: string,
  document: ClipDocumentImportResult,
  converted: Pick<StudioClipImportResult, "paper" | "drawingAssist" | "printFrames" | "elements" | "skipped" | "summary">,
  options: { readonly canvasWidth: number; readonly maxEmbeddedBytes: number; readonly reducedDensity?: number },
): StudioInterchangeLossPreviewInput {
  const scale = Math.min(1, options.canvasWidth / Math.max(1, document.canvas.width));
  const displayedWidth = Math.max(1, Math.round(document.canvas.width * scale));
  const displayedHeight = Math.max(1, Math.round(document.canvas.height * scale));
  const constraints: StudioInterchangeLossConstraint[] = [];

  for (const { message, count, isUnsupported } of groupCodecNotices(document)) {
    constraints.push({
      category: "editability",
      severity: isUnsupported ? "warning" : "notice",
      message: count > 1 ? `${message} · 같은 유형 ${count.toLocaleString("ko-KR")}건` : message,
    });
  }

  for (const message of groupSkippedLayers(converted.skipped)) {
    constraints.push({ category: "editability", severity: "warning", message });
  }

  const paperNotice = clipPaperNotice(converted.paper);
  if (paperNotice !== null) {
    constraints.push({ category: "editability", severity: "notice", message: `${paperNotice} 지금 페이지에 얹을 때는 용지를 가져오지 않아요.` });
  }
  if (converted.drawingAssist !== null) {
    constraints.push({ category: "editability", severity: "notice", message: `${CLIP_RULER_NOTICE} 지금 페이지에 얹을 때는 자를 가져오지 않아요.` });
  }
  if (converted.printFrames !== null) {
    constraints.push({ category: "editability", severity: "notice", message: `${CLIP_PRINT_FRAME_NOTICE} 지금 페이지에 얹을 때는 가져오지 않아요.` });
  }
  constraints.push({ category: "editability", severity: "notice", message: CLIP_SOURCE_NOTICE });
  if (options.reducedDensity !== undefined) {
    constraints.push({ category: "resolution", severity: "warning", message: `원본 크기로는 이 기기의 포함 한도를 넘어서 ${clipReductionNotice(options.reducedDensity)}` });
  }

  const embeddedBytes = clipEmbeddedBytes(converted.elements);
  if (embeddedBytes > options.maxEmbeddedBytes) {
    constraints.push({
      category: "editability",
      gate: "blocking",
      message: `검증된 이미지 ${Math.ceil(embeddedBytes / 1024 / 1024)}MB가 이 기기의 프로젝트 포함 한도 ${Math.round(options.maxEmbeddedBytes / 1024 / 1024)}MB를 넘어요. 파일을 나누거나 이미지를 줄여 주세요.`,
    });
  }
  // 숨겨진 애니메이션 셀도 저장 요소이므로 편집 가능한 요소 수 전체를 검사한다.
  const elementCount = converted.elements.length + (converted.paper?.element ? 1 : 0);
  if (elementCount > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER) {
    constraints.push({
      category: "editability",
      gate: "blocking",
      message: `변환된 요소 ${elementCount.toLocaleString("ko-KR")}개가 페이지 저장 한도 ${STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER.toLocaleString("ko-KR")}개를 넘어요. 원본을 여러 파일로 나눠 가져와 주세요.`,
    });
  }
  if (displayedHeight > STUDIO_PROJECT_MAX_CANVAS_HEIGHT) {
    constraints.push({
      category: "resolution",
      gate: "blocking",
      message: `적용될 페이지 높이 ${displayedHeight.toLocaleString("ko-KR")}px가 프로젝트 저장 한도 ${STUDIO_PROJECT_MAX_CANVAS_HEIGHT.toLocaleString("ko-KR")}px를 넘어요. 원본을 나누거나 크기를 줄여 주세요.`,
    });
  }

  return {
    format: "clip",
    fileName,
    source: {
      pageCount: 1,
      layerCount: document.layers.length,
      width: document.canvas.width,
      height: document.canvas.height,
      alpha: "present",
      colorSpace: "CLIP 문서(색상 프로필 미확인)",
      editability: "layered",
    },
    result: {
      pageCount: 1,
      layerCount: elementCount,
      width: displayedWidth,
      height: displayedHeight,
      alpha: "present",
      colorSpace: "sRGB 캔버스",
      editability: "layered",
    },
    proxy: { enabled: false, originalRetained: false },
    clipRasterizedStrokes: converted.skipped.some(({ reason }) => reason === CLIP_STROKE_NOTE.painted),
    constraints,
  };
}

/** `.clip` 바이트를 읽어 편집 가능 요소로 바꾼다(`importStudioClip`의 테스트 가능한 핵). */
export async function importStudioClipBytes(
  bytes: Uint8Array,
  fileName: string,
  options: StudioClipImportOptions & { readonly originalFile: File },
): Promise<StudioClipImportResult> {
  throwIfAborted(options.signal);
  const maxSourceBytes = options.limits?.maxSourceBytes ?? CLIP_DOCUMENT_LIMITS.maxSourceBytes;
  if (bytes.byteLength > maxSourceBytes) {
    throw new StudioClipImportError(
      `.clip 파일이 가져오기 한도 ${Math.round(maxSourceBytes / 1024 / 1024)}MB를 넘어요.`,
      "limit",
    );
  }
  const mediaByLayerIndex = new Map<number, StudioClipLayerMedia>();
  const pixelSink = (delivery: ClipPixelDelivery): void => {
    const current = mediaByLayerIndex.get(delivery.index) ?? {};
    if (delivery.target === "pixels") {
      mediaByLayerIndex.set(delivery.index, {
        ...current,
        pixels: { extent: delivery.extent, data: delivery.data },
      });
    } else {
      mediaByLayerIndex.set(delivery.index, {
        ...current,
        mask: { extent: delivery.extent, data: delivery.data },
      });
    }
  };
  let document: ClipDocumentImportResult;
  try {
    const readClipDocument = options.readClipDocument ?? (async (source, readOptions) =>
      importChunkedSqliteDocument(source, {
        openSqlite: createClipSqliteOpener(
          options.loadSqlite === undefined ? {} : { loadSqlite: options.loadSqlite },
        ),
        limits: readOptions.limits,
        signal: readOptions.signal,
        pixelSink: readOptions.pixelSink,
        // 획의 폭·진하기와 말풍선 색칠을 CSP처럼 옮기는 데 드는 값들.
        vectorPointDetails: true,
        vectorBrushStyles: true,
        vectorBrushPictures: true,
        vectorFillStyles: true,
        specialRulers: true,
        rulerTraversalBudget: readOptions.rulerTraversalBudget,
        printFrames: true,
      }));
    document = await readClipDocument(bytes, {
      limits: options.limits,
      rulerTraversalBudget: options.rulerTraversalBudget,
      signal: options.signal,
      pixelSink,
    });
  } catch (cause) {
    throw resolveClipDocumentError(cause);
  }
  throwIfAborted(options.signal);
  const encodePicture = options.encodeRgba
    ?? ((rgba, width, height, share) => encodeClipRgbaToDataUrl(rgba, width, height, options.signal, share));
  let hasReducedPictures = false;
  const encodeRgba: StudioClipRgbaEncoder = (rgba, width, height, pixel) => {
    const share = clipPictureShare(pixel, options.maxPictureDensity);
    if (share < 1) hasReducedPictures = true;
    return encodePicture(rgba, width, height, share);
  };
  let converted: StudioClipConvertResult;
  try {
    converted = await convertClipDocumentToStudioElements(document, {
      canvasWidth: options.canvasWidth,
      createId: options.createId,
      mediaByLayerIndex,
      encodeRgba,
      signal: options.signal,
    });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") {
      throw new StudioClipImportError(".clip 가져오기가 취소됐어요.", "cancelled", { cause });
    }
    throw new StudioClipImportError(
      ".clip 요소를 Studio 요소로 바꾸지 못했어요.",
      "decode",
      { cause },
    );
  }
  const scale = Math.min(1, options.canvasWidth / Math.max(1, document.canvas.width));
  const rulers = convertClipRulers(document, options);
  const carried = { ...converted, drawingAssist: rulers.drawingAssist, printFrames: convertClipPrintFrames(document, options), skipped: [...converted.skipped, ...rulers.skipped] };
  return {
    fileName,
    sourceWidth: document.canvas.width,
    sourceHeight: document.canvas.height,
    canvasWidth: Math.max(1, Math.round(document.canvas.width * scale)),
    canvasHeight: Math.max(1, Math.round(document.canvas.height * scale)),
    paper: carried.paper,
    drawingAssist: carried.drawingAssist,
    printFrames: carried.printFrames,
    elements: carried.elements,
    groups: carried.groups,
    skipped: carried.skipped,
    summary: carried.summary,
    hasReducedPictures,
    codecNotices: groupCodecNotices(document),
    originalFile: options.originalFile,
    lossPreview: createStudioClipImportLossPreview(fileName, document, carried, {
      canvasWidth: options.canvasWidth,
      maxEmbeddedBytes: options.maxEmbeddedBytes,
      ...(hasReducedPictures ? { reducedDensity: options.maxPictureDensity } : {}),
    }),
  };
}

/** `.clip` 파일 1개를 읽어 편집 가능 요소로 바꾼다. */
export async function importStudioClip(
  file: File,
  options: StudioClipImportOptions,
): Promise<StudioClipImportResult> {
  throwIfAborted(options.signal);
  const maxSourceBytes = options.limits?.maxSourceBytes ?? CLIP_DOCUMENT_LIMITS.maxSourceBytes;
  if (file.size > maxSourceBytes) throw new StudioClipImportError(`.clip 파일이 가져오기 한도 ${Math.round(maxSourceBytes / 1024 / 1024)}MB를 넘어요.`, "limit");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (cause) {
    // 클라우드에만 있거나, 고른 뒤에 옮겼거나, 메모리에 다 올릴 수 없는 파일이다. 여러 쪽을 가져올 때는 이 쪽만 빠진다.
    throw new StudioClipImportError("파일을 열지 못했어요. 파일이 이 기기에 내려받아져 있는지 확인하고 다시 골라 주세요.", "decode", { cause });
  }
  return importStudioClipBytes(bytes, file.name, { ...options, originalFile: file });
}

/** `.clip` 파일 1개를 바꾼다. 그림이 이 기기의 한도를 넘으면 들어갈 때까지 줄여서 다시 바꾼다. */
export async function importStudioClipToFit(
  file: File,
  options: StudioClipImportOptions,
): Promise<StudioClipImportResult> {
  let result = await importStudioClip(file, options);
  for (const maxPictureDensity of CLIP_PICTURE_DENSITIES) {
    if (clipEmbeddedBytes(result.elements) <= options.maxEmbeddedBytes) break;
    result = await importStudioClip(file, { ...options, maxPictureDensity });
  }
  return result;
}
