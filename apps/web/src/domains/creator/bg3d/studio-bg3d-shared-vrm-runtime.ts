import type { Mesh } from "three";
import { createStudioBg3dActorHair } from "./studio-bg3d-actor-hair";
import { createStudioBg3dActorWardrobeReader, type StudioBg3dActorWardrobe } from "./studio-bg3d-actor-wardrobe";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";

import {
  STUDIO_VRM_BASE_ROTATION_Y_KEY,
  loadStudioVrmAsset,
  type StudioVrmAssetLoadOptions,
  type StudioVrmMaterialVariant,
} from "../vrm/studio-vrm-asset-runtime";
import { resolveStudioVrmFingerAuthority } from "../vrm/studio-vrm-auto-grip-authority";
import { createStudioVrmGripContactPasses, type StudioVrmGripContactPass } from "../vrm/studio-vrm-grip-contact-passes";
import { resolveStudioVrmHeldPropContacts } from "../vrm/studio-vrm-held-prop-contacts";
import { areStudioVrmLinkedExpressionsApplied } from "../vrm/studio-vrm-linked-appearance-check";
import { parseAvatarForgeState, type AvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { restoreStudioVrmBakedPose } from "../vrm/studio-vrm-pose-bake";
import {
  applyBodyScale,
  applyExpressionWeightsToVrm,
  applyFingerRotations,
  applyPoseToVrm,
  applyVrmCustomColors,
  applyVrmMaterialFx,
  type FingerRotationMap,
  type VrmMaterialFx,
} from "../vrm/studio-vrm-poser-utils";
import {
  createAutoGripFingerOverrides,
  inspectAutoGripReadiness,
  scaleVrmPropRigMetrics,
  type AutoGripFingerOverrides,
  type VrmPropRigMetrics,
} from "../vrm/studio-vrm-prop-rig";
import { createStudioVrmProportionFitTransaction } from "../vrm/studio-vrm-proportion-fit-transaction";
import {
  createStudioVrmProportionRigRuntime,
  type StudioVrmProportionRigApplyResult,
  type StudioVrmProportionRigReceipt,
  type StudioVrmProportionRigRuntime,
} from "../vrm/studio-vrm-proportion-rig-runtime";
import {
  createStudioVrmProportionVrmAdapter,
  measureStudioVrmProportionHeadLength,
} from "../vrm/studio-vrm-proportion-vrm-adapter";
import { isStudioVrmLinkedHandProp } from "../vrm/studio-vrm-linked-appearance-projection-plan";
import { propDefById } from "../vrm/studio-vrm-props";
import { STUDIO_VRM_FINGER_BONES } from "../vrm/studio-vrm-scene-document";
import {
  getStoredVrmModelByHash,
  selectableSampleVrmUrl,
} from "../vrm/vrm-library";

import {
  applyStudioBg3dRuntimeAssetQuality,
  type StudioBg3dRuntimeAssetQualityInput,
} from "./studio-bg3d-runtime-asset-quality";

import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { StudioVrmGltfCodecRenderer } from "../vrm/studio-vrm-gltf-codec-runtime";
import type { WardrobeMetrics } from "../vrm/studio-vrm-wardrobe";
import type { VRM } from "@pixiv/three-vrm";

type GripContactCache = { current: { key: string; passes: StudioVrmGripContactPass[] } | null };

export interface StudioBg3dLinkedVrmPreparedState {
  readonly identityKey: string;
  /** Identity of the exact model generation, proportion revision, and authored source state. */
  readonly preparedIdentityKey: string;
  /** Changes whenever the normalized humanoid is rebuilt for a new proportion authority. */
  readonly rigRevision: number;
  readonly receipt: StudioVrmProportionRigReceipt;
  /** 얼굴 배율과 소품 포즈가 실제 본에 반영된 첫 프레임에 실행한다. */
  readonly settleHair: (() => boolean) | undefined;
  /** Measured after proportion writes and normalized rebuild, before pose/bodyScale. */
  readonly wardrobe: StudioBg3dActorWardrobe;
  /** Measured after proportion writes and normalized rebuild, before pose/bodyScale. */
  readonly propRigMetrics: VrmPropRigMetrics;
}

export type StudioBg3dLinkedVrmPrepareFailureCode =
  | "disposed"
  | "invalid-identity"
  | "model-generation-mismatch"
  | "proportion-runtime-failed"
  | "rest-measurement-unavailable";

export type StudioBg3dLinkedVrmPrepareResult =
  | {
      readonly ok: true;
      readonly prepared: StudioBg3dLinkedVrmPreparedState;
    }
  | {
      readonly ok: false;
      readonly code: StudioBg3dLinkedVrmPrepareFailureCode;
      readonly detail: string;
      readonly runtimeResult?: StudioVrmProportionRigApplyResult;
    };

export interface StudioBg3dLinkedVrmRuntimeOwner {
  readonly vrm: VRM;
  readonly modelRuntimeKey: string;
  readonly modelGeneration: string;
  readonly runtime: StudioVrmProportionRigRuntime;
  readonly disposed: boolean;
  readonly prepare: (
    source: StudioShared3dCharacterSource,
    identityKey: string,
    options?: Readonly<{
      projectHandProps?: boolean;
      renderer?: StudioBg3dRuntimeAssetQualityInput["renderer"];
    }>,
  ) => StudioBg3dLinkedVrmPrepareResult;
  readonly dispose: () => StudioVrmProportionRigApplyResult;
}

export type StudioBg3dLinkedVrmRuntimeOwnerCreateResult =
  | { readonly ok: true; readonly owner: StudioBg3dLinkedVrmRuntimeOwner }
  | { readonly ok: false; readonly code: string; readonly detail: string };

let linkedVrmModelGeneration = 0;

function allocateLinkedVrmModelGeneration(modelRuntimeKey: string): string {
  if (linkedVrmModelGeneration >= Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Linked VRM model generation space exhausted.");
  }
  linkedVrmModelGeneration += 1;
  return `${modelRuntimeKey}:${linkedVrmModelGeneration}`;
}

function failPreparation(
  code: StudioBg3dLinkedVrmPrepareFailureCode,
  detail: string,
  runtimeResult?: StudioVrmProportionRigApplyResult,
): StudioBg3dLinkedVrmPrepareResult {
  return Object.freeze({
    ok: false as const,
    code,
    detail,
    ...(runtimeResult ? { runtimeResult } : {}),
  });
}

/**
 * Owns exactly one rest snapshot and normalized-rig lifecycle for one loaded shared VRM clone.
 * Source identities may change without reloading the model; equal proportion authorities reuse
 * the committed rest metrics while pose, fingers, legacy bodyScale, expressions and materials are
 * reapplied. A changed proportion authority runs the complete rebuild transaction first.
 */
export function createStudioBg3dLinkedVrmRuntimeOwner(
  vrm: VRM,
  modelRuntimeKey: string,
): StudioBg3dLinkedVrmRuntimeOwnerCreateResult {
  if (!modelRuntimeKey) {
    return Object.freeze({
      ok: false as const,
      code: "invalid-model-runtime-key",
      detail: "The linked model runtime key is empty.",
    });
  }
  const headMeasurement = measureStudioVrmProportionHeadLength(vrm);
  if (!headMeasurement) {
    return Object.freeze({
      ok: false as const,
      code: "head-measurement-unavailable",
      detail: "The loaded VRM head length could not be measured safely.",
    });
  }

  const modelGeneration = allocateLinkedVrmModelGeneration(modelRuntimeKey);
  let observedGeneration = modelGeneration;
  let disposed = false;
  let poisoned = false;
  let reapplyAuthoredState: () => boolean | void = () => true;
  const adapter = createStudioVrmProportionVrmAdapter({
    vrm,
    getCurrentModelGeneration: () => observedGeneration,
    reapplyAuthoredPose: () => reapplyAuthoredState(),
  });
  const runtimeResult = createStudioVrmProportionRigRuntime(adapter, {
    allowUnmodifiedSourceRig: true,
    headLength: headMeasurement.value,
    headMeasurement: {
      version: headMeasurement.version,
      source: headMeasurement.source,
      reliable: headMeasurement.reliable,
    },
  });
  if (!runtimeResult.ok) {
    return Object.freeze({
      ok: false as const,
      code: runtimeResult.code,
      detail: runtimeResult.message,
    });
  }

  const { runtime } = runtimeResult;
  const actorHair = createStudioBg3dActorHair(vrm);
  const readWardrobe = createStudioBg3dActorWardrobeReader();
  let committedSignature: string | null = null;
  let committedReceipt: StudioVrmProportionRigReceipt | null = null;
  let committedWardrobeMetrics: WardrobeMetrics | null = null;
  let committedPropRigMetrics: VrmPropRigMetrics | null = null;
  let activeRenderer: StudioBg3dRuntimeAssetQualityInput["renderer"] = undefined;
  const gripContacts: GripContactCache = { current: null };

  const applyAuthoredState = (
    source: StudioShared3dCharacterSource,
    propRigMetrics: VrmPropRigMetrics,
    projectHandProps: boolean,
  ) => applyStudioBg3dLinkedCharacterState(vrm, source, {
    propRigMetrics: scaleVrmPropRigMetrics(
      propRigMetrics,
      source.scene.appearance.bodyScale,
    ),
    projectHandProps,
    gripContacts,
    ...(activeRenderer ? { renderer: activeRenderer } : {}),
  });

  const makePrepared = (
    source: StudioShared3dCharacterSource,
    forge: AvatarForgeState,
    identityKey: string,
    receipt: StudioVrmProportionRigReceipt,
    wardrobeMetrics: WardrobeMetrics,
    propRigMetrics: VrmPropRigMetrics,
  ): StudioBg3dLinkedVrmPrepareResult => Object.freeze({
    ok: true as const,
    prepared: Object.freeze({
      identityKey,
      preparedIdentityKey: JSON.stringify([
        identityKey,
        modelGeneration,
        receipt.applyGeneration,
      ]),
      rigRevision: receipt.applyGeneration,
      receipt,
      settleHair: actorHair.prepare(source, forge),
      wardrobe: readWardrobe(source, wardrobeMetrics),
      propRigMetrics,
    }),
  });

  const owner: StudioBg3dLinkedVrmRuntimeOwner = {
    vrm,
    modelRuntimeKey,
    modelGeneration,
    runtime,
    get disposed() {
      return disposed;
    },
    prepare: (source, identityKey, options = {}) => {
      if (disposed || poisoned) {
        return failPreparation(
          "disposed",
          poisoned
            ? "The proportion runtime requires a fresh model generation."
            : "The linked VRM runtime owner is disposed.",
        );
      }
      if (!identityKey) {
        return failPreparation("invalid-identity", "The prepared source identity is empty.");
      }
      if (source.modelRuntimeKey !== modelRuntimeKey) {
        return failPreparation(
          "model-generation-mismatch",
          "The linked source no longer belongs to this loaded model generation.",
        );
      }

      const projectHandProps = options.projectHandProps !== false;
      if (options.renderer !== undefined) activeRenderer = options.renderer;
      const forge = parseAvatarForgeState(source.scene.appearance.avatarForge);
      const proportionSignature = JSON.stringify(forge.proportions);

      if (
        committedSignature === proportionSignature
        && committedReceipt
        && committedWardrobeMetrics
        && committedPropRigMetrics
      ) {
        const applyCurrentState = () => applyAuthoredState(
          source,
          committedPropRigMetrics!,
          projectHandProps,
        );
        if (!applyCurrentState()) {
          return failPreparation(
            "proportion-runtime-failed",
            "The canonical pose, fingers, or legacy body scale could not be reapplied.",
          );
        }
        reapplyAuthoredState = applyCurrentState;
        return makePrepared(
          source,
          forge,
          identityKey,
          committedReceipt,
          committedWardrobeMetrics,
          committedPropRigMetrics,
        );
      }

      const previousReapply = reapplyAuthoredState;
      let fitTransaction: ReturnType<typeof createStudioVrmProportionFitTransaction> | null = null;
      const applyPreparedAuthoredState = () => {
        const measurements = fitTransaction?.measurements();
        if (!measurements?.wardrobe || !measurements.props) return false;
        return applyAuthoredState(source, measurements.props, projectHandProps);
      };
      fitTransaction = createStudioVrmProportionFitTransaction(
        vrm,
        applyPreparedAuthoredState,
      );
      reapplyAuthoredState = fitTransaction.reapply;
      actorHair.reset();
      gripContacts.current = null;
      const applied = runtime.apply(forge.proportions);
      if (!applied.ok) {
        reapplyAuthoredState = previousReapply;
        if (applied.recovery === "reload-required") poisoned = true;
        return failPreparation(
          "proportion-runtime-failed",
          applied.message,
          applied,
        );
      }
      const measurements = fitTransaction.measurements();
      if (!measurements.wardrobe || !measurements.props) {
        reapplyAuthoredState = previousReapply;
        poisoned = true;
        return failPreparation(
          "rest-measurement-unavailable",
          "The rebuilt rest rig did not produce complete wardrobe and prop measurements.",
          applied,
        );
      }

      committedSignature = proportionSignature;
      committedReceipt = applied;
      committedWardrobeMetrics = measurements.wardrobe;
      committedPropRigMetrics = measurements.props;
      reapplyAuthoredState = () => applyAuthoredState(
        source,
        measurements.props!,
        projectHandProps,
      );
      return makePrepared(
        source,
        forge,
        identityKey,
        applied,
        measurements.wardrobe,
        measurements.props,
      );
    },
    dispose: () => {
      // The loaded clone is about to be released, so disposal needs only the neutral rest
      // lifecycle. Reapplying a prior source pose here could consume fit metrics from a different
      // committed proportion authority and needlessly make otherwise safe cleanup fail.
      reapplyAuthoredState = () => true;
      actorHair.reset();
      const result = runtime.dispose();
      disposed = true;
      observedGeneration = `${modelGeneration}:disposed`;
      reapplyAuthoredState = () => false;
      committedSignature = null;
      committedReceipt = null;
      committedWardrobeMetrics = null;
      committedPropRigMetrics = null;
      gripContacts.current = null;
      return result;
    },
  };
  return Object.freeze({ ok: true as const, owner: Object.freeze(owner) });
}

/**
 * Resolves the MToon material class for the renderer that will draw the character.
 *
 * This is where the WebGPU node material enters the graph: `@pixiv/three-vrm/nodes` statically
 * imports Three's WebGPU build, so it is reached only through the approved lazy entry and only
 * once a WebGPU session actually exists. A WebGL session never touches this branch.
 */
async function resolveMToonMaterialType(
  variant: StudioVrmMaterialVariant,
): Promise<StudioVrmAssetLoadOptions["mtoonMaterialType"]> {
  if (variant === "webgl-shader") return undefined;
  const { MToonNodeMaterial } = await import("./studio-bg3d-three-webgpu-entry");
  // `three/webgpu` re-exports Three's own `Material`, so the two `typeof Material` declarations
  // describe the same runtime class reached through different module identities.
  return MToonNodeMaterial as unknown as NonNullable<
    StudioVrmAssetLoadOptions["mtoonMaterialType"]
  >;
}

/**
 * Loads a linked character for the renderer that is actually about to draw it.
 *
 * `materialVariant` is not a preference. MToon's `ShaderMaterial` and its TSL node port compile on
 * exactly one backend each, so passing the wrong one produces a character that never appears.
 */
export async function loadStudioBg3dLinkedVrm(
  scene: StudioShared3dCharacterSource["scene"],
  options: {
    readonly materialVariant?: StudioVrmMaterialVariant;
    readonly renderer?: StudioVrmGltfCodecRenderer | null;
    readonly teamCutResources?: StudioShared3dCharacterSource["teamCutResources"];
  } = {},
): Promise<VRM> {
  const mtoonMaterialType =
    await resolveMToonMaterialType(options?.materialVariant ?? "webgl-shader");
  const loadOptions: StudioVrmAssetLoadOptions = {
    mtoonMaterialType,
    ...(options.renderer !== undefined ? { renderer: options.renderer } : {}),
  };
  if (scene.model.source === "bundled") {
    const url = selectableSampleVrmUrl(scene.model.id);
    if (!url) throw new Error("bundled-model-unavailable");
    if (!options.teamCutResources) return loadStudioVrmAsset(url, loadOptions);
  }
  const remote = options.teamCutResources;
  const blob = scene.model.source === "bundled" ? remote?.bundled?.get(scene.model.id)
    : remote ? remote.blobs.get(scene.model.hash) : (await getStoredVrmModelByHash(scene.model.hash))?.blob;
  if (!blob) throw new Error("attachment-unavailable");
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await loadStudioVrmAsset(objectUrl, loadOptions);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function applyStudioBg3dLinkedCharacterState(
  vrm: VRM,
  source: StudioShared3dCharacterSource,
  options: Readonly<{
    propRigMetrics?: VrmPropRigMetrics;
    projectHandProps?: boolean;
    gripContacts?: GripContactCache;
    renderer?: StudioBg3dRuntimeAssetQualityInput["renderer"];
  }> = {},
): boolean {
  const { scene } = source;
  const [stageX, stageY, stageZ] = source.stageTransform.position;
  const poseApplied = applyPoseToVrm(
    vrm,
    restoreStudioVrmBakedPose(scene.pose.bones),
    stageY,
    {
      ...scene.pose.translations,
      root: [stageX, 0, stageZ],
    },
  );
  if (!poseApplied) return false;

  const handProps = source.compatibility.appearanceProjection.handProps;
  const items = options.projectHandProps !== false && handProps.status === "supported"
    ? handProps.props.filter(isStudioVrmLinkedHandProp).map((prop) => prop.instance)
    : [];
  const projectedProps = options.propRigMetrics ? resolveStudioVrmHeldPropContacts(items, options.propRigMetrics) : items;
  const authoredFingers = scene.pose.fingerOverrides as FingerRotationMap;
  const autoGripItems = projectedProps.filter((item) => item.rig?.autoFingerPose === true);
  let autoGrip: AutoGripFingerOverrides | undefined;
  if (autoGripItems.length > 0) {
    if (!options.propRigMetrics) return false;
    if (autoGripItems.some((item) => (
      inspectAutoGripReadiness(
        item,
        projectedProps,
        propDefById,
        options.propRigMetrics,
      ).kind !== "ready"
    ))) return false;

    autoGrip = createAutoGripFingerOverrides(
      projectedProps,
      propDefById,
      options.propRigMetrics,
    );
    const requiredHands = new Set<"left" | "right">();
    for (const item of autoGripItems) {
      if (item.bone === "leftHand") requiredHands.add("left");
      if (item.bone === "rightHand") requiredHands.add("right");
      const secondary = item.rig?.secondary;
      if (secondary?.enabled && secondary.influence > 0) {
        requiredHands.add(secondary.bone === "leftHand" ? "left" : "right");
      }
    }
    for (const hand of requiredHands) {
      for (const bone of STUDIO_VRM_FINGER_BONES) {
        if (bone.startsWith(hand) && !autoGrip[bone]) return false;
      }
    }
  }
  applyFingerRotations(vrm, autoGrip ? resolveStudioVrmFingerAuthority(authoredFingers, autoGrip) : authoredFingers);
  applyBodyScale(vrm, scene.appearance.bodyScale);
  const expressionsApplied = applyExpressionWeightsToVrm(vrm, { ...scene.expressions });
  if (!expressionsApplied && Object.values(scene.expressions).some((weight) => weight !== 0)) return false;
  applyVrmCustomColors(vrm, { ...scene.appearance.customColors });
  applyVrmMaterialFx(vrm, scene.appearance.materialFx as VrmMaterialFx);

  const baseRotationY = vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
  vrm.scene.rotation.y =
    (typeof baseRotationY === "number" && Number.isFinite(baseRotationY) ? baseRotationY : 0) +
    source.stageTransform.rotationY;
  // 장착을 마칠 때의 체형과 월드 변환으로 측정한다. 위치만 바뀌면 각 접촉 계산이 이전 해를 재사용한다.
  const cache = options.gripContacts;
  if (vrm.humanoid && autoGrip && options.propRigMetrics) {
    vrm.scene.updateMatrixWorld(true);
    const key = JSON.stringify([scene.appearance.bodyScale, projectedProps]);
    let entry = cache?.current;
    if (entry?.key !== key) {
      const passes = createStudioVrmGripContactPasses(vrm, projectedProps, options.propRigMetrics, [], autoGrip);
      entry = { key, passes };
      if (cache) cache.current = entry;
    }
    for (const pass of entry.passes) pass.run();
  } else if (cache) cache.current = null;
  // 원본 루트 이름은 펜선·두피 앵커의 메시 경로다. 배우 식별자는 별도로 둔다.
  vrm.scene.userData.studioShared3dCharacterElementId = source.elementId;
  if (vrm.humanoid) rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  applyStudioBg3dRuntimeAssetQuality(vrm.scene, {
    castShadow: true,
    receiveShadow: true,
    ...(options.renderer ? { renderer: options.renderer } : {}),
    qualityBudget: 1,
  });
  vrm.scene.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    // One bounded root proxy owns character selection. Internal face, hair and garment meshes stay
    // pass-through so transparent or oversized geometry cannot steal picks from the background.
    mesh.raycast = () => undefined;
  });
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  return areStudioVrmLinkedExpressionsApplied(vrm, scene.expressions);
}
