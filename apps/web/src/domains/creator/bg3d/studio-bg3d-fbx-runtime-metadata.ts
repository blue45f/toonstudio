import type { Object3D } from "three";

const VECTOR_KEYS = new Set(["translation", "preRotation", "rotation", "postRotation", "scale",
  "scalingOffset", "scalingPivot", "rotationOffset", "rotationPivot"]);
const TRANSFORM_KEYS = new Set(["inheritType", "eulerOrder", ...VECTOR_KEYS, "parentMatrix", "parentMatrixWorld"]);
const EULER_ORDERS = new Set(["XYZ", "YZX", "ZXY", "XZY", "YXZ", "ZYX"]);

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function ownValue(owner: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(owner, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

function finiteVector(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 3
    || Reflect.ownKeys(value).some(key => key !== "length" && key !== "0" && key !== "1" && key !== "2")) return false;
  return ["0", "1", "2"].every(key => {
    const item = ownValue(value, key);
    return typeof item === "number" && Number.isFinite(item);
  });
}

/** FBXLoader가 이미 행렬에 적용한 내부 계산 metadata만 식별하며 사용자 metadata 검사는 유지한다. */
export function removeStudioBg3dFbxRuntimeTransformMetadata(root: Object3D): number {
  let removed = 0;
  root.traverse(node => {
    const userData = ownValue(node, "userData");
    if (!plainRecord(userData)) return;
    const slot = Object.getOwnPropertyDescriptor(userData, "transformData");
    if (!slot || !("value" in slot) || slot.configurable !== true || !plainRecord(slot.value) || !node.parent) return;
    const transform = slot.value, descriptors = Object.getOwnPropertyDescriptors(transform);
    if (Reflect.ownKeys(transform).some(key => {
      if (typeof key !== "string" || !TRANSFORM_KEYS.has(key)) return true;
      const descriptor = descriptors[key];
      return !descriptor || !("value" in descriptor);
    })) return;
    const order = ownValue(transform, "eulerOrder");
    if (typeof order !== "string" || !EULER_ORDERS.has(order)) return;
    const inheritance = ownValue(transform, "inheritType");
    if (inheritance !== undefined && (typeof inheritance !== "number" || !Number.isInteger(inheritance)
      || (inheritance !== 0 && inheritance !== 1 && inheritance !== 2))) return;
    for (const key of VECTOR_KEYS) {
      if (Object.hasOwn(transform, key) && !finiteVector(ownValue(transform, key))) return;
    }
    // 파서가 실제 부모 행렬을 참조하는 슬롯임을 확인한다. 출처 불명·getter·추가 필드는 예산 검사에 남긴다.
    const parentMatrix = ownValue(node.parent, "matrix"), parentWorld = ownValue(node.parent, "matrixWorld");
    if (typeof parentMatrix !== "object" || parentMatrix === null || typeof parentWorld !== "object" || parentWorld === null
      || ownValue(transform, "parentMatrix") !== parentMatrix
      || ownValue(transform, "parentMatrixWorld") !== parentWorld) return;
    delete userData.transformData;
    removed += 1;
  });
  return removed;
}
