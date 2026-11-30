/**
 * 필터 갤러리 · 스케치 · 선화·톤 변환(`sketch.lines-and-tones`).
 *
 * CLIP STUDIO PAINT 사용 설명서 [Convert to lines and tones](https://help.clip-studio.com/en-us/manual_en/390_filters/Convert_to_lines_and_tones_(EX_only).htm)
 * 의 이미지 설정 설명만 보고 새로 구현했다: 선(굵기·세기·조각 지우기, 추출 전 포스터화, 검정 채움 문턱)과 톤(포스터화 단계, 회색,
 * 망점 모양·각도·선수). 범위·기본값·식은 여기서 정했다. 설명서의 결과는 선·톤 레이어로 나뉜 폴더지만 갤러리 효과는 한 레이어에
 * 합쳐 그린다(레이어 나누기·3D 레이어 입력·프리셋은 없다).
 * 계산:
 *   - 휘도: 알파를 곱해 반지름 1px 상자로 흐린 뒤 흐린 알파로 나눈 값(0~1). 투명 픽셀의 숨은 RGB 는 섞이지 않는다.
 *   - 선: 추출 전 포스터화 단계로 끊은 휘도의 소벨 기울기 크기가 문턱(세기 0% 240 → 100% 12, 휘도 0~255 기준 소벨 단위, 기하 보간)을
 *     넘고 기울기 방향(4방향으로 반올림)의 두 이웃보다 작지 않은 픽셀을 한 픽셀 중심선으로 둔다(비최대 억제). 8-이웃 묶음의 픽셀 수가
 *     조각 지우기 값보다 작은 묶음은 지운다. 중심선까지 정확한 유클리드 거리로 굵기의 반만큼 칠하고 경계 1px 를 부드럽게 한다.
 *   - 검정 채움: 휘도가 문턱 아래면 잉크.
 *   - 톤: 검정 채움 문턱과 흰색 사이를 (단계 + 1)칸으로 나눠 어두운 칸부터 농도 단계/(단계 + 1), …, 1/(단계 + 1) 로 채우고 가장 밝은
 *     칸은 종이다. 망점은 망점 톤 효과와 같은 스크린(선수·해상도 기준·각도·모양, 잉크 넓이 = 농도)이고, 회색 톤이면 같은 농도의 회색이다.
 *   - 잉크 덮임 = max(선, 검정 채움 또는 톤). 종이 투명이면 잉크 색에 알파 = 원래 알파 × 덮임, 아니면 흰 종이 위 잉크 색. 알파가 0 인
 *     픽셀은 건드리지 않는다.
 */
import { boxBlurPlane, sobel } from "./studio-filter-gallery-kernel-utils";
import { euclideanDistance } from "./studio-filter-gallery-map-edge";
import { paramColor, paramSlider, paramToggle, readColor, readSelect, readSlider, readToggle } from "./studio-filter-gallery-param-specs";
import {
  SCREENTONE_ANGLE,
  SCREENTONE_DPI,
  SCREENTONE_LPI,
  SCREENTONE_SHAPE,
  screentoneInkCoverage,
  screentonePeriod,
  screentoneScreen,
} from "./studio-filter-gallery-screentone";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const LINE_WIDTH = paramSlider("lineWidth", "선 굵기", 0, 10, 2, "px");
const STRENGTH = paramSlider("strength", "선 세기", 0, 100, 50, "%");
const FRAGMENTS = paramSlider("fragments", "조각 지우기", 0, 100, 12, "px");
const POSTERIZE = paramSlider("posterize", "추출 전 포스터화", 1, 8, 1, "단계");
const BLACK_FILL = paramSlider("blackFill", "검정 채움", 0, 100, 12, "%");
const TONE_LEVELS = paramSlider("toneLevels", "톤 단계", 0, 4, 2);
const GRAY_TONE = paramToggle("grayTone", "회색 톤", false);
const INK = paramColor("ink", "잉크 색", "#1a1a1a");
const TRANSPARENT = paramToggle("transparentPaper", "종이 투명", false);

/** 소벨 문턱(휘도 0~255 기준): 세기 0% 에서 240, 100% 에서 12 사이를 기하 보간한다. */
const STRONG_THRESHOLD = 240, WEAK_THRESHOLD = 12;
const SEED_SALT = 0x6c696e65;

/** 알파를 곱해 반지름 1px 상자로 흐린 휘도(0~1). 알파가 0 인 픽셀 값은 쓰지 않는다. */
function smoothLuma(image: StudioFilterGalleryImage): Float32Array {
  const { width, height, data } = image, count = width * height;
  const alpha = new Float32Array(count), luma = new Float32Array(count);
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const a = data[offset + 3]! / 255;
    alpha[index] = a;
    luma[index] = ((0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!) / 255) * a;
  }
  boxBlurPlane(alpha, width, height, 1);
  boxBlurPlane(luma, width, height, 1);
  for (let index = 0; index < count; index += 1) luma[index] = alpha[index]! > 1e-6 ? luma[index]! / alpha[index]! : 1;
  return luma;
}

/** 중심선(비최대 억제)을 찾고 작은 묶음을 지운 선 마스크(1 = 선). */
function centerLines(luma: Float32Array, width: number, height: number, threshold: number, minimum: number): Uint8Array {
  const scaled = new Float32Array(luma.length);
  for (let index = 0; index < luma.length; index += 1) scaled[index] = luma[index]! * 255;
  const { gx, gy, magnitude } = sobel(scaled, width, height);
  const lines = new Uint8Array(luma.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x, m = magnitude[index]!;
      if (m < threshold) continue;
      // 기울기 방향을 0°·45°·90°·135° 로 반올림해 그 방향 두 이웃과 비교한다.
      const angle = Math.atan2(gy[index]!, gx[index]!), octant = Math.round((angle / Math.PI) * 4) & 3;
      const dx = octant === 0 ? 1 : octant === 2 ? 0 : octant === 1 ? 1 : -1, dy = octant === 0 ? 0 : 1;
      const ax = x + dx, ay = y + dy, bx = x - dx, by = y - dy;
      const a = ax >= 0 && ax < width && ay >= 0 && ay < height ? magnitude[ay * width + ax]! : 0;
      const b = bx >= 0 && bx < width && by >= 0 && by < height ? magnitude[by * width + bx]! : 0;
      if (m >= a && m >= b) lines[index] = 1;
    }
  }
  if (minimum > 1) removeSmallComponents(lines, width, height, minimum);
  return lines;
}

/** 8-이웃 묶음의 픽셀 수가 minimum 보다 작은 묶음을 0 으로 지운다. */
function removeSmallComponents(mask: Uint8Array, width: number, height: number, minimum: number): void {
  const label = new Int32Array(mask.length).fill(-1), stack: number[] = [], members: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (mask[start] !== 1 || label[start] !== -1) continue;
    members.length = 0;
    stack.push(start);
    label[start] = start;
    while (stack.length > 0) {
      const index = stack.pop()!, x = index % width, y = (index - x) / width;
      members.push(index);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] === 1 && label[next] === -1) {
            label[next] = start;
            stack.push(next);
          }
        }
      }
    }
    if (members.length < minimum) for (const index of members) mask[index] = 0;
  }
}

function applyLinesAndTones(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: { readonly seed: number; readonly scale: number },
): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const luma = smoothLuma(image);
  // 선: 추출 전 포스터화 → 소벨 → 비최대 억제 → 작은 묶음 지우기 → 중심선까지 거리.
  const lineWidth = readSlider(params, LINE_WIDTH) * scale, levels = Math.round(readSlider(params, POSTERIZE));
  let lineDistance: Float32Array | null = null;
  if (lineWidth > 0) {
    const source = levels >= 2 ? luma.map((value) => Math.round(value * (levels - 1)) / (levels - 1)) : luma;
    const threshold = STRONG_THRESHOLD * (WEAK_THRESHOLD / STRONG_THRESHOLD) ** (readSlider(params, STRENGTH) / 100);
    const lines = centerLines(source, width, height, threshold, Math.round(readSlider(params, FRAGMENTS) * scale));
    const far = new Uint8Array(lines.length);
    for (let index = 0; index < lines.length; index += 1) far[index] = lines[index] === 1 ? 0 : 1;
    lineDistance = euclideanDistance(far, width, height);
  }
  // 채움: 검정 채움 문턱과 톤 단계.
  const black = readSlider(params, BLACK_FILL) / 100, toneLevels = Math.round(readSlider(params, TONE_LEVELS));
  const gray = readToggle(params, GRAY_TONE), ink = readColor(params, INK), transparent = readToggle(params, TRANSPARENT);
  const screen = screentoneScreen(
    readSelect(params, SCREENTONE_SHAPE), screentonePeriod(params, scale), readSlider(params, SCREENTONE_ANGLE), 0, 0,
    ((context.seed | 0) ^ SEED_SALT) | 0,
  );
  const half = lineWidth / 2;
  for (let y = 0, offset = 0, index = 0; y < height; y += 1) {
    const py = y + 0.5;
    for (let x = 0; x < width; x += 1, offset += 4, index += 1) {
      if (data[offset + 3] === 0) continue;
      const l = luma[index]!;
      let fill = 0;
      if (l < black) {
        fill = 1;
      } else if (toneLevels > 0) {
        const band = Math.floor(((l - black) / Math.max(1e-6, 1 - black)) * (toneLevels + 1));
        if (band < toneLevels) {
          const density = (toneLevels - band) / (toneLevels + 1);
          fill = gray ? density : screentoneInkCoverage(screen, x + 0.5, py, density);
        }
      }
      const line = lineDistance ? Math.min(1, Math.max(0, half + 0.5 - lineDistance[index]!)) : 0;
      const coverage = Math.max(fill, line);
      if (transparent) {
        data[offset] = ink[0]; data[offset + 1] = ink[1]; data[offset + 2] = ink[2];
        data[offset + 3] = data[offset + 3]! * coverage;
      } else {
        data[offset] = 255 + (ink[0] - 255) * coverage;
        data[offset + 1] = 255 + (ink[1] - 255) * coverage;
        data[offset + 2] = 255 + (ink[2] - 255) * coverage;
      }
    }
  }
}

const linesAndTones: StudioFilterGalleryEffectDef = {
  id: "sketch.lines-and-tones",
  category: "sketch",
  label: "선화·톤 변환",
  description: "사진·그림에서 윤곽선을 뽑아 굵기를 맞추고, 어두운 곳은 검정으로, 중간 명암은 몇 단계의 망점(또는 회색)으로 바꿔 만화 원고처럼 만듭니다.",
  references: [
    "CLIP STUDIO PAINT · 선화와 톤으로 변환(Convert to lines and tones: 선 굵기·세기·조각 지우기·추출 전 포스터화·검정 채움, 톤 포스터화·회색·모양·각도·선수)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Convert_to_lines_and_tones_(EX_only).htm",
  ],
  params: [
    LINE_WIDTH, STRENGTH, FRAGMENTS, POSTERIZE, BLACK_FILL, TONE_LEVELS, GRAY_TONE, SCREENTONE_SHAPE, SCREENTONE_LPI, SCREENTONE_DPI,
    SCREENTONE_ANGLE, INK, TRANSPARENT,
  ],
  // 2026-11-30 실측(512² 사진형 그림, 보정 효과 14종과 번갈아 잼): 기본 약 4.8 단위, 가장 무거운 변형(세기 100%) 약 5.8 × 1.15.
  cost: 6.7,
  apply: applyLinesAndTones,
};

/** 선화·톤 변환 효과(분류 sketch). 등록부가 스케치 분류 끝(망점 톤 뒤)에 둔다. */
export const STUDIO_FILTER_GALLERY_LINES_AND_TONES_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [linesAndTones];
