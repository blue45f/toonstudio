/** Adobe 공개 PSD/PSB 규격의 8비트 RGB 레이어를 크기·순서·투명도와 함께 저장한다. */
import {
  layeredPsdRecordExtraBytes,
  planLayeredPsdEncoding,
} from "./layered-psd-size";
import {
  BLEND_TO_FOURCC,
  LAYERED_PSD_LIMITS,
  compositeLayeredDocumentRgba,
  validateLayeredPsdTree,
  type LayeredPsdEncodeOptions,
  type LayeredPsdNodeInput,
  type LayeredPsdRasterInput,
} from "./layered-psd-types";


export {
  BLEND_TO_FOURCC, FOURCC_TO_BLEND, LAYERED_PSD_LIMITS, assertLayeredPsdDimensions,
  compositeLayeredDocumentRgba, validateLayeredPsdTree,
} from "./layered-psd-types";
export type {
  DecodedLayeredPsdDocument, DecodedLayeredPsdLayer, LayeredPsdBlendMode, LayeredPsdDecodeAllocation,
  LayeredPsdDecodeOptions, LayeredPsdEncodeOptions, LayeredPsdGroupInput, LayeredPsdNodeInput,
  LayeredPsdRasterInput,
} from "./layered-psd-types";
export {
  estimateLayeredPsdOrPsbBytes,
  assertLayeredPsdExportFits,
  type LayeredPsdSizeNode,
  type LayeredPsdSizeOptions,
} from "./layered-psd-size";
export { decodeLayeredPsdOrPsb } from "./layered-psd-decoder";

class ByteBuilder {
  private readonly buffer: Uint8Array;
  private position = 0;
  constructor(capacity: number) {
    if (
      !Number.isSafeInteger(capacity) ||
      capacity < 0 ||
      capacity > LAYERED_PSD_LIMITS.maxBytes
    )
      throw new Error("PSD 파일 크기가 지원 한도를 초과했어요.");
    this.buffer = new Uint8Array(capacity);
  }
  get length(): number {
    return this.position;
  }
  private reserve(count: number): void {
    if (
      !Number.isSafeInteger(count) ||
      count < 0 ||
      count > this.buffer.byteLength - this.position
    )
      throw new Error("PSD 출력 구획의 길이가 일치하지 않아요.");
  }
  u8(value: number): void {
    this.reserve(1);
    this.buffer[this.position++] = value;
  }
  u16(value: number): void {
    this.reserve(2);
    this.buffer[this.position++] = value >>> 8;
    this.buffer[this.position++] = value;
  }
  u32(value: number): void {
    this.reserve(4);
    this.buffer[this.position++] = value >>> 24;
    this.buffer[this.position++] = value >>> 16;
    this.buffer[this.position++] = value >>> 8;
    this.buffer[this.position++] = value;
  }
  lengthValue(value: number, psb: boolean): void {
    if (psb) this.u32(Math.floor(value / 0x1_0000_0000));
    this.u32(value);
  }
  fourCc(value: string): void {
    for (let i = 0; i < 4; i += 1) this.u8(value.charCodeAt(i));
  }
  bytes(value: Uint8Array): void {
    this.reserve(value.byteLength);
    this.buffer.set(value, this.position);
    this.position += value.byteLength;
  }
  zeros(count: number): void {
    this.reserve(count);
    this.position += count;
  }
  channel(rgba: Uint8Array, component: number, whiteMatte = false): void {
    const pixels = rgba.byteLength / 4;
    this.reserve(pixels);
    for (let p = 0; p < pixels; p += 1) {
      const value = rgba[p * 4 + component]!;
      const alpha = rgba[p * 4 + 3]!;
      // Photoshop의 merged RGB만 흰색 매트로 저장한다. 레이어 채널은 straight RGBA다.
      this.buffer[this.position++] =
        whiteMatte && component < 3 && alpha > 0 && alpha < 255
          ? Math.round((value * alpha) / 255 + (255 - alpha))
          : value;
    }
  }
  finish(): Uint8Array {
    if (this.position !== this.buffer.byteLength)
      throw new Error("PSD 출력 길이가 사전 계산과 달라요.");
    return this.buffer;
  }
}

interface FlatRecord {
  readonly name: string;
  readonly visible: boolean;
  readonly opacity: number;
  readonly blend: string;
  readonly divider: 1 | 3 | null;
  readonly sectionBlend: string | null;
  readonly raster: LayeredPsdRasterInput | null;
}

function flatten(
  nodes: readonly LayeredPsdNodeInput[],
  records: FlatRecord[]
): void {
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i]!;
    if (node.kind === "folder") {
      records.push({
        name: "</Layer group>",
        visible: true,
        opacity: 1,
        blend: "norm",
        divider: 3,
        sectionBlend: null,
        raster: null,
      });
      flatten(node.children, records);
      const sectionBlend = BLEND_TO_FOURCC[node.blendMode ?? "pass-through"];
      records.push({
        name: node.name,
        visible: node.visible,
        opacity: node.opacity,
        blend: sectionBlend === "pass" ? "norm" : sectionBlend,
        divider: 1,
        sectionBlend,
        raster: null,
      });
    } else
      records.push({
        name: node.name,
        visible: node.visible,
        opacity: node.opacity,
        blend: BLEND_TO_FOURCC[node.blendMode ?? "normal"],
        divider: null,
        sectionBlend: null,
        raster: node,
      });
  }
}

function extraData(record: FlatRecord): Uint8Array {
  const asciiLength = Math.min(255, record.name.length);
  const pascalLength = Math.ceil((asciiLength + 1) / 4) * 4;
  const unicodeLength = 4 + record.name.length * 2;
  const sectionLength = record.sectionBlend ? 12 : 4;
  const length = layeredPsdRecordExtraBytes(
    record.name,
    record.divider !== null,
    record.sectionBlend !== null
  );
  const output = new ByteBuilder(length);
  output.u32(0);
  output.u32(0); // 마스크와 사용자 지정 합성 범위 없음
  output.u8(asciiLength);
  for (let i = 0; i < asciiLength; i += 1) {
    const code = record.name.charCodeAt(i);
    output.u8(code >= 0x20 && code <= 0x7e ? code : 0x5f);
  }
  output.zeros(pascalLength - asciiLength - 1);
  output.fourCc("8BIM");
  output.fourCc("luni");
  output.u32(unicodeLength);
  output.u32(record.name.length);
  for (let i = 0; i < record.name.length; i += 1)
    output.u16(record.name.charCodeAt(i));
  if (record.divider !== null) {
    output.fourCc("8BIM");
    output.fourCc("lsct");
    output.u32(sectionLength);
    output.u32(record.divider);
    if (record.sectionBlend) {
      output.fourCc("8BIM");
      output.fourCc(record.sectionBlend);
    }
  }
  return output.finish();
}

/** 저장한 8비트 불투명도와 내장 합성 이미지가 같은 값을 사용하게 한다. */
function storedOpacityLayers(
  nodes: readonly LayeredPsdNodeInput[]
): LayeredPsdNodeInput[] {
  return nodes.map((node) => {
    const opacity = Math.round(node.opacity * 255) / 255;
    return node.kind === "folder"
      ? { ...node, opacity, children: storedOpacityLayers(node.children) }
      : { ...node, opacity };
  });
}

export function encodeLayeredPsdOrPsb(
  options: LayeredPsdEncodeOptions
): Uint8Array {
  if (
    options.format !== undefined &&
    options.format !== "psd" &&
    options.format !== "psb"
  )
    throw new Error("지원하지 않는 PSD 저장 형식이에요.");
  validateLayeredPsdTree(
    options.canvasWidth,
    options.canvasHeight,
    options.layers
  );
  if (options.layers.length === 0)
    throw new Error(
      "PSD 투명도를 보존하려면 내보낼 레이어가 하나 이상 필요해요."
    );
  const psb = options.format === "psb";
  const storedLayers = storedOpacityLayers(options.layers);
  const records: FlatRecord[] = [];
  flatten(storedLayers, records);
  const { unpaddedLayerLength, layerLength, maskLength, fileLength } =
    planLayeredPsdEncoding(options);
  const extras = records.map(extraData);
  // 전체 길이를 먼저 계산해 거대한 채널 배열이나 파일 전체 사본을 반복해서 만들지 않는다.
  const file = new ByteBuilder(fileLength);
  file.fourCc("8BPS");
  file.u16(psb ? 2 : 1);
  file.zeros(6);
  file.u16(4);
  file.u32(options.canvasHeight);
  file.u32(options.canvasWidth);
  file.u16(8);
  file.u16(3);
  file.u32(0);
  file.u32(0);
  file.lengthValue(maskLength, psb);
  file.lengthValue(layerLength, psb);
  file.u16(0x1_0000 - records.length); // 음수 레이어 수는 합성 알파 채널을 뜻한다.
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i]!;
    const raster = record.raster;
    const x = raster?.x ?? 0;
    const y = raster?.y ?? 0;
    file.u32(y >>> 0);
    file.u32(x >>> 0);
    file.u32((y + (raster?.height ?? 0)) >>> 0);
    file.u32((x + (raster?.width ?? 0)) >>> 0);
    file.u16(4);
    for (const id of [-1, 0, 1, 2]) {
      file.u16(id < 0 ? 0xffff : id);
      file.lengthValue(2 + (raster ? raster.width * raster.height : 0), psb);
    }
    file.fourCc("8BIM");
    file.fourCc(record.blend);
    file.u8(Math.round(record.opacity * 255));
    file.u8(0);
    file.u8(record.visible ? 0 : 2);
    file.u8(0);
    file.u32(extras[i]!.byteLength);
    file.bytes(extras[i]!);
  }
  for (const record of records) {
    for (const component of [3, 0, 1, 2]) {
      file.u16(0);
      if (record.raster) file.channel(record.raster.rgba, component);
    }
  }
  file.zeros(layerLength - unpaddedLayerLength);
  file.u32(0);
  const composite = compositeLayeredDocumentRgba(
    options.canvasWidth,
    options.canvasHeight,
    storedLayers
  );
  file.u16(0);
  for (const component of [0, 1, 2, 3])
    file.channel(composite, component, true);
  return file.finish();
}
