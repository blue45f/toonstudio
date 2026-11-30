/**
 * 기기 안 만화 글자 인식의 배치·줄 나누기·잉크 판정(순수·결정적, 브라우저 API 없음).
 *
 * - groupStudioComicOcrTextBlocks: 검출(말풍선·글자 상자)을 글자 덩어리로 묶고 읽기 순서와 id를 매긴다.
 * - toStudioComicOcrGray / otsuStudioComicOcrThreshold: 휘도(Rec.601)와 Otsu 문턱.
 * - splitStudioComicOcrLines: 글자 덩어리 영역(회색조)을 글줄 상자로 나눈다.
 * - splitStudioComicOcrWideLine: 높이 48로 맞추면 너비 640을 넘는 줄을 빈 열에서 나눈다.
 * - studioComicOcrInkSide / studioComicOcrInkMask: 잉크 쪽 판정과 잉크 마스크(색·질감 추정과 지우기 마스크도 쓴다).
 * 배경색·잉크색과 배경 질감 추정은 studio-comic-ocr-colors.ts에 있다.
 *
 * 좌표 규약: 상자는 픽셀 경계 좌표다. 픽셀 (x, y)는 [x, x+1) × [y, y+1)을 덮으므로 열 a부터 b−1까지는
 * x1 = a, x2 = b로 적는다. 줄 나누기 결과는 넘겨받은 영역 좌표이고, 자연 좌표로 옮기는 일은 호출부가 한다.
 * 알파는 쓰지 않는다(투명 픽셀을 어떤 바탕 위에 그릴지는 영역을 그리는 쪽이 정한다).
 *
 * 줄 나누기는 설계 §5.3(Otsu, 소수 쪽 = 잉크, 행 투영, 간격 합치기, 조각 붙이기, 여백)을 따르되, 한글을 렌더링해
 * 인식기로 잰 자체 측정에 맞춰 다음을 바꿨다.
 * 1. 간격 합치기: '흠·음·응·으'처럼 자모가 위아래로 쌓인 음절은 자모 사이에 빈 행이 생겨, 이런 음절로만 된 줄은
 *    "띠 높이 중앙값의 0.15배 미만 간격" 규칙으로는 여러 줄로 갈린다. 그래서 기준 높이를 max(띠 높이 중앙값,
 *    글자 폭)으로 잡고(한글 음절은 대략 정사각형이다), 기준의 0.3배보다 좁은 간격을 좁은 것부터 합치되 합친 띠가
 *    기준의 2배보다 높아지면 합치지 않는다(줄 간격이 빽빽해도 두 줄이 합쳐지지 않게).
 * 2. 조각 붙이기: 가로획 모양 조각('으'의 ㅡ)은 기준의 0.6배, 점 모양 조각은 0.3배보다 가까울 때만 줄에 붙이고 더
 *    먼 조각은 한 줄로 둔다. '……'만 있는 줄을 이웃 줄에 붙이면 그 줄의 인식을 망친다.
 * 3. 중앙값은 정렬한 값의 가운데 값이다(짝수 개면 가운데 두 값 가운데 큰 쪽). 띠가 둘뿐일 때 평균을 쓰면 '?'의 점
 *    같은 조각이 기준을 끌어내린다.
 * 4. trimSides의 가로 범위는 가운데 90% 열의 잉크 범위에서 시작해 줄 높이 0.5배보다 짧은 빈 열을 건너 바깥쪽
 *    잉크까지 넓힌다(바짝 자른 영역의 가장자리 글자는 넣고, 떨어진 말풍선 테두리선은 뺀다).
 * 5. 잉크 쪽: 굵은 글자를 바짝 자른 영역은 잉크가 절반을 넘어 소수 쪽 규칙이 뒤집힌다. 소수 쪽이 30% 이상으로
 *    애매할 때만 바깥 테두리의 다수 쪽(60% 이상)을 바탕으로 본다.
 */
import {
  STUDIO_COMIC_OCR_LIMITS,
  type StudioComicOcrBlockKind,
  type StudioComicOcrBlockPlan,
  type StudioComicOcrBox,
  type StudioComicOcrDetection,
} from "./studio-comic-ocr-types";

/** 글자 덩어리 묶기 기준. */
const GROUPING = {
  verticalRatio: 2.5, // 글자 상자 높이 / 너비가 이 값 이상이면 세로쓰기로 보고 건너뛴다.
  bubbleTextAttach: 0.5, // 말풍선 안 글자: 교집합 / 글자 넓이가 이 값 이상인 말풍선에 붙인다.
  freeTextAttach: 0.8, // 말풍선 밖 글자도 말풍선 안에 이 비율 이상 들어가면 말풍선 안 글자다.
  duplicateContainment: 0.85, // 다른 클래스로 두 번 잡힌 글자: 작은 상자 대비 교집합 비율,
  duplicateIou: 0.5, // 또는 IoU가 이 값 이상이면 같은 글자다.
  readingRowOverlap: 0.5, // 세로 겹침이 낮은 쪽 높이의 이 비율 이상이면 같은 행(왼쪽부터 읽음).
} as const;

/** 줄 나누기 기준. "기준"은 max(띠 높이 중앙값, 글자 폭)이다. */
const LINES = {
  ambiguousMinority: 0.3, // Otsu 소수 쪽이 영역의 이 비율 이상이면 잉크 쪽을 바깥 테두리로 정한다.
  borderDecisive: 0.6, // 바깥 테두리의 이 비율 이상을 차지하는 쪽이 바탕이다(못 미치면 소수 쪽 규칙).
  trimSide: 0.05, // trimSides: 양옆에서 이 비율만큼의 열은 행 투영에서 뺀다(말풍선 테두리선).
  rowInkMin: 2, // 행이 켜지려면 잉크가 max(rowInkMin, 너비 × rowInkWidth) 이상이어야 한다.
  rowInkWidth: 0.01,
  glyphWidthFloor: 0.25, // 글자 폭 추정: 가장 긴 가로 구간의 이 비율보다 짧은 성분(점·세로획)은 뺀다.
  gapMerge: 0.3, // 기준의 이 비율보다 좁은 띠 사이 간격은 합친다.
  mergedHeightCap: 2, // 합친 띠가 기준의 이 배수보다 높아지면 합치지 않는다.
  fragmentHeight: 0.35, // 합친 띠 높이 중앙값의 이 비율보다 낮은 띠는 조각이다.
  strokeFragment: 0.35, // 가장 긴 가로 구간이 글자 폭의 이 비율 이상인 조각은 가로획 모양이다.
  strokeReach: 0.6, // 가로획 모양 조각은 기준의 이 비율보다 가까운 줄에 붙인다.
  dotReach: 0.3, // 점 모양 조각은 기준의 이 비율보다 가까운 줄에 붙인다.
  margin: 0.12, // 줄 상자 위아래 여백: 줄 높이의 이 비율(최소 marginMin px).
  marginMin: 2,
  sidePad: 0.25, // 줄 상자 좌우 여백: 줄 높이의 이 비율.
  sideGrowGap: 0.5, // trimSides에서 바깥쪽 잉크로 넓힐 때 건너뛸 수 있는 빈 열(줄 높이 대비, 미만).
  wideSplitGap: 0.25, // 긴 줄을 나눌 빈 열 묶음의 최소 너비(그 줄 잉크 높이 대비).
} as const;

const boxWidth = (box: StudioComicOcrBox): number => box.x2 - box.x1;
const boxHeight = (box: StudioComicOcrBox): number => box.y2 - box.y1;
const boxArea = (box: StudioComicOcrBox): number => boxWidth(box) * boxHeight(box);
const byTopThenLeft = (a: StudioComicOcrBox, b: StudioComicOcrBox): number => a.y1 - b.y1 || a.x1 - b.x1;

function isUsableBox(box: StudioComicOcrBox): boolean {
  return [box.x1, box.y1, box.x2, box.y2].every(Number.isFinite) && box.x2 > box.x1 && box.y2 > box.y1;
}

function intersectionArea(a: StudioComicOcrBox, b: StudioComicOcrBox): number {
  const width = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const height = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return width > 0 && height > 0 ? width * height : 0;
}

function unionBox(boxes: readonly StudioComicOcrBox[]): StudioComicOcrBox {
  return boxes.reduce((acc, box) => ({
    x1: Math.min(acc.x1, box.x1),
    y1: Math.min(acc.y1, box.y1),
    x2: Math.max(acc.x2, box.x2),
    y2: Math.max(acc.y2, box.y2),
  }));
}

/** 다른 클래스로 같은 글자를 두 번 잡은 상자인지(검출 병합은 클래스마다 따로 하므로 여기서 거른다). */
function isDuplicateText(a: StudioComicOcrBox, b: StudioComicOcrBox): boolean {
  const intersection = intersectionArea(a, b);
  if (intersection <= 0) return false;
  const areaA = boxArea(a);
  const areaB = boxArea(b);
  if (intersection / Math.min(areaA, areaB) >= GROUPING.duplicateContainment) return true;
  return intersection / (areaA + areaB - intersection) >= GROUPING.duplicateIou;
}

/** groupStudioComicOcrTextBlocks 결과. */
export interface StudioComicOcrTextGrouping {
  /** 읽기 순서대로 놓은 글자 덩어리(id "b1"부터, order 0부터). */
  readonly blocks: StudioComicOcrBlockPlan[];
  /** 말풍선 검출 수(글자가 붙지 않은 말풍선도 센다). */
  readonly bubbles: number;
  /** 세로쓰기로 보고 건너뛴 글자 상자 수. */
  readonly skippedVertical: number;
}

/** 만드는 중인 덩어리. sequence는 만든 순서(말풍선 순서, 그다음 말풍선 밖 글자 입력 순서)로 정렬의 마지막 동점 기준. */
interface DraftBlock {
  readonly kind: StudioComicOcrBlockKind;
  readonly container?: StudioComicOcrBox;
  readonly boxes: StudioComicOcrBox[];
  readonly sequence: number;
}

interface PlacedDraft { readonly draft: DraftBlock; readonly textBox: StudioComicOcrBox }

/** 글자 상자와 가장 많이 겹치는 말풍선(동점이면 작은 말풍선, 그다음 앞 말풍선)과 겹침 비율. */
function bestBubbleFor(
  text: StudioComicOcrBox,
  bubbles: readonly StudioComicOcrBox[],
): { readonly index: number; readonly ratio: number } | null {
  let bestIndex = -1;
  let bestIntersection = 0;
  let bestArea = Number.POSITIVE_INFINITY;
  for (let index = 0; index < bubbles.length; index += 1) {
    const intersection = intersectionArea(text, bubbles[index]);
    if (intersection <= 0) continue;
    const area = boxArea(bubbles[index]);
    if (intersection > bestIntersection || (intersection === bestIntersection && area < bestArea)) {
      bestIndex = index;
      bestIntersection = intersection;
      bestArea = area;
    }
  }
  return bestIndex < 0 ? null : { index: bestIndex, ratio: bestIntersection / boxArea(text) };
}

function isSameReadingRow(anchor: StudioComicOcrBox, other: StudioComicOcrBox): boolean {
  const overlap = Math.min(anchor.y2, other.y2) - Math.max(anchor.y1, other.y1);
  return overlap >= GROUPING.readingRowOverlap * Math.min(boxHeight(anchor), boxHeight(other));
}

/**
 * 읽기 순서: 남은 덩어리 가운데 가장 위(같으면 왼쪽, 그다음 만든 순서)를 기준으로 삼고, 기준과 세로로 낮은 쪽
 * 높이의 절반 이상 겹치는 덩어리를 같은 행으로 모아 왼쪽부터(같으면 위, 그다음 만든 순서) 읽는다. 행끼리는
 * 기준의 위쪽 순서다. 기준은 행을 모으는 동안 바뀌지 않으므로 결과가 입력 순서와 정렬 구현에 흔들리지 않는다.
 */
function inReadingOrder(placed: readonly PlacedDraft[]): PlacedDraft[] {
  const remaining = [...placed].sort(
    (a, b) => byTopThenLeft(a.textBox, b.textBox) || a.draft.sequence - b.draft.sequence,
  );
  const ordered: PlacedDraft[] = [];
  while (remaining.length > 0) {
    const anchor = remaining[0];
    const row = remaining.filter((entry) => entry === anchor || isSameReadingRow(anchor.textBox, entry.textBox));
    row.sort(
      (a, b) => a.textBox.x1 - b.textBox.x1 || a.textBox.y1 - b.textBox.y1 || a.draft.sequence - b.draft.sequence,
    );
    ordered.push(...row);
    for (const entry of row) remaining.splice(remaining.indexOf(entry), 1);
  }
  return ordered;
}

/**
 * 검출(자연 좌표)을 글자 덩어리로 묶는다(입력 배열과 상자는 바꾸지 않는다).
 * - 좌표가 유한하지 않거나 넓이가 없는 상자는 무시한다(어디에도 세지 않는다).
 * - 높이 / 너비가 2.5 이상인 글자 상자는 세로쓰기로 보고 건너뛰며 skippedVertical로 센다.
 * - 말풍선 안 글자(text_bubble)는 겹치는 넓이가 가장 큰 말풍선(동점이면 작은 말풍선, 그다음 앞 말풍선)에
 *   교집합 / 글자 넓이가 0.5 이상일 때 붙인다. 말풍선 밖 글자(text_free)도 그 비율이 0.8 이상이면 말풍선에 붙인다.
 * - 한 말풍선에 붙은 글자 상자는 덩어리 하나(bubble-text, container = 말풍선 상자)로 합친다(위 → 아래 순서).
 * - 말풍선을 찾지 못한 글자 상자는 말풍선 밖 글자(free-text) 덩어리가 된다. 단, 이미 만든 덩어리의 글자 상자와
 *   같은 글자를 다른 클래스로 잡은 상자(작은 쪽 넓이의 0.85 이상 포함, 또는 IoU 0.5 이상)는 그 덩어리에 넣는다.
 *   검출 병합은 클래스마다 따로 하므로 이렇게 하지 않으면 같은 글자를 두 번 읽고 두 번 지운다.
 * - 읽기 순서는 위 → 아래이고, 세로 범위가 낮은 쪽 높이의 절반 이상 겹치는 덩어리는 왼쪽 → 오른쪽이다
 *   (inReadingOrder). id는 그 순서대로 "b1", "b2", …, order는 0부터다.
 */
export function groupStudioComicOcrTextBlocks(detections: readonly StudioComicOcrDetection[]): StudioComicOcrTextGrouping {
  const bubbles: StudioComicOcrBox[] = [];
  const texts: { readonly box: StudioComicOcrBox; readonly attachRatio: number }[] = [];
  for (const detection of detections) {
    if (!isUsableBox(detection.box)) continue;
    if (detection.label === "bubble") {
      bubbles.push(detection.box);
    } else {
      const attachRatio = detection.label === "text_bubble" ? GROUPING.bubbleTextAttach : GROUPING.freeTextAttach;
      texts.push({ box: detection.box, attachRatio });
    }
  }

  let skippedVertical = 0;
  const attached: StudioComicOcrBox[][] = bubbles.map(() => []);
  const unattached: StudioComicOcrBox[] = [];
  for (const text of texts) {
    if (boxHeight(text.box) / boxWidth(text.box) >= GROUPING.verticalRatio) {
      skippedVertical += 1;
      continue;
    }
    const best = bestBubbleFor(text.box, bubbles);
    if (best !== null && best.ratio >= text.attachRatio) {
      attached[best.index].push(text.box);
    } else {
      unattached.push(text.box);
    }
  }

  const drafts: DraftBlock[] = [];
  attached.forEach((boxes, index) => {
    if (boxes.length === 0) return;
    drafts.push({ kind: "bubble-text", container: bubbles[index], boxes: [...boxes], sequence: drafts.length });
  });
  for (const box of unattached) {
    const host = drafts.find((draft) => draft.boxes.some((existing) => isDuplicateText(existing, box)));
    if (host) {
      host.boxes.push(box);
    } else {
      drafts.push({ kind: "free-text", boxes: [box], sequence: drafts.length });
    }
  }

  const placed = drafts.map((draft): PlacedDraft => {
    draft.boxes.sort(byTopThenLeft);
    return { draft, textBox: unionBox(draft.boxes) };
  });
  const blocks = inReadingOrder(placed).map(({ draft, textBox }, order): StudioComicOcrBlockPlan => ({
    id: `b${order + 1}`,
    kind: draft.kind,
    textBox,
    textBoxes: [...draft.boxes],
    ...(draft.container ? { container: draft.container } : {}),
    order,
  }));
  return { blocks, bubbles: bubbles.length, skippedVertical };
}

function assertRaster(length: number, width: number, height: number, channels: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError("글자 인식에 쓸 영역 크기가 올바르지 않습니다.");
  }
  if (length !== width * height * channels) {
    throw new RangeError("글자 인식에 쓸 픽셀 버퍼 길이가 영역 크기와 맞지 않습니다.");
  }
}

/**
 * RGBA(행 우선, 픽셀당 4바이트)를 휘도(Rec.601: 0.299 R + 0.587 G + 0.114 B, 반올림)로 바꾼다. 알파는 쓰지
 * 않는다. 길이가 width × height × 4가 아니거나 크기가 1 이상의 정수가 아니면 RangeError.
 */
export function toStudioComicOcrGray(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8ClampedArray {
  assertRaster(rgba.length, width, height, 4);
  const gray = new Uint8ClampedArray(width * height);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const source = pixel * 4;
    gray[pixel] = Math.floor((rgba[source] * 299 + rgba[source + 1] * 587 + rgba[source + 2] * 114 + 500) / 1000);
  }
  return gray;
}

function otsuFromHistogram(histogram: Float64Array, total: number): number {
  let weightedTotal = 0;
  let highest = 0;
  for (let value = 0; value < 256; value += 1) {
    weightedTotal += value * histogram[value];
    if (histogram[value] > 0) highest = value;
  }
  let darkCount = 0;
  let darkSum = 0;
  let bestScore = -1;
  let bestThreshold = highest;
  for (let value = 0; value < 256; value += 1) {
    darkCount += histogram[value];
    if (darkCount === 0) continue;
    const lightCount = total - darkCount;
    if (lightCount === 0) break;
    darkSum += value * histogram[value];
    const score = darkCount * lightCount * (darkSum / darkCount - (weightedTotal - darkSum) / lightCount) ** 2;
    if (score > bestScore) {
      bestScore = score;
      bestThreshold = value;
    }
  }
  return bestThreshold;
}

/**
 * Otsu 문턱(0~255 정수)을 구한다: 값이 문턱 이하인 쪽(어두운 쪽)과 초과인 쪽의 클래스 간 분산이 가장 큰 문턱
 * 가운데 가장 작은 값. 값은 반올림해 0~255로 자르고, 유한하지 않은 값은 뺀다. 값이 한 가지뿐이면 그 값(모두
 * 어두운 쪽), 값이 없으면 0이다.
 */
export function otsuStudioComicOcrThreshold(gray: ArrayLike<number>): number {
  const histogram = new Float64Array(256);
  let total = 0;
  for (let index = 0; index < gray.length; index += 1) {
    const value = gray[index];
    if (!Number.isFinite(value)) continue;
    histogram[Math.min(255, Math.max(0, Math.round(value)))] += 1;
    total += 1;
  }
  return total === 0 ? 0 : otsuFromHistogram(histogram, total);
}

/** Otsu 문턱과 잉크가 어두운 쪽(문턱 이하)인지. */
export interface StudioComicOcrInkSide {
  readonly threshold: number;
  readonly inkIsDark: boolean;
}

/** 바깥 테두리(맨 위·아래 행, 맨 왼쪽·오른쪽 열) 픽셀 가운데 어두운 쪽 수와 전체 수. */
function borderDarkCount(gray: Uint8ClampedArray | Uint8Array, width: number, height: number, threshold: number) {
  let dark = 0;
  let count = 0;
  const visit = (index: number) => {
    count += 1;
    if (gray[index] <= threshold) dark += 1;
  };
  for (let x = 0; x < width; x += 1) {
    visit(x);
    if (height > 1) visit((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    visit(y * width);
    if (width > 1) visit(y * width + width - 1);
  }
  return { dark, count };
}

/**
 * 잉크 쪽 판정: Otsu로 나눈 두 쪽 가운데 소수 쪽(같으면 어두운 쪽)이 잉크다(흰 글자도 잡는다). 단, 소수 쪽이
 * 영역의 30% 이상이라 애매하면(굵은 글자를 바짝 자른 영역) 바깥 테두리의 60% 이상을 차지하는 쪽을 바탕으로 본다.
 * gray는 width × height 회색조(행 우선)다(크기 검사는 호출부가 한다).
 */
export function studioComicOcrInkSide(
  gray: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): StudioComicOcrInkSide {
  const threshold = otsuStudioComicOcrThreshold(gray);
  let dark = 0;
  for (let index = 0; index < gray.length; index += 1) {
    if (gray[index] <= threshold) dark += 1;
  }
  const light = gray.length - dark;
  let inkIsDark = dark <= light;
  if (Math.min(dark, light) >= LINES.ambiguousMinority * gray.length) {
    const border = borderDarkCount(gray, width, height, threshold);
    if (border.dark >= LINES.borderDecisive * border.count) inkIsDark = false;
    else if (border.count - border.dark >= LINES.borderDecisive * border.count) inkIsDark = true;
  }
  return { threshold, inkIsDark };
}

/** studioComicOcrInkSide로 정한 잉크(1)·바탕(0) 마스크(width × height, 행 우선). */
export function studioComicOcrInkMask(gray: Uint8ClampedArray | Uint8Array, width: number, height: number): Uint8Array {
  const { threshold, inkIsDark } = studioComicOcrInkSide(gray, width, height);
  const ink = new Uint8Array(gray.length);
  for (let index = 0; index < gray.length; index += 1) {
    ink[index] = (gray[index] <= threshold) === inkIsDark ? 1 : 0;
  }
  return ink;
}

/** 정렬한 값의 가운데 값(개수가 짝수면 가운데 두 값 가운데 큰 쪽). 빈 목록이면 0. */
function upperMedian(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 행 범위 [start, end). */
interface RowBand { readonly start: number; readonly end: number }

/** 줄 나누기에 쓰는 잉크 영역: 행 투영과 글자 폭 추정은 열 [left, right)만 본다. */
interface InkField { readonly ink: Uint8Array; readonly width: number; readonly height: number; readonly left: number; readonly right: number }

const bandHeight = (band: RowBand): number => band.end - band.start;

function rowBandsOf(field: InkField): RowBand[] {
  const minInk = Math.max(LINES.rowInkMin, LINES.rowInkWidth * field.width);
  const bands: RowBand[] = [];
  let start = -1;
  for (let y = 0; y < field.height; y += 1) {
    const row = y * field.width;
    let count = 0;
    for (let x = field.left; x < field.right; x += 1) count += field.ink[row + x];
    if (count >= minInk) {
      if (start < 0) start = y;
    } else if (start >= 0) {
      bands.push({ start, end: y });
      start = -1;
    }
  }
  if (start >= 0) bands.push({ start, end: field.height });
  return bands;
}

interface InkRun { readonly start: number; readonly end: number; readonly id: number }

/**
 * 글자 폭 추정: 잉크를 8방향 연결 성분으로 묶어(가로 구간 단위 union-find) 성분마다 가장 긴 가로 구간을 재고,
 * 그 최댓값의 0.25배 이상인 성분들의 중앙값을 돌려준다(점·세로획은 뺀다). 잉크가 없으면 0.
 */
function glyphWidthOf(field: InkField): number {
  const parent: number[] = [];
  const runLength: number[] = [];
  const find = (start: number): number => {
    let node = start;
    while (parent[node] !== node) {
      parent[node] = parent[parent[node]];
      node = parent[node];
    }
    return node;
  };
  let previous: InkRun[] = [];
  for (let y = 0; y < field.height; y += 1) {
    const row = y * field.width;
    const current: InkRun[] = [];
    let x = field.left;
    while (x < field.right) {
      if (field.ink[row + x] === 0) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < field.right && field.ink[row + x] === 1) x += 1;
      const id = parent.length;
      parent.push(id);
      runLength.push(x - start);
      current.push({ start, end: x, id });
    }
    // 두 구간 [a0, a1)·[b0, b1)은 max(a0, b0) <= min(a1, b1)이면 8방향으로 닿는다.
    let first = 0;
    for (const run of current) {
      while (first < previous.length && previous[first].end < run.start) first += 1;
      for (let index = first; index < previous.length && previous[index].start <= run.end; index += 1) {
        const a = find(previous[index].id);
        const b = find(run.id);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
    previous = current;
  }
  const widest = new Map<number, number>();
  runLength.forEach((length, id) => {
    const root = find(id);
    widest.set(root, Math.max(widest.get(root) ?? 0, length));
  });
  const values = [...widest.values()];
  const longest = values.reduce((max, value) => Math.max(max, value), 0);
  return upperMedian(values.filter((value) => value >= LINES.glyphWidthFloor * longest));
}

/** 간격이 gapLimit보다 좁고 합친 높이가 heightCap 이하인 이웃 띠를 가장 좁은 간격부터(같으면 위쪽부터) 합친다. */
function mergeNarrowGaps(bands: readonly RowBand[], gapLimit: number, heightCap: number): RowBand[] {
  const merged = [...bands];
  for (;;) {
    let pick = -1;
    let pickGap = Number.POSITIVE_INFINITY;
    for (let index = 0; index + 1 < merged.length; index += 1) {
      const gap = merged[index + 1].start - merged[index].end;
      if (!(gap < gapLimit) || merged[index + 1].end - merged[index].start > heightCap) continue;
      if (gap < pickGap) {
        pickGap = gap;
        pick = index;
      }
    }
    if (pick < 0) return merged;
    merged.splice(pick, 2, { start: merged[pick].start, end: merged[pick + 1].end });
  }
}

/** 띠의 행 안에서 가장 긴 가로 잉크 구간 길이(열 [left, right)). */
function widestRunIn(field: InkField, band: RowBand): number {
  let widest = 0;
  for (let y = band.start; y < band.end; y += 1) {
    const row = y * field.width;
    let run = 0;
    for (let x = field.left; x < field.right; x += 1) {
      run = field.ink[row + x] === 1 ? run + 1 : 0;
      if (run > widest) widest = run;
    }
  }
  return widest;
}

/** 조각 규칙: height보다 낮으면 조각, 가장 긴 가로 구간이 strokeRun 이상이면 가로획 모양. */
interface FragmentRule { readonly height: number; readonly strokeRun: number; readonly strokeReach: number; readonly dotReach: number }

/** 조각을 가장 가까운 줄(간격이 같으면 위 줄)에 붙인다. 너무 먼 조각은 그대로 한 줄로 남긴다. */
function attachFragments(field: InkField, bands: readonly RowBand[], rule: FragmentRule): RowBand[] {
  const lines = [...bands];
  const kept = new Set<RowBand>();
  for (;;) {
    if (lines.length < 2) return lines;
    const index = lines.findIndex((band) => bandHeight(band) < rule.height && !kept.has(band));
    if (index < 0) return lines;
    const band = lines[index];
    const up = index > 0 ? band.start - lines[index - 1].end : Number.POSITIVE_INFINITY;
    const down = index + 1 < lines.length ? lines[index + 1].start - band.end : Number.POSITIVE_INFINITY;
    const reach = widestRunIn(field, band) >= rule.strokeRun ? rule.strokeReach : rule.dotReach;
    if (!(Math.min(up, down) < reach)) {
      kept.add(band);
    } else if (up <= down) {
      lines.splice(index - 1, 2, { start: lines[index - 1].start, end: band.end });
    } else {
      lines.splice(index, 2, { start: band.start, end: lines[index + 1].end });
    }
  }
}

/** from에서 step 방향으로 잉크 열을 따라가며, limit 이상 이어진 빈 열을 만나기 전 마지막 잉크 열을 돌려준다. */
function growThroughGaps(columns: Uint8Array, from: number, step: 1 | -1, limit: number): number {
  let last = from;
  let gap = 0;
  for (let x = from + step; x >= 0 && x < columns.length && gap < limit; x += step) {
    if (columns[x] === 1) {
      last = x;
      gap = 0;
    } else {
      gap += 1;
    }
  }
  return last;
}

/** 줄 띠의 잉크 가로 범위 [left, right). grow면 가운데 열에서 시작해 짧은 빈 열을 건너 바깥으로 넓힌다. */
function inkSpanOf(field: InkField, band: RowBand, grow: boolean): { left: number; right: number } | null {
  const columns = new Uint8Array(field.width);
  for (let y = band.start; y < band.end; y += 1) {
    const row = y * field.width;
    for (let x = 0; x < field.width; x += 1) {
      if (field.ink[row + x] === 1) columns[x] = 1;
    }
  }
  let left = -1;
  let right = -1;
  for (let x = field.left; x < field.right; x += 1) {
    if (columns[x] === 1) {
      if (left < 0) left = x;
      right = x;
    }
  }
  if (left < 0) return null;
  if (!grow) return { left, right: right + 1 };
  const limit = LINES.sideGrowGap * bandHeight(band);
  return { left: growThroughGaps(columns, left, -1, limit), right: growThroughGaps(columns, right, 1, limit) + 1 };
}

function lineBoxOf(field: InkField, band: RowBand, grow: boolean): StudioComicOcrBox | null {
  const span = inkSpanOf(field, band, grow);
  if (span === null) return null;
  const lineHeight = bandHeight(band);
  const margin = Math.max(LINES.marginMin, LINES.margin * lineHeight);
  const pad = LINES.sidePad * lineHeight;
  return {
    x1: Math.max(0, Math.floor(span.left - pad)),
    y1: Math.max(0, Math.floor(band.start - margin)),
    x2: Math.min(field.width, Math.ceil(span.right + pad)),
    y2: Math.min(field.height, Math.ceil(band.end + margin)),
  };
}

/** splitStudioComicOcrLines 선택 사항. */
export interface StudioComicOcrLineSplitOptions {
  /** 말풍선 안 글자처럼 양옆에 테두리선이 들어올 수 있으면 true: 행 투영에 가운데 90% 열만 쓴다. */
  readonly trimSides: boolean;
}

/**
 * 글자 덩어리 영역의 회색조(width × height, 행 우선)를 글줄 상자로 나눈다. 결과는 영역 좌표의 정수 상자이고
 * 위 → 아래 순서다. 잉크가 없으면 빈 배열.
 * 1. Otsu 문턱으로 나누고 소수 쪽을 잉크로 본다(어두운 바탕의 흰 글자도 읽는다). 소수 쪽이 30% 이상이면 바깥
 *    테두리의 60% 이상을 차지하는 쪽을 바탕으로 본다.
 * 2. 행마다 잉크 수를 센다(trimSides면 양옆 5%씩 뺀 가운데 90% 열만). max(2, 너비의 1%) 이상인 행이 켜진
 *    행이고, 켜진 행이 이어진 구간이 띠다.
 * 3. 기준 = max(띠 높이 중앙값, 글자 폭). 글자 폭은 연결 성분마다 가장 긴 가로 잉크 구간을 재어, 가장 긴 값의
 *    0.25배 이상인 성분들의 중앙값이다. 간격이 기준의 0.3배보다 좁은 이웃 띠를 좁은 간격부터 합치되, 합친 높이가
 *    기준의 2배를 넘으면 합치지 않는다.
 * 4. 합친 띠 높이 중앙값의 0.35배보다 낮은 조각은 가로획 모양(가장 긴 가로 구간이 글자 폭의 0.35배 이상)이면
 *    기준의 0.6배, 점 모양이면 0.3배보다 가까운 줄에 붙이고, 더 멀면 한 줄로 둔다.
 * 5. 줄 상자 = 위아래로 줄 높이의 12%(최소 2px), 좌우로 잉크 범위 ± 줄 높이의 0.25배를 더해 영역 안으로 자른 것.
 *    trimSides면 잉크 범위를 줄 높이 0.5배보다 짧은 빈 열 너머의 바깥쪽 잉크까지 넓힌다.
 * 크기나 버퍼 길이가 맞지 않으면 RangeError.
 */
export function splitStudioComicOcrLines(
  gray: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: StudioComicOcrLineSplitOptions,
): StudioComicOcrBox[] {
  assertRaster(gray.length, width, height, 1);
  const trim = options.trimSides ? Math.floor(width * LINES.trimSide) : 0;
  const field: InkField = { ink: studioComicOcrInkMask(gray, width, height), width, height, left: trim, right: width - trim };
  const bands = rowBandsOf(field);
  if (bands.length === 0) return [];
  const glyphWidth = glyphWidthOf(field);
  const reference = Math.max(upperMedian(bands.map(bandHeight)), glyphWidth);
  const merged = mergeNarrowGaps(bands, LINES.gapMerge * reference, LINES.mergedHeightCap * reference);
  const lines = attachFragments(field, merged, {
    height: LINES.fragmentHeight * upperMedian(merged.map(bandHeight)),
    strokeRun: LINES.strokeFragment * glyphWidth,
    strokeReach: LINES.strokeReach * reference,
    dotReach: LINES.dotReach * reference,
  });
  const boxes: StudioComicOcrBox[] = [];
  for (const band of lines) {
    const box = lineBoxOf(field, band, options.trimSides);
    if (box !== null) boxes.push(box);
  }
  return boxes;
}

/** 높이 48로 맞추면 너비가 640을 넘는지(인식기 입력 크기 계획과 같은 반올림). */
function exceedsRecognizerWidth(width: number, height: number): boolean {
  return Math.round((width * STUDIO_COMIC_OCR_LIMITS.lineHeight) / height) > STUDIO_COMIC_OCR_LIMITS.lineMaxWidth;
}

/** 열 [start, end) 가운데 잉크 열 사이에 끼인, 너비가 minWidth 이상인 빈 열 묶음의 가운데에 가장 가까운 나눔 위치. */
function splitColumnOf(columns: Uint8Array, start: number, end: number, minWidth: number): number | null {
  let first = -1;
  let last = -1;
  for (let x = start; x < end; x += 1) {
    if (columns[x] === 1) {
      if (first < 0) first = x;
      last = x;
    }
  }
  const center = (start + end) / 2;
  let best: number | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  let runStart = -1;
  for (let x = first; first >= 0 && x <= last; x += 1) {
    if (columns[x] === 0) {
      if (runStart < 0) runStart = x;
      continue;
    }
    if (runStart >= 0 && x - runStart >= minWidth && Math.abs((runStart + x) / 2 - center) < bestDistance) {
      bestDistance = Math.abs((runStart + x) / 2 - center);
      best = Math.floor((runStart + x) / 2);
    }
    runStart = -1;
  }
  return best;
}

/**
 * 줄 상자(영역 좌표)를 높이 48로 맞췄을 때 너비가 640을 넘으면(반올림 기준) 나눈다. 잉크 열 사이의 빈 열 묶음
 * 가운데 너비가 그 줄 잉크 높이의 0.25배 이상인 것에서, 가운데에 가장 가까운 묶음(같으면 왼쪽)의 한가운데 열을
 * 나눔 위치로 삼고, 나눈 조각마다 다시 본다. 나눌 빈 열이 없으면 그 조각을 그대로 둔다(인식기가 640으로 줄여
 * 넣는다). 결과는 왼쪽 → 오른쪽 순서이고, 바깥 두 끝과 y1·y2는 넘겨받은 상자 값 그대로, 나눔 위치는 정수다.
 * 나눌 필요가 없거나 상자가 영역 밖이면 [line]을 그대로 돌려준다. 잉크 판정은 splitStudioComicOcrLines와 같다
 * (영역 전체 기준). 크기나 버퍼 길이가 맞지 않으면 RangeError.
 */
export function splitStudioComicOcrWideLine(
  gray: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  line: StudioComicOcrBox,
): StudioComicOcrBox[] {
  assertRaster(gray.length, width, height, 1);
  const lineHeight = boxHeight(line);
  if (!isUsableBox(line) || !exceedsRecognizerWidth(boxWidth(line), lineHeight)) return [line];
  const left = Math.max(0, Math.floor(line.x1));
  const right = Math.min(width, Math.ceil(line.x2));
  const top = Math.max(0, Math.floor(line.y1));
  const bottom = Math.min(height, Math.ceil(line.y2));
  if (right <= left || bottom <= top) return [line];
  const ink = studioComicOcrInkMask(gray, width, height);
  const columns = new Uint8Array(width);
  let inkTop = -1;
  let inkBottom = -1;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      if (ink[y * width + x] === 0) continue;
      columns[x] = 1;
      if (inkTop < 0) inkTop = y;
      inkBottom = y + 1;
    }
  }
  if (inkTop < 0) return [line];
  const minGap = LINES.wideSplitGap * (inkBottom - inkTop);
  const pieceBox = (start: number, end: number): StudioComicOcrBox => ({
    x1: start === left ? line.x1 : start,
    y1: line.y1,
    x2: end === right ? line.x2 : end,
    y2: line.y2,
  });
  const pieces: StudioComicOcrBox[] = [];
  // 왼쪽 조각부터 처리하도록 오른쪽 조각을 먼저 쌓는다(재귀 깊이 없이 왼쪽 → 오른쪽 순서를 지킨다).
  const pending: Array<readonly [number, number]> = [[left, right]];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [start, end] = next;
    const box = pieceBox(start, end);
    const split = exceedsRecognizerWidth(boxWidth(box), lineHeight) ? splitColumnOf(columns, start, end, minGap) : null;
    if (split === null) pieces.push(box);
    else pending.push([split, end], [start, split]);
  }
  return pieces;
}
