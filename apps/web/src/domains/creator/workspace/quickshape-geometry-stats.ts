/**
 * Studio QuickShape 기하 통계·리샘플·코너 검출·교차 검사 순수 헬퍼.
 */

export const QUICKSHAPE_MIN_SIZE_PX = 8; // 분류 시도 최소 바운딩박스 대각선(우발적 탭 방지)
export const QUICKSHAPE_ELLIPSE_RADIAL_CV_MAX = 0.16;
export const QUICKSHAPE_ELLIPSE_RADIAL_CV_MAX_RELAXED = 0.24; // release / 불완전 원호
export const QUICKSHAPE_ELLIPSE_MIN_ANGULAR_SPAN_DEG = 240; // 불완전 원도 이 각도 이상이면 후보
export const QUICKSHAPE_ELLIPSE_MAX_ASPECT = 3.2; // 장단축 비가 이보다 크면 원형 후보에서 제외(납작 선 방지)

export type Pt = { x: number; y: number };

export type QuickShapeBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

/** 소수 둘째 자리 반올림 — 지오메트리 출력을 결정적·직렬화 친화적으로 유지(studio-stroke-shapes 관례와 동일). */
export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** [min,max] 정수 클램프(반올림). */
export function clampInt(raw: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(raw)));
}

/** points 평탄 배열 전체의 바운딩 박스(모든 좌표쌍 순회). */
export function boundsOfPoints(points: readonly number[]): QuickShapeBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i]!;
    const y = points[i + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** points 평탄 배열 → {x,y} 정점 목록. */
export function toVertices(points: readonly number[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    out.push({ x: points[i]!, y: points[i + 1]! });
  }
  return out;
}

/**
 * vertices 를 "닫힌" 폴리곤(마지막 정점→첫 정점 가상 변 포함)으로 보고 호길이 기준 균등
 * count개 점으로 리샘플한다. 느리고 신중하게 그린 원(원본 점 수백 개)도 이후 코너 검출은
 * 항상 고정된 count 크기에서만 동작하도록 만들어 입력 크기에 비례하지 않는 비용을 보장한다.
 */
export function resampleClosedLoop(vertices: readonly Pt[], count: number): Pt[] {
  const n = vertices.length;
  if (n === 0) return [];
  if (n === 1) return Array.from({ length: count }, () => ({ ...vertices[0]! }));

  const edgeLengths: number[] = new Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = vertices[i]!;
    const b = vertices[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    edgeLengths[i] = len;
    total += len;
  }
  if (total < 1e-6) return Array.from({ length: count }, () => ({ ...vertices[0]! }));

  const out: Pt[] = [];
  let edgeIndex = 0;
  let edgeStart = 0; // 현재 변 시작점까지의 누적 호길이
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (edgeIndex < n - 1 && edgeStart + edgeLengths[edgeIndex]! < target) {
      edgeStart += edgeLengths[edgeIndex]!;
      edgeIndex++;
    }
    const a = vertices[edgeIndex]!;
    const b = vertices[(edgeIndex + 1) % n]!;
    const edgeLen = edgeLengths[edgeIndex]!;
    const t = edgeLen > 1e-9 ? (target - edgeStart) / edgeLen : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** 세 점 a→b→c 사이의 꺾임각(도, 0..180) — 한쪽 벡터가 거의 0길이면 0(판단 불가는 코너 아님으로). */
function turningAngleDeg(a: Pt, b: Pt, c: Pt): number {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  if (Math.hypot(v1x, v1y) < 1e-6 || Math.hypot(v2x, v2y) < 1e-6) return 0;
  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  return Math.abs(Math.atan2(cross, dot)) * (180 / Math.PI);
}

/**
 * 리샘플된 닫힌 루프에서 "코너"로 볼 인덱스 목록을 뽑는다. 인접(원형) 후보를 하나의 코너로
 * 비최대억제(non-max suppression)한다 — 실제 코너 하나가 손떨림 때문에 문턱을 넘는 연속된 여러
 * 샘플로 번져 나오는 것을 하나로 합친다.
 */
export function detectCorners(loop: readonly Pt[], thresholdDeg: number): number[] {
  const n = loop.length;
  if (n < 6) return [];
  const window = Math.max(2, Math.round(n / 16));

  const angles: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = loop[(i - window + n) % n]!;
    const b = loop[i]!;
    const c = loop[(i + window) % n]!;
    angles[i] = turningAngleDeg(a, b, c);
  }

  const candidates: number[] = [];
  for (let i = 0; i < n; i++) {
    if (angles[i]! >= thresholdDeg) candidates.push(i);
  }
  if (candidates.length === 0) return [];

  // 오름차순 후보를 원형으로 인접 그룹핑(간격 ≤ mergeGap 면 같은 코너의 번짐으로 간주).
  const mergeGap = Math.max(1, Math.floor(window / 2) - 1);
  const groups: number[][] = [[candidates[0]!]];
  for (let k = 1; k < candidates.length; k++) {
    const idx = candidates[k]!;
    const currentGroup = groups[groups.length - 1]!;
    const prev = currentGroup[currentGroup.length - 1]!;
    if (idx - prev <= mergeGap) {
      currentGroup.push(idx);
    } else {
      groups.push([idx]);
    }
  }
  // 마지막 그룹과 첫 그룹이 루프 경계를 넘어 인접하면 하나로 합친다(원형 wraparound).
  if (groups.length > 1) {
    const first = groups[0]!;
    const last = groups[groups.length - 1]!;
    const wrapGap = first[0]! + n - last[last.length - 1]!;
    if (wrapGap <= mergeGap) {
      groups[0] = [...last, ...first];
      groups.pop();
    }
  }

  return groups.map((group) => {
    let best = group[0]!;
    let bestAngle = angles[best]!;
    for (const idx of group) {
      if (angles[idx]! > bestAngle) {
        bestAngle = angles[idx]!;
        best = idx;
      }
    }
    return best;
  });
}

/** 세 점의 방향(부호 있는 넓이) — 0=일직선, >0=반시계, <0=시계. */
function orientationSign(a: Pt, b: Pt, c: Pt): number {
  const val = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (Math.abs(val) < 1e-9) return 0;
  return val > 0 ? 1 : -1;
}

/** c 가 a-b 를 잇는(공선인) 선분 위에 있는지(bbox 포함 검사, 부동소수 여유 포함). */
function onSegment(a: Pt, b: Pt, c: Pt): boolean {
  return (
    Math.min(a.x, b.x) - 1e-9 <= c.x &&
    c.x <= Math.max(a.x, b.x) + 1e-9 &&
    Math.min(a.y, b.y) - 1e-9 <= c.y &&
    c.y <= Math.max(a.y, b.y) + 1e-9
  );
}

/** 두 선분 p1-p2 와 p3-p4 가 (끝점 포함) 서로 교차하는지 — 나비매듭(자기교차 사각형) 판정용. */
export function segmentsIntersect(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const o1 = orientationSign(p1, p2, p3);
  const o2 = orientationSign(p1, p2, p4);
  const o3 = orientationSign(p3, p4, p1);
  const o4 = orientationSign(p3, p4, p2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, p3)) return true;
  if (o2 === 0 && onSegment(p1, p2, p4)) return true;
  if (o3 === 0 && onSegment(p3, p4, p1)) return true;
  if (o4 === 0 && onSegment(p3, p4, p2)) return true;
  return false;
}

/**
 * 코너 인덱스들이 정말 "곧은 변"으로 이어지는지 검사 — 각 변(코너 i→i+1 사이의 루프 호)을 이루는
 * 리샘플 점들이 그 두 코너를 잇는 직선 현(chord)에서 얼마나 벗어나는지(최대 수직거리/현 길이)의
 * 최댓값.
 */
export function maxSideDeviationRatio(loop: readonly Pt[], cornerIndices: readonly number[]): number {
  const n = loop.length;
  const m = cornerIndices.length;
  let worst = 0;
  for (let s = 0; s < m; s++) {
    const ci = cornerIndices[s]!;
    const cj = cornerIndices[(s + 1) % m]!;
    const a = loop[ci]!;
    const b = loop[cj]!;
    const chordLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (chordLen < 1e-6) continue;
    const ux = (b.x - a.x) / chordLen;
    const uy = (b.y - a.y) / chordLen;
    const steps = (cj - ci + n) % n;
    let maxDev = 0;
    for (let k = 0; k <= steps; k++) {
      const p = loop[(ci + k) % n]!;
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const perp = Math.abs(-dy * ux + dx * uy);
      if (perp > maxDev) maxDev = perp;
    }
    const ratio = maxDev / chordLen;
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

/** 코너 인덱스들 사이 변 길이의 변동계수(표준편차/평균) — 작을수록 "정다각형에 가깝게 고름". */
export function sideLengthCV(loop: readonly Pt[], cornerIndices: readonly number[]): number {
  const n = cornerIndices.length;
  if (n < 3) return Number.POSITIVE_INFINITY;
  const lengths: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = loop[cornerIndices[i]!]!;
    const b = loop[cornerIndices[(i + 1) % n]!]!;
    lengths.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  const mean = lengths.reduce((s, v) => s + v, 0) / n;
  if (mean < 1e-6) return Number.POSITIVE_INFINITY;
  const variance = lengths.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  return Math.sqrt(variance) / mean;
}

/**
 * 원형 유사도 통계 — 중심 대비 반경 변동계수(CV), 각도 커버리지, bbox 장단축비.
 */
function ellipseShapeStats(vertices: readonly Pt[]): {
  radialCv: number;
  angularSpanDeg: number;
  aspect: number;
  meanR: number;
} {
  const n = vertices.length;
  if (n < 4) {
    return { radialCv: Number.POSITIVE_INFINITY, angularSpanDeg: 0, aspect: Number.POSITIVE_INFINITY, meanR: 0 };
  }
  let sx = 0;
  let sy = 0;
  for (const p of vertices) {
    sx += p.x;
    sy += p.y;
  }
  const cx = sx / n;
  const cy = sy / n;

  const radii: number[] = [];
  const angles: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of vertices) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    radii.push(Math.hypot(dx, dy));
    angles.push(Math.atan2(dy, dx));
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const meanR = radii.reduce((s, v) => s + v, 0) / n;
  const variance = radii.reduce((s, v) => s + (v - meanR) ** 2, 0) / n;
  const radialCv = meanR < 1e-6 ? Number.POSITIVE_INFINITY : Math.sqrt(variance) / meanR;

  const sorted = angles.slice().sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const gap = sorted[i + 1]! - sorted[i]!;
    if (gap > maxGap) maxGap = gap;
  }
  const wrapGap = sorted[0]! + Math.PI * 2 - sorted[sorted.length - 1]!;
  if (wrapGap > maxGap) maxGap = wrapGap;
  const angularSpanDeg = ((Math.PI * 2 - maxGap) * 180) / Math.PI;

  const w = Math.max(1e-6, maxX - minX);
  const h = Math.max(1e-6, maxY - minY);
  const aspect = Math.max(w, h) / Math.min(w, h);

  return { radialCv, angularSpanDeg, aspect, meanR };
}

/**
 * 타원/원 후보 여부. strict 는 live 홀드용, relaxed 는 펜을 바로 뗄 때·불완전 원호용.
 */
export function looksLikeEllipse(vertices: readonly Pt[], mode: "strict" | "relaxed"): boolean {
  const { radialCv, angularSpanDeg, aspect, meanR } = ellipseShapeStats(vertices);
  if (!(meanR >= QUICKSHAPE_MIN_SIZE_PX * 0.35)) return false;
  if (aspect > QUICKSHAPE_ELLIPSE_MAX_ASPECT) return false;
  const cvMax = mode === "strict" ? QUICKSHAPE_ELLIPSE_RADIAL_CV_MAX : QUICKSHAPE_ELLIPSE_RADIAL_CV_MAX_RELAXED;
  if (radialCv > cvMax) return false;
  const minSpan = mode === "strict" ? 200 : QUICKSHAPE_ELLIPSE_MIN_ANGULAR_SPAN_DEG;
  return angularSpanDeg >= minSpan;
}

export function bboxPoints(bbox: QuickShapeBounds): [number, number, number, number] {
  return [round2(bbox.minX), round2(bbox.minY), round2(bbox.maxX), round2(bbox.maxY)];
}
