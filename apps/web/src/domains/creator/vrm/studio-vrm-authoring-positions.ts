import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute } from "three";

type Position = BufferAttribute | InterleavedBufferAttribute;

function positionVersion(position: Position): number {
  return "data" in position ? position.data.version : position.version;
}

// 각 행은 정점 번호와 보정 전 x, y, z다. 이 모델의 정점 번호는 모두 Float32로 정확히 표현된다.
const originals = new WeakMap<Position, { readonly version: number; readonly rows: Float32Array }>();

/** 기존 펜선 지문에서만 사용한다. 사용자가 위치 버퍼를 교체하거나 갱신하면 새 위치가 기준이다. */
export function studioVrmAuthoringPositionRows(geometry: BufferGeometry): Readonly<Float32Array> | undefined {
  const position = geometry.attributes.position;
  if (!position) return undefined;
  const saved = originals.get(position);
  return saved && saved.version === positionVersion(position) ? saved.rows : undefined;
}

export function rememberStudioVrmAuthoringPositions(position: Position, rows: Float32Array): void {
  originals.set(position, { version: positionVersion(position), rows });
}
