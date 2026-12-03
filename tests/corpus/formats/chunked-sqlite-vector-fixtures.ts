/**
 * 벡터 목록 데이터(`VectorObjectList.VectorData`의 외부 청크)를 만드는 시험용 인코더. 배치는 설계 문서 3.9절(S1 05)을 따른다. 읽기 코드와
 * 같은 이해에서 나온 인코더라서, 통과는 "코드가 우리의 이해대로 동작한다"는 증거일 뿐이다.
 */

export interface VectorPointSpec {
  readonly x: number;
  readonly y: number;
  readonly flags?: number;
  readonly pressure?: number;
  /** 구간 외접 사각형(i32 × 4). 읽기 코드는 쓰지 않는다. */
  readonly segment?: readonly [number, number, number, number];
  /** 점 +88부터 쓸 조종점 실수(104바이트 점은 둘, 120바이트 점은 넷). 없으면 그 자리도 채움 바이트다. */
  readonly controls?: readonly number[];
  /** 점 +40부터 쓸 실수(10개까지)와 +80(u32)·+84(i32)(27차 개정). 주지 않은 칸은 채움 바이트로 남는다. */
  readonly details?: { readonly values?: readonly number[]; readonly randomState?: number; readonly tipCounter?: number };
}

export interface VectorObjectSpec {
  readonly headerSize?: 76 | 88 | 92 | 96 | number;
  readonly pointSize?: 88 | 104 | 120 | number;
  readonly flags?: number;
  readonly bounds?: readonly [number, number, number, number];
  readonly mainColor?: readonly [number, number, number];
  readonly subColor?: readonly [number, number, number];
  readonly opacity?: number;
  /** 머리 88의 브러시 설정과 크기. */
  readonly brushStyleId?: number;
  readonly brushSize?: number;
  /** 머리 96의 도형 종류, 브러시 설정 둘, 선 크기. */
  readonly shapeType?: number;
  readonly shapeBrushStyleIds?: readonly [number, number];
  readonly lineSize?: number;
  readonly points?: readonly VectorPointSpec[];
  /** 머리 +4·+12에 쓸 값(기본은 명세의 72·88). 어긋난 입력 시험용. */
  readonly mark4?: number;
  readonly mark12?: number;
  /** 머리 +16에 쓸 점 수(기본은 `points.length`). 어긋난 입력 시험용. */
  readonly pointCountOverride?: number;
}

/** 색 하나를 32비트 값의 상위 8비트에 넣는다. 하위 24비트에는 읽기 코드가 무시해야 하는 잡음을 넣는다. */
function setColor(view: DataView, at: number, color: readonly [number, number, number]): void {
  color.forEach((channel, index) => view.setUint32(at + index * 4, channel * 0x1000000 + 0x00a5b6c7, false));
}

export function encodeVectorObject(spec: VectorObjectSpec): Uint8Array {
  const headerSize = spec.headerSize ?? 88;
  const pointSize = spec.pointSize ?? 88;
  const points = spec.points ?? [];
  const bytes = new Uint8Array(headerSize + points.length * pointSize);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, headerSize, false);
  view.setUint32(4, spec.mark4 ?? 72, false);
  view.setUint32(8, pointSize, false);
  view.setUint32(12, spec.mark12 ?? 88, false);
  view.setUint32(16, spec.pointCountOverride ?? points.length, false);
  view.setUint32(20, spec.flags ?? 0x11, false);
  (spec.bounds ?? [0, 0, 10, 10]).forEach((value, index) => view.setInt32(24 + index * 4, value, false));
  setColor(view, 40, spec.mainColor ?? [0, 0, 0]);
  setColor(view, 52, spec.subColor ?? [255, 255, 255]);
  view.setFloat64(64, spec.opacity ?? 1, false);
  if (headerSize >= 88 && headerSize !== 96) {
    view.setUint32(72, spec.brushStyleId ?? 0, false);
    if (headerSize === 88) view.setFloat64(76, spec.brushSize ?? 0, false);
  }
  if (headerSize === 96) {
    view.setUint32(72, spec.shapeType ?? 0x130, false);
    view.setUint32(76, spec.shapeBrushStyleIds?.[0] ?? 0, false);
    view.setUint32(80, spec.shapeBrushStyleIds?.[1] ?? 0, false);
    view.setFloat64(84, spec.lineSize ?? 0, false);
  }
  points.forEach((point, index) => {
    const at = headerSize + index * pointSize;
    view.setFloat64(at, point.x, false);
    view.setFloat64(at + 8, point.y, false);
    (point.segment ?? [0, 0, 0, 0]).forEach((value, corner) => view.setInt32(at + 16 + corner * 4, value, false));
    view.setUint32(at + 32, point.flags ?? 0, false);
    view.setFloat32(at + 36, point.pressure ?? 1, false);
    // 쓰지 않은 나머지 바이트는 0이 아닌 값으로 채워 읽기 코드가 건드리지 않는지(또는 그대로 옮기는지) 본다.
    for (let filler = at + 40; filler < at + pointSize; filler += 1) bytes[filler] = 0x5a;
    (point.controls ?? []).forEach((value, index) => view.setFloat64(at + 88 + index * 8, value, false));
    (point.details?.values ?? []).forEach((value, index) => view.setFloat32(at + 40 + index * 4, value, false));
    if (point.details?.randomState !== undefined) view.setUint32(at + 80, point.details.randomState, false);
    if (point.details?.tipCounter !== undefined) view.setInt32(at + 84, point.details.tipCounter, false);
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
