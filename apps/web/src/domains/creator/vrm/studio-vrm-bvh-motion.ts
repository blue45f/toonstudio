import { Matrix4, Quaternion, Vector3 } from "three";

import type { StudioVrmaDropErrorId, StudioVrmaMotionClip, StudioVrmaMotionResult } from "./studio-vrm-vrma-drop-import";
import { sampleRotation, unitRotation, type VrmaRotation, type VrmaRotationTrack } from "./studio-vrm-vrma-rotation";

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_HEADER = 256 * 1024;
const MAX_NODES = 256;
const MAX_DEPTH = 48;
const MAX_FRAMES = 200_000;
const MAX_VALUES = 8 * 1024 * 1024;
const MAX_ROTATIONS = MAX_BYTES / 16;

class BvhError extends Error {
  constructor(readonly errorId: StudioVrmaDropErrorId) {
    super(errorId);
  }
}
function reject(id: StudioVrmaDropErrorId = "brokenMetadata"): never {
  throw new BvhError(id);
}

function scalar(text: string) {
  if (text.length > 32 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(text)) reject();
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= 1e6 ? value : reject();
}

// MakeHuman 기본 리그의 왼쪽 +X, 위 +Z, 정면 -Y를 VRM의 +X, +Y, +Z로 바꾼다.
const axes = new Map([
  ["Xrotation", new Vector3(1, 0, 0)],
  ["Yrotation", new Vector3(0, 0, -1)],
  ["Zrotation", new Vector3(0, 1, 0)],
]);
interface Bone {
  name: string;
  parent?: Bone;
  offset: Vector3;
  rest: Vector3;
  start: number;
  order: Vector3[];
  point: Vector3;
  world: Quaternion;
}

function hierarchy(text: string) {
  const tokens = /[{}]|[^\s{}]+/gu;
  const next = () => tokens.exec(text)?.[0] ?? reject("truncated");
  const expect = (value: string) => {
    if (next() !== value) reject();
  };
  function offset() {
    expect("OFFSET");
    const x = scalar(next()), y = scalar(next()), z = scalar(next());
    return new Vector3(x, z, -y);
  }
  const bones = new Map<string, Bone>();
  let width = 0;
  function readBone(parent?: Bone, depth = 0) {
    if (depth > MAX_DEPTH || bones.size >= MAX_NODES) reject();
    const name = next();
    if (!/^[\w.-]{1,64}$/u.test(name) || bones.has(name)) reject();
    expect("{");
    const shift = offset();
    expect("CHANNELS");
    const count = next();
    if (count === "6") {
      expect("Xposition");
      expect("Yposition");
      expect("Zposition");
      width += 3;
    } else if (count !== "3") reject();
    const order = Array.from({ length: 3 }, () => axes.get(next()) ?? reject());
    if (new Set(order).size !== 3) reject();
    const rest = parent ? parent.rest.clone().add(shift) : new Vector3();
    const bone: Bone = {
      name, parent, rest, offset: shift, start: width, order, point: new Vector3(), world: new Quaternion(),
    };
    width += 3;
    bones.set(name, bone);
    let token = next();
    if (token === "End") {
      expect("Site");
      expect("{");
      offset();
      expect("}");
      token = next();
    } else {
      if (token !== "JOINT") reject();
      while (token === "JOINT") {
        readBone(bone, depth + 1);
        token = next();
      }
    }
    if (token !== "}") reject();
  }
  if (next() !== "HIERARCHY" || next() !== "ROOT") reject("header");
  readBone();
  if (tokens.exec(text)) reject();
  return { bones, width };
}

interface Segment {
  from: Bone;
  to: Bone;
  axis: Vector3;
}
interface Target {
  name: string;
  source: Bone;
  parent?: Target;
  basis: Quaternion;
  world: Quaternion;
  segment?: Segment;
}

function direction(from: Vector3, to: Vector3) {
  const delta = to.clone().sub(from);
  if (!(delta.lengthSq() > 1e-12)) reject("noHumanoid");
  return delta.normalize();
}

/** 이름만 유사한 다른 BVH 리그에는 MakeHuman의 축과 분할 관절 규칙을 적용하지 않는다. */
function makeHumanTargets(bones: ReadonlyMap<string, Bone>) {
  const root = bones.get("root");
  if (!root || root.parent) reject("noHumanoid");
  function child(parent: Bone, name: string) {
    const bone = bones.get(name);
    // 일부 내보내기 도구는 연결이 끊긴 마디 앞에 같은 이름의 __ 보조 관절을 넣는다.
    if (!bone || (bone.parent !== parent
      && !(bone.parent?.name === "__" + name && bone.parent.parent === parent))) reject("noHumanoid");
    return bone;
  }
  const targets: Target[] = [];
  function add(name: string, source: Bone, parent?: Target, basis = new Quaternion(), segment?: Segment) {
    const target: Target = { name, source, parent, basis, segment, world: new Quaternion() };
    targets.push(target);
    return target;
  }
  function limb(name: string, parent: Target, from: Bone, twist: Bone, to: Bone, axis: Vector3) {
    const basis = new Quaternion().setFromUnitVectors(axis, direction(from.rest, to.rest));
    return add(name, twist, parent, basis, { from, to, axis });
  }
  const hips = add("hips", root);
  const spine = add("spine", child(child(root, "spine05"), "spine04"), hips);
  const chest = add("chest", child(child(spine.source, "spine03"), "spine02"), spine);
  const torso = add("upperChest", child(chest.source, "spine01"), chest);
  const neck = add("neck", child(child(child(torso.source, "neck01"), "neck02"), "neck03"), torso);
  const head = add("head", child(neck.source, "head"), neck);
  if (direction(root.rest, head.source.rest).y < 0.8) reject("noHumanoid");

  for (const side of ["left", "right"] as const) {
    const suffix = side === "left" ? ".L" : ".R";
    const sign = side === "left" ? 1 : -1;
    const outward = new Vector3(sign, 0, 0), down = new Vector3(0, -1, 0);
    const at = (base: Bone, name: string) => child(base, name + suffix);
    const shoulder = add(side + "Shoulder", at(at(torso.source, "clavicle"), "shoulder01"), torso);
    const arm = at(shoulder.source, "upperarm01"), upperTwist = at(arm, "upperarm02");
    const elbow = at(upperTwist, "lowerarm01"), lowerTwist = at(elbow, "lowerarm02");
    const wrist = at(lowerTwist, "wrist");
    if ((arm.rest.x - torso.source.rest.x) * sign <= 0) reject("noHumanoid");
    const upper = limb(side + "UpperArm", shoulder, arm, upperTwist, elbow, outward);
    const lower = limb(side + "LowerArm", upper, elbow, lowerTwist, wrist, outward);

    // 손바닥의 실제 평면으로 T자 기준축을 복원한다. 손가락의 회전도 이 축에서 읽는다.
    const fingers = ["Thumb", "Index", "Middle", "Ring", "Little"].map((digit, i) => {
      const base = i === 0 ? wrist : at(wrist, "metacarpal" + i);
      return { digit, first: at(base, "finger" + (i + 1) + "-1") };
    });
    const x = direction(wrist.rest, fingers[2].first.rest).multiplyScalar(sign);
    const y = direction(fingers[4].first.rest, fingers[1].first.rest).cross(x);
    if (y.lengthSq() < 1e-8) reject("noHumanoid");
    y.normalize();
    const palm = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
    const hand = add(side + "Hand", wrist, lower, palm);
    for (const [i, { digit, first }] of fingers.entries()) {
      const id = side + digit, prefix = "finger" + (i + 1) + "-";
      const second = at(first, prefix + "2");
      const a = add(id + (i === 0 ? "Metacarpal" : "Proximal"), first, hand, palm);
      const b = add(id + (i === 0 ? "Proximal" : "Intermediate"), second, a, palm);
      add(id + "Distal", at(second, prefix + "3"), b, palm);
    }

    const thigh = at(at(root, "pelvis"), "upperleg01"), thighTwist = at(thigh, "upperleg02");
    const knee = at(thighTwist, "lowerleg01"), shinTwist = at(knee, "lowerleg02");
    const ankle = at(shinTwist, "foot");
    const leg = limb(side + "UpperLeg", hips, thigh, thighTwist, knee, down);
    const shin = limb(side + "LowerLeg", leg, knee, shinTwist, ankle, down);
    const foot = add(side + "Foot", ankle, shin);
    // 발가락 없는 기본 리그도 있다. 분리된 다섯 발가락은 가운데 마디로 대표한다.
    if (bones.has("toe3-1" + suffix)) {
      const base = bones.has("metatarsal3" + suffix) ? at(ankle, "metatarsal3") : ankle;
      add(side + "Toes", at(base, "toe3-1"), foot);
    }
  }
  return targets;
}

function writeFrame(bones: readonly Bone[], targets: readonly Target[], values: Float64Array, out: Float32Array, start: number) {
  const turn = new Quaternion(), axis = new Vector3(), delta = new Vector3();
  for (const { parent, point, offset, world, order, start: index } of bones) {
    // 모든 이동 채널은 버린다. 원본 길이는 방향을 찾는 데만 쓰고 배역에 전달하지 않는다.
    if (parent) {
      point.copy(offset).applyQuaternion(parent.world).add(parent.point);
      world.copy(parent.world);
    } else world.identity();
    for (let i = 0; i < 3; i++) world.multiply(turn.setFromAxisAngle(order[i], values[index + i] * Math.PI / 180));
    world.normalize();
  }
  for (const { parent, source, basis, world, segment } of targets) {
    world.copy(source.world).multiply(basis);
    if (segment) {
      // 두 마디로 나뉜 팔·다리의 비틀림은 보존하면서 실제 팔꿈치·무릎을 향하도록 굽힘만 맞춘다.
      delta.subVectors(segment.to.point, segment.from.point);
      if (delta.lengthSq() < 1e-12) reject();
      axis.copy(segment.axis).applyQuaternion(world);
      world.premultiply(turn.setFromUnitVectors(axis, delta.normalize())).normalize();
    }
    if (parent) turn.copy(parent.world).invert().multiply(world);
    else turn.copy(world);
    turn.normalize().toArray(out, start);
    start += 4;
  }
}

function motion(text: string): StudioVrmaMotionClip {
  const split = text.indexOf("MOTION");
  if (!text.trimStart().startsWith("HIERARCHY")) reject("header");
  if (split < 0) reject("truncated");
  if (split > MAX_HEADER) reject();
  const { bones, width } = hierarchy(text.slice(0, split));
  const targets = makeHumanTargets(bones);
  const nodes = [...bones.values()];
  let cursor = split;
  function line(limit: number) {
    while (cursor < text.length) {
      const newline = text.indexOf("\n", cursor);
      const end = newline < 0 ? text.length : newline;
      if (end - cursor > limit) reject();
      const body = text.slice(cursor, end).trim();
      cursor = end + 1;
      if (body) return body;
    }
    return reject("truncated");
  }
  if (line(128) !== "MOTION") reject();
  const frames = Number(/^Frames\s*:\s*(\d+)$/u.exec(line(128))?.[1] ?? reject());
  const step = scalar(/^Frame\s+Time\s*:\s*(\S+)$/u.exec(line(128))?.[1] ?? reject());
  if (!frames) reject("noKeyframes");
  if (frames > MAX_FRAMES || frames * width > MAX_VALUES || frames * targets.length > MAX_ROTATIONS
    || step < 1e-6 || step > 3600) reject();
  if (text.length - cursor + 1 < 2 * frames * width) reject("truncated");
  const stride = targets.length * 4;
  const first = new Float64Array(width), row = new Float64Array(width);
  const initial = new Float32Array(stride);
  let keys: Float32Array | undefined;
  for (let frame = 0; frame < frames; frame++) {
    const parts = line(width * 36 + 1024).split(/\s+/u);
    if (parts.length !== width) reject(parts.length < width ? "truncated" : "brokenMetadata");
    for (let i = 0; i < width; i++) row[i] = scalar(parts[i]);
    if (frame === 0) {
      first.set(row);
      writeFrame(nodes, targets, row, initial, 0);
      continue;
    }
    // 내보내기 구간 전체에 한 자세를 반복한 파일이 있다. 중간 키까지 수치가 전부 같을 때만 한 시점으로 줄인다.
    const same = nodes.every(({ start }) => row[start] === first[start] && row[start + 1] === first[start + 1]
      && row[start + 2] === first[start + 2]);
    if (same) {
      keys?.set(initial, frame * stride);
      continue;
    }
    if (!keys) {
      keys = new Float32Array(frames * stride);
      for (let i = 0; i < frame; i++) keys.set(initial, i * stride);
    }
    writeFrame(nodes, targets, row, keys, frame * stride);
  }
  if (text.slice(cursor).trim()) reject();
  return clip(targets.map(target => target.name), keys ?? initial, step);
}

function clip(names: string[], data: Float32Array, step: number): StudioVrmaMotionClip {
  const stride = names.length * 4, count = data.length / stride;
  const times = Object.freeze(Array.from({ length: count }, (_, i) => i * step));
  const duration = times[count - 1];
  // 같은 간격의 BVH는 프레임 번호로 보간해 초 단위 float32 반올림을 피한다.
  const indices = Float32Array.from({ length: count }, (_, i) => i);
  const tracks: VrmaRotationTrack[] = names.map((_, index) => ({
    times: indices, interpolation: "LINEAR",
    row(frame) {
      const i = frame * stride + index * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    },
  }));
  return {
    times, duration,
    sample(seconds) {
      const frame = Number.isNaN(seconds) ? 0 : Math.max(0, Math.min(duration, seconds)) / step;
      const pose = new Map<string, VrmaRotation>();
      for (const [i, name] of names.entries()) pose.set(name, unitRotation(sampleRotation(tracks[i], frame)));
      return pose;
    },
  };
}

export async function parseStudioBvhMotion(file: File): Promise<StudioVrmaMotionResult> {
  try {
    if (!file.size || file.size > MAX_BYTES) reject("format");
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) reject("format");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, clip: motion(text) };
  } catch (error) {
    return { ok: false, errorId: error instanceof BvhError ? error.errorId : "brokenMetadata" };
  }
}
