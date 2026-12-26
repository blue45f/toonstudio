import type { BufferGeometry } from "three";

// 검수한 메시의 옷 두께는 편집·재배치 때도 같다. 파일의 사용자 데이터로 접촉 위치를 지정하지 않는다.
const waistContact = new WeakMap<BufferGeometry, { readonly distance: number; readonly freeArmDegrees: number }>();

export function rememberStageWaistContact(geometry: BufferGeometry, distance: number, freeArmDegrees: number): void {
  if (Number.isFinite(distance) && distance >= 0.25 && distance <= 0.85
    && Number.isFinite(freeArmDegrees) && freeArmDegrees >= 0 && freeArmDegrees <= 30) {
    waistContact.set(geometry, { distance, freeArmDegrees });
  }
}

export function readStageWaistContact(geometry: BufferGeometry) {
  return waistContact.get(geometry);
}
