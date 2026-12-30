/** glTF는 회전을 [x, y, z, w] 순서로 저장한다. */
export type VrmaRotation = readonly [number, number, number, number];

export interface VrmaRotationTrack {
  readonly times: Float32Array;
  readonly interpolation: "LINEAR" | "STEP" | "CUBICSPLINE";
  readonly row: (index: number) => VrmaRotation;
}

export const REST_ROTATION: VrmaRotation = [0, 0, 0, 1];

export function unitRotation([x, y, z, w]: VrmaRotation): VrmaRotation {
  const length = Math.hypot(x, y, z, w);
  if (!Number.isFinite(length) || length < 1e-6) throw new RangeError("유효하지 않은 VRMA 관절 회전");
  return [x / length, y / length, z / length, w / length];
}

export function multiplyRotation([x, y, z, w]: VrmaRotation, [a, b, c, d]: VrmaRotation): VrmaRotation {
  return [
    w * a + x * d + y * c - z * b,
    w * b - x * c + y * d + z * a,
    w * c + x * b - y * a + z * d,
    w * d - x * a - y * b - z * c,
  ];
}

/** three-vrm의 VRMHumanoidRig.update가 정규화된 회전을 원본 뼈에 입히는 식의 역변환.
 * 부모는 재생 중의 값이 아닌 기본 자세의 월드 회전을 쓴다. */
export function rigRotation(parentRest: VrmaRotation, local: VrmaRotation, worldRest: VrmaRotation): VrmaRotation {
  const [x, y, z, w] = worldRest;
  return unitRotation(multiplyRotation(multiplyRotation(parentRest, local), [-x, -y, -z, w]));
}

function slerp(left: VrmaRotation, right: VrmaRotation, t: number): VrmaRotation {
  const a = unitRotation(left);
  const b = unitRotation(right);
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  // q와 -q는 같은 방향이다. 가까운 호를 고르고 사실상 같은 두 키는 선형 혼합한다.
  const angle = Math.acos(Math.min(1, Math.abs(dot)));
  const sine = Math.sin(angle);
  const u = sine < 1e-6 ? 1 - t : Math.sin((1 - t) * angle) / sine;
  const v = (dot < 0 ? -1 : 1) * (sine < 1e-6 ? t : Math.sin(t * angle) / sine);
  return unitRotation([
    u * a[0] + v * b[0], u * a[1] + v * b[1],
    u * a[2] + v * b[2], u * a[3] + v * b[3],
  ]);
}

/** glTF 2.0 부록 C. 각 키는 들어오는 접선·회전값·나가는 접선 순이며 접선 단위는 초당 변화량이다. */
function cubic(track: VrmaRotationTrack, index: number, t: number, seconds: number): VrmaRotation {
  const offset = index * 3;
  const a = track.row(offset + 1);
  const outSlope = track.row(offset + 2);
  const inSlope = track.row(offset + 3);
  const b = track.row(offset + 4);
  const square = t * t;
  const cube = square * t;
  const component = (axis: number) =>
    (2 * cube - 3 * square + 1) * a[axis] + seconds * (cube - 2 * square + t) * outSlope[axis]
    + (3 * square - 2 * cube) * b[axis] + seconds * (cube - square) * inSlope[axis];
  const q: VrmaRotation = [component(0), component(1), component(2), component(3)];
  // 서로 반대 부호인 키가 정확히 상쇄되면 정규화할 수 없으므로 같은 구간의 짧은 호를 쓴다.
  return Math.hypot(...q) < 1e-6 ? slerp(a, b, t) : unitRotation(q);
}

/** 관절마다 시간이 다르다. 키 사이를 이진 탐색하고 앞뒤 여백은 해당 끝 자세로 채운다. */
export function sampleRotation(track: VrmaRotationTrack, seconds: number): VrmaRotation {
  const { times, interpolation, row } = track;
  let low = 0;
  let high = times.length - 1;
  const value = (index: number) => row(interpolation === "CUBICSPLINE" ? index * 3 + 1 : index);
  if (seconds <= times[low]) return value(low);
  if (seconds >= times[high]) return value(high);
  while (high - low > 1) {
    const mid = (low + high) >>> 1;
    if (seconds < times[mid]) high = mid;
    else low = mid;
  }
  if (interpolation === "STEP" || seconds === times[low]) return value(low);
  const interval = times[high] - times[low];
  const t = (seconds - times[low]) / interval;
  return interpolation === "CUBICSPLINE"
    ? cubic(track, low, t, interval)
    : slerp(value(low), value(high), t);
}
