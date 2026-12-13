import type { BufferAttribute, BufferGeometry } from "three";

type FistRig = "regular" | "chibi";
type VerifiedBody = {
  readonly kind: FistRig;
  readonly buffers: readonly { readonly attribute: BufferAttribute; readonly version: number }[];
};

const verifiedBodies = new WeakMap<BufferGeometry, VerifiedBody>();

function handBuffers(geometry: BufferGeometry) {
  const { position, skinIndex, skinWeight } = geometry.attributes;
  return [position, skinIndex, skinWeight, geometry.index];
}

/** 배포 경로 또는 파일 해시와 바디 지문을 확인한 손목 보정기에서만 등록한다. */
export function rememberStudioVrmFistRig(geometry: BufferGeometry, kind: FistRig): void {
  const buffers = [];
  for (const attribute of handBuffers(geometry)) {
    if (!attribute || "isInterleavedBufferAttribute" in attribute) return;
    buffers.push({ attribute, version: attribute.version });
  }
  verifiedBodies.set(geometry, { kind, buffers });
}

/** 재질·모프 편집은 허용하되 원래 표면이 교체되거나 수정되면 일반 프리셋을 유지한다. */
export function studioVrmFistRig(geometry: BufferGeometry): FistRig | undefined {
  const body = verifiedBodies.get(geometry);
  if (!body) return undefined;
  const current = handBuffers(geometry);
  if (body.buffers.some(({ attribute, version }, i) => current[i] !== attribute || attribute.version !== version)) return undefined;
  return body.kind;
}
