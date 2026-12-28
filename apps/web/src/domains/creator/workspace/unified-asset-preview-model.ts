import * as THREE from "three";

import { buildPropObject, propDefById } from "../vrm/studio-vrm-props";
import { PRIMITIVE_DEFS } from "./background-3d-metadata";
import type { StudioUnifiedThreePreviewSource } from "./unified-asset-preview";
import { buildPreviewMesh } from "./unified-asset-preview-mesh";

type PreviewModelSource = Extract<StudioUnifiedThreePreviewSource, { kind: "primitive" | "procedural-prop" }>;

export function buildPreviewModel(source: PreviewModelSource): THREE.Object3D | null {
  if (source.kind === "primitive") {
    return buildPreviewMesh(source.primitiveKind, PRIMITIVE_DEFS[source.primitiveKind], "model");
  }
  const definition = propDefById(source.propId);
  if (definition?.geometrySource.kind !== "procedural") return null;
  const object = buildPropObject(
    THREE as unknown as Parameters<typeof buildPropObject>[0],
    definition,
    definition.defaultColor,
  );
  return object instanceof THREE.Object3D ? object : null;
}
