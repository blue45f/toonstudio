/**
 * `.clip` 지우개 획이 지나간 자리를 앞선 획의 선에서 잘라 낸다.
 *
 * CSP의 지우개 획은 같은 레이어에 먼저 그린 획만 지운다. Studio의 지우개는 페이지에서 그 아래에 있는 요소를 모두 지우므로, 지우개 획을 요소로 옮기면 다른
 * 레이어까지 지워진다. 그래서 지우개 획은 옮기지 않고, 지나간 자리만큼 앞선 획을 자르거나 가늘게 만든다.
 *
 * 폭 있는 선과 지우개는 모두 이웃한 두 꼭짓점의 원을 감싸는 볼록한 모양의 합이다. 선을 따라가며 수직으로 자른 단면에서 지우개가 덮은 구간을 빼고, 남은
 * 구간마다 가운데 자리와 폭을 이어 새 선을 만든다. 새 선의 원은 지우개가 지나간 자리로 들어가지 않는다. 그래서 잘린 끝은 둥글다(CSP에서는 지우개의
 * 모양대로 오목하다).
 */
import type { ClipInk } from "./clip-ink";

interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 이웃한 두 원을 감싸는 볼록한 모양. 한 원이 다른 원을 품으면 큰 원 하나이고 `length`가 0이다. */
interface EraserHull extends Bounds {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** 첫 원에서 둘째 원으로 가는 거리와 방향(길이 1). */
  readonly length: number;
  readonly dx: number;
  readonly dy: number;
  /** 둘째 원의 반지름 − 첫 원의 반지름. */
  readonly growth: number;
  /** 옆으로 1만큼 떨어진 자리에서 가장 가까운 원이 첫 원 쪽으로 물러나는 거리. */
  readonly lean: number;
}

/** 지우개 획 하나가 지나간 자리. */
export interface ClipInkEraser extends Bounds {
  readonly hulls: readonly EraserHull[];
}

/** 남은 계산 횟수. 문서 하나가 함께 쓴다. */
export interface ClipEraseBudget {
  checks: number;
}

export interface ClipEraseOptions {
  /** 단면을 재는 간격의 최소(px). 잘린 끝의 자리가 이만큼 어긋날 수 있다. */
  readonly step: number;
  readonly budget: ClipEraseBudget;
}

/** 이보다 좁은 구간은 남기지 않는다(px). */
const TINY = 1e-9;

function hullBetween(ink: ClipInk, from: number, to: number): EraserHull | null {
  let first = { x: ink.x[from]!, y: ink.y[from]!, radius: ink.radius[from]! };
  const second = { x: ink.x[to]!, y: ink.y[to]!, radius: ink.radius[to]! };
  let length = Math.hypot(second.x - first.x, second.y - first.y);
  let growth = second.radius - first.radius;
  if (length <= Math.abs(growth) + TINY) {
    if (growth > 0) first = second;
    length = 0;
    growth = 0;
  }
  if (first.radius <= 0 && first.radius + growth <= 0) return null;
  const ends = length === 0 ? [first] : [first, second];
  const slope = length === 0 ? 0 : -growth / length;
  return {
    ...first,
    length,
    dx: length === 0 ? 1 : (second.x - first.x) / length,
    dy: length === 0 ? 0 : (second.y - first.y) / length,
    growth,
    lean: slope / Math.sqrt(1 - slope * slope),
    left: Math.min(...ends.map((end) => end.x - end.radius)),
    top: Math.min(...ends.map((end) => end.y - end.radius)),
    right: Math.max(...ends.map((end) => end.x + end.radius)),
    bottom: Math.max(...ends.map((end) => end.y + end.radius)),
  };
}

/** 폭 있는 선을 지우개로 만든다. 폭이 없으면 null이다. */
export function clipInkEraser(ink: ClipInk): ClipInkEraser | null {
  const hulls: EraserHull[] = [];
  const last = ink.x.length - 1;
  for (let index = 0; index < Math.max(1, last) && last >= 0; index += 1) {
    const hull = hullBetween(ink, index, Math.min(last, index + 1));
    if (hull !== null) hulls.push(hull);
  }
  if (hulls.length === 0) return null;
  let { left, top, right, bottom } = hulls[0]!;
  for (const hull of hulls) {
    left = Math.min(left, hull.left);
    top = Math.min(top, hull.top);
    right = Math.max(right, hull.right);
    bottom = Math.max(bottom, hull.bottom);
  }
  return { hulls, left, top, right, bottom };
}

/** 점에서 가장 가까운 원의 가운데가 첫 원에서 얼마나 떨어졌는지(원의 둘레까지 잰 거리로 고른다). */
function nearestAlong({ x, y, length, dx, dy, lean }: EraserHull, px: number, py: number): number {
  if (length === 0) return 0;
  const along = (px - x) * dx + (py - y) * dy;
  const aside = Math.abs((px - x) * dy - (py - y) * dx);
  return Math.min(length, Math.max(0, along - lean * aside));
}

/** 점에서 지우개 모양까지의 거리. 안쪽이면 음수이고, 크기는 그 점을 가운데에 두고 모양 안에 드는 원의 반지름이다. */
function hullDistance(hull: EraserHull, px: number, py: number): number {
  const at = nearestAlong(hull, px, py);
  const own = hull.length === 0 ? hull.radius : hull.radius + (hull.growth * at) / hull.length;
  return Math.hypot(px - hull.x - hull.dx * at, py - hull.y - hull.dy * at) - own;
}

/**
 * 점 (cx, cy)를 지나 방향 (nx, ny)로 가는 직선에서 지우개 모양이 덮는 구간. 닿지 않으면 null이다. 자리 t(0~1)의 원은 직선에서 `a(t) ± √q(t)`를
 * 덮으므로, 그 끝이 가장 멀어지는 t를 찾는다.
 */
function hullSpan(hull: EraserHull, cx: number, cy: number, nx: number, ny: number): readonly [number, number] | null {
  const a0 = (hull.x - cx) * nx + (hull.y - cy) * ny;
  const b0 = (hull.y - cy) * nx - (hull.x - cx) * ny;
  const ad = hull.length * (hull.dx * nx + hull.dy * ny);
  const bd = hull.length * (hull.dy * nx - hull.dx * ny);
  const { radius, growth } = hull;
  // 직선에 닿는 원은 |b(t)| ≤ 반지름(t)인 원이다. 한 구간으로 이어진다.
  let from = 0;
  let to = 1;
  for (const [slope, limit] of [[bd - growth, radius - b0], [-bd - growth, radius + b0]] as const) {
    if (slope > 0) to = Math.min(to, limit / slope);
    else if (slope < 0) from = Math.max(from, limit / slope);
    else if (limit < 0) return null;
  }
  if (from > to) return null;
  const a = growth * growth - bd * bd;
  const b = 2 * (radius * growth - b0 * bd);
  const c = radius * radius - b0 * b0;
  let low = Infinity;
  let high = -Infinity;
  const visit = (t: number): void => {
    if (!(t >= from && t <= to)) return;
    const reach = Math.sqrt(Math.max(0, (a * t + b) * t + c));
    low = Math.min(low, a0 + ad * t - reach);
    high = Math.max(high, a0 + ad * t + reach);
  };
  visit(from);
  visit(to);
  // 끝이 가장 멀어지는 자리: (2at + b)² = 4·ad²·q(t).
  const gap = a - ad * ad;
  const square = 4 * a * gap;
  const linear = 4 * b * gap;
  const constant = b * b - 4 * ad * ad * c;
  if (Math.abs(square) <= 1e-12 * (Math.abs(linear) + Math.abs(constant))) {
    if (linear !== 0) visit(-constant / linear);
  } else {
    const root = Math.sqrt(Math.max(0, linear * linear - 4 * square * constant));
    visit((-linear + root) / (2 * square));
    visit((-linear - root) / (2 * square));
  }
  return high > low ? [low, high] : null;
}

/** 이어지고 있는 새 선. 마지막 단면에서 남은 구간의 두 끝(페이지 좌표)을 함께 둔다. */
interface Track {
  readonly x: number[];
  readonly y: number[];
  readonly radius: number[];
  ends: readonly [number, number, number, number];
}

const overlaps = (a: Bounds, b: Bounds): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * 선 `ink`에서 지우개가 지나간 자리를 뺀 선들을 돌려준다. 닿지 않으면 `ink` 하나, 모두 지워졌으면 빈 배열, 남은 계산 횟수가 모자라면 null이다. 선이
 * 갈라지거나 합쳐지는 자리에서는 새 선을 시작한다.
 */
export function eraseClipInk(ink: ClipInk, eraser: ClipInkEraser, { step, budget }: ClipEraseOptions): readonly ClipInk[] | null {
  const tracks: Track[] = [];
  let active: Track[] = [];
  let touched = false;

  /** 가운데 (cx, cy)에서 (nx, ny) 방향으로 자른 단면을 새 선에 잇는다. */
  const section = (cx: number, cy: number, radius: number, nx: number, ny: number, hulls: readonly EraserHull[]): void => {
    let spans: (readonly [number, number])[] = [[-radius, radius]];
    for (const hull of hulls) {
      const cut = hullSpan(hull, cx, cy, nx, ny);
      if (cut === null) continue;
      spans = spans.flatMap(([low, high]) => {
        if (cut[1] <= low || cut[0] >= high) return [[low, high] as const];
        touched = true;
        return ([[low, Math.min(high, cut[0])], [Math.max(low, cut[1]), high]] as const).filter((rest) => rest[1] - rest[0] > TINY);
      });
    }
    const links = active.map((track) => {
      const [ax, ay, bx, by] = track.ends;
      const from = (ax - cx) * nx + (ay - cy) * ny;
      const to = (bx - cx) * nx + (by - cy) * ny;
      return spans.flatMap(([low, high], index) => (Math.min(high, Math.max(from, to)) - Math.max(low, Math.min(from, to)) > -1e-6 ? [index] : []));
    });
    active = spans.map(([low, high], index): Track => {
      const linked = links.flatMap((own, at) => (own.includes(index) ? [at] : []));
      const before = linked.length === 1 && links[linked[0]!]!.length === 1 ? active[linked[0]!] : undefined;
      const track = before ?? { x: [], y: [], radius: [], ends: [0, 0, 0, 0] };
      if (before === undefined) tracks.push(track);
      const middle = (low + high) / 2;
      const x = cx + nx * middle;
      const y = cy + ny * middle;
      let own = (high - low) / 2;
      for (const hull of hulls) {
        const free = Math.max(0, hullDistance(hull, x, y));
        if (free < own) {
          own = free;
          touched = true;
        }
      }
      track.x.push(x);
      track.y.push(y);
      track.radius.push(own);
      track.ends = [cx + nx * low, cy + ny * low, cx + nx * high, cy + ny * high];
      return track;
    });
  };

  const last = ink.x.length - 1;
  let dirX = 1;
  let dirY = 0;
  for (let segment = 0; segment < last; segment += 1) {
    const x = ink.x[segment]!;
    const y = ink.y[segment]!;
    const radius = ink.radius[segment]!;
    const spanX = ink.x[segment + 1]! - x;
    const spanY = ink.y[segment + 1]! - y;
    const growth = ink.radius[segment + 1]! - radius;
    const length = Math.hypot(spanX, spanY);
    if (length > 0) {
      dirX = spanX / length;
      dirY = spanY / length;
    }
    const widest = Math.max(radius, radius + growth);
    const bounds: Bounds = {
      left: Math.min(x, x + spanX) - widest,
      top: Math.min(y, y + spanY) - widest,
      right: Math.max(x, x + spanX) + widest,
      bottom: Math.max(y, y + spanY) + widest,
    };
    let done = -1;
    const cut = (t: number, hulls: readonly EraserHull[]): void => {
      if (t === done) return;
      done = t;
      section(x + spanX * t, y + spanY * t, radius + growth * t, -dirY, dirX, hulls);
    };
    /** 구간의 [from, to]를 훑는다. 통째로 지워지거나 닿지 않는 토막이 될 때까지 반으로 나눈다. */
    const walk = (from: number, to: number, hulls: readonly EraserHull[]): void => {
      const middle = (from + to) / 2;
      const half = ((to - from) * length) / 2;
      const own = Math.max(radius + growth * from, radius + growth * to);
      let finest = own;
      const near: EraserHull[] = [];
      budget.checks -= hulls.length;
      for (const hull of hulls) {
        const distance = hullDistance(hull, x + spanX * middle, y + spanY * middle);
        if (distance <= -half - own) {
          touched = true;
          active = [];
          return;
        }
        if (distance < half + own) {
          near.push(hull);
          finest = Math.min(finest, Math.max(hull.radius, hull.radius + hull.growth));
        }
      }
      if (budget.checks < 0) return;
      if (near.length === 0 || 2 * half <= Math.max(step, finest / 3)) {
        cut(from, near);
        cut(to, near);
        return;
      }
      walk(from, middle, near);
      walk(middle, to, near);
    };
    budget.checks -= eraser.hulls.length;
    if (budget.checks < 0) return null;
    walk(0, 1, eraser.hulls.filter((hull) => overlaps(hull, bounds)));
    if (budget.checks < 0) return null;
  }
  if (last === 0) {
    // 점 하나는 가장 가까운 지우개에서 멀어지는 방향으로 자른다.
    const x = ink.x[0]!;
    const y = ink.y[0]!;
    budget.checks -= eraser.hulls.length;
    if (budget.checks < 0) return null;
    const nearest = eraser.hulls.reduce((best, hull) => (hullDistance(hull, x, y) < hullDistance(best, x, y) ? hull : best));
    if (hullDistance(nearest, x, y) <= -ink.radius[0]!) return [];
    const at = nearestAlong(nearest, x, y);
    const awayX = x - nearest.x - nearest.dx * at;
    const awayY = y - nearest.y - nearest.dy * at;
    const away = Math.hypot(awayX, awayY);
    section(x, y, ink.radius[0]!, away > 0 ? awayX / away : 1, away > 0 ? awayY / away : 0, eraser.hulls);
  }
  if (!touched) return [ink];
  return tracks.map(({ x, y, radius }) => ({ x, y, radius }));
}
