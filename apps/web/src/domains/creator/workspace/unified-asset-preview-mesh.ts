import { DoubleSide, Mesh, MeshStandardMaterial } from "three";

import { makeGeometry } from "../studio-background-3d-primitives";
import type { BgPrimitive } from "./background-3d-metadata";

type PreviewPrimitive = Pick<BgPrimitive, "color" | "position" | "rotation" | "scale">;

/** 개별 도형과 조립한 장면에 같은 변환 순서를 적용하되 각 미리보기가 자원을 소유한다. */
export function buildPreviewMesh(kind: BgPrimitive["kind"], primitive: PreviewPrimitive, surface: "model" | "scene") {
  const mesh = new Mesh(makeGeometry(kind), new MeshStandardMaterial({
    color: primitive.color,
    roughness: surface === "model" ? 0.68 : 0.72,
    metalness: surface === "model" ? 0.08 : 0.04,
    side: DoubleSide,
  }));
  mesh.position.set(...primitive.position);
  mesh.rotation.set(...primitive.rotation);
  mesh.scale.set(...primitive.scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
