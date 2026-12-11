import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  LAYERED_PSD_LIMITS,
  compositeLayeredDocumentRgba,
  decodeLayeredPsdOrPsb,
  encodeLayeredPsdOrPsb,
  type LayeredPsdBlendMode,
  type LayeredPsdGroupInput,
  type LayeredPsdNodeInput,
  type LayeredPsdRasterInput,
} from "../layered-psd-roundtrip";
import { REFERENCE_SRGB_ICC } from "../layered-psd-srgb";

function raster(
  id: string,
  color: readonly number[],
  extra: Partial<LayeredPsdRasterInput> = {},
): LayeredPsdRasterInput {
  return {
    kind: "raster",
    id,
    name: id,
    visible: true,
    opacity: 1,
    width: 1,
    height: 1,
    rgba: new Uint8Array(color),
    ...extra,
  };
}
function folder(
  children: readonly LayeredPsdNodeInput[],
  extra: Partial<LayeredPsdGroupInput> = {},
): LayeredPsdGroupInput {
  return {
    kind: "folder",
    id: "folder",
    name: "폴더",
    visible: true,
    opacity: 1,
    children,
    ...extra,
  };
}

class FixtureBytes {
  readonly values: number[] = [];
  u8(n: number): void {
    this.values.push(n & 255);
  }
  u16(n: number): void {
    this.u8(n >>> 8);
    this.u8(n);
  }
  u32(n: number): void {
    this.u16(n >>> 16);
    this.u16(n);
  }
  length(n: number, psb: boolean): void {
    if (psb) this.u32(0);
    this.u32(n);
  }
  tag(s: string): void {
    for (const c of s) this.u8(c.charCodeAt(0));
  }
  append(values: readonly number[]): void {
    this.values.push(...values);
  }
}
function resource(id: number, data: readonly number[], name = ""): number[] {
  const block = new FixtureBytes();
  block.tag("8BIM");
  block.u16(id);
  block.u8(name.length);
  block.tag(name);
  if ((name.length + 1) % 2) block.u8(0);
  block.u32(data.length);
  block.append(data);
  if (data.length % 2) block.u8(0);
  return block.values;
}
function withResources(bytes: Uint8Array, data: readonly number[]): Uint8Array {
  const result = new Uint8Array(bytes.length + data.length);
  result.set(bytes.subarray(0, 30));
  new DataView(result.buffer).setUint32(30, data.length, false);
  result.set(data, 34);
  result.set(bytes.subarray(34), 34 + data.length);
  return result;
}

interface FixtureRecord {
  readonly divider?: number;
  readonly width?: number;
  readonly height?: number;
  readonly clipping?: number;
  readonly maskLength?: number;
  readonly blend?: string;
  readonly extra?: { readonly key: string; readonly data: readonly number[] };
  readonly firstRleRow?: readonly number[];
}

/** 코덱 인코더를 쓰지 않고 Adobe 레코드 배치로 Raw/RLE fixture를 독립적으로 만든다. */
function fixture(
  options: {
    psb?: boolean;
    rle?: boolean;
    records?: readonly FixtureRecord[];
    channels?: number;
    positiveLayerCount?: boolean;
    globalMaskField?: readonly number[];
  } = {},
) {
  const psb = options.psb ?? false;
  const rle = options.rle ?? false;
  const definitions = options.records ?? [{}];
  const channels = options.channels ?? 4;
  const recordParts: FixtureBytes[] = [];
  const dataParts: FixtureBytes[] = [];
  for (const definition of definitions) {
    const width = definition.width ?? (definition.divider ? 0 : 2);
    const height = definition.height ?? (definition.divider ? 0 : 1);
    const planes = definition.divider
      ? [[], [], [], []]
      : [
          [128, 255],
          [255, 0],
          [0, 255],
          [0, 0],
        ];
    const channelParts = planes.map((plane, index) => {
      const data = new FixtureBytes();
      data.u16(rle ? 1 : 0);
      if (!rle) data.append(plane);
      else if (!definition.divider) {
        const row =
          index === 0 && definition.firstRleRow
            ? definition.firstRleRow
            : plane[0] === plane[1]
              ? [255, plane[0]!]
              : [1, ...plane];
        if (psb) data.u32(row.length);
        else data.u16(row.length);
        data.append(row);
      }
      return data;
    });
    const extra = new FixtureBytes();
    extra.u32(definition.maskLength ?? 0);
    extra.u32(0);
    extra.append([1, 88, 0, 0]);
    const tagged = definition.divider
      ? { key: "lsct", data: [0, 0, 0, definition.divider] }
      : definition.extra;
    if (tagged) {
      extra.tag("8BIM");
      extra.tag(tagged.key);
      extra.u32(tagged.data.length);
      extra.append(tagged.data);
      if (tagged.data.length % 2) extra.u8(0);
    }
    const record = new FixtureBytes();
    record.u32(0);
    record.u32(0);
    record.u32(height);
    record.u32(width);
    record.u16(4);
    [-1, 0, 1, 2].forEach((id, index) => {
      record.u16(id);
      record.length(channelParts[index]!.values.length, psb);
    });
    record.tag("8BIM");
    record.tag(definition.blend ?? "norm");
    record.append([255, definition.clipping ?? 0, 0, 0]);
    record.u32(extra.values.length);
    record.append(extra.values);
    recordParts.push(record);
    dataParts.push(...channelParts);
  }
  const layer = new FixtureBytes();
  layer.u16(
    options.positiveLayerCount ? definitions.length : -definitions.length,
  );
  recordParts.forEach((part) => layer.append(part.values));
  dataParts.forEach((part) => layer.append(part.values));
  if (layer.values.length % 2) layer.u8(0);
  const mask = new FixtureBytes();
  mask.length(layer.values.length, psb);
  mask.append(layer.values);
  mask.append(options.globalMaskField ?? [0, 0, 0, 0]);
  const file = new FixtureBytes();
  file.tag("8BPS");
  file.u16(psb ? 2 : 1);
  file.append([0, 0, 0, 0, 0, 0]);
  file.u16(channels);
  file.u32(1);
  file.u32(2);
  file.u16(8);
  file.u16(3);
  file.u32(0);
  file.u32(0);
  file.length(mask.values.length, psb);
  file.append(mask.values);
  const compositeOffset = file.values.length;
  file.u16(rle ? 1 : 0);
  const imagePlanes = [
    [255, 0],
    [0, 255],
    [0, 0],
    [128, 255],
  ].slice(0, channels);
  if (rle) {
    const rows = imagePlanes.map((plane) =>
      plane[0] === plane[1] ? [255, plane[0]!] : [1, ...plane],
    );
    rows.forEach((row) => {
      if (psb) file.u32(row.length);
      else file.u16(row.length);
    });
    rows.forEach((row) => file.append(row));
  } else imagePlanes.forEach((plane) => file.append(plane));
  const size = psb ? 8 : 4;
  return {
    bytes: new Uint8Array(file.values),
    compositeOffset,
    layerCountOffset: 34 + size * 2,
    firstRecordOffset: 36 + size * 2,
    channelOffset:
      36 +
      size * 2 +
      recordParts.reduce((sum, part) => sum + part.values.length, 0),
  };
}

describe("레이어 합성의 투명도·폴더·표시 순서", () => {
  it("투명 배경에서 반투명 픽셀과 두 레이어의 실제 알파를 보존한다", () => {
    expect([...compositeLayeredDocumentRgba(1, 1, [])]).toEqual([0, 0, 0, 0]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [raster("r", [255, 0, 0, 128])]),
    ]).toEqual([255, 0, 0, 128]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [
        raster("r", [255, 0, 0, 128]),
        raster("b", [0, 0, 255, 128]),
      ]),
    ]).toEqual([170, 0, 85, 192]);
  });
  it("그룹 불투명도를 겹친 자식 각각이 아닌 합성 결과에 한 번 적용한다", () => {
    const group = folder(
      [raster("red", [255, 0, 0, 255]), raster("green", [0, 255, 0, 255])],
      { opacity: 0.5, blendMode: "normal" },
    );
    expect([...compositeLayeredDocumentRgba(1, 1, [group])]).toEqual([
      255, 0, 0, 128,
    ]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [
        group,
        raster("blue", [0, 0, 255, 255]),
      ]),
    ]).toEqual([128, 0, 128, 255]);
  });
  it("통과 그룹은 배경과 합성한 뒤 그룹 opacity를 적용한다", () => {
    const group = folder(
      [raster("red", [255, 0, 0, 255], { blendMode: "multiply" })],
      { opacity: 0.5, blendMode: "pass-through" },
    );
    const background = raster("gray", [128, 128, 128, 255]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [group, background]),
    ]).toEqual([128, 64, 64, 255]);
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [
        { ...group, blendMode: "normal" },
        background,
      ]),
    ]).toEqual([192, 64, 64, 255]);
  });
  it("숨긴 부모와 음수 crop 좌표를 보존한다", () => {
    expect([
      ...compositeLayeredDocumentRgba(1, 1, [
        folder([raster("r", [255, 0, 0, 255])], { visible: false }),
      ]),
    ]).toEqual([0, 0, 0, 0]);
    const cropped = raster("crop", [255, 0, 0, 255, 0, 255, 0, 255], {
      x: -1,
      width: 2,
    });
    expect([...compositeLayeredDocumentRgba(1, 1, [cropped])]).toEqual([
      0, 255, 0, 255,
    ]);
  });
  it("64px 타일 경계를 가로지르는 폴더도 순서와 색을 보존한다", () => {
    const result = compositeLayeredDocumentRgba(65, 1, [
      folder(
        [raster("edge", [255, 0, 0, 255, 0, 255, 0, 255], { x: 63, width: 2 })],
        { opacity: 0.5, blendMode: "normal" },
      ),
    ]);
    expect([...result.slice(62 * 4)]).toEqual([
      0, 0, 0, 0, 255, 0, 0, 128, 0, 255, 0, 128,
    ]);
  });
  const expected: readonly [LayeredPsdBlendMode, readonly number[]][] = [
    ["normal", [192, 64, 128]],
    ["multiply", [48, 32, 96]],
    ["screen", [208, 160, 224]],
    ["overlay", [96, 65, 192]],
    ["hard-light", [161, 64, 192]],
    ["soft-light", [96, 96, 192]],
    ["darken", [64, 64, 128]],
    ["lighten", [192, 128, 192]],
    ["color-dodge", [255, 171, 255]],
    ["color-burn", [1, 0, 129]],
  ];
  it.each(expected)(
    "%s 합성의 알려진 RGB 결과를 보존한다",
    (blendMode, rgb) => {
      const result = compositeLayeredDocumentRgba(1, 1, [
        raster("s", [192, 64, 128, 255], { blendMode }),
        raster("b", [64, 128, 192, 255]),
      ]);
      expect([...result]).toEqual([...rgb, 255]);
    },
  );
});

describe("이미지 리소스와 색상 프로필", () => {
  function referenceProfile() {
    const bytes = Uint8Array.from(atob(REFERENCE_SRGB_ICC), (c) => c.charCodeAt(0));
    // 외부 편집기에서 생성한 672바이트 원본의 시각 정규화 해시와 독립 대조한다.
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      "c958f7e7ba93f003ec3f8f3623cfa4377c401334e09f463f6cc55189cc4c9cfc"
    );
    const date = new DataView(bytes.buffer, 24, 12);
    [2024, 2, 29, 23, 59, 58].forEach((value, i) => date.setUint16(2 * i, value));
    return bytes;
  }
  it("검증된 내장 sRGB PSD의 RLE와 전역 마스크 필드 전체 생략을 읽는다", () => {
    const profile = resource(1039, [...referenceProfile()]);
    const original = decodeLayeredPsdOrPsb(fixture({ rle: true }).bytes);
    for (const globalMaskField of [[], [0, 0, 0, 0]]) {
      const bytes = withResources(fixture({ rle: true, globalMaskField }).bytes, profile);
      expect(decodeLayeredPsdOrPsb(bytes)).toEqual(original);
    }
  });
  it("같은 이름의 다른 프로필·잘못된 시각·길이와 PSB, untagged를 계속 거절한다", () => {
    const profile = referenceProfile();
    for (const offset of [0, 16, 25, 30, 36, 128, 480, 552, 671]) {
      const modified = profile.slice();
      modified[offset] = modified[offset]! ^ 1;
      expect(() => decodeLayeredPsdOrPsb(
        withResources(fixture().bytes, resource(1039, [...modified]))
      )).toThrow(/ICC 색상 프로필/);
    }
    const tag = resource(1039, [...profile]);
    expect(() => decodeLayeredPsdOrPsb(withResources(
      fixture().bytes, resource(1039, [...profile.slice(0, -1)])
    ))).toThrow(/ICC 색상 프로필/);
    expect(() => decodeLayeredPsdOrPsb(withResources(
      fixture({ psb: true }).bytes, tag
    ))).toThrow(/ICC 색상 프로필/);
    expect(() => decodeLayeredPsdOrPsb(withResources(
      fixture().bytes, [...tag, ...resource(1041, [1])]
    ))).toThrow(/프로필을 해제/);
  });
  it("잘린 길이와 실제 전역 마스크, 일반 파일의 필드 누락은 허용하지 않는다", () => {
    const tag = resource(1039, [...referenceProfile()]);
    for (const globalMaskField of [[0], [0, 0], [0, 0, 0], [0, 0, 0, 1, 255]]) {
      expect(() => decodeLayeredPsdOrPsb(
        withResources(fixture({ globalMaskField }).bytes, tag)
      )).toThrow(/구획|전역 레이어 마스크/);
    }
    expect(() => decodeLayeredPsdOrPsb(fixture({ globalMaskField: [] }).bytes)).toThrow(/구획/);
    const bytes = withResources(fixture({ rle: true, globalMaskField: [] }).bytes, tag);
    expect(() => decodeLayeredPsdOrPsb(bytes.subarray(0, -1))).toThrow();
  });
  it("ICC와 의도적 untagged 지시를 조용히 제거하지 않고 거절한다", () => {
    const profile = new Uint8Array(132);
    new DataView(profile.buffer).setUint32(0, profile.length, false);
    profile.set([82, 71, 66, 32], 16);
    profile.set([97, 99, 115, 112], 36);
    expect(() =>
      decodeLayeredPsdOrPsb(
        withResources(fixture().bytes, resource(1039, [...profile])),
      ),
    ).toThrow(/ICC 색상 프로필/);
    expect(() =>
      decodeLayeredPsdOrPsb(
        withResources(fixture().bytes, resource(1041, [1])),
      ),
    ).toThrow(/프로필을 해제/);
  });
  it("프로필 없는 RGB의 일반 메타데이터와 Pascal 이름·홀수 패딩은 읽는다", () => {
    const bytes = withResources(fixture().bytes, [
      ...resource(1008, [65], "abc"),
      ...resource(1041, [0]),
    ]);
    expect([...decodeLayeredPsdOrPsb(bytes).compositeRgba]).toEqual([
      255, 0, 0, 128, 0, 255, 0, 255,
    ]);
  });
  it("잘린 리소스와 잘못된 ICC 플래그·중복 ID를 거절한다", () => {
    for (const data of [
      resource(1008, [1]).slice(0, -1),
      resource(1041, []),
      resource(1041, [2]),
      [...resource(1008, []), ...resource(1008, [])],
    ]) {
      expect(() =>
        decodeLayeredPsdOrPsb(withResources(fixture().bytes, data)),
      ).toThrow(/길이|구획|플래그|중복/);
    }
    const invalidSignature = resource(1008, []);
    invalidSignature[0] = 0;
    expect(() =>
      decodeLayeredPsdOrPsb(withResources(fixture().bytes, invalidSignature)),
    ).toThrow(/서명/);
  });
  it("작은 리소스의 과도한 반복도 개수 한도로 제한한다", () => {
    const data = Array.from(
      { length: LAYERED_PSD_LIMITS.maxImageResources + 1 },
      (_, i) => resource(i + 2000, []),
    ).flat();
    expect(() =>
      decodeLayeredPsdOrPsb(withResources(fixture().bytes, data)),
    ).toThrow(/리소스 수/);
  });
});

describe("독립 Raw/RLE PSD·PSB fixture", () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])("PSB=%s RLE=%s의 레이어와 합성 픽셀을 읽는다", (psb, rle) => {
    const result = decodeLayeredPsdOrPsb(fixture({ psb, rle }).bytes);
    expect(result.format).toBe(psb ? "psb" : "psd");
    expect([...result.layers[0]!.rgba]).toEqual([
      255, 0, 0, 128, 0, 255, 0, 255,
    ]);
    expect([...result.compositeRgba]).toEqual([255, 0, 0, 128, 0, 255, 0, 255]);
  });
  it.each([[127, 1, 2], [0, 1], [255]])(
    "손상된 PackBits 행 %s를 0으로 채우지 않고 거절한다",
    (...row) => {
      expect(() =>
        decodeLayeredPsdOrPsb(
          fixture({ rle: true, records: [{ firstRleRow: row }] }).bytes,
        ),
      ).toThrow(/RLE|길이|구획/);
    },
  );
  it("완성된 PackBits 행 뒤의 유효한 no-op은 허용한다", () => {
    const result = decodeLayeredPsdOrPsb(
      fixture({ rle: true, records: [{ firstRleRow: [1, 128, 255, 128] }] })
        .bytes,
    );
    expect([...result.layers[0]!.rgba]).toEqual([
      255, 0, 0, 128, 0, 255, 0, 255,
    ]);
  });
  it("파일 바이트 한도와 중복 채널 ID를 검사한다", () => {
    expect(() =>
      decodeLayeredPsdOrPsb(new Uint8Array(LAYERED_PSD_LIMITS.maxBytes + 1)),
    ).toThrow(/파일 크기/);
    const data = fixture();
    new DataView(data.bytes.buffer).setInt16(
      data.firstRecordOffset + 18,
      0,
      false,
    );
    expect(() => decodeLayeredPsdOrPsb(data.bytes)).toThrow(/채널 정보/);
  });
  it("레이어·합성 이미지의 잘린 원시 데이터를 거절한다", () => {
    const data = fixture();
    expect(() => decodeLayeredPsdOrPsb(data.bytes.slice(0, -1))).toThrow(
      /길이|구획/,
    );
    new DataView(data.bytes.buffer).setUint32(
      data.firstRecordOffset + 20,
      999_999,
      false,
    );
    expect(() => decodeLayeredPsdOrPsb(data.bytes)).toThrow(/길이|구획/);
  });
  it("합성 RLE 행 표가 이미지 구획을 벗어나면 거절한다", () => {
    const data = fixture({ rle: true });
    new DataView(data.bytes.buffer).setUint16(
      data.compositeOffset + 2,
      65_535,
      false,
    );
    expect(() => decodeLayeredPsdOrPsb(data.bytes)).toThrow(/길이|구획/);
  });
  it.each([0, 1, 22, 25, 34, 40])(
    "%s바이트의 잘린 헤더·구획을 거절한다",
    (end) => {
      expect(() =>
        decodeLayeredPsdOrPsb(fixture().bytes.slice(0, end)),
      ).toThrow();
    },
  );
  it("안전 정수 범위를 넘는 PSB 64비트 길이를 할당 전에 거절한다", () => {
    const data = fixture({ psb: true }).bytes;
    new DataView(data.buffer).setUint32(34, 0x20_0000, false);
    expect(() => decodeLayeredPsdOrPsb(data)).toThrow(/64비트/);
  });
  it("마스크·클리핑·알 수 없는 blend/effect를 조용히 제거하지 않는다", () => {
    for (const record of [
      { clipping: 1 },
      { maskLength: 20 },
      { blend: "diss" },
      { extra: { key: "lfx2", data: [0, 0, 0, 0] } },
    ]) {
      expect(() =>
        decodeLayeredPsdOrPsb(fixture({ records: [record] }).bytes),
      ).toThrow(/지원하지 않는/);
    }
    const data = fixture().bytes;
    new DataView(data.buffer).setUint16(24, 4, false);
    expect(() => decodeLayeredPsdOrPsb(data)).toThrow(/색상 모드/);
  });
  it("미지원 압축과 모호한 추가 알파를 거절한다", () => {
    const channel = fixture();
    new DataView(channel.bytes.buffer).setUint16(
      channel.channelOffset,
      2,
      false,
    );
    expect(() => decodeLayeredPsdOrPsb(channel.bytes)).toThrow(/압축/);
    const image = fixture();
    new DataView(image.bytes.buffer).setUint16(image.compositeOffset, 3, false);
    expect(() => decodeLayeredPsdOrPsb(image.bytes)).toThrow(/압축/);
    expect(() =>
      decodeLayeredPsdOrPsb(fixture({ positiveLayerCount: true }).bytes),
    ).toThrow(/추가 알파/);
  });
  it("잘린 Unicode 이름과 짝이 없는 폴더 구획을 거절한다", () => {
    expect(() =>
      decodeLayeredPsdOrPsb(
        fixture({
          records: [{ extra: { key: "luni", data: [0, 0, 0, 100, 0, 65] } }],
        }).bytes,
      ),
    ).toThrow(/길이|구획/);
    for (const divider of [1, 3])
      expect(() =>
        decodeLayeredPsdOrPsb(fixture({ records: [{ divider }] }).bytes),
      ).toThrow(/폴더/);
  });
  it("선언된 레이어·픽셀·중첩 한도를 작은 손상 파일에서도 먼저 검사한다", () => {
    const data = fixture();
    new DataView(data.bytes.buffer).setInt16(
      data.layerCountOffset,
      -(LAYERED_PSD_LIMITS.maxNodes * 2 + 1),
      false,
    );
    expect(() => decodeLayeredPsdOrPsb(data.bytes)).toThrow(/레코드 수/);
    expect(() =>
      decodeLayeredPsdOrPsb(
        fixture({
          records: Array.from({ length: 3 }, () => ({
            width: 4000,
            height: 3000,
          })),
        }).bytes,
      ),
    ).toThrow(/전체 래스터/);
    const depth = LAYERED_PSD_LIMITS.maxDepth + 1;
    const records = [
      ...Array.from({ length: depth }, () => ({ divider: 3 })),
      {},
      ...Array.from({ length: depth }, () => ({ divider: 1 })),
    ];
    expect(() => decodeLayeredPsdOrPsb(fixture({ records }).bytes)).toThrow(
      /중첩/,
    );
  });
});

describe("내보내기의 입력 경계와 메타데이터 보존", () => {
  const pixel = raster("pixel", [10, 20, 30, 128]);
  it.each(["raster", "folder"] as const)(
    "%s의 저장 opacity와 내장 합성 결과가 다시 연 레이어 합성과 일치한다",
    (kind) => {
      const red = raster("red", [255, 0, 0, 255]);
      const top =
        kind === "raster"
          ? { ...red, opacity: 0.5 }
          : folder([red], { opacity: 0.5, blendMode: "normal" });
      const result = decodeLayeredPsdOrPsb(
        encodeLayeredPsdOrPsb({
          canvasWidth: 1,
          canvasHeight: 1,
          layers: [top, raster("blue", [0, 0, 255, 255])],
        }),
      );
      const storedTop = result.layers[0]!;
      const storedRed = result.layers[kind === "raster" ? 0 : 1]!;
      const storedBlue = result.layers.at(-1)!;
      const redInput = raster("red", [...storedRed.rgba], {
        opacity: storedRed.opacity,
      });
      const reopened = [
        kind === "raster"
          ? redInput
          : folder([redInput], {
              opacity: storedTop.opacity,
              blendMode: storedTop.blendMode,
            }),
        raster("blue", [...storedBlue.rgba], { opacity: storedBlue.opacity }),
      ];
      expect(storedTop.opacity).toBe(128 / 255);
      expect([...result.compositeRgba]).toEqual([128, 0, 127, 255]);
      expect(compositeLayeredDocumentRgba(1, 1, reopened)).toEqual(
        result.compositeRgba,
      );
      expect(top.opacity).toBe(0.5);
    },
  );
  it.each([0, -1, 1.5, Infinity, NaN, 16_385])(
    "유효하지 않은 캔버스 크기 %s를 거절한다",
    (canvasWidth) => {
      expect(() =>
        encodeLayeredPsdOrPsb({
          canvasWidth,
          canvasHeight: 1,
          layers: [pixel],
        }),
      ).toThrow(/크기|픽셀/);
    },
  );
  it("캔버스 총 픽셀·RGBA 길이·불투명도·좌표를 검사한다", () => {
    expect(() =>
      encodeLayeredPsdOrPsb({
        canvasWidth: 8192,
        canvasHeight: 8192,
        layers: [pixel],
      }),
    ).toThrow(/픽셀/);
    for (const invalid of [
      { ...pixel, rgba: new Uint8Array(3) },
      { ...pixel, opacity: NaN },
      { ...pixel, x: 1.5 },
    ]) {
      expect(() =>
        encodeLayeredPsdOrPsb({
          canvasWidth: 1,
          canvasHeight: 1,
          layers: [invalid],
        }),
      ).toThrow();
    }
  });
  it("중복 ID·노드 수·폴더 중첩과 빈 내보내기를 거절한다", () => {
    expect(() =>
      encodeLayeredPsdOrPsb({
        canvasWidth: 1,
        canvasHeight: 1,
        layers: [pixel, pixel],
      }),
    ).toThrow(/ID/);
    expect(() =>
      encodeLayeredPsdOrPsb({ canvasWidth: 1, canvasHeight: 1, layers: [] }),
    ).toThrow(/레이어/);
    expect(() =>
      encodeLayeredPsdOrPsb({
        canvasWidth: 1,
        canvasHeight: 1,
        layers: Array.from({ length: 513 }, (_, i) => ({
          ...pixel,
          id: String(i),
        })),
      }),
    ).toThrow(/레이어 수/);
    let nested: LayeredPsdNodeInput = pixel;
    for (let i = 0; i < 32; i += 1)
      nested = folder([nested], { id: `group-${i}` });
    expect(() =>
      encodeLayeredPsdOrPsb({
        canvasWidth: 1,
        canvasHeight: 1,
        layers: [nested],
      }),
    ).toThrow(/중첩/);
  });
  it("폴더 전위 순서·부모 숨김·offset·Unicode 이름과 알파를 보존한다", () => {
    const layers = [
      folder(
        [
          folder(
            [
              raster("ink", [10, 20, 30, 128], {
                name: "펜선 🎨",
                x: -1,
                y: 2,
              }),
            ],
            { id: "nested", opacity: 0.5 },
          ),
        ],
        { visible: false },
      ),
      raster("bottom", [30, 20, 10, 255]),
    ];
    const result = decodeLayeredPsdOrPsb(
      encodeLayeredPsdOrPsb({ canvasWidth: 2, canvasHeight: 3, layers }),
    );
    expect(
      result.layers.map((layer) => [
        layer.name,
        layer.kind,
        layer.depth,
        layer.visible,
      ]),
    ).toEqual([
      ["폴더", "folder", 0, false],
      ["폴더", "folder", 1, true],
      ["펜선 🎨", "raster", 2, true],
      ["bottom", "raster", 0, true],
    ]);
    expect(result.layers[2]!.parentId).toBe(result.layers[1]!.id);
    expect([result.layers[2]!.left, result.layers[2]!.top]).toEqual([-1, 2]);
    expect([...result.layers[2]!.rgba]).toEqual([10, 20, 30, 128]);
    expect([...result.compositeRgba.slice(0, 4)]).toEqual([30, 20, 10, 255]);
    expect(result.compositeRgba.slice(4).every((byte) => byte === 0)).toBe(
      true,
    );
  });
});
