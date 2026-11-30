/**
 * 기기 안 만화 글자 인식의 검출 단계(순수·결정적, 브라우저 API 없음).
 *
 * - planStudioComicOcrSlices: 긴 웹툰을 검출기 입력 조각(자연 좌표의 정수 영역)으로 나눈다.
 * - preprocessStudioComicOcrDetectorRgba: 640×640으로 늘이거나 줄인 조각 RGBA를 검출기 입력 `images`
 *   (float32 CHW, RGB/255, 평균·표준편차 정규화 없음)로 바꾼다. 크기 조정(비율 무시, 레터박스 없음)은
 *   조각을 그리는 쪽(캔버스)이 한다.
 * - parseStudioComicOcrDetections: 검출기 출력(`labels`·`boxes`·`scores`) 한 벌을 자연 좌표 검출로 바꾼다.
 *   `orig_target_sizes`에 조각의 [너비, 높이]를 넣어 돌리므로 상자는 조각 원래 픽셀 단위로 나온다.
 * - mergeStudioComicOcrDetections: 겹친 조각에서 두 번 잡힌 상자와, 이웃한 두 조각에 모두 잘려 조각마다 일부만
 *   보인 상자를 클래스별로 합친다.
 *
 * 출처와 변경 고지(Apache License 2.0 제4조 b):
 * 조각 나누기·병합 규칙과 그 기준값은 comic-translate(https://github.com/ogkalu2/comic-translate, Apache-2.0,
 * 커밋 8977b91a)의 `modules/detection/utils/slicer.py`(ImageSlicer)와 그 파일이 쓰는
 * `modules/detection/utils/geometry.py`의 calculate_iou를, 검출기 전처리·점수 문턱·클래스 구분은 같은 커밋의
 * `modules/detection/rtdetr_v2_onnx.py`를 따랐다. 세 파일에는 저작권 머리말이 없고, 저장소 LICENSE의 저작권
 * 줄은 빈 틀이며, 저장소 맨 위에 NOTICE 파일도 없다(2026-11-30 확인). 그래서 함께 옮길 저작권·NOTICE 문구는
 * 없다(제4조 c·d). ToonStudio가 2026-11-29에 TypeScript로 옮기며 바꾼 점은 다음과 같다.
 * 1. 마지막 조각: 원본은 마지막 조각을 남은 높이만큼만 잘라 아주 낮은 조각도 640×640으로 늘였다. 여기서는
 *    조각 i를 min(i·간격, h − 조각 높이)에서 시작하게 해 마지막 조각이 h에서 끝나고 조각 높이보다 낮지 않게 했다.
 * 2. 0.7 규칙: 원본은 남은 부분이 조각 높이의 0.7배보다 짧으면 줄인 조각 수를 계산만 하고 실제 처리에는
 *    쓰지 않았다. 여기서는 줄인 수를 쓰고, 남은 부분은 마지막 조각이 h까지 늘어나 덮는다.
 * 3. 가로로 긴 그림(w/h > 3.5)도 같은 기준으로 가로로 자른다(원본은 세로만). 조각이 40개를 넘으면 거절한다.
 * 4. 상자 좌표를 정수로 자르지 않고 조각 안으로 잘라 넣은 뒤 조각의 x·y 위치를 더한다. 한 변이 1px보다
 *    짧아진 상자와, 좌표가 유한하지 않거나 점수가 NaN인 후보는 버린다(원본은 int()로 자르고 y 위치만 더했으며
 *    NaN 점수도 남겼다).
 * 5. 병합은 세 클래스(말풍선·말풍선 안 글자·말풍선 밖 글자)마다 따로 한다(원본은 말풍선과 글자 두 묶음으로
 *    나눠 글자 두 클래스를 함께 합쳤다). 합친 검출의 점수는 두 점수 가운데 큰 값이다(원본은 점수를 버렸다).
 * 6. 원본의 이음매 합치기(위아래 간격이 0.1·상자 높이보다 좁은 같은 클래스 상자를 그림 어디서나 합치는 세 번째
 *    경우)는 뺐다(2026-11-30). 20% 겹침으로 자르면 실제로 잘린 상자의 두 조각 사이 간격은 겹친 길이(0.2·조각
 *    길이 이상)라 그 규칙이 맞을 수 없고, 위아래로 붙은 서로 다른 말풍선만 하나로 합쳤다. 대신 잘린 조각 합치기를
 *    한다: 앞 조각의 안쪽 끝과 뒤 조각의 시작에 각각 닿은(검출기 입력 2px 안) 같은 클래스 상자 둘이 두 조각이
 *    겹친 띠를 모두 덮고 직각 방향으로 좁은 쪽 폭의 절반 넘게 겹치면, 포함·IoU 판정보다 먼저 두 상자를 감싸는
 *    상자로 합친다(원본은 이 경우 IoU 중복으로 보고 큰 조각만 남겨 잘린 쪽을 잃었다). 가로로 자른 그림은 같은
 *    규칙을 좌우로 쓰고, 자르지 않은 그림은 포함·IoU 중복 제거만 한다(원본은 자르지 않은 그림을 병합하지 않았다).
 * Apache License 2.0 전문은 `../assets/comic-text-bubble-detector-v4s-int8.LICENSE.md` 끝에 있다.
 */
import {
  STUDIO_COMIC_OCR_LIMITS,
  StudioComicOcrError,
  type StudioComicOcrBox,
  type StudioComicOcrDetection,
  type StudioComicOcrLabel,
  type StudioComicOcrSlice,
} from "./studio-comic-ocr-types";

/** 긴 변 / 짧은 변이 이 값보다 크면 자른다(slicer.py height_to_width_ratio_threshold). */
const SLICE_TRIGGER_RATIO = 3.5;
/** 조각 길이 = 짧은 변 × 이 값(target_slice_ratio). */
const SLICE_TARGET_RATIO = 3.0;
/** 이웃 조각이 겹치는 비율(overlap_height_ratio). */
const SLICE_OVERLAP_RATIO = 0.2;
/** 마지막 자리에 남는 부분이 조각 길이의 이 비율보다 짧으면 앞 조각에 합친다(min_slice_height_ratio). */
const SLICE_MIN_REMAINDER_RATIO = 0.7;

/** 교집합이 작은 상자 넓이의 이 비율 이상이면 포함으로 보고 큰 상자만 남긴다(containment_threshold). */
const CONTAINMENT_THRESHOLD = 0.85;
/** IoU가 이 값 이상이면 같은 물체를 두 번 잡은 것으로 보고 큰 상자만 남긴다(duplicate_iou_threshold). */
const DUPLICATE_IOU_THRESHOLD = 0.5;
/**
 * 잘린 조각의 가장자리 허용 오차(검출기 입력 px). 조각 길이 L인 가장자리에서는 자연 길이 max(2, 이 값 × L / 640)px
 * 안에 닿으면 그 가장자리에서 잘린 것으로 본다. 실제 검출기는 800×13000 시험 띠에서 조각 가장자리에 잘린 말풍선의
 * 가장자리를 입력 0.5~0.7px(자연 2.0~2.7px) 안쪽에 놓았다(2026-11-30 측정).
 */
const CUT_EDGE_DETECTOR_PX = 2;
/** 잘린 조각 가장자리 허용 오차의 최솟값(자연 px). */
const CUT_EDGE_MIN = 2;
/** 잘린 조각 합치기에 필요한 직각 방향 겹침(좁은 쪽 폭 대비, 초과해야 함). */
const CUT_CROSS_OVERLAP = 0.5;
/** 한 변이 이보다 짧은 상자(자연 px)는 버린다. */
const MIN_BOX_SIDE = 1;

const DETECTOR_PIXELS = STUDIO_COMIC_OCR_LIMITS.detectorSize * STUDIO_COMIC_OCR_LIMITS.detectorSize;

/** 조각을 자르는 방향: 세로로 긴 그림은 위아래로, 가로로 긴 그림은 좌우로 자른다. */
type StudioComicOcrSliceAxis = "vertical" | "horizontal";

/** 한 축의 조각 계획. 조각 i는 min(i·step, 전체 길이 − length)에서 시작한다. */
interface StudioComicOcrAxisPlan {
  /** 조각 길이(마지막 조각은 남은 부분을 합쳐 더 길 수 있다). */
  readonly length: number;
  /** 이웃 조각 시작점 사이의 간격. */
  readonly step: number;
  readonly count: number;
}

function assertImageSize(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError("글자 인식에 쓸 그림 크기가 올바르지 않습니다.");
  }
}

function sliceAxisOf(width: number, height: number): StudioComicOcrSliceAxis | null {
  if (height / width > SLICE_TRIGGER_RATIO) return "vertical";
  if (width / height > SLICE_TRIGGER_RATIO) return "horizontal";
  return null;
}

/** slicer.py calculate_slice_params와 같은 계산(조각 수 줄이기까지). */
function planAxis(long: number, short: number): StudioComicOcrAxisPlan {
  const length = Math.round(short * SLICE_TARGET_RATIO);
  // int(length × (1 − 0.2))와 같다. 0.8의 배정밀도 값은 0.8보다 아주 조금 커서 정수 결과가 깎이지 않는다.
  const step = Math.floor(length * (1 - SLICE_OVERLAP_RATIO));
  let count = Math.ceil(long / step);
  const remainder = long - (count - 1) * step;
  if (count > 1 && remainder / length < SLICE_MIN_REMAINDER_RATIO) count -= 1;
  return { length, step, count };
}

/** 한 축 조각들의 [시작, 끝) 구간(조각 i는 min(i·step, 전체 길이 − length)에서 시작하고 마지막 조각은 끝까지). */
function axisSpans(long: number, plan: StudioComicOcrAxisPlan): Array<readonly [number, number]> {
  const spans: Array<readonly [number, number]> = [];
  for (let index = 0; index < plan.count; index += 1) {
    const start = Math.min(index * plan.step, long - plan.length);
    spans.push([start, index === plan.count - 1 ? long : start + plan.length]);
  }
  return spans;
}

/**
 * 그림(자연 크기 width × height)을 검출기 입력 조각으로 나눈다. 조각은 자연 좌표의 정수 영역이고 index 순서다.
 * - 긴 변 / 짧은 변이 3.5 이하면 그림 전체가 조각 하나다.
 * - 세로로 길면(h/w > 3.5) 폭 전체를 쓰고 조각 높이 S = round(3·w), 간격 floor(0.8·S)(이웃 조각이 20% 겹침)로
 *   자른다. 조각 수는 ceil(h / 간격)이되, 마지막 자리에 남는 부분 h − (n − 1)·간격이 0.7·S보다 짧으면 하나 줄여
 *   앞 조각에 합친다. 조각 i는 min(i·간격, h − S)에서 시작해 S만큼(마지막 조각은 h까지) 이어진다. 그래서 마지막
 *   조각은 늘 h에서 끝나고, 조각 길이는 S 이상 1.5·S 미만이다.
 * - 가로로 길면(w/h > 3.5) 같은 규칙을 가로로 쓴다.
 * 크기가 1 이상의 정수가 아니면 RangeError, 조각이 STUDIO_COMIC_OCR_LIMITS.maxSlices를 넘으면
 * StudioComicOcrError("tooLong", { slices, limit })(조각 목록을 만들기 전에 거절한다).
 */
export function planStudioComicOcrSlices(width: number, height: number): StudioComicOcrSlice[] {
  assertImageSize(width, height);
  const axis = sliceAxisOf(width, height);
  if (axis === null) return [{ index: 0, x: 0, y: 0, width, height }];
  const vertical = axis === "vertical";
  const long = vertical ? height : width;
  const plan = planAxis(long, vertical ? width : height);
  if (plan.count > STUDIO_COMIC_OCR_LIMITS.maxSlices) {
    throw new StudioComicOcrError("tooLong", { slices: plan.count, limit: STUDIO_COMIC_OCR_LIMITS.maxSlices });
  }
  return axisSpans(long, plan).map(([start, end], index): StudioComicOcrSlice =>
    vertical
      ? { index, x: 0, y: start, width, height: end - start }
      : { index, x: start, y: 0, width: end - start, height },
  );
}

/**
 * 640×640으로 늘이거나 줄인 조각 RGBA(행 우선, 픽셀당 4바이트)를 검출기 `images` 입력으로 바꾼다: float32
 * CHW(R 평면, G 평면, B 평면), 각 값 = 채널 / 255, 평균·표준편차 정규화 없음. 알파는 쓰지 않는다(투명 픽셀을
 * 어떤 바탕 위에 그릴지는 조각을 그리는 쪽이 정한다). 길이가 640×640×4가 아니면 RangeError(모양이 어긋난
 * 입력이 세션까지 가지 않게).
 */
export function preprocessStudioComicOcrDetectorRgba(rgba: Uint8ClampedArray | Uint8Array): Float32Array {
  if (rgba.length !== DETECTOR_PIXELS * 4) {
    throw new RangeError("검출기 입력 RGBA 버퍼 길이가 640×640과 맞지 않습니다.");
  }
  const data = new Float32Array(3 * DETECTOR_PIXELS);
  const greenPlane = DETECTOR_PIXELS;
  const bluePlane = 2 * DETECTOR_PIXELS;
  for (let pixel = 0; pixel < DETECTOR_PIXELS; pixel += 1) {
    const source = pixel * 4;
    data[pixel] = rgba[source] / 255;
    data[greenPlane + pixel] = rgba[source + 1] / 255;
    data[bluePlane + pixel] = rgba[source + 2] / 255;
  }
  return data;
}

/** 검출기 클래스 번호 → 이름. 모르는 번호는 null. */
function labelOfClass(classId: number): StudioComicOcrLabel | null {
  switch (classId) {
    case 0:
      return "bubble";
    case 1:
      return "text_bubble";
    case 2:
      return "text_free";
    default:
      return null;
  }
}

function isUsableSlice(slice: StudioComicOcrSlice): boolean {
  return [slice.x, slice.y, slice.width, slice.height].every(Number.isFinite) && slice.width > 0 && slice.height > 0;
}

function clampToExtent(value: number, extent: number): number {
  return Math.min(extent, Math.max(0, value));
}

/**
 * 검출기 출력 한 벌을 자연 좌표 검출로 바꾼다. labels(int32)·boxes(float32, 후보마다 x1,y1,x2,y2)·scores(float32)는
 * 같은 후보 수(모델은 300)여야 한다. boxes는 조각 원래 픽셀 단위다(`orig_target_sizes` = [slice.width, slice.height]).
 * - 점수가 threshold(기본 0.3) 이상인 후보만 남긴다(NaN 점수는 버린다).
 * - 클래스 0/1/2를 bubble/text_bubble/text_free로 바꾸고, 다른 번호는 버린다.
 * - 상자를 조각 안([0, width] × [0, height])으로 잘라 넣고 조각 위치(x, y)를 더한다. 좌표가 유한하지 않거나,
 *   잘라 넣은 뒤 한 변이 1px보다 짧은(뒤집힌 상자 포함) 후보는 버린다.
 * 결과는 모델 출력 순서다. 출력 길이가 서로 맞지 않거나 조각·문턱값이 올바르지 않으면 RangeError.
 */
export function parseStudioComicOcrDetections(
  labels: Int32Array,
  boxes: Float32Array,
  scores: Float32Array,
  slice: StudioComicOcrSlice,
  threshold: number = STUDIO_COMIC_OCR_LIMITS.detectScoreThreshold,
): StudioComicOcrDetection[] {
  if (scores.length !== labels.length || boxes.length !== labels.length * 4) {
    throw new RangeError("검출기 출력(labels·boxes·scores)의 길이가 서로 맞지 않습니다.");
  }
  if (!isUsableSlice(slice)) {
    throw new RangeError("검출 조각의 위치나 크기가 올바르지 않습니다.");
  }
  if (!Number.isFinite(threshold)) {
    throw new RangeError("검출 점수 문턱값이 올바르지 않습니다.");
  }
  const detections: StudioComicOcrDetection[] = [];
  for (let index = 0; index < labels.length; index += 1) {
    const score = scores[index];
    if (!(score >= threshold)) continue;
    const label = labelOfClass(labels[index]);
    if (label === null) continue;
    const offset = index * 4;
    const raw = [boxes[offset], boxes[offset + 1], boxes[offset + 2], boxes[offset + 3]];
    if (!raw.every(Number.isFinite)) continue;
    const [left, top, right, bottom] = raw;
    const x1 = clampToExtent(left, slice.width);
    const y1 = clampToExtent(top, slice.height);
    const x2 = clampToExtent(right, slice.width);
    const y2 = clampToExtent(bottom, slice.height);
    if (x2 - x1 < MIN_BOX_SIDE || y2 - y1 < MIN_BOX_SIDE) continue;
    detections.push({
      label,
      box: { x1: slice.x + x1, y1: slice.y + y1, x2: slice.x + x2, y2: slice.y + y2 },
      score,
    });
  }
  return detections;
}

function boxWidth(box: StudioComicOcrBox): number {
  return box.x2 - box.x1;
}

function boxHeight(box: StudioComicOcrBox): number {
  return box.y2 - box.y1;
}

function boxArea(box: StudioComicOcrBox): number {
  return boxWidth(box) * boxHeight(box);
}

function intersectionArea(a: StudioComicOcrBox, b: StudioComicOcrBox): number {
  const width = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const height = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return width > 0 && height > 0 ? width * height : 0;
}

/** slicer.py box_contained: 포함이면 큰 상자(넓이가 같으면 뒤 상자), 아니면 null. */
function pickContained(a: StudioComicOcrBox, b: StudioComicOcrBox, intersection: number): StudioComicOcrBox | null {
  if (intersection <= 0) return null;
  const areaA = boxArea(a);
  const areaB = boxArea(b);
  if (intersection / Math.min(areaA, areaB) < CONTAINMENT_THRESHOLD) return null;
  return areaA > areaB ? a : b;
}

/** IoU 중복이면 큰 상자(넓이가 같으면 앞 상자), 아니면 null. */
function pickDuplicate(a: StudioComicOcrBox, b: StudioComicOcrBox, intersection: number): StudioComicOcrBox | null {
  const areaA = boxArea(a);
  const areaB = boxArea(b);
  const union = areaA + areaB - intersection;
  if (!(union > 0) || intersection / union < DUPLICATE_IOU_THRESHOLD) return null;
  return areaB > areaA ? b : a;
}

/**
 * 이웃한 두 조각이 겹친 띠 하나(자른 축 좌표). 앞 조각은 end에서 끝나고(그림 끝이 아닌 안쪽 가장자리) 뒤 조각은
 * start에서 시작하므로 겹친 띠는 [start, end)다. 허용 오차는 각 가장자리를 가진 조각의 길이로 정한다.
 */
interface StudioComicOcrCut {
  readonly start: number;
  readonly end: number;
  readonly startTolerance: number;
  readonly endTolerance: number;
}

/** 자른 축과 그 축의 겹친 띠들. 자르지 않았거나 조각이 하나뿐이면 null. */
interface StudioComicOcrCutPlan {
  readonly axis: StudioComicOcrSliceAxis;
  readonly cuts: readonly StudioComicOcrCut[];
}

function cutEdgeTolerance(sliceLength: number): number {
  return Math.max(CUT_EDGE_MIN, (CUT_EDGE_DETECTOR_PX * sliceLength) / STUDIO_COMIC_OCR_LIMITS.detectorSize);
}

/**
 * planStudioComicOcrSlices와 같은 조각 구간에서 이웃 조각의 겹친 띠를 구한다. 조각이 상한을 넘는 그림은 읽기
 * 단계에서 이미 거절되므로 여기서는 띠를 만들지 않는다(잘린 조각 합치기를 하지 않는다).
 */
function cutPlanFor(width: number, height: number): StudioComicOcrCutPlan | null {
  const axis = sliceAxisOf(width, height);
  if (axis === null) return null;
  const long = axis === "vertical" ? height : width;
  const plan = planAxis(long, axis === "vertical" ? width : height);
  if (plan.count < 2 || plan.count > STUDIO_COMIC_OCR_LIMITS.maxSlices) return null;
  const spans = axisSpans(long, plan);
  const cuts: StudioComicOcrCut[] = [];
  for (let index = 0; index + 1 < spans.length; index += 1) {
    const [beforeStart, beforeEnd] = spans[index];
    const [afterStart, afterEnd] = spans[index + 1];
    cuts.push({
      start: afterStart,
      end: beforeEnd,
      startTolerance: cutEdgeTolerance(afterEnd - afterStart),
      endTolerance: cutEdgeTolerance(beforeEnd - beforeStart),
    });
  }
  return { axis, cuts };
}

function transposeBox(box: StudioComicOcrBox): StudioComicOcrBox {
  return { x1: box.y1, y1: box.x1, x2: box.y2, y2: box.x2 };
}

/**
 * 위아래로 자른 축에서 upper가 앞 조각에 잘린 윗부분이고 lower가 뒤 조각에 잘린 아랫부분인지: upper는 앞 조각의
 * 안쪽 끝에, lower는 뒤 조각의 시작에 허용 오차 안으로 닿고, 둘 다 겹친 띠를 모두 덮으며, 가로로 좁은 쪽 폭의
 * 절반 넘게 겹친다. 서로 다른 두 물체는 같은 띠를 함께 덮으면서 가로로 그만큼 겹칠 수 없다.
 */
function isCutPair(upper: StudioComicOcrBox, lower: StudioComicOcrBox, cut: StudioComicOcrCut): boolean {
  if (!(Math.abs(upper.y2 - cut.end) <= cut.endTolerance)) return false;
  if (!(Math.abs(lower.y1 - cut.start) <= cut.startTolerance)) return false;
  if (!(upper.y1 <= cut.start + cut.startTolerance) || !(lower.y2 >= cut.end - cut.endTolerance)) return false;
  const narrow = Math.min(boxWidth(upper), boxWidth(lower));
  const overlap = Math.min(upper.x2, lower.x2) - Math.max(upper.x1, lower.x1);
  return narrow > 0 && overlap / narrow > CUT_CROSS_OVERLAP;
}

/** 두 상자가 한 물체의 잘린 두 조각이면 두 상자를 감싸는 상자, 아니면 null. */
function joinCutPieces(a: StudioComicOcrBox, b: StudioComicOcrBox, plan: StudioComicOcrCutPlan): StudioComicOcrBox | null {
  const vertical = plan.axis === "vertical";
  const first = vertical ? a : transposeBox(a);
  const second = vertical ? b : transposeBox(b);
  const joined = plan.cuts.some((cut) => isCutPair(first, second, cut) || isCutPair(second, first, cut));
  if (!joined) return null;
  return { x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) };
}

function mergePair(
  a: StudioComicOcrBox,
  b: StudioComicOcrBox,
  cutPlan: StudioComicOcrCutPlan | null,
): StudioComicOcrBox | null {
  const cutUnion = cutPlan ? joinCutPieces(a, b, cutPlan) : null;
  if (cutUnion !== null) return cutUnion;
  const intersection = intersectionArea(a, b);
  return pickContained(a, b, intersection) ?? pickDuplicate(a, b, intersection);
}

/**
 * 조각마다 해석한 검출을 합친다(입력 순서를 지키고 입력 배열·객체는 바꾸지 않는다). 같은 클래스끼리만 비교하며,
 * slicer.py merge_overlapping_boxes처럼 앞에서부터 한 쌍(i < j)씩 다음 순서로 본다.
 * 1. 잘린 조각(그림을 실제로 둘 이상으로 자른 축에서만): 한 상자는 앞 조각의 안쪽 끝에, 다른 상자는 뒤 조각의
 *    시작에 검출기 입력 2px(자연 max(2px, 2 × 조각 길이 / 640)) 안으로 닿고, 둘 다 두 조각이 겹친 띠를 모두
 *    덮으며, 직각 방향으로 좁은 쪽 폭의 절반 넘게 겹치면 두 상자를 감싸는 상자로 되살린다.
 * 2. 포함: 교집합이 작은 상자 넓이의 0.85 이상이면 큰 상자를 남긴다.
 * 3. 중복: IoU가 0.5 이상이면 큰 상자를 남긴다.
 * 겹친 띠 밖에서 위아래(가로로 자른 그림은 좌우)로 가까이 붙은 서로 다른 상자는 합치지 않는다. 합친 검출의 점수는
 * 두 점수 가운데 큰 값이다. i의 상자가 바뀌어도 같은 i로 남은 j를 이어서 본다(다시 처음부터 훑지는 않는다).
 * imageWidth·imageHeight는 그림의 자연 크기다(1 이상의 정수가 아니면 RangeError).
 */
export function mergeStudioComicOcrDetections(
  detections: readonly StudioComicOcrDetection[],
  imageWidth: number,
  imageHeight: number,
): StudioComicOcrDetection[] {
  assertImageSize(imageWidth, imageHeight);
  const cutPlan = cutPlanFor(imageWidth, imageHeight);
  const merged: StudioComicOcrDetection[] = detections.map((detection) => ({
    label: detection.label,
    box: detection.box,
    score: detection.score,
  }));
  for (let first = 0; first < merged.length - 1; first += 1) {
    let second = first + 1;
    while (second < merged.length) {
      const kept = merged[first];
      const other = merged[second];
      const box = kept.label === other.label ? mergePair(kept.box, other.box, cutPlan) : null;
      if (box === null) {
        second += 1;
        continue;
      }
      merged[first] = { label: kept.label, box, score: Math.max(kept.score, other.score) };
      merged.splice(second, 1);
    }
  }
  return merged;
}
