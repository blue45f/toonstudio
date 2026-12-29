import { isArcadeLights } from "./studio-arcade-lights";
import { decodeStudioSixPassCoverageShadow, studioSixPassCoverageShadow } from "./studio-bg3d-six-pass-actor-material";
import { studioBg3dGeometryAlphaCutoff } from "./studio-bg3d-alpha-geometry";
import { isStudioBg3dAlphaShadowOwner } from "./studio-bg3d-alpha-shadows";
import { isStudioBg3dEyeHighlight } from "./studio-bg3d-capture-exclusion";
import { MToonMaterial } from "@pixiv/three-vrm";
import { studioSixPassActorForObject, type StudioBg3dSixPassActorPixels } from "./studio-bg3d-six-pass-cast";
import * as THREE from "three";

import type { StudioBg3dCaptureRequest } from "./studio-bg3d-capture-adapter";

type AlbedoMaterial = THREE.MeshBasicMaterial | THREE.MeshStandardMaterial
  | THREE.MeshLambertMaterial | THREE.MeshPhongMaterial | THREE.MeshToonMaterial;
class StudioBg3dWireShadowMaterial extends THREE.ShadowMaterial {
  wireframe = false;
  wireframeLinewidth = 1;
}

export interface StudioBg3dThreeSixPassPlanes {
  readonly flatColorRgba: Uint8ClampedArray;
  readonly shadowRgba: Uint8ClampedArray;
  readonly frozenCastPixels?: readonly StudioBg3dSixPassActorPixels[];
}

function supportedMaterial(material: THREE.Material): material is AlbedoMaterial {
  return material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial
    || material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshPhongMaterial
    || material instanceof THREE.MeshToonMaterial;
}

/** 실제 그림자 맵으로 분리할 수 없는 재질을 조용히 단순화하지 않는다. */
export function assertStudioBg3dThreeSixPassScene(scene: THREE.Scene): void {
  if (scene.overrideMaterial) throw new Error("6패스 LT는 장면 override 재질을 지원하지 않아요.");
  scene.traverseVisible((object) => {
    if (object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite) {
      throw new Error("6패스 LT는 선, 포인트, 스프라이트 장면을 아직 지원하지 않아요.");
    }
    if (!(object instanceof THREE.Mesh)) return;
    if ((object.customDepthMaterial || object.customDistanceMaterial) && !isStudioBg3dAlphaShadowOwner(object)) {
      throw new Error("6패스 LT는 사용자 정의 그림자 재질을 지원하지 않아요.");
    }
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material.visible || isStudioBg3dEyeHighlight(object, material)) continue;
      const actorToon = Boolean(studioSixPassActorForObject(object)) && material instanceof MToonMaterial;
      if ((!actorToon && (!supportedMaterial(material) || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile))
        || (actorToon && material instanceof MToonMaterial && (material.uvAnimationRotationSpeedFactor || material.uvAnimationScrollXSpeedFactor || material.uvAnimationScrollYSpeedFactor))
        || material.alphaHash || (material.transparent && material.blending !== THREE.NormalBlending)
        || ("displacementMap" in material && material.displacementMap)
        || (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0)) {
        throw new Error("6패스 LT는 표준 색상·알파 표면과 고정 배우를 지원해요. 이 장면에 분리할 수 없는 셰이더, 혼합 또는 변위 재질이 있어요.");
      }
      studioBg3dGeometryAlphaCutoff(material);
    }
  });
}

/** 기존 장치 깊이를 건드리지 않고, 실제 near/far에 따른 선형 거리를 별도로 만든다. */
export function linearizeStudioBg3dSixPassDepth(
  depth: Float32Array,
  camera: THREE.Camera,
): { readonly linearDepth: Float32Array; readonly linearDepthNearMeters: number; readonly linearDepthFarMeters: number } {
  if (!(camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera)
    || !Number.isFinite(camera.near) || camera.near < 0 || !Number.isFinite(camera.far) || camera.far <= camera.near
    || (camera instanceof THREE.PerspectiveCamera && camera.near === 0)) {
    throw new Error("6패스 LT에는 유효한 near/far를 가진 원근·평행 카메라가 필요해요.");
  }
  const { near, far } = camera;
  const linearDepth = new Float32Array(depth.length);
  for (let index = 0; index < depth.length; index += 1) {
    const value = depth[index];
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error("6패스 깊이 값이 유효하지 않아요.");
    const distance = camera instanceof THREE.PerspectiveCamera
      ? near * far / (far - value * (far - near))
      : near + value * (far - near);
    linearDepth[index] = Math.max(0, Math.min(1, (distance - near) / (far - near)));
  }
  return { linearDepth, linearDepthNearMeters: near, linearDepthFarMeters: far };
}

/**
 * 밑색은 MeshBasicMaterial, 그림자는 Three ShadowMaterial의 실제 getShadowMask로 렌더한다.
 * 각 제출 함수는 첫 await 전에 원본 재질·fog·tone mapping을 복원한다. GPU 복사가 끝난 뒤에만
 * 임시 재질을 폐기하므로 라이브 프레임과 비동기 readback이 같은 장면을 훼손하지 않는다.
 */
export async function captureStudioBg3dThreeSixPassPlanes(input: {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly request: StudioBg3dCaptureRequest;
  readonly submit?: (submitSync: () => Promise<Uint8ClampedArray>) => Promise<Uint8ClampedArray>;
  readonly captureColor: (request: StudioBg3dCaptureRequest) => Promise<Uint8ClampedArray>;
}): Promise<StudioBg3dThreeSixPassPlanes> {
  const { scene, renderer, request } = input;
  assertStudioBg3dThreeSixPassScene(scene);
  const allocated: THREE.Material[] = [];
  const originals = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const originalFog = scene.fog;
  const originalToneMapping = renderer.toneMapping;
  const originalExposure = renderer.toneMappingExposure;
  const originalBackground = scene.background;
  const originalEnvironment = scene.environment;
  const originalShadowAutoUpdate = renderer.shadowMap.autoUpdate;
  const originalShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
  const originalOverride = scene.overrideMaterial;
  // 끝점과 중간값을 띄워 두어 RGBA8 변환의 한 단계 반올림 오차에도 같은 배우를 찾는다.
  const colors = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff, 0xffffff,
    0x800000, 0x008000, 0x000080, 0x808000, 0x800080];
  const actors = new Map<string, { actor: Omit<StudioBg3dSixPassActorPixels, "pixels">; color: number }>();
  let coverageAlpha = false;
  scene.traverseVisible(object => {
    if (object instanceof THREE.Mesh && (Array.isArray(object.material) ? object.material : [object.material])
      .some(material => !isStudioBg3dEyeHighlight(object, material) && studioBg3dGeometryAlphaCutoff(material) > 0)) coverageAlpha = true;
  });
  type Pass = "albedo" | "shadow" | "actors";
  const createMaterial = (mesh: THREE.Mesh, source: THREE.Material, pass: Pass): THREE.Material => {
    // 눈 모양과 투명도는 실제 셰이더로 밑색에만 그린다. 그림자와 배우 마스크는 원래 눈 표면을 따른다.
    const highlight = isStudioBg3dEyeHighlight(mesh, source);
    if (highlight && pass === "albedo") return source;
    const actor = studioSixPassActorForObject(mesh);
    const toon = actor && source instanceof MToonMaterial ? source : null;
    // visible=false 재질은 그리지 않지만 지원 여부와 무관하게 원래 비표시 상태를 보존한다.
    if (highlight || !source.visible || toon?.isOutline) {
      const hidden = new THREE.MeshBasicMaterial({ visible: false });
      allocated.push(hidden);
      return hidden;
    }
    const base = supportedMaterial(source) ? source : toon;
    if (!base) throw new Error("6패스 LT 재질 지원 범위를 벗어났어요.");
    let actorColor = 0;
    if (pass === "actors" && actor) {
      const previous = actors.get(actor.elementId);
      if (previous && (previous.actor.sourceHash !== actor.sourceHash || previous.actor.placementHash !== actor.placementHash))
        throw new Error("같은 배우의 서로 다른 원본이 함께 렌더되어 중단했어요.");
      actorColor = previous?.color ?? colors[actors.size];
      if (!actorColor) throw new Error("한 컷에는 배우 12명까지 담을 수 있어요.");
      actors.set(actor.elementId, { actor, color: actorColor });
    }
    const material = pass === "actors"
      ? new THREE.MeshBasicMaterial({ color: new THREE.Color().setHex(actorColor, renderer.outputColorSpace), side: source.side })
      : pass === "shadow"
      ? (coverageAlpha ? studioSixPassCoverageShadow(source, base.map) : new StudioBg3dWireShadowMaterial({ color: 0x000000, opacity: 1, side: source.side }))
      : new THREE.MeshBasicMaterial({ color: base.color, map: base.map,
        vertexColors: base.vertexColors, side: source.side, opacity: 1 });
    // 화면과 간판은 같은 그림을 두 번 쓴다. 밑색의 선형 계수만 합쳐 그림은 한 번만 읽는다.
    if (pass === "albedo" && material instanceof THREE.MeshBasicMaterial && base instanceof THREE.MeshStandardMaterial
      && base.map && base.map === base.emissiveMap && isArcadeLights(base.map)) {
      material.color.copy(base.emissive).multiplyScalar(base.emissiveIntensity).add(base.color);
    }
    if (material instanceof THREE.MeshBasicMaterial && studioBg3dGeometryAlphaCutoff(source) > 0) {
      material.map = base.map;
      material.alphaMap = "alphaMap" in base && base.alphaMap instanceof THREE.Texture ? base.alphaMap : null;
      material.opacity = source.opacity;
      material.transparent = pass === "albedo" && source.transparent;
      material.alphaTest = pass === "actors" ? Math.max(source.alphaTest, 1 / 255) : source.alphaTest;
      if (pass === "actors") material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = diffuse;\n#include <opaque_fragment>");
      };
    }
    material.visible = source.visible;
    material.wireframe = "wireframe" in base && base.wireframe;
    material.wireframeLinewidth = "wireframeLinewidth" in base ? base.wireframeLinewidth : 1;
    material.depthTest = source.depthTest;
    material.depthWrite = pass === "actors" || source.depthWrite;
    material.polygonOffset = source.polygonOffset;
    material.polygonOffsetFactor = source.polygonOffsetFactor;
    material.polygonOffsetUnits = source.polygonOffsetUnits;
    material.clippingPlanes = source.clippingPlanes;
    material.clipIntersection = source.clipIntersection;
    material.clipShadows = source.clipShadows;
    material.toneMapped = false;
    material.fog = false;
    if (pass === "shadow" && !coverageAlpha) {
      // alpha=0인 앞쪽 표면도 뒤의 수신면 픽셀을 지워야 한다. 투명 블렌딩으로 그리면
      // 앞 물체를 관통한 바닥 그림자가 남으므로, 불투명 깊이 검사와 RGBA 직접 기록을 쓴다.
      material.transparent = false;
      material.blending = THREE.NoBlending;
    }
    allocated.push(material);
    return material;
  };
  const restore = () => {
    for (const [mesh, material] of originals) mesh.material = material;
    scene.fog = originalFog;
    scene.background = originalBackground;
    scene.environment = originalEnvironment;
    scene.overrideMaterial = originalOverride;
    renderer.toneMapping = originalToneMapping;
    renderer.toneMappingExposure = originalExposure;
    renderer.shadowMap.autoUpdate = originalShadowAutoUpdate;
    renderer.shadowMap.needsUpdate = originalShadowNeedsUpdate;
  };
  const submit = (pass: Pass): Promise<Uint8ClampedArray> => {
    try {
      scene.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const source = originals.get(object) ?? object.material;
        originals.set(object, source);
        object.material = Array.isArray(source)
          ? source.map((material) => createMaterial(object, material, pass)) : createMaterial(object, source, pass);
      });
      scene.fog = null;
      scene.environment = null;
      scene.background = pass === "albedo" ? originalBackground : null;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1;
      // 두 패스는 같은 정본 shadow caster를 사용한다. 새 그림자 맵도 이 제출 안에서 갱신한다.
      renderer.shadowMap.autoUpdate = true;
      renderer.shadowMap.needsUpdate = true;
      return input.captureColor({ ...request, background: pass !== "albedo"
        ? { color: "#000000", alpha: 0 } : request.background });
    } finally { restore(); }
  };
  try {
    const next = (pass: Pass) => input.submit ? input.submit(() => submit(pass)) : submit(pass);
    const flatColorRgba = await next("albedo");
    const shadowRgba = await next("shadow");
    if (coverageAlpha) decodeStudioSixPassCoverageShadow(shadowRgba, renderer.outputColorSpace);
    if (!request.measureFrozenCast) return { flatColorRgba, shadowRgba };
    const mask = await next("actors");
    const counts = new Map<number, number>();
    const quantize = (v: number) => v > 248 ? 255 : v > 122 && v < 134 ? 128 : 0;
    for (let offset = 0; offset < mask.length; offset += 4) {
      if (!mask[offset + 3]) continue;
      const r = mask[offset], g = mask[offset + 1], b = mask[offset + 2];
      const color = quantize(r) * 65536 + quantize(g) * 256 + quantize(b);
      if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    const frozenCastPixels = [...actors.values()].map(({ actor, color }) => ({ ...actor, pixels: counts.get(color) ?? 0 }));
    return { flatColorRgba, shadowRgba, frozenCastPixels };
  } finally {
    for (const material of allocated) material.dispose();
  }
}
