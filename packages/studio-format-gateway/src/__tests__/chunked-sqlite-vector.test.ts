import { describe, expect, it } from "vitest";

import { encodeVectorData, encodeVectorObject } from "../../../../tests/corpus/formats/chunked-sqlite-vector-fixtures";
import { CLIP_VECTOR_POINT_VALUE } from "../chunked-sqlite-document";
import { CLIP_VECTOR_DOCUMENT_LIMITS, CLIP_VECTOR_LIMITS, CLIP_VECTOR_SHAPE_TYPES, parseClipVectorData } from "../chunked-sqlite-vector";

const codes = (issues: readonly { readonly code: string }[]): string[] => issues.map((issue) => issue.code);

describe("parseClipVectorData: 머리와 점", () => {
  it("머리 88 객체의 공통 칸·브러시 설정·점을 읽는다(색은 상위 8비트만)", () => {
    const data = encodeVectorData([
      {
        flags: 0x11,
        bounds: [-3, 4, 50, 60],
        mainColor: [10, 200, 255],
        subColor: [1, 2, 3],
        opacity: 0.75,
        brushStyleId: 12,
        brushSize: 2.5,
        points: [
          { x: 1.5, y: -2.25, flags: 0x2, pressure: 0.5 },
          { x: 100, y: 200, pressure: 1 },
        ],
      },
      { flags: 0x1111, points: [{ x: 0, y: 0 }] },
    ]);
    const result = parseClipVectorData(data);

    expect(result.issues).toEqual([]);
    expect(result.pointCount).toBe(3);
    const [line, closed] = result.objects;
    expect(line).toMatchObject({
      headerSize: 88,
      pointSize: 88,
      flags: 0x11,
      closed: false,
      bounds: { left: -3, top: 4, right: 50, bottom: 60 },
      mainColor: { r: 10, g: 200, b: 255 },
      subColor: { r: 1, g: 2, b: 3 },
      opacity: 0.75,
      brushStyleId: 12,
      brushSize: 2.5,
      shapeType: null,
      shapeBrushStyleIds: null,
      lineSize: null,
    });
    expect([...line!.points.x]).toEqual([1.5, 100]);
    expect([...line!.points.y]).toEqual([-2.25, 200]);
    expect([...line!.points.flags]).toEqual([0x2, 0]);
    expect([...line!.points.pressure]).toEqual([0.5, 1]);
    expect(closed).toMatchObject({ flags: 0x1111, closed: true });
    expect(closed!.points.count).toBe(1);
  });

  it("머리 96은 도형 종류·브러시 설정 둘·선 크기를 읽는다(말풍선·꼬리·컷 틀)", () => {
    const shapes = [CLIP_VECTOR_SHAPE_TYPES.balloon, CLIP_VECTOR_SHAPE_TYPES.tail[1], CLIP_VECTOR_SHAPE_TYPES.frame];
    const data = encodeVectorData(shapes.map((shapeType, index) => ({ headerSize: 96, flags: 0x3188, shapeType, shapeBrushStyleIds: [index, 40 + index] as const, lineSize: 3 + index, points: [{ x: index, y: index }] })));
    const result = parseClipVectorData(data);

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.shapeType, object.shapeBrushStyleIds, object.lineSize, object.brushStyleId, object.brushSize])).toEqual([
      [0x130, [0, 40], 3, null, null],
      [0x311, [1, 41], 4, null, null],
      [0x410, [2, 42], 5, null, null],
    ]);
  });

  it("말풍선·꼬리·컷 틀은 0x1000이 없어도 닫힌 모양이고(타원 말풍선 0x188), 다른 도형과 획은 0x1000으로만 정한다", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.balloon, flags: 0x188, points: [{ x: 0, y: 0 }] },
        { headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.tail[0], flags: 0, points: [] },
        { headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.tail[1], flags: 0, points: [] },
        { headerSize: 96, shapeType: CLIP_VECTOR_SHAPE_TYPES.frame, flags: 0, points: [] },
        { headerSize: 96, shapeType: 0x120, flags: 0xfff, points: [] },
        { headerSize: 96, shapeType: 0x120, flags: 0x1000, points: [] },
        // 머리 88의 +72는 브러시 설정이라 값이 말풍선 종류와 같아도 도형으로 보지 않는다.
        { headerSize: 88, brushStyleId: CLIP_VECTOR_SHAPE_TYPES.balloon, flags: 0x188, points: [] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.flags, object.closed])).toEqual([
      [0x188, true],
      [0, true],
      [0, true],
      [0, true],
      [0xfff, false],
      [0x1000, true],
      [0x188, false],
    ]);
  });

  it("머리 92·76(명세도 추측)은 공통 칸만 읽고 브러시 칸은 null이다", () => {
    const result = parseClipVectorData(encodeVectorData([{ headerSize: 92, brushStyleId: 9, points: [{ x: 1, y: 2 }] }, { headerSize: 76, brushStyleId: 9, points: [{ x: 3, y: 4 }] }]));

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.headerSize, object.brushStyleId, object.brushSize, object.shapeType, [...object.points.x]])).toEqual([
      [92, null, null, null, [1]],
      [76, null, null, null, [3]],
    ]);
  });

  it("점 크기 104·120에서도 다음 점과 다음 객체는 점 크기만큼 건너뛴 곳에서 읽는다", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { pointSize: 104, points: [{ x: 1, y: 2, pressure: 0.25 }, { x: 3, y: 4 }] },
        { pointSize: 120, points: [{ x: 5, y: 6 }] },
        { points: [{ x: 7, y: 8 }] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => [object.pointSize, [...object.points.x], [...object.points.y]])).toEqual([
      [104, [1, 3], [2, 4]],
      [120, [5], [6]],
      [88, [7], [8]],
    ]);
    expect(result.objects[0]!.points.pressure[0]).toBe(0.25);
  });

  it("104바이트 점은 +88의 조종점 하나(x, y), 120바이트 점은 둘(x1, y1, x2, y2)을 점 순서로 싣고 88바이트 점과 점 없는 객체는 null이다", () => {
    const result = parseClipVectorData(
      encodeVectorData([
        { pointSize: 104, flags: 0x21, points: [{ x: 0, y: 0, controls: [5, -6.5] }, { x: 10, y: 0, controls: [0, 0] }] },
        { headerSize: 96, pointSize: 120, flags: 0x1148, points: [{ x: 1, y: 2, controls: [3, 4, 5, 6] }, { x: 7, y: 8, controls: [9, 10, 11, 12.5] }] },
        { points: [{ x: 1, y: 1 }] },
        { pointSize: 104, points: [] },
      ]),
    );

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => (object.points.controls === null ? null : [...object.points.controls]))).toEqual([
      [5, -6.5, 0, 0],
      [3, 4, 5, 6, 9, 10, 11, 12.5],
      null,
      null,
    ]);
    // 조종점을 읽어도 앞 40바이트의 값과 다음 객체의 자리는 그대로다.
    expect([...result.objects[1]!.points.x]).toEqual([1, 7]);
    expect([...result.objects[2]!.points.x]).toEqual([1]);
  });

  it("곡선 종류는 플래그 0x80·0x40·0x10·0x20 순서로 처음 있는 비트를 따르고 넷 다 없으면 null이다", () => {
    const flags = [0x80, 0x40, 0x10, 0x20, 0x11, 0x1148, 0xc0, 0x50, 0x30, 0xf0, 0, 0x100f, 0xff8f];
    const result = parseClipVectorData(encodeVectorData(flags.map((value) => ({ flags: value, points: [] }))));

    expect(result.issues).toEqual([]);
    expect(result.objects.map((object) => object.curve)).toEqual([
      "spline",
      "cubic-bezier",
      "polyline",
      "quadratic-bezier",
      "polyline",
      "cubic-bezier",
      "spline",
      "cubic-bezier",
      "polyline",
      "spline",
      null,
      null,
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

describe("parseClipVectorData: 점의 나머지 칸(27차 개정)", () => {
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
          { x: 1, y: 2, flags: 0x2, pressure: 0.5, controls: [3, 4], details: { values: first, randomState: 0xfedcba98, tipCounter: -2 } },
          { x: 5, y: 6, flags: 0x1000, pressure: 1, controls: [7, 8], details: { values: second, randomState: 1, tipCounter: 7 } },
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
    expect([...points.controls!]).toEqual([3, 4, 7, 8]);
    expect([...points.pressure]).toEqual([0.5, 1]);
    expect([...points.flags]).toEqual([0x2, 0x1000]);
  });

  it("기본은 details가 null이고, 요청하면 쓰지 않은 바이트도 그대로 옮기며 점 없는 객체의 얼린 빈 묶음도 빈 배열 셋을 가진다", () => {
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
    const empty = detailed.objects[1]!.points;
    expect(detailed.objects[2]!.points).toBe(empty);
    expect(Object.isFrozen(empty.details)).toBe(true);
    expect([empty.details!.values.length, empty.details!.randomState.length, empty.details!.tipCounter.length]).toEqual([0, 0, 0]);
    // 나머지 결과(좌표·필압·플래그·조종점·객체 칸)는 요청과 상관없이 같다.
    const strip = (result: typeof plain) => result.objects.map((object) => ({ ...object, points: { ...object.points, details: null } }));
    expect(strip(detailed)).toEqual(strip(plain));
  });
});

describe("parseClipVectorData: 어긋난 입력", () => {
  const good = { points: [{ x: 1, y: 1 }] };

  it("머리가 명세와 다르면 그 객체에서 멈추고 앞의 객체는 쓴다", () => {
    const cases: Array<[object, string]> = [
      [{ headerSize: 80 }, "객체 2(위치 176): 머리 크기 80는 명세에 없다(76·88·92·96)"],
      [{ pointSize: 96 }, "객체 2(위치 176): 점 크기 96는 명세에 없다(88·104·120)"],
      [{ mark4: 71 }, "객체 2(위치 176): 머리 +4·+12가 명세의 72·88가 아니다"],
      [{ mark12: 89 }, "객체 2(위치 176): 머리 +4·+12가 명세의 72·88가 아니다"],
    ];
    for (const [bad, message] of cases) {
      const result = parseClipVectorData(encodeVectorData([good, { ...good, ...bad }]));
      expect(result.objects).toHaveLength(1);
      expect(result.issues).toEqual([{ code: "clip-vector-header-unexpected", message }]);
    }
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
    const brokenNext = encodeVectorData([good, { ...good, mark4: 70 }]);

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
      { headerSize: 96, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
      { pointSize: 104, points: [{ x: 5, y: 6 }] },
      { headerSize: 76, points: [] },
    ]);
    // 점 수가 깨져도 바이트가 모자라 잘린 데이터로 알리므로 한도 진단(points-exceeded)은 나오지 않는다.
    const allowed = new Set(["clip-vector-header-unexpected", "clip-vector-data-truncated", "clip-vector-objects-exceeded"]);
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
  it("기본 한도와 도형 종류 값은 설계 문서에 적은 값이다", () => {
    expect(CLIP_VECTOR_LIMITS).toEqual({ maxObjectsPerList: 262_144, maxPointsPerObject: 1_048_576 });
    expect(CLIP_VECTOR_DOCUMENT_LIMITS).toEqual({ maxLists: 65_536, maxObjects: 262_144, maxPoints: 4_194_304 });
    expect(CLIP_VECTOR_SHAPE_TYPES).toEqual({ balloon: 0x130, tail: [0x111, 0x311], frame: 0x410 });
  });

  it("길이 접두(8바이트)만 있으면 빈 목록이다", () => {
    expect(parseClipVectorData(new Uint8Array(8))).toEqual({ objects: [], pointCount: 0, issues: [] });
  });

  it("길이 접두의 길이가 16 MiB를 넘어도 접두로 알아본다", () => {
    const data = new Uint8Array(8 + 2 ** 24);
    new DataView(data.buffer).setUint32(4, 2 ** 24, false);

    expect(parseClipVectorData(data).issues.map((issue) => issue.message)).toEqual(["객체 1(위치 8): 머리 +4·+12가 명세의 72·88가 아니다"]);
  });

  it("남은 바이트가 정확히 72바이트면 머리 크기까지 본 뒤 모자란다고 알린다", () => {
    const one = encodeVectorObject({ points: [{ x: 1, y: 1 }] });
    const data = new Uint8Array([...one, ...encodeVectorObject({ points: [{ x: 1, y: 1 }] }).subarray(0, 72)]);

    expect(parseClipVectorData(data).issues).toEqual([{ code: "clip-vector-data-truncated", message: "객체 2(위치 176): 머리 88바이트를 읽을 바이트가 72바이트뿐이다" }]);
  });
});
