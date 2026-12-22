/**
 * 벡터 목록 데이터(`VectorObjectList.VectorData`의 외부 청크나 인라인 BLOB, 옛 BLOB 목록 열)를 만드는 시험용 인코더. 배치는 설계 문서 3.9절
 * (30차 개정: 공통 머리 뒤에 종류별 칸)을 따른다. 읽기 코드와 같은 이해에서 나온 인코더라서, 통과는 "코드가 우리의 이해대로 동작한다"는 증거일
 * 뿐이다.
 */

export interface VectorPointSpec {
  readonly x: number;
  readonly y: number;
  readonly flags?: number;
  readonly pressure?: number;
  /** 구간 외접 사각형(i32 × 4). */
  readonly segment?: readonly [number, number, number, number];
  /** 점 공통 크기(`commonPointSize`, 기본 88) 자리부터 쓸 조종점 실수(2차 베지에 둘, 3차 베지에 넷). 없으면 그 자리도 채움 바이트다. */
  readonly controls?: readonly number[];
  /** 점 +40부터 쓸 실수(10개까지)와 +80(u32)·+84(i32)(27차 개정). 주지 않은 칸은 채움 바이트로 남는다. */
  readonly details?: { readonly values?: readonly number[]; readonly randomState?: number; readonly tipCounter?: number };
}

export type VectorObjectKindSpec = "stroke" | "fill" | "balloon";

export interface VectorObjectSpec {
  /**
   * 종류별 칸의 종류. 생략하면 `headerSize`가 없을 때 획이고, 있으면 머리 크기 - 공통 머리 크기로 정한다(16 획, 4 채움, 24 말풍선, 그 밖은
   * 종류별 칸을 쓰지 않는다).
   */
  readonly kind?: VectorObjectKindSpec;
  /** 머리 크기(기본은 공통 머리 크기 + 종류별 칸 크기). */
  readonly headerSize?: number;
  /** 머리 +4의 공통 머리 크기(기본 72. CSP 5.1.5는 76을 쓴다). */
  readonly commonSize?: number;
  readonly pointSize?: number;
  /** 머리 +12의 점 공통 크기(기본 88). */
  readonly commonPointSize?: number;
  readonly flags?: number;
  readonly bounds?: readonly [number, number, number, number];
  readonly mainColor?: readonly [number, number, number];
  readonly subColor?: readonly [number, number, number];
  readonly opacity?: number;
  /** 공통 머리가 76 이상일 때 +72의 u32(기본 0). */
  readonly redraw?: number;
  /** 획: 칸 +0의 브러시 설정. 말풍선: 칸 +4의 테두리 브러시 설정. */
  readonly brushStyleId?: number;
  /** 획: 칸 +4의 브러시 크기(반지름). */
  readonly brushSize?: number;
  /** 획: 칸 +12, 말풍선: 칸 +20의 난수 씨앗. */
  readonly seed?: number;
  /** 채움: 칸 +0, 말풍선: 칸 +8의 `FillStyle.MainId`. */
  readonly fillStyleId?: number;
  /** 말풍선: 칸 +0의 플래그(기본 0x130). */
  readonly balloonFlags?: number;
  /** 말풍선: 칸 +12의 선 두께(반지름). */
  readonly lineSize?: number;
  readonly points?: readonly VectorPointSpec[];
  /** 머리 +16에 쓸 점 수(기본은 `points.length`). 어긋난 입력 시험용. */
  readonly pointCountOverride?: number;
}

const CLASS_BYTES: Readonly<Record<VectorObjectKindSpec, number>> = { stroke: 16, fill: 4, balloon: 24 };
const KIND_BY_CLASS_BYTES: ReadonlyMap<number, VectorObjectKindSpec> = new Map([
  [16, "stroke"],
  [4, "fill"],
  [24, "balloon"],
]);

/** 색 하나를 32비트 값의 상위 8비트에 넣는다. 하위 24비트에는 읽기 코드가 무시해야 하는 잡음을 넣는다. */
function setColor(put: Writer, at: number, color: readonly [number, number, number]): void {
  color.forEach((channel, index) => put.u32(at + index * 4, channel * 0x1000000 + 0x00a5b6c7));
}

/** `limit` 안에 드는 칸만 쓰는 도우미(머리 크기가 작은 어긋난 입력도 만들 수 있게). */
interface Writer {
  u32(at: number, value: number): void;
  i32(at: number, value: number): void;
  f64(at: number, value: number): void;
}

function writer(view: DataView, limit: number): Writer {
  const fits = (at: number, bytes: number): boolean => at >= 0 && at + bytes <= limit;
  return {
    u32: (at, value) => fits(at, 4) && view.setUint32(at, value, false),
    i32: (at, value) => fits(at, 4) && view.setInt32(at, value, false),
    f64: (at, value) => fits(at, 8) && view.setFloat64(at, value, false),
  } as Writer;
}

export function encodeVectorObject(spec: VectorObjectSpec): Uint8Array {
  const commonSize = spec.commonSize ?? 72;
  const kind = spec.kind ?? (spec.headerSize === undefined ? "stroke" : (KIND_BY_CLASS_BYTES.get(spec.headerSize - commonSize) ?? null));
  const headerSize = spec.headerSize ?? commonSize + (kind === null ? 0 : CLASS_BYTES[kind]);
  const pointSize = spec.pointSize ?? 88;
  const commonPointSize = spec.commonPointSize ?? 88;
  const points = spec.points ?? [];
  const bytes = new Uint8Array(headerSize + points.length * pointSize);
  const view = new DataView(bytes.buffer);
  const head = writer(view, headerSize);
  head.u32(0, headerSize);
  head.u32(4, commonSize);
  head.u32(8, pointSize);
  head.u32(12, commonPointSize);
  head.u32(16, spec.pointCountOverride ?? points.length);
  head.u32(20, spec.flags ?? 0x11);
  (spec.bounds ?? [0, 0, 10, 10]).forEach((value, index) => head.i32(24 + index * 4, value));
  setColor(head, 40, spec.mainColor ?? [0, 0, 0]);
  setColor(head, 52, spec.subColor ?? [255, 255, 255]);
  head.f64(64, spec.opacity ?? 1);
  if (commonSize >= 76) head.u32(72, spec.redraw ?? 0);
  const at = commonSize;
  if (kind === "stroke") {
    head.u32(at, spec.brushStyleId ?? 0);
    head.f64(at + 4, spec.brushSize ?? 0);
    head.u32(at + 12, spec.seed ?? 0);
  } else if (kind === "fill") {
    head.u32(at, spec.fillStyleId ?? 0);
  } else if (kind === "balloon") {
    head.u32(at, spec.balloonFlags ?? 0x130);
    head.u32(at + 4, spec.brushStyleId ?? 0);
    head.u32(at + 8, spec.fillStyleId ?? 0);
    head.f64(at + 12, spec.lineSize ?? 0);
    head.u32(at + 20, spec.seed ?? 0);
  }
  points.forEach((point, index) => {
    const start = headerSize + index * pointSize;
    const put = writer(new DataView(bytes.buffer, start, pointSize), pointSize);
    put.f64(0, point.x);
    put.f64(8, point.y);
    (point.segment ?? [0, 0, 0, 0]).forEach((value, corner) => put.i32(16 + corner * 4, value));
    put.u32(32, point.flags ?? 0);
    if (pointSize >= 40) view.setFloat32(start + 36, point.pressure ?? 1, false);
    // 쓰지 않은 나머지 바이트는 0이 아닌 값으로 채워 읽기 코드가 건드리지 않는지(또는 그대로 옮기는지) 본다.
    for (let filler = start + 40; filler < start + pointSize; filler += 1) bytes[filler] = 0x5a;
    (point.controls ?? []).forEach((value, control) => put.f64(commonPointSize + control * 8, value));
    (point.details?.values ?? []).forEach((value, detail) => {
      if (40 + detail * 4 + 4 <= pointSize) view.setFloat32(start + 40 + detail * 4, value, false);
    });
    if (point.details?.randomState !== undefined) put.u32(80, point.details.randomState);
    if (point.details?.tipCounter !== undefined) put.i32(84, point.details.tipCounter);
  });
  return bytes;
}

/** 객체를 이어 붙인다. `lengthPrefix`이면 앞에 `u32 0, u32 나머지 길이`를 붙인다(외부 청크의 데이터 길이가 남아 있는 경우). */
export function encodeVectorData(objects: readonly VectorObjectSpec[], options: { readonly lengthPrefix?: boolean } = {}): Uint8Array {
  const parts = objects.map(encodeVectorObject);
  const body = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.byteLength;
  }
  if (options.lengthPrefix !== true) return body;
  const prefixed = new Uint8Array(8 + body.byteLength);
  new DataView(prefixed.buffer).setUint32(4, body.byteLength, false);
  prefixed.set(body, 8);
  return prefixed;
}
