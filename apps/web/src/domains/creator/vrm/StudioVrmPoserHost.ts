import type { VRM } from "@pixiv/three-vrm";

import type { createStudioVrmProportionPoseTransaction } from "./StudioVrmViewportUtils";
import type { AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { FullVrmState } from "./studio-vrm-poser-utils";
import type {
  VrmActionSilhouetteId,
  VrmLookAtPin,
  VrmLookAtPinSolution,
} from "./vrm-action-silhouette-presets";
import type { VrmGarmentCapsuleGuardResult } from "./vrm-anatomy-garment-guard";
import type {
  NormalizeVrmSceneForwardResult,
  VrmForwardAxisResolution,
} from "./vrm-forward-axis-normalizer";

/** Typed shaper/apply-plan surface — prefer this over indexing the open host bag. */
export interface StudioVrmPoserShaperSurface {
  readonly applyHandPosePreset?: (side: "left" | "right", poseType: string) => void;
  readonly handlePoseSelect?: (presetId: string) => void;
  readonly applyActionSilhouettePreset?: (
    presetId: VrmActionSilhouetteId,
    lookAtPin?: VrmLookAtPin | null,
  ) => boolean;
  readonly applyLookAtPin?: (pin: VrmLookAtPin) => VrmLookAtPinSolution | null;
  readonly guardGarmentCapsuleClipping?: (
    garmentPositions: Float32Array,
    garmentId?: string,
  ) => VrmGarmentCapsuleGuardResult | null;
  readonly resolveActiveVrmForwardAxis?: () => VrmForwardAxisResolution;
  readonly normalizeActiveVrmForwardAxis?: () => NormalizeVrmSceneForwardResult | null;
  readonly handleExpressionPresetSelect?: (preset: unknown) => void;
  readonly handleAvatarForgeChange?: (forge: unknown, options?: { readonly keepsHeight?: boolean }) => void;
  readonly equipWardrobeItem?: (slot: string, itemId: string | null) => void;
  readonly equipWardrobeSetById?: (setId: string) => void;
  readonly updateWardrobeEquip?: (slot: string, patch: unknown) => void;
  readonly updateCostume?: (patch: unknown) => void;
  readonly addVrmProp?: (propId: string) => void;
  readonly removeVrmProp?: (uid: string) => void;
  readonly setVrmPropItems?: ((items: unknown) => void) | ((updater: (prev: unknown) => unknown) => void);
  readonly setSelectedVrmPropUid?: (uid: string | null) => void;
  readonly setWardrobeState?: (state: unknown) => void;
  readonly setCustomColors?: (colors: unknown) => void;
  readonly setActivePoseId?: (id: string) => void;
  readonly setCustomBones?: (bones: unknown) => void;
  /** 화면과 같은 자세를 각도로 바꿔 적는다. 편집으로 세지 않아 실행 취소 기록이 늘지 않는다. */
  readonly adoptDisplayedPose?: (bones: unknown) => void;
  readonly setCustomYOffset?: (offset: number) => void;
  readonly setPoseTranslations?: (translations: unknown) => void;
  readonly setFingerEdits?: (edits: unknown) => void;
  readonly setActiveExpressionId?: (id: string) => void;
  readonly setExpressionWeights?: (weights: unknown) => void;
  readonly setBodyRotation?: (rotation: number) => void;
  readonly resettlePhysics?: () => void;
}

function pickFn<K extends keyof StudioVrmPoserShaperSurface>(
  host: StudioVrmPoserHost,
  key: K,
): StudioVrmPoserShaperSurface[K] {
  const value = host[key];
  return (typeof value === "function" ? value : undefined) as StudioVrmPoserShaperSurface[K];
}

/** Narrow the open host bag into the typed shaper surface without `any` at call sites. */
export function readStudioVrmPoserShaperSurface(host: StudioVrmPoserHost): StudioVrmPoserShaperSurface {
  return Object.freeze({
    applyHandPosePreset: pickFn(host, "applyHandPosePreset"),
    handlePoseSelect: pickFn(host, "handlePoseSelect"),
    applyActionSilhouettePreset: pickFn(host, "applyActionSilhouettePreset"),
    applyLookAtPin: pickFn(host, "applyLookAtPin"),
    guardGarmentCapsuleClipping: pickFn(host, "guardGarmentCapsuleClipping"),
    resolveActiveVrmForwardAxis: pickFn(host, "resolveActiveVrmForwardAxis"),
    normalizeActiveVrmForwardAxis: pickFn(host, "normalizeActiveVrmForwardAxis"),
    handleExpressionPresetSelect: pickFn(host, "handleExpressionPresetSelect"),
    handleAvatarForgeChange: pickFn(host, "handleAvatarForgeChange"),
    equipWardrobeItem: pickFn(host, "equipWardrobeItem"),
    equipWardrobeSetById: pickFn(host, "equipWardrobeSetById"),
    updateWardrobeEquip: pickFn(host, "updateWardrobeEquip"),
    updateCostume: pickFn(host, "updateCostume"),
    addVrmProp: pickFn(host, "addVrmProp"),
    removeVrmProp: pickFn(host, "removeVrmProp"),
    setVrmPropItems: pickFn(host, "setVrmPropItems"),
    setSelectedVrmPropUid: pickFn(host, "setSelectedVrmPropUid"),
    setWardrobeState: pickFn(host, "setWardrobeState"),
    setCustomColors: pickFn(host, "setCustomColors"),
    setActivePoseId: pickFn(host, "setActivePoseId"),
    setCustomBones: pickFn(host, "setCustomBones"),
    adoptDisplayedPose: pickFn(host, "adoptDisplayedPose"),
    setCustomYOffset: pickFn(host, "setCustomYOffset"),
    setPoseTranslations: pickFn(host, "setPoseTranslations"),
    setFingerEdits: pickFn(host, "setFingerEdits"),
    setActiveExpressionId: pickFn(host, "setActiveExpressionId"),
    setExpressionWeights: pickFn(host, "setExpressionWeights"),
    setBodyRotation: pickFn(host, "setBodyRotation"),
    resettlePhysics: pickFn(host, "resettlePhysics"),
  });
}

export interface StudioVrmPoserImpl {
  commitFullStateRestore: (
    s: FullVrmState,
    vrm: VRM | null,
    options?: { trustPersistentIkPose?: boolean; installingModel?: boolean },
  ) => boolean;
  applyProportionRigState: (
    nextVrm: VRM,
    proportions: AvatarForgeState["proportions"],
    transaction: ReturnType<typeof createStudioVrmProportionPoseTransaction>,
  ) => "unavailable" | "reload-required" | "recovered" | "stale" | "committed";
  rememberCharacterSelection: (modelId: string) => void;
  clearCurrentVrm: () => void;
  installVrm: (nextVrm: VRM, nextModelName: string, nextModelId: string, modelHash?: string) => void;
}

/** 상태와 지연 호출 포트에서 시작해 각 훅이 실제로 등록한 필드만 다음 훅에 넘긴다. */
export type StudioVrmPoserInitialHost = ReturnType<typeof import("./useStudioVrmPoserState").useStudioVrmPoserState>
  & StudioVrmPoserImpl & {
    __impl: Partial<StudioVrmPoserImpl>;
    pngSessionRef: { readonly current: import("./studio-vrm-png-worker-session").StudioVrmPngWorkerSession | null };
    // 이 두 함수는 훅 조립 이후의 이벤트에서만 호출한다.
    loadHandlers?: ReturnType<typeof import("./studio-vrm-poser-utils").createFullStateLoadHandlers>;
    captureFullState?: () => FullVrmState;
  };
export type StudioVrmPoserAfterNotice = ReturnType<typeof import("./useStudioVrmPoserNotice").useStudioVrmPoserNotice>;
export type StudioVrmPoserAfterRuntimeA = ReturnType<typeof import("./useStudioVrmPoserRuntimeA").useStudioVrmPoserRuntimeA>;
export type StudioVrmPoserAfterIk = ReturnType<typeof import("./useStudioVrmPoserIk").useStudioVrmPoserIk>;
export type StudioVrmPoserAfterRuntimeB = ReturnType<typeof import("./useStudioVrmPoserRuntimeB").useStudioVrmPoserRuntimeB>;
export type StudioVrmPoserAfterBroadcast = ReturnType<typeof import("./useStudioVrmPoserBroadcast").useStudioVrmPoserBroadcast>;
export type StudioVrmPoserAfterRuntimeC = ReturnType<typeof import("./useStudioVrmPoserRuntimeC").useStudioVrmPoserRuntimeC>;
export type StudioVrmPoserAfterPoseLibrary = ReturnType<typeof import("./useStudioVrmPoserPoseLibrary").useStudioVrmPoserPoseLibrary>;
export type StudioVrmPoserAfterShare = ReturnType<typeof import("./useStudioVrmPoserShare").useStudioVrmPoserShare>;
export type StudioVrmPoserAfterRuntimeD = ReturnType<typeof import("./useStudioVrmPoserRuntimeD").useStudioVrmPoserRuntimeD>;
export type StudioVrmPoserAfterInstall = ReturnType<typeof import("./useStudioVrmPoserInstall").useStudioVrmPoserInstall>;
export type StudioVrmPoserAfterPoseEdit = ReturnType<typeof import("./useStudioVrmPoserPoseEdit").useStudioVrmPoserPoseEdit>;
export type StudioVrmPoserAfterRuntimeE = ReturnType<typeof import("./useStudioVrmPoserRuntimeE").useStudioVrmPoserRuntimeE>;
export type StudioVrmPoserFullHost = ReturnType<typeof import("./useStudioVrmContextRecovery").useStudioVrmContextRecovery>;
/** 작화 화면에서만 주입되는 프리뷰 및 연결 컷 콜백. */
export type StudioVrmPoserHost = Omit<StudioVrmPoserFullHost, "handleLoadFullLocal"> & {
  handleLoadFullLocal(name: string): boolean | Promise<boolean>;
  thumbnailHair?: AvatarForgeState["hair"];
  onPlaceWithProp?: (entryId: string) => void;
  onLinkedCutPropStatus?: Parameters<typeof import("./StudioVrmWardrobePropsProjection").StudioVrmPropAttachment>[0]["onAttachmentStatus"];
  onLinkedCutWardrobeStatus?: Parameters<typeof import("./StudioVrmWardrobePropsProjection").StudioVrmWardrobeAttachment>[0]["onAttachmentStatus"];
};
