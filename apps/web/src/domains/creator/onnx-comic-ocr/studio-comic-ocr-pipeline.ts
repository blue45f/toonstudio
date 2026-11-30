/**
 * 기기 안 만화 글자 인식 파이프라인(오케스트레이터). 브라우저·모델을 모른다: 픽셀 읽기와 검출기·인식기 실행은
 * 의존성(deps)으로 받는다(브라우저 연결은 studio-comic-ocr-runtime.ts가 맡는다).
 *
 * 순서:
 * 1. 자연 크기를 확인하고(읽을 수 없으면 unreadable, 너무 크면 tooLargeRead) 진행 "loading"을 알린 뒤 조각을 나눈다
 *    (planStudioComicOcrSlices가 조각이 40개를 넘으면 tooLong을 던진다).
 * 2. 조각마다 차례로: 640×640 픽셀 → 전처리 → 검출기(`orig_target_sizes` = 조각 [너비, 높이]) → 해석. 조각 사이에
 *    양보하고 취소를 확인한 뒤 진행 "detect"를 알린다.
 * 3. 모든 조각의 검출을 조각 순서대로 이어 한 번만 합치고(mergeStudioComicOcrDetections), 글자 덩어리로 묶는다.
 * 4. 검출기를 놓는다(releaseDetector). 인식은 그 뒤에만 시작한다(두 모델 세션이 함께 메모리에 있지 않게).
 * 5. 덩어리마다 읽기 영역(글자 상자를 3px 넓히되 말풍선 테두리 앞까지)을 읽어 색을 추정하고 줄과 긴 줄 조각을
 *    나눈다(말풍선 안 글자만 trimSides). 인식 전에 잡음 줄을 버린다: 높이 6px 미만인 줄, 그리고 8px 미만인 줄이
 *    셋보다 많은 덩어리의 그 줄들(스크린톤 점 줄). 그런 점 줄이 나머지 줄의 두 배 이상이면 덩어리 전체가 스크린톤을
 *    글자로 잘못 잡은 것이라 모두 버린다. 줄 조각이 64개를 넘는 덩어리도 인식하지 않고 건너뛴다. 남은 줄 조각이
 *    그림 전체에서 600개를 넘으면 tooLong.
 * 6. 줄 조각마다 엄격히 차례로(겹치는 호출 없이): 높이 48 글줄 픽셀 → 덩어리 배경색에 가까운 픽셀 맞추기 →
 *    전처리 → 인식기 → CTC 해독 → 정리. 조각 사이에 양보하고 취소를 확인한 뒤 진행 "read"를 알린다.
 * 7. 빈 글이거나 신뢰도가 0.2보다 낮은 조각은 버리고, 긴 줄 조각들의 글은 " "로 잇는다. 글자·숫자가 없는 줄은
 *    말줄임·물음·느낌·물결·줄표 같은 문장부호로만 된 줄이 아니면 버린다. 남은 줄이 없는 덩어리는 skippedEmpty로
 *    세고 결과에서 뺀다. 남은 덩어리가 하나도 없으면 noText.
 *
 * 좌표는 모두 자연 좌표다(줄 상자는 영역 좌표에 영역 원점을 더해 옮긴다. 지우기가 줄 상자를 쓴다). 취소는
 * 표준 AbortError(신호의 취소 사유)로, 글자 인식 오류는 그대로, 메모리 할당 실패는 StudioComicOcrError("memory")로,
 * 그 밖의 예기치 않은 오류(순수 모듈의 RangeError 등)는 StudioComicOcrError("inference")로 끝낸다. 의존성은 자기
 * 실패를 이미 글자 인식 오류로 바꿔 던져야 한다.
 */
import {
  mergeStudioComicOcrDetections,
  parseStudioComicOcrDetections,
  planStudioComicOcrSlices,
  preprocessStudioComicOcrDetectorRgba,
} from "./studio-comic-ocr-detect";
import { estimateStudioComicOcrColors } from "./studio-comic-ocr-colors";
import {
  groupStudioComicOcrTextBlocks,
  splitStudioComicOcrLines,
  splitStudioComicOcrWideLine,
  toStudioComicOcrGray,
} from "./studio-comic-ocr-layout";
import {
  decodeStudioComicOcrCtc,
  normalizeStudioComicOcrText,
  planStudioComicOcrLineResize,
  preprocessStudioComicOcrLineRgba,
  snapStudioComicOcrLineBackground,
} from "./studio-comic-ocr-recognize";
import {
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  isStudioComicOcrError,
  type StudioComicOcrBlock,
  type StudioComicOcrBlockPlan,
  type StudioComicOcrBox,
  type StudioComicOcrColors,
  type StudioComicOcrDetection,
  type StudioComicOcrLine,
  type StudioComicOcrProgress,
  type StudioComicOcrResult,
  type StudioComicOcrRgb,
  type StudioComicOcrSlice,
} from "./studio-comic-ocr-types";

/** 읽기 영역을 글자 상자 바깥으로 넓히는 여백(px). 잉크·바탕 판정에 바탕 여백이 1~2px만 있어도 충분했다. */
const READ_REGION_PAD = 3;
/**
 * 말풍선 테두리 보호: 읽기 영역의 여백은 말풍선 상자를 max(4px, 짧은 변의 6%)만큼 줄인 안쪽을 넘지 않는다
 * (지우기의 테두리 보호와 같은 값). 테두리선이 영역 위아래에 들어오면 한 줄로 잡히기 때문이다.
 */
const OUTLINE_GUARD_MIN = 4;
const OUTLINE_GUARD_RATIO = 0.06;
/**
 * 인식 전에 버리는 잡음 줄(2026-11-30 검토: q80 JPEG 띠에서 스크린톤 덩어리가 6~7px "줄" 25개로 나뉘어 인식기를
 * 약 100번 불렀다). 줄 상자 높이는 위아래 여백(줄 높이의 12%, 최소 2px)을 포함한다.
 */
const JUNK = {
  minLineHeight: 6, // 이보다 낮은 줄 상자는 늘 버린다(잉크 띠가 2px 이하라 글자일 수 없다).
  microLineHeight: 8, // 이보다 낮은 줄 상자가
  microLineCount: 3, // 한 덩어리에 이 수보다 많으면 그 줄들을 모두 버린다(톤 잡음, 말줄임표 한 줄은 남는다).
  toneLineRatio: 2, // 그런 점 줄이 나머지 줄의 이 배수 이상이면 나머지도 톤 사이 그림으로 보고 덩어리째 버린다.
  maxBlockPieces: 64, // 줄 조각이 이보다 많은 덩어리는 인식하지 않고 건너뛴다(그림 전체 상한 600을 지킨다).
} as const;
/** 글자·숫자 없이 이 문장부호와 공백으로만 된 줄은 남긴다(……, ..., ···, ?!, !!, ~, ——). */
const PUNCTUATION_ONLY_LINE = /^[\s.…‥·‧∙⋅?!‼‽¡¿~∼〜\-–—―‐,]+$/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** 메모리 할당 실패 메시지(V8·SpiderMonkey·JavaScriptCore·Emscripten). */
const MEMORY_FAILURE = /out of memory|allocation failed|could not allocate|cannot allocate|cannot enlarge memory|\boom\b/iu;

/** 검출기 출력 한 벌(`labels` int32, `boxes` float32 x1,y1,x2,y2, `scores` float32). */
export interface StudioComicOcrDetectorOutput {
  readonly labels: Int32Array;
  readonly boxes: Float32Array;
  readonly scores: Float32Array;
}

/** 자연 해상도로 읽은 영역 픽셀(RGBA, 행 우선). */
export interface StudioComicOcrRegionPixels {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** 픽셀 크기(그림의 자연 크기, 검출기에 넘기는 조각의 원래 크기 `orig_target_sizes`). */
export interface StudioComicOcrPixelSize {
  readonly width: number;
  readonly height: number;
}

/**
 * 파이프라인 의존성. 픽셀 읽기는 모두 불투명 바탕 위에 그린 RGBA를 돌려줘야 한다(전처리가 알파를 쓰지 않는다).
 * 모든 실패는 글자 인식 오류(StudioComicOcrError) 또는 AbortError로 던진다.
 */
export interface StudioComicOcrPipelineDeps {
  /** 조각(자연 좌표 정수 영역)을 640×640으로 비율을 무시하고 늘이거나 줄인 RGBA. */
  readSlice640(slice: StudioComicOcrSlice): Promise<Uint8ClampedArray>;
  /** 자연 좌표 정수 영역을 자연 해상도 그대로 읽은 RGBA. */
  readRegion(box: StudioComicOcrBox): Promise<StudioComicOcrRegionPixels>;
  /** 자연 좌표 정수 글줄 상자를 width × 48로 늘이거나 줄인 RGBA. */
  readLine(box: StudioComicOcrBox, width: number): Promise<Uint8ClampedArray>;
  /** 검출기를 한 번 돌린다(images: float32 [1,3,640,640], size: 조각의 원래 너비·높이). */
  runDetector(images: Float32Array, size: StudioComicOcrPixelSize): Promise<StudioComicOcrDetectorOutput>;
  /** 검출이 끝난 뒤, 인식을 시작하기 전에 한 번 부른다(검출기 세션을 놓는다). */
  releaseDetector(): Promise<void>;
  /** 인식기를 한 번 돌린다(x: float32 [1,3,48,640]) → 단계별 확률 [80, 클래스 수]. */
  runRecognizer(x: Float32Array): Promise<Float32Array>;
  /** 인식기 클래스 표(["", ...사전, " "]). */
  readonly vocabulary: readonly string[];
  /** 메인 스레드에 양보한다(조각·영역·줄 사이). */
  yieldControl(): Promise<void>;
  /** 밀리초 시각(통계용). */
  now(): number;
}

export interface StudioComicOcrPipelineOptions {
  readonly signal?: AbortSignal;
  onProgress?(progress: StudioComicOcrProgress): void;
}

/** 덩어리 하나의 줄: 자연 좌표 줄 상자와, 인식기에 넣을 조각(긴 줄이 아니면 줄 상자 하나). */
interface PreparedLine {
  readonly box: StudioComicOcrBox;
  readonly pieces: readonly StudioComicOcrBox[];
}

interface PreparedBlock {
  readonly plan: StudioComicOcrBlockPlan;
  readonly colors: StudioComicOcrColors;
  readonly lines: readonly PreparedLine[];
}

interface PieceReading {
  readonly text: string;
  readonly confidence: number;
}

function isAbortError(cause: unknown): cause is Error {
  return cause instanceof Error && cause.name === "AbortError";
}

function withCause(error: StudioComicOcrError, cause: unknown): StudioComicOcrError {
  Object.defineProperty(error, "cause", { configurable: true, value: cause });
  return error;
}

/**
 * 메모리 할당 실패인지: 오류 메시지가 "Array buffer allocation failed", "Out of memory", "could not allocate
 * memory", "Aborted(OOM)" 같은 할당 실패를 말한다(큰 형식 배열·ImageData·WASM 메모리).
 */
export function isStudioComicOcrMemoryFailure(cause: unknown): boolean {
  return cause instanceof Error && MEMORY_FAILURE.test(cause.message);
}

/**
 * 파이프라인 밖으로 내보낼 오류: 취소(AbortError)와 글자 인식 오류는 그대로, 메모리 할당 실패는 원인을 붙인
 * StudioComicOcrError("memory"), 그 밖의 예기치 않은 오류(순수 모듈의 RangeError, 잘못된 모델 출력 등)는 원인을
 * 붙인 StudioComicOcrError("inference")다.
 */
export function toStudioComicOcrFailure(cause: unknown): Error {
  if (isAbortError(cause) || isStudioComicOcrError(cause)) return cause;
  if (isStudioComicOcrMemoryFailure(cause)) return withCause(new StudioComicOcrError("memory"), cause);
  return withCause(new StudioComicOcrError("inference"), cause);
}

function assertReadableSize(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new StudioComicOcrError("unreadable");
  }
  const pixels = width * height;
  if (pixels > STUDIO_COMIC_OCR_LIMITS.readMaxPixels) {
    throw new StudioComicOcrError("tooLargeRead", { pixels, limit: STUDIO_COMIC_OCR_LIMITS.readMaxPixels });
  }
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/**
 * 글자 덩어리를 읽을 영역(자연 좌표 정수 상자, 그림 안, 너비·높이 1 이상). 글자 상자를 사방으로 3px 넓혀 바탕
 * 여백을 두되, 말풍선 안 글자는 말풍선 상자를 max(4px, 짧은 변의 6%)만큼 줄인 안쪽까지만 넓힌다(테두리선을
 * 넣지 않는다). 글자 상자 자체는 줄이지 않는다. 바깥쪽으로 내림·올림하고 그림 안으로 자른다.
 */
export function planStudioComicOcrReadRegion(
  block: Pick<StudioComicOcrBlockPlan, "kind" | "textBox" | "container">,
  imageWidth: number,
  imageHeight: number,
): StudioComicOcrBox {
  const text = block.textBox;
  let limit: StudioComicOcrBox = { x1: 0, y1: 0, x2: imageWidth, y2: imageHeight };
  if (block.kind === "bubble-text" && block.container) {
    const bubble = block.container;
    const guard = Math.max(OUTLINE_GUARD_MIN, OUTLINE_GUARD_RATIO * Math.min(bubble.x2 - bubble.x1, bubble.y2 - bubble.y1));
    limit = { x1: bubble.x1 + guard, y1: bubble.y1 + guard, x2: bubble.x2 - guard, y2: bubble.y2 - guard };
  }
  const x1 = clamp(Math.floor(Math.min(text.x1, Math.max(text.x1 - READ_REGION_PAD, limit.x1))), 0, imageWidth - 1);
  const y1 = clamp(Math.floor(Math.min(text.y1, Math.max(text.y1 - READ_REGION_PAD, limit.y1))), 0, imageHeight - 1);
  const x2 = clamp(Math.ceil(Math.max(text.x2, Math.min(text.x2 + READ_REGION_PAD, limit.x2))), x1 + 1, imageWidth);
  const y2 = clamp(Math.ceil(Math.max(text.y2, Math.min(text.y2 + READ_REGION_PAD, limit.y2))), y1 + 1, imageHeight);
  return { x1, y1, x2, y2 };
}

function offsetBox(box: StudioComicOcrBox, origin: StudioComicOcrBox): StudioComicOcrBox {
  return { x1: origin.x1 + box.x1, y1: origin.y1 + box.y1, x2: origin.x1 + box.x2, y2: origin.y1 + box.y2 };
}

const hasArea = (box: StudioComicOcrBox): boolean => box.x2 - box.x1 >= 1 && box.y2 - box.y1 >= 1;
const boxHeight = (box: StudioComicOcrBox): number => box.y2 - box.y1;

/**
 * 인식하지 않을 잡음 줄을 뺀다. 높이 6px 미만인 줄은 늘 뺀다. 8px 미만인 줄이 셋보다 많으면 스크린톤 점 줄이라 모두
 * 빼고, 그런 줄이 나머지 줄의 두 배 이상이면 덩어리 전체가 톤이라(나머지는 톤 사이의 그림) 빈 목록을 돌려준다
 * (2026-11-30 q80 JPEG 띠: 점 줄 25개와 93px 그림 줄 하나가 "A"로 읽혔다). 말줄임표만 있는 한 줄은 남는다.
 */
function withoutJunkLines(lines: readonly StudioComicOcrBox[]): StudioComicOcrBox[] {
  const micro = lines.filter((line) => boxHeight(line) < JUNK.microLineHeight).length;
  const rest = lines.filter((line) => boxHeight(line) >= JUNK.microLineHeight);
  if (micro > JUNK.microLineCount) return micro >= JUNK.toneLineRatio * rest.length ? [] : rest;
  return lines.filter((line) => boxHeight(line) >= JUNK.minLineHeight);
}

/** 줄 글이 남길 만한지: 글자·숫자가 있거나, 말줄임·물음·느낌·물결·줄표 같은 문장부호로만 되어 있다. */
function isMeaningfulLine(text: string): boolean {
  return LETTER_OR_DIGIT.test(text) || PUNCTUATION_ONLY_LINE.test(text);
}

/** 정렬한 값의 중앙값(짝수 개면 가운데 두 값의 평균). */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const elapsed = (from: number, to: number): number => Math.max(0, Math.round(to - from));

/** 조각마다 검출기를 돌려 자연 좌표 검출을 조각 순서대로 모은다. */
async function detectSlices(
  slices: readonly StudioComicOcrSlice[],
  deps: StudioComicOcrPipelineDeps,
  options: StudioComicOcrPipelineOptions,
): Promise<StudioComicOcrDetection[]> {
  const { signal } = options;
  const detections: StudioComicOcrDetection[] = [];
  for (const [position, slice] of slices.entries()) {
    signal?.throwIfAborted();
    const rgba = await deps.readSlice640(slice);
    const output = await deps.runDetector(preprocessStudioComicOcrDetectorRgba(rgba), {
      width: slice.width,
      height: slice.height,
    });
    detections.push(...parseStudioComicOcrDetections(output.labels, output.boxes, output.scores, slice));
    await deps.yieldControl();
    signal?.throwIfAborted();
    options.onProgress?.({ phase: "detect", done: position + 1, total: slices.length });
  }
  return detections;
}

/** 덩어리마다 영역을 읽어 색·줄·긴 줄 조각을 정한다. 인식할 조각이 상한을 넘으면 그 자리에서 tooLong. */
async function prepareBlocks(
  plans: readonly StudioComicOcrBlockPlan[],
  imageWidth: number,
  imageHeight: number,
  deps: StudioComicOcrPipelineDeps,
  signal: AbortSignal | undefined,
): Promise<PreparedBlock[]> {
  const prepared: PreparedBlock[] = [];
  let pieceCount = 0;
  for (const plan of plans) {
    signal?.throwIfAborted();
    const region = planStudioComicOcrReadRegion(plan, imageWidth, imageHeight);
    const width = region.x2 - region.x1;
    const height = region.y2 - region.y1;
    const pixels = await deps.readRegion(region);
    if (pixels.width !== width || pixels.height !== height) {
      throw new RangeError("읽은 영역 픽셀의 크기가 요청한 영역과 다릅니다.");
    }
    const colors = estimateStudioComicOcrColors(pixels.rgba, width, height);
    const gray = toStudioComicOcrGray(pixels.rgba, width, height);
    const split = splitStudioComicOcrLines(gray, width, height, { trimSides: plan.kind === "bubble-text" }).filter(hasArea);
    const lines = withoutJunkLines(split).map((line): PreparedLine => ({
      box: offsetBox(line, region),
      pieces: splitStudioComicOcrWideLine(gray, width, height, line).filter(hasArea).map((piece) => offsetBox(piece, region)),
    }));
    const pieces = lines.reduce((sum, line) => sum + line.pieces.length, 0);
    if (pieces > JUNK.maxBlockPieces) {
      // 글자 덩어리 하나가 이렇게 많은 줄일 수는 없다(그림을 글자로 잘못 잡은 덩어리). 줄 없이 남겨 건너뛴다.
      prepared.push({ plan, colors, lines: [] });
      await deps.yieldControl();
      continue;
    }
    pieceCount += pieces;
    if (pieceCount > STUDIO_COMIC_OCR_LIMITS.maxLines) {
      throw new StudioComicOcrError("tooLong", { lines: pieceCount, limit: STUDIO_COMIC_OCR_LIMITS.maxLines });
    }
    prepared.push({ plan, colors, lines });
    await deps.yieldControl();
  }
  return prepared;
}

/**
 * 줄 조각 하나를 읽는다. 글줄 픽셀은 덩어리 배경색에 가까운 픽셀을 배경색으로 맞춘 뒤 인식기에 넣는다(JPEG 잡티가
 * 띄어쓰기를 지우지 않게). 빈 글이거나 신뢰도가 문턱보다 낮으면 null.
 */
async function recognizePiece(
  box: StudioComicOcrBox,
  background: StudioComicOcrRgb,
  deps: StudioComicOcrPipelineDeps,
): Promise<PieceReading | null> {
  const plan = planStudioComicOcrLineResize(box.x2 - box.x1, box.y2 - box.y1);
  const rgba = await deps.readLine(box, plan.width);
  snapStudioComicOcrLineBackground(rgba, background);
  const probabilities = await deps.runRecognizer(preprocessStudioComicOcrLineRgba(rgba, plan.width));
  const decoded = decodeStudioComicOcrCtc(probabilities, deps.vocabulary, plan.validSteps);
  const text = normalizeStudioComicOcrText(decoded.text);
  if (text === "" || !(decoded.confidence >= STUDIO_COMIC_OCR_LIMITS.minLineConfidence)) return null;
  return { text, confidence: decoded.confidence };
}

interface RecognizedBlocks {
  readonly blocks: StudioComicOcrBlock[];
  readonly skippedEmpty: number;
  readonly pieces: number;
}

/** 모든 줄 조각을 엄격히 차례로 읽어 덩어리를 완성한다(읽기 순서대로 id "b1"…, order 0…을 다시 매긴다). */
async function recognizeBlocks(
  prepared: readonly PreparedBlock[],
  deps: StudioComicOcrPipelineDeps,
  options: StudioComicOcrPipelineOptions,
): Promise<RecognizedBlocks> {
  const { signal } = options;
  const total = prepared.reduce((sum, block) => sum + block.lines.reduce((count, line) => count + line.pieces.length, 0), 0);
  if (total > 0) options.onProgress?.({ phase: "read", done: 0, total });
  const blocks: StudioComicOcrBlock[] = [];
  let skippedEmpty = 0;
  let done = 0;
  for (const block of prepared) {
    const lines: StudioComicOcrLine[] = [];
    for (const line of block.lines) {
      const readings: PieceReading[] = [];
      for (const piece of line.pieces) {
        signal?.throwIfAborted();
        const reading = await recognizePiece(piece, block.colors.background, deps);
        if (reading !== null) readings.push(reading);
        done += 1;
        await deps.yieldControl();
        signal?.throwIfAborted();
        options.onProgress?.({ phase: "read", done, total });
      }
      const text = normalizeStudioComicOcrText(readings.map((reading) => reading.text).join(" "));
      if (readings.length === 0 || !isMeaningfulLine(text)) continue;
      lines.push({ box: line.box, text, confidence: Math.min(...readings.map((reading) => reading.confidence)) });
    }
    if (lines.length === 0) {
      skippedEmpty += 1;
      continue;
    }
    const { plan } = block;
    blocks.push({
      id: `b${blocks.length + 1}`,
      kind: plan.kind,
      textBox: plan.textBox,
      textBoxes: plan.textBoxes,
      ...(plan.container ? { container: plan.container } : {}),
      order: blocks.length,
      lines,
      text: lines.map((line) => line.text).join("\n"),
      confidence: Math.min(...lines.map((line) => line.confidence)),
      lineHeight: median(lines.map((line) => line.box.y2 - line.box.y1)),
      colors: block.colors,
    });
  }
  return { blocks, skippedEmpty, pieces: done };
}

async function runPipeline(
  natural: StudioComicOcrPixelSize,
  deps: StudioComicOcrPipelineDeps,
  options: StudioComicOcrPipelineOptions,
): Promise<StudioComicOcrResult> {
  const { signal } = options;
  signal?.throwIfAborted();
  const { width, height } = natural;
  assertReadableSize(width, height);
  const startedAt = deps.now();
  options.onProgress?.({ phase: "loading" });
  const slices = planStudioComicOcrSlices(width, height);
  const detections = await detectSlices(slices, deps, options);
  const grouping = groupStudioComicOcrTextBlocks(mergeStudioComicOcrDetections(detections, width, height));
  const detectedAt = deps.now();
  await deps.releaseDetector();
  signal?.throwIfAborted();
  const recognizeStartedAt = deps.now();
  const prepared = await prepareBlocks(grouping.blocks, width, height, deps, signal);
  const recognized = await recognizeBlocks(prepared, deps, options);
  const { blocks, skippedEmpty } = recognized;
  if (blocks.length === 0) {
    throw new StudioComicOcrError("noText", {
      bubbles: grouping.bubbles,
      skippedVertical: grouping.skippedVertical,
      skippedEmpty,
    });
  }
  const finishedAt = deps.now();
  return {
    width,
    height,
    blocks,
    bubbles: grouping.bubbles,
    skippedVertical: grouping.skippedVertical,
    skippedEmpty,
    stats: {
      slices: slices.length,
      lines: recognized.pieces,
      detectMs: elapsed(startedAt, detectedAt),
      recognizeMs: elapsed(recognizeStartedAt, finishedAt),
      totalMs: elapsed(startedAt, finishedAt),
    },
  };
}

/**
 * 그림 하나(자연 크기 natural)를 검출 → 배치 → 인식해 자연 좌표의 글자 덩어리를 낸다(순서는 파일 머리말).
 * - 진행: "loading" → 조각마다 "detect" k/n → "read" 0/n과 줄 조각마다 k/n(n은 인식기에 넣는 줄 조각 수).
 * - 취소: 조각·영역·줄 조각 사이에서 신호를 확인해 신호의 취소 사유(기본은 AbortError)로 끝낸다.
 * - 결과 덩어리는 글이 있는 것만 읽기 순서대로 담는다. text는 줄 글을 "\n"으로 이은 것, confidence는 줄
 *   신뢰도의 최솟값, lineHeight는 줄 상자 높이의 중앙값(자연 px)이다. 긴 줄을 나눈 조각들의 글은 " "로 잇고 그 줄의
 *   신뢰도는 조각 신뢰도의 최솟값이다.
 * - 통계: slices = 조각 수, lines = 인식기에 넣은 줄 조각 수, detectMs = 검출(모델 준비 포함)과 병합·묶기,
 *   recognizeMs = 영역 읽기와 인식(모델 준비 포함), totalMs = 전체(밀리초, 반올림).
 * - 오류: unreadable·tooLargeRead(크기), tooLong(조각 { slices, limit } 또는 줄 조각 { lines, limit }), noText
 *   ({ bubbles, skippedVertical, skippedEmpty }), 의존성이 던진 글자 인식 오류는 그대로, 예기치 않은 오류는 inference.
 */
export async function runStudioComicOcrPipeline(
  natural: StudioComicOcrPixelSize,
  deps: StudioComicOcrPipelineDeps,
  options: StudioComicOcrPipelineOptions = {},
): Promise<StudioComicOcrResult> {
  try {
    return await runPipeline(natural, deps, options);
  } catch (cause) {
    // 취소됐으면 어디서 멈췄든 표준 취소 오류(신호의 취소 사유)로 끝낸다.
    options.signal?.throwIfAborted();
    throw toStudioComicOcrFailure(cause);
  }
}
