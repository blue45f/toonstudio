// 원고 카드 그림의 기하 도구 — 고정 씨앗 난수, 굵기가 변하는 먹 획, 숫자 줄임.
// 같은 입력이면 같은 SVG가 나와야 하므로 Math.random 을 쓰지 않는다.

/** 소수 첫째 자리까지 줄여 파일 크기를 줄인다. */
export function n(value) {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/** mulberry32 — 고정 씨앗 난수. */
export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 점 배열을 지나는 Catmull-Rom 곡선을 촘촘한 점으로 바꾼다. */
export function smoothPoints(points, samples = 8) {
  if (points.length < 3) return points.map(([x, y]) => [x, y]);
  const out = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < samples; s += 1) {
      const t = s / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      const axis = (k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([axis(0), axis(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * 붓·펜 획 — 양 끝이 가늘고 가운데가 굵은 채운 다각형.
 * start/end 는 굵기가 차오르는(빠지는) 구간의 비율, tip 은 끝의 최소 굵기 비율.
 */
export function taper(points, { width = 10, start = 0.2, end = 0.3, tip = 0.08, smooth = true, samples = 8 } = {}) {
  const path = smooth ? smoothPoints(points, samples) : points;
  const lengths = [0];
  for (let i = 1; i < path.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const total = lengths[lengths.length - 1] || 1;
  const ease = (value) => Math.sin(Math.min(1, Math.max(0, value)) * Math.PI / 2);
  const left = [];
  const right = [];
  for (let i = 0; i < path.length; i += 1) {
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(path.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    const t = lengths[i] / total;
    let profile = 1;
    if (start > 0 && t < start) profile = tip + (1 - tip) * ease(t / start);
    if (end > 0 && t > 1 - end) profile = Math.min(profile, tip + (1 - tip) * ease((1 - t) / end));
    const half = (width * profile) / 2;
    left.push([path[i][0] - (dy / len) * half, path[i][1] + (dx / len) * half]);
    right.push([path[i][0] + (dy / len) * half, path[i][1] - (dx / len) * half]);
  }
  const ring = [...left, ...right.reverse()];
  return `M${ring.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
}

/** 다각형 점 배열 → 닫힌 path. */
export function poly(points) {
  return `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
}

/** 열린 꺾은선 path. */
export function line(points) {
  return `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`;
}

/** 점을 (cx, cy) 둘레로 deg 만큼 돌린다. */
export function rotate([x, y], deg, [cx, cy] = [0, 0]) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}

/** 타원 path(네 개의 3차 곡선). */
export function ellipse(cx, cy, rx, ry) {
  const k = 0.5523;
  return `M${n(cx - rx)} ${n(cy)}C${n(cx - rx)} ${n(cy - ry * k)} ${n(cx - rx * k)} ${n(cy - ry)} ${n(cx)} ${n(cy - ry)}`
    + `C${n(cx + rx * k)} ${n(cy - ry)} ${n(cx + rx)} ${n(cy - ry * k)} ${n(cx + rx)} ${n(cy)}`
    + `C${n(cx + rx)} ${n(cy + ry * k)} ${n(cx + rx * k)} ${n(cy + ry)} ${n(cx)} ${n(cy + ry)}`
    + `C${n(cx - rx * k)} ${n(cy + ry)} ${n(cx - rx)} ${n(cy + ry * k)} ${n(cx - rx)} ${n(cy)}Z`;
}

/** 둥근 끝 막대(손가락·팔 같은 실루엣 부품). from → to, 굵기 w. */
export function capsule([x1, y1], [x2, y2], w1, w2 = w1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const a = [x1 + nx * w1 / 2, y1 + ny * w1 / 2];
  const b = [x2 + nx * w2 / 2, y2 + ny * w2 / 2];
  const c = [x2 - nx * w2 / 2, y2 - ny * w2 / 2];
  const d = [x1 - nx * w1 / 2, y1 - ny * w1 / 2];
  return `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}A${n(w2 / 2)} ${n(w2 / 2)} 0 0 0 ${n(c[0])} ${n(c[1])}L${n(d[0])} ${n(d[1])}A${n(w1 / 2)} ${n(w1 / 2)} 0 0 0 ${n(a[0])} ${n(a[1])}Z`;
}

/** 사각 영역을 비율로 짚는다. */
export function at(rect, fx, fy) {
  return [rect.x + rect.w * fx, rect.y + rect.h * fy];
}

/** 사각 영역 안쪽으로 줄인다. */
export function inset(rect, dx, dy = dx) {
  return { x: rect.x + dx, y: rect.y + dy, w: rect.w - dx * 2, h: rect.h - dy * 2 };
}

/** 사각형 path. */
export function rectD({ x, y, w, h }) {
  return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`;
}
