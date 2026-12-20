import { MathUtils, Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";

type FingerPoint = { readonly vertex: number; readonly digit: number };
type PhoneContact = {
  readonly vertices: readonly FingerPoint[];
  readonly sign: number;
  readonly edges: Uint32Array;
  readonly points: Float64Array;
  readonly center: Vector3;
  readonly scale: number;
  readonly surfaceOnly?: boolean;
  readonly regrip?: {
    readonly surface: number[];
    readonly base: number[];
    readonly tilt: readonly [number, number, number];
    readonly gap: number;
  };
};

const maxShift = 0.004;
const depthLimit = 0.0018;
const fingerGap = (gaps: number[]) => Math.max(...gaps.slice(1));

/** 엄지와 검지 사이의 얇은 면은 두 끝점이 모두 밖에 있어도 기기를 관통할 수 있다. */
export function collectStageHandEdges(geometry: BufferGeometry, vertices: readonly FingerPoint[]) {
  const ids = new Int32Array(geometry.getAttribute("position").count).fill(-1);
  vertices.forEach(({ vertex }, i) => { ids[vertex] = 3 * i; });
  const { index } = geometry;
  const pairs: number[] = [];
  for (let i = 0; i < (index?.count ?? ids.length); i += 3) {
    const a = ids[index ? index.getX(i) : i], b = ids[index ? index.getX(i + 1) : i + 1];
    const c = ids[index ? index.getX(i + 2) : i + 2];
    if (a >= 0 && b >= 0 && c >= 0) pairs.push(a, b, b, c, c, a);
  }
  return Uint32Array.from(pairs);
}

/** 손 표면의 각 변과 휴대폰의 앞뒤 단면 사이에서 양쪽 가장자리가 들어갈 수 있는 폭을 구한다. */
function phoneInterval(edges: Float64Array, length: number, scale: number, z: number) {
  // 원본의 앞유리와 기존 두께 기준의 뒷면을 함께 보호한다. 목표 2mm에서 0.2mm의 여유를 둔다.
  const half = 0.03618 * scale - depthLimit;
  const back = z - 0.0036 * scale + depthLimit, front = z + 0.00378 * scale - depthLimit;
  let right = Math.sqrt(Math.max(0, maxShift ** 2 - z * z)), left = -right;
  for (let i = 0; i < length; i += 4) {
    const z0 = edges[i], z1 = edges[i + 1];
    if (z0 >= front || z1 <= back) continue;
    const x = edges[i + 2], slope = edges[i + 3];
    const a = z0 < back ? x + (back - z0) * slope : x;
    const b = x + ((z1 < front ? z1 : front) - z0) * slope;
    // 뒤에서 앞으로 넘어가는 피부가 기기를 가르면 이동으로는 그 각도를 쓸 수 없다.
    if (a <= 0 && b <= 0) left = Math.max(left, (a > b ? a : b) + half);
    else right = Math.min(right, (a < b ? a : b) - half);
    if (left > right) return null;
  }
  return [left, right];
}

/** 유리와 테두리가 만나는 둥근 모서리에서는 평면까지의 거리보다 실제 틈이 더 크다. */
function phoneGaps(points: Float64Array, length: number, scale: number, u: number, w: number, gaps: number[], base: number[]) {
  gaps.fill(Infinity);
  base.fill(Infinity);
  // 원본 단면의 상하 모서리는 반경 약 12.5mm, 화면과 옆면의 경계는 약 1.1mm다.
  const endRadius = 0.0125 * scale, corner = 0.0011 * scale;
  const width = 0.03618 * scale, back = 0.00302 * scale, front = 0.00378 * scale;
  for (let i = 0; i < length; i += 4) {
    const digit = points[i], d = points[i + 1] - u, x = d < 0 ? -d : d, z = points[i + 2] - w;
    const end = points[i + 3], edge = x - width;
    const dx = edge > -endRadius && end > -endRadius
      ? Math.sqrt((edge + endRadius) ** 2 + (end + endRadius) ** 2) - endRadius : edge > end ? edge : end;
    const dz = z - front > -z - back ? z - front : -z - back;
    if (dx < gaps[digit] && dz < gaps[digit]) {
      const gap = dx > -corner && dz > -corner
        ? Math.sqrt((dx + corner) ** 2 + (dz + corner) ** 2) - corner : dx > dz ? dx : dz;
      if (gap < gaps[digit]) gaps[digit] = gap;
    }
    const side = x - 0.036 * scale, face = (z < 0 ? -z : z) - 0.0036 * scale;
    if (side < base[digit] && face < base[digit]) base[digit] = side > face ? side : face;
  }
}

/** 손 모양을 유지하면서 손가락과 손바닥이 모두 닿는 각도만 고른다. 좌우 모두 손목에서 중지 쪽을 +x로 쓴다. */
export function fitStagePhoneContact({ vertices, sign, edges: indices, points, center, scale, regrip, surfaceOnly }: PhoneContact) {
  if (!indices.length || points.length !== vertices.length * 3 || !(scale >= 0.72 && scale <= 1.35)) return null;
  const skin = points.slice();
  const projected = new Float64Array(skin.length), near = new Float64Array(vertices.length * 4);
  const active: number[] = [], edges: number[] = [], flags = new Uint8Array(skin.length);
  const outside = 15, included = 16;
  const width = 0.03618 * scale + maxShift - depthLimit, depth = 0.00378 * scale + maxShift - depthLimit;
  // 10도 이내에서 한 점이 움직이는 최대 거리는 회전 중심까지 거리의 2sin(5°)다.
  for (let i = 0; i < skin.length; i += 3) {
    const x = skin[i] - center.x, y = skin[i + 1] - center.y, z = skin[i + 2] - center.z;
    skin[i] = x;
    skin[i + 1] = y;
    skin[i + 2] = z;
    const margin = Math.sqrt(x * x + y * y + z * z) * 0.175, a = width + margin, b = depth + margin;
    // 아래 네 비트는 기기 단면 바깥의 방향이다. 양 끝점에 같은 비트가 켜진 변은 모든 각도에서 멀다.
    flags[i] = (x < -a ? 1 : x > a ? 2 : 0) | (z < -b ? 4 : z > b ? 8 : 0);
    if (Math.abs(x) <= a + 0.012 && Math.abs(z) <= b + 0.012) { active.push(i); flags[i] |= included; }
  }
  for (let i = 0; i < indices.length; i += 2) {
    const a = indices[i], b = indices[i + 1];
    if (flags[a] & flags[b] & outside) continue;
    if (!(flags[a] & included)) { active.push(a); flags[a] |= included; }
    if (!(flags[b] & included)) { active.push(b); flags[b] |= included; }
    edges.push(a, b);
  }
  const clipped = new Float64Array(edges.length * 2);
  const p = new Vector3(), turn = new Quaternion(), spin = new Matrix4();
  // 손바닥, 엄지, 검지, 중지, 약지, 새끼손가락 순서다.
  const gaps = new Array<number>(6), base = new Array<number>(6);
  const xmin = new Float64Array(6), xmax = new Float64Array(6), zmin = new Float64Array(6), zmax = new Float64Array(6);
  function projectHand(limit?: number) {
    xmin.fill(Infinity);
    xmax.fill(-Infinity);
    zmin.fill(Infinity);
    zmax.fill(-Infinity);
    let count = 0;
    const m = spin.makeRotationFromQuaternion(turn).elements;
    for (const i of active) {
      const x = skin[i], y = skin[i + 1], z = skin[i + 2];
      const u = x * m[0] + y * m[4] + z * m[8], v = x * m[1] + y * m[5] + z * m[9], w = x * m[2] + y * m[6] + z * m[10];
      projected[i] = u;
      projected[i + 2] = w;
      const end = Math.max(-v - 0.058 * scale, v - 0.097 * scale);
      if (end > 0 || Math.abs(u) > width + 0.012 || Math.abs(w) > depth + 0.012) continue;
      const digit = vertices[i / 3].digit + 1;
      if (limit !== undefined) {
        // 실물 단면을 만족한 점은 사각 단면에서도 허용 간격에 배율당 0.18mm를 더한 거리 안에 있다.
        // 이 범위에서 더 멀리 있는 점은 두 기준 모두에서 최솟값을 바꾸지 못한다.
        const gap = digit === 0 ? 0.0035 : digit === 1 ? Math.min(0.0035, limit) : limit;
        const margin = gap + 1e-10;
        const half = 0.03618 * scale + margin, front = 0.00378 * scale + margin;
        if (Math.abs(u) > half + maxShift || Math.abs(w) > front + maxShift) continue;
        // 손가락별 접촉 가능 범위를 넉넉한 직사각형으로 감싼다.
        xmin[digit] = Math.min(xmin[digit], u - half);
        xmax[digit] = Math.max(xmax[digit], u + half);
        zmin[digit] = Math.min(zmin[digit], w - front);
        zmax[digit] = Math.max(zmax[digit], w + 0.00302 * scale + margin);
      }
      near[count++] = digit;
      near[count++] = u;
      near[count++] = w;
      near[count++] = end;
    }
    return count;
  }
  const original = projectHand();
  phoneGaps(near, original, scale, 0, 0, gaps, base);
  if (!gaps.every(Number.isFinite)) return null;
  // 실물과 근사식의 작은 차이를 감안해 다섯 손가락 중 가장 먼 곳도 지금보다 0.16mm 이상 가까워야 한다.
  const surfaceGaps = regrip?.surface ?? gaps, baseGaps = regrip?.base ?? base;
  // 손 모양까지 바꾸면 다섯 손가락 모두 더 가깝게 닿아야 한다.
  const limit = Math.min(fingerGap(surfaceGaps) - 0.00016, regrip?.gap ?? 0.00475), nominal = fingerGap(baseGaps);
  // 면만 닿았다면 모서리 근사 오차보다 넉넉하게 0.65mm 이상 개선되어야 기기를 움직인다.
  const allowed = Math.max(Math.min(...surfaceGaps) + (surfaceOnly ? 0.00065 : 0.00035), -depthLimit - 1e-8);
  const allowedBase = Math.max(Math.min(...baseGaps) + 0.00025, -depthLimit - 1e-8);
  let best = -Infinity;
  const shift = new Vector3(), rotation = new Quaternion();
  let bestDepth = 0;
  function consider(x: number, y: number, z: number, fixedDepth?: number) {
    // 얕게 걸린 면만 보정할 때는 손목에서 휴대폰까지의 거리를 손과 기기의 두 가로축에서 고정한다.
    let anchor = 0;
    for (let pass = 0; ; pass++) {
      const angle = Math.hypot(x, y, z);
      if (angle > 10) return;
      turn.setFromAxisAngle(p.set(x, y, z).normalize(), MathUtils.degToRad(angle));
      if (!surfaceOnly) break;
      const m = spin.makeRotationFromQuaternion(turn).elements;
      // 기기를 돌리며 달라진 가로축 투영량을 상쇄하고, 바닥 중심이 중지 쪽으로 밀린 만큼 기울기를 보정한다.
      anchor = center.x - p.copy(center).applyQuaternion(turn).x;
      const height = 0.058 * scale;
      const error = anchor * m[0] - height * m[1] + (fixedDepth ?? 0) * m[2];
      if (Math.abs(error) < 1e-9) break;
      if (pass >= 8) return;
      z += MathUtils.radToDeg(error / height);
    }
    const count = projectHand(limit);
    // 한 손가락이라도 닿지 못할 위치는 제외한다. 점수에 쓰는 검사 위치를 새 경계로 옮기지는 않는다.
    const minX = Math.max(...xmin), maxX = Math.min(...xmax), minZ = Math.max(...zmin), maxZ = Math.min(...zmax);
    if (minX > maxX || minZ > maxZ) return;
    if (surfaceOnly && (anchor < minX || anchor > maxX)) return;
    let size = 0;
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i], b = edges[i + 1];
      const x0 = projected[a], x1 = projected[b], z0 = projected[a + 2], z1 = projected[b + 2];
      if (x0 > width && x1 > width || x0 < -width && x1 < -width
        || z0 > depth && z1 > depth || z0 < -depth && z1 < -depth) continue;
      clipped[size++] = z0 < z1 ? z0 : z1;
      clipped[size++] = z0 < z1 ? z1 : z0;
      if (z0 === z1) {
        // 단면에 평행한 변은 중심선에 가장 가까운 지점을 쓴다.
        clipped[size++] = x0 * x1 < 0 ? 0 : Math.abs(x0) < Math.abs(x1) ? x0 : x1;
        clipped[size++] = 0;
      } else {
        clipped[size++] = z0 < z1 ? x0 : x1;
        clipped[size++] = (x1 - x0) / (z1 - z0);
      }
    }
    for (let i = -16; i <= 16; i++) {
      const w = i * maxShift / 16;
      if (w < minZ || w > maxZ || fixedDepth !== undefined && fixedDepth !== w) continue;
      const range = phoneInterval(clipped, size, scale, w);
      if (!range) continue;
      const [left, right] = range;
      const offsets = surfaceOnly ? [anchor]
        : [left, right, (left + right) / 2, MathUtils.clamp(0, left, right)];
      for (const u of offsets) {
        if (u < left || u > right || u < minX || u > maxX) continue;
        phoneGaps(near, count, scale, u, w, gaps, base);
        if (gaps[0] > 0.0035 || gaps[1] > 0.0035) continue;
        const widest = fingerGap(gaps);
        if (widest > limit || fingerGap(base) > nominal) continue;
        const closest = Math.min(...gaps);
        if (closest > (surfaceOnly ? -0.0003 : -0.00006) || closest < allowed || Math.min(...base) < allowedBase
          || gaps.slice(1).filter(gap => gap < 0.0015).length < 2) continue;
        const score = 0.8 * closest + 0.4 * Math.min(...base) - 0.36 * widest - 0.06 * gaps[0]
          - 0.04 * Math.hypot(u, w);
        if (score <= best) continue;
        best = score;
        bestDepth = w;
        const inverse = turn.clone().invert();
        shift.set(u, 0, w).applyQuaternion(inverse);
        // 오른손은 손가락 방향과 휴대폰의 로컬 x축이 반대다.
        rotation.set(inverse.x, inverse.y * sign, inverse.z * sign, inverse.w);
      }
    }
  }
  // 먼저 맞는 깊이를 찾고, 그 깊이에서 받치는 지점을 다시 맞춘 뒤 접촉을 확인한다.
  if (surfaceOnly) {
    const tilts = [[-3, -1], [-1, -2], [0, -4], [-6, 0], [-5, 1], [0, -1], [0, -3], [-2, -1], [2, -4], [-6, 1]];
    for (const [x, y] of tilts) {
      consider(x, y, 0);
      if (best === -Infinity) continue;
      if (y !== 0 && bestDepth !== 0) {
        best = -Infinity;
        consider(x, y, 0, bestDepth);
      }
      if (best > -Infinity) return { shift, rotation };
    }
    return null;
  }
  // 손가락을 움직여 다시 쥘 때는 눌린 마디에 맞춰 한 방향만 확인한다.
  if (regrip) {
    consider(...regrip.tilt);
    return best > -Infinity ? { shift, rotation } : null;
  }
  // 먼저 엄지 쪽으로 기울이고 기기의 대각선도 시험한다. 적합한 첫 각도에서 더 돌리지 않는다.
  for (const y of [-4, -2, 0, -6]) {
    consider(0, y, 0);
    if (best === -Infinity && (y === -4 || y === -6)) consider(0, y, 8);
    for (const x of [-2, 2, -4, 4, -6, 6]) {
      if (best === -Infinity && Math.hypot(x, y) <= 6.5) consider(x, y, 0);
    }
    if (best === -Infinity && (y === -4 || y === -6)) consider(0, y, -8);
    if (best > -Infinity) break;
  }
  // 틈이 좁을 때는 손목 축을 따라 조금 더 기울이거나 대각선으로 돌려 엄지 뿌리와 검지 끝을 함께 피한다.
  if (best === -Infinity) consider(-3, -4, 0);
  if (best === -Infinity) consider(-4, 0, 4);
  if (best === -Infinity) consider(-9, 3, 0);
  if (best === -Infinity) consider(-9, 3, 1);
  return best > -Infinity ? { shift, rotation } : null;
}

/** 손 삼각형의 변이 휴대폰 중앙부 안쪽 2mm를 넘는지 확인한다. */
export function crossesStagePhoneFace({ edges, points, center, scale }: PhoneContact) {
  // 0.05mm 여유를 두고 윗면과 아랫면의 둥근 모서리는 제외한다.
  const inset = 0.00205, half = 0.036 * scale - inset;
  const back = center.z - 0.003 * scale + inset, front = center.z + 0.00375 * scale - inset;
  const low = center.y - 0.048 * scale, high = center.y + 0.087 * scale;
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i], b = edges[i + 1], za = points[a + 2], zb = points[b + 2];
    if (za <= back && zb <= back || za >= front && zb >= front) continue;
    const t = za < back ? (back - za) / (zb - za) : za > front ? (front - za) / (zb - za) : 0;
    const height = points[a + 1] + (points[b + 1] - points[a + 1]) * t;
    const x = points[a] + (points[b] - points[a]) * t;
    if (height > low && height < high && Math.abs(x - center.x) < half) return true;
  }
  return false;
}
