import { Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { parseStudioBvhMotion } from "./studio-vrm-bvh-motion";
import type { VrmaRotation } from "./studio-vrm-vrma-rotation";

type Triple = readonly [number, number, number];
type Frame = Record<string, Triple>;
type Node = { name: string; offset: Triple; children: Node[] };
type Options = {
  order?: "XYZ" | "ZXY";
  positionChannels?: boolean;
  helpers?: boolean;
  toes?: boolean;
  aPose?: boolean;
  scale?: number;
};
const zero: Triple = [0, 0, 0];
const up: Triple = [0, 0, 1];
const down: Triple = [0, 0, -1];

// 실제 에셋에 의존하지 않고 분할 관절의 회전과 길이를 따로 제어하는 기본 골격이다.
function hierarchy(options: Options) {
  const node = (name: string, offset: Triple, ...children: Node[]): Node => ({ name, offset, children });
  const wrapped = (joint: Node) => options.helpers ? node("__" + joint.name, zero, joint) : joint;
  const arms: Node[] = [], legs: Node[] = [];
  for (const sign of [1, -1]) {
    const suffix = sign === 1 ? ".L" : ".R";
    const at = (name: string, offset: Triple, ...children: Node[]) => node(name + suffix, offset, ...children);
    const reach: Triple = [sign, 0, options.aPose ? -1 : 0];
    const out: Triple = [sign, 0, 0];
    const fingers = [1, 2, 3, 4, 5].map(n => {
      const id = "finger" + n + "-";
      const first = at(id + "1", out, at(id + "2", out, at(id + "3", out)));
      return n === 1 ? wrapped(first) : at("metacarpal" + (n - 1), [0, (n - 3) * 0.25, 0], first);
    });
    const wrist = at("wrist", reach, ...fingers);
    const elbow = at("lowerarm01", reach, wrapped(at("lowerarm02", reach, wrist)));
    const arm = at("upperarm01", out, at("upperarm02", reach, elbow));
    arms.push(wrapped(at("clavicle", out, at("shoulder01", out, arm))));
    const toes = options.toes ? [at("metatarsal3", [0, -1, 0], at("toe3-1", [0, -1, 0]))] : [];
    const knee = at("lowerleg01", down, wrapped(at("lowerleg02", down, at("foot", down, ...toes))));
    legs.push(at("pelvis", zero, at("upperleg01", out, at("upperleg02", down, knee))));
  }
  const neck = node("neck01", up, node("neck02", up, node("neck03", up, node("head", up))));
  const chest = node("spine02", up, node("spine01", up, neck, ...arms));
  const spine = node("spine05", up, node("spine04", up, node("spine03", up, chest)));
  return node("root", [15, 21, 9], ...legs, spine);
}

function bvh(frames: Frame[], options: Options = {}) {
  const lines = ["HIERARCHY"];
  const rows = frames.map(() => new Array<number>());
  const order = (options.order ?? "XYZ").split("");
  function emit({ name, offset, children }: Node) {
    const position = name === "root" || options.positionChannels;
    const channels = order.map(axis => axis + "rotation").join(" ");
    lines.push((name === "root" ? "ROOT " : "JOINT ") + name, "{",
      "OFFSET " + offset.map(v => v * (options.scale ?? 1)).join(" "),
      "CHANNELS " + (position ? "6 Xposition Yposition Zposition " : "3 ") + channels);
    for (const [i, frame] of frames.entries()) {
      if (position) rows[i].push(500 + i, -80, 2);
      const angles = frame[name] ?? zero;
      for (const axis of order) rows[i].push(angles["XYZ".indexOf(axis)]);
    }
    for (const child of children) emit(child);
    if (!children.length) lines.push("End Site", "{", "OFFSET 0 0 1", "}");
    lines.push("}");
  }
  emit(hierarchy(options));
  lines.push("MOTION", "Frames: " + frames.length, "Frame Time: 0.04");
  return [...lines, ...rows.map(values => values.join(" "))].join("\r\n");
}
const file = (text: string) => new File([text], "pose.bvh");
async function read(text: string) {
  const result = await parseStudioBvhMotion(file(text));
  if (!result.ok) throw new Error(result.errorId);
  return result.clip;
}
function rotation(pose: ReadonlyMap<string, VrmaRotation>, name: string) {
  const q = pose.get(name);
  if (!q) throw new Error(name);
  return new Quaternion(...q);
}
function axis(pose: ReadonlyMap<string, VrmaRotation>, name: string, vector: Triple) {
  return new Vector3(...vector).applyQuaternion(rotation(pose, name));
}

describe("MakeHuman 기본 골격의 BVH를 VRM 회전으로 변환", () => {
  it("부모 회전은 한 번만 적용하고, 위치 채널과 인체 길이는 배역에 복사하지 않는다", async () => {
    const frame: Frame = { root: [90, 0, 0], spine05: [0, 0, 20], spine04: [0, 0, 10], neck02: [0, 30, 0] };
    const clip = await read(bvh([frame]));
    const pose = clip.sample(0);
    expect(pose.size).toBe(50);
    expect(pose.has("root")).toBe(false);
    expect(pose.has("leftToes")).toBe(false);
    expect(clip.duration).toBe(0);
    expect(clip.times).toEqual([0]);
    expect(axis(pose, "hips", [0, 1, 0]).z).toBeCloseTo(1);
    expect(axis(pose, "spine", [1, 0, 0]).z).toBeCloseTo(-0.5);
    expect(axis(pose, "neck", [1, 0, 0]).y).toBeCloseTo(-0.5);
    expect(rotation(pose, "head").angleTo(new Quaternion())).toBeLessThan(1e-6);
    const scaled = (await read(bvh([frame], { scale: 0.1, positionChannels: true }))).sample(0);
    for (const [name, q] of pose) {
      expect(Math.hypot(...q), name).toBeCloseTo(1, 6);
      expect(rotation(scaled, name).angleTo(new Quaternion(...q)), name).toBeLessThan(1e-6);
    }
  });

  it("채널에 기록된 ZXY와 XYZ 회전 순서를 구별한다", async () => {
    const frames: Frame[] = [{ root: [90, 0, 90] }];
    const zxy = await read(bvh(frames, { order: "ZXY", helpers: true }));
    const xyz = await read(bvh(frames));
    expect(axis(zxy.sample(0), "hips", [0, 1, 0]).x).toBeCloseTo(1);
    expect(axis(xyz.sample(0), "hips", [0, 1, 0]).z).toBeCloseTo(1);
  });

  it("A자 양팔의 기울기를 복원하고 아래팔에 같은 각도를 중복하지 않는다", async () => {
    const pose = (await read(bvh([{}], { aPose: true }))).sample(0);
    for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
      const direction = axis(pose, side + "UpperArm", [sign, 0, 0]);
      expect(direction.x).toBeCloseTo(sign * Math.SQRT1_2);
      expect(direction.y).toBeCloseTo(-Math.SQRT1_2);
      expect(rotation(pose, side + "LowerArm").angleTo(new Quaternion())).toBeLessThan(1e-6);
    }
  });

  it("팔·다리 안쪽 분할 관절이 꺾이면 실제 팔꿈치와 무릎의 위치를 향한다", async () => {
    const pose = (await read(bvh([{ "upperarm02.L": [0, 0, 90], "upperleg02.R": [90, 0, 0] }]))).sample(0);
    const upper = axis(pose, "leftUpperArm", [1, 0, 0]);
    expect(upper.x).toBeCloseTo(Math.SQRT1_2);
    expect(upper.z).toBeCloseTo(-Math.SQRT1_2);
    const thigh = axis(pose, "rightUpperLeg", [0, -1, 0]);
    expect(thigh.y).toBeCloseTo(-Math.SQRT1_2);
    expect(thigh.z).toBeCloseTo(-Math.SQRT1_2);
    const forearm = rotation(pose, "leftUpperArm").multiply(rotation(pose, "leftLowerArm"));
    expect(new Vector3(1, 0, 0).applyQuaternion(forearm).z).toBeCloseTo(-1);
  });

  it("엄지와 소지를 구분하고 손허리뼈·보조 관절의 회전을 첫 마디에 포함한다", async () => {
    const pose = (await read(bvh([{
      "finger1-1.R": [40, 0, 0], "finger1-2.R": [10, 0, 0], "finger5-3.L": [0, 0, 20],
      "metacarpal1.L": [12, 0, 0], "finger2-1.L": [18, 0, 0], "toe3-1.L": [30, 0, 0],
    }], { helpers: true, toes: true }))).sample(0);
    expect(pose.size).toBe(52);
    expect(axis(pose, "rightThumbMetacarpal", [0, 1, 0]).z).toBeCloseTo(Math.sin(40 * Math.PI / 180));
    expect(axis(pose, "rightThumbProximal", [0, 1, 0]).z).toBeCloseTo(Math.sin(10 * Math.PI / 180));
    expect(axis(pose, "leftIndexProximal", [0, 1, 0]).z).toBeCloseTo(0.5);
    expect(axis(pose, "leftLittleDistal", [1, 0, 0]).z).toBeCloseTo(-Math.sin(20 * Math.PI / 180));
    expect(axis(pose, "leftToes", [0, 1, 0]).z).toBeCloseTo(0.5);
    expect(rotation(pose, "rightLittleDistal").angleTo(new Quaternion())).toBeLessThan(1e-6);
  });
});

describe("BVH 시간축", () => {
  it("이동만 달라지고 모든 관절 회전이 250번 같은 파일은 한 자세로 표시한다", async () => {
    const clip = await read(bvh(Array.from({ length: 250 }, () => ({})), { positionChannels: true }));
    expect(clip.times).toEqual([0]);
    expect(Object.isFrozen(clip.times)).toBe(true);
    expect(clip.duration).toBe(0);
  });

  it("첫 자세로 돌아와도 경유한 손가락 움직임과 앞쪽의 정지 시간을 보존한다", async () => {
    const clip = await read(bvh([{}, {}, { "finger4-3.L": [90, 0, 0] }, {}]));
    expect(clip.times).toEqual([0, 0.04, 0.08, 0.12]);
    expect(clip.duration).toBe(0.12);
    expect(axis(clip.sample(0.04), "leftRingDistal", [0, 1, 0]).z).toBeCloseTo(0);
    expect(axis(clip.sample(0.06), "leftRingDistal", [0, 1, 0]).z).toBeCloseTo(Math.SQRT1_2);
    expect(axis(clip.sample(0.08), "leftRingDistal", [0, 1, 0]).z).toBeCloseTo(1);
    expect(axis(clip.sample(1), "leftRingDistal", [0, 1, 0]).z).toBeCloseTo(0);
  });

  it("입력 숫자를 반올림하기 전에 비교하고 프레임 사이는 짧은 호로 보간한다", async () => {
    const clip = await read(bvh([{ root: [0, 0, 170] }, { root: [0, 0, -170] }]));
    expect(axis(clip.sample(0.02), "hips", [1, 0, 0]).x).toBeCloseTo(-1);
    expect(clip.sample(-1)).toEqual(clip.sample(0));
    expect(clip.sample(NaN)).toEqual(clip.sample(0));
    expect(clip.sample(Infinity)).toEqual(clip.sample(clip.duration));
    const precise = await read(bvh([{ head: [1, 0, 0] }, { head: [1.000000001, 0, 0] }]));
    expect(precise.times).toHaveLength(2);
  });
});

describe("손상되었거나 지원하지 않는 BVH", () => {
  const valid = bvh([{}]);
  it.each([
    ["헤더 없음", "ROOT root", "header"],
    ["다른 리그", valid.replace("ROOT root", "ROOT Hips"), "noHumanoid"],
    ["손가락 누락", valid.replace("finger3-1.L", "other"), "noHumanoid"],
    ["중복 관절", valid.replace("upperarm01.L", "upperarm01.R"), "brokenMetadata"],
    ["중복 회전축", valid.replace("Xrotation", "Yrotation"), "brokenMetadata"],
    ["알 수 없는 축", valid.replace("Zrotation", "Zscale"), "brokenMetadata"],
    ["깨진 위치", valid.replace("OFFSET 15", "OFFSET NaN"), "brokenMetadata"],
    ["잘못된 관절 수", valid.replace("CHANNELS 6", "CHANNELS 600000"), "brokenMetadata"],
    ["빈 시간축", valid.replace("Frames: 1", "Frames: 0"), "noKeyframes"],
    ["과도한 프레임", valid.replace("Frames: 1", "Frames: 200001"), "brokenMetadata"],
    ["할당 예산 초과", valid.replace("Frames: 1", "Frames: 80000"), "brokenMetadata"],
    ["0초 간격", valid.replace("0.04", "0"), "brokenMetadata"],
    ["잘린 프레임", valid.slice(0, -2), "truncated"],
    ["누락된 프레임", valid.replace("Frames: 1", "Frames: 2"), "truncated"],
    ["마지막 숫자 손상", valid.slice(0, -1) + "1e9999", "brokenMetadata"],
    ["마지막 열 초과", valid + " 0", "brokenMetadata"],
    ["추가된 행", valid + "\n0", "brokenMetadata"],
  ])("%s", async (_, input, errorId) => {
    expect(await parseStudioBvhMotion(file(input))).toEqual({ ok: false, errorId });
  });

  it("32MiB를 넘는 입력은 읽기 전에 차단하고 읽기 실패도 오류로 돌려준다", async () => {
    const source = file(valid);
    const load = vi.spyOn(source, "arrayBuffer").mockRejectedValue(new Error("파일 읽기 실패"));
    Object.defineProperty(source, "size", { configurable: true, value: 32 * 1024 * 1024 + 1 });
    expect(await parseStudioBvhMotion(source)).toEqual({ ok: false, errorId: "format" });
    expect(load).not.toHaveBeenCalled();
    Object.defineProperty(source, "size", { value: 1 });
    expect(await parseStudioBvhMotion(source)).toEqual({ ok: false, errorId: "brokenMetadata" });
  });
});
