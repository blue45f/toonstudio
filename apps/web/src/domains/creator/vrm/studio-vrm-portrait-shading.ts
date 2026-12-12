import { Box3, BufferAttribute, MathUtils, type Material, type Mesh } from "three";

import { isStudioVrmMtoonMaterial, type StudioVrmMtoonBrand } from "./studio-vrm-mtoon-brand";
import { patchStudioVrmMToonVertexColorShader } from "./studio-vrm-vertex-color";

import type { MToonMaterial } from "@pixiv/three-vrm";

function supportsSkinColors(material: Material & StudioVrmMtoonBrand): material is MToonMaterial {
  return isStudioVrmMtoonMaterial(material) && "ignoreVertexColor" in material;
}

/** 자체 모델의 머리와 목이 만나는 곳에 같은 턱 그림자를 넣는다. 원본 텍스처와 염색 값은 건드리지 않는다. */
export function shadeStudioVrmPortrait(head: Mesh, body: Mesh) {
  const meshes = [head, body];
  const materials = meshes.flatMap(mesh => Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
  if (meshes.some(mesh => mesh.geometry.hasAttribute("color"))
    || !materials.length || !materials.every(supportsSkinColors)) return false;
  const positions = head.geometry.attributes.position;
  if (!(positions instanceof BufferAttribute)) return false;
  const bounds = new Box3().setFromBufferAttribute(positions);
  const height = bounds.max.y - bounds.min.y;
  const radius = (bounds.max.x - bounds.min.x) / 2;
  if (!Number.isFinite(height + radius) || height <= 0 || radius <= 0) return false;
  for (const mesh of meshes) {
    const points = mesh.geometry.attributes.position;
    const colors = new Float32Array(points.count * 3);
    colors.fill(1);
    for (let i = 0; i < points.count; i++) {
      const y = (points.getY(i) - bounds.min.y) / height;
      if (y <= -0.17) continue;
      const x = Math.abs(points.getX(i)) / radius;
      const z = points.getZ(i) / height;
      const chin = 0.127 + 0.157 * x ** 1.55;
      const shadow = (1 - MathUtils.smoothstep(y - chin, -0.023, 0.012))
        * MathUtils.smoothstep(y, -0.17, 0.067) * (1 - MathUtils.smoothstep(x, 0.45, 0.8));
      const cheek = Math.exp(-((y - 0.425) ** 2 / 0.005 + (x - 0.535) ** 2 / 0.031)) * MathUtils.smoothstep(z, 0.08, 0.26);
      const brow = MathUtils.smoothstep(y, 0.6, 0.764);
      colors[3 * i] = 1 - shadow * 0.22 - brow * 0.072;
      colors[3 * i + 1] = 1 - shadow * 0.46 - brow * 0.183 - cheek * 0.165;
      colors[3 * i + 2] = 1 - shadow * 0.45 - brow * 0.153 - cheek * 0.111;
    }
    mesh.geometry.setAttribute("color", new BufferAttribute(colors, 3));
  }
  for (const material of materials) {
    if (material.isMToonMaterial) patchStudioVrmMToonVertexColorShader(material);
    material.vertexColors = true;
    material.ignoreVertexColor = false;
    material.needsUpdate = true;
  }
  return true;
}
