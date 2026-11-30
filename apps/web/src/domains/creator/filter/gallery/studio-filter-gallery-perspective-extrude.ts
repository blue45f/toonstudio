/**
 * 필터 갤러리 · 원근 돌출(Extrude, 원근).
 *
 * ibisPaint 강좌 "필터(스타일): 입체화"(강좌 136)와 새 기능 안내(https://ibispaint.com/newFeature.jsp, Ver.7.1.0)의 공개 설명(입체화
 * (원근)는 그림·글자에 깊이를 줘 입체로 보이게 하며 깊이와 색을 정한다)을 기능 설명으로 삼아, 소실점을 향한 원근 사상(확대·축소 사본의
 * 합집합)으로 새로 구현했다. 격자 블록을 화면 중심에서 튀어나오게 그리는 스타일화 "돌출"(Photoshop · 돌출)과는 다른 효과다.
 *   - 모양(알파가 있는 픽셀)을 소실점 V 쪽으로 깊이 d 만큼 밀어 낸 입체의 옆면을 원본 뒤에 그린다. 옆면은 앞면(원본)과 뒷면(소실점 쪽으로
 *     1 − d 배 줄인 사본) 사이 단면 V + s(p − V), s ∈ [1 − d, 1) 의 합집합이고, 원본은 그 위에 그대로 얹는다. 깊이 100% 면 옆면이
 *     소실점까지 이어진다.
 *   - 소실점에서 나가는 반직선마다 1차원 문제가 된다: 반지름 r 의 점은 같은 반직선의 (r, r / (1 − d)] 안에 모양이 있으면 덮인다. 그래서
 *     소실점 둘레를 극좌표 격자(반지름 1px, 가장 먼 반지름에서 호 1px 간격, 그림과 겹치는 반직선 구간만)로 표본화해 반직선마다 미끄러지는
 *     창 최댓값(단조 덱)으로 덮임을, 가장 앞에서 만나는 모양까지의 깊이로 음영을 구하고, 픽셀마다 극좌표 격자를 쌍선형으로 읽는다. 창의
 *     먼 끝은 이웃 표본을 선형 보간해 깊이 슬라이더가 칸마다 이어서 바뀐다. 창은 픽셀 자신의 표본을 빼고 그다음 표본부터 보므로(첫 칸은
 *     0 에서 오르는 선형 보간), 소실점 반대쪽 테두리에 옆면 색이 반 픽셀 번지지 않는다.
 *   - 옆면 색은 측면 색에 깊이 비율(앞면 0 → 뒷면 1) × 음영만큼 검정을 섞은 색이다.
 * 알파 규칙: 옆면 덮임은 창 안 모양 알파의 최댓값이고(반투명 모양은 반투명 옆면), 결과는 원본 over 옆면(직선 알파 합성)이다. 그래서
 * 완전히 불투명한 픽셀은 바뀌지 않고, 그림 전체가 불투명하면 결과가 원본과 같다. 원본 알파가 0 인 픽셀의 숨은 RGB 는 알파 0 을 곱해
 * 쓰지 않고, 옆면도 덮지 않은 픽셀은 건드리지 않는다. 매개변수는 그림 크기에 대한 % 와 색뿐이라 context.scale 은 쓰지 않는다. 무작위성은
 * 없다.
 */
import { paramColor, paramSlider, readColor, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const PE_VANISHING_X = paramSlider("vanishingX", "소실점 X", -100, 200, 50, "%");
const PE_VANISHING_Y = paramSlider("vanishingY", "소실점 Y", -100, 200, 80, "%");
const PE_DEPTH = paramSlider("depth", "깊이", 0, 100, 30, "%");
const PE_COLOR = paramColor("color", "측면 색", "#5a5a64");
const PE_SHADING = paramSlider("shading", "음영", 0, 100, 50, "%");

/** 극좌표 격자의 반지름 간격과, 가장 먼 반지름에서의 호 간격(px). 반지름 칸 k 는 반지름 구간 [k − ½, k + ½) 을 맡는다. */
const RADIAL_STEP = 1;
const ARC_STEP = 1;
/** 반직선마다 그림과 겹치는 구간 양 끝에 더 저장하는 표본 수. 그림 가장자리 픽셀의 쌍선형 읽기가 이웃 반직선의 저장 범위에 들게 한다. */
const RAY_MARGIN = 2;
/** 음영 깊이를 정할 때 "모양을 만났다"로 치는 가장 작은 알파(0~1). */
const HIT_ALPHA = 1 / 255;

/** 소실점 둘레 극좌표 격자. 반직선 j 의 각도는 start + j·step 이고, 반지름 칸 k(반지름 k·RADIAL_STEP)를 first[j]~last[j] 만 저장한다. */
interface PolarGrid {
  /** 소실점이 그림(여유 1px 포함) 안이라 반직선이 한 바퀴를 감싸는가. */
  readonly full: boolean;
  readonly start: number;
  readonly step: number;
  readonly rays: number;
  readonly first: Int32Array;
  readonly last: Int32Array;
  readonly offset: Int32Array;
  /** 옆면 덮임(0~255). */
  readonly coverage: Uint8Array;
  /** 가장 앞에서 만나는 모양의 깊이 비율(앞면 0 → 뒷면 255). */
  readonly depth: Uint8Array;
}

/**
 * 한 축에서 반직선 origin + t·direction(t ≥ 0)이 [low, high] 안에 드는 t 구간을 interval([들어감, 나감])과 겹친다(슬랩 방법).
 * 겹친 구간이 비면 false.
 */
function clipSlab(origin: number, direction: number, low: number, high: number, interval: Float64Array): boolean {
  if (Math.abs(direction) < 1e-12) return origin >= low && origin <= high;
  const t1 = (low - origin) / direction, t2 = (high - origin) / direction;
  interval[0] = Math.max(interval[0], Math.min(t1, t2));
  interval[1] = Math.min(interval[1], Math.max(t1, t2));
  return interval[1] >= interval[0];
}

/** 소실점에서 각도 (cos, sin) 로 나가는 반직선이 그림을 1px 넓힌 사각형과 겹치는 반지름 구간을 interval 에 쓴다. 안 겹치면 false. */
function rayInterval(vx: number, vy: number, cos: number, sin: number, width: number, height: number, interval: Float64Array): boolean {
  interval[0] = 0;
  interval[1] = Infinity;
  return clipSlab(vx, cos, -1, width + 1, interval) && clipSlab(vy, sin, -1, height + 1, interval);
}

/** 원본 알파 평면(0~255, 행 우선). */
function alphaPlane(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const values = new Uint8Array(width * height);
  for (let index = 0; index < values.length; index += 1) values[index] = data[index * 4 + 3];
  return values;
}

/**
 * 반직선 V + t·(cos, sin) 의 반지름 칸 first~first + length − 1 마다, 칸이 맡은 반지름 구간 [k − ½, k + ½) 이 지나는 원본 픽셀
 * (한 변 1px 정사각형) 알파의 최댓값(0~1)을 alpha 에 쓴다. 그림 밖은 투명(0)이다. 픽셀 경계를 차례로 넘는 격자 걷기
 * (Amanatides–Woo 1987)라 구간 안을 조금이라도(양의 길이로) 지나는 픽셀은 빠짐없이 세므로, 반지름 간격(1px)보다 가는 선의 심도
 * 표본 위치와 상관없이 잡는다. 모서리만 스치는(길이 0) 픽셀은 세지 않는다.
 */
function rayAlphaMax(
  plane: Uint8Array, width: number, height: number, vx: number, vy: number, cos: number, sin: number,
  first: number, length: number, alpha: Float64Array, interval: Float64Array,
): void {
  alpha.fill(0, 0, length);
  // 칸들이 맡은 반지름 구간과, 반직선이 그림 [0, W] × [0, H] 안에 있는 구간을 겹친다.
  interval[0] = Math.max(0, first - 0.5);
  interval[1] = first + length - 0.5;
  if (!clipSlab(vx, cos, 0, width, interval) || !clipSlab(vy, sin, 0, height, interval)) return;
  const end = interval[1];
  let t = interval[0];
  if (!(end > t)) return;
  const startX = vx + t * cos, startY = vy + t * sin;
  // 시작점이 그림 테두리 위면 바닥 함수가 그림 밖 칸을 가리킬 수 있어 안쪽 칸으로 묶는다(다음 경계까지의 거리는 그대로 맞다).
  let ix = Math.min(width - 1, Math.max(0, Math.floor(startX)));
  let iy = Math.min(height - 1, Math.max(0, Math.floor(startY)));
  const stepX = cos > 0 ? 1 : -1, stepY = sin > 0 ? 1 : -1;
  const deltaX = cos === 0 ? Infinity : Math.abs(1 / cos), deltaY = sin === 0 ? Infinity : Math.abs(1 / sin);
  let nextX = cos > 0 ? t + (ix + 1 - startX) / cos : cos < 0 ? t + (ix - startX) / cos : Infinity;
  let nextY = sin > 0 ? t + (iy + 1 - startY) / sin : sin < 0 ? t + (iy - startY) / sin : Infinity;
  const lastCell = first + length - 1;
  while (t < end) {
    const leave = Math.min(nextX, nextY, end);
    if (leave > t) {
      const value = plane[iy * width + ix];
      if (value > 0) {
        // 이 픽셀 안의 구간 (t, leave) 와 양의 길이로 겹치는 칸 k: k − ½ < leave 이고 k + ½ > t.
        const low = Math.max(first, Math.floor(t + 0.5)), high = Math.min(lastCell, Math.ceil(leave + 0.5) - 1);
        for (let cell = low; cell <= high; cell += 1) if (value > alpha[cell - first]) alpha[cell - first] = value;
      }
      t = leave;
    }
    if (nextX <= nextY) {
      ix += stepX;
      nextX += deltaX;
      if (ix < 0 || ix >= width) break;
    } else {
      iy += stepY;
      nextY += deltaY;
      if (iy < 0 || iy >= height) break;
    }
  }
  for (let index = 0; index < length; index += 1) alpha[index] /= 255;
}

/** 극좌표 격자의 반직선 배치(각도 범위·개수)와 반직선마다 저장할 반지름 칸 범위를 정한다. */
function layoutPolarGrid(vx: number, vy: number, width: number, height: number): Omit<PolarGrid, "coverage" | "depth"> {
  const corners = [[-1, -1], [width + 1, -1], [width + 1, height + 1], [-1, height + 1]] as const;
  let farthest = 1;
  for (const [cx, cy] of corners) farthest = Math.max(farthest, Math.hypot(cx - vx, cy - vy));
  const full = vx > -1 && vx < width + 1 && vy > -1 && vy < height + 1;
  let start = 0, step: number, rays: number;
  if (full) {
    rays = Math.max(16, Math.ceil((2 * Math.PI * farthest) / ARC_STEP));
    step = (2 * Math.PI) / rays;
  } else {
    // 소실점이 그림 밖이면 그림은 소실점에서 180° 보다 좁은 부채꼴 안에 있다. 그림 가운데 방향 기준으로 네 모서리의 각도 범위를 잰다.
    const toward = Math.atan2(height / 2 - vy, width / 2 - vx), cos = Math.cos(toward), sin = Math.sin(toward);
    let low = Infinity, high = -Infinity;
    for (const [cx, cy] of corners) {
      const dx = cx - vx, dy = cy - vy, angle = Math.atan2(dy * cos - dx * sin, dx * cos + dy * sin);
      low = Math.min(low, angle);
      high = Math.max(high, angle);
    }
    rays = Math.max(2, Math.ceil(((high - low) * farthest) / ARC_STEP) + 1);
    step = (high - low) / (rays - 1);
    start = toward + low;
  }
  const first = new Int32Array(rays), last = new Int32Array(rays), offset = new Int32Array(rays + 1), interval = new Float64Array(2);
  for (let ray = 0; ray < rays; ray += 1) {
    const angle = start + ray * step;
    if (rayInterval(vx, vy, Math.cos(angle), Math.sin(angle), width, height, interval)) {
      first[ray] = Math.max(0, Math.floor(interval[0] / RADIAL_STEP) - RAY_MARGIN);
      last[ray] = Math.ceil(interval[1] / RADIAL_STEP) + RAY_MARGIN;
    } else {
      first[ray] = 0;
      last[ray] = -1;
    }
    offset[ray + 1] = offset[ray] + Math.max(0, last[ray] - first[ray] + 1);
  }
  return { full, start, step, rays, first, last, offset };
}

/**
 * 반직선마다 옆면 덮임과 음영 깊이를 구한다. 바깥(먼 반지름)부터 안으로 훑으며, 창 (k, e] (e = r_k / (1 − d))의 알파 최댓값을
 * 단조 덱(앞쪽 = 가장 작은 번호·가장 작은 값, 뒤쪽 = 최댓값)으로 유지한다. 칸의 알파는 그 칸의 반지름 구간이 지나는 원본 픽셀 알파의
 * 최댓값이다(rayAlphaMax).
 */
function buildPolarGrid(data: Uint8ClampedArray, width: number, height: number, vx: number, vy: number, keep: number): PolarGrid {
  const layout = layoutPolarGrid(vx, vy, width, height);
  const total = layout.offset[layout.rays];
  const coverage = new Uint8Array(total), depth = new Uint8Array(total);
  let longest = 0;
  for (let ray = 0; ray < layout.rays; ray += 1) longest = Math.max(longest, layout.last[ray] - layout.first[ray] + 1);
  const alpha = new Float64Array(Math.max(1, longest)), queue = new Int32Array(Math.max(1, longest)), interval = new Float64Array(2);
  const plane = alphaPlane(data, width, height);
  for (let ray = 0; ray < layout.rays; ray += 1) {
    const first = layout.first[ray], length = layout.last[ray] - first + 1, base = layout.offset[ray];
    if (length <= 0) continue;
    const angle = layout.start + ray * layout.step, cos = Math.cos(angle), sin = Math.sin(angle);
    rayAlphaMax(plane, width, height, vx, vy, cos, sin, first, length, alpha, interval);
    let head = length, tail = length, hit = -1;
    for (let index = length - 1; index >= 0; index -= 1) {
      const next = index + 1;
      if (next < length) {
        // 덱 앞쪽의, 새 값보다 크지 않은 후보는 새 표본보다 먼저 창을 떠나므로 다시 최댓값이 될 수 없다.
        while (head < tail && alpha[queue[head]] <= alpha[next]) head += 1;
        head -= 1;
        queue[head] = next;
        if (alpha[next] >= HIT_ALPHA) hit = next;
      }
      const radius = (first + index) * RADIAL_STEP;
      const reach = keep > 0 ? radius / keep / RADIAL_STEP : Infinity;
      const endCell = Math.floor(reach), end = Math.min(length - 1, endCell - first);
      while (head < tail && queue[tail - 1] > end) tail -= 1;
      let cover = head < tail ? alpha[queue[tail - 1]] : 0;
      if (end < length - 1) {
        // 창의 먼 끝 e 는 표본 end 와 end + 1 사이에 있다. 그 자리의 알파를 선형 보간해 더한다(end 가 픽셀 자신이면 0 에서 오른다).
        const lower = end > index ? alpha[end] : 0;
        cover = Math.max(cover, lower + (alpha[end + 1] - lower) * (reach - endCell));
      }
      if (cover <= 0) continue;
      let ratio = 1;
      if (hit >= 0 && radius > 0) {
        const scale = radius / ((first + hit) * RADIAL_STEP);
        ratio = keep < 1 ? Math.min(1, Math.max(0, (1 - scale) / (1 - keep))) : 1;
      }
      coverage[base + index] = Math.round(cover * 255);
      depth[base + index] = Math.round(ratio * 255);
    }
  }
  return { ...layout, coverage, depth };
}

function applyPerspectiveExtrude(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): void {
  const depthRatio = readSlider(params, PE_DEPTH) / 100;
  if (depthRatio <= 0) return;
  const { width, height, data } = image;
  let anyTranslucent = false;
  for (let offset = 3; offset < data.length && !anyTranslucent; offset += 4) anyTranslucent = data[offset] < 255;
  // 옆면은 원본 뒤에만 그리므로 완전히 불투명한 그림은 바뀌지 않는다.
  if (!anyTranslucent) return;
  const vx = (readSlider(params, PE_VANISHING_X) / 100) * width;
  const vy = (readSlider(params, PE_VANISHING_Y) / 100) * height;
  const [colorRed, colorGreen, colorBlue] = readColor(params, PE_COLOR);
  const shading = readSlider(params, PE_SHADING) / 100;
  const grid = buildPolarGrid(data, width, height, vx, vy, 1 - depthRatio);
  // 픽셀 하나의 쌍선형 읽기 누적값. 저장 범위 앞(소실점이 그림 밖일 때 그림에 들어오기 전)은 모르는 값이라 가중에서 빼고, 범위 뒤는
  // 창이 그림 밖만 보므로 덮임 0 으로 센다.
  let sumWeight = 0, sumCover = 0, sumShade = 0;
  const accumulate = (ray: number, cell: number, weight: number): void => {
    if (weight <= 0 || cell < grid.first[ray]) return;
    sumWeight += weight;
    if (cell > grid.last[ray]) return;
    const at = grid.offset[ray] + cell - grid.first[ray], cover = grid.coverage[at] / 255;
    sumCover += weight * cover;
    sumShade += weight * cover * (grid.depth[at] / 255);
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4, sourceAlpha = data[offset + 3];
      if (sourceAlpha === 255) continue;
      const dx = x + 0.5 - vx, dy = y + 0.5 - vy, angle = Math.atan2(dy, dx);
      let ray0: number, fractionU: number;
      if (grid.full) {
        const position = (angle < 0 ? angle + 2 * Math.PI : angle) / grid.step, whole = Math.floor(position);
        fractionU = position - whole;
        ray0 = whole % grid.rays;
      } else {
        let relative = angle - grid.start;
        if (relative < -Math.PI) relative += 2 * Math.PI;
        else if (relative > Math.PI) relative -= 2 * Math.PI;
        const position = Math.min(grid.rays - 1, Math.max(0, relative / grid.step));
        ray0 = Math.min(grid.rays - 2, Math.floor(position));
        fractionU = position - ray0;
      }
      const ray1 = grid.full ? (ray0 + 1) % grid.rays : ray0 + 1;
      const cell = Math.sqrt(dx * dx + dy * dy) / RADIAL_STEP, cell0 = Math.floor(cell), fractionK = cell - cell0;
      sumWeight = 0; sumCover = 0; sumShade = 0;
      accumulate(ray0, cell0, (1 - fractionU) * (1 - fractionK));
      accumulate(ray0, cell0 + 1, (1 - fractionU) * fractionK);
      accumulate(ray1, cell0, fractionU * (1 - fractionK));
      accumulate(ray1, cell0 + 1, fractionU * fractionK);
      if (sumWeight <= 0 || sumCover <= 0) continue;
      const side = sumCover / sumWeight, shade = 1 - shading * (sumShade / sumCover);
      const front = sourceAlpha / 255, behind = side * (1 - front), alpha = front + behind;
      data[offset] = (data[offset] * front + colorRed * shade * behind) / alpha;
      data[offset + 1] = (data[offset + 1] * front + colorGreen * shade * behind) / alpha;
      data[offset + 2] = (data[offset + 2] * front + colorBlue * shade * behind) / alpha;
      data[offset + 3] = alpha * 255;
    }
  }
}

/**
 * 작업량(cost 1 단위 ≈ 픽셀당 50ns). 극좌표 격자 표본 수가 그림 픽셀의 약 2~3배이고(소실점 위치와 가로세로 비에 따라), 반직선마다
 * 칸 구간이 지나는 픽셀을 걷고(rayAlphaMax) 불투명하지 않은 픽셀마다 atan2·쌍선형 읽기가 든다. 2026-11-30 실측은 같은 라운드에서 번갈아
 * 잰 보정 효과(드라이 브러시·대칭 최근접 이웃, 둘 다 측정값 × 1.15)의 시간 비로 단위를 정했다(두 앵커가 46~82ns 로 달라 짧은 쪽을
 * 기준으로 잡는다). 512² 사진형·투명 바탕 모양 그림의 기본값은 약 3~4.2 단위, 16:1 띠에서 소실점이 띠 안쪽 끝이면 약 4.8~6.7 단위
 * (기본값의 약 1.6배, 선언 cost 의 1.34배)라 실측 costFor 표(1.5배 넘는 효과만)에는 넣지 않는다. 그 경우도 작업량 한도가 받는 가장 큰
 * 그림(약 2000만 픽셀)이 약 6초라 이미지 필터 Worker 의 30초 시간 제한 안이다.
 */
const PERSPECTIVE_EXTRUDE_COST = 5;

const perspectiveExtrude: StudioFilterGalleryEffectDef = {
  id: "stylize.perspective-extrude",
  category: "stylize",
  label: "원근 돌출",
  description: "그림·글자의 모양을 소실점 쪽으로 깊이만큼 밀어 낸 입체의 옆면을 측면 색과 깊이 음영으로 원본 뒤에 그려 입체 글자처럼 만듭니다(옆면 알파는 모양 알파, 불투명한 픽셀은 그대로).",
  references: ["ibisPaint · 입체화(원근)(Extrude Perspective)", "https://ibispaint.com/lecture/index.jsp?no=136"],
  params: [PE_VANISHING_X, PE_VANISHING_Y, PE_DEPTH, PE_COLOR, PE_SHADING],
  cost: PERSPECTIVE_EXTRUDE_COST,
  apply: applyPerspectiveExtrude,
};

export const STUDIO_FILTER_GALLERY_PERSPECTIVE_EXTRUDE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [perspectiveExtrude];
