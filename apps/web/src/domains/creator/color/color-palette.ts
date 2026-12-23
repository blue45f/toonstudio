// 주요 색상 팔레트 추출 — 100% 브라우저(클라이언트) 실행, 서버·토큰 비용 0원.
// 이미지에서 픽셀을 고르게 뽑아 비슷한 색끼리 묶고, 많이 쓴 묶음부터 그 묶음의 실제 색을 돌려준다.
//
// 배경 제거된 이미지의 투명 영역은 "색"이 아니므로 집계에서 제외한다(alpha < 20).

import { computeCiede2000, oklchToCieLab, type CieLabColor } from "../webtoon-continuity-guard/continuity-color-math";
import { hexToOklch } from "./studio-recolor-artwork-engine";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("이미지를 불러오지 못했어요."));
    img.src = src;
  });
}

// 채널 값을 이 폭으로 나눠 비슷한 색끼리 묶는다. 묶는 데만 쓰고, 색으로 돌려주지 않는다.
const QUANTIZE_STEP = 32;
// 묶음에서 이만큼을 차지한 색이 있으면 칠한 색으로 본다. 없으면(사진) 묶음의 평균을 쓴다.
const FLAT_COLOR_SHARE = 0.2;
// CIEDE2000 색차가 이 이하인 두 칸은 같은 색처럼 보인다.
const SAME_SWATCH_DIFFERENCE = 4;
// 살펴볼 픽셀 수. 긴 변이 아니라 넓이로 정해야 세로로 긴 웹툰도 고르게 본다.
const MAX_SAMPLES = 10_000;
// 이 알파 미만은 "실질적으로 투명"으로 보고 집계에서 제외한다.
const ALPHA_SKIP_THRESHOLD = 20;

interface PixelGroup {
  pixels: number;
  red: number;
  green: number;
  blue: number;
  /** 묶음 안에서 똑같은 색(0xrrggbb)이 나온 횟수. */
  readonly exact: Map<number, number>;
}

interface Swatch {
  readonly hex: string;
  readonly lab: CieLabColor;
  pixels: number;
}

function toHex(rgb: number): string {
  return `#${rgb.toString(16).padStart(6, "0")}`;
}

/** 칠한 색이 뚜렷하면 그 색 그대로, 아니면 묶음의 평균. */
function groupColor(group: PixelGroup): string {
  let most = 0;
  let mostUsed = 0;
  for (const [rgb, uses] of group.exact) {
    if (uses <= mostUsed) continue;
    most = rgb;
    mostUsed = uses;
  }
  if (mostUsed >= group.pixels * FLAT_COLOR_SHARE) return toHex(most);
  const mean = (sum: number) => Math.round(sum / group.pixels);
  return toHex((mean(group.red) << 16) | (mean(group.green) << 8) | mean(group.blue));
}

function groupPixels(rgba: Uint8ClampedArray): PixelGroup[] {
  const groups = new Map<number, PixelGroup>();
  const bucket = (channel: number) => Math.round(channel / QUANTIZE_STEP);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < ALPHA_SKIP_THRESHOLD) continue;
    const red = rgba[i]!;
    const green = rgba[i + 1]!;
    const blue = rgba[i + 2]!;
    const key = (bucket(red) << 8) | (bucket(green) << 4) | bucket(blue);
    let group = groups.get(key);
    if (!group) {
      group = { pixels: 0, red: 0, green: 0, blue: 0, exact: new Map() };
      groups.set(key, group);
    }
    const rgb = (red << 16) | (green << 8) | blue;
    group.pixels += 1;
    group.red += red;
    group.green += green;
    group.blue += blue;
    group.exact.set(rgb, (group.exact.get(rgb) ?? 0) + 1);
  }
  return [...groups.values()].sort((left, right) => right.pixels - left.pixels);
}

/** 묶음의 경계에 걸쳐 갈라진 같은 색을 많이 쓴 쪽에 합친다. */
function mainColors(groups: readonly PixelGroup[]): Swatch[] {
  const swatches: Swatch[] = [];
  for (const group of groups) {
    const hex = groupColor(group);
    const lab = oklchToCieLab(hexToOklch(hex));
    const same = swatches.find((swatch) => computeCiede2000(swatch.lab, lab) <= SAME_SWATCH_DIFFERENCE);
    if (same) same.pixels += group.pixels;
    else swatches.push({ hex, lab, pixels: group.pixels });
  }
  return swatches.sort((left, right) => right.pixels - left.pixels);
}

/**
 * 이미지의 주요 색상을 추출해 등장 빈도순 헥스 문자열 배열로 반환한다.
 * @param src 원본 이미지 URL(업로드 자산은 data URL 이라 CORS 문제 없음)
 * @param count 반환할 색상 개수(기본 6) — 실제 고유 색이 더 적으면 그만큼만 반환한다.
 */
export async function extractPalette(src: string, count = 6): Promise<string[]> {
  const img = await loadImage(src);

  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) throw new Error("이미지 크기를 확인할 수 없어요.");

  const scale = Math.min(1, Math.sqrt(MAX_SAMPLES / (naturalW * naturalH)));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들 수 없어요.");
  // 줄이면서 이웃한 픽셀을 섞으면 그림에 없는 색이 생긴다.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  return mainColors(groupPixels(data)).slice(0, count).map((swatch) => swatch.hex);
}
