/**
 * `.clip` 가져오기 진입점 — interchange 흐름에 `.clip`을 연결한다.
 *
 * `importStudioClip(file)`이 `.clip` 파일을 읽어 Studio 편집 가능 요소로 바꾼 뒤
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
import type { El } from "../studio-element-model";
import type { LayerGroup } from "../layer/layers";
import {
  convertClipDocumentToStudioElements,
  type StudioClipConvertResult,
  type StudioClipConvertSkipEntry,
} from "./clip-convert";
import type { StudioClipRgbaEncoder } from "./clip-image-convert";
import type { StudioClipLayerMedia } from "./clip-layer-picture";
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
      readonly signal?: AbortSignal;
      readonly pixelSink: (delivery: ClipPixelDelivery) => void | Promise<void>;
    },
  ) => Promise<ClipDocumentImportResult>;
  /** RGBA → 데이터 URL PNG 인코더 주입(테스트에서 스텁으로 바꾼다). */
  readonly encodeRgba?: StudioClipRgbaEncoder;
  readonly limits?: Partial<ClipDocumentLimits>;
  readonly signal?: AbortSignal;
}

export interface StudioClipImportResult {
  readonly fileName: string;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  /** 새 페이지로 가져올 때 배경이 될 용지. 지금 페이지에 얹을 때는 쓰지 않는다. */
  readonly paper: StudioClipConvertResult["paper"];
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly skipped: readonly StudioClipConvertSkipEntry[];
  readonly summary: StudioClipConvertResult["summary"];
  /** 코덱이 남긴 보존 알림(한글 메시지). */
  readonly codecWarnings: readonly string[];
  /** 코덱이 읽지 못한 것(한글 메시지). 해석하지 않기로 한 것은 `skipped`가 알린다. */
  readonly codecUnsupported: readonly string[];
  /** 원본 파일(프로젝트에 보관하지 않고 결과에만 들고 간다). */
  readonly originalFile: File;
  readonly lossPreview: StudioInterchangeLossPreviewInput;
}

/**
 * RGBA 버퍼를 데이터 URL PNG로 인코딩한다. 메인 스레드 캔버스를 쓴다(PSD 가져오기와
 * 같은 방식 — 원본 픽셀을 무손실 PNG로 한 번만 인코딩한다).
 */
export async function encodeClipRgbaToDataUrl(
  rgba: Uint8Array,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<string> {
  if (typeof document === "undefined") {
    throw new StudioClipImportError("이 환경에서는 이미지 인코딩을 할 수 없어요.", "decode");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new StudioClipImportError("캔버스 2D 컨텍스트를 만들지 못했어요.", "decode");
  }
  context.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return encodeStudioLosslessCanvasSource(canvas, signal);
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
 * 코덱이 읽지 못한 것. 해석하지 않기로 한 것(벡터 그리기, 보정 적용 따위)은 뺀다: 변환기가 옮겼거나 `skipped`로 알리므로, 함께 적으면 옮긴 것까지
 * 빠졌다고 말하게 된다.
 */
function unexpectedUnsupported(document: ClipDocumentImportResult): ClipDocumentImportResult["unsupported"] {
  return document.unsupported.filter(({ code }) => !CLIP_BY_DESIGN_UNSUPPORTED_CODES.has(code));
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
  converted: Pick<StudioClipConvertResult, "paper" | "elements" | "skipped" | "summary">,
  options: { readonly canvasWidth: number; readonly maxEmbeddedBytes: number },
): StudioInterchangeLossPreviewInput {
  const scale = Math.min(1, options.canvasWidth / Math.max(1, document.canvas.width));
  const displayedWidth = Math.max(1, Math.round(document.canvas.width * scale));
  const displayedHeight = Math.max(1, Math.round(document.canvas.height * scale));
  const constraints: StudioInterchangeLossConstraint[] = [];

  // 코덱 진단(경고·미지원)은 코드별로 묶어 한 줄로 보여 준다.
  const codecGroups = new Map<string, { first: string; count: number }>();
  for (const issue of [...document.warnings, ...unexpectedUnsupported(document)]) {
    const current = codecGroups.get(issue.code);
    if (current) current.count += 1;
    else codecGroups.set(issue.code, { first: issue.message, count: 1 });
  }
  for (const [code, group] of codecGroups) {
    const isUnsupported = document.unsupported.some((issue) => issue.code === code);
    constraints.push({
      category: "editability",
      severity: isUnsupported ? "warning" : "notice",
      message: group.count > 1
        ? `${group.first} · 같은 유형 ${group.count.toLocaleString("ko-KR")}건`
        : group.first,
    });
  }

  for (const message of groupSkippedLayers(converted.skipped)) {
    constraints.push({ category: "editability", severity: "warning", message });
  }

  if (converted.paper !== null && (converted.paper.element !== null || converted.paper.color !== "#ffffff")) {
    constraints.push({
      category: "editability",
      severity: "notice",
      message: `${converted.paper.element === null ? "용지의 색은 페이지 배경으로 옮겨요." : "합성 모드나 색조 보정이 용지에도 걸려서, 용지와 같은 색의 잠긴 사각형을 맨 아래에 놓아요."} 지금 페이지에 얹을 때는 용지를 가져오지 않아요.`,
    });
  }

  constraints.push({
    category: "editability",
    severity: "notice",
    message: "원본 .clip 파일은 프로젝트에 보관되지 않아요. CSP에서 다시 열려면 원본 파일을 따로 보관해 주세요.",
  });

  const embeddedBytes = converted.elements.reduce((total, element) => {
    const image = element as { readonly src?: unknown; readonly maskSrc?: unknown };
    return total
      + (typeof image.src === "string" ? image.src.length : 0)
      + (typeof image.maskSrc === "string" ? image.maskSrc.length : 0);
  }, 0);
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
      }));
    document = await readClipDocument(bytes, {
      limits: options.limits,
      signal: options.signal,
      pixelSink,
    });
  } catch (cause) {
    throw resolveClipDocumentError(cause);
  }
  throwIfAborted(options.signal);
  const encodeRgba: StudioClipRgbaEncoder = options.encodeRgba
    ?? ((rgba, width, height) => encodeClipRgbaToDataUrl(rgba, width, height, options.signal));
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
  return {
    fileName,
    sourceWidth: document.canvas.width,
    sourceHeight: document.canvas.height,
    canvasWidth: Math.max(1, Math.round(document.canvas.width * scale)),
    canvasHeight: Math.max(1, Math.round(document.canvas.height * scale)),
    paper: converted.paper,
    elements: converted.elements,
    groups: converted.groups,
    skipped: converted.skipped,
    summary: converted.summary,
    codecWarnings: document.warnings.map((issue) => issue.message),
    codecUnsupported: unexpectedUnsupported(document).map((issue) => issue.message),
    originalFile: options.originalFile,
    lossPreview: createStudioClipImportLossPreview(fileName, document, converted, {
      canvasWidth: options.canvasWidth,
      maxEmbeddedBytes: options.maxEmbeddedBytes,
    }),
  };
}

/** `.clip` 파일 1개를 읽어 편집 가능 요소로 바꾼다. */
export async function importStudioClip(
  file: File,
  options: StudioClipImportOptions,
): Promise<StudioClipImportResult> {
  throwIfAborted(options.signal);
  const bytes = new Uint8Array(await file.arrayBuffer());
  return importStudioClipBytes(bytes, file.name, { ...options, originalFile: file });
}
