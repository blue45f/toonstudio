import * as THREE from "three";
import { assertStudioBg3dRenderEffectsUnsupported } from "./studio-bg3d-render-effects-registry";
import { hideStudioBg3dCaptureExcludedObjects, isStudioBg3dEyeHighlight } from "./studio-bg3d-capture-exclusion";
import { isStudioMToonRasterMaterial } from "../mesh-materials/studio-mtoon-raster-scope";
import type { StudioMToonMaterialBackend } from "../mesh-materials/studio-mtoon-runtime-identity";
/** 전체 화면은 지원하지만 같은 결과의 분할을 보장할 수 없는 경우에만 쓴다. */
export class StudioBg3dTiledSceneUnsupportedError extends Error {
  override readonly name = "StudioBg3dTiledSceneUnsupportedError";
}

/** Viewport-dependent stochastic/custom shading is not silently treated as tile-invariant. */
export function assertStudioBg3dTiledSceneAdmission(scene: THREE.Scene, backend: StudioMToonMaterialBackend = "webgl"): void {
  assertStudioBg3dRenderEffectsUnsupported(scene, "타일 출력");
  if (scene.overrideMaterial)
    throw new StudioBg3dTiledSceneUnsupportedError(
      "A scene-wide override material cannot be mixed with exact tiled export.",
    );
  const restore = hideStudioBg3dCaptureExcludedObjects(scene);
  try {
    scene.traverseVisible((object) => {
      if (
        (object as THREE.Points).isPoints ||
        (object as THREE.Sprite).isSprite
      )
        throw new StudioBg3dTiledSceneUnsupportedError(
          "Screen-sized point/sprite primitives are not supported by exact tiled output.",
        );
      const materials = (object as THREE.Mesh).material;
      for (const material of Array.isArray(materials)
        ? materials
        : materials
          ? [materials]
          : []) {
        const mtoon = isStudioMToonRasterMaterial(material, backend);
        // 눈 셰이더는 타일의 픽셀 좌표를 쓰지 않고 카메라 축과 월드 공간의 눈 위치만 참조한다.
        const highlight = backend === "webgl" && isStudioBg3dEyeHighlight(object, material);
        if (
          (material as THREE.MeshPhysicalMaterial).transmission > 0 ||
          material.alphaHash ||
          material.dithering ||
          material.type === "LineMaterial" ||
          (!mtoon && !highlight && ((material as THREE.ShaderMaterial).isShaderMaterial || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile))
        ) {
          throw new StudioBg3dTiledSceneUnsupportedError(
            "Transmissive, custom, stochastic or viewport-dependent materials require a tile-compatible shader adapter before high-resolution output.",
          );
        }
        if (mtoon) continue;
        const node = material as THREE.Material & { isNodeMaterial?: boolean };
        if (
          node.isNodeMaterial &&
          ![
            "MeshBasicNodeMaterial",
            "MeshLambertNodeMaterial",
            "MeshPhongNodeMaterial",
            "MeshStandardNodeMaterial",
            "MeshPhysicalNodeMaterial",
            "MeshNormalNodeMaterial",
          ].includes(node.type)
        ) {
          throw new StudioBg3dTiledSceneUnsupportedError(
            "This custom node material has not been verified for tiled output.",
          );
        }
        if (
          node.isNodeMaterial &&
          Object.entries(node).some(
            ([key, value]) =>
              key.endsWith("Node") &&
              key !== "isNode" &&
              key !== "isNodeMaterial" &&
              value != null,
          )
        ) {
          throw new StudioBg3dTiledSceneUnsupportedError(
            "Custom material node expressions require an explicit tile-compatible adapter.",
          );
        }
      }
    });
  } finally {
    restore();
  }
}
