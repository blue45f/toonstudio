/**
 * 필터 갤러리 · 노이즈 · 톤 지우기(`noise.remove-tones`) — 스캔하거나 병합한 원고에서 망점(스크린톤 점)을 지우거나 회색으로 바꾸고
 * 선화는 남긴다.
 *
 * CLIP STUDIO PAINT 사용 설명서 "Remove tones (Technology preview)"
 * (https://help.clip-studio.com/en-us/manual_en/390_filters/Smart_Tools.htm)의 기능 설명만 보고 새로 구현했다: 래스터 레이어의
 * 스크린톤을 지우거나(Delete tones from selected layer) 회색으로 바꾼다(Change tones to grayscale). 설명서의 기능은 서버에서
 * 해석하지만, 여기서는 기기 안에서 고전적인 연결 성분 분석으로 근사한다(범위·기본값은 여기서 정했다).
 *   - 어두움: 흰 종이 위에 합성한 밝기 255 − (255 − Y)·α(Y 는 Rec.601 밝기, 투명 픽셀은 종이). 문턱보다 어두운 픽셀을 8방향으로
 *     이어 묶고, 가로·세로가 모두 점 크기 이하인 묶음을 망점, 나머지를 선으로 본다. 선에 닿은 망점은 선과 한 묶음이라 남는다.
 *   - 번진 가장자리: 망점 둘레의 안티에일리어싱 회색(문턱보다 밝지만 종이보다 어두운 픽셀)은 이웃에 망점이 있고 선이 없으면 망점에
 *     넣는다.
 *   - 흰색으로·투명하게 지우기: 망점 픽셀을 흰색으로 바꾸거나(알파 유지) 알파를 0 으로 한다.
 *   - 회색으로: 망점에서 선을 넘지 않고 2 × 점 크기 걸음 안에 닿는 픽셀을 톤 영역으로 보고(패널 테두리 밖으로 새지 않는다), 그
 *     영역의 밝기를 반경 2 × 점 크기 상자 평균(톤 영역 안)으로 바꿔 점이 덮던 비율만큼의 불투명한 회색으로 만든다. 투명한 바탕 위
 *     톤도 회색 면이 된다.
 *   선과 톤 영역 밖 픽셀은 그대로다. 무작위성이 없어 결과는 시드와 무관하다. 점 크기는 문서 px 이라 context.scale 을 곱한다.
 */
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type {
  StudioFilterGalleryContext,
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const MODE = paramSelect(
  "mode",
  "방식",
  paramChoices(["white", "흰색으로 지우기"], ["transparent", "투명하게 지우기"], ["gray", "회색으로"]),
  "white",
);
const DOT = paramSlider("dotSize", "점 크기", 1, 24, 6, "px");
const THRESHOLD = paramSlider("threshold", "어두움 문턱", 1, 254, 128);
/** 번진 가장자리로 볼 수 있는 가장 밝은 값(이보다 밝으면 종이). */
const PAPER = 250;

/** 픽셀 분류: 종이(0)·망점(1)·선(2). */
const PAPER_PIXEL = 0, TONE_PIXEL = 1, LINE_PIXEL = 2;

/** 흰 종이 위에 합성한 밝기(0~255). 투명 픽셀의 숨은 RGB 는 쓰지 않는다. */
function compositeLuma(data: Uint8ClampedArray, offset: number): number {
  const alpha = data[offset + 3]! / 255;
  if (alpha === 0) return 255;
  const luma = 0.299 * data[offset]! + 0.587 * data[offset + 1]! + 0.114 * data[offset + 2]!;
  return 255 - (255 - luma) * alpha;
}

/**
 * 픽셀마다 종이·망점·선을 가른다. 어두운 픽셀을 8방향 연결 성분으로 묶어(스택 채우기) 경계 상자가 점 크기 안이면 망점, 아니면 선.
 * 그다음 번진 가장자리(망점 이웃이고 선 이웃이 아닌, 종이보다 어두운 밝은 픽셀)를 망점에 더한다.
 */
function classify(luma: Float32Array, width: number, height: number, threshold: number, dot: number): Uint8Array {
  const count = width * height;
  const kind = new Uint8Array(count);
  const seen = new Uint8Array(count);
  const stack = new Int32Array(count);
  const members = new Int32Array(count);
  for (let start = 0; start < count; start += 1) {
    if (seen[start] || luma[start]! >= threshold) continue;
    let top = 0, size = 0;
    stack[top++] = start;
    seen[start] = 1;
    let minX = start % width, maxX = minX, minY = (start / width) | 0, maxY = minY;
    while (top > 0) {
      const index = stack[--top]!;
      members[size++] = index;
      const x = index % width, y = (index / width) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if ((dx === 0 && dy === 0) || nx < 0 || nx >= width) continue;
          const next = ny * width + nx;
          if (seen[next] || luma[next]! >= threshold) continue;
          seen[next] = 1;
          stack[top++] = next;
        }
      }
    }
    const tone = maxX - minX + 1 <= dot && maxY - minY + 1 <= dot;
    for (let member = 0; member < size; member += 1) kind[members[member]!] = tone ? TONE_PIXEL : LINE_PIXEL;
  }
  // 번진 가장자리(한 픽셀 고리). 원래 분류만 보고 정해 순서와 무관하다.
  const halo = new Uint8Array(count);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (kind[index] !== PAPER_PIXEL || luma[index]! >= PAPER) continue;
      let nearTone = false, nearLine = false;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbour = kind[ny * width + nx];
          if (neighbour === TONE_PIXEL) nearTone = true;
          else if (neighbour === LINE_PIXEL) nearLine = true;
        }
      }
      if (nearTone && !nearLine) halo[index] = 1;
    }
  }
  for (let index = 0; index < count; index += 1) if (halo[index]) kind[index] = TONE_PIXEL;
  return kind;
}

/**
 * 망점에서 선을 넘지 않고 reach 걸음(8방향) 안에 닿는 픽셀을 1 로 한다(선을 막는 측지 팽창, 너비 우선 탐색). 톤 영역이 패널 테두리
 * 같은 선 밖으로 새지 않고, 선에 붙어 선과 한 묶음이 된 망점 자리의 빈틈은 양옆 망점에서 채운다.
 */
function toneArea(kind: Uint8Array, width: number, height: number, reach: number): Uint8Array {
  const count = width * height;
  const distance = new Int32Array(count).fill(-1);
  const queue = new Int32Array(count);
  let head = 0, tail = 0;
  for (let index = 0; index < count; index += 1) {
    if (kind[index] === TONE_PIXEL) {
      distance[index] = 0;
      queue[tail++] = index;
    }
  }
  while (head < tail) {
    const index = queue[head++]!, step = distance[index]! + 1;
    if (step > reach) continue;
    const x = index % width, y = (index / width) | 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx += 1) {
        const nx = x + dx;
        if ((dx === 0 && dy === 0) || nx < 0 || nx >= width) continue;
        const next = ny * width + nx;
        if (distance[next] !== -1 || kind[next] === LINE_PIXEL) continue;
        distance[next] = step;
        queue[tail++] = next;
      }
    }
  }
  const area = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) area[index] = distance[index]! >= 0 ? 1 : 0;
  return area;
}

/** 합 표(summed-area table). 너비 width + 1. */
function summedArea(values: Float64Array, width: number, height: number): Float64Array {
  const table = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += values[y * width + x]!;
      table[(y + 1) * (width + 1) + x + 1] = table[y * (width + 1) + x + 1]! + row;
    }
  }
  return table;
}

function boxSum(table: Float64Array, width: number, x0: number, y0: number, x1: number, y1: number): number {
  const stride = width + 1;
  return table[y1 * stride + x1]! - table[y0 * stride + x1]! - table[y1 * stride + x0]! + table[y0 * stride + x0]!;
}

function removeTones(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const dot = Math.max(1, Math.round(readSlider(params, DOT) * scale));
  const threshold = readSlider(params, THRESHOLD), mode = readSelect(params, MODE);
  const count = width * height;
  const luma = new Float32Array(count);
  for (let index = 0; index < count; index += 1) luma[index] = compositeLuma(data, index * 4);
  const kind = classify(luma, width, height, threshold, dot);

  if (mode !== "gray") {
    for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
      if (kind[index] !== TONE_PIXEL) continue;
      if (mode === "transparent") data[offset + 3] = 0;
      else if (data[offset + 3]! > 0) {
        data[offset] = 255; data[offset + 1] = 255; data[offset + 2] = 255;
      }
    }
    return;
  }

  // 회색으로: 톤 영역 = 망점에서 선을 넘지 않고 2 × 점 크기 걸음 안. 그 영역 픽셀의 밝기를 반경 2 × 점 크기 상자 안 톤 영역 평균으로.
  const area = toneArea(kind, width, height, 2 * dot);
  const values = new Float64Array(count), weights = new Float64Array(count);
  for (let index = 0; index < count; index += 1) {
    if (area[index] && kind[index] !== LINE_PIXEL) {
      values[index] = luma[index]!; weights[index] = 1;
    }
  }
  const valueTable = summedArea(values, width, height), weightTable = summedArea(weights, width, height);
  const radius = 2 * dot;
  for (let y = 0, index = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x += 1, index += 1) {
      if (!area[index] || kind[index] === LINE_PIXEL) continue;
      const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1);
      const weight = boxSum(weightTable, width, x0, y0, x1, y1);
      if (weight <= 0) continue;
      const gray = boxSum(valueTable, width, x0, y0, x1, y1) / weight, offset = index * 4;
      data[offset] = gray; data[offset + 1] = gray; data[offset + 2] = gray; data[offset + 3] = 255;
    }
  }
}

const removeTonesEffect: StudioFilterGalleryEffectDef = {
  id: "noise.remove-tones",
  category: "noise",
  label: "톤 지우기",
  description:
    "스캔·병합한 원고에서 점 크기 이하로 떨어진 망점(스크린톤 점)을 찾아 흰색·투명으로 지우거나, 점이 덮던 비율의 회색 면으로 바꿉니다. 이어진 선화와 선에 닿은 점은 남깁니다.",
  references: [
    "CLIP STUDIO PAINT · 톤 삭제(Remove tones: Delete tones / Change tones to grayscale)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Smart_Tools.htm",
  ],
  params: [MODE, DOT, THRESHOLD],
  // 2026-11-30 실측(512² 사진형 그림, 기능 문서 §3 방식) 기본값 약 0.60 단위 → 1.15배 해 0.7. 회색으로(측지 팽창·합 표 상자
  // 평균)는 약 1.6~2.1배라 실측 표가 맡는다.
  cost: 0.7,
  apply: removeTones,
};

/** 톤 지우기 효과(분류 noise). 등록부가 노이즈 분류 끝에 둔다. */
export const STUDIO_FILTER_GALLERY_REMOVE_TONES_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [removeTonesEffect];
