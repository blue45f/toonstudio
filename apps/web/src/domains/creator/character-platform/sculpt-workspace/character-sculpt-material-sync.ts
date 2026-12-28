import { Color, Group, Mesh } from "three";

import { studioVrmHairMaterialInputs } from "../../vrm/studio-vrm-hair-material-input";
import { syncCustomAttachmentQuality } from "./character-sculpt-custom-quality";
import { applyToonMaterialUniformsToVrm, type ToonMaterialSettings } from "./character-toon-material-uniforms";

import type { AvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import type { Material, Object3D } from "three";

interface MaterialScene {
  readonly scene?: Object3D | null;
  readonly gl?: unknown;
  readonly camera?: unknown;
}

/** 표정·흔들림 원본은 별도 참조로 확인해 드래그할 때마다 저장용 JSON 전체를 읽지 않는다. */
export function characterForgeMaterialKey(state: AvatarForgeState | undefined) {
  if (!state?.hair) return null;
  const { hair, authoring: _authoring, ...appearance } = state;
  return JSON.stringify({ ...appearance, hair: studioVrmHairMaterialInputs(hair) });
}

/**
 * 편집 직후와 비동기 파츠가 붙는 다음 프레임 사이에서만 비교한다.
 * 기존 재질을 쓰는 새 메시와 같은 수의 자식 교체도 잡도록 품질 동기화 순회에서 참조를 함께 읽는다.
 */
export function syncCharacterShaperMaterials(
  vrm: { readonly scene?: Object3D | null } | null | undefined,
  readCapture: () => MaterialScene | null | undefined,
  settings: ToonMaterialSettings,
  invalidate?: () => void,
) {
  function sync(previous?: readonly unknown[]) {
    const capture = readCapture();
    const model = vrm?.scene;
    const scene = capture?.scene;
    const view: unknown[] = [model, scene, capture?.gl, capture?.camera];
    const recordMaterial = (material: Material | null | undefined) => {
      if (!material) return;
      view.push(material, material.visible, material.opacity);
      if ("color" in material && material.color instanceof Color) {
        view.push(material.color.r, material.color.g, material.color.b);
      }
      if ("map" in material) view.push(material.map);
    };
    const { changedMaterials } = applyToonMaterialUniformsToVrm(vrm, settings);
    // 호스트에 붙기 전의 모델도 동기화하되 이미 붙은 뼈대는 한 번만 순회한다.
    let ancestor = model?.parent;
    while (ancestor && ancestor !== scene) ancestor = ancestor.parent;
    const roots = scene && (ancestor === scene || model === scene) ? [scene] : [model, scene];
    const quality = syncCustomAttachmentQuality(roots, settings, node => {
      view.push(node, node.parent, node.visible);
      if (node instanceof Group || node instanceof Mesh) {
        const { position, quaternion, scale } = node;
        view.push(position.x, position.y, position.z, quaternion.x, quaternion.y, quaternion.z, quaternion.w,
          scale.x, scale.y, scale.z);
      }
      if (!(node instanceof Mesh)) return;
      view.push(node.geometry);
      if (Array.isArray(node.material)) node.material.forEach(recordMaterial);
      else if (node.material) recordMaterial(node.material);
    });
    if (!previous || changedMaterials > 0 || quality.changed || previous.length !== view.length
      || view.some((value, index) => value !== previous[index])) invalidate?.();
    return view;
  }
  const first = sync();
  return () => { sync(first); };
}
