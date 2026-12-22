import { describe, expect, it } from "vitest";

import {
  encodeMotionDocument,
  encodeStoredValues,
  motionRoot,
  packMotionDocument,
  type MotionClipSpec,
  type MotionNodeSpec,
} from "../../../../tests/corpus/formats/chunked-sqlite-motion-fixtures";
import {
  CLIP_MOTION_LIMITS,
  ClipMotionError,
  inflateClipMotionDocument,
  parseClipMotionDocument,
  parseClipMotionValues,
  readClipMotionClips,
  sampleClipMotion,
  sampleClipMotionCurve,
  snapClipMotionClips,
  type ClipMotionClip,
  type ClipMotionCurve,
  type ClipMotionErrorCode,
  type ClipMotionValue,
} from "../chunked-sqlite-motion";

function motionCode(action: () => unknown): ClipMotionErrorCode | "none" {
  try {
    action();
    return "none";
  } catch (error) {
    if (error instanceof ClipMotionError) return error.code;
    throw error;
  }
}

const u32 = (value: number): readonly number[] => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24];
const clipsOf = (clips: readonly MotionClipSpec[], version: "0100" | "0110" = "0110"): ClipMotionClip[] =>
  readClipMotionClips(parseClipMotionDocument(encodeMotionDocument(motionRoot(clips, version), version)));

const TREE: MotionNodeSpec = {
  name: "뿌리",
  attributes: { version: "1.0.0", 이름: "값" },
  children: [
    { name: "byte", type: "Byte", value: 200 },
    { name: "sbyte", type: "SByte", value: -3 },
    { name: "u16", type: "UInt16", value: 65_535 },
    { name: "i16", type: "Int16", value: -2 },
    { name: "u32", type: "UInt32", value: 4_294_967_295 },
    { name: "i32", type: "Int32", value: -7 },
    { name: "single", type: "Single", value: 0.5 },
    { name: "double", type: "Double", value: 0.1 },
    { name: "string", type: "String", value: "셀 1" },
    { name: "float2", type: "Float2", value: [1, 2] },
    { name: "float3", type: "Float3", value: [1, 2, 3] },
    { name: "double2", type: "Double2", value: [0.1, 0.2] },
    { name: "double3", type: "Double3", value: [0.1, 0.2, 0.3] },
    { name: "singles", type: "Single[]", value: [0.25, -4, 8] },
    { name: "pairs", type: "Double2[]", value: [1, 2, 3, 4] },
    { name: "strings", type: "String[]", value: ["가", "", "가"] },
    { name: "empty", type: "Double[]", value: [] },
    { name: "부모", children: [{ name: "자식", type: "Int32", value: 9, attributes: { Axis: "X" } }] },
  ],
};

describe("동작 문서 읽기", () => {
  it.each(["0100", "0110"] as const)("판 %s의 노드와 형별 값을 읽는다", (version) => {
    const root = parseClipMotionDocument(encodeMotionDocument(TREE, version));
    expect([root.name, root.type, [...root.attributes]]).toEqual(["뿌리", "null", [["version", "1.0.0"], ["이름", "값"]]]);
    expect(root.children.map(({ name, numbers, strings }) => [name, numbers.length > 0 ? numbers : strings])).toEqual([
      ["byte", [200]],
      ["sbyte", [-3]],
      ["u16", [65_535]],
      ["i16", [-2]],
      ["u32", [4_294_967_295]],
      ["i32", [-7]],
      ["single", [0.5]],
      ["double", [0.1]],
      ["string", ["셀 1"]],
      ["float2", [1, 2]],
      ["float3", [1, 2, 3]],
      ["double2", [0.1, 0.2]],
      ["double3", [0.1, 0.2, 0.3]],
      ["singles", [0.25, -4, 8]],
      ["pairs", [1, 2, 3, 4]],
      ["strings", ["가", "", "가"]],
      ["empty", []],
      ["부모", []],
    ]);
    const [inner] = root.children.at(-1)!.children;
    expect([inner!.name, inner!.numbers, inner!.attributes.get("Axis")]).toEqual(["자식", [9], "X"]);
  });

  it("어디에서 끊겨도 형식 오류로 알린다", () => {
    const bytes = encodeMotionDocument(TREE);
    const seen = new Set<string>();
    for (let length = 0; length < bytes.byteLength; length += 1) seen.add(motionCode(() => parseClipMotionDocument(bytes.subarray(0, length))));
    expect([...seen]).toEqual(["format"]);
    // 큰 버퍼의 가운데에 있는 문서도 같게 읽는다.
    const padded = new Uint8Array(bytes.byteLength + 9);
    padded.set(bytes, 5);
    expect(parseClipMotionDocument(padded.subarray(5, 5 + bytes.byteLength)).children).toHaveLength(18);
  });

  it("서명·판·모르는 형·잘못된 문자열 번호를 가른다", () => {
    const bytes = encodeMotionDocument({ name: "a" });
    const changed = (at: number, value: number): Uint8Array => bytes.map((byte, index) => (index === at ? value : byte));
    expect(motionCode(() => parseClipMotionDocument(changed(0, 0x43)))).toBe("format");
    expect(motionCode(() => parseClipMotionDocument(changed(6, 0x32)))).toBe("unsupported");
    expect(motionCode(() => parseClipMotionDocument(changed(8, 0x42)))).toBe("unsupported");
    // 이름(문자열 0) 자리에 없는 번호를 둔다. 머리 16 + 개수 4 + 문자열 "a"·"null"(2 + 5) + 자리 표지 12.
    expect(motionCode(() => parseClipMotionDocument(changed(16 + 4 + 7 + 12, 2)))).toBe("format");
    const quaternion = encodeMotionDocument({ name: "q" }, "0100", ["Quat"]);
    quaternion.set(u32(0), quaternion.byteLength - 12);
    expect(motionCode(() => parseClipMotionDocument(quaternion))).toBe("unsupported");
  });

  it("배열의 개수가 남은 데이터보다 크면 배열을 만들기 전에 멈춘다", () => {
    for (const type of ["Double[]", "String[]"]) {
      const bytes = encodeMotionDocument({ name: "a", type, value: [] }, "0100");
      bytes.set(u32(0xffff_ffff), bytes.byteLength - 12);
      expect(motionCode(() => parseClipMotionDocument(bytes))).toBe("format");
    }
  });

  it("문자열·노드·깊이 한도를 정확히 지킨다", () => {
    const nested = (depth: number): MotionNodeSpec => ({ name: "n", children: depth > 1 ? [nested(depth - 1)] : [] });
    const read = (root: MotionNodeSpec, limits: Partial<typeof CLIP_MOTION_LIMITS>) => motionCode(() => parseClipMotionDocument(encodeMotionDocument(root), { ...CLIP_MOTION_LIMITS, ...limits }));
    expect([read(nested(3), { maxDepth: 3 }), read(nested(4), { maxDepth: 3 })]).toEqual(["none", "limit"]);
    expect([read(nested(4), { maxNodes: 4 }), read(nested(5), { maxNodes: 4 })]).toEqual(["none", "limit"]);
    expect([read(nested(1), { maxStrings: 2 }), read(nested(1), { maxStrings: 1 })]).toEqual(["none", "limit"]);
  });
});

describe("동작 문서의 압축 풀기", () => {
  const document = encodeMotionDocument(TREE);

  it("길이 칸만큼의 zlib 스트림을 풀고 뒤의 바이트는 보지 않는다", () => {
    const packed = packMotionDocument(document);
    const trailing = new Uint8Array([...packed, 1, 2, 3]);
    expect(Buffer.compare(inflateClipMotionDocument(trailing), document)).toBe(0);
  });

  it("짧은 데이터와 깨진 스트림은 형식 오류, 큰 문서는 한도 오류다", () => {
    const packed = packMotionDocument(document);
    expect(motionCode(() => inflateClipMotionDocument(packed.subarray(0, 3)))).toBe("format");
    expect(motionCode(() => inflateClipMotionDocument(packed.subarray(0, packed.byteLength - 1)))).toBe("format");
    const broken = packed.slice();
    broken[4] = 0;
    expect(motionCode(() => inflateClipMotionDocument(broken))).toBe("format");
    const limits = { ...CLIP_MOTION_LIMITS, maxDocumentBytes: document.byteLength };
    expect(motionCode(() => inflateClipMotionDocument(packed, limits))).toBe("none");
    expect(motionCode(() => inflateClipMotionDocument(packed, { ...limits, maxDocumentBytes: document.byteLength - 1 }))).toBe("limit");
  });
});

describe("구간과 곡선 꺼내기", () => {
  it("구간의 시각·값·곡선을 시작 순서로 꺼낸다", () => {
    const [first, second] = clipsOf([
      { time: [60, 90], motion: [0, 30], values: [{ name: "Opacity", value: 40 }] },
      {
        time: [0, 60],
        values: [{ name: "ImagePosition", value: [3, 4] }, { name: "ImageCelName", value: 2, tag: "셀" }],
        curves: [
          { name: "ImagePosition", axis: "X", frames: [0, 10], values: [1, 2], left: [5, 6], right: [7, 8] },
          { name: "ImagePosition", axis: "Y", frames: [0], values: [3] },
          { name: "ImageCelName", frames: [0], values: [0], interpolations: ["Constant"], tags: ["가"] },
        ],
      },
    ]);
    expect([first!.time, first!.motion, second!.time, second!.motion]).toEqual([{ start: 0, end: 60 }, { start: 0, end: 60 }, { start: 60, end: 90 }, { start: 0, end: 30 }]);
    expect([...first!.values]).toEqual([["ImagePosition", { numbers: [3, 4], tag: null }], ["ImageCelName", { numbers: [2], tag: "셀" }]]);
    expect(first!.curves).toEqual([
      { name: "ImagePosition", axis: 0, frames: [0, 10], values: [1, 2], leftSlopes: [5, 6], rightSlopes: [7, 8], interpolations: [], tags: [] },
      { name: "ImagePosition", axis: 1, frames: [0], values: [3], leftSlopes: [], rightSlopes: [], interpolations: [], tags: [] },
      { name: "ImageCelName", axis: null, frames: [0], values: [0], leftSlopes: [], rightSlopes: [], interpolations: ["Constant"], tags: ["가"] },
    ]);
  });

  it("구간이 없는 문서는 빈 목록이고, 시작이나 끝이 없거나 유한하지 않은 구간은 형식 오류다", () => {
    expect(readClipMotionClips(parseClipMotionDocument(encodeMotionDocument({ name: "celsysdocument" })))).toEqual([]);
    expect(clipsOf([])).toEqual([]);
    const broken: MotionNodeSpec = { name: "celsysdocument", children: [{ name: "General", children: [{ name: "ActionNodeClip" }] }] };
    expect(motionCode(() => readClipMotionClips(parseClipMotionDocument(encodeMotionDocument(broken))))).toBe("format");
    expect(motionCode(() => clipsOf([{ time: [0, Number.POSITIVE_INFINITY] }]))).toBe("format");
    expect(motionCode(() => clipsOf([{ time: [Number.NaN, 1] }]))).toBe("format");
  });

  it("단정도 문서의 경계는 프레임에 맞추고 길이 없는 구간은 버린다", () => {
    const clips = clipsOf([{ time: [2.499_999, 57.500_001] }, { time: [60, 60] }, { time: [61, 80] }]);
    // 초당 24프레임이면 한 프레임이 2.5다. 61과 80은 프레임(24.4, 32)이 아니거나 이미 프레임이다.
    expect(snapClipMotionClips(clips, 24).map(({ time }) => time)).toEqual([{ start: 2.5, end: 57.5 }, { start: 61, end: 80 }]);
    // 어긋남이 0.0001프레임 이상이면 그대로 둔다.
    expect(snapClipMotionClips(clipsOf([{ time: [2.4997, 57.5] }]), 24)[0]!.time.start).toBe(2.4997);
  });
});

describe("곡선의 값", () => {
  const curve = (overrides: Partial<ClipMotionCurve>): ClipMotionCurve => ({
    name: "Opacity",
    axis: null,
    frames: [0, 4, 8],
    values: [0, 10, 30],
    leftSlopes: [],
    rightSlopes: [],
    interpolations: [],
    tags: ["가", "나", "다"],
    ...overrides,
  });
  const at = (spec: Partial<ClipMotionCurve>, time: number) => sampleClipMotionCurve(curve(spec), time);

  it("첫 키 앞과 마지막 키 뒤는 끝 키의 값이고, 글자표는 시각을 넘지 않은 마지막 키의 것이다", () => {
    expect([-1, 0, 8, 99].map((time) => at({}, time))).toEqual([{ value: 0, tag: "가" }, { value: 0, tag: "가" }, { value: 30, tag: "다" }, { value: 30, tag: "다" }]);
    expect([3.999, 4, 7.999].map((time) => at({ interpolations: ["Constant", "Constant", "Constant"] }, time))).toEqual([
      { value: 0, tag: "가" },
      { value: 10, tag: "나" },
      { value: 10, tag: "나" },
    ]);
  });

  it("보간의 종류는 앞 키가 정한다", () => {
    const interpolations = ["Linear", "Constant", "Linear"];
    expect(at({ interpolations }, 1)!.value).toBe(2.5);
    expect(at({ interpolations }, 6)!.value).toBe(10);
    // 접선이 없으면 3s² − 2s³: s = 1/4에서 0.15625.
    expect(at({ interpolations: ["Default"] }, 1)!.value).toBeCloseTo(1.5625, 12);
    expect(at({}, 1)!.value).toBeCloseTo(1.5625, 12);
  });

  it("에르미트 보간은 앞 키의 오른쪽 접선과 뒤 키의 왼쪽 접선을 쓴다", () => {
    // s = 1/4, 길이 4: h10 = 0.140625, h11 = −0.046875. 1.5625 + 0.140625 × 4 × 2 + (−0.046875) × 4 × (−1) = 2.875.
    const slopes = { rightSlopes: [2, 50, 60], leftSlopes: [70, -1, 80] };
    expect(at({ ...slopes, interpolations: ["Hermite"] }, 1)!.value).toBeCloseTo(2.875, 12);
    expect(at(slopes, 4)!.value).toBe(10);
  });

  it("키가 없으면 null이고, 목록의 길이가 다르면 짧은 쪽까지만 본다", () => {
    expect(at({ frames: [] }, 1)).toBeNull();
    expect(at({ values: [] }, 1)).toBeNull();
    expect(at({ values: [5] }, 6)).toEqual({ value: 5, tag: "가" });
    expect(at({ tags: [] }, 6)!.tag).toBeNull();
  });

  it("키가 많아도 시각을 넘지 않은 마지막 키를 고른다", () => {
    const frames = Array.from({ length: 9 }, (_, index) => index * 10);
    const values = frames.map((frame) => frame + 1);
    const interpolations = frames.map(() => "Constant");
    for (let time = 0; time <= 95; time += 5) expect(at({ frames, values, interpolations }, time)!.value).toBe(Math.min(80, Math.floor(time / 10) * 10) + 1);
  });
});

describe("한 시각의 값", () => {
  const stored = new Map<string, ClipMotionValue>([
    ["Opacity", { numbers: [70], tag: null }],
    ["ImageCelName", { numbers: [3], tag: "저장" }],
  ]);
  const sample = (clips: readonly MotionClipSpec[], time: number, values: ReadonlyMap<string, ClipMotionValue> = stored): Readonly<Record<string, unknown>> => {
    const { active, values: result } = sampleClipMotion(clipsOf(clips), time, values);
    return { active, ...Object.fromEntries([...result].map(([name, { numbers, tag }]) => [name, tag === null ? numbers : [...numbers, tag]])) };
  };

  it("시작 이상 끝 미만에서만 보인다", () => {
    const clip: MotionClipSpec = { time: [10, 20] };
    expect([9.999, 10, 19.999, 20].map((time) => sample([clip], time).active)).toEqual([false, true, true, false]);
  });

  it("구간의 값이 저장된 값을 바꾸고, 구간에 없는 이름은 저장된 값이 남는다", () => {
    expect(sample([{ time: [0, 10], values: [{ name: "ImageCelName", value: 1, tag: "구간" }] }], 5)).toEqual({ active: true, Opacity: [70], ImageCelName: [1, "구간"] });
    expect(sample([], 5)).toEqual({ active: false, Opacity: [70], ImageCelName: [3, "저장"] });
  });

  it("타임라인의 시각을 동작의 시각으로 비례해 옮긴다", () => {
    const clip = (motion: readonly [number, number]): MotionClipSpec => ({
      time: [10, 30],
      motion,
      curves: [{ name: "ImagePosition", axis: "X", frames: [0, 100], values: [0, 100], interpolations: ["Linear", "Linear"] }],
    });
    // 구간의 1/4 지점은 동작 [20, 60]의 30이다.
    expect(sample([clip([20, 60])], 15, new Map()).ImagePosition).toEqual([30, 0]);
    // 구간 밖은 가까운 끝의 동작 시각이다.
    expect(sample([clip([20, 60])], 5, new Map()).ImagePosition).toEqual([20, 0]);
    expect(sample([clip([20, 60])], 40, new Map()).ImagePosition).toEqual([60, 0]);
  });

  it("구간 밖의 시각은 앞서 끝난 구간 가운데 가장 가까운 것, 없으면 첫 구간의 값이다", () => {
    const clips: readonly MotionClipSpec[] = [
      { time: [10, 20], values: [{ name: "Opacity", value: 1 }] },
      { time: [30, 40], values: [{ name: "Opacity", value: 2 }] },
      { time: [50, 60], values: [{ name: "Opacity", value: 3 }] },
    ];
    expect([0, 20, 25, 45, 70].map((time) => sample(clips, time).Opacity)).toEqual([[1], [1], [1], [2], [3]]);
    expect([15, 30, 59].map((time) => sample(clips, time))).toMatchObject([{ active: true, Opacity: [1] }, { active: true, Opacity: [2] }, { active: true, Opacity: [3] }]);
  });

  it("한 값짜리 곡선은 키의 시각보다 0.001 앞서도 그 키로 보고, 두 값짜리는 그대로 본다", () => {
    const keys = { frames: [0, 5], values: [0, 9], interpolations: ["Constant", "Constant"] };
    const clip: MotionClipSpec = {
      time: [0, 10],
      values: [{ name: "Opacity", value: 0 }, { name: "ImagePosition", value: [0, 0] }],
      curves: [{ name: "Opacity", ...keys }, { name: "ImagePosition", axis: "Y", ...keys }, { name: "ImageScale", ...keys }],
    };
    expect(sample([clip], 4.9995, new Map())).toMatchObject({ Opacity: [9], ImagePosition: [0, 0], ImageScale: [9] });
    expect(sample([clip], 4.99, new Map())).toMatchObject({ Opacity: [0], ImageScale: [0] });
    expect(sample([clip], 5, new Map())).toMatchObject({ ImagePosition: [0, 9] });
  });

  it("키가 없는 곡선은 값을 바꾸지 않고, 글자표가 없는 곡선은 앞의 글자표를 남긴다", () => {
    const clip = (tags: readonly string[], frames: readonly number[]): MotionClipSpec => ({
      time: [0, 10],
      values: [{ name: "ImageCelName", value: 1, tag: "구간" }],
      curves: [{ name: "ImageCelName", frames, values: frames.map(() => 4), tags }],
    });
    expect(sample([clip([], [])], 5).ImageCelName).toEqual([1, "구간"]);
    expect(sample([clip([], [0])], 5).ImageCelName).toEqual([4, "구간"]);
    expect(sample([clip(["나"], [0])], 5).ImageCelName).toEqual([4, "나"]);
  });
});

describe("저장된 값", () => {
  const listed = (bytes: Uint8Array) => [...parseClipMotionValues(bytes)].map(([name, { numbers, tag }]) => [name, numbers, tag]);

  it("실수·정수·실수 둘을 읽고 모르는 형의 항목은 건너뛴다", () => {
    const bytes = encodeStoredValues([
      { name: "Opacity", type: 0, value: [12.5] },
      { name: "ImageCelName", tag: "셀 가", type: 2, value: [-3] },
      { name: "모름", type: 1, raw: new Uint8Array(5) },
      { name: "ImagePosition", type: 3, value: [1.25, -8] },
    ]);
    expect(listed(bytes)).toEqual([["Opacity", [12.5], null], ["ImageCelName", [-3], "셀 가"], ["ImagePosition", [1.25, -8], null]]);
    expect(listed(new Uint8Array())).toEqual([]);
    expect(listed(encodeStoredValues([]))).toEqual([]);
  });

  it("어디에서 끊겨도 형식 오류로 알린다", () => {
    const bytes = encodeStoredValues([{ name: "ImagePosition", tag: "a", type: 3, value: [1, 2] }]);
    const seen = new Set<string>();
    for (let length = 1; length < bytes.byteLength; length += 1) seen.add(motionCode(() => parseClipMotionValues(bytes.subarray(0, length))));
    expect([...seen]).toEqual(["format"]);
  });

  it("항목의 크기나 글자 수가 맞지 않으면 형식 오류다", () => {
    const bytes = encodeStoredValues([{ name: "ab", type: 2, value: [1] }]);
    const changed = (at: number, value: number): ClipMotionErrorCode | "none" => motionCode(() => parseClipMotionValues(bytes.map((byte, index) => (index === at ? value : byte))));
    // 첫 항목의 자리(3), 개수(7), 항목 크기(11), 이름 글자 수(15), 글자표 글자 수(23), 형(27).
    expect([changed(3, 7), changed(3, 200), changed(7, 2), changed(11, 15), changed(11, 27), changed(15, 200), changed(23, 9), changed(27, 0)]).toEqual(Array.from({ length: 8 }, () => "format"));
    expect(changed(7, 1)).toBe("none");
  });
});
