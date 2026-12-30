import { describe, expect, it, vi } from "vitest";

import { STUDIO_HUMANOID_BONE_TOPOLOGY } from "./humanoid-bones";
import { sampleStudioVrmMotionPose, suggestStudioVrmMotionMoments } from "./studio-vrm-motion-moments";
import type { StudioVrmaMotionClip } from "./studio-vrm-vrma-drop-import";
import type { VrmaRotation } from "./studio-vrm-vrma-rotation";

const axis = "leftUpperArm";
const degree = Math.PI / 180;
function turn(angle: number, sign = 1): VrmaRotation {
  return [0, 0, sign * Math.sin(angle * degree / 2), sign * Math.cos(angle * degree / 2)];
}
function angleOf(q?: VrmaRotation) {
  if (!q) throw new Error("관절 회전 없음");
  expect(Math.hypot(...q)).toBeCloseTo(1, 7);
  return 2 * Math.atan2(Math.abs(q[2]), Math.abs(q[3])) / degree;
}
function clip(times: number[], sample: StudioVrmaMotionClip["sample"]): StudioVrmaMotionClip {
  return { times: Object.freeze(times), duration: times[times.length - 1] ?? 0, sample };
}
function curve(angles: number[], times = angles.map((_, i) => i / 30), step = false) {
  return clip(times, time => {
    const i = times.findIndex(t => t >= time);
    const t = !i || time === times[i] ? 1 : step ? 0 : (time - times[i - 1]) / (times[i] - times[i - 1]);
    const angle = i === 0 ? angles[0] : angles[i - 1] * (1 - t) + angles[i] * t;
    // 연속된 키의 회전 부호가 다른 파일에서도 같은 경로를 따라야 한다.
    return new Map([[axis, turn(angle, i % 2 ? -1 : 1)]]);
  });
}

describe("웹툰 컷에 쓸 대표 시점", () => {
  it("정지 자세와 회전 부호만 바뀌는 구간에는 추천을 만들지 않는다", () => {
    expect(suggestStudioVrmMotionMoments(curve([]))).toEqual([]);
    expect(suggestStudioVrmMotionMoments(curve([40]))).toEqual([]);
    expect(suggestStudioVrmMotionMoments(curve([40, 40, 40, 40]))).toEqual([]);
    expect(suggestStudioVrmMotionMoments(curve([0, 2, -2, 1, 0]))).toEqual([]);
  });

  it("첫 자세로 돌아오는 동작에서 같은 자세의 반복을 제외하고 시간순으로 세 곳만 고른다", () => {
    const motion = curve([0, 65, 0, -80, 0, 120, 0, -80, 0]);
    expect(suggestStudioVrmMotionMoments(motion)).toEqual([1, 3, 5]);
    expect(suggestStudioVrmMotionMoments(curve([0, 0, 70, 70, 70, 0]))).toEqual([2]);
    expect(suggestStudioVrmMotionMoments(curve([0, 90]))).toEqual([1]);
  });

  it("비동기 키가 몰린 구간은 하나만 고르고 첫 키 직후의 짧은 동작도 놓치지 않는다", () => {
    const motion = curve([0, -90, 120, 45, 0, 60, 0], [0, 0.03, 0.04, 0.05, 0.15, 1, 2]);
    expect(suggestStudioVrmMotionMoments(motion)).toEqual([2, 5]);
  });

  it("표정 변화와 많은 손가락의 미세한 진동은 제외하고 뚜렷한 손짓은 추천한다", () => {
    const motion = clip([0, 1, 2], time => {
      const pose = new Map<string, VrmaRotation>([["jaw", turn(60 * time)]]);
      for (const { name, region } of STUDIO_HUMANOID_BONE_TOPOLOGY) {
        if (region === "finger") pose.set(name, turn(time === 1 ? 2 : 0));
      }
      if (time === 2) pose.set("leftIndexProximal", turn(80));
      return pose;
    });
    expect(suggestStudioVrmMotionMoments(motion)).toEqual([2]);
  });

  it("20만 키도 최대 96개만 읽고 선택한 시점은 반드시 원래 시간축에 있다", () => {
    const times = Array.from({ length: 200_000 }, (_, i) => (i / 1000) ** 2);
    const sample = vi.fn((t: number) => new Map([[axis, turn(t / 300)]]));
    const result = suggestStudioVrmMotionMoments(clip(times, sample));
    expect(sample.mock.calls.length).toBeLessThanOrEqual(96);
    expect(result.length).toBeGreaterThan(0);
    expect(result.length).toBeLessThanOrEqual(3);
    expect(result).toEqual([...new Set(result)].sort((a, b) => a - b));
    for (const index of result) expect(sample).toHaveBeenCalledWith(times[index]);
  });

  it("손상된 시간축이나 읽을 수 없는 회전으로 추천하지 않는다", () => {
    const sample = () => new Map<string, VrmaRotation>([[axis, [NaN, 0, 0, 1]], ["head", [0, 0, 0, 0]]]);
    expect(suggestStudioVrmMotionMoments(clip([0, 0.1, 0.1, 1], sample))).toEqual([]);
    expect(suggestStudioVrmMotionMoments(clip([0, 1], sample))).toEqual([]);
  });
});

describe("원본을 바꾸지 않는 선택 자세의 떨림 완화", () => {
  it("기본값은 원본 키를 한 번 읽어 복사하고 잘못된 인덱스로는 샘플을 요청하지 않는다", () => {
    const raw = new Map([[axis, turn(45)]]);
    const sample = vi.fn(() => raw);
    const motion = clip([0, 0.02, 0.04], sample);
    const out = sampleStudioVrmMotionPose(motion, 1);
    expect(out).toEqual(raw);
    expect(out.get(axis)).not.toBe(raw.get(axis));
    out.delete(axis);
    expect(raw.size).toBe(1);
    for (const index of [NaN, -1, 0.5, 3]) expect(sampleStudioVrmMotionPose(motion, index, true).size).toBe(0);
    expect(sample).toHaveBeenCalledTimes(1);
    expect(sample).toHaveBeenCalledWith(0.02);
  });

  it("잠깐 튄 관절만 완화하고 손목·손가락·발·표정 및 원래 키를 그대로 둔다", () => {
    const source = curve([0, 4, 0]);
    const sample = vi.fn((time: number) => {
      const q = source.sample(time).get(axis);
      if (!q) throw new Error("회전 없음");
      return new Map(STUDIO_HUMANOID_BONE_TOPOLOGY.map(({ name }) => [name, q]));
    });
    const motion = { ...source, sample };
    const pose = sampleStudioVrmMotionPose(motion, 1, true);
    expect(sample).toHaveBeenCalledTimes(5);
    expect(angleOf(pose.get(axis))).toBeCloseTo(2);
    expect(angleOf(pose.get("neck"))).toBeCloseTo(2);
    const original = sampleStudioVrmMotionPose(motion, 1);
    expect(angleOf(original.get(axis))).toBeCloseTo(4);
    for (const { name, region } of STUDIO_HUMANOID_BONE_TOPOLOGY) {
      if (["finger", "hand", "face", "foot"].includes(region)) expect(pose.get(name), name).toEqual(original.get(name));
    }
    expect(motion.times).toEqual([0, 1 / 30, 2 / 30]);
  });

  it("키 간격이 다르면 실제 시간에 맞춰 보간한다", () => {
    const motion = curve([0, 4, 1], [0, 0.02, 0.06]);
    const selected = sampleStudioVrmMotionPose(motion, 1, true);
    expect(angleOf(selected.get(axis))).toBeCloseTo((4 + 1 / 3) / 2, 5);
  });

  it.each([
    ["한 방향 회전", curve([0, 4, 7])],
    ["의도적으로 멈춘 키", curve([0, 4, 4])],
    ["빠르게 펼친 팔", curve([0, 70, 0])],
    ["한 프레임 STEP", curve([0, 4, 0], [0, 0.03, 0.06], true)],
    ["성긴 시점", curve([0, 4, 0], [0, 0.1, 0.2])],
    ["오래 벌어진 간격", curve([0, 4, 0], [0, 0.01, 0.08])],
  ] as const)("%s과 양 끝 키는 보정하지 않는다", (_, motion) => {
    for (const i of [0, 1, 2]) {
      expect(sampleStudioVrmMotionPose(motion, i, true)).toEqual(motion.sample(motion.times[i]));
    }
  });

  it("양쪽에서 확인할 수 없는 관절에 다른 관절의 회전을 섞거나 새 키를 만들지 않는다", () => {
    const motion = clip([0, 0.03, 0.06], time => time === 0.03
      ? new Map([[axis, turn(4)]])
      : new Map([["rightUpperArm", turn(10)]]));
    expect(sampleStudioVrmMotionPose(motion, 1, true)).toEqual(new Map([[axis, turn(4)]]));
  });
});
