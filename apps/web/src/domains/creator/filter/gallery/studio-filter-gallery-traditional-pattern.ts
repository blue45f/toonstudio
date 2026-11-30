/**
 * 필터 갤러리 · 렌더 · 전통 문양(`render.traditional-pattern`) — 청해파·삼잎·귀갑·칠보·바둑판·비늘·화살깃 무늬를 해석적으로 그려
 * 합성한다.
 *
 * MediBang Paint 공개 안내 "和柄フィルター"(https://medibangpaint.com/use/2018/08/wagara/)의 설정 이름과 뜻만 보고 새로 구현했다:
 * 이름(무늬 종류)·크기·각도·밀도(일부 무늬만)·투명 바탕(바탕색 부분을 투명하게)·색 바꾸기(무늬 색과 바탕색을 맞바꿈)·무작위 색.
 * 무늬 자체는 오래된 공유 문양이고, 앱의 타일 이미지·목록은 쓰지 않았다(무늬 종류와 범위·기본값은 여기서 정했다).
 *
 * 무늬는 그림 중심을 원점으로 각도만큼 돌린 좌표 (u, v)(px)에서 계산한다. 크기 s 는 한 주기(이웃 무늬 사이 간격)다.
 *   - 바둑판(이치마츠): 한 변 s 의 정사각형을 두 색으로 엇갈려 칠한다.
 *   - 비늘(우로코): 한 변 s 의 정삼각형 격자에서 위로 뾰족한 삼각형만 무늬 색이다. 세 방향 선 가족의 위치 A = B + C 에서
 *     ⌊A⌋ − ⌊B⌋ − ⌊C⌋ 가 0 이면 위로, 1 이면 아래로 뾰족한 삼각형이다.
 *   - 화살깃(야가스리): 폭 s 의 세로 기둥마다 높이 s 의 V 자 띠를 두 색으로 엇갈리고, 이웃 기둥은 반 띠 어긋난다.
 *   - 귀갑(킷코): 이웃 중심 간격 s 의 꼭짓점이 위를 향한 정육각형 테두리. 밀도만큼 안쪽에 같은 중심의 육각형을 더 그린다.
 *   - 삼잎(아사노하): 한 변 s 의 정삼각형 격자의 변과, 삼각형마다 무게중심에서 세 꼭짓점으로 그은 선. 꼭짓점마다 여섯 잎 별이 된다.
 *   - 칠보(싯포): 간격 s 의 정사각 격자점마다 반지름 s/√2 의 원. 이웃 네 원이 칸 중심에서 만나 꽃잎 모양이 된다.
 *   - 청해파(세이가이하): 반지름 s/2 의 원을 가로 s 간격, 줄 간격 s/4 로 쌓고 홀수 줄을 반 칸 민다. 아래 줄이 위 줄을 가리므로
 *     픽셀은 덮는 원 가운데 가장 아래 줄의 원에 속하고, 그 원의 동심원 밀도 개(바깥 테두리 포함)가 선이다.
 * 안티에일리어싱: 면 무늬(바둑판·비늘·화살깃)는 가장 가까운 색 경계까지의 거리, 선 무늬는 선 중심까지의 거리로 한 픽셀 폭 덮임을
 * 정한다(회전해도 거리는 px 그대로다). 무작위 색은 무늬 칸(사각형·삼각형·띠·육각형·원)마다 시드 해시로 색상·채도·명도를 고르며,
 * 경계에서 바탕 쪽 픽셀은 경계 건너편 무늬 칸의 색을 쓴다.
 * 합성: 렌더 계열과 같은 합성 방식으로 원본 RGB 위에 섞고 알파는 그대로 둔다(그림이 없는 투명 픽셀은 바꾸지 않는다). 투명
 * 바탕이면 바탕 부분은 원본을 그대로 두고 무늬만 덮임만큼 섞는다. 크기·선 굵기는 문서 px 이라 context.scale 을 곱한다.
 *
 * cost 는 2026-11-30 실측이다(기능 문서 §3 방식, 512² 사진형 그림, 기준 효과 14종과 번갈아 측정): 기본값(청해파) 약 1.54 단위 →
 * 1.15배 해 0.1 단위로 올린 1.8. 삼잎(약 1.95배)·합성 방식·무작위 색의 배율은 실측 표(studio-filter-gallery-measured-cost)가 맡는다.
 */
import { clamp01, hash2 } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramToggle,
  readColor,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";
import { BLEND, blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

const PATTERN = paramSelect(
  "pattern",
  "무늬",
  paramChoices(
    ["seigaiha", "청해파"],
    ["asanoha", "삼잎(마엽)"],
    ["kikko", "귀갑"],
    ["shippo", "칠보"],
    ["ichimatsu", "바둑판(이치마츠)"],
    ["uroko", "비늘(우로코)"],
    ["yagasuri", "화살깃(야가스리)"],
  ),
  "seigaiha",
);
type Pattern = (typeof PATTERN.options)[number]["value"];
const SIZE = paramSlider("size", "크기", 8, 256, 48, "px");
const ANGLE = paramSlider("angle", "각도", 0, 359, 0, "°");
const DENSITY = paramSlider("density", "밀도", 1, 10, 4);
const LINE = paramSlider("lineWidth", "선 굵기", 1, 20, 3, "px");
const COLOR1 = paramColor("color1", "무늬 색", "#22427a");
const COLOR2 = paramColor("color2", "바탕 색", "#f3ede0");
const TRANSPARENT = paramToggle("transparentBackground", "투명 바탕", false);
const SWAP = paramToggle("swapColors", "색 바꾸기", false);
const RANDOM = paramToggle("randomColors", "무작위 색", false);

const SQRT3 = Math.sqrt(3);
const SQRT1_2 = Math.SQRT1_2;

/**
 * 픽셀 하나의 무늬 표본(픽셀마다 다시 쓴다). coverage 는 무늬 색의 덮임(0~1), cellA·cellB 는 무작위 색을 고를 무늬 칸 번호다.
 * 면 무늬는 inside(픽셀 중심이 무늬 색 칸인지)와 가장 가까운 경계까지 거리·그 방향(normalU·normalV, 경계 쪽 단위 벡터)도 쓴다.
 */
interface Sample {
  coverage: number;
  cellA: number;
  cellB: number;
  inside: boolean;
  edge: number;
  normalU: number;
  normalV: number;
}

/** t 에서 가장 가까운 정수까지 거리. */
const nearInt = (t: number): number => Math.abs(t - Math.round(t));

/** 면 무늬의 덮임: 경계 건너편은 반대 색이라 경계까지 거리로 한 픽셀 폭을 섞는다. */
const regionCoverage = (inside: boolean, edge: number): number => (inside ? clamp01(0.5 + edge) : clamp01(0.5 - edge));

/** 선 무늬의 덮임: 선 중심까지 거리 distance, 선 굵기의 절반 half. */
const lineCoverage = (distance: number, half: number): number => clamp01(half - distance + 0.5);

/** 점 (px, py) 에서 선분 (ax, ay)–(bx, by) 까지 거리의 제곱(제곱근은 가장 가까운 선 하나에만 구한다). */
function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, length2 = dx * dx + dy * dy;
  const t = length2 > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / length2) : 0;
  const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

/** 바둑판: (a + b) 가 짝수인 칸이 무늬 색. 경계 방향은 가장 가까운 칸 변 쪽이다. */
function ichimatsu(u: number, v: number, s: number, out: Sample): void {
  const qu = u / s, qv = v / s, a = Math.floor(qu), b = Math.floor(qv);
  const fu = qu - a, fv = qv - b;
  out.inside = ((a + b) & 1) === 0;
  out.cellA = a; out.cellB = b;
  const left = fu, right = 1 - fu, top = fv, bottom = 1 - fv;
  const nearest = Math.min(left, right, top, bottom);
  out.edge = nearest * s;
  out.normalU = nearest === left ? -1 : nearest === right ? 1 : 0;
  out.normalV = out.normalU !== 0 ? 0 : nearest === top ? -1 : 1;
}

/** 비늘: 세 방향 선 가족(법선 (0,1)·(√3/2, ½)·(−√3/2, ½), 간격 h)으로 정삼각형 칸과 방향을 찾는다. */
function uroko(u: number, v: number, s: number, out: Sample): void {
  const h = (s * SQRT3) / 2;
  const A = v / h, B = ((u * SQRT3) / 2 + v / 2) / h, C = ((-u * SQRT3) / 2 + v / 2) / h;
  const fa = Math.floor(A), fb = Math.floor(B), fc = Math.floor(C);
  out.inside = fa - fb - fc === 0;
  out.cellA = fb; out.cellB = fc * 2 + (fa - fb - fc);
  const da = nearInt(A), db = nearInt(B), dc = nearInt(C), nearest = Math.min(da, db, dc);
  out.edge = nearest * h;
  // 경계 쪽 단위 벡터: 그 가족의 법선을, 가까운 정수가 지금 값보다 크면 +, 작으면 − 방향으로.
  if (nearest === da) {
    out.normalU = 0; out.normalV = Math.round(A) > A ? 1 : -1;
  } else if (nearest === db) {
    const sign = Math.round(B) > B ? 1 : -1;
    out.normalU = (sign * SQRT3) / 2; out.normalV = sign / 2;
  } else {
    const sign = Math.round(C) > C ? 1 : -1;
    out.normalU = (-sign * SQRT3) / 2; out.normalV = sign / 2;
  }
}

/** 화살깃 한 기둥의 띠 값 t(띠 높이 단위). 홀수 기둥은 반 띠 어긋난다. */
const yagasuriBand = (v: number, x: number, column: number, s: number): number =>
  (v - Math.abs(x) + ((column & 1) !== 0 ? s / 2 : 0)) / s;

/** 화살깃: 기둥 안 V 자 경계와, 색이 달라지는 경우의 기둥 경계 중 가까운 쪽까지 거리. */
function yagasuri(u: number, v: number, s: number, out: Sample): void {
  const column = Math.floor(u / s), x = u - (column + 0.5) * s;
  const t = yagasuriBand(v, x, column, s), band = Math.floor(t);
  out.inside = (band & 1) === 0;
  out.cellA = column; out.cellB = band;
  // V 경계선 v − |x| = 상수 까지의 수직 거리(기울기 1 이라 띠 거리 ÷ √2).
  const sideSign = x >= 0 ? 1 : -1;
  const lineSign = Math.round(t) > t ? 1 : -1;
  out.edge = nearInt(t) * s * SQRT1_2;
  out.normalU = -lineSign * sideSign * SQRT1_2; out.normalV = lineSign * SQRT1_2;
  // 기둥 경계: 건너편 기둥의 같은 높이 띠 색이 다를 때만 경계다.
  const toSide = s / 2 - Math.abs(x);
  if (toSide < out.edge) {
    const neighbour = column + sideSign;
    const neighbourBand = Math.floor(yagasuriBand(v, -sideSign * (s / 2), neighbour, s));
    if (((neighbourBand & 1) === 0) !== out.inside) {
      out.edge = toSide; out.normalU = sideSign; out.normalV = 0;
    }
  }
}

/** 귀갑: 꼭짓점이 위를 향한 정육각형(이웃 중심 간격 s)의 테두리와 안쪽 동심 육각형 rings 개. */
function kikko(u: number, v: number, s: number, rings: number, half: number, out: Sample): void {
  const rowHeight = (s * SQRT3) / 2;
  const fr = v / rowHeight, fq = u / s - fr / 2, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr);
  const roundedS = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(roundedS - fs);
  if (dq > dr && dq > ds) q = -r - roundedS;
  else if (dr > ds) r = -q - roundedS;
  const dx = u - (q + r / 2) * s, dy = v - r * rowHeight;
  // 꼭짓점이 위인 육각형의 변 법선은 0°·±60° 다. 그 셋에 투영한 거리의 최댓값이 중심에서 변까지 거리(변심거리 s/2 에서 테두리).
  const hex = Math.max(Math.abs(dx), Math.abs(dx / 2 + (dy * SQRT3) / 2), Math.abs(dx / 2 - (dy * SQRT3) / 2));
  const apothem = s / 2, step = apothem / rings;
  const ring = Math.min(rings, Math.max(1, Math.round(hex / step)));
  out.coverage = lineCoverage(Math.abs(hex - ring * step), half);
  out.cellA = q; out.cellB = r;
}

/** 삼잎: 한 변 s 의 정삼각형 칸의 세 변과, 무게중심에서 세 꼭짓점으로 그은 선 중 가장 가까운 선까지 거리. */
function asanoha(u: number, v: number, s: number, half: number, out: Sample): void {
  const h = (s * SQRT3) / 2;
  const r = v / h, q = u / s - r / 2, i = Math.floor(q), j = Math.floor(r);
  const upper = q - i + (r - j) >= 1;
  // 꼭짓점 (a, b) 의 위치는 (a·s + b·s/2, b·h) 다.
  const ax = upper ? (i + 1) * s + (j * s) / 2 : i * s + (j * s) / 2, ay = j * h;
  const bx = i * s + ((j + 1) * s) / 2, by = (j + 1) * h;
  const cx = upper ? (i + 1) * s + ((j + 1) * s) / 2 : (i + 1) * s + (j * s) / 2, cy = upper ? (j + 1) * h : j * h;
  const gx = (ax + bx + cx) / 3, gy = (ay + by + cy) / 3;
  const distance2 = Math.min(
    segmentDistance2(u, v, ax, ay, bx, by), segmentDistance2(u, v, bx, by, cx, cy), segmentDistance2(u, v, cx, cy, ax, ay),
    segmentDistance2(u, v, gx, gy, ax, ay), segmentDistance2(u, v, gx, gy, bx, by), segmentDistance2(u, v, gx, gy, cx, cy),
  );
  out.coverage = lineCoverage(Math.sqrt(distance2), half);
  out.cellA = i; out.cellB = j * 2 + (upper ? 1 : 0);
}

/** 칠보: 간격 s 의 격자점마다 반지름 s/√2 의 원. 픽셀이 든 칸의 네 꼭짓점 원 가운데 테두리가 가장 가까운 원을 쓴다. */
function shippo(u: number, v: number, s: number, half: number, out: Sample): void {
  const a0 = Math.floor(u / s), b0 = Math.floor(v / s), radius = s * SQRT1_2;
  let best = Infinity, bestA = a0, bestB = b0;
  for (let b = b0; b <= b0 + 1; b += 1) {
    for (let a = a0; a <= a0 + 1; a += 1) {
      const dx = u - a * s, dy = v - b * s;
      const distance = Math.abs(Math.sqrt(dx * dx + dy * dy) - radius);
      if (distance < best) {
        best = distance; bestA = a; bestB = b;
      }
    }
  }
  out.coverage = lineCoverage(best, half);
  out.cellA = bestA; out.cellB = bestB;
}

/**
 * 청해파: 덮는 원 가운데 가장 아래 줄(앞)의 원이 픽셀의 주인이고, 그 원의 동심원 rings 개(바깥 테두리 포함)까지 거리로 덮는다.
 * 테두리 선의 바깥 절반은 원 밖(뒤 원의 자리)까지 나오므로, 원 밖이지만 선이 닿는 앞 원은 테두리 덮임만 더하고 뒤로 계속 찾는다.
 */
function seigaiha(u: number, v: number, s: number, rings: number, half: number, out: Sample): void {
  const radius = s / 2, rowGap = s / 4, reach = radius + half + 0.5, step = radius / rings;
  const first = Math.ceil((v - reach) / rowGap), last = Math.floor((v + reach) / rowGap);
  out.coverage = 0; out.cellA = 0; out.cellB = 0;
  for (let row = last; row >= first; row -= 1) {
    const shift = (row & 1) !== 0 ? 0.5 : 0, column = Math.round(u / s - shift);
    const dx = u - (column + shift) * s, dy = v - row * rowGap, distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > reach) continue;
    const owner = distance <= radius;
    const ring = owner ? Math.min(rings, Math.max(1, Math.round(distance / step))) : rings;
    const coverage = lineCoverage(Math.abs(distance - ring * step), half);
    if (coverage > out.coverage) {
      out.coverage = coverage; out.cellA = column; out.cellB = row;
    }
    if (owner) return;
  }
}

/** 무작위 색: 무늬 칸마다 색상(0~360°)·채도(0.45~0.8)·명도(0.55~0.9)를 시드 해시로 고른다(HSV → RGB). */
function randomColor(cellA: number, cellB: number, seed: number, out: number[]): void {
  const hue = hash2(cellA, cellB, seed) * 6, saturation = 0.45 + 0.35 * hash2(cellA, cellB, seed + 1);
  const value = 255 * (0.55 + 0.35 * hash2(cellA, cellB, seed + 2));
  const sector = Math.floor(hue) % 6, fraction = hue - Math.floor(hue);
  const p = value * (1 - saturation), q = value * (1 - saturation * fraction), t = value * (1 - saturation * (1 - fraction));
  switch (sector) {
    case 0: out[0] = value; out[1] = t; out[2] = p; break;
    case 1: out[0] = q; out[1] = value; out[2] = p; break;
    case 2: out[0] = p; out[1] = value; out[2] = t; break;
    case 3: out[0] = p; out[1] = q; out[2] = value; break;
    case 4: out[0] = t; out[1] = p; out[2] = value; break;
    default: out[0] = value; out[1] = p; out[2] = q; break;
  }
}

const isRegionPattern = (pattern: Pattern): boolean => pattern === "ichimatsu" || pattern === "uroko" || pattern === "yagasuri";

/** 면 무늬 하나를 (u, v) 에서 계산해 inside·edge·방향·칸 번호를 쓴다. */
function sampleRegion(pattern: Pattern, u: number, v: number, s: number, out: Sample): void {
  if (pattern === "ichimatsu") ichimatsu(u, v, s, out);
  else if (pattern === "uroko") uroko(u, v, s, out);
  else yagasuri(u, v, s, out);
  out.coverage = regionCoverage(out.inside, out.edge);
}

const traditionalPattern: StudioFilterGalleryEffectDef = {
  id: "render.traditional-pattern",
  category: "render",
  label: "전통 문양",
  description:
    "청해파·삼잎·귀갑·칠보·바둑판·비늘·화살깃 무늬를 크기·각도·밀도·선 굵기와 두 색으로 그려 합성합니다. 투명 바탕이면 무늬만 덮고, 무작위 색이면 무늬마다 색이 달라집니다.",
  references: [
    "MediBang Paint · 和柄フィルター(이름·크기·각도·밀도·투명 바탕·색 바꾸기·무작위 색)",
    "https://medibangpaint.com/use/2018/08/wagara/",
  ],
  params: [PATTERN, SIZE, ANGLE, DENSITY, LINE, COLOR1, COLOR2, TRANSPARENT, SWAP, RANDOM, BLEND.spec],
  cost: 1.8,
  apply(image, params, context) {
    const { width, height, data } = image;
    if (width <= 0 || height <= 0) return;
    const pattern = readSelect(params, PATTERN);
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const size = Math.max(SIZE.min, readSlider(params, SIZE) * scale);
    // 선 굵기는 무늬 크기의 절반까지만 쓴다(칠보는 칸 꼭짓점 네 원만 보므로 선 반폭이 s/4 를 넘으면 먼 원의 선을 놓친다).
    const half = Math.min(readSlider(params, LINE) * scale, size / 2) / 2;
    const rings = Math.round(readSlider(params, DENSITY));
    const angle = (readSlider(params, ANGLE) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const swap = readToggle(params, SWAP);
    const motif = readColor(params, swap ? COLOR2 : COLOR1), ground = readColor(params, swap ? COLOR1 : COLOR2);
    const transparent = readToggle(params, TRANSPARENT), random = readToggle(params, RANDOM);
    const mode = BLEND.read(params);
    const seed = ((context.seed | 0) + 0x5a91) | 0;
    const region = isRegionPattern(pattern);
    const sample: Sample = { coverage: 0, cellA: 0, cellB: 0, inside: false, edge: 0, normalU: 0, normalV: 0 };
    const across: Sample = { ...sample };
    const color = [motif[0], motif[1], motif[2]];
    // 무작위 색은 칸 번호로만 정해지므로 바로 앞 픽셀과 같은 칸이면 다시 구하지 않는다.
    let colorCellA = Number.NaN, colorCellB = Number.NaN;
    const centerX = width / 2, centerY = height / 2;
    for (let y = 0, offset = 0; y < height; y += 1) {
      const dy = y + 0.5 - centerY;
      for (let x = 0; x < width; x += 1, offset += 4) {
        if (data[offset + 3] === 0) continue;
        const dx = x + 0.5 - centerX;
        const u = dx * cos + dy * sin, v = dy * cos - dx * sin;
        if (region) sampleRegion(pattern, u, v, size, sample);
        else if (pattern === "kikko") kikko(u, v, size, rings, half, sample);
        else if (pattern === "asanoha") asanoha(u, v, size, half, sample);
        else if (pattern === "shippo") shippo(u, v, size, half, sample);
        else seigaiha(u, v, size, rings, half, sample);
        const coverage = sample.coverage;
        if (transparent && coverage <= 0) continue;
        if (random) {
          // 바탕 쪽 픽셀의 덮임은 경계 건너편 무늬 칸의 것이므로 그 칸 번호로 색을 고른다.
          let cellA = sample.cellA, cellB = sample.cellB;
          if (region && !sample.inside && coverage > 0) {
            const reach = 2 * sample.edge + 0.01;
            sampleRegion(pattern, u + sample.normalU * reach, v + sample.normalV * reach, size, across);
            cellA = across.cellA; cellB = across.cellB;
          }
          if (cellA !== colorCellA || cellB !== colorCellB) {
            randomColor(cellA, cellB, seed, color);
            colorCellA = cellA; colorCellB = cellB;
          }
        }
        if (transparent) {
          // 무늬만 덮임만큼 원본 위에 섞는다(바탕 부분은 원본 그대로).
          const r0 = data[offset]!, g0 = data[offset + 1]!, b0 = data[offset + 2]!;
          blendPixel(data, offset, mode, color[0]!, color[1]!, color[2]!);
          data[offset] = r0 + (data[offset]! - r0) * coverage;
          data[offset + 1] = g0 + (data[offset + 1]! - g0) * coverage;
          data[offset + 2] = b0 + (data[offset + 2]! - b0) * coverage;
        } else {
          blendPixel(
            data, offset, mode,
            ground[0] + (color[0]! - ground[0]) * coverage,
            ground[1] + (color[1]! - ground[1]) * coverage,
            ground[2] + (color[2]! - ground[2]) * coverage,
          );
        }
      }
    }
  },
};

/** 전통 문양 효과(분류 render). 등록부가 렌더 분류의 파형 그라데이션 뒤(두 색 노이즈 앞)에 둔다. */
export const STUDIO_FILTER_GALLERY_TRADITIONAL_PATTERN_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [traditionalPattern];
