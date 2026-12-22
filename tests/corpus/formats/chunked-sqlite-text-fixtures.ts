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

/** 부호 없는 16비트 수들. 음수를 주면 `i16`의 비트가 된다. */
export function u16le(...values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setUint16(index * 2, value, true));
  return bytes;
}

export function f64le(...values: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(values.length * 8);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) => view.setFloat64(index * 8, value, true));
  return bytes;
}

export function utf16le(text: string): Uint8Array {
  return u16le(...Array.from({ length: text.length }, (_, index) => text.charCodeAt(index)));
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

export interface TextFontSpec {
  readonly name: string;
  readonly postScriptName: string;
}

/** 레코드 57의 내용: `i16 개수`와 글꼴마다 `i16 길이, UTF-8 이름, i16 길이, PostScript 이름`. */
export function encodeFontList(fonts: readonly TextFontSpec[]): Uint8Array {
  const text = (value: string): Uint8Array => {
    const bytes = UTF8.encode(value);
    return concatBytes(u16le(bytes.byteLength), bytes);
  };
  return concatBytes(u16le(fonts.length), ...fonts.map((font) => concatBytes(text(font.name), text(font.postScriptName))));
}

export interface TextSpanSpec {
  readonly start: number;
  readonly length: number;
  readonly value: Uint8Array;
  /** 크기 칸. 적지 않으면 값의 바이트 수다. */
  readonly size?: number;
}

/** 구간 레코드의 내용: `i32 개수`와 구간마다 `i32 시작, i32 길이, i32 크기, 값`. */
export function encodeTextSpans(spans: readonly TextSpanSpec[]): Uint8Array {
  return concatBytes(i32le(spans.length), ...spans.map((span) => concatBytes(i32le(span.start, span.length, span.size ?? span.value.byteLength), span.value)));
}

/** 글꼴 구간의 값: `u16 표지, u16 × 3 색, f64 크기, i16 이름 길이`와 UTF-16 이름. */
export function encodeFontSpan(spec: { readonly flags: number; readonly color?: readonly [number, number, number]; readonly size?: number; readonly name?: string }): Uint8Array {
  const name = spec.name ?? "";
  return concatBytes(u16le(spec.flags, ...(spec.color ?? [0, 0, 0])), f64le(spec.size ?? 0), u16le(name.length), utf16le(name));
}

/** 루비 구간의 값: `i16` 일곱 개(여섯째와 일곱째가 두 글자열의 길이)와 읽는 글자, 글꼴 이름. */
export function encodeRubySpan(reading: string, fontName = ""): Uint8Array {
  return concatBytes(u16le(1, 2, 3, 4, 5, reading.length, fontName.length), utf16le(reading), utf16le(fontName));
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
  readonly font?: TextFontSpec;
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
  if (spec.font !== undefined) records.push({ id: 57, payload: encodeFontList([spec.font]) });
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
