/**
 * 필터 갤러리 · 표(`render.table`) — 그림을 열·행 수로 똑같이 나눈 표(칸 테두리)를 정한 색으로 그린다.
 *
 * ibisPaint 강좌 92 "Filter (Frame): Table"(https://ibispaint.com/lecture/index.jsp?no=92 — 표(칸 수)는 열 수·행 수를 정해 똑같이
 * 나눈 표를 만들고 선 굵기·여백·간격 등을 슬라이더로 맞춘다. 일정표, 네 칸 만화의 칸, 건물 창, 모눈종이에 쓴다)의 공개 설명을 기능
 * 설명으로 삼아 새로 구현했다. 아래 배치 방식과 값 범위·기본값은 여기서 정했다.
 *   - 그림 가장자리에서 여백만큼 들어온 넓이를 열·행 수로 똑같이 나누고, 칸마다 선 굵기만큼 테두리를 안쪽으로 그린다.
 *   - 칸 간격이 0 이면 이웃한 칸이 선 하나를 함께 쓰는 표다(이웃 칸 상자를 선 굵기만큼 겹쳐 바깥 테두리와 안쪽 선 굵기가 같다).
 *     0 보다 크면 칸마다 따로 테두리를 두르고 그 사이를 간격만큼 비운다(네 칸 만화의 칸처럼). 간격은 칸 너비가 1px 아래로 줄지 않게
 *     줄인다.
 *   - 칸 상자 합집합 X·Y 와 테두리 띠 합집합 Bx·By 로 선 = (Bx × Y) ∪ (X × By) 라, 픽셀이 선에 덮인 넓이는 가로·세로 구간 겹침
 *     넷으로 정확히 나온다(겹친 곳은 한 번만 센다). 그 몫을 알파로 원래 그림 위에 덮어 그린다(source-over, 투명한 곳에도 그린다).
 *   - 여백·선 굵기·간격은 px 이라 context.scale(문서 대비 그림 배율)을 곱한다. 여백이 그림 절반을 넘어 남는 넓이가 없으면 그리지
 *     않는다. 무작위성은 없다.
 *
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 × 1.15). 기본값과 무거운 값(열·행 20, 선 굵기 40px, 칸 간격 10·200px,
 * 여백 0, 선 굵기 1px 의 촘촘한 표) 중 가장 큰 값(열·행 20)을 쓴다. 선 띠 픽셀만 바꿔 가볍다.
 */
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const TABLE_COLUMNS = paramSlider("columns", "열 수", 1, 20, 3);
const TABLE_ROWS = paramSlider("rows", "행 수", 1, 20, 4);
const TABLE_THICKNESS = paramSlider("thickness", "선 굵기", 1, 40, 6, "px");
const TABLE_MARGIN = paramSlider("margin", "여백", 0, 400, 32, "px");
const TABLE_SPACING = paramSlider("spacing", "칸 간격", 0, 200, 0, "px");
const TABLE_COLOR = paramColor("color", "선 색", "#000000");

/** 한 축에서 픽셀 [i, i + 1] 이 칸 상자 합집합에 덮인 길이(boxes)와 테두리 띠 합집합에 덮인 길이(bands). */
interface AxisCoverage {
  readonly boxes: Float32Array;
  readonly bands: Float32Array;
}

/** 구간 목록(겹칠 수 있음)의 합집합이 픽셀마다 덮는 길이. */
function coverage(intervals: [number, number][], size: number): Float32Array {
  const out = new Float32Array(size);
  intervals.sort((left, right) => left[0] - right[0]);
  let start = Number.NaN, end = Number.NaN;
  const flush = () => {
    const low = Math.max(0, start), high = Math.min(size, end);
    for (let pixel = Math.floor(low); pixel < high; pixel += 1) out[pixel]! += Math.min(high, pixel + 1) - Math.max(low, pixel);
  };
  for (const [from, to] of intervals) {
    if (from <= end) {
      end = Math.max(end, to);
      continue;
    }
    if (end > start) flush();
    start = from;
    end = to;
  }
  if (end > start) flush();
  return out;
}

/** 길이 size 인 축을 count 칸으로 나눈 상자·띠 덮임. 여백을 빼고 남는 길이가 없으면 null. */
function axisCoverage(size: number, count: number, margin: number, thickness: number, spacing: number): AxisCoverage | null {
  const span = size - 2 * margin;
  if (!(span > 0)) return null;
  // 간격 0: 이웃 칸 상자를 선 굵기만큼 겹쳐 선 하나를 함께 쓴다. 간격 > 0: 칸 너비가 1px 아래로 줄지 않게 줄인 간격만큼 띄운다.
  const gap = spacing > 0 ? Math.min(spacing, Math.max(0, (span - count) / Math.max(1, count - 1))) : -thickness;
  const box = (span - (count - 1) * gap) / count;
  const band = Math.min(thickness, box / 2);
  const boxes: [number, number][] = [], bands: [number, number][] = [];
  for (let index = 0; index < count; index += 1) {
    const start = margin + index * (box + gap), end = start + box;
    boxes.push([start, end]);
    bands.push([start, start + band], [end - band, end]);
  }
  return { boxes: coverage(boxes, size), bands: coverage(bands, size) };
}

const table: StudioFilterGalleryEffectDef = {
  id: "render.table",
  category: "render",
  label: "표",
  description:
    "그림을 열·행 수로 똑같이 나눈 표를 정한 색으로 그려요. 칸 간격을 띄우면 칸마다 따로 테두리를 둘러 네 칸 만화 칸처럼 되고, 일정표·창문·모눈종이도 만들 수 있어요.",
  references: ["ibisPaint · 프레임 필터 표(Filter (Frame): Table (Count): 열 수·행 수·선 굵기·여백·간격)"],
  params: [TABLE_COLUMNS, TABLE_ROWS, TABLE_THICKNESS, TABLE_MARGIN, TABLE_SPACING, TABLE_COLOR],
  cost: 0.3,
  apply(image, params, context) {
    const { width, height, data } = image;
    const documentScale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const thickness = readSlider(params, TABLE_THICKNESS) * documentScale;
    const margin = readSlider(params, TABLE_MARGIN) * documentScale;
    const spacing = readSlider(params, TABLE_SPACING) * documentScale;
    const columns = axisCoverage(width, Math.round(readSlider(params, TABLE_COLUMNS)), margin, thickness, spacing);
    const rows = axisCoverage(height, Math.round(readSlider(params, TABLE_ROWS)), margin, thickness, spacing);
    if (!columns || !rows) return;
    const color = readColor(params, TABLE_COLOR);
    for (let y = 0; y < height; y += 1) {
      const rowBox = rows.boxes[y]!, rowBand = rows.bands[y]!;
      if (rowBox <= 0) continue;
      for (let x = 0; x < width; x += 1) {
        const columnBox = columns.boxes[x]!, columnBand = columns.bands[x]!;
        // 선 = (Bx × Y) ∪ (X × By), 두 집합이 겹치는 곳은 Bx × By 다.
        const sourceAlpha = Math.min(1, columnBand * rowBox + columnBox * rowBand - columnBand * rowBand);
        if (sourceAlpha <= 0) continue;
        const offset = (y * width + x) * 4;
        const keep = (data[offset + 3]! / 255) * (1 - sourceAlpha);
        const outAlpha = sourceAlpha + keep;
        for (let channel = 0; channel < 3; channel += 1) {
          data[offset + channel] = Math.round((color[channel]! * sourceAlpha + data[offset + channel]! * keep) / outAlpha);
        }
        data[offset + 3] = Math.round(outAlpha * 255);
      }
    }
  },
};

/** 표(분류 render). 등록부가 QR 코드 그리기 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_TABLE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [table];
