import { Matrix4, Mesh, Texture } from "three";

import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import { studioBg3dVrmPlacementKey } from "./studio-bg3d-vrm-placement";
import { fitStageVrmArtworkContact } from "./studio-stage-vrm-artwork-contact";
import { registerStageVrmHeldView } from "./studio-stage-vrm-details";

import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { VrmPropRigMetrics } from "../vrm/studio-vrm-prop-rig";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StageArtworkGripGeometry } from "./studio-stage-artwork-grip-geometry";
import type { VRM } from "@pixiv/three-vrm";

/** 계정·권리·첨부와 원본 노드의 일치를 장면에서 확인한 일시적인 참조다. */
export interface StageVrmHeldProp {
  readonly propNodeId: string;
  readonly hash: string;
  readonly side: "left" | "right";
  readonly mesh: Mesh;
  readonly geometry: StageArtworkGripGeometry;
  readonly worldScale: number;
  readonly isCurrent: () => boolean;
}

export interface StageVrmHeldProjectionInput {
  readonly heldProp?: StageVrmHeldProp;
  readonly capturing?: boolean;
  readonly metrics: VrmPropRigMetrics | null;
  readonly renderer: unknown;
}

/** 같은 원고를 열어 놓은 동안 원본이 늦게 준비되거나 교체돼도 이전 확인을 재사용하지 않는다. */
export function stageVrmHeldPlacementKey(source: StudioShared3dCharacterSource, prop?: StageVrmHeldProp) {
  const key = studioBg3dVrmPlacementKey(source);
  if (!source.heldArtwork) return key;
  if (!prop) return JSON.stringify([key, null]);
  const { mesh } = prop;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return JSON.stringify([key, prop.propNodeId, prop.hash, prop.side, prop.worldScale,
    mesh.uuid, mesh.geometry.uuid, materials.map(material => material?.uuid)]);
}

function matches(source: StudioShared3dCharacterSource, prop: StageVrmHeldProp) {
  const held = source.heldArtwork;
  if (!held || held.propNodeId !== prop.propNodeId || held.hash !== prop.hash || held.side !== prop.side
    || source.compatibility.previewOmissions.length || !prop.isCurrent()) return false;
  const hands = source.compatibility.appearanceProjection.handProps;
  const hand = `${prop.side}Hand`;
  return hands.status === "empty" || (hands.status === "supported"
    && hands.props.every(item => item.bone !== hand && item.secondaryHand?.bone !== hand));
}

function mount(
  vrm: VRM, prop: StageVrmHeldProp, held: StudioShared3dHeldArtwork,
  metrics: VrmPropRigMetrics, renderer: unknown, invalidate: () => void,
) {
  const { mesh, side, geometry, worldScale } = prop;
  const parent = vrm.scene.parent;
  const original = mesh.parent;
  const data = mesh.geometry;
  const { index, attributes: { position, normal, uv } } = data;
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (!parent || !original || !material || (Array.isArray(mesh.material) && mesh.material.length !== 1)
    || !index || !position || !normal || !uv || !mesh.visible || !original.visible) return null;
  const texture = "map" in material ? material.map : null;
  const local = new Matrix4();
  const readLocal = () => mesh.matrixAutoUpdate
    ? local.compose(mesh.position, mesh.quaternion, mesh.scale)
    : local.copy(mesh.matrix);
  const authored = readLocal().clone();
  const unchanged = () => original === mesh.parent && original.visible && mesh.visible
    && data === mesh.geometry && data.index === index && position === data.attributes.position
    && normal === data.attributes.normal && uv === data.attributes.uv && index.version === 0
    && "version" in position && position.version === 0 && "version" in normal && normal.version === 0
    && "version" in uv && uv.version === 0 && data.drawRange.start === 0 && data.drawRange.count >= index.count
    && material === (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)
    && material.visible && (!material.transparent || material.opacity > 0)
    && texture === ("map" in material ? material.map : null) && authored.equals(readLocal());
  if (!unchanged()) return null;

  // 부모의 배율·무대 변환은 이미 계산기에 반영했다. 캐시 루트를 복사하거나 장면으로 옮기지 않는다.
  parent.updateWorldMatrix(true, false);
  if (!(parent.matrixWorld.determinant() > 1e-12)) return null;
  const view = new Mesh(data, mesh.material);
  const contact = fitStageVrmArtworkContact({ vrm, metrics, side, geometry, worldScale });
  if (!contact) return null;
  let disposed = false;
  let unregister: (() => void) | undefined;
  const hide = () => {
    disposed = true;
    unregister?.();
    view.visible = false;
    invalidate();
  };
  const release = () => {
    disposed = true;
    unregister?.();
    material.removeEventListener("dispose", hide);
    data.removeEventListener("dispose", hide);
    if (texture instanceof Texture) texture.removeEventListener("dispose", hide);
    view.removeFromParent();
    contact.release();
    markStudioBg3dShadowMapDirty(renderer);
  };
  try {
    const transform = parent.matrixWorld.clone().invert().multiply(contact.matrix).multiply(authored);
    view.matrixAutoUpdate = false;
    view.matrix.copy(transform);
    view.visible = false;
    view.raycast = () => {};
    view.castShadow = mesh.castShadow;
    view.receiveShadow = mesh.receiveShadow;
    view.renderOrder = mesh.renderOrder;
    parent.add(view);
    view.updateMatrixWorld(true);
    material.addEventListener("dispose", hide);
    data.addEventListener("dispose", hide);
    if (texture instanceof Texture) texture.addEventListener("dispose", hide);
    const { propNodeId, hash } = held;
    const intact = (current: StageVrmHeldProp, ready: boolean) =>
      !disposed && current.propNodeId === propNodeId && current.hash === hash
      && current.mesh === mesh && current.geometry === geometry && current.worldScale === worldScale
      && current.side === side && view.visible === ready && (!ready || vrm.scene.visible)
      && view.parent === parent && vrm.scene.parent === parent
      && view.geometry === data && view.material === mesh.material && view.matrix.equals(transform) && unchanged();
    let active = prop;
    return {
      release,
      show() {
        if (disposed || unregister) return;
        view.visible = true;
        unregister = registerStageVrmHeldView(vrm.scene, {
          propNodeId, hash, side, mesh: view,
          isCurrent: () => active.isCurrent() && intact(active, true),
        });
        markStudioBg3dShadowMapDirty(renderer);
      },
      check(current: StageVrmHeldProp, ready: boolean, verifySkin: boolean) {
        if (!intact(current, ready) || (verifySkin && !contact.verify())) return false;
        active = current;
        return true;
      },
    };
  } catch {
    release();
    return null;
  }
}

/** 기존 외형 확인과 같은 두 프레임을 쓴다. 이후에는 촬영 시작 때만 피부 전체를 다시 잰다. */
export function createStageVrmHeldProjection(invalidate: () => void) {
  let mounted: ReturnType<typeof mount> = null;
  let capturing = false;
  return {
    check(vrm: VRM, source: StudioShared3dCharacterSource, input: StageVrmHeldProjectionInput, ready: boolean) {
      if (!source.heldArtwork) return !mounted;
      const { heldProp: prop, metrics, renderer } = input;
      if (!prop || !metrics || !matches(source, prop)) return false;
      if (!mounted) {
        if (ready) return false;
        mounted = mount(vrm, prop, source.heldArtwork, metrics, renderer, invalidate);
        if (!mounted) return false;
      }
      const verifySkin = !ready || (!!input.capturing && !capturing);
      capturing = !!input.capturing;
      return mounted.check(prop, ready, verifySkin);
    },
    show() { mounted?.show(); },
    release() {
      const previous = mounted;
      mounted = null;
      capturing = false;
      previous?.release();
    },
  };
}
