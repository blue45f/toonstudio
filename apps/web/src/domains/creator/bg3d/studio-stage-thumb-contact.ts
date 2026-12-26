import type { BufferGeometry } from "three";

// 원본과 복제본은 지오메트리를 공유한다. 모델의 사용자 데이터에서 접촉 위치를 읽지 않는다.
const contacts = new WeakMap<BufferGeometry, readonly [number, number]>();

export function rememberStageThumbContact(geometry: BufferGeometry, values: readonly [number, number]) {
  if (values.every(value => Number.isFinite(value) && value > 0 && value <= 0.4)) {
    contacts.set(geometry, Object.freeze([values[0], values[1]] as const));
  }
}

export function readStageThumbContact(geometry: BufferGeometry) {
  return contacts.get(geometry);
}
