// 잉크 획 기하. 중심선(절대 좌표 M/C/L 경로)을 받아 굵기가 변하는 획 윤곽을 채움 경로로 굽는다.
// 런타임에는 계산하지 않는다. 여기서 나온 문자열을 마크업에 그대로 박는다.

const f = (n) => (Math.round(n * 10) / 10).toString();
const pt = (p) => `${Math.round(p[0])} ${Math.round(p[1])}`;
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function polyline(d, n = 160) {
  const tok = d.match(/[MCL]|-?\d*\.?\d+/g);
  const pts = [];
  let i = 0;
  let cur = null;
  let cmd = null;
  const num = () => Number(tok[i++]);
  while (i < tok.length) {
    if (/[MCL]/.test(tok[i])) cmd = tok[i++];
    if (cmd === "M") {
      cur = [num(), num()];
      pts.push(cur);
      cmd = "L";
    } else if (cmd === "C") {
      const p1 = [num(), num()], p2 = [num(), num()], p3 = [num(), num()];
      const p0 = cur;
      for (let k = 1; k <= n; k += 1) {
        const t = k / n, u = 1 - t;
        pts.push([
          u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ]);
      }
      cur = p3;
    } else if (cmd === "L") {
      const p1 = [num(), num()];
      const p0 = cur;
      for (let k = 1; k <= 24; k += 1) pts.push([p0[0] + (p1[0] - p0[0]) * k / 24, p0[1] + (p1[1] - p0[1]) * k / 24]);
      cur = p1;
    }
  }
  return pts;
}

export function resample(pts, step) {
  const acc = [0];
  for (let i = 1; i < pts.length; i += 1) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  const count = Math.max(3, Math.ceil(total / step));
  const out = [];
  let j = 1;
  for (let k = 0; k <= count; k += 1) {
    const s = (total * k) / count;
    while (j < acc.length - 1 && acc[j] < s) j += 1;
    const span = acc[j] - acc[j - 1] || 1;
    const t = (s - acc[j - 1]) / span;
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * t, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * t]);
  }
  return { pts: out, length: total };
}

export function pathLength(d) {
  return resample(polyline(d), 2).length;
}

function normals(P, closed) {
  const n = P.length;
  return P.map((_, i) => {
    const a = closed ? P[(i - 1 + n) % n] : P[Math.max(0, i - 1)];
    const b = closed ? P[(i + 1) % n] : P[Math.min(n - 1, i + 1)];
    const tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    return [-ty / l, tx / l];
  });
}

export function smoothClosed(pts) {
  const n = pts.length;
  let s = `M${pt(mid(pts[n - 1], pts[0]))}`;
  for (let i = 0; i < n; i += 1) s += `Q${pt(pts[i])} ${pt(mid(pts[i], pts[(i + 1) % n]))}`;
  return `${s}Z`;
}

const easeOut = (x) => 1 - (1 - x) * (1 - x);

/**
 * 펜 획: 들어갈 때 빨리 굵어지고(tin), 빠질 때 길게 가늘어진다(tout). wob은 획 중간의 눌림 변화.
 * 끝은 min 굵기로 뾰족하게 닫힌다.
 */
export function ribbon(d, { w, tin = 0.1, tout = 0.32, min = 0.7, wob = 0.1, ph = 0, step = 13, skew = 0 } = {}) {
  const { pts: P } = resample(polyline(d), step);
  const N = normals(P, false);
  const last = P.length - 1;
  const L = [], R = [];
  P.forEach((p, i) => {
    const s = i / last;
    const a = easeOut(Math.min(1, s / tin));
    const b = Math.pow(Math.min(1, (1 - s) / tout), 0.85);
    const m = 1 + wob * Math.sin(Math.PI * 2 * (s * 0.85 + ph));
    const width = min + (w - min) * a * b * m;
    // skew: 획 단면을 한쪽으로 기울여 납작 펜의 각을 흉내 낸다(0이면 대칭).
    const hl = (width / 2) * (1 + skew), hr = (width / 2) * (1 - skew);
    L.push([p[0] + N[i][0] * hl, p[1] + N[i][1] * hl]);
    R.push([p[0] - N[i][0] * hr, p[1] - N[i][1] * hr]);
  });
  return smoothClosed([...L, ...R.reverse()]);
}

/** 말풍선: 손으로 그은 타원(반지름이 조금씩 다르다) + 꼬리. 채움 경로와 굵기가 변하는 테두리를 돌려준다. */
export function balloon({ cx, cy, rx, ry, tip, spread = 0.3, w = 6, heavy = 2.3, ph = 0.6, bend = 0.18, step = 13 }) {
  const th = Math.atan2((tip[1] - cy) / ry, (tip[0] - cx) / rx);
  const at = (a) => {
    const r = 1 + 0.028 * Math.sin(2 * a + ph) + 0.014 * Math.sin(3 * a + ph * 2);
    return [cx + rx * r * Math.cos(a), cy + ry * r * Math.sin(a)];
  };
  const raw = [];
  const a0 = th + spread, a1 = th + Math.PI * 2 - spread;
  for (let k = 0; k <= 220; k += 1) raw.push(at(a0 + ((a1 - a0) * k) / 220));
  const E = at(a1), S = at(a0);
  const quad = (p0, c, p1, n) => {
    const out = [];
    for (let k = 1; k <= n; k += 1) {
      const t = k / n, u = 1 - t;
      out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
    }
    return out;
  };
  // 꼬리 두 변은 같은 쪽으로 휘어 한 번에 그은 것처럼 보이게 한다.
  const perp = (a, b, k) => {
    const m = mid(a, b), dx = b[0] - a[0], dy = b[1] - a[1];
    return [m[0] - dy * k, m[1] + dx * k];
  };
  raw.push(...quad(E, perp(E, tip, bend), tip, 30));
  raw.push(...quad(tip, perp(tip, S, bend), S, 30));
  const { pts: P } = resample([...raw, raw[0]], step);
  P.pop();
  const N = normals(P, true);
  const outer = [], inner = [];
  P.forEach((p, i) => {
    const ang = Math.atan2(p[1] - cy, p[0] - cx);
    const dt = Math.hypot(p[0] - tip[0], p[1] - tip[1]);
    const nearTip = Math.min(1, dt / 60);
    const width = w * (0.62 + 0.55 * Math.max(0, Math.cos(ang - heavy))) * (0.45 + 0.55 * nearTip);
    outer.push([p[0] + N[i][0] * width / 2, p[1] + N[i][1] * width / 2]);
    inner.push([p[0] - N[i][0] * width / 2, p[1] - N[i][1] * width / 2]);
  });
  return { fill: smoothClosed(P), outline: smoothClosed(outer) + smoothClosed(inner.reverse()) };
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 집중선: 바깥에서 안쪽 빈 원을 향해 가늘어지는 쐐기. 각도·안쪽 반지름·굵기를 시드로 흩는다. */
export function focusLines({ cx, cy, count = 60, r0 = 300, r1 = 1300, seed = 7, wide = 16 }) {
  const rnd = mulberry(seed);
  let d = "";
  for (let k = 0; k < count; k += 1) {
    const a = (Math.PI * 2 * (k + (rnd() - 0.5) * 0.7)) / count;
    const rin = r0 * (0.85 + rnd() * 0.45);
    const half = (wide * (0.35 + rnd() * 0.9)) / r1;
    const tipP = [cx + Math.cos(a) * rin, cy + Math.sin(a) * rin];
    const o1 = [cx + Math.cos(a - half) * r1, cy + Math.sin(a - half) * r1];
    const o2 = [cx + Math.cos(a + half) * r1, cy + Math.sin(a + half) * r1];
    // 상대 좌표(l)로 적어 바이트를 줄인다.
    const r = (p) => [Math.round(p[0]), Math.round(p[1])];
    const t0 = r(tipP), a1 = r(o1), a2 = r(o2);
    d += `M${t0[0]} ${t0[1]}l${a1[0] - t0[0]} ${a1[1] - t0[1]} ${a2[0] - a1[0]} ${a2[1] - a1[1]}z`;
  }
  return d;
}

export const fmt = f;
export const P = pt;

/** 두 직선(점+방향)의 교점. */
export function intersect(p, dp, q, dq) {
  const den = dp[0] * dq[1] - dp[1] * dq[0];
  const t = ((q[0] - p[0]) * dq[1] - (q[1] - p[1]) * dq[0]) / den;
  return [p[0] + dp[0] * t, p[1] + dp[1] * t];
}
