import { describe, expect, it } from "vitest";

import { encodeVectorData, encodeVectorObject, type VectorObjectSpec } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { CLIP_VECTOR_BALLOON_FLAG, CLIP_VECTOR_OBJECT_FLAG, CLIP_VECTOR_POINT_VALUE, type ClipVectorObject } from "../chunked-sqlite-document";
import { CLIP_VECTOR_DOCUMENT_LIMITS, CLIP_VECTOR_LIMITS, parseClipVectorData } from "../chunked-sqlite-vector";

const codes = (issues: readonly { readonly code: string }[]): string[] => issues.map((issue) => issue.code);
/** 종류별 칸만 뽑는다. */
const classFields = ({ kind, brushStyleId, brushSize, fillStyleId, lineSize, balloonFlags, seed }: ClipVectorObject) => ({ kind, brushStyleId, brushSize, fillStyleId, lineSize, balloonFlags, seed });
const NO_CLASS_FIELDS = { brushStyleId: null, brushSize: null, fillStyleId: null, lineSize: null, balloonFlags: null, seed: null };

describe("parseClipVectorData: 머리와 점", () => {
  it("획 객체의 공통 칸·획 칸·점을 읽는다(색은 상위 8비트만)", () => {
    const data = encodeVectorData([
      {
        flags: 0x11,
        bounds: [-3, 4, 50, 60],
        mainColor: [10, 200, 255],
        subColor: [1, 2, 3],
        opacity: 0.75,
        brushStyleId: 12,
        brushSize: 2.5,
        seed: 0xfedcba98,
        points: [
          { x: 1.5, y: -2.25, flags: 0x2, pressure: 0.5 },
          { x: 100, y: 200, pressure: 1 },
        ],
      },
      { flags: 0x111, points: [{ x: 0, y: 0 }] },
    ]);
    const result = parseClipVectorData(data);

    expect(result.issues).toEqual([]);
    expect(result.pointCount).toBe(3);
    const [line, closed] = result.objects;
    expect(line).toMatchObject({
      kind: "stroke",
      headerSize: 88,
      commonSize: 72,
      pointSize: 88,
      commonPointSize: 88,
      flags: 0x11,
      closed: false,
      bounds: { left: -3, top: 4, right: 50, bottom: 60 },
      mainColor: { r: 10, g: 200, b: 255 },
      subColor: { r: 1, g: 2, b: 3 },
      opacity: 0.75,
      redraw: null,
      brushStyleId: 12,
      brushSize: 2.5,
      fillStyleId: null,
      lineSize: null,
      balloonFlags: null,
      seed: 0xfedcba98,
    });
    expect([...line!.points.x]).toEqual([1.5, 100]);
    expect([...line!.points.y]).toEqual([-2.25, 200]);
    expect([...line!.points.flags]).toEqual([0x2, 0]);
    expect([...line!.points.pressure]).toEqual([0.5, 1]);
    expect(closed).toMatchObject({ flags: 0x111, closed: true });
    expect(closed!.points.count).toBe(1);
  });

  // 30차 개정: 공통 머리 뒤의 칸은 종류마다 다르다. 공통 머리가 76이면(CSP 5.1.5) 그 앞에 u32 하나가 더 있다.
  const strokeCells: VectorObjectSpec = { kind: "stroke", brushStyleId: 7, brushSize: 1.25, seed: 0x80000001 };
  const fillCells: VectorObjectSpec = { kind: "fill", fillStyleId: 0x90000002 };
  const balloonCells: VectorObjectSpec = { kind: "balloon", balloonFlags: 0x80000411, brushStyleId: 3, fillStyleId: 4, lineSize: 6.5, seed: 0xf0000005 };
  const expectedCells = [
    { ...NO_CLASS_FIELDS, kind: "stroke", brushStyleId: 7, brushSize: 1.25, seed: 0x80000001 },
    { ...NO_CLASS_FIELDS, kind: "fill", fillStyleId: 0x90000002 },
    { ...NO_CLASS_FIELDS, kind: "balloon", balloonFlags: 0x80000411, brushStyleId: 3, fillStyleId: 4, lineSize: 6.5, seed: 0xf0000005 },
  ];
  it.each([
    ["공통 머리 72(R0)", 72, [88, 76, 96], undefined, null],
    ["공통 머리 76(CSP 5.1.5)", 76, [92, 80, 100], 0x80000003, 0x80000003],
    ["공통 머리 84(76보다 큰 크기도 종류별 칸을 그 뒤에서 읽는다)", 84, [100, 88, 108], 9, 9],
  ] as const)("%s: 종류별 칸은 공통 머리 뒤에 있고 종류는 머리 크기의 차이로 짐작한다", (_name, commonSize, headerSizes, redraw, expectedRedraw) => {
    const specs = [strokeCells, fillCells, balloonCells].map((cells) => ({ ...cells, commonSize, ...(redraw === undefined ? {} : { redraw }), points: [{ x: 1, y: 2 }] }));
    const result = parseClipVectorData(encodeVectorData(specs));

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.headerSize, object.commonSize, object.redraw])).toEqual(headerSizes.map((headerSize) => [headerSize, commonSize, expectedRedraw]));
    expect(result.objects.map(classFields)).toEqual(expectedCells);
    expect(result.objects.map((object) => [...object.points.x, ...object.points.y])).toEqual([[1, 2], [1, 2], [1, 2]]);
  });

  it("종류를 주면 머리 크기로 짐작하지 않고 그 종류의 칸을 읽으며, 남는 머리 바이트는 건너뛴다", () => {
    // 머리 96은 짐작하면 말풍선(24바이트)이지만 획 목록에 있으면 획 칸 16바이트를 읽고 8바이트를 건너뛴다.
    const data = encodeVectorData([{ ...strokeCells, headerSize: 96, points: [{ x: 5, y: 6 }] }, { ...strokeCells, points: [{ x: 7, y: 8 }] }]);

    const asStroke = parseClipVectorData(data, CLIP_VECTOR_LIMITS, undefined, { kind: "stroke" });
    expect(asStroke.issues).toEqual([]);
    expect(asStroke.objects.map(classFields)).toEqual([expectedCells[0], expectedCells[0]]);
    expect(asStroke.objects.map((object) => [...object.points.x])).toEqual([[5], [7]]);
    expect(parseClipVectorData(data).objects.map((object) => object.kind)).toEqual(["balloon", "stroke"]);

    // 칸이 종류보다 작으면 그 객체에서 멈춘다.
    const asBalloon = parseClipVectorData(data, CLIP_VECTOR_LIMITS, undefined, { kind: "balloon" });
    expect(asBalloon.objects).toHaveLength(1);
    expect(asBalloon.issues).toEqual([{ code: "clip-vector-header-unexpected", message: "객체 2(위치 184): 머리 크기 88로는 공통 머리 72바이트와 말풍선 칸 24바이트를 담지 못한다" }]);
  });

  it("짐작할 수 없는 머리 크기는 종류가 null이고 공통 칸과 점만 읽는다", () => {
    const result = parseClipVectorData(encodeVectorData([{ headerSize: 72, points: [{ x: 1, y: 2 }] }, { headerSize: 92, points: [{ x: 3, y: 4 }] }, { headerSize: 2000, points: [] }]));

    expect(result.issues).toEqual([]);
    expect(result.objects.map(classFields)).toEqual(Array.from({ length: 3 }, () => ({ ...NO_CLASS_FIELDS, kind: null })));
    expect(result.objects.map((object) => [object.headerSize, [...object.points.x]])).toEqual([
      [72, [1]],
      [92, [3]],
      [2000, []],
    ]);
  });

  it("닫힌 모양은 종류와 상관없이 플래그 0x100으로만 정한다(0x1000과 말풍선 플래그는 보지 않는다)", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { kind: "balloon", balloonFlags: 0x130, flags: 0x188, points: [{ x: 0, y: 0 }] },
        { kind: "balloon", balloonFlags: 0x130, flags: 0xffffeff, points: [] },
        { kind: "balloon", balloonFlags: 0x410, flags: 0x1088, points: [] },
        { flags: 0x2181, points: [] },
        { flags: 0x3081, points: [] },
        { kind: "fill", flags: 0x102, points: [] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.flags, object.closed])).toEqual([
      [0x188, true],
      [0xffffeff, false],
      [0x1088, false],
      [0x2181, true],
      [0x3081, false],
      [0x102, true],
    ]);
  });

  it("점 크기 104·120에서도 다음 점과 다음 객체는 점 크기만큼 건너뛴 곳에서 읽는다", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { pointSize: 104, points: [{ x: 1, y: 2, pressure: 0.25 }, { x: 3, y: 4 }] },
        { pointSize: 120, points: [{ x: 5, y: 6 }] },
        { pointSize: 93, points: [{ x: 9, y: 10 }, { x: 11, y: 12 }] },
        { points: [{ x: 7, y: 8 }] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.pointSize, [...object.points.x], [...object.points.y]])).toEqual([
      [104, [1, 3], [2, 4]],
      [120, [5], [6]],
      [93, [9, 11], [10, 12]],
      [88, [7], [8]],
    ]);
    expect(result.objects[0]!.points.pressure[0]).toBe(0.25);
  });

  it("조종점 수는 점 크기가 아니라 곡선 종류가 정한다: 2차 베지에 하나(x, y), 3차 베지에 둘(x1, y1, x2, y2), 꺾은선·스플라인과 점 없는 객체는 null이다", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { pointSize: 104, flags: 0x21, points: [{ x: 0, y: 0, controls: [5, -6.5] }, { x: 10, y: 0, controls: [0, 0] }] },
        { kind: "balloon", pointSize: 120, flags: 0x1148, points: [{ x: 1, y: 2, controls: [3, 4, 5, 6] }, { x: 7, y: 8, controls: [9, 10, 11, 12.5] }] },
        { points: [{ x: 1, y: 1 }] },
        { pointSize: 104, flags: 0x20, points: [] },
        // 점 크기가 커도 꺾은선·스플라인이면 조종점이 없고, 2차 베지에면 앞의 하나만 읽는다.
        { pointSize: 120, flags: 0x11, points: [{ x: 2, y: 2, controls: [1, 2, 3, 4] }] },
        { pointSize: 120, flags: 0x2081, points: [{ x: 3, y: 3, controls: [1, 2, 3, 4] }] },
        { pointSize: 120, flags: 0x21, points: [{ x: 4, y: 4, controls: [1, 2, 3, 4] }, { x: 5, y: 5, controls: [5, 6, 7, 8] }] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => (object.points.controls === null ? null : [...object.points.controls]))).toEqual([
      [5, -6.5, 0, 0],
      [3, 4, 5, 6, 9, 10, 11, 12.5],
      null,
      null,
      null,
      null,
      [1, 2, 5, 6],
    ]);
    // 조종점을 읽어도 앞 40바이트의 값과 다음 객체의 자리는 그대로다.
    expect([...result.objects[1]!.points.x]).toEqual([1, 7]);
    expect([...result.objects[2]!.points.x]).toEqual([1]);
  });

  it("조종점은 점 시작에서 점 공통 크기만큼 뒤에서 읽는다(88보다 커도 된다)", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { commonPointSize: 96, pointSize: 112, flags: 0x20, points: [{ x: 1, y: 2, controls: [3, 4] }, { x: 5, y: 6, controls: [7, 8] }] },
        { commonPointSize: 96, pointSize: 136, flags: 0x40, points: [{ x: 9, y: 10, controls: [11, 12, 13, 14] }] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.commonPointSize, [...object.points.x], [...object.points.controls!]])).toEqual([
      [96, [1, 5], [3, 4, 7, 8]],
      [96, [9], [11, 12, 13, 14]],
    ]);
  });

  it("곡선 종류는 플래그 0x20·0x40·0x80 순서로 처음 있는 비트를 따르고 셋 다 없으면 꺾은선이다(0x10은 보지 않는다)", () => {
    const flags = [0x80, 0x40, 0x10, 0x20, 0x11, 0x1148, 0xc0, 0x50, 0x30, 0xf0, 0x90, 0, 0x100f, 0xff8f];
    const result = parseClipVectorData(encodeVectorData(flags.map((value) => ({ flags: value, points: [] }))));

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => object.curve)).toEqual([
      "spline",
      "cubic-bezier",
      "polyline",
      "quadratic-bezier",
      "polyline",
      "cubic-bezier",
      "cubic-bezier",
      "cubic-bezier",
      "quadratic-bezier",
      "quadratic-bezier",
      "spline",
      "polyline",
      "polyline",
      "spline",
    ]);
  });

  it("앞에 `u32 0, u32 나머지 길이`가 남은 입력도 같은 결과이고, 빈 입력과 점 없는 객체도 받는다", () => {
    const objects = [{ points: [{ x: 1, y: 1 }] }, { headerSize: 96, points: [] }];
    expect(parseClipVectorData(encodeVectorData(objects, { lengthPrefix: true }))).toEqual(parseClipVectorData(encodeVectorData(objects)));
    expect(parseClipVectorData(new Uint8Array(0))).toEqual({ objects: [], pointCount: 0, issues: [] });
    const empty = parseClipVectorData(encodeVectorData([{ points: [] }, { headerSize: 96, points: [] }]));
    expect(empty.objects[0]!.points.count).toBe(0);
    expect(empty.objects[0]!.points.x).toHaveLength(0);
    // 점 없는 객체는 얼린 빈 점 묶음 하나를 함께 쓴다.
    expect(empty.objects[1]!.points).toBe(empty.objects[0]!.points);
    expect(Object.isFrozen(empty.objects[0]!.points)).toBe(true);
    const { x, y, flags, pressure } = empty.objects[0]!.points;
    expect([x.length, y.length, flags.length, pressure.length]).toEqual([0, 0, 0, 0]);
    // 다른 호출(다른 목록·결과)과는 함께 쓰지 않는다: 한 결과의 버퍼를 넘겨도 다른 결과가 영향을 받지 않는다.
    const other = parseClipVectorData(encodeVectorData([{ points: [] }]));
    expect(other.objects[0]!.points).not.toBe(empty.objects[0]!.points);
  });

  it("길이 접두로 보이는 8바이트는 둘째 값이 정확히 나머지 길이일 때만 건너뛴다", () => {
    const body = encodeVectorData([{ points: [{ x: 1, y: 1 }] }]);
    const almost = new Uint8Array(8 + body.byteLength);
    new DataView(almost.buffer).setUint32(4, body.byteLength + 1, false);
    almost.set(body, 8);

    const result = parseClipVectorData(almost);
    expect(result.objects).toEqual([]);
    expect(codes(result.issues)).toEqual(["clip-vector-header-unexpected"]);
  });
});

describe("parseClipVectorData: 점의 나머지 칸(27차·30차 개정)", () => {
  const KEYS = ["tilt", "velocity", "angle", "fade", "width", "opacity", "cornerLength", "cornerX", "cornerY", "stampOffset"] as const;
  // 칸마다 다른 값. 0.6111…은 R0에 흔한 기울기 55도 ÷ 90이고 f32로 바뀌므로 기대값도 Math.fround로 맞춘다.
  const first = [55 / 90, 0.25, 315, 0.383, 0.736, 0.5, 6.894, Math.SQRT1_2, -Math.SQRT1_2, 0.333];
  const second = [0.4, 1, 0, 1, 2.2, 0.1939, 0, 0, 0, 15.79];

  it("pointDetails가 참이면 +40~+76의 실수 10개를 점 순서로 잇고 +80은 u32, +84는 i32로 읽는다(조종점·필압과 섞이지 않는다)", () => {
    const data = encodeVectorData([
      {
        pointSize: 104,
        flags: 0x20,
        points: [
          { x: 1, y: 2, flags: 0x2, pressure: 0.5, segment: [-1, 2, 0x7fffffff, 4], controls: [3, 4], details: { values: first, randomState: 0xfedcba98, tipCounter: -2 } },
          { x: 5, y: 6, flags: 0x1000, pressure: 1, segment: [5, -6, 7, -0x80000000], controls: [7, 8], details: { values: second, randomState: 1, tipCounter: 7 } },
        ],
      },
    ]);
    const result = parseClipVectorData(data, CLIP_VECTOR_LIMITS, undefined, { pointDetails: true });

    expect(result.issues).toEqual([]);
    const points = result.objects[0]!.points;
    const details = points.details!;
    expect(details.values).toHaveLength(2 * CLIP_VECTOR_POINT_VALUE.stride);
    [first, second].forEach((spec, point) => {
      for (const [index, key] of KEYS.entries()) {
        expect(CLIP_VECTOR_POINT_VALUE[key]).toBe(index);
        expect(details.values[point * CLIP_VECTOR_POINT_VALUE.stride + CLIP_VECTOR_POINT_VALUE[key]]).toBe(Math.fround(spec[index]!));
      }
    });
    expect([...details.randomState]).toEqual([0xfedcba98, 1]);
    expect([...details.tipCounter]).toEqual([-2, 7]);
    // 구간 사각형(+16~+31)은 부호 있는 정수 넷을 점 순서로 잇는다(30차 개정).
    expect([...details.segmentBounds]).toEqual([-1, 2, 0x7fffffff, 4, 5, -6, 7, -0x80000000]);
    expect([...points.controls!]).toEqual([3, 4, 7, 8]);
    expect([...points.pressure]).toEqual([0.5, 1]);
    expect([...points.flags]).toEqual([0x2, 0x1000]);
  });

  it("기본은 details가 null이고, 요청하면 쓰지 않은 바이트도 그대로 옮기며 점 없는 객체의 얼린 빈 묶음도 빈 배열 넷을 가진다", () => {
    const objects = [{ points: [{ x: 1, y: 1 }] }, { points: [] }, { headerSize: 96, points: [] }];
    const plain = parseClipVectorData(encodeVectorData(objects));
    expect(plain.objects.map((object) => object.points.details)).toEqual([null, null, null]);

    const detailed = parseClipVectorData(encodeVectorData(objects), CLIP_VECTOR_LIMITS, undefined, { pointDetails: true });
    // 인코더는 쓰지 않은 칸을 0x5a로 채운다. 판독기는 기본값을 지어내지 않고 바이트를 그대로 읽는다.
    const filler = new DataView(new Uint8Array([0x5a, 0x5a, 0x5a, 0x5a]).buffer);
    const details = detailed.objects[0]!.points.details!;
    expect([...details.values]).toEqual(Array.from({ length: CLIP_VECTOR_POINT_VALUE.stride }, () => filler.getFloat32(0, false)));
    expect([...details.randomState]).toEqual([0x5a5a5a5a]);
    expect([...details.tipCounter]).toEqual([0x5a5a5a5a]);
    expect([...details.segmentBounds]).toEqual([0, 0, 0, 0]);
    const empty = detailed.objects[1]!.points;
    expect(detailed.objects[2]!.points).toBe(empty);
    expect(Object.isFrozen(empty.details)).toBe(true);
    expect([empty.details!.segmentBounds.length, empty.details!.values.length, empty.details!.randomState.length, empty.details!.tipCounter.length]).toEqual([0, 0, 0, 0]);
    // 나머지 결과(좌표·필압·플래그·조종점·객체 칸)는 요청과 상관없이 같다.
    const strip = (result: typeof plain) => result.objects.map((object) => ({ ...object, points: { ...object.points, details: null } }));
    expect(strip(detailed)).toEqual(strip(plain));
  });

  it("모서리 길이가 1e-8보다 작으면 모서리 방향을 0으로 읽는다(CSP는 f32를 넓혀 견준다. NaN은 그대로 둔다)", () => {
    // f32로 저장한 1e-8은 9.9999999392e-9라 경계보다 작고, 그 다음 f32는 경계보다 크다.
    const nextFloat = Math.fround(1.0000000827e-8);
    expect([Math.fround(1e-8) < 1e-8, nextFloat > 1e-8]).toEqual([true, true]);
    const lengths = [0, -1, Math.fround(1e-8), nextFloat, 3, Number.NaN];
    const data = encodeVectorData([{ points: lengths.map((length) => ({ x: 0, y: 0, details: { values: [1, 1, 1, 1, 1, 1, length, 0.25, -0.5, 9] } })) }]);
    const { values } = parseClipVectorData(data, CLIP_VECTOR_LIMITS, undefined, { pointDetails: true }).objects[0]!.points.details!;

    const corner = (point: number) => [...values.subarray(point * CLIP_VECTOR_POINT_VALUE.stride + CLIP_VECTOR_POINT_VALUE.cornerLength, (point + 1) * CLIP_VECTOR_POINT_VALUE.stride)];
    expect(lengths.map((_length, point) => corner(point))).toEqual([
      [0, 0, 0, 9],
      [-1, 0, 0, 9],
      [Math.fround(1e-8), 0, 0, 9],
      [nextFloat, 0.25, -0.5, 9],
      [3, 0.25, -0.5, 9],
      [Number.NaN, 0.25, -0.5, 9],
    ]);
  });
});

describe("parseClipVectorData: 어긋난 입력", () => {
  const good = { points: [{ x: 1, y: 1 }] };

  it("칸이 겹치는 머리는 그 객체에서 멈추고 앞의 객체는 쓴다", () => {
    const cases: Array<[VectorObjectSpec, string]> = [
      [{ commonSize: 71, headerSize: 88 }, "공통 머리 크기 71로는 칸이 겹친다(72이거나 76 이상이어야 한다)"],
      [{ commonSize: 73, headerSize: 88 }, "공통 머리 크기 73로는 칸이 겹친다(72이거나 76 이상이어야 한다)"],
      [{ commonSize: 75, headerSize: 88 }, "공통 머리 크기 75로는 칸이 겹친다(72이거나 76 이상이어야 한다)"],
      [{ commonSize: -72, headerSize: 88 }, "공통 머리 크기 -72로는 칸이 겹친다(72이거나 76 이상이어야 한다)"],
      [{ commonSize: 76, headerSize: 75 }, "머리 크기 75로는 공통 머리 76바이트를 담지 못한다"],
      [{ headerSize: 71 }, "머리 크기 71로는 공통 머리 72바이트를 담지 못한다"],
      [{ pointCountOverride: -1 }, "점 수 -1가 음수다"],
      [{ pointSize: 87 }, "점 크기 87·점 공통 크기 88로는 점(공통 88바이트와 조종점 0바이트)이 겹친다"],
      [{ commonPointSize: 87 }, "점 크기 88·점 공통 크기 87로는 점(공통 88바이트와 조종점 0바이트)이 겹친다"],
      [{ commonPointSize: 89 }, "점 크기 88·점 공통 크기 89로는 점(공통 88바이트와 조종점 0바이트)이 겹친다"],
      [{ flags: 0x20, pointSize: 103 }, "점 크기 103·점 공통 크기 88로는 점(공통 88바이트와 조종점 16바이트)이 겹친다"],
      [{ flags: 0x40, pointSize: 119 }, "점 크기 119·점 공통 크기 88로는 점(공통 88바이트와 조종점 32바이트)이 겹친다"],
      [{ flags: 0x40, commonPointSize: 96, pointSize: 127 }, "점 크기 127·점 공통 크기 96로는 점(공통 88바이트와 조종점 32바이트)이 겹친다"],
    ];
    for (const [bad, message] of cases) {
      const result = parseClipVectorData(encodeVectorData([good, { ...good, ...bad }]));
      expect(result.objects).toHaveLength(1);
      expect(result.issues).toEqual([{ code: "clip-vector-header-unexpected", message: `객체 2(위치 176): ${message}` }]);
    }
  });

  it("종류마다 머리가 종류별 칸을 담는 가장 작은 크기까지 받고 1바이트 모자라면 멈춘다", () => {
    for (const [kind, name, bytes] of [["stroke", "획", 16], ["fill", "채움", 4], ["balloon", "말풍선", 24]] as const) {
      for (const commonSize of [72, 76]) {
        const read = (headerSize: number) => parseClipVectorData(encodeVectorData([{ kind, commonSize, headerSize, points: [] }]), CLIP_VECTOR_LIMITS, undefined, { kind });
        expect(read(commonSize + bytes)).toMatchObject({ objects: [{ kind }], issues: [] });
        expect(read(commonSize + bytes - 1)).toEqual({
          objects: [],
          pointCount: 0,
          issues: [
            { code: "clip-vector-header-unexpected", message: `객체 1(위치 0): 머리 크기 ${commonSize + bytes - 1}로는 공통 머리 ${commonSize}바이트와 ${name} 칸 ${bytes}바이트를 담지 못한다` },
          ],
        });
      }
    }
  });

  it("점이 없는 객체의 점 크기와 점 공통 크기는 보지 않는다(CSP 5.1.5는 0을 쓴다)", () => {
    const result = parseClipVectorData(encodeVectorData([{ pointSize: 0, commonPointSize: 0, flags: 0x40, points: [] }, { pointSize: -5, commonPointSize: 3, points: [] }, good]));

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.pointSize, object.commonPointSize, object.points.count, object.points.controls])).toEqual([
      [0, 0, 0, null],
      [-5, 3, 0, null],
      [88, 88, 1, null],
    ]);
  });

  it("머리나 점을 읽을 바이트가 모자라면 잘렸다고 알린다", () => {
    const one = encodeVectorObject(good);
    const truncated = (length: number) => parseClipVectorData(new Uint8Array([...one, ...encodeVectorObject(good).subarray(0, length)]));

    expect(truncated(71).issues).toEqual([{ code: "clip-vector-data-truncated", message: "객체 2(위치 176): 머리(72바이트 이상)를 읽을 바이트가 71바이트뿐이다" }]);
    expect(truncated(87).issues).toEqual([{ code: "clip-vector-data-truncated", message: "객체 2(위치 176): 머리 88바이트를 읽을 바이트가 87바이트뿐이다" }]);
    expect(truncated(175).issues).toEqual([{ code: "clip-vector-data-truncated", message: "객체 2(위치 176): 점 1개(88바이트)가 남은 87바이트를 넘는다" }]);
    expect(truncated(176).issues).toEqual([]);
    expect(parseClipVectorData(encodeVectorData([{ ...good, pointCountOverride: 2 }])).issues).toEqual([
      { code: "clip-vector-data-truncated", message: "객체 1(위치 0): 점 2개(176바이트)가 남은 88바이트를 넘는다" },
    ]);
  });

  it("객체 수와 객체당 점 수의 한도를 지킨다(한도와 같으면 읽는다)", () => {
    const three = encodeVectorData([good, good, good]);
    expect(parseClipVectorData(three, { ...CLIP_VECTOR_LIMITS, maxObjectsPerList: 3 }).issues).toEqual([]);
    const capped = parseClipVectorData(three, { ...CLIP_VECTOR_LIMITS, maxObjectsPerList: 2 });
    expect(capped.objects).toHaveLength(2);
    expect(capped.issues).toEqual([{ code: "clip-vector-objects-exceeded", message: "객체가 2개를 넘어 나머지는 읽지 않았다" }]);

    const twoPoints = encodeVectorData([{ points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] }]);
    expect(parseClipVectorData(twoPoints, { ...CLIP_VECTOR_LIMITS, maxPointsPerObject: 2 }).objects).toHaveLength(1);
    expect(parseClipVectorData(twoPoints, { ...CLIP_VECTOR_LIMITS, maxPointsPerObject: 1 })).toEqual({
      objects: [],
      pointCount: 0,
      issues: [{ code: "clip-vector-points-exceeded", message: "객체 1(위치 0): 점이 2개로 객체당 한도 1개를 넘어 이 객체부터 읽지 않았다" }],
    });
  });

  it("손상된 점 수는 객체당 한도·문서 몫보다 먼저 잘린 데이터로 알린다", () => {
    const count = 0x01000001;
    const corrupted = encodeVectorData([{ ...good, pointCountOverride: count }]);
    const truncated = { code: "clip-vector-data-truncated", message: `객체 1(위치 0): 점 ${count}개(${count * 88}바이트)가 남은 88바이트를 넘는다` };

    expect(parseClipVectorData(corrupted).issues).toEqual([truncated]);
    expect(parseClipVectorData(corrupted, { ...CLIP_VECTOR_LIMITS, maxPointsPerObject: 1 }, { objects: 10, points: 0 }).issues).toEqual([truncated]);
  });

  it("객체 수 한도와 몫은 바이트가 다 있는 객체에만 적용한다(한도 뒤의 망가진 꼬리는 형식 오류로 알린다)", () => {
    const one = encodeVectorObject(good);
    const tail = new Uint8Array([...one, 0xee, 0xee, 0xee, 0xee, 0xee]);
    const brokenNext = encodeVectorData([good, { ...good, headerSize: 88, commonSize: 70 }]);

    expect(codes(parseClipVectorData(tail, CLIP_VECTOR_LIMITS, { objects: 1, points: 10 }).issues)).toEqual(["clip-vector-data-truncated"]);
    expect(codes(parseClipVectorData(tail, { ...CLIP_VECTOR_LIMITS, maxObjectsPerList: 1 }).issues)).toEqual(["clip-vector-data-truncated"]);
    expect(codes(parseClipVectorData(brokenNext, CLIP_VECTOR_LIMITS, { objects: 1, points: 10 }).issues)).toEqual(["clip-vector-header-unexpected"]);
    expect(codes(parseClipVectorData(brokenNext, { ...CLIP_VECTOR_LIMITS, maxObjectsPerList: 1 }).issues)).toEqual(["clip-vector-header-unexpected"]);
  });

  it("문서 몫(객체 수·점 수)을 넘는 객체부터 읽지 않는다(몫과 같으면 읽는다)", () => {
    const two = encodeVectorData([good, good]);

    expect(parseClipVectorData(two, CLIP_VECTOR_LIMITS, { objects: 2, points: 2 })).toMatchObject({ pointCount: 2, issues: [] });
    expect(parseClipVectorData(two, CLIP_VECTOR_LIMITS, { objects: 1, points: 10 })).toMatchObject({
      pointCount: 1,
      issues: [{ code: "clip-vector-object-budget-exceeded", message: "객체 2(위치 176): 객체 수가 문서 한도를 넘어 이 객체부터 읽지 않았다" }],
    });
    expect(parseClipVectorData(two, CLIP_VECTOR_LIMITS, { objects: 10, points: 1 })).toMatchObject({
      pointCount: 1,
      issues: [{ code: "clip-vector-point-budget-exceeded", message: "객체 2(위치 176): 점 수가 문서 한도를 넘어 이 객체부터 읽지 않았다" }],
    });
    // 점 없는 객체도 객체 몫을 쓴다.
    const empties = encodeVectorData([{ points: [] }, { points: [] }]);
    expect(parseClipVectorData(empties, CLIP_VECTOR_LIMITS, { objects: 1, points: 0 })).toMatchObject({ pointCount: 0, issues: [{ code: "clip-vector-object-budget-exceeded" }] });
  });

  it("바이트 하나를 바꾸거나 자른 입력에서 정해진 진단 외의 예외가 없다", () => {
    const base = encodeVectorData([
      { kind: "balloon", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
      { pointSize: 104, flags: 0x20, points: [{ x: 5, y: 6 }] },
      { kind: "fill", commonSize: 76, points: [] },
    ]);
    // 점 수가 깨져도 바이트가 모자라 잘린 데이터로 알리므로 한도 진단(points-exceeded)은 나오지 않는다.
    const allowed = new Set(["clip-vector-header-unexpected", "clip-vector-data-truncated", "clip-vector-objects-exceeded", "clip-vector-data-invalid"]);
    for (let at = 0; at < base.byteLength; at += 1) {
      for (const value of [0x00, 0xff, base[at]! ^ 0x01]) {
        const mutated = base.slice();
        mutated[at] = value;
        const result = parseClipVectorData(mutated, { ...CLIP_VECTOR_LIMITS, maxPointsPerObject: 1024 });
        expect(result.issues.every((issue) => allowed.has(issue.code))).toBe(true);
      }
    }
    for (let length = 0; length <= base.byteLength; length += 1) {
      const result = parseClipVectorData(base.subarray(0, length));
      expect(result.issues.every((issue) => allowed.has(issue.code))).toBe(true);
    }
  });
});

describe("parseClipVectorData: 경계", () => {
  it("기본 한도와 플래그 값은 설계 문서에 적은 값이다", () => {
    expect(CLIP_VECTOR_LIMITS).toEqual({ maxObjectsPerList: 262_144, maxPointsPerObject: 1_048_576 });
    expect(CLIP_VECTOR_DOCUMENT_LIMITS).toEqual({ maxLists: 65_536, maxObjects: 262_144, maxPoints: 4_194_304, maxInlineBytes: 268_435_456 });
    expect(CLIP_VECTOR_OBJECT_FLAG).toEqual({
      stroke: 0x1,
      fill: 0x2,
      ruler: 0x4,
      balloon: 0x8,
      polyline: 0x10,
      quadraticBezier: 0x20,
      cubicBezier: 0x40,
      spline: 0x80,
      closed: 0x100,
      cornerMode: 0x1000,
      saved: 0xffffff,
    });
    expect(CLIP_VECTOR_BALLOON_FLAG).toEqual({ tail: 0x1, linked: 0x2, outline: 0x10, noFill: 0x40, merge: 0x100, ownFill: 0x200, frame: 0x400, noSnap: 0x1000 });
    expect([CLIP_VECTOR_OBJECT_FLAG, CLIP_VECTOR_BALLOON_FLAG, CLIP_VECTOR_DOCUMENT_LIMITS].every(Object.isFrozen)).toBe(true);
  });

  it("길이 접두(8바이트)만 있으면 빈 목록이다", () => {
    expect(parseClipVectorData(new Uint8Array(8))).toEqual({ objects: [], pointCount: 0, issues: [] });
  });

  it("길이 접두의 길이가 16 MiB를 넘어도 접두로 알아본다", () => {
    const data = new Uint8Array(8 + 2 ** 24);
    new DataView(data.buffer).setUint32(4, 2 ** 24, false);

    expect(parseClipVectorData(data).issues.map((issue) => issue.message)).toEqual(["객체 1(위치 8): 공통 머리 크기 0로는 칸이 겹친다(72이거나 76 이상이어야 한다)"]);
  });

  it("남은 바이트가 정확히 72바이트면 머리 크기까지 본 뒤 모자란다고 알린다", () => {
    const one = encodeVectorObject({ points: [{ x: 1, y: 1 }] });
    const data = new Uint8Array([...one, ...encodeVectorObject({ points: [{ x: 1, y: 1 }] }).subarray(0, 72)]);

    expect(parseClipVectorData(data).issues).toEqual([{ code: "clip-vector-data-truncated", message: "객체 2(위치 176): 머리 88바이트를 읽을 바이트가 72바이트뿐이다" }]);
  });

  it("NaN·Infinity가 들어간 점 좌표·필압·조종점·투명도는 거부한다", () => {
    const nanPoint = encodeVectorObject({ points: [{ x: Number.NaN, y: 1 }] });
    expect(parseClipVectorData(nanPoint)).toMatchObject({ objects: [], issues: [{ code: "clip-vector-data-invalid" }] });

    const infPressure = encodeVectorObject({ points: [{ x: 1, y: 2, pressure: Number.POSITIVE_INFINITY }] });
    expect(parseClipVectorData(infPressure)).toMatchObject({ objects: [], issues: [{ code: "clip-vector-data-invalid" }] });

    const infControl = encodeVectorObject({ flags: 0x20, pointSize: 104, points: [{ x: 1, y: 2, controls: [Number.NEGATIVE_INFINITY, 0] }] });
    expect(parseClipVectorData(infControl)).toMatchObject({ objects: [], issues: [{ code: "clip-vector-data-invalid" }] });

    const nanOpacity = encodeVectorObject({ opacity: Number.NaN, points: [{ x: 1, y: 2 }] });
    expect(parseClipVectorData(nanOpacity)).toMatchObject({ objects: [], issues: [{ code: "clip-vector-data-invalid" }] });
  });
});
