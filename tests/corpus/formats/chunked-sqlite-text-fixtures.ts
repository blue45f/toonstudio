/**
 * 텍스트 레이어 칸(`TextLayerAttributes`·`TextLayerStringArray`·`TextLayerAttributesArray`)을 만드는 시험용 인코더.
 * 배치는 설계 문서 3.8절(S1 06의 레코드 틀)을 따른다. 읽기 코드와 같은 이해에서 나온 인코더라서, 통과는 "코드가 우리의 이해대로
 * 동작한다"는 증거일 뿐이다.
 */

const UTF8 = new TextEncoder();

export function u32le(...values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setUint32(index * 4, value, true));
  return bytes;
}

export function i32le(...values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setInt32(index * 4, value, true));
  return bytes;
}

function u16le(value: number): Uint8Array {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, true);
  return bytes;
}

export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export interface TextRecordSpec {
  readonly id: number;
  readonly payload: Uint8Array;
}

/** `u32le ID, u32le 길이, 바이트`의 반복. */
export function encodeTextRecords(records: readonly TextRecordSpec[]): Uint8Array {
  return concatBytes(...records.flatMap((record) => [u32le(record.id, record.payload.byteLength), record.payload]));
}

/** 레코드 57의 내용: `u16 ?, u16 길이, UTF-8 이름, u16 길이, PostScript 이름`. */
export function encodeFontRecordPayload(name: string, postScriptName: string, first = 0): Uint8Array {
  const nameBytes = UTF8.encode(name);
  const postScriptBytes = UTF8.encode(postScriptName);
  return concatBytes(u16le(first), u16le(nameBytes.byteLength), nameBytes, u16le(postScriptBytes.byteLength), postScriptBytes);
}

export interface TextAttributesSpec {
  /** 레코드 32(글꼴 크기 × 100). */
  readonly fontSizeCentipoints?: number;
  /** 레코드 42(왼쪽·위·오른쪽·아래). */
  readonly bounds?: readonly [number, number, number, number];
  /** 레코드 45. */
  readonly balloonIndex?: number;
  /** 레코드 50. */
  readonly renderedOffscreenId?: number;
  /** 레코드 57. */
  readonly font?: { readonly name: string; readonly postScriptName: string };
  /** 레코드 63. */
  readonly size?: readonly [number, number];
  /** 레코드 64(x, y 네 쌍). */
  readonly corners?: readonly [number, number, number, number, number, number, number, number];
  /** 뒤에 덧붙일 다른 레코드. */
  readonly extra?: readonly TextRecordSpec[];
}

export function encodeTextAttributes(spec: TextAttributesSpec): Uint8Array {
  const records: TextRecordSpec[] = [];
  if (spec.fontSizeCentipoints !== undefined) records.push({ id: 32, payload: u32le(spec.fontSizeCentipoints) });
  if (spec.bounds !== undefined) records.push({ id: 42, payload: i32le(...spec.bounds) });
  if (spec.balloonIndex !== undefined) records.push({ id: 45, payload: u32le(spec.balloonIndex) });
  if (spec.renderedOffscreenId !== undefined) records.push({ id: 50, payload: u32le(spec.renderedOffscreenId) });
  if (spec.font !== undefined) records.push({ id: 57, payload: encodeFontRecordPayload(spec.font.name, spec.font.postScriptName) });
  if (spec.size !== undefined) records.push({ id: 63, payload: i32le(...spec.size) });
  if (spec.corners !== undefined) records.push({ id: 64, payload: i32le(...spec.corners) });
  records.push(...(spec.extra ?? []));
  return encodeTextRecords(records);
}

/** 배열 칸: 묶음마다 `u32le 길이` + 내용. */
export function encodeLengthPrefixed(parts: readonly Uint8Array[]): Uint8Array {
  return concatBytes(...parts.flatMap((part) => [u32le(part.byteLength), part]));
}

export function utf8(text: string): Uint8Array {
  return UTF8.encode(text);
}
