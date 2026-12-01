/**
 * 필터 갤러리 · 연필화(pencil drawing).
 *
 * CLIP STUDIO PAINT 사용 설명서 Filters › Pencil drawing 의 공개 설명(연필로 그린 듯한 윤곽선과 해칭, 윤곽선·해칭 켜기, 해칭
 * 굵기, 해칭 거칠기(굵기·길이가 무작위로), 해칭 각도, 회색조 출력)만으로 새로 구현했다.
 *   - 종이: 투명한 곳은 흰 종이로 보고(알파로 흰색 위에 합성한 색), 그 색을 옅게 씻어(45%) 바탕으로 둔다. 회색조면 휘도로 바꾼다.
 *   - 윤곽선: 휘도의 3×3 소벨 크기가 문턱을 넘는 곳을 흑연으로 그린다.
 *   - 해칭: 각도 방향의 평행선이고 어두운 곳일수록 진하다. 선 간격은 굵기 × 2.2 + 2px, 굵기는 선의 두께다. 거칠기는 선을 따라
 *     흔들고, 두께를 바꾸고, 군데군데 끊는다(선마다 다른 1차원 값 노이즈, 스택 시드로 결정).
 *   - 흑연 색은 회색조면 짙은 회색, 아니면 원래 색을 어둡게 한 색이다.
 * 크기 매개변수는 문서 px 이고 context.scale 로 이미지 px 로 바꾼다. 알파는 그대로다.
 */
import { paramSlider, paramToggle, readSlider, readToggle } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryContext, StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const PENCIL_OUTLINE = paramToggle("outline", "윤곽선 그리기", true);
const PENCIL_HATCHING = paramToggle("hatching", "해칭 그리기", true);
const PENCIL_SIZE = paramSlider("hatchSize", "해칭 굵기", 1, 10, 2, "px");
const PENCIL_ROUGHNESS = paramSlider("roughness", "해칭 거칠기", 0, 100, 30, "%");
const PENCIL_ANGLE = paramSlider("angle", "해칭 각도", 0, 180, 0, "°");
const PENCIL_GREYSCALE = paramToggle("greyscale", "회색조로 출력", true);

/** 바탕을 흰 종이 쪽으로 씻는 몫(원래 어두움의 45% 만 남긴다). */
const WASH_KEEP = 0.45;
/** 회색조 흑연 색. */
const GRAPHITE = 52;
/** 색 출력에서 흑연이 원래 색을 어둡게 하는 몫. */
const COLOR_GRAPHITE = 0.3;
/** 윤곽선 문턱(소벨 크기 0~1)과 기울기. */
const OUTLINE_THRESHOLD = 0.06;
const OUTLINE_GAIN = 2.5;

function hashUnit(value: number, line: number, seed: number): number {
  let h = Math.imul(value | 0, 0x27d4_eb2d) ^ Math.imul(line | 0, 0x1656_67b1) ^ Math.imul(seed | 0, 0x9e37_79b9);
  h = Math.imul(h ^ (h >>> 15), 0x85eb_ca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2_ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x1_0000_0000;
}

/** 1차원 값 노이즈(0~1): 정수 칸마다 해시를 두고 smoothstep 으로 잇는다. */
function valueNoise(position: number, line: number, seed: number): number {
  const cell = Math.floor(position);
  const t = position - cell;
  const eased = t * t * (3 - 2 * t);
  const a = hashUnit(cell, line, seed), b = hashUnit(cell + 1, line, seed);
  return a + (b - a) * eased;
}

function applyPencilDrawing(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  const outline = readToggle(params, PENCIL_OUTLINE);
  const hatching = readToggle(params, PENCIL_HATCHING);
  const greyscale = readToggle(params, PENCIL_GREYSCALE);
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const size = readSlider(params, PENCIL_SIZE) * scale;
  const roughness = readSlider(params, PENCIL_ROUGHNESS) / 100;
  const angle = (readSlider(params, PENCIL_ANGLE) * Math.PI) / 180;
  const seed = Number.isFinite(context.seed) ? Math.trunc(context.seed) : 0;
  const count = width * height;
  // 흰 종이 위에 합성한 색과 그 휘도(0~1).
  const paper = new Float32Array(count * 3);
  const luma = new Float32Array(count);
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    const alpha = data[offset + 3] / 255;
    const r = data[offset] * alpha + 255 * (1 - alpha);
    const g = data[offset + 1] * alpha + 255 * (1 - alpha);
    const b = data[offset + 2] * alpha + 255 * (1 - alpha);
    paper[index * 3] = r; paper[index * 3 + 1] = g; paper[index * 3 + 2] = b;
    luma[index] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }
  const at = (x: number, y: number): number =>
    luma[(y < 0 ? 0 : y >= height ? height - 1 : y) * width + (x < 0 ? 0 : x >= width ? width - 1 : x)];
  const spacing = Math.max(2, size * 2.2 + 2 * scale);
  const halfWidth = Math.max(0.5, size * 0.5);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x, offset = index * 4;
      let ink = 0;
      if (outline) {
        const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
        const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
        const magnitude = Math.sqrt(gx * gx + gy * gy) / 4;
        ink = Math.min(1, Math.max(0, (magnitude - OUTLINE_THRESHOLD) * OUTLINE_GAIN));
      }
      const darkness = 1 - luma[index];
      if (hatching && darkness > 0.2) {
        const px = x + 0.5, py = y + 0.5;
        // 선 방향(cos, sin)을 따라가는 좌표 along, 선에 수직인 좌표 across. 각도 0 은 가로줄이다.
        const along = px * cos + py * sin;
        const across0 = -px * sin + py * cos;
        const line = Math.floor(across0 / spacing);
        const wobble = (valueNoise(along / (6 * spacing), line, seed) - 0.5) * roughness * spacing * 0.6;
        const across = across0 + wobble;
        const local = ((across % spacing) + spacing) % spacing;
        const distance = Math.abs(local - spacing / 2);
        const thickness = halfWidth * (1 + (valueNoise(along / (3 * spacing) + 31, line, seed) - 0.5) * roughness);
        const broken = valueNoise(along / (4 * spacing) + 17, line, seed) < roughness * 0.35;
        const tone = Math.min(1, (darkness - 0.2) / 0.6);
        const coverage = broken ? 0 : Math.min(1, Math.max(0, thickness + 0.5 - distance));
        ink = Math.max(ink, coverage * tone);
      }
      for (let channel = 0; channel < 3; channel += 1) {
        const source = greyscale ? luma[index] * 255 : paper[index * 3 + channel];
        const washed = 255 - (255 - source) * WASH_KEEP;
        const graphite = greyscale ? GRAPHITE : source * COLOR_GRAPHITE;
        data[offset + channel] = washed + (graphite - washed) * ink;
      }
    }
  }
}

const pencilDrawing: StudioFilterGalleryEffectDef = {
  id: "sketch.pencil-drawing",
  category: "sketch",
  label: "연필화",
  description: "연필로 그린 것처럼 옅게 씻은 종이 위에 윤곽선과 해칭을 그려요. 해칭은 어두운 곳일수록 진하고, 굵기·거칠기·각도를 고르며 회색조로 낼 수 있어요.",
  references: [
    "CLIP STUDIO PAINT · 연필화(Pencil drawing)",
    "https://help.clip-studio.com/en-us/manual_en/390_filters/Filters.htm",
  ],
  params: [PENCIL_OUTLINE, PENCIL_HATCHING, PENCIL_SIZE, PENCIL_ROUGHNESS, PENCIL_ANGLE, PENCIL_GREYSCALE],
  cost: 1.2,
  apply: applyPencilDrawing,
};

export const STUDIO_FILTER_GALLERY_PENCIL_DRAWING_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [pencilDrawing];
