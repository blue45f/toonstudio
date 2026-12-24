/** 포토샵 브러시 파일(v10)을 바이트로 만든다. 실제 읽기 경로를 끝까지 지나는 시험이 쓴다. */

/** big-endian 바이트 라이터. */
export class AbrByteWriter {
  private readonly bytes: number[] = [];

  u8(value: number): this {
    this.bytes.push(value & 0xff);
    return this;
  }

  u16(value: number): this {
    return this.u8(value >>> 8).u8(value);
  }

  u32(value: number): this {
    return this.u8(value >>> 24).u8(value >>> 16).u8(value >>> 8).u8(value);
  }

  f64(value: number): this {
    const buffer = new Uint8Array(8);
    new DataView(buffer.buffer).setFloat64(0, value, false);
    for (const byte of buffer) this.u8(byte);
    return this;
  }

  ascii(text: string): this {
    for (let index = 0; index < text.length; index += 1) this.u8(text.charCodeAt(index));
    return this;
  }

  raw(values: ArrayLike<number>): this {
    for (let index = 0; index < values.length; index += 1) this.u8(values[index]!);
    return this;
  }

  zeros(count: number): this {
    return this.raw(new Uint8Array(count));
  }

  out(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

type AbrDescriptorValue =
  | string
  | boolean
  | number
  | { enumType: string; enumValue: string }
  | { untfUnits: string; untfValue: number }
  | AbrDescriptorValue[]
  | AbrDescriptorObject;

interface AbrDescriptorObject {
  classId?: string;
  fields: ReadonlyArray<readonly [key: string, value: AbrDescriptorValue]>;
}

const paddingOf = (length: number) => (4 - (length % 4)) % 4;

function writeUnicode(writer: AbrByteWriter, text: string): void {
  writer.u32(text.length + 1);
  for (let index = 0; index < text.length; index += 1) writer.u16(text.charCodeAt(index));
  writer.u16(0);
}

function writeKey(writer: AbrByteWriter, key: string): void {
  if (key.length === 4) writer.u32(0).ascii(key);
  else writer.u32(key.length).ascii(key);
}

function writeValue(writer: AbrByteWriter, value: AbrDescriptorValue): void {
  if (typeof value === "string") {
    writer.ascii("TEXT");
    writeUnicode(writer, value);
  } else if (typeof value === "boolean") {
    writer.ascii("bool").u8(value ? 1 : 0);
  } else if (typeof value === "number") {
    writer.ascii("long").u32(value);
  } else if (Array.isArray(value)) {
    writer.ascii("VlLs").u32(value.length);
    for (const item of value) writeValue(writer, item);
  } else if ("untfUnits" in value) {
    writer.ascii("UntF").ascii(value.untfUnits).f64(value.untfValue);
  } else if ("enumType" in value) {
    writer.ascii("enum");
    writeKey(writer, value.enumType);
    writeKey(writer, value.enumValue);
  } else {
    writer.ascii("Objc");
    writeDescriptor(writer, value);
  }
}

function writeDescriptor(writer: AbrByteWriter, descriptor: AbrDescriptorObject): void {
  writeUnicode(writer, "");
  writeKey(writer, descriptor.classId ?? "null");
  writer.u32(descriptor.fields.length);
  for (const [key, value] of descriptor.fields) {
    writeKey(writer, key);
    writeValue(writer, value);
  }
}

const percent = (value: number): AbrDescriptorValue => ({ untfUnits: "#Prc", untfValue: value });
const pixels = (value: number): AbrDescriptorValue => ({ untfUnits: "#Pxl", untfValue: value });
const angle = (value: number): AbrDescriptorValue => ({ untfUnits: "#Ang", untfValue: value });

export interface AbrBytesSample {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly alpha: Uint8Array;
}

export interface AbrBytesTip {
  readonly angle?: number;
  /** 백분율. */
  readonly roundness?: number;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
}

export interface AbrBytesShapeDynamics {
  /** 파일에 적히는 제어 번호. 0 끄기 · 1 페이드 · 2 필압 · 3 펜 기울기 · 4 휠 · 5 처음 획 방향 · 6 획 방향 · 7 처음 펜 회전 · 8 펜 회전. */
  readonly sizeControl?: number;
  readonly angleControl?: number;
  /** 백분율. */
  readonly angleJitter?: number;
  /** null이면 파일에 적지 않는다. */
  readonly minimumDiameter?: number | null;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  /** 제어마다 최솟값을 적지 않던 옛 Photoshop의 형식. */
  readonly withoutMinimum?: boolean;
}

export interface AbrBytesBrush {
  readonly name: string;
  /** 없으면 `hardness`로 정한 둥근 붓이다. */
  readonly sampleId?: string;
  /** 백분율. */
  readonly hardness?: number;
  readonly size?: number;
  /** 촉에 늘 걸리는 각도(도), 원형도, 뒤집기. */
  readonly tip?: AbrBytesTip;
  /** 도장마다 바뀌는 모양. 없으면 끈 브러시다. */
  readonly shapeDynamics?: AbrBytesShapeDynamics;
  /** 흩어짐(백분율, 1000까지). */
  readonly scatter?: { readonly amount: number; readonly bothAxes: boolean };
  readonly texture?: {
    readonly patternId: string;
    /** 백분율. */
    readonly scale?: number;
    readonly depth?: number;
    readonly brightness?: number;
    readonly contrast?: number;
    readonly eachTip?: boolean;
    /** 파일에 적히는 이름. `Mltp` 곱하기 · `Sbtr` 빼기. */
    readonly blendMode?: string;
  };
  /** 이중 브러시의 둘째 촉. */
  readonly dual?: { readonly sampleId: string; readonly size: number };
  /** 브러시 포즈가 고정하는 펜 입력. 적은 것만 고정한다. 기울기는 −100~100, 회전은 도, 필압은 백분율이다. */
  readonly pose?: { readonly tiltX?: number; readonly tiltY?: number; readonly rotation?: number; readonly pressure?: number };
}

export interface AbrBytesPattern {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly gray: Uint8Array;
  /** 1 회색조 · 2 인덱스 · 4 CMYK. */
  readonly colorMode?: 1 | 2 | 4;
  readonly depth?: 8 | 16;
  /** 줄마다 압축한 형식(PackBits). */
  readonly runLength?: boolean;
}

function sampleBody({ id, width, height, alpha }: AbrBytesSample): Uint8Array {
  // 264바이트는 minor version 2의 예약 블록이고, 그 뒤가 top/left/bottom/right와 8비트 비압축 그림이다.
  const brush = new AbrByteWriter().u8(id.length).ascii(id).zeros(264);
  const body = brush.u32(0).u32(0).u32(height).u32(width).u16(8).u8(0).raw(alpha).out();
  return new AbrByteWriter().u32(body.length).raw(body).zeros(paddingOf(body.length)).out();
}

/** 줄마다 앞에 길이(u16)를 모아 적고, 128칸씩 끊어 그대로 옮기는 PackBits. */
function packBits(width: number, height: number, gray: Uint8Array): Uint8Array {
  const lengths = new AbrByteWriter(), rows = new AbrByteWriter();
  for (let row = 0; row < height; row += 1) {
    for (let from = 0; from < width; from += 128) {
      const run = gray.subarray(row * width + from, row * width + Math.min(width, from + 128));
      rows.u8(run.length - 1).raw(run);
    }
    lengths.u16(width + Math.ceil(width / 128));
  }
  return new AbrByteWriter().raw(lengths.out()).raw(rows.out()).out();
}

function patternRecord({ id, width, height, gray, colorMode = 1, depth = 8, runLength = false }: AbrBytesPattern): Uint8Array {
  const channel = runLength
    ? packBits(width, height, gray)
    : depth === 16 ? Uint8Array.from({ length: gray.length * 2 }, (_, index) => gray[index >> 1]!) : gray;
  const body = new AbrByteWriter().u32(1).u32(colorMode).u16(height).u16(width);
  writeUnicode(body, id);
  body.u8(id.length).ascii(id);
  if (colorMode === 2) body.raw(Uint8Array.from({ length: 768 }, (_, index) => Math.floor(index / 3))).zeros(4);
  const list = new AbrByteWriter().u32(0).u32(0).u32(height).u32(width).u32(24);
  list.u32(1).u32(channel.length + 23).u32(depth).u32(0).u32(0).u32(height).u32(width).u16(depth).u8(runLength ? 1 : 0).raw(channel);
  const written = list.zeros(25 * 4).out();
  const record = body.u32(3).u32(written.length).raw(written).out();
  return new AbrByteWriter().u32(record.length).raw(record).zeros(paddingOf(record.length)).out();
}

function tipDescriptor(name: string, sampleId: string | undefined, size: number, hardness = 100, tip: AbrBytesTip = {}): AbrDescriptorObject {
  return {
    classId: sampleId === undefined ? "computedBrush" : "sampledBrush",
    fields: [
      ["Dmtr", pixels(size)], ["Angl", angle(tip.angle ?? 0)], ["Rndn", percent(tip.roundness ?? 100)], ["Spcn", percent(25)], ["Intr", true],
      ["flipX", tip.flipX ?? false], ["flipY", tip.flipY ?? false],
      ...(sampleId === undefined ? [["Hrdn", percent(hardness)]] as const : [["Nm  ", name], ["sampledData", sampleId]] as const),
    ],
  };
}

function brushDescriptor({ name, sampleId, hardness, size = 24, tip, shapeDynamics, scatter, texture, dual, pose }: AbrBytesBrush): AbrDescriptorObject {
  const control = (kind = 0, jitter = 0): AbrDescriptorObject => ({
    classId: "brVr",
    fields: [["bVTy", kind], ["fStp", 25], ["jitter", percent(jitter)], ...(shapeDynamics?.withoutMinimum ? [] : [["Mnm ", percent(0)]] as const)],
  });
  const off = control();
  return {
    fields: [
      ["Nm  ", name], ["Brsh", tipDescriptor(name, sampleId, size, hardness, tip)], ["Spcn", percent(25)], ["Wtdg", false], ["Nose", false], ["useBrushSize", true],
      ...(shapeDynamics ? [
        ["useTipDynamics", true], ["szVr", control(shapeDynamics.sizeControl)],
        ["angleDynamics", control(shapeDynamics.angleControl, shapeDynamics.angleJitter)], ["roundnessDynamics", off],
        ["flipX", shapeDynamics.flipX ?? false], ["flipY", shapeDynamics.flipY ?? false], ["brushProjection", false],
        ...(shapeDynamics.minimumDiameter === null ? [] : [["minimumDiameter", percent(shapeDynamics.minimumDiameter ?? 0)]] as const),
        ["minimumRoundness", percent(25)], ["tiltScale", percent(200)],
      ] as const : []),
      ...(scatter ? [
        ["useScatter", true], ["Cnt ", 1], ["bothAxes", scatter.bothAxes], ["countDynamics", off], ["scatterDynamics", control(0, scatter.amount)],
      ] as const : []),
      ...(texture ? [
        ["useTexture", true],
        ["Txtr", { classId: "Ptrn", fields: [["Nm  ", texture.patternId], ["Idnt", texture.patternId]] }],
        ["textureBlendMode", { enumType: "BlnM", enumValue: texture.blendMode ?? "Mltp" }],
        ["textureDepth", percent(texture.depth ?? 100)], ["minimumDepth", percent(0)], ["textureDepthDynamics", off],
        ["textureScale", percent(texture.scale ?? 100)], ["InvT", false],
        ["textureBrightness", texture.brightness ?? 0], ["textureContrast", texture.contrast ?? 0], ["TxtC", texture.eachTip ?? false],
      ] as const : []),
      ...(dual ? [["dualBrush", {
        fields: [
          ["useDualBrush", true], ["Flip", false], ["Brsh", tipDescriptor(name, dual.sampleId, dual.size)],
          ["BlnM", { enumType: "BlnM", enumValue: "Mltp" }], ["useScatter", false], ["Spcn", percent(25)], ["Cnt ", 1],
          ["bothAxes", false], ["countDynamics", off], ["scatterDynamics", off],
        ],
      }]] as const : []),
      ...(pose ? [
        ["useBrushPose", true], ["overridePoseTiltX", pose.tiltX !== undefined], ["overridePoseTiltY", pose.tiltY !== undefined],
        ["overridePoseAngle", pose.rotation !== undefined], ["overridePosePressure", pose.pressure !== undefined],
        ["brushPoseTiltX", pose.tiltX ?? 0], ["brushPoseTiltY", pose.tiltY ?? 0], ["brushPoseAngle", pose.rotation ?? 0], ["brushPosePressure", percent(pose.pressure ?? 100)],
      ] as const : []),
    ],
  };
}

export function abrSection(signature: string, body: Uint8Array): Uint8Array {
  return new AbrByteWriter().ascii("8BIM").ascii(signature).u32(body.length).raw(body).zeros(paddingOf(body.length)).out();
}

export function joinBytes(parts: readonly Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

export function studioAbrBytes({ samples, brushes, patterns }: {
  readonly samples: readonly AbrBytesSample[];
  readonly brushes?: readonly AbrBytesBrush[];
  readonly patterns?: readonly AbrBytesPattern[];
}): Uint8Array {
  const descriptor = new AbrByteWriter().u32(16);
  if (brushes) writeDescriptor(descriptor, { fields: [["Brsh", brushes.map(brushDescriptor)]] });
  return joinBytes([
    new AbrByteWriter().u16(10).u16(2).out(),
    abrSection("samp", joinBytes(samples.map(sampleBody))),
    ...(patterns ? [abrSection("patt", joinBytes(patterns.map(patternRecord)))] : []),
    ...(brushes ? [abrSection("desc", descriptor.out())] : []),
  ]);
}
