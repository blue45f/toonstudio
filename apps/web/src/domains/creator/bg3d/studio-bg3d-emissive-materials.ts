import * as THREE from "three";
import { isStudioBg3dBackgroundOnlyHook } from "./studio-bg3d-render-effects-background-hook";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

type Renderable = THREE.Object3D & { material: THREE.Material | THREE.Material[] };

function isRenderable(object: THREE.Object3D): object is Renderable {
  return object instanceof THREE.Mesh || object instanceof THREE.Line
    || object instanceof THREE.Points || object instanceof THREE.Sprite;
}

function hasEmission(material: THREE.Material): boolean {
  return material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshLambertMaterial
    || material instanceof THREE.MeshPhongMaterial || material instanceof THREE.MeshToonMaterial;
}

function assertMaterial(material: THREE.Material): void {
  if (!material.visible) return;
  const standard = hasEmission(material) || material instanceof THREE.MeshBasicMaterial
    || material instanceof THREE.LineBasicMaterial || material instanceof THREE.PointsMaterial
    || material instanceof THREE.SpriteMaterial;
  if (!standard || ("isMToonMaterial" in material && material.isMToonMaterial === true)
    || ("isMToonNodeMaterial" in material && material.isMToonNodeMaterial === true)
    || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile
    || material.onBeforeRender !== THREE.Material.prototype.onBeforeRender
    || material.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
    || (material instanceof THREE.MeshPhysicalMaterial && material.transmission > 0)
    || (material.blending !== THREE.NormalBlending && material.blending !== THREE.NoBlending)
    || material.stencilWrite) {
    throw new StudioBg3dRenderEffectsError("이 장면에는 발광만 분리할 수 없는 재질이 있어요. 발광 재질만 번짐을 끄거나 표준 재질로 바꿔 주세요.");
  }
}

function configureEmission(source: THREE.Material, material: THREE.Material): void {
  material.copy(source);
  material.name = "Studio emissive material";
  material.toneMapped = false;
  // 검정 가림면에 디더 노이즈가 새 발광 에너지로 생기지 않게 한다.
  material.dithering = false;
  const emitted = hasEmission(source);
  material.onBeforeCompile = (shader) => {
    const marker = "#include <opaque_fragment>";
    if (shader.fragmentShader.split(marker).length !== 2) {
      throw new StudioBg3dRenderEffectsError("발광 재질의 출력 셰이더를 준비하지 못했어요. 발광 재질만 번짐을 끄고 다시 시도해 주세요.");
    }
    const emission = emitted ? `outgoingLight = totalEmissiveRadiance;
      #ifdef USE_CLEARCOAT
        outgoingLight *= 1.0 - material.clearcoat * Fcc;
      #endif` : "outgoingLight = vec3(0.0);";
    // Three의 UV·alpha·clipping·skin/morph 처리를 그대로 둔 채 빛 에너지만 분리한다.
    shader.fragmentShader = shader.fragmentShader.replace(marker, `${emission}\n${marker}`);
  };
  material.customProgramCacheKey = () => `studio-emissive-only:${source.type}`;
  // 재질 값·텍스처 slot의 변경을 프로그램 cache key와 uniform에 모두 반영한다.
  material.needsUpdate = true;
}

/** 런타임 재질만 잠시 교체한다. 로더 cache, 원본 텍스처, geometry는 변경·해제하지 않는다. */
export function createStudioBg3dEmissiveMaterials() {
  const copies = new Map<THREE.Material, THREE.Material>();
  const disposeCopies = () => { for (const material of copies.values()) material.dispose(); copies.clear(); };
  let disposed = false;
  return {
    begin(scene: THREE.Scene, camera: THREE.Camera): () => void {
      if (disposed) throw new StudioBg3dRenderEffectsError("발광 렌더 자원이 이미 해제됐어요.");
      if (scene.overrideMaterial || !isStudioBg3dBackgroundOnlyHook(scene.onBeforeRender)
        || scene.onAfterRender !== THREE.Object3D.prototype.onAfterRender) {
        throw new StudioBg3dRenderEffectsError("장면의 사용자 정의 렌더 효과는 발광만 분리할 수 없어요. 발광 재질만 번짐을 꺼 주세요.");
      }
      const originals: Array<{ object: Renderable; material: THREE.Material | THREE.Material[] }> = [];
      let restored = false;
      const restore = () => {
        if (restored) return;
        restored = true;
        for (const original of originals) original.object.material = original.material;
      };
      try {
        const sources = new Set<THREE.Material>();
        scene.traverseVisible((object) => {
          if (!isRenderable(object) || !camera.layers.test(object.layers)) return;
          if (object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender
            || object.onAfterRender !== THREE.Object3D.prototype.onAfterRender) {
            throw new StudioBg3dRenderEffectsError("물체의 사용자 정의 렌더 효과는 발광만 분리할 수 없어요. 발광 재질만 번짐을 꺼 주세요.");
          }
          const source = object.material;
          for (const material of Array.isArray(source) ? source : [source]) {
            assertMaterial(material);
            if (material.visible) sources.add(material);
          }
          originals.push({ object, material: source });
        });
        // 불투명 draw는 material.id 순으로도 정렬된다. clone 생성 순서를 맞춰 같은 깊이 면의 앞뒤를 보존한다.
        const ordered = [...sources].sort((a, b) => a.id - b.id);
        const latestCachedSource = ordered.reduce((maximum, source) => copies.has(source) ? Math.max(maximum, source.id) : maximum, -1);
        if (ordered.some(source => !copies.has(source) && source.id < latestCachedSource)) disposeCopies();
        for (const [source, copy] of copies) {
          if (!sources.has(source)) { copy.dispose(); copies.delete(source); }
        }
        for (const source of ordered) {
          let copy = copies.get(source);
          if (!copy) { copy = source.clone(); copies.set(source, copy); }
          configureEmission(source, copy);
        }
        const convert = (source: THREE.Material) => copies.get(source) ?? source;
        for (const { object, material } of originals) object.material = Array.isArray(material) ? material.map(convert) : convert(material);
        return restore;
      } catch (error) { restore(); throw error; }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeCopies();
    },
  };
}
