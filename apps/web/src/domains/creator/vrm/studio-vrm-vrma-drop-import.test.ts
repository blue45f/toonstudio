import { describe, expect, it, vi } from "vitest";

import { glb, motion } from "./studio-vrm-motion.test-fixture";
import { parseStudioVrmaFirstFramePose, parseStudioVrmaMotion } from "./studio-vrm-vrma-drop-import";

const REST = [0, 0, 0, 1];
const FLAT = [0, 0, 0, 0];
const HALF = Math.SQRT1_2;
const TURN_Z = [0, 0, 1, 0];
const TURN_X = [1, 0, 0, 0];
const TURN_Y = [0, 1, 0, 0];

async function clipOf(file: File) {
  const result = await parseStudioVrmaMotion(file);
  if (!result.ok) throw new Error(result.errorId);
  return result.clip;
}

function expectRotation(actual: readonly number[] | undefined, expected: number[]) {
  if (!actual) throw new Error("회전값이 없습니다.");
  expect(actual).toHaveLength(4);
  expect(Math.hypot(...actual)).toBeCloseTo(1, 6);
  const length = Math.hypot(...expected);
  // q와 -q는 같은 회전이다.
  const dot = actual.reduce((sum, value, i) => sum + value * expected[i], 0);
  expect(Math.abs(dot) / length).toBeCloseTo(1, 6);
}

describe("VRMA 원고 포즈 선택", () => {
  it("관절별 시간축을 합쳐 시작 시각을 빼고 이동 및 비인체 채널을 제외한다", async () => {
    const m = motion(["hips", "rightHand", "rightIndexProximal", "camera"]);
    m.track(0, [0, 99], [[0, 1, 0], [3, 2, 4]], "LINEAR", "translation");
    m.track(0, [4, 6], [REST, TURN_Z]);
    m.track(1, [5, 6.5, 7], [TURN_X, TURN_Y, REST], "STEP");
    m.track(2, [4, 6], [REST, [0, 0, -HALF, -HALF]], "LINEAR");
    m.samplers[3].input = m.samplers[1].input;
    m.track(3, [1, 20], [REST, TURN_X]);
    const clip = await clipOf(m.file());
    expect(clip.times).toEqual([0, 1, 2, 2.5, 3]);
    expect(clip.duration).toBe(3);
    const first = clip.sample(-10);
    expect([...first.keys()]).toEqual(["hips", "rightHand", "rightIndexProximal"]);
    expectRotation(first.get("hips"), REST);
    expectRotation(first.get("rightHand"), TURN_X);
    expectRotation(clip.sample(0.5).get("hips"), [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
    expectRotation(clip.sample(1).get("rightIndexProximal"), [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)]);
    expectRotation(clip.sample(2.499).get("rightHand"), TURN_X);
    expectRotation(clip.sample(2.5).get("rightHand"), TURN_Y);
    expectRotation(clip.sample(99).get("rightHand"), REST);
    expectRotation(clip.sample(99).get("hips"), TURN_Z);
    first.clear();
    expect(clip.sample(Number.NaN).size).toBe(3);
  });

  it("세제곱 보간에서는 접선에 실제 키 간격을 곱하고 회전값만 정규화한다", async () => {
    const m = motion(["leftThumbMetacarpal", "leftThumbDistal"]);
    m.track(0, [1, 3], [FLAT, REST, [2, 0, 0, 0], [0, 1, 0, 0], TURN_Z, FLAT], "CUBICSPLINE");
    m.track(1, [1, 3], [FLAT, REST, FLAT, FLAT, [0, 0, 0, -1], FLAT], "CUBICSPLINE");
    const file = m.file();
    const clip = await clipOf(file);
    expectRotation(clip.sample(0).get("leftThumbMetacarpal"), REST);
    expectRotation(clip.sample(1).get("leftThumbMetacarpal"), [0.5, -0.25, 0.5, 0.5]);
    expectRotation(clip.sample(2).get("leftThumbMetacarpal"), TURN_Z);
    expectRotation(clip.sample(1).get("leftThumbDistal"), REST);
    expect(await parseStudioVrmaFirstFramePose(file)).toMatchObject({
      ok: true, boneCount: 2, bones: { leftThumbMetacarpal: { rotation: [0, 0, 0] } },
    });
  });

  it("중간 노드와 손목의 기본 좌표축을 제거하고 손가락에 손목 동작을 중복 적용하지 않는다", async () => {
    const m = motion(["", "rightHand", "rightIndexDistal"]);
    m.nodes[0] = { children: [1], rotation: [0, 0, HALF, HALF] };
    m.nodes[1] = { children: [2], rotation: [HALF, 0, 0, HALF] };
    m.nodes[2] = { rotation: [0, HALF, 0, HALF] };
    m.track(1, [0, 1], [[HALF, 0, 0, HALF], TURN_X]);
    m.track(2, [0, 1], [[0, HALF, 0, HALF], TURN_Y]);
    const clip = await clipOf(m.file());
    expectRotation(clip.sample(0).get("rightHand"), REST);
    expectRotation(clip.sample(0).get("rightIndexDistal"), REST);
    expectRotation(clip.sample(1).get("rightHand"), [0, HALF, 0, HALF]);
    expectRotation(clip.sample(1).get("rightIndexDistal"), [0, 0, HALF, HALF]);
  });

  it("시간과 회전을 같은 뷰에 교차 배치한 파일의 바이트 간격과 두 오프셋을 반영한다", async () => {
    const m = motion(["head"]);
    m.track(0, [1, 2], [REST, TURN_Z]);
    m.values.splice(0, m.values.length, 7, 1, ...REST, 2, ...TURN_Z);
    m.views[0] = { buffer: 0, byteOffset: 4, byteLength: 40, byteStride: 20 };
    m.views.pop();
    m.accessors[1].bufferView = 0;
    m.accessors[1].byteOffset = 4;
    const clip = await clipOf(m.file());
    expect(clip.times).toEqual([0, 1]);
    expectRotation(clip.sample(0.5).get("head"), [0, 0, HALF, HALF]);
  });

  it("한 자세의 양자화된 부호 있는 회전을 복원하고 불변 시간축을 반환한다", async () => {
    const m = motion(["spine"]);
    m.track(0, [9], [REST]);
    m.views[1].byteLength = 4;
    m.accessors[1].componentType = 5120;
    m.accessors[1].normalized = true;
    const data = new Uint8Array(8);
    new DataView(data.buffer).setFloat32(0, 9, true);
    data.set([0, 0, 128, 0], 4);
    const clip = await clipOf(new File([glb(m.doc, data)], "single.vrma"));
    expect(clip.duration).toBe(0);
    expect(clip.times).toEqual([0]);
    expect(Object.isFrozen(clip.times)).toBe(true);
    expectRotation(clip.sample(0).get("spine"), TURN_Z);
  });

  it("단일 자세를 캔버스의 XYZ 오일러 좌표로 넘길 때 명시한 고정 관절을 포함한다", async () => {
    const m = motion(["rightUpperArm", "head"]);
    m.nodes[1].rotation = REST;
    m.track(0, [0], [[0, HALF, 0, HALF]]);
    m.samplers[0].input = m.samplers[0].output;
    const result = await parseStudioVrmaFirstFramePose(m.file());
    if (!result.ok) throw new Error(result.errorId);
    expect(result.boneCount).toBe(2);
    expect(result.bones.rightUpperArm?.rotation?.[1]).toBeCloseTo(Math.PI / 2, 5);
    expect(result.bones.head?.rotation).toEqual([0, 0, 0]);
  });
});

const invalidTracks: [string, (m: ReturnType<typeof motion>) => void][] = [
  ["다른 버퍼", m => { m.views[1].buffer = 1; }],
  ["잘린 뷰", m => { m.views[1].byteLength = 16; }],
  ["음수 오프셋", m => { m.views[1].byteOffset = -4; }],
  ["정렬되지 않은 오프셋", m => { m.accessors[1].byteOffset = 1; }],
  ["작은 스트라이드", m => { m.views[1].byteStride = 12; }],
  ["정렬되지 않은 스트라이드", m => { m.views[1].byteStride = 17; }],
  ["무한 회전", m => { m.values[7] = Infinity; }],
  ["영 회전 벡터", m => { m.values.fill(0, 6); }],
  ["음수 시각", m => { m.values[0] = -1; }],
  ["잘못된 시각", m => { m.values[1] = NaN; }],
  ["중복 시각", m => { m.values[1] = 0; }],
  ["감소하는 시각", m => { m.values[0] = 2; }],
  ["시간축 길이 불일치", m => { m.accessors[0].count = 1; }],
  ["잘못된 접근자", m => { m.samplers[0].output = 1.5; }],
  ["과도한 키 개수", m => { m.accessors[1].count = Number.MAX_SAFE_INTEGER; }],
  ["알 수 없는 보간법", m => { m.samplers[0].interpolation = "BEZIER"; }],
  ["누락된 접선", m => { m.samplers[0].interpolation = "CUBICSPLINE"; }],
  ["같은 뼈 중복", m => { m.channels.push(m.channels[0]); }],
  ["잘못된 뼈 번호", m => { m.humanBones.hips.node = 15; }],
  ["순환 부모", m => { m.nodes[0].children = [0]; }],
  ["잘못된 기본 회전", m => { m.nodes[0].rotation = FLAT; }],
];

describe("VRMA 읽기 실패", () => {
  it.each(invalidTracks)("%s 데이터로 부분 자세를 만들지 않는다", async (_name, mutate) => {
    const m = motion();
    m.track(0, [0, 1], [REST, TURN_Z]);
    mutate(m);
    expect(await parseStudioVrmaMotion(m.file())).toEqual({ ok: false, errorId: "brokenMetadata" });
  });

  it("이동만 기록된 모션과 잘린 파일을 구분한다", async () => {
    const m = motion();
    m.track(0, [0, 1], [[0, 0, 0], [1, 1, 1]], undefined, "translation");
    const file = m.file();
    expect(await parseStudioVrmaMotion(file)).toEqual({ ok: false, errorId: "noKeyframes" });
    expect(await parseStudioVrmaMotion(new File([file.slice(0, -1)], "cut.vrma")))
      .toEqual({ ok: false, errorId: "truncated" });
  });

  it("크기 제한을 파일을 읽기 전에 검사하고 읽기 실패를 예외로 내보내지 않는다", async () => {
    const file = new File([], "large.vrma");
    const read = vi.spyOn(file, "arrayBuffer").mockRejectedValue(new Error("파일을 읽을 수 없습니다."));
    Object.defineProperty(file, "size", { configurable: true, value: 32 * 1024 * 1024 + 1 });
    expect(await parseStudioVrmaMotion(file)).toEqual({ ok: false, errorId: "format" });
    expect(read).not.toHaveBeenCalled();
    Object.defineProperty(file, "size", { value: 1024 });
    expect((await parseStudioVrmaMotion(file)).ok).toBe(false);
    expect(read).toHaveBeenCalledOnce();
  });
});
