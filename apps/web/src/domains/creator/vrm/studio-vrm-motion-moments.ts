import { STUDIO_HUMANOID_BONE_TOPOLOGY } from "./humanoid-bones";
import type { StudioVrmaMotionClip } from "./studio-vrm-vrma-drop-import";
import { sampleRotation, unitRotation, type VrmaRotation } from "./studio-vrm-vrma-rotation";

type Pose = ReturnType<StudioVrmaMotionClip["sample"]>;
const MAX_SAMPLES = 96;
const DEGREE = Math.PI / 180;
const MIN_CHANGE = 1 - Math.cos(4 * DEGREE); // 회전각 8도의 반각
const POSE_BONES = STUDIO_HUMANOID_BONE_TOPOLOGY.filter(bone => bone.region !== "face");
const STEADY_BONES = POSE_BONES.filter(({ region }) => region !== "hand" && region !== "finger" && region !== "foot");

function valid(q?: VrmaRotation): q is VrmaRotation {
  if (!q || q.length !== 4 || !q.every(Number.isFinite)) return false;
  const magnitude = Math.hypot(...q);
  return Number.isFinite(magnitude) && magnitude >= 1e-6;
}

function similarity(a: VrmaRotation, b: VrmaRotation) {
  // q와 -q는 같은 자세다. 반구 경계를 넘는 동작을 한 바퀴 돈 것으로 세지 않는다.
  return Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
}

function nearestKey(times: readonly number[], time: number) {
  let left = 0, right = times.length - 1;
  while (right - left > 1) {
    const mid = Math.floor((left + right) / 2);
    if (times[mid] < time) left = mid;
    else right = mid;
  }
  return time - times[left] <= times[right] - time ? left : right;
}

function probeIndices({ times, duration }: StudioVrmaMotionClip) {
  if (times.length <= MAX_SAMPLES) return Array.from({ length: times.length }, (_, i) => i);
  // 본마다 키 간격이 다른 파일에서 긴 구간과 짧고 촘촘한 동작을 모두 살핀다.
  const indices = new Set<number>();
  for (let i = 0; i < MAX_SAMPLES / 2; i++) {
    const t = i / (MAX_SAMPLES / 2 - 1);
    indices.add(Math.round(t * (times.length - 1)));
    indices.add(nearestKey(times, t * duration));
  }
  return [...indices].sort((a, b) => a - b);
}

function difference(a: Pose, b: Pose) {
  let largest = 0, total = 0;
  for (const { name, region } of POSE_BONES) {
    const left = a.get(name), right = b.get(name);
    if (!left || !right) continue;
    // 작은 마디 30개의 떨림이 팔 하나를 크게 뻗는 동작보다 두드러지지 않게 한다.
    const weight = region === "finger" ? 0.12 : region === "hand" || region === "foot" ? 0.6 : 1;
    const change = (1 - similarity(left, right)) * weight;
    largest = Math.max(largest, change);
    total += change;
  }
  return largest + 0.08 * total;
}

/** 처음 보이는 자세를 기준으로, 이미 고른 자세와 충분히 다른 실제 키를 최대 세 개 추천한다. */
export function suggestStudioVrmMotionMoments(clip: StudioVrmaMotionClip): readonly number[] {
  const { times, duration } = clip;
  if (times.length < 2 || !Number.isFinite(duration) || duration <= 0 || times[0] !== 0) return [];
  const frames = [];
  let previous = -1;
  for (const index of probeIndices(clip)) {
    const time = times[index];
    if (!Number.isFinite(time) || time <= previous || time > duration) return [];
    previous = time;
    const raw = clip.sample(time);
    const pose: Pose = new Map();
    for (const { name } of POSE_BONES) {
      const q = raw.get(name);
      if (valid(q)) pose.set(name, unitRotation(q));
    }
    frames.push({ index, time, pose, distance: Infinity });
  }
  const spacing = Math.max(duration / 12, Math.min(0.25, duration / 4));
  const result: number[] = [];
  let reference = frames[0];
  let threshold = MIN_CHANGE;
  while (result.length < 3) {
    let best: typeof reference | undefined;
    for (const frame of frames) {
      if (result.length && Math.abs(frame.time - reference.time) < spacing * (1 - 1e-9)) frame.distance = 0;
      frame.distance = Math.min(frame.distance, difference(frame.pose, reference.pose));
      if (frame.distance > threshold && (!best || frame.distance > best.distance)) best = frame;
    }
    if (!best) break;
    // 큰 동작 옆의 미세한 변형으로 남은 추천 칸을 채우지 않는다.
    if (!result.length) threshold = Math.max(threshold, best.distance * 0.02);
    result.push(best.index);
    reference = best;
  }
  return result.sort((a, b) => a - b);
}

const endpoints = new Float32Array([0, 1]);
function blend(a: VrmaRotation, b: VrmaRotation, fraction: number) {
  return sampleRotation({ times: endpoints, interpolation: "LINEAR", row: i => i === 0 ? a : b }, fraction);
}

function turnsBack(a: VrmaRotation, b: VrmaRotation, c: VrmaRotation) {
  const inAngle = 2 * Math.acos(similarity(a, b)), outAngle = 2 * Math.acos(similarity(b, c));
  const smaller = Math.min(inAngle, outAngle);
  if (smaller < 0.1 * DEGREE || Math.max(inAngle, outAngle) > 7 * DEGREE) return false;
  return 2 * Math.acos(similarity(a, c)) < smaller * 0.6;
}

function movingBetween(a: VrmaRotation, b: VrmaRotation, at?: VrmaRotation) {
  if (!valid(at)) return false;
  const q = unitRotation(at);
  return similarity(a, q) < 1 - 1e-9 && similarity(b, q) < 1 - 1e-9;
}

/** 미리보기와 적용에서 공용으로 호출한다. 선택한 키의 사본만 바꾸며 원본 트랙과 시간축은 보존한다. */
export function sampleStudioVrmMotionPose(
  clip: StudioVrmaMotionClip, index: number, steady = false,
): Pose {
  const output: Pose = new Map();
  const { times } = clip;
  if (!Number.isInteger(index) || index < 0 || index >= times.length) return output;
  const time = times[index];
  if (!Number.isFinite(time) || time < 0 || time > clip.duration) return output;
  const selected = clip.sample(time);
  for (const { name } of STUDIO_HUMANOID_BONE_TOPOLOGY) {
    const q = selected.get(name);
    if (valid(q)) output.set(name, [...q]);
  }
  if (!steady || !index || index === times.length - 1) return output;
  const start = times[index - 1], end = times[index + 1];
  const shorter = Math.min(time - start, end - time), longer = Math.max(time - start, end - time);
  // 성긴 연기 키, 중복에 가까운 시각, 긴 공백에서는 어느 순간이 떨림인지 단정하지 않는다.
  if (!(shorter >= 1 / 240 && longer <= 1 / 12 && longer <= shorter * 2.5)) return output;
  const before = clip.sample(start), after = clip.sample(end);
  let earlier: Pose | undefined, later: Pose | undefined;
  for (const { name } of STEADY_BONES) {
    const a = before.get(name), b = output.get(name), c = after.get(name);
    if (!valid(a) || !b || !valid(c)) continue;
    const first = unitRotation(a), current = unitRotation(b), last = unitRotation(c);
    if (!turnsBack(first, current, last)) continue;
    // 양쪽 구간이 실제로 이어질 때만 보정한다. 한 키짜리 STEP 동작도 그대로 둔다.
    earlier ??= clip.sample((start + time) / 2);
    later ??= clip.sample((time + end) / 2);
    if (!movingBetween(first, current, earlier.get(name)) || !movingBetween(current, last, later.get(name))) continue;
    const expected = blend(first, last, (time - start) / (end - start));
    output.set(name, blend(current, expected, 0.5));
  }
  return output;
}
