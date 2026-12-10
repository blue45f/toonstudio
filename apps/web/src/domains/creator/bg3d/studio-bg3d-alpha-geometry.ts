/** 색상 표현을 바꾸지 않고 첫 가시 표면을 기록하는 표준 재질의 기하 패스. */
import * as THREE from "three";

export type StudioBg3dAlphaMaterial = THREE.MeshBasicMaterial | THREE.MeshLambertMaterial
  | THREE.MeshPhongMaterial | THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
export type StudioBg3dAlphaGeometryKind = "depth" | "normal";

export function isStudioBg3dAlphaGeometryMaterial(source: THREE.Material): source is StudioBg3dAlphaMaterial {
  return (source instanceof THREE.MeshBasicMaterial || source instanceof THREE.MeshLambertMaterial
    || source instanceof THREE.MeshPhongMaterial || source instanceof THREE.MeshStandardMaterial || source instanceof THREE.MeshToonMaterial)
    && source.onBeforeCompile === THREE.Material.prototype.onBeforeCompile;
}

/** OPAQUE 재질의 무시되는 이미지 alpha를 임의로 구멍으로 만들지 않는다. */
export function studioBg3dGeometryAlphaCutoff(source: THREE.Material): number {
  if (![source.opacity, source.alphaTest].every(Number.isFinite) || source.opacity < 0 || source.opacity > 1
    || source.alphaTest < 0 || source.alphaTest > 1 || source.alphaHash) throw new Error("기하 출력에서 재질의 투명도 경계를 보존할 수 없어요.");
  return source.transparent || source.alphaTest > 0 || source.alphaToCoverage ? Math.max(source.alphaTest, 1 / 255) : 0;
}

/** textures는 빌려 쓰고 Material의 clip/stencil/side 상태는 별도 pass에 복제한다. */
export function copyStudioBg3dAlphaGeometryState(source: StudioBg3dAlphaMaterial, target: THREE.Material): void {
  THREE.Material.prototype.copy.call(target, source);
  const cutoff = studioBg3dGeometryAlphaCutoff(source);
  target.alphaTest = cutoff;
  target.opacity = cutoff > 0 ? source.opacity : 1;
  target.transparent = false; target.blending = THREE.NoBlending;
  target.depthWrite = true; target.colorWrite = true;
  target.alphaToCoverage = false; target.alphaHash = false;
  target.toneMapped = false;
  if ("fog" in target && typeof target.fog === "boolean") target.fog = false;
}

export function createStudioBg3dAlphaGeometryMaterial(
  object: THREE.Object3D, source: THREE.Material, kind: StudioBg3dAlphaGeometryKind,
): THREE.Material | null {
  if (!(object instanceof THREE.Mesh) || !isStudioBg3dAlphaGeometryMaterial(source)) return null;
  const pass = kind === "depth" ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }) : new THREE.MeshLambertMaterial();
  try {
    copyStudioBg3dAlphaGeometryState(source, pass);
    pass.map = pass.alphaTest > 0 ? source.map : null;
    pass.alphaMap = pass.alphaTest > 0 ? source.alphaMap : null;
    pass.wireframe = source.wireframe;
    pass.wireframeLinewidth = source.wireframeLinewidth;
    if ("displacementMap" in source) {
      pass.displacementMap = source.displacementMap;
      pass.displacementScale = source.displacementScale;
      pass.displacementBias = source.displacementBias;
    }
    if (pass instanceof THREE.MeshLambertMaterial) {
      pass.flatShading = "flatShading" in source && source.flatShading;
      pass.normalMap = null; pass.bumpMap = null;
      pass.onBeforeCompile = (shader) => {
        const token = "#include <opaque_fragment>";
        if (shader.fragmentShader.split(token).length !== 2) throw new Error("기하 법선 셰이더의 출력 위치를 확인하지 못했어요.");
        shader.fragmentShader = shader.fragmentShader.replace(token, "gl_FragColor = vec4(normalize(normal) * 0.5 + 0.5, 1.0);");
      };
      pass.customProgramCacheKey = () => "studio-bg3d-alpha-geometry-normal";
    }
    return pass;
  } catch (error) { pass.dispose(); throw error; }
}
