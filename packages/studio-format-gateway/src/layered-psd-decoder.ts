/** 길이 구획을 벗어나지 않는 8비트 RGB PSD/PSB 레이어 디코더. */
import { matchesBuiltinSrgbProfile } from "./layered-psd-srgb";
import {
  FOURCC_TO_BLEND,
  LAYERED_PSD_LIMITS,
  assertLayeredPsdDimensions,
  compositeLayeredDocumentRgba,
  validateLayeredPsdTree,
  type DecodedLayeredPsdDocument,
  type DecodedLayeredPsdLayer,
  type LayeredPsdBlendMode,
  type LayeredPsdDecodeOptions,
  type LayeredPsdNodeInput,
} from "./layered-psd-types";

function invalid(reason: string): never {
  throw new Error(`PSD/PSB 파일이 손상되었어요: ${reason}`);
}
function unsupported(reason: string): never {
  throw new Error(`현재 지원하지 않는 PSD/PSB 기능이에요: ${reason}`);
}

class Reader {
  readonly view: DataView;
  position = 0;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get remaining(): number {
    return this.bytes.byteLength - this.position;
  }
  require(length: number): void {
    if (!Number.isSafeInteger(length) || length < 0 || length > this.remaining)
      invalid("선언한 길이가 구획 경계를 벗어나요.");
  }
  take(length: number): Uint8Array {
    this.require(length);
    const start = this.position;
    this.position += length;
    return this.bytes.subarray(start, this.position);
  }
  skip(length: number): void {
    this.take(length);
  }
  u8(): number {
    this.require(1);
    return this.bytes[this.position++]!;
  }
  u16(): number {
    this.require(2);
    const value = this.view.getUint16(this.position, false);
    this.position += 2;
    return value;
  }
  i16(): number {
    this.require(2);
    const value = this.view.getInt16(this.position, false);
    this.position += 2;
    return value;
  }
  u32(): number {
    this.require(4);
    const value = this.view.getUint32(this.position, false);
    this.position += 4;
    return value;
  }
  i32(): number {
    this.require(4);
    const value = this.view.getInt32(this.position, false);
    this.position += 4;
    return value;
  }
  length(psb: boolean): number {
    if (!psb) return this.u32();
    const value = this.u32() * 0x1_0000_0000 + this.u32();
    if (!Number.isSafeInteger(value))
      invalid("64비트 길이를 안전하게 표현할 수 없어요.");
    return value;
  }
  fourCc(): string {
    return String.fromCharCode(...this.take(4));
  }
  section(length: number): Reader {
    return new Reader(this.take(length));
  }
  padding(maximum: number): void {
    if (
      this.remaining > maximum ||
      this.take(this.remaining).some((byte) => byte !== 0)
    )
      invalid("구획 끝에 예상하지 못한 데이터가 있어요.");
  }
}

/** 리소스 경계를 확인하고 변환·보존하지 못하는 색상 프로필은 조용히 버리지 않는다. */
function readImageResources(resources: Reader, psb: boolean) {
  let builtinSrgb = false;
  let hasRealMergedData = true;
  let count = 0;
  const ids = new Set<number>();
  while (resources.remaining > 0) {
    count += 1;
    if (count > LAYERED_PSD_LIMITS.maxImageResources)
      unsupported("이미지 리소스 수 한도");
    if (resources.fourCc() !== "8BIM")
      invalid("이미지 리소스 서명이 올바르지 않아요.");
    const id = resources.u16();
    if (ids.has(id)) invalid("이미지 리소스 ID가 중복되었어요.");
    ids.add(id);
    const nameLength = resources.u8();
    resources.skip(nameLength);
    resources.skip((nameLength + 1) % 2);
    const length = resources.u32();
    const data = resources.section(length);
    resources.skip(length % 2);
    if (id === 1039) {
      if (psb || !matchesBuiltinSrgbProfile(data.bytes))
        unsupported(
          "ICC 색상 프로필: sRGB로 변환한 뒤 프로필 없이 저장해 주세요."
        );
      builtinSrgb = true;
    }
    if (id === 1057) {
      if (data.u32() !== 1) unsupported("버전 정보 리소스 형식");
      const realMerged = data.u8();
      if (realMerged > 1) invalid("합성 이미지 유무 플래그가 올바르지 않아요.");
      hasRealMergedData = realMerged === 1;
      for (let i = 0; i < 2; i += 1) data.skip(data.u32() * 2);
      data.u32(); // 작성 애플리케이션의 파일 버전
      data.padding(0);
    }
    if (id === 1041) {
      if (length !== 1) invalid("ICC 프로필 플래그 길이가 올바르지 않아요.");
      const untagged = data.u8();
      if (untagged > 1) invalid("ICC 프로필 플래그 값이 올바르지 않아요.");
      if (untagged === 1) unsupported("의도적으로 색상 프로필을 해제한 문서");
    }
  }
  return { hasRealMergedData, builtinSrgb };
}

const MAC_ROMAN = new TextDecoder("macintosh");

function blendMode(key: string): LayeredPsdBlendMode {
  if (!Object.hasOwn(FOURCC_TO_BLEND, key)) unsupported(`합성 방식 ${key}`);
  return FOURCC_TO_BLEND[key]!;
}

function decodePackBitsRows(
  data: Uint8Array,
  rowLengths: readonly number[],
  width: number
): Uint8Array {
  const reader = new Reader(data);
  const out = new Uint8Array(width * rowLengths.length);
  for (let y = 0; y < rowLengths.length; y += 1) {
    const row = reader.section(rowLengths[y]!);
    let written = 0;
    while (row.remaining > 0) {
      const tag = row.u8();
      if (tag === 128) continue; // PackBits의 명시적인 no-op
      const count = tag < 128 ? tag + 1 : 257 - tag;
      if (written + count > width) invalid("RLE 행이 레이어 너비보다 길어요.");
      if (tag < 128) out.set(row.take(count), y * width + written);
      else out.fill(row.u8(), y * width + written, y * width + written + count);
      written += count;
    }
    if (written !== width) invalid("RLE 행의 픽셀이 부족해요.");
  }
  reader.padding(0);
  return out;
}

function rowLengths(reader: Reader, count: number, psb: boolean): number[] {
  reader.require(count * (psb ? 4 : 2));
  const lengths: number[] = [];
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const length = psb ? reader.u32() : reader.u16();
    sum += length;
    lengths.push(length);
  }
  reader.require(sum);
  return lengths;
}

function decodeChannel(
  reader: Reader,
  width: number,
  height: number,
  psb: boolean
): Uint8Array {
  const compression = reader.u16();
  const pixels = width * height;
  if (compression === 0) {
    const plane = reader.take(pixels);
    reader.padding(pixels % 2);
    return plane;
  }
  if (compression === 1) {
    const lengths = rowLengths(reader, height, psb);
    const size = lengths.reduce((sum, length) => sum + length, 0);
    const plane = decodePackBitsRows(reader.take(size), lengths, width);
    reader.padding(0);
    return plane;
  }
  return unsupported(`채널 압축 ${compression} (Raw·PackBits RLE만 지원)`);
}

interface RawRecord {
  readonly name: string;
  readonly visible: boolean;
  readonly opacity: number;
  readonly blendMode: LayeredPsdBlendMode;
  readonly divider: number;
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
  readonly channels: readonly {
    readonly id: number;
    readonly length: number;
  }[];
}

const PSB_8BYTE_KEYS = new Set([
  "LMsk",
  "Lr16",
  "Lr32",
  "Layr",
  "Mt16",
  "Mt32",
  "Mtrn",
  "Alph",
  "FMsk",
  "lnk2",
  "FEid",
  "FXid",
  "PxSD",
]);
// 렌더링에 영향을 주지 않는 식별·이름·편집기 메타데이터만 건너뛴다.
const METADATA_KEYS = new Set([
  "lyid",
  "lclr",
  "lspf",
  "lnsr",
  "lyvr",
  "shmd",
  "fxrp",
]);

function additionalInfo(
  extra: Reader,
  psb: boolean
): {
  name: string | null;
  divider: number;
  sectionBlend: LayeredPsdBlendMode | null;
} {
  let name: string | null = null;
  let divider = 0;
  let dividerSeen = false;
  let sectionBlend: LayeredPsdBlendMode | null = null;
  while (extra.remaining >= 12) {
    const signature = extra.fourCc();
    if (signature !== "8BIM" && signature !== "8B64")
      invalid("추가 레이어 정보 서명이 올바르지 않아요.");
    const key = extra.fourCc();
    const length = extra.length(psb && PSB_8BYTE_KEYS.has(key));
    const block = extra.section(length);
    if (length % 2) extra.skip(1);
    if (key === "luni") {
      if (name !== null) invalid("레이어 이름이 중복 선언되었어요.");
      const count = block.u32();
      if (count > LAYERED_PSD_LIMITS.maxNameCodeUnits + 1)
        unsupported("레이어 이름 길이 한도");
      block.require(count * 2);
      let text = "";
      for (let i = 0; i < count; i += 1)
        text += String.fromCharCode(block.u16());
      if (text.endsWith("\0")) text = text.slice(0, -1);
      if (
        text.includes("\0") ||
        text.length > LAYERED_PSD_LIMITS.maxNameCodeUnits
      )
        invalid("레이어 이름이 올바르지 않아요.");
      block.padding(2);
      name = text;
    } else if (key === "lsct" || key === "lsdk") {
      if (dividerSeen || ![4, 12, 16].includes(length))
        invalid("폴더 구획 정보가 올바르지 않아요.");
      dividerSeen = true;
      divider = block.u32();
      if (divider > 3) unsupported("폴더 구획 종류");
      if (block.remaining >= 8) {
        if (block.fourCc() !== "8BIM")
          invalid("폴더 합성 서명이 올바르지 않아요.");
        sectionBlend = blendMode(block.fourCc());
      }
      if (block.remaining && block.u32() !== 0)
        unsupported("애니메이션 장면 그룹");
    } else if (key === "iOpa") {
      if (![1, 4].includes(length) || block.u8() !== 255)
        unsupported("채우기 불투명도");
      block.padding(3);
    } else if (key === "knko") {
      if (block.take(block.remaining).some((value) => value !== 0))
        unsupported("녹아웃 합성");
    } else if (key === "brst") {
      if (length !== 0) unsupported("채널 합성 제한");
    } else if (key === "clbl" || key === "infx") {
      if (length !== 4 || block.u8() > 1)
        invalid("합성 플래그가 올바르지 않아요.");
      block.padding(3);
    } else if (!METADATA_KEYS.has(key)) {
      unsupported(
        `추가 레이어 정보 ${key} (마스크·효과·텍스트·조정·스마트 오브젝트는 보존할 수 없어요)`
      );
    }
  }
  extra.padding(3);
  return { name, divider, sectionBlend };
}

function readRecord(reader: Reader, psb: boolean): RawRecord {
  const top = reader.i32();
  const left = reader.i32();
  const bottom = reader.i32();
  const right = reader.i32();
  const width = right - left;
  const height = bottom - top;
  assertLayeredPsdDimensions(width, height, false);
  const count = reader.u16();
  if (count > 4) unsupported("추가 채널 또는 레이어 마스크");
  const channels: { id: number; length: number }[] = [];
  const ids = new Set<number>();
  for (let i = 0; i < count; i += 1) {
    const id = reader.i16();
    const length = reader.length(psb);
    if (![-1, 0, 1, 2].includes(id))
      unsupported("레이어 마스크 또는 RGB 이외 채널");
    if (ids.has(id) || length < 2 || length > LAYERED_PSD_LIMITS.maxBytes)
      invalid("레이어 채널 정보가 올바르지 않아요.");
    ids.add(id);
    channels.push({ id, length });
  }
  if (reader.fourCc() !== "8BIM")
    invalid("레이어 합성 서명이 올바르지 않아요.");
  const mode = blendMode(reader.fourCc());
  const opacity = reader.u8() / 255;
  if (reader.u8() !== 0) unsupported("클리핑 레이어");
  const flags = reader.u8();
  reader.skip(1);
  const extra = reader.section(reader.u32());
  const maskLength = extra.u32();
  if (maskLength !== 0) unsupported("레이어 마스크");
  const ranges = extra.section(extra.u32());
  if (ranges.remaining % 8) invalid("합성 범위의 길이가 올바르지 않아요.");
  while (ranges.remaining > 0) {
    if (
      ranges.u8() !== 0 ||
      ranges.u8() !== 0 ||
      ranges.u8() !== 255 ||
      ranges.u8() !== 255
    )
      unsupported("사용자 지정 합성 범위");
  }
  const nameLength = extra.u8();
  const legacyName = MAC_ROMAN.decode(extra.take(nameLength));
  extra.skip((4 - ((nameLength + 1) % 4)) % 4);
  const additional = additionalInfo(extra, psb);
  const divider = additional.divider;
  const finalMode = additional.sectionBlend ?? mode;
  if (divider === 0 && finalMode === "pass-through")
    unsupported("래스터의 폴더 통과 합성");
  if (divider !== 0 && width * height !== 0)
    unsupported("픽셀을 갖는 폴더 구획");
  if (
    divider === 0 &&
    width * height > 0 &&
    ![0, 1, 2].every((id) => ids.has(id))
  )
    invalid("RGB 레이어 채널이 부족해요.");
  if (divider === 0 && (flags & 0x18) === 0x18) unsupported("비래스터 레이어");
  return {
    name: additional.name ?? legacyName,
    visible: (flags & 2) === 0,
    opacity,
    blendMode: finalMode,
    divider,
    top,
    left,
    bottom,
    right,
    width,
    height,
    channels,
  };
}

function decodeComposite(
  reader: Reader,
  width: number,
  height: number,
  channelCount: number,
  psb: boolean
): Uint8Array {
  const pixels = width * height;
  const compression = reader.u16();
  const out = new Uint8Array(pixels * 4);
  if (channelCount === 3)
    for (let p = 0; p < pixels; p += 1) out[p * 4 + 3] = 255;
  let lengths: number[] = [];
  if (compression === 1)
    lengths = rowLengths(reader, channelCount * height, psb);
  else if (compression !== 0) unsupported(`합성 이미지 압축 ${compression}`);
  for (let c = 0; c < channelCount; c += 1) {
    const rows = lengths.slice(c * height, (c + 1) * height);
    const plane =
      compression === 0
        ? reader.take(pixels)
        : decodePackBitsRows(
            reader.take(rows.reduce((sum, length) => sum + length, 0)),
            rows,
            width
          );
    for (let p = 0; p < pixels; p += 1) out[p * 4 + c] = plane[p]!;
  }
  reader.padding(0);
  if (channelCount === 4) {
    for (let p = 0; p < pixels; p += 1) {
      const offset = p * 4;
      const alpha = out[offset + 3]!;
      if (alpha > 0 && alpha < 255) {
        for (let c = 0; c < 3; c += 1) {
          out[offset + c] = Math.max(
            0,
            Math.min(
              255,
              Math.round(((out[offset + c]! - (255 - alpha)) * 255) / alpha)
            )
          );
        }
      }
    }
  }
  return out;
}

export function decodeLayeredPsdOrPsb(
  bytes: Uint8Array,
  options: LayeredPsdDecodeOptions = {},
): DecodedLayeredPsdDocument {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength < 26 ||
    bytes.byteLength > LAYERED_PSD_LIMITS.maxBytes
  )
    invalid("파일 크기가 지원 범위를 벗어나요.");
  const reader = new Reader(bytes);
  if (reader.fourCc() !== "8BPS") invalid("8BPS 서명이 없어요.");
  const version = reader.u16();
  if (version !== 1 && version !== 2) unsupported("파일 버전");
  const psb = version === 2;
  if (reader.take(6).some((value) => value !== 0))
    invalid("예약된 헤더 바이트가 0이 아니에요.");
  const channelCount = reader.u16();
  if (channelCount !== 3 && channelCount !== 4)
    unsupported("RGB 및 투명도 이외의 합성 채널");
  const canvasHeight = reader.u32();
  const canvasWidth = reader.u32();
  assertLayeredPsdDimensions(canvasWidth, canvasHeight);
  if (reader.u16() !== 8 || reader.u16() !== 3)
    unsupported("8비트 RGB 이외의 색상 모드");
  if (reader.u32() !== 0) unsupported("색상 모드 데이터");
  const { hasRealMergedData, builtinSrgb } = readImageResources(
    reader.section(reader.u32()),
    psb
  );
  const maskSection = reader.section(reader.length(psb));
  const records: RawRecord[] = [];
  let layerData = new Reader(new Uint8Array(0));
  let hasMergedAlpha = false;
  if (maskSection.remaining > 0) {
    layerData = maskSection.section(maskSection.length(psb));
    if (layerData.remaining > 0) {
      const signedCount = layerData.i16();
      hasMergedAlpha = signedCount < 0;
      const count = Math.abs(signedCount);
      if (count > LAYERED_PSD_LIMITS.maxNodes * 2)
        unsupported("레이어 레코드 수 한도");
      for (let i = 0; i < count; i += 1)
        records.push(readRecord(layerData, psb));
    }
    // 확인한 내장 sRGB PSD는 레이어 구획에서 바로 끝날 수 있다.
    // 일부만 남은 길이 필드(1~3바이트)는 기존대로 거절한다.
    const omittedMask = builtinSrgb && records.length > 0 && maskSection.remaining === 0;
    if (!omittedMask && maskSection.u32() !== 0) unsupported("전역 레이어 마스크");
    if (maskSection.remaining > 0) additionalInfo(maskSection, psb);
  }
  if ((channelCount === 4) !== hasMergedAlpha)
    unsupported("합성 투명도로 표시되지 않은 추가 알파 채널");
  const declaredChannelBytes = records.reduce(
    (sum, record) =>
      sum +
      record.channels.reduce(
        (channelSum, channel) => channelSum + channel.length,
        0
      ),
    0
  );
  layerData.require(declaredChannelBytes);
  const layerContentLength = layerData.position + declaredChannelBytes;
  const layerPadding = layerData.remaining - declaredChannelBytes;
  const pad2 = (2 - (layerContentLength % 2)) % 2;
  const pad4 = (4 - (layerContentLength % 4)) % 4;
  if (layerPadding !== pad2 && layerPadding !== pad4)
    invalid("레이어 이미지 구획의 길이가 일치하지 않아요.");

  const folders: string[] = [];
  const layers: DecodedLayeredPsdLayer[] = [];
  const layerByRecord = new Map<number, number>();
  let rasterPixels = 0;
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const record = records[i]!;
    if (record.divider === 3) {
      if (folders.length === 0)
        invalid("닫는 폴더 구획에 대응하는 폴더가 없어요.");
      folders.pop();
      continue;
    }
    if (
      layers.length >= LAYERED_PSD_LIMITS.maxNodes ||
      folders.length >= LAYERED_PSD_LIMITS.maxDepth
    )
      unsupported("레이어 수·폴더 중첩 한도");
    const kind =
      record.divider === 1 || record.divider === 2 ? "folder" : "raster";
    if (kind === "raster") rasterPixels += record.width * record.height;
    if (rasterPixels > LAYERED_PSD_LIMITS.maxRasterPixels)
      unsupported("전체 래스터 픽셀 수 한도");
    const id = `psd-node-${layers.length + 1}`;
    layerByRecord.set(i, layers.length);
    layers.push({
      id,
      name: record.name,
      parentId: folders.at(-1) ?? null,
      depth: folders.length,
      kind,
      visible: record.visible,
      opacity: record.opacity,
      blendMode: record.blendMode,
      top: record.top,
      left: record.left,
      bottom: record.bottom,
      right: record.right,
      width: record.width,
      height: record.height,
      rgba: new Uint8Array(0),
    });
    if (kind === "folder") folders.push(id);
  }
  if (folders.length !== 0) invalid("폴더를 닫는 구획이 없어요.");
  options.beforePixelAllocation?.({
    rasterBytes: rasterPixels * 4,
    compositeBytes: canvasWidth * canvasHeight * 4,
    largestRasterBytes: records.reduce((largest, record) => Math.max(largest,
      record.divider === 0 ? record.width * record.height * 4 : 0), 0),
  });
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i]!;
    const index = layerByRecord.get(i);
    const pixels = record.width * record.height;
    const rgba = new Uint8Array(record.divider === 0 ? pixels * 4 : 0);
    if (record.divider === 0)
      for (let p = 0; p < pixels; p += 1) rgba[p * 4 + 3] = 255;
    for (const channel of record.channels) {
      const plane = decodeChannel(
        layerData.section(channel.length),
        record.width,
        record.height,
        psb
      );
      if (record.divider === 0) {
        const c = channel.id === -1 ? 3 : channel.id;
        for (let p = 0; p < pixels; p += 1) rgba[p * 4 + c] = plane[p]!;
      }
    }
    if (index !== undefined) layers[index] = { ...layers[index]!, rgba };
  }
  layerData.padding(layerPadding);
  const tree: LayeredPsdNodeInput[] = [];
  const childrenById = new Map<string, LayeredPsdNodeInput[]>();
  for (const layer of layers) {
    const common = {
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
    };
    let node: LayeredPsdNodeInput;
    if (layer.kind === "folder") {
      const children: LayeredPsdNodeInput[] = [];
      childrenById.set(layer.id, children);
      node = { ...common, kind: "folder", children };
    } else
      node = {
        ...common,
        kind: "raster",
        x: layer.left,
        y: layer.top,
        width: layer.width,
        height: layer.height,
        rgba: layer.rgba,
      };
    (layer.parentId ? childrenById.get(layer.parentId)! : tree).push(node);
  }
  validateLayeredPsdTree(canvasWidth, canvasHeight, tree);
  const merged = decodeComposite(
    reader,
    canvasWidth,
    canvasHeight,
    channelCount,
    psb
  );
  if (!hasRealMergedData && tree.length === 0)
    unsupported("실제 합성 이미지와 복원할 레이어가 없는 문서");
  return {
    format: psb ? "psb" : "psd",
    canvasWidth,
    canvasHeight,
    layers,
    compositeRgba: hasRealMergedData
      ? merged
      : compositeLayeredDocumentRgba(canvasWidth, canvasHeight, tree),
  };
}
