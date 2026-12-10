/** WebGPU에서도 같은 텍스처 alpha와 첫 가시 표면을 사용한다. WebGL 그래프에서 지연 분리한다. */
import * as THREE from "three";
import { depth, float } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { studioThreeNodePackDepthToRgba } from "../mesh-materials/studio-three-node-depth-packing";
import { copyStudioBg3dAlphaGeometryState, isStudioBg3dAlphaGeometryMaterial } from "./studio-bg3d-alpha-geometry";

/** TSL의 <= discard와 GLSL의 < discard가 같은 float32 경계 픽셀을 남기도록 맞춘다. */
function previousFloat32(value: number): number {
  const bytes = new ArrayBuffer(4), view = new DataView(bytes);
  view.setFloat32(0, value);
  view.setUint32(0, view.getUint32(0) - 1);
  return view.getFloat32(0);
}

class StudioBg3dAlphaNodeGeometryMaterial extends MeshBasicNodeMaterial {
  flatShading = false;
  displacementMap: THREE.Texture | null = null;
  displacementScale = 1;
  displacementBias = 0;
}

export function createStudioBg3dAlphaNodeGeometryMaterial(object: THREE.Object3D, source: THREE.Material): THREE.Material | null {
  if (!(object instanceof THREE.Mesh) || !isStudioBg3dAlphaGeometryMaterial(source)) return null;
  const pass = new StudioBg3dAlphaNodeGeometryMaterial();
  try {
    copyStudioBg3dAlphaGeometryState(source, pass);
    pass.map = pass.alphaTest > 0 ? source.map : null;
    pass.alphaMap = pass.alphaTest > 0 ? source.alphaMap : null;
    if (pass.alphaTest > 0) pass.alphaTest = previousFloat32(pass.alphaTest);
    pass.wireframe = source.wireframe;
    pass.flatShading = "flatShading" in source && source.flatShading;
    if ("displacementMap" in source) {
      pass.displacementMap = source.displacementMap;
      pass.displacementScale = source.displacementScale;
      pass.displacementBias = source.displacementBias;
    }
    pass.normalNode = null;
    pass.outputNode = studioThreeNodePackDepthToRgba(float(depth));
    return pass;
  } catch (error) { pass.dispose(); throw error; }
}
