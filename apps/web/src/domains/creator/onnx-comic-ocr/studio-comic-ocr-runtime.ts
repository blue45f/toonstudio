/**
 * 기기 안 만화 글자 인식의 브라우저 연결부. 이 폴더에서 DOM(이미지·캔버스)과 ONNX Runtime을 만지는 모듈은 이것뿐이다.
 * 대사 OCR 가져오기(lettering)가 쓸 때 import()로만 불러오므로, 이 모듈·ONNX Runtime·모델은 스튜디오 진입 그래프에
 * 들어가지 않는다. 그림은 기기를 떠나지 않는다.
 *
 * - readStudioComicOcrImage: 그림 src를 읽어 자연 좌표의 글자 덩어리·줄·신뢰도를 낸다(studio-comic-ocr-pipeline.ts).
 * - eraseStudioComicOcrBlocks: 읽은 덩어리의 원문을 지운 PNG data URL을 만든다. 지우는 자리와 방법은
 *   studio-comic-ocr-erase.ts의 계획을 따른다(말풍선 안 평평한 바탕은 단색, 그 밖은 내용 인식 채우기).
 *
 * 모델 실행: 검출기·인식기마다 공급자를 하나씩 만든다(WASM, 하드웨어 캐스케이드 없음, 고정 ONNX 런타임). 호출은
 * 엄격히 차례로 하고 요청마다 epoch를 올린다(겹친 호출은 공급자가 지난 결과로 버린다). 검출이 끝나면 검출기 세션을
 * 놓은 뒤 인식을 시작하고, 작업이 끝나면(실패·취소 포함) 두 공급자를 모두 놓는다. WASM 힙은 줄지 않으므로 세션을
 * 작업보다 오래 쥐지 않는다. 모델 바이트(약 24.5MB)와 사전은 로더가 페이지 수명 동안 기억한다.
 *
 * 픽셀 읽기(조각·영역·글줄)는 모두 불투명 흰 바탕 위에 그린다. 모델 전처리는 알파를 쓰지 않으므로, 바탕이 없으면
 * 투명 픽셀(0,0,0,0)이 검은 잉크로 읽힌다. 지우기 캔버스는 원본 알파를 지키려고 바탕 없이 그린다.
 *
 * 오류: 그림을 디코드하지 못하거나 캔버스가 다른 출처 그림으로 오염되면 unreadable, 캔버스(2D 문맥·픽셀 버퍼)나
 * WASM 메모리를 잡지 못하면 memory, 모델·사전·ONNX 런타임(청크와 세션을 만들 때 받는 WASM)을 받지 못하면 modelLoad,
 * 모델 길이·SHA-256·사전·텐서 이름이 등록 정보와 다르면 modelIntegrity, 지운 그림을 PNG로 만들지 못하면 encode(오염된
 * 캔버스의 SecurityError는 unreadable), 팀 에셋·연결된 3D 원본 src는 그림 로더에 넘기지 않고 teamAsset·linked3d,
 * 그 밖의 실행 실패는 inference. 취소는 표준 AbortError(신호의 취소 사유)로 끝난다.
 */
import { contentAwareFillPixelsAsync } from "../fill/content-aware-fill";
import {
  createStudioOnnxInferenceProvider,
  StudioOnnxInferenceError,
  type StudioOnnxInferenceErrorCode,
  type StudioOnnxInferenceProvider,
  type StudioOnnxRuntimeLoader,
  type StudioOnnxTensorValue,
} from "../studio-onnx-inference-provider";
import {
  loadStudioComicOcrDetectorBytes,
  loadStudioComicOcrDictionaryBytes,
  loadStudioComicOcrRecognizerBytes,
  loadStudioOnnxForegroundRuntime,
} from "../studio-onnx-runtime-assets";
import {
  createStudioPixelEditCanvas,
  encodeStudioPixelEditResultPng,
  loadStudioPixelEditImage,
  yieldStudioPixelEditMainThread,
} from "../studio-legacy-editor-runtime-helpers";
import {
  fillStudioComicOcrMask,
  planStudioComicOcrErase,
  refineStudioComicOcrFreeTextMask,
  studioComicOcrMaskImageData,
  studioComicOcrSolidFillFor,
  type StudioComicOcrErasePlan,
} from "./studio-comic-ocr-erase";
import { studioComicOcrReservedSourceCode } from "./studio-comic-ocr-geometry";
import {
  createStudioComicOcrModelRegistry,
  STUDIO_COMIC_OCR_CLASS_COUNT,
  STUDIO_COMIC_OCR_CTC_STEPS,
  STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR,
  STUDIO_COMIC_OCR_DETECTOR_QUERIES,
  STUDIO_COMIC_OCR_DETECTOR_TENSORS,
  STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR,
  STUDIO_COMIC_OCR_RECOGNIZER_TENSORS,
} from "./studio-comic-ocr-models";
import {
  isStudioComicOcrMemoryFailure,
  runStudioComicOcrPipeline,
  toStudioComicOcrFailure,
  type StudioComicOcrDetectorOutput,
  type StudioComicOcrPipelineDeps,
  type StudioComicOcrPixelSize,
} from "./studio-comic-ocr-pipeline";
import { buildStudioComicOcrVocabulary, parseStudioComicOcrDictionary } from "./studio-comic-ocr-recognize";
import {
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  isStudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrBox,
  type StudioComicOcrErrorCode,
  type StudioComicOcrProgress,
  type StudioComicOcrResult,
  type StudioComicOcrSlice,
} from "./studio-comic-ocr-types";

const DETECTOR_SIZE = STUDIO_COMIC_OCR_LIMITS.detectorSize;
const LINE_HEIGHT = STUDIO_COMIC_OCR_LIMITS.lineHeight;

/** 읽기 선택 사항. */
export interface StudioComicOcrReadOptions {
  readonly signal?: AbortSignal;
  onProgress?(progress: StudioComicOcrProgress): void;
}

/** 지우기 선택 사항. */
export interface StudioComicOcrEraseOptions {
  readonly signal?: AbortSignal;
}

/** 지운 결과: 새 src(지울 것이 없으면 원래 src)와 그 그림의 자연 크기. */
export interface StudioComicOcrErasedImage {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/** 지우기 캔버스(자연 크기, 원본 그대로). */
export interface StudioComicOcrEraseSurface {
  /** crop(자연 좌표 정수 영역)의 RGBA. */
  read(crop: StudioComicOcrBox): Uint8ClampedArray;
  /** crop 위치에 같은 크기의 RGBA를 쓴다. */
  write(crop: StudioComicOcrBox, rgba: Uint8ClampedArray): void;
  /** PNG data URL로 만든다. 성공하면 캔버스는 새 src의 래스터 캐시가 쥐므로 놓지 않는다. */
  encodePng(signal?: AbortSignal): Promise<string>;
  /** 인코딩하지 않고 끝낼 때 픽셀 저장소를 놓는다. */
  release(): void;
}

/** 디코드한 그림. 실패는 StudioComicOcrError(unreadable 등)로 던진다. */
export interface StudioComicOcrRuntimeImage {
  /** 자연 너비(px). */
  readonly width: number;
  /** 자연 높이(px). */
  readonly height: number;
  /** 자연 좌표 정수 영역 box를 targetWidth × targetHeight로 늘이거나 줄여 불투명 흰 바탕 위에 그린 RGBA. */
  readScaled(box: StudioComicOcrBox, targetWidth: number, targetHeight: number): Uint8ClampedArray;
  /** 그림을 자연 크기 그대로 그린 지우기 캔버스를 연다(픽셀 상한 검사를 마친 뒤에만 부른다). */
  openEraseSurface(): StudioComicOcrEraseSurface;
}

/**
 * 런타임 의존성. 기본값은 브라우저 캔버스·번들 자산·고정 ONNX 런타임이고, 시험은 가짜로 바꿔 끼운다. 바이트
 * 로더는 이 작업의 취소 신호를 받는다(그 작업만 기다리던 공유 내려받기를 끊을 수 있게).
 */
export interface StudioComicOcrRuntimeDeps {
  readonly loadImage: (src: string, signal?: AbortSignal) => Promise<StudioComicOcrRuntimeImage>;
  readonly loadRuntime: StudioOnnxRuntimeLoader;
  readonly loadDetectorBytes: (signal?: AbortSignal) => Promise<Uint8Array>;
  readonly loadRecognizerBytes: (signal?: AbortSignal) => Promise<Uint8Array>;
  readonly loadDictionaryBytes: (signal?: AbortSignal) => Promise<Uint8Array>;
  readonly yieldControl: () => Promise<void>;
  readonly now: () => number;
}

export interface StudioComicOcrRuntime {
  readImage(src: string, options?: StudioComicOcrReadOptions): Promise<StudioComicOcrResult>;
  eraseBlocks(
    src: string,
    blocks: readonly StudioComicOcrBlock[],
    options?: StudioComicOcrEraseOptions,
  ): Promise<StudioComicOcrErasedImage>;
}

/** 이 모듈이 쓰는 2D 문맥 기능. 브라우저 CanvasRenderingContext2D가 그대로 맞고, 시험은 기록하는 가짜를 넘긴다. */
export interface StudioComicOcrDrawingContext<Source> {
  fillStyle: string | CanvasGradient | CanvasPattern;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: ImageSmoothingQuality;
  fillRect(x: number, y: number, width: number, height: number): void;
  drawImage(
    source: Source,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  getImageData(sx: number, sy: number, sw: number, sh: number): { readonly data: Uint8ClampedArray };
}

function withCause(error: StudioComicOcrError, cause: unknown): StudioComicOcrError {
  Object.defineProperty(error, "cause", { configurable: true, value: cause });
  return error;
}

function isSecurityError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "SecurityError";
}

function isAbortError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === "AbortError";
}

/** 공급자 오류 코드 → 사용자 문구 사유. 여기에 없는 코드(잘못된 출력 등)는 원인을 보고 정한다(providerFailureCode). */
const PROVIDER_FAILURE_CODES: Readonly<Partial<Record<StudioOnnxInferenceErrorCode, StudioComicOcrErrorCode>>> = {
  "model-load-failed": "modelLoad",
  "model-byte-budget-exceeded": "modelIntegrity",
  "model-digest-mismatch": "modelIntegrity",
  "model-schema-mismatch": "modelIntegrity",
};

/**
 * ONNX 런타임이 세션을 만들며 WASM 백엔드를 준비하다 실패한 원인(ORT의 "no available backend found. ERR: [wasm] …")
 * 가운데 받기 실패: 붙임 모듈(.mjs) 동적 가져오기 실패, .wasm 받기 실패(Emscripten "both async and sync fetching of
 * the wasm failed", "failed to asynchronously prepare wasm"), 망가진 내려받기의 WebAssembly 컴파일 실패.
 */
const RUNTIME_DOWNLOAD_FAILURE =
  /dynamically imported module|importing a module script failed|failed to fetch|networkerror|load failed|fetching of the wasm|prepare wasm|compileerror|webassembly\.(?:instantiate|compile)/iu;

/** 원인 사슬(cause를 따라 깊이 4까지). */
function causeChain(cause: unknown): unknown[] {
  const chain: unknown[] = [];
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current !== undefined && current !== null; depth += 1) {
    chain.push(current);
    current = current instanceof Error ? Reflect.get(current, "cause") : undefined;
  }
  return chain;
}

function causeText(chain: readonly unknown[]): string {
  return chain.map((entry) => (entry instanceof Error ? `${entry.name}: ${entry.message}` : String(entry))).join(" <- ");
}

/**
 * 표에 없는 공급자 오류의 사유: 원인이 메모리 할당 실패면 memory, 세션을 만들다 ONNX 런타임 WASM을 받거나
 * 컴파일하지 못했으면 modelLoad(망을 확인할 일이다), 그 밖에는 inference.
 */
function providerFailureCode(error: StudioOnnxInferenceError): StudioComicOcrErrorCode {
  const mapped = PROVIDER_FAILURE_CODES[error.code];
  if (mapped) return mapped;
  const chain = causeChain(Reflect.get(error, "cause"));
  if (chain.some(isStudioComicOcrMemoryFailure)) return "memory";
  if (error.code === "session-create-failed" && RUNTIME_DOWNLOAD_FAILURE.test(causeText(chain))) return "modelLoad";
  return "inference";
}

/** 런타임 밖으로 내보낼 오류. 공급자 오류와 오염된 캔버스를 사유로 바꾸고, 나머지는 파이프라인 규칙을 따른다. */
function toRuntimeFailure(cause: unknown): Error {
  if (cause instanceof StudioOnnxInferenceError && cause.code !== "aborted") {
    return withCause(new StudioComicOcrError(providerFailureCode(cause)), cause);
  }
  if (isSecurityError(cause)) return withCause(new StudioComicOcrError("unreadable"), cause);
  return toStudioComicOcrFailure(cause);
}

/** PNG 인코딩 실패: 취소와 글자 인식 오류는 그대로, 오염된 캔버스는 unreadable, 그 밖(toBlob null 등)은 encode. */
function toEncodeFailure(cause: unknown): unknown {
  if (isAbortError(cause) || isStudioComicOcrError(cause)) return cause;
  if (isSecurityError(cause)) return withCause(new StudioComicOcrError("unreadable"), cause);
  return withCause(new StudioComicOcrError("encode"), cause);
}

/**
 * 캔버스 픽셀 버퍼를 읽거나 만든다. 다른 출처 그림으로 오염된 캔버스(SecurityError)는 unreadable, 픽셀 버퍼를 잡지
 * 못하면(브라우저의 "Out of memory at ImageData creation" 같은 RangeError) memory.
 */
function readCanvasPixels<T>(read: () => T): T {
  try {
    return read();
  } catch (cause) {
    if (isSecurityError(cause)) throw withCause(new StudioComicOcrError("unreadable"), cause);
    if (cause instanceof RangeError || isStudioComicOcrMemoryFailure(cause)) {
      throw withCause(new StudioComicOcrError("memory"), cause);
    }
    throw cause;
  }
}

/**
 * 자연 좌표 정수 영역 box를 문맥(targetWidth × targetHeight 캔버스)에 불투명 흰 바탕을 먼저 칠한 뒤 고품질 보간으로
 * 늘이거나 줄여 그리고 RGBA를 읽는다. 오염된 캔버스면 StudioComicOcrError("unreadable").
 */
export function drawStudioComicOcrRegion<Source>(
  context: StudioComicOcrDrawingContext<Source>,
  source: Source,
  box: StudioComicOcrBox,
  targetWidth: number,
  targetHeight: number,
): Uint8ClampedArray {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1, 0, 0, targetWidth, targetHeight);
  return readCanvasPixels(() => context.getImageData(0, 0, targetWidth, targetHeight).data);
}

function assertDrawableBox(box: StudioComicOcrBox, width: number, height: number): void {
  const values = [box.x1, box.y1, box.x2, box.y2];
  if (!values.every(Number.isSafeInteger) || box.x1 < 0 || box.y1 < 0 || box.x2 > width || box.y2 > height
    || box.x2 <= box.x1 || box.y2 <= box.y1) {
    throw new RangeError("글자 인식에 쓸 영역이 그림 안의 정수 상자가 아니에요.");
  }
}

/**
 * 다 쓰면 픽셀 저장소를 바로 놓는 작업 캔버스(자주 읽기)로 work를 돌린다. 2D 문맥을 얻지 못하면(iOS 캔버스 메모리
 * 한도 등) memory.
 */
function withScratchContext<T>(width: number, height: number, work: (context: CanvasRenderingContext2D) => T): T {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new StudioComicOcrError("memory");
    return work(context);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function openBrowserEraseSurface(image: HTMLImageElement, width: number, height: number): StudioComicOcrEraseSurface {
  // 자연 크기 캔버스(최대 4096²)의 2D 문맥을 얻지 못하면 기기 캔버스 메모리가 모자란 것이다.
  const made = createStudioPixelEditCanvas(width, height);
  if (!made) throw new StudioComicOcrError("memory");
  const { canvas, ctx } = made;
  const release = () => {
    canvas.width = 0;
    canvas.height = 0;
  };
  try {
    ctx.drawImage(image, 0, 0, width, height);
  } catch (cause) {
    release();
    throw cause;
  }
  return {
    read: (crop) => readCanvasPixels(() => ctx.getImageData(crop.x1, crop.y1, crop.x2 - crop.x1, crop.y2 - crop.y1).data),
    write(crop, rgba) {
      const pixels = readCanvasPixels(() => ctx.createImageData(crop.x2 - crop.x1, crop.y2 - crop.y1));
      pixels.data.set(rgba);
      ctx.putImageData(pixels, crop.x1, crop.y1);
    },
    encodePng: (signal) => encodeStudioPixelEditResultPng(canvas, signal),
    release,
  };
}

/** 브라우저에서 그림을 디코드한다(data URL이 아니면 crossOrigin anonymous로 받는다). 실패는 unreadable. */
async function loadBrowserImage(src: string, signal?: AbortSignal): Promise<StudioComicOcrRuntimeImage> {
  let image: HTMLImageElement;
  try {
    image = await loadStudioPixelEditImage(src, signal);
  } catch (cause) {
    signal?.throwIfAborted();
    throw withCause(new StudioComicOcrError("unreadable"), cause);
  }
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  return {
    width,
    height,
    readScaled(box, targetWidth, targetHeight) {
      assertDrawableBox(box, width, height);
      return withScratchContext(targetWidth, targetHeight, (context) =>
        drawStudioComicOcrRegion(context, image, box, targetWidth, targetHeight));
    },
    openEraseSurface: () => openBrowserEraseSurface(image, width, height),
  };
}

/** 이름 있는 모델 출력을 꺼낸다(공급자가 이미 모양을 확인했지만 타입을 좁히려고 다시 본다). */
function outputData(outputs: Readonly<Record<string, StudioOnnxTensorValue>>, name: string): StudioOnnxTensorValue["data"] {
  const value: StudioOnnxTensorValue | undefined = outputs[name];
  if (value === undefined) throw new RangeError(`글자 인식 모델 출력(${name})이 없어요.`);
  return value.data;
}

function float32Output(outputs: Readonly<Record<string, StudioOnnxTensorValue>>, name: string, length: number): Float32Array {
  const data = outputData(outputs, name);
  if (!(data instanceof Float32Array) || data.length !== length) {
    throw new RangeError(`글자 인식 모델 출력(${name})의 형식이 달라요.`);
  }
  return data;
}

function int32Output(outputs: Readonly<Record<string, StudioOnnxTensorValue>>, name: string, length: number): Int32Array {
  const data = outputData(outputs, name);
  if (!(data instanceof Int32Array) || data.length !== length) {
    throw new RangeError(`글자 인식 모델 출력(${name})의 형식이 달라요.`);
  }
  return data;
}

/**
 * 공유 작업(페이지 수명 동안 기억하는 모델·사전 내려받기)은 그대로 두고, 이 호출만 취소되면 바로 그만 기다린다.
 * 로더가 신호를 받지 않으므로 이렇게 하지 않으면 첫 내려받기(약 25MB) 동안 취소가 늦게 듣는다.
 */
function awaitWithAbort<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      const reason: unknown = signal.reason;
      reject(reason);
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (cause: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(cause);
      },
    );
  });
}

/** 정리(세션·공급자 해제)는 끝까지 하되, 실패해도 읽기 결과나 원래 오류를 가리지 않는다. */
async function settleQuietly(work: readonly Promise<unknown>[]): Promise<void> {
  await Promise.allSettled(work);
}

/** 한 작업(읽기 한 번) 동안의 두 모델. */
interface StudioComicOcrModels {
  detect(images: Float32Array, size: StudioComicOcrPixelSize): Promise<StudioComicOcrDetectorOutput>;
  releaseDetector(): Promise<void>;
  recognize(x: Float32Array): Promise<Float32Array>;
  dispose(): Promise<void>;
}

function openStudioComicOcrModels(deps: StudioComicOcrRuntimeDeps, signal: AbortSignal | undefined): StudioComicOcrModels {
  const loadRuntime: StudioOnnxRuntimeLoader = () =>
    deps.loadRuntime().catch((cause: unknown) => {
      throw withCause(new StudioComicOcrError("modelLoad"), cause);
    });
  const createProvider = (model: "detector" | "recognizer"): StudioOnnxInferenceProvider =>
    createStudioOnnxInferenceProvider({
      registry: createStudioComicOcrModelRegistry(),
      executionProvider: "wasm",
      hardwareCascade: false,
      // 한국어 인식기의 미사용 상수 경고가 WASM의 표준 오류로 출력된다. 이 세션에서만 오류 이상을 기록한다.
      sessionLogSeverityLevel: model === "recognizer" ? 3 : undefined,
      loadRuntime,
    });
  const detector = createProvider("detector");
  const recognizer = createProvider("recognizer");
  let request = 0;

  const infer = async (
    provider: StudioOnnxInferenceProvider,
    descriptor: { readonly id: string; readonly version: string },
    loadBytes: (signal?: AbortSignal) => Promise<Uint8Array>,
    inputs: readonly StudioOnnxTensorValue[],
  ): Promise<Readonly<Record<string, StudioOnnxTensorValue>>> => {
    signal?.throwIfAborted();
    // 로더는 바이트를 페이지 수명 동안 기억하므로 두 번째부터는 바로 끝난다. 받기 실패는 이미 사유가 붙어 있다.
    // 이 작업만 기다리던 내려받기는 취소되면 로더가 끊는다(신호를 받지 않는 로더도 여기서 바로 그만 기다린다).
    const bytes = await awaitWithAbort(loadBytes(signal), signal);
    signal?.throwIfAborted();
    request += 1;
    const epoch = Object.freeze({ request, stroke: 0, document: 0 });
    try {
      provider.setEpoch(epoch);
      const result = await provider.infer({
        modelId: descriptor.id,
        version: descriptor.version,
        source: Object.freeze({ kind: "bytes" as const, bytes }),
        epoch,
        inputs,
        ...(signal ? { signal } : {}),
      });
      return result.outputs;
    } catch (cause) {
      signal?.throwIfAborted();
      throw toRuntimeFailure(cause);
    }
  };

  return {
    async detect(images, size) {
      const outputs = await infer(detector, STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR, deps.loadDetectorBytes, [
        { name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.images, elementType: "float32", dims: [1, 3, DETECTOR_SIZE, DETECTOR_SIZE], data: images },
        // orig_target_sizes는 [너비, 높이] 순서다. 상자가 조각 원래 픽셀 단위로 나온다.
        { name: STUDIO_COMIC_OCR_DETECTOR_TENSORS.origTargetSizes, elementType: "int32", dims: [1, 2], data: Int32Array.of(size.width, size.height) },
      ]);
      return {
        labels: int32Output(outputs, STUDIO_COMIC_OCR_DETECTOR_TENSORS.labels, STUDIO_COMIC_OCR_DETECTOR_QUERIES),
        boxes: float32Output(outputs, STUDIO_COMIC_OCR_DETECTOR_TENSORS.boxes, STUDIO_COMIC_OCR_DETECTOR_QUERIES * 4),
        scores: float32Output(outputs, STUDIO_COMIC_OCR_DETECTOR_TENSORS.scores, STUDIO_COMIC_OCR_DETECTOR_QUERIES),
      };
    },
    async releaseDetector() {
      await settleQuietly([
        detector.disposeModel(STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR.id, STUDIO_COMIC_OCR_DETECTOR_DESCRIPTOR.version),
      ]);
    },
    async recognize(x) {
      const outputs = await infer(recognizer, STUDIO_COMIC_OCR_RECOGNIZER_DESCRIPTOR, deps.loadRecognizerBytes, [
        { name: STUDIO_COMIC_OCR_RECOGNIZER_TENSORS.input, elementType: "float32", dims: [1, 3, LINE_HEIGHT, STUDIO_COMIC_OCR_LIMITS.lineMaxWidth], data: x },
      ]);
      return float32Output(outputs, STUDIO_COMIC_OCR_RECOGNIZER_TENSORS.output, STUDIO_COMIC_OCR_CTC_STEPS * STUDIO_COMIC_OCR_CLASS_COUNT);
    },
    async dispose() {
      await settleQuietly([detector.dispose(), recognizer.dispose()]);
    },
  };
}

function sliceBox(slice: StudioComicOcrSlice): StudioComicOcrBox {
  return { x1: slice.x, y1: slice.y, x2: slice.x + slice.width, y2: slice.y + slice.height };
}

function pipelineDeps(
  image: StudioComicOcrRuntimeImage,
  models: StudioComicOcrModels,
  vocabulary: readonly string[],
  deps: StudioComicOcrRuntimeDeps,
): StudioComicOcrPipelineDeps {
  return {
    readSlice640: async (slice) => image.readScaled(sliceBox(slice), DETECTOR_SIZE, DETECTOR_SIZE),
    async readRegion(box) {
      const width = box.x2 - box.x1;
      const height = box.y2 - box.y1;
      return { rgba: image.readScaled(box, width, height), width, height };
    },
    readLine: async (box, width) => image.readScaled(box, width, LINE_HEIGHT),
    runDetector: (images, size) => models.detect(images, size),
    releaseDetector: () => models.releaseDetector(),
    runRecognizer: (x) => models.recognize(x),
    vocabulary,
    yieldControl: deps.yieldControl,
    now: deps.now,
  };
}

/**
 * 계획 하나의 crop 픽셀(지우기 캔버스, 원본 알파 그대로)을 지운다. 단색은 그 자리에서 배경 알파를 지켜 칠하고,
 * 내용 인식 채우기는 말풍선 밖 글자의 마스크를 잉크 주변으로 줄인 뒤 마스크 픽셀만 바꾼 새 버퍼로 돌려준다.
 * 다듬은 마스크에 지울 픽셀이 없으면 null(쓸 것이 없다).
 */
async function erasedPixels(
  plan: StudioComicOcrErasePlan,
  block: StudioComicOcrBlock,
  rgba: Uint8ClampedArray,
  yieldControl: () => Promise<void>,
): Promise<Uint8ClampedArray | null> {
  if (plan.mode === "solid") {
    const fill = studioComicOcrSolidFillFor(plan, rgba);
    fillStudioComicOcrMask(rgba, plan.mask, fill, fill.a);
    return rgba;
  }
  const mask = refineStudioComicOcrFreeTextMask(plan, block, rgba);
  if (!mask.includes(255)) return null;
  const filled = await contentAwareFillPixelsAsync(
    { data: rgba, width: plan.width, height: plan.height },
    studioComicOcrMaskImageData(mask, plan.width, plan.height),
    { yieldControl },
  );
  return filled.data;
}

/** 팀 에셋·연결된 3D 원본 src는 그림 로더에 넘기지 않고 그 사유로 거절한다(대상 검사를 건너뛴 호출 대비). */
function assertLoadableSource(src: string): void {
  const reserved = studioComicOcrReservedSourceCode(src);
  if (reserved !== null) throw new StudioComicOcrError(reserved);
}

/** 런타임을 만든다. 사전에서 만든 클래스 표는 이 런타임이 기억한다(만들기 전에 실패하거나 취소되면 다음에 다시 받는다). */
export function createStudioComicOcrRuntime(deps: StudioComicOcrRuntimeDeps): StudioComicOcrRuntime {
  let vocabulary: readonly string[] | null = null;
  // 끝나지 않는 약속을 기억하지 않는다: 내려받기 공유와 취소는 로더가 맡고, 여기서는 만든 클래스 표만 기억한다.
  const loadVocabulary = async (signal: AbortSignal | undefined): Promise<readonly string[]> => {
    if (vocabulary !== null) return vocabulary;
    const bytes = await awaitWithAbort(deps.loadDictionaryBytes(signal), signal);
    vocabulary ??= buildStudioComicOcrVocabulary(parseStudioComicOcrDictionary(bytes));
    return vocabulary;
  };

  async function readImage(src: string, options: StudioComicOcrReadOptions = {}): Promise<StudioComicOcrResult> {
    const { signal } = options;
    try {
      signal?.throwIfAborted();
      assertLoadableSource(src);
      // 그림을 먼저 디코드한다: 읽을 수 없는 그림이면 사전·모델을 받기 전에 그 사유로 끝낸다.
      const image = await deps.loadImage(src, signal);
      signal?.throwIfAborted();
      const classes = await loadVocabulary(signal);
      signal?.throwIfAborted();
      const models = openStudioComicOcrModels(deps, signal);
      try {
        return await runStudioComicOcrPipeline(
          { width: image.width, height: image.height },
          pipelineDeps(image, models, classes, deps),
          options,
        );
      } finally {
        await models.dispose();
      }
    } catch (cause) {
      signal?.throwIfAborted();
      throw toRuntimeFailure(cause);
    }
  }

  async function eraseBlocks(
    src: string,
    blocks: readonly StudioComicOcrBlock[],
    options: StudioComicOcrEraseOptions = {},
  ): Promise<StudioComicOcrErasedImage> {
    const { signal } = options;
    // 채우기 중간에도 취소가 듣도록, 양보할 때마다 신호를 확인한다.
    const yieldControl = async () => {
      await deps.yieldControl();
      signal?.throwIfAborted();
    };
    try {
      signal?.throwIfAborted();
      assertLoadableSource(src);
      const image = await deps.loadImage(src, signal);
      signal?.throwIfAborted();
      const { width, height } = image;
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
        throw new StudioComicOcrError("unreadable");
      }
      const pixels = width * height;
      if (pixels > STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels) {
        throw new StudioComicOcrError("tooLargeErase", { pixels, limit: STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels });
      }
      const work = blocks
        .map((block) => ({ block, plan: planStudioComicOcrErase(block, width, height) }))
        .filter(({ plan }) => plan.mask.includes(255));
      if (work.length === 0) return { src, width, height };
      const surface = image.openEraseSurface();
      let encoded = false;
      try {
        let changed = false;
        for (const { block, plan } of work) {
          signal?.throwIfAborted();
          const pixels = await erasedPixels(plan, block, surface.read(plan.crop), yieldControl);
          if (pixels !== null) {
            surface.write(plan.crop, pixels);
            changed = true;
          }
          await yieldControl();
        }
        if (!changed) return { src, width, height };
        let erased: string;
        try {
          erased = await surface.encodePng(signal);
        } catch (cause) {
          signal?.throwIfAborted();
          throw toEncodeFailure(cause);
        }
        encoded = true;
        return { src: erased, width, height };
      } finally {
        if (!encoded) surface.release();
      }
    } catch (cause) {
      signal?.throwIfAborted();
      throw toRuntimeFailure(cause);
    }
  }

  return { readImage, eraseBlocks };
}

const browserRuntime = createStudioComicOcrRuntime({
  loadImage: loadBrowserImage,
  loadRuntime: loadStudioOnnxForegroundRuntime,
  loadDetectorBytes: loadStudioComicOcrDetectorBytes,
  loadRecognizerBytes: loadStudioComicOcrRecognizerBytes,
  loadDictionaryBytes: loadStudioComicOcrDictionaryBytes,
  yieldControl: yieldStudioPixelEditMainThread,
  now: () => performance.now(),
});

/**
 * 그림 src(data URL, 또는 CORS를 허용하는 같은 출처·다른 출처 URL)를 기기 안에서 읽는다. 처음에는 모델 약
 * 24.5MB를 받고, 검출(조각마다 약 1초)과 인식(줄마다 약 0.2초)이 메인 스레드에서 돈다. 진행은 onProgress로
 * 알리고, 취소는 조각·줄 사이에서 듣는다. 결과는 자연 좌표다(페이지 좌표는 studio-comic-ocr-geometry.ts).
 */
export function readStudioComicOcrImage(
  src: string,
  options: StudioComicOcrReadOptions = {},
): Promise<StudioComicOcrResult> {
  return browserRuntime.readImage(src, options);
}

/**
 * 같은 그림(src)에서 읽은 덩어리들의 원문을 지운 PNG data URL과 자연 크기를 돌려준다. 자연 크기 캔버스 하나에서
 * 덩어리마다 studio-comic-ocr-erase.ts의 계획대로 지우고, 덩어리 사이(와 내용 인식 채우기 중간)에서 취소를 듣는다.
 * 지울 픽셀이 없으면 원래 src를 그대로 돌려준다. 자연 픽셀이 eraseMaxPixels(4096²)를 넘으면 tooLargeErase.
 */
export function eraseStudioComicOcrBlocks(
  src: string,
  blocks: readonly StudioComicOcrBlock[],
  options: StudioComicOcrEraseOptions = {},
): Promise<StudioComicOcrErasedImage> {
  return browserRuntime.eraseBlocks(src, blocks, options);
}
