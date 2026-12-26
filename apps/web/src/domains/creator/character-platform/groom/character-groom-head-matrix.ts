import { Matrix4, type Object3D } from "three";

/** 편집기와 배경에서 정면·정규화 머리 좌표를 같은 실제 머리 본 좌표로 바꾼다. */
export function characterGroomHeadMatrix(head: Object3D, normalized: Object3D, frontSign: number): Matrix4 {
  head.updateWorldMatrix(true, false);
  normalized.updateWorldMatrix(true, false);
  const matrix = head.matrixWorld.clone().invert().multiply(normalized.matrixWorld);
  if (frontSign < 0) matrix.multiply(new Matrix4().makeRotationY(Math.PI));
  return matrix;
}
