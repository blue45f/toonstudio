import { Group, Mesh, SkinnedMesh, type Object3D } from "three";

import { createStudioMannequinJointScaleProjection } from "../perspective/studio-mannequin-joint-scale-projection";
import { readStudioMannequinHandBounds } from "../perspective/studio-mannequin-hand-bounds";

import { STUDIO_MANNEQUIN_CHAIN_IDS, type StudioMannequinJointId, type StudioMannequinSpec } from "../studio-mannequin-model";
import { createStudioMannequinRestPose, haveSameStudioMannequinBodyParams, type StudioMannequinPose } from "../studio-mannequin-poses";
import { resolveStudioMannequinEffectorHandleRadius, type StudioMannequinFigureEcorcheState, type StudioMannequinFigureId, type StudioMannequinFigureMaterials, type StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";
import { buildStudioMannequinImportedControlSpec, createStudioMannequinImportedControls } from "./studio-mannequin-imported-controls";
import { StudioImportedRigError, type StudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import { createStudioMannequinImportedRigRetargeter } from "./studio-mannequin-imported-rig-retarget";
import { registerStudioMannequinImportedSkinPicking } from "./studio-mannequin-imported-skin-picking";

export interface StudioMannequinImportedSceneFigure extends StudioMannequinSceneFigure {
  readonly importedJointIds: ReadonlySet<StudioMannequinJointId>;
}

/** 검증한 모델의 소유권은 반환이 성공했을 때만 넘겨받는다. 실패하면 기존 인물은 그대로 둔다. */
export function createStudioMannequinImportedSceneFigure(input: {
  readonly id: StudioMannequinFigureId;
  readonly rig: StudioMannequinImportedRig;
  readonly spec: StudioMannequinSpec;
  readonly pose: StudioMannequinPose;
  readonly materials: StudioMannequinFigureMaterials;
  readonly disposeAsset: () => void;
}): StudioMannequinImportedSceneFigure {
  const { rig, materials, id } = input;
  if (rig.root.parent) throw new StudioImportedRigError("invalid-tree");
  const neutral = createStudioMannequinImportedControls(input.spec);
  const retarget = createStudioMannequinImportedRigRetargeter(rig, neutral);
  const root = new Group(), wrapper = new Group(), unregister: (() => void)[] = [];
  const metadata = rig.nodes.filter((node): node is Mesh => node instanceof Mesh).map(mesh => ({ mesh,
    fields: ["studioMannequinFigureId", "studioMannequinJointId", "studioMannequinTorsoSkinned"].map(key => ({
      key, existed: Object.prototype.hasOwnProperty.call(mesh.userData, key), value: mesh.userData[key],
    })),
  }));
  let disposed = false;
  try {
    const spec = buildStudioMannequinImportedControlSpec(input.spec, retarget.controlPositions);
    const controls = createStudioMannequinImportedControls(spec), syncSkin = retarget.bindControls(controls);
    const controlScaleProjection = createStudioMannequinJointScaleProjection(controls.joints);
    const boneScaleProjection = createStudioMannequinJointScaleProjection(rig.bones);
    const bodyMeshes = rig.nodes.filter((node): node is Mesh => node instanceof Mesh);
    const handles: Mesh[] = [];
    wrapper.matrix.copy(retarget.normalization).multiply(rig.root.matrix.clone().invert());
    wrapper.matrixAutoUpdate = false;
    wrapper.add(rig.root); root.add(controls.root, wrapper);
    // 수동으로 쓴 보정 matrix를 첫 skin 동기화 전에 전체 계층과 attached bind inverse에 반영한다.
    wrapper.matrixWorldNeedsUpdate = true;
    root.updateMatrixWorld(true);
    const mapped = new Map<Object3D, StudioMannequinJointId>([...rig.bones].map(([jointId, bone]) => [bone, jointId]));
    for (const mesh of bodyMeshes) {
      // 사용자 파일이 넣은 선택 메타데이터는 사용하지 않는다.
      mesh.userData.studioMannequinFigureId = id;
      delete mesh.userData.studioMannequinJointId;
      delete mesh.userData.studioMannequinTorsoSkinned;
      if (mesh instanceof SkinnedMesh) unregister.push(registerStudioMannequinImportedSkinPicking(mesh, rig.bones));
      else {
        let current: Object3D | null = mesh.parent;
        while (current && !mapped.has(current)) current = current.parent;
        if (current) mesh.userData.studioMannequinJointId = mapped.get(current);
      }
    }
    for (const chainId of STUDIO_MANNEQUIN_CHAIN_IDS) {
      const joint = controls.joints.get(spec.chains[chainId].effectorJointId);
      if (!joint) throw new StudioImportedRigError("missing-joint", spec.chains[chainId].effectorJointId);
      const handle = new Mesh(materials.handleGeometry, materials.handle);
      handle.scale.setScalar(resolveStudioMannequinEffectorHandleRadius(spec)); handle.renderOrder = 10;
      Object.assign(handle.userData, { studioMannequinChainId: chainId, studioMannequinFigureId: id });
      joint.add(handle); handles.push(handle);
    }
    let committedPose = createStudioMannequinRestPose();
    function assertActive() { if (disposed) throw new Error("Imported mannequin is disposed."); }
    function applyPose(pose: StudioMannequinPose) {
      assertActive();
      try { controls.applyPose(pose); syncSkin(); committedPose = controls.readPose(); }
      catch (cause) { controls.applyPose(committedPose); syncSkin(); throw cause; }
    }
    function assertBody(specification: StudioMannequinSpec) {
      if (!haveSameStudioMannequinBodyParams(input.spec.params, specification.params)) {
        throw new Error("Imported mannequin body proportions cannot be rebuilt.");
      }
    }
    applyPose(input.pose);
    const ecorche: StudioMannequinFigureEcorcheState = { surfaceMode: "standard", pectoralVolume: 0, muscleDefinition: 0 };
    return {
      id, root, importedJointIds: new Set(rig.bones.keys()),
      spec: () => spec, joints: () => controls.joints, bodyMeshes: () => bodyMeshes, effectorHandles: () => handles,
      rebuild(next, pose) { assertBody(next); applyPose(pose); },
      setFingerSpec(next) { assertBody(next); throw new Error("Imported mannequin fingers are not mapped."); },
      applyPartnerPose(next, pose) { assertBody(next); applyPose(pose); },
      setEcorcheState() { return false; },
      getEcorcheState: () => ecorche,
      getHandCaptureBounds: side => readStudioMannequinHandBounds(bodyMeshes, rig.bones.get(side === "left" ? "leftHand" : "rightHand")),
      applyPose, readPose: () => controls.readPose(),
      setPerspectiveScales(gains) {
        assertActive();
        const mappedGains = new Map([...gains].filter(([jointId]) => rig.bones.has(jointId)));
        controlScaleProjection.apply(mappedGains); boneScaleProjection.apply(mappedGains); syncSkin();
      },
      // 기본 인형의 선택·재질·윤곽선으로 검증한 모델의 원래 재질을 덮어쓰지 않는다.
      setSelection() {}, refreshMaterials() {}, refreshOutlines() {},
      setHandlesVisible(visible) { for (const handle of handles) handle.visible = visible; },
      setPlacement(offset, yawRad) {
        assertActive();
        if (!offset.every(Number.isFinite)) throw new StudioImportedRigError("unsupported-transform");
        root.position.fromArray(offset); root.rotation.set(0, Number.isFinite(yawRad) ? yawRad : 0, 0); root.updateMatrixWorld(true); syncSkin();
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        for (const cleanup of unregister.splice(0)) cleanup();
        root.removeFromParent(); rig.root.removeFromParent(); root.clear(); controls.root.clear();
        // 핸들의 geometry/material은 기존 장면 소유이므로 여기서 해제하지 않는다.
        input.disposeAsset();
      },
    };
  } catch (cause) {
    for (const cleanup of unregister.splice(0)) cleanup();
    for (const { mesh, fields } of metadata) for (const field of fields) {
      if (field.existed) mesh.userData[field.key] = field.value; else delete mesh.userData[field.key];
    }
    rig.root.removeFromParent(); retarget.restoreBindPose(); root.clear();
    throw cause;
  }
}
