import { Group } from "three";

import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "./background-3d-scene-templates";
import { buildPreviewMesh } from "./unified-asset-preview-mesh";

/** 단일 도형과 손 소품을 살펴볼 때는 건물·가구 조합 전체를 불러오지 않는다. */
export function buildPreviewScene(templateId: string) {
  const template = BG_SCENE_TEMPLATES.find(candidate => candidate.id === templateId);
  if (!template) return null;
  const group = new Group();
  group.name = `asset-preview:${template.id}`;
  for (const primitive of instantiateSceneTemplate(template, 0)) {
    if (primitive.visible !== false) group.add(buildPreviewMesh(primitive.kind, primitive, "scene"));
  }
  return group;
}
