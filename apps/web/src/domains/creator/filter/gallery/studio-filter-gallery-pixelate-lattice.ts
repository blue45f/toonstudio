/**
 * 필터 갤러리 · 픽셀화(pixelate) 격자 모자이크 4종 — 사각형 모자이크, 삼각형 모자이크, 육각형 모자이크, 점 모자이크.
 *
 * ibisPaint X 공개 강좌(필터 ▸ 픽셀화의 삼각형·육각형 픽셀화, 점(사각형)·점(육각형))의 기능 설명과 슬라이더 이름(반경·각도,
 * 크기·밀도·각도)만 보고 표준 격자 기하로 새로 구현했다. 강좌는 범위·기본값을 밝히지 않아 범위는 여기서 정했다. 사각형
 * 모자이크(2026-11-30)는 MediBang Paletta 설명서 "Mosaic"(https://medibangpaint.com/en/medibang-pro/manual/effects/mosaic/ —
 * 세기를 2~256 사이로 정하고 기본은 16)의 범위·기본값을 따르고, 다른 격자처럼 각도를 더했다.
 *   - 격자: 그림 중심을 칸 중심(삼각형은 위로 뾰족한 삼각형 △ 의 무게중심, 육각형·점은 칸 중심)에 두고 각도만큼 돌린 좌표에서 칸을
 *     찾는다. 그래서 반경·칸 크기를 키우면 가운데 칸 하나가 그림을 다 덮을 때까지 결과가 계속 바뀐다(삼각 격자를 꼭짓점에 두면 둘레
 *     여섯 삼각형이 그림을 덮는 반경, 정사각 그림에서 한 변의 약 0.46배부터 여섯 쐐기 그림이 그대로다).
 *     삼각형은 기울인 좌표(밑변 벡터·60° 벡터)를 내림한 평행사변형을 대각선 한 번으로 가르고, 육각형은 축 좌표를 큐브 좌표로
 *     반올림해 가장 가까운 육각 중심을 고른다(Amit Patel, "Hexagonal Grids", Red Blob Games,
 *     https://www.redblobgames.com/grids/hexagons/). 격자가 처음 모양으로 돌아오는 주기(삼각 120°, 육각 60°, 점 90°)까지만 각도로 둔다.
 *   - 칸 색은 칸이 덮는 픽셀의 알파 가중 평균, 칸 알파는 평균 알파다. 투명 픽셀의 숨은 RGB 는 섞이지 않는다.
 *   - 점은 칸 중심에 칸 평균색 원을 찍고, 원 가장자리 1px 을 중심 거리로 선형 감쇠해(거리 기반 안티에일리어싱) 계단 없이 그린다.
 * 크기 매개변수(반경·칸 크기)는 문서 px 이라 context.scale 을 곱해 이미지 px 로 쓴다(엔진은 지금 1 을 넘기고, 명세 최솟값 아래로는
 * 줄이지 않는다). 무작위성이 없어 결과는 시드와 무관하다. 칸 번호는 행마다 실제로 쓰인 열 범위만 이어 붙여 매기므로, 돌린 격자에서도
 * 칸 배열이 그림 넓이에 비례한다.
 *
 * cost 는 2026-11-29 실측이다(기능 문서 §3 방식): 그날 실측 보정과 같은 512² 그림 두 장(불투명·투명 섞임)에서 달리기마다 최솟값으로
 * 잰 기본값 시간을, 같은 실행에서 번갈아 잰 보정 효과 14종의 보정 실측값(1 단위 ≈ 50ns/px, 1.15배 하기 전 값)과 시간의 비 중앙값으로
 * 단위로 바꾸고(다섯 번 재 중앙값 삼각 0.97·육각 1.06·점 0.99 단위) 1.15배 해 0.1 단위로 올렸다. 그 14종의 선언 cost 는 이미
 * 측정값 × 1.15 라 단위 환산에 쓰면 여유분이 두 번 들어간다. 가장 무거운 변형(점: 육각 격자·45°·칸 2px·흰 바탕, 기본값의 약
 * 1.56배)도 선언 cost 의 1.3배 안이라 실측 표(studio-filter-gallery-measured-cost, 1.5배 넘는 효과만)에 넣지 않았다.
 */
import { clamp01 } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { SliderSpec } from "./studio-filter-gallery-param-specs";
import type {
  StudioFilterGalleryContext,
  StudioFilterGalleryEffectDef,
  StudioFilterGalleryImage,
  StudioFilterGalleryParams,
} from "./studio-filter-gallery-types";

const SQRT3 = Math.sqrt(3);

// ── 돌린 격자 ──────────────────────────────────────────────────

/** 픽셀 하나의 격자 위치(픽셀마다 다시 쓴다). u·v 는 그림 중심을 원점으로 돌린 좌표, row·column 은 그 좌표가 든 칸 번호다. */
interface LatticePoint {
  u: number;
  v: number;
  row: number;
  column: number;
}

type LatticeKind = "square" | "hexagon" | "triangle";

/**
 * 격자 모양과 크기. step 은 한 줄 안에서 이웃 칸 중심 사이 간격, rowHeight 는 줄 사이 간격이다(정사각형은 둘 다 한 변, 육각형은
 * √3·반경과 1.5·반경, 삼각형은 한 변 √3·반경과 1.5·반경). 픽셀마다 부르므로 역수를 미리 구해 둔다.
 */
interface Lattice<Kind extends LatticeKind = LatticeKind> {
  readonly kind: Kind;
  readonly step: number;
  readonly rowHeight: number;
  readonly inverseStep: number;
  readonly inverseRowHeight: number;
}

function lattice<Kind extends LatticeKind>(kind: Kind, step: number, rowHeight: number): Lattice<Kind> {
  return { kind, step, rowHeight, inverseStep: 1 / step, inverseRowHeight: 1 / rowHeight };
}

/** 정사각 격자(한 변 pitch). 칸 중심이 원점과 pitch 의 정수배 자리에 있다. */
const squareLattice = (pitch: number): Lattice<"square"> => lattice("square", pitch, pitch);

/** 꼭짓점이 위를 향한(pointy-top) 정육각 격자(외접원 반지름 radius = 한 변). 원점이 육각 중심이다. */
const hexagonLattice = (radius: number): Lattice<"hexagon"> => lattice("hexagon", radius * SQRT3, radius * 1.5);

/** 정삼각 격자(외접원 반지름 radius, 한 변 √3·radius, 줄 높이 1.5·radius). 원점은 위로 뾰족한 삼각형(△)의 무게중심이다. */
const triangleLattice = (radius: number): Lattice<"triangle"> => lattice("triangle", radius * SQRT3, radius * 1.5);

/** 삼각 격자의 원점 이동(기울인 좌표). △ 의 무게중심은 평행사변형 칸 (i, j) 안의 (i + 2/3, j + 2/3) 이다. */
const TRIANGLE_CENTROID = 2 / 3;

/**
 * 돌린 좌표 (u, v) 가 든 칸 번호를 out 에 쓴다.
 *   - 정사각형: 축마다 가장 가까운 칸 중심으로 반올림한다.
 *   - 육각형·삼각형: 줄 벡터 (step, 0) 와 60° 벡터 (step/2, rowHeight) 로 기울인 좌표 (fq, fr) 를 쓴다. 육각형은 이 축 좌표를
 *     큐브 좌표로 반올림해 가장 가까운 육각 중심을 고르고(세 좌표 q·r·s(합 0)를 각각 반올림한 뒤 반올림 오차가 가장 큰 좌표를
 *     나머지 둘로 다시 맞춘다), 행은 r(가로줄)·열은 q 다. 삼각형은 원점이 △ 무게중심에 오도록 (2/3, 2/3) 옮긴 좌표를 내림한
 *     평행사변형 칸을 대각선 fq + fr = 1 로 아래로 뾰족한 삼각형(▽, 열 2i)과 위로 뾰족한 삼각형(△, 열 2i + 1)으로 가른다.
 */
function locateCell(grid: Lattice, u: number, v: number, out: LatticePoint): void {
  const fr = v * grid.inverseRowHeight;
  if (grid.kind === "square") {
    out.row = Math.floor(fr + 0.5); out.column = Math.floor(u * grid.inverseStep + 0.5);
    return;
  }
  const fq = u * grid.inverseStep - fr / 2;
  if (grid.kind === "hexagon") {
    const fs = -fq - fr;
    let q = Math.round(fq), r = Math.round(fr);
    const s = Math.round(fs);
    const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;
    out.row = r; out.column = q;
    return;
  }
  const tq = fq + TRIANGLE_CENTROID, tr = fr + TRIANGLE_CENTROID;
  const i = Math.floor(tq), j = Math.floor(tr);
  out.row = j; out.column = 2 * i + (tq - i + (tr - j) >= 1 ? 1 : 0);
}

/** 점 모자이크용: 픽셀 중심에서 자기 칸(정사각·육각) 중심까지의 거리. 육각 칸 (q, r) 의 중심은 ((q + r/2)·step, r·rowHeight) 다. */
function distanceToCellCenter(grid: Lattice<"square" | "hexagon">, point: LatticePoint): number {
  const shift = grid.kind === "hexagon" ? point.row / 2 : 0;
  const du = point.u - (point.column + shift) * grid.step, dv = point.v - point.row * grid.rowHeight;
  return Math.sqrt(du * du + dv * dv);
}

/** 그림 중심을 원점으로 각도만큼 돌린 격자 좌표계. 모든 패스가 같은 식(locatePixel)으로 픽셀 중심을 옮겨야 같은 칸을 고른다. */
interface LatticeFrame {
  readonly cos: number;
  readonly sin: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly grid: Lattice;
}

function latticeFrame(image: StudioFilterGalleryImage, degrees: number, grid: Lattice): LatticeFrame {
  const angle = (degrees * Math.PI) / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle), centerX: image.width / 2, centerY: image.height / 2, grid };
}

/** 픽셀 (x, y) 중심의 돌린 좌표와 그 좌표가 든 칸을 out 에 쓴다. */
function locatePixel(frame: LatticeFrame, x: number, y: number, out: LatticePoint): void {
  const dx = x + 0.5 - frame.centerX, dy = y + 0.5 - frame.centerY;
  out.u = dx * frame.cos + dy * frame.sin; out.v = dy * frame.cos - dx * frame.sin;
  locateCell(frame.grid, out.u, out.v, out);
}

const newPoint = (): LatticePoint => ({ u: 0, v: 0, row: 0, column: 0 });

/** 칸 표: 행마다 쓰인 열 범위만 이어 붙인 칸 번호와, 칸마다의 평균. */
interface LatticeCells {
  readonly firstRow: number;
  /** 행(firstRow 기준)마다 가장 작은 열. */
  readonly firstColumn: Int32Array;
  /** 행(firstRow 기준)마다 첫 칸 번호. */
  readonly start: Int32Array;
  /** 칸마다 [r, g, b, a]. 색은 알파 가중 평균(알파 합이 0 이면 0), a 는 칸 안 픽셀의 평균 알파(0~255)다. */
  readonly means: Float64Array;
}

function cellNumber(cells: LatticeCells, point: LatticePoint): number {
  const row = point.row - cells.firstRow;
  return cells.start[row] + point.column - cells.firstColumn[row];
}

/** 칸마다 덮은 픽셀의 알파 가중 평균색과 평균 알파를 구한다(그림은 바꾸지 않는다). */
function latticeMeans(image: StudioFilterGalleryImage, frame: LatticeFrame): LatticeCells {
  const { width, height, data } = image;
  const point = newPoint();
  // 1) 행 범위: v 는 픽셀 중심의 일차식이라 네 모서리 픽셀이 끝값을 낸다. 육각 행은 큐브 반올림 보정으로 v 에서 어림한 행과
  //    한 칸까지 어긋나므로 양쪽으로 2 행씩 넓힌다. 그다음 모든 픽셀의 칸을 한 번 찾아 행마다 쓰인 열 범위를 잰다.
  let lowRow = Infinity, highRow = -Infinity;
  for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]] as const) {
    locatePixel(frame, x, y, point);
    lowRow = Math.min(lowRow, point.row);
    highRow = Math.max(highRow, point.row);
  }
  const firstRow = lowRow - 2, rows = highRow + 2 - firstRow + 1;
  const firstColumn = new Int32Array(rows).fill(0x7fffffff), lastColumn = new Int32Array(rows).fill(-0x80000000);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      locatePixel(frame, x, y, point);
      const row = point.row - firstRow;
      if (point.column < firstColumn[row]) firstColumn[row] = point.column;
      if (point.column > lastColumn[row]) lastColumn[row] = point.column;
    }
  }
  const start = new Int32Array(rows + 1);
  for (let row = 0; row < rows; row += 1) start[row + 1] = start[row] + Math.max(0, lastColumn[row] - firstColumn[row] + 1);
  const count = start[rows];
  // 2) 칸마다 알파를 곱한 색·알파 합(정수라 Float64 로 정확하다)과 픽셀 수. 3) 평균으로 나눈다.
  const means = new Float64Array(count * 4), pixels = new Uint32Array(count);
  const cells: LatticeCells = { firstRow, firstColumn, start, means };
  for (let y = 0, offset = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, offset += 4) {
      locatePixel(frame, x, y, point);
      const cell = cellNumber(cells, point), at = cell * 4, alpha = data[offset + 3];
      means[at] += data[offset] * alpha;
      means[at + 1] += data[offset + 1] * alpha;
      means[at + 2] += data[offset + 2] * alpha;
      means[at + 3] += alpha;
      pixels[cell] += 1;
    }
  }
  for (let cell = 0, at = 0; cell < count; cell += 1, at += 4) {
    const alphaSum = means[at + 3];
    if (alphaSum > 0) {
      means[at] /= alphaSum; means[at + 1] /= alphaSum; means[at + 2] /= alphaSum;
    }
    means[at + 3] = pixels[cell] > 0 ? alphaSum / pixels[cell] : 0;
  }
  return cells;
}

/** 크기 슬라이더(문서 px)를 이미지 px 로 바꾼다. scale 이 비정상이면 1 로 보고, 명세 최솟값 아래로는 줄이지 않는다(칸 수 폭증 방지). */
function sizeInImagePixels(params: StudioFilterGalleryParams, spec: SliderSpec, context: StudioFilterGalleryContext): number {
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  return Math.max(spec.min, readSlider(params, spec) * scale);
}

// ── 사각형·삼각형·육각형 모자이크 ─────────────────────────────────

/** 픽셀마다 자기 칸의 평균색·평균 알파로 칠한다. */
function paintMosaic(image: StudioFilterGalleryImage, frame: LatticeFrame): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const cells = latticeMeans(image, frame), { means } = cells;
  const point = newPoint();
  for (let y = 0, offset = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, offset += 4) {
      locatePixel(frame, x, y, point);
      const at = cellNumber(cells, point) * 4;
      data[offset] = means[at]; data[offset + 1] = means[at + 1]; data[offset + 2] = means[at + 2]; data[offset + 3] = means[at + 3];
    }
  }
}

// 정사각 격자는 90° 마다 처음 모양으로 돌아온다. 칸 크기는 MediBang 의 모자이크 세기와 같은 2~256, 기본 16 이다.
const SQUARE_CELL = paramSlider("cellSize", "칸 크기", 2, 256, 16, "px");
const SQUARE_ANGLE = paramSlider("angle", "각도", 0, 90, 0, "°");

const square: StudioFilterGalleryEffectDef = {
  id: "pixelate.square",
  category: "pixelate",
  label: "사각형 모자이크",
  description: "그림을 각도만큼 돌린 정사각 격자로 나누고 칸마다 덮은 픽셀의 알파 가중 평균색으로 칠해 모자이크(가리기 모자이크)를 만듭니다(알파도 칸 평균).",
  references: [
    "MediBang Paint · 모자이크(Mosaic: 2~256, 기본 16)",
    "ibisPaint X · 모자이크(Mosaic)",
    "https://medibangpaint.com/en/medibang-pro/manual/effects/mosaic/",
    "https://ibispaint.com/lecture/index.jsp?no=65",
  ],
  params: [SQUARE_CELL, SQUARE_ANGLE],
  // 2026-11-30 실측(512² 사진형 그림, 문서 3절 방법) 기본값 약 1.03, 가장 무거운 칸 크기 2px 도 약 1.13 이라 실측 모델은 없다.
  cost: 1.05,
  apply: (image, params, context) => {
    const pitch = sizeInImagePixels(params, SQUARE_CELL, context);
    paintMosaic(image, latticeFrame(image, readSlider(params, SQUARE_ANGLE), squareLattice(pitch)));
  },
};

const TRIANGLE_RADIUS = paramSlider("radius", "반경", 2, 200, 16, "px");
// 무게중심 둘레의 삼각 격자는 120° 마다 처음 모양으로 돌아온다(60° 는 가운데가 ▽ 인 다른 배치다).
const TRIANGLE_ANGLE = paramSlider("angle", "각도", 0, 120, 0, "°");

const triangle: StudioFilterGalleryEffectDef = {
  id: "pixelate.triangle",
  category: "pixelate",
  label: "삼각형 모자이크",
  description: "그림을 각도만큼 돌린 정삼각형 격자로 나누고 삼각형마다 덮은 픽셀의 알파 가중 평균색으로 칠해 삼각형 모자이크를 만듭니다(알파도 칸 평균).",
  references: ["ibisPaint X · 삼각형 픽셀화(Triangular Pixelate)", "https://ibispaint.com/lecture/index.jsp?no=124"],
  params: [TRIANGLE_RADIUS, TRIANGLE_ANGLE],
  cost: 1.2,
  apply: (image, params, context) => {
    const radius = sizeInImagePixels(params, TRIANGLE_RADIUS, context);
    paintMosaic(image, latticeFrame(image, readSlider(params, TRIANGLE_ANGLE), triangleLattice(radius)));
  },
};

const HEXAGON_RADIUS = paramSlider("radius", "반경", 2, 200, 12, "px");
const HEXAGON_ANGLE = paramSlider("angle", "각도", 0, 60, 0, "°");

const hexagon: StudioFilterGalleryEffectDef = {
  id: "pixelate.hexagon",
  category: "pixelate",
  label: "육각형 모자이크",
  description: "그림을 각도만큼 돌린 정육각형(벌집) 격자로 나누고 육각형마다 덮은 픽셀의 알파 가중 평균색으로 칠해 육각형 모자이크를 만듭니다(알파도 칸 평균).",
  references: ["ibisPaint X · 육각형 픽셀화(Hexagonal Pixelate)", "https://ibispaint.com/lecture/index.jsp?no=122"],
  params: [HEXAGON_RADIUS, HEXAGON_ANGLE],
  cost: 1.3,
  apply: (image, params, context) => {
    const radius = sizeInImagePixels(params, HEXAGON_RADIUS, context);
    paintMosaic(image, latticeFrame(image, readSlider(params, HEXAGON_ANGLE), hexagonLattice(radius)));
  },
};

// ── 점 모자이크 ─────────────────────────────────────────────────

const DOTS_LATTICE = paramSelect("lattice", "격자", paramChoices(["square", "사각형"], ["hexagon", "육각형"]), "square");
const DOTS_CELL = paramSlider("cellSize", "칸 크기", 2, 200, 12, "px");
const DOTS_SIZE = paramSlider("dotSize", "점 크기", 10, 100, 80, "%");
const DOTS_ANGLE = paramSlider("angle", "각도", 0, 90, 0, "°");
const DOTS_BACKGROUND = paramSelect(
  "background",
  "바탕",
  paramChoices(["transparent", "투명"], ["white", "흰색"], ["black", "검정"], ["original", "원본"]),
  "transparent",
);

/** 격자 칸마다 칸 평균색 점을 칸 중심에 찍고, 점 밖은 고른 바탕(투명·흰색·검정·원본)으로 채운다. */
function applyColorDots(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: StudioFilterGalleryContext): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  // 칸 크기는 이웃한 점 중심 사이 간격이다. 육각 격자에서는 그 간격이 외접원 반지름의 √3 배다.
  const pitch = sizeInImagePixels(params, DOTS_CELL, context);
  const grid = readSelect(params, DOTS_LATTICE) === "hexagon" ? hexagonLattice(pitch / SQRT3) : squareLattice(pitch);
  const frame = latticeFrame(image, readSlider(params, DOTS_ANGLE), grid);
  const background = readSelect(params, DOTS_BACKGROUND);
  const paper = background === "white" ? 255 : 0;
  // 점 지름은 칸 크기 × 점 크기 %(100% 면 이웃 점과 맞닿는다). 반지름이 0.5px 보다 작은 점은 0.5px 원의 덮임에 넓이 비율을
  // 곱해, 아주 작은 점이 픽셀 위상에 따라 켜졌다 꺼지지 않고 넓이만큼 옅게 남게 한다.
  const radius = ((readSlider(params, DOTS_SIZE) / 100) * pitch) / 2;
  const reach = Math.max(radius, 0.5), weight = (radius / reach) ** 2;
  const cells = latticeMeans(image, frame), { means } = cells;
  const point = newPoint();
  for (let y = 0, offset = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, offset += 4) {
      locatePixel(frame, x, y, point);
      const at = cellNumber(cells, point) * 4;
      const coverage = clamp01(reach + 0.5 - distanceToCellCenter(grid, point)) * weight;
      // 점 불투명도(0~1) = 덮인 정도 × 칸 평균 알파.
      const dot = (coverage * means[at + 3]) / 255;
      if (background === "transparent") {
        data[offset] = means[at]; data[offset + 1] = means[at + 1]; data[offset + 2] = means[at + 2];
        data[offset + 3] = dot * 255;
      } else if (background === "original") {
        // 원본 픽셀 위에 점을 겹친다(source-over). 점이 닿지 않은 픽셀은 원본 그대로다.
        if (dot <= 0) continue;
        const under = (data[offset + 3] / 255) * (1 - dot), alpha = dot + under;
        for (let channel = 0; channel < 3; channel += 1) {
          data[offset + channel] = (means[at + channel] * dot + data[offset + channel] * under) / alpha;
        }
        data[offset + 3] = alpha * 255;
      } else {
        // 흰색·검정: 불투명한 바탕 위에 겹친다(그림 밖 투명 영역도 바탕색으로 채운다).
        for (let channel = 0; channel < 3; channel += 1) data[offset + channel] = means[at + channel] * dot + paper * (1 - dot);
        data[offset + 3] = 255;
      }
    }
  }
}

const colorDots: StudioFilterGalleryEffectDef = {
  id: "pixelate.color-dots",
  category: "pixelate",
  label: "점 모자이크",
  description: "사각형·육각형 격자 칸마다 칸의 알파 가중 평균색으로 둥근 점을 찍고(가장자리는 부드럽게), 점 사이는 투명·흰색·검정·원본 중 고른 바탕으로 채웁니다(투명 바탕이면 점 밖 알파 0).",
  references: [
    "ibisPaint X · 점(사각형)(Dots (Square))",
    "ibisPaint X · 점(육각형)(Dots (Hexagonal))",
    "https://ibispaint.com/lecture/index.jsp?no=127",
    "https://ibispaint.com/lecture/index.jsp?no=126",
  ],
  params: [DOTS_LATTICE, DOTS_CELL, DOTS_SIZE, DOTS_ANGLE, DOTS_BACKGROUND],
  cost: 1.2,
  apply: applyColorDots,
};

export const STUDIO_FILTER_GALLERY_PIXELATE_LATTICE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [square, triangle, hexagon, colorDots];
