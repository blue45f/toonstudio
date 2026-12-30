import { useThree } from "@react-three/fiber";
import { createStudioActorDrawing, studioActorVisibleDrawing } from "./studio-bg3d-actor-drawing";
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";

import { parseAvatarForgeState } from "../vrm/studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "../vrm/studio-vrm-avatar-forge-face-controller";
import { parseCostumeState } from "../vrm/studio-vrm-costume";
import {
  applyStudioVrmCostumeState,
  isStudioVrmCostumeStateApplied,
  type StudioVrmCostumeMeshEntry,
} from "../vrm/studio-vrm-costume-runtime";
import {
  areStudioVrmLinkedExpressionsApplied,
  needsStudioVrmLinkedForgeCheck,
} from "../vrm/studio-vrm-linked-appearance-check";
import { isStudioVrmLinkedHandProp } from "../vrm/studio-vrm-linked-appearance-projection-plan";
import { createStudioVrmLinkedWornPropCheck } from "../vrm/studio-vrm-linked-appearance-prop-check";
import {
  applyStudioVrmLinkedAppearanceReadinessReceipt,
  type StudioVrmLinkedAppearanceReadinessReceipt,
  type StudioVrmLinkedAppearanceReadinessState,
} from "../vrm/studio-vrm-linked-appearance-readiness";
import { createStudioVrmLinkedAppearanceReadinessPlan } from "../vrm/studio-vrm-linked-appearance-readiness-plan";
import { scaleVrmPropRigMetrics } from "../vrm/studio-vrm-prop-rig";
import {
  WARDROBE_SLOTS,
  mergeWardrobeCostumeVisibility,
  type WardrobeSlot,
  type WardrobeState,
} from "../vrm/studio-vrm-wardrobe";
import { StudioVrmAvatarForge } from "../vrm/StudioVrmAvatarForge";
import { resolveStudioVrmHeldPropContacts } from "../vrm/studio-vrm-held-prop-contacts";
import {
  StudioVrmPropAttachment,
  StudioVrmRuntimeCommit,
  StudioVrmWardrobeAttachment,
  type StudioVrmProjectionAttachmentStatus,
  type StudioVrmWardrobeSurfaceReceipt,
} from "../vrm/StudioVrmWardrobePropsProjection";

import { studioBg3dVrmAssemblyKey } from "./studio-bg3d-vrm-placement";
import { createStageVrmHeldProjection, stageVrmHeldPlacementKey, type StageVrmHeldProjectionInput, type StageVrmHeldProp } from "./studio-stage-vrm-held-prop";
import type {
  StudioBg3dLinkedVrmPreparedState,
  StudioBg3dLinkedVrmRuntimeOwner,
} from "./studio-bg3d-shared-vrm-runtime";
import type { StudioBg3dRuntimeAssetQualityInput } from "./studio-bg3d-runtime-asset-quality";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import type { VRM } from "@pixiv/three-vrm";
import type { Object3D } from "three";

type ProjectionStatus = "loading" | "ready" | "unavailable";

interface AttachmentRegistryEntry {
  readonly id: string;
  readonly status: Exclude<StudioVrmProjectionAttachmentStatus, "detached">;
}

interface AttachmentRegistry {
  readonly wardrobe: Map<string, AttachmentRegistryEntry>;
  readonly props: Map<string, AttachmentRegistryEntry>;
  readonly mounts: Map<string, { follower: Object3D | null; check: (() => boolean) | null }>;
}

interface BaseProjectionState {
  readonly identityKey: string;
  readonly preparedIdentityKey: string | null;
  readonly rigRevision: number | null;
  readonly status: "pending" | "ready" | "unavailable";
}

interface AttachmentFailureSignal {
  readonly identityKey: string;
  readonly code: string;
  readonly detail: string;
}

type MountedAppearance = StudioBg3dLinkedVrmPreparedState & {
  readonly mountId: number;
  readonly drawing: ReturnType<typeof studioActorVisibleDrawing>;
};

let linkedAppearanceGeneration = 0;

function allocateLinkedAppearanceGeneration(): number {
  if (linkedAppearanceGeneration >= Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Linked appearance generation space exhausted.");
  }
  linkedAppearanceGeneration += 1;
  return linkedAppearanceGeneration;
}

function applyProjectionCostume({
  source,
  costumeMeshes,
  wardrobeState,
  includeProjectedWardrobe,
  costumeCheckRef,
}: {
  costumeCheckRef?: RefObject<(() => boolean) | null>;
  source: StudioShared3dCharacterSource;
  costumeMeshes: StudioVrmCostumeMeshEntry[];
  wardrobeState: WardrobeState;
  includeProjectedWardrobe: boolean;
}): boolean {
  try {
    const projection = source.compatibility.appearanceProjection;
    const authoredCostume = parseCostumeState(source.scene.appearance.costume);
    const autoHideOriginal = includeProjectedWardrobe
      && projection.wardrobe.status === "supported"
      ? projection.wardrobe.autoHideOriginal
      : false;
    const effective = mergeWardrobeCostumeVisibility(
      authoredCostume, includeProjectedWardrobe ? wardrobeState : {}, costumeMeshes, autoHideOriginal,
    );
    applyStudioVrmCostumeState(costumeMeshes, effective);
    if (costumeCheckRef) {
      const edited = effective.hidden.length > 0 || Object.keys(effective.recolor).length > 0
        || Object.keys(effective.regions ?? {}).length > 0;
      costumeCheckRef.current = edited ? () => isStudioVrmCostumeStateApplied(costumeMeshes, effective) : null;
    }
    return true;
  } catch {
    return false;
  }
}

function ignoreWardrobeSurfaceReceipt(
  _slot: WardrobeSlot,
  _receipt: StudioVrmWardrobeSurfaceReceipt | null,
) {}

function StudioBg3dSharedVrmReadinessGate({
  vrm,
  source,
  held,
  identityKey,
  preparedIdentityKey,
  rigRevision,
  registry,
  drawingRef,
  baseProjectionRef,
  attachmentFailureRef,
  onAttachmentsReady,
  verifyAppearance,
  onStatus,
}: {
  vrm: VRM;
  source: StudioShared3dCharacterSource;
  held: StageVrmHeldProjectionInput;
  identityKey: string;
  preparedIdentityKey: string;
  rigRevision: number;
  registry: AttachmentRegistry;
  drawingRef: RefObject<ReturnType<typeof createStudioActorDrawing> | null> | null;
  baseProjectionRef: RefObject<BaseProjectionState>;
  attachmentFailureRef: RefObject<AttachmentFailureSignal | null>;
  onAttachmentsReady: () => boolean;
  verifyAppearance: () => boolean;
  onStatus: (status: ProjectionStatus) => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const [artwork] = useState(() => createStageVrmHeldProjection(invalidate));
  const [run] = useState(() => ({
    position: source.stageTransform.position,
    result: createStudioVrmLinkedAppearanceReadinessPlan(
      source.compatibility.appearanceProjection,
      {
        runtimeKey: source.runtimeKey,
        placementHash: source.placementHash,
        generation: allocateLinkedAppearanceGeneration(),
      },
    ),
  }));
  const readinessStateRef = useRef<StudioVrmLinkedAppearanceReadinessState | null>(
    run.result.ok ? run.result.state : null,
  );
  const onStatusRef = useRef(onStatus);
  const activeRef = useRef(false);
  const settledRef = useRef<"ready" | "unavailable" | null>(null);
  const attachmentsActivatedRef = useRef(false);

  useLayoutEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);

  useLayoutEffect(() => {
    activeRef.current = true;
    onStatusRef.current("loading");
    if (!run.result.ok) {
      settledRef.current = "unavailable";
      onStatusRef.current("unavailable");
    } else {
      // 외형을 유지한 이동도 현재 원고의 절대 좌표를 적용한 뒤 두 프레임을 새로 확인한다.
      const [x, y, z] = run.position;
      const { position } = vrm.scene;
      if (position.x !== x || position.y !== y || position.z !== z) {
        position.set(x, y, z);
        vrm.scene.updateMatrixWorld(true);
      }
      invalidate();
    }
    return () => {
      activeRef.current = false;
      artwork.release();
    };
  }, [artwork, invalidate, run, vrm]);

  function finishUnavailable() {
    if (settledRef.current === "unavailable") return;
    settledRef.current = "unavailable";
    artwork.release();
    onStatusRef.current("unavailable");
  }

  function applyReceipt(receipt: StudioVrmLinkedAppearanceReadinessReceipt) {
    const current = readinessStateRef.current;
    if (!current) return null;
    try {
      const transition = applyStudioVrmLinkedAppearanceReadinessReceipt(current, receipt);
      readinessStateRef.current = transition.state;
      if (transition.snapshot.status === "unavailable") finishUnavailable();
      return transition.snapshot;
    } catch {
      finishUnavailable();
      return null;
    }
  }

  function failRuntime(code: string, detail: string) {
    const state = readinessStateRef.current;
    if (!state || settledRef.current === "unavailable") return;
    applyReceipt({
      kind: "failure",
      identity: state.identity,
      code,
      detail,
    });
  }

  function handleCommitFrame(frame: number) {
    if (!activeRef.current || settledRef.current === "unavailable" || !run.result.ok) return;
    const attachmentFailure = attachmentFailureRef.current;
    if (attachmentFailure?.identityKey === identityKey) {
      failRuntime(attachmentFailure.code, attachmentFailure.detail);
      return;
    }
    const baseProjection = baseProjectionRef.current;
    if (
      !baseProjection
      || baseProjection.identityKey !== identityKey
      || baseProjection.preparedIdentityKey !== preparedIdentityKey
      || baseProjection.rigRevision !== rigRevision
    ) return;
    if (baseProjection.status === "unavailable") {
      failRuntime("base-projection-unavailable", "The canonical VRM state could not be applied.");
      return;
    }
    if (baseProjection.status !== "ready") return;

    let current = readinessStateRef.current;
    if (!current) {
      finishUnavailable();
      return;
    }

    for (const expected of current.expectedWardrobe) {
      const received = current.receivedWardrobe.some((entry) => entry.slot === expected.slot);
      const attachment = registry.wardrobe.get(expected.slot);
      if (!attachment || attachment.id !== expected.itemId) {
        if (received || current.commitFrame !== null || settledRef.current === "ready") {
          failRuntime(
            "wardrobe-attachment-detached",
            `Wardrobe slot ${expected.slot} lost item ${expected.itemId} after attachment.`,
          );
        }
        return;
      }
      if (attachment.status === "unavailable") {
        failRuntime(
          "wardrobe-attachment-unavailable",
          `Wardrobe slot ${expected.slot} could not attach item ${expected.itemId}.`,
        );
        return;
      }
      if (received) continue;
      const snapshot = applyReceipt({
        kind: "wardrobe-attached",
        identity: current.identity,
        frame,
        slot: expected.slot,
        itemId: expected.itemId,
      });
      if (!snapshot || snapshot.status === "unavailable") return;
      current = readinessStateRef.current!;
    }

    for (const expected of current.expectedProps) {
      const received = current.receivedProps.some((entry) => entry.uid === expected.uid);
      const attachment = registry.props.get(expected.uid);
      if (!attachment || attachment.id !== expected.propId) {
        if (received || current.commitFrame !== null || settledRef.current === "ready") {
          failRuntime(
            "prop-attachment-detached",
            `Prop ${expected.uid} lost ${expected.propId} after attachment.`,
          );
        }
        return;
      }
      if (attachment.status === "unavailable") {
        failRuntime(
          "prop-attachment-unavailable",
          `Prop ${expected.uid} could not attach ${expected.propId}.`,
        );
        return;
      }
      if (received) continue;
      const snapshot = applyReceipt({
        kind: "prop-attached",
        identity: current.identity,
        frame,
        uid: expected.uid,
        propId: expected.propId,
      });
      if (!snapshot || snapshot.status === "unavailable") return;
      current = readinessStateRef.current!;
    }

    // 최초 적용과 다음 프레임, 준비 완료 뒤에도 같은 배우의 외형이 유지되어야 한다.
    try {
      if (!attachmentsActivatedRef.current) {
        if (!onAttachmentsReady()) {
          failRuntime("appearance-activation-unavailable", "의상과 소품을 적용하지 못했어요.");
          return;
        }
        attachmentsActivatedRef.current = true;
      }
      if (!verifyAppearance()) {
        failRuntime("appearance-activation-unavailable", "원고의 표정이나 외형을 화면과 일치시킬 수 없어요.");
        return;
      }
      // 그림이 준비되는 동안에는 매 프레임 피부를 다시 재거나 손가락을 미리 바꾸지 않는다.
      if (drawingRef) {
        const status = drawingRef.current?.check();
        if (status === "unavailable") {
          failRuntime("drawing-unavailable", "이 배우의 눈 하이라이트, 3D 펜선 또는 헤어를 표시하지 못했어요.");
          return;
        }
        if (status !== "ready") return;
      }
      if (!artwork.check(vrm, source, held, settledRef.current === "ready")) {
        failRuntime("held-artwork-unavailable", "원화 소품을 손에 맞출 수 없어요.");
        return;
      }
    } catch {
      failRuntime("appearance-activation-unavailable", "원고 캐릭터의 적용 상태를 확인하지 못했어요.");
      return;
    }
    if (settledRef.current === "ready") return;

    if (current.commitFrame === null) {
      const snapshot = applyReceipt({
        kind: "runtime-commit",
        identity: current.identity,
        frame,
      });
      if (!snapshot || snapshot.status === "unavailable") return;
      invalidate();
      return;
    }

    if (current.postCommitFrame === null && frame > current.commitFrame) {
      const snapshot = applyReceipt({
        kind: "post-commit",
        identity: current.identity,
        frame,
      });
      if (snapshot?.status === "ready") {
        settledRef.current = "ready";
        artwork.show();
        onStatusRef.current("ready");
      }
    }
  }

  if (!run.result.ok) return null;
  return (
    <StudioVrmRuntimeCommit
      vrm={vrm}
      physicsPreview={false}
      webcamActive={false}
      onCommitFrame={handleCommitFrame}
    />
  );
}

/**
 * 원고의 의상·착용물·손 소품을 같은 준비 세대에서 함께 투영한다.
 * The base VRM remains source-authoritative; procedural attachments are runtime-only children.
 */
export function StudioBg3dSharedVrmAppearanceRuntime({
  vrm,
  source,
  heldProp,
  capturing,
  runtimeOwner,
  costumeMeshes,
  onStatus,
}: {
  vrm: VRM;
  source: StudioShared3dCharacterSource;
  heldProp?: StageVrmHeldProp;
  capturing?: boolean;
  runtimeOwner: StudioBg3dLinkedVrmRuntimeOwner;
  costumeMeshes: StudioVrmCostumeMeshEntry[];
  onStatus: (identityKey: string, status: ProjectionStatus) => void;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const renderer = useThree((state) =>
    ((state as { readonly gl?: StudioBg3dRuntimeAssetQualityInput["renderer"] }).gl ?? null));
  const identityKey = studioBg3dVrmAssemblyKey(source);
  const placementKey = stageVrmHeldPlacementKey(source, heldProp);
  const projection = source.compatibility.appearanceProjection;
  const fullySupported = projection.wardrobe.status !== "unsupported"
    && projection.handProps.status !== "unsupported";
  const registryRef = useRef<AttachmentRegistry>({
    wardrobe: new Map(),
    props: new Map(),
    mounts: new Map(),
  });
  const baseProjectionRef = useRef<BaseProjectionState>({
    identityKey,
    preparedIdentityKey: null,
    rigRevision: null,
    status: "pending",
  });
  const attachmentFailureRef = useRef<AttachmentFailureSignal | null>(null);
  // 같은 모델과 준비 영수증도 화면이 다시 나타나면 의상과 소품을 새로 연결한다.
  const activeMountRef = useRef<MountedAppearance | null>(null);
  const activatedAppearanceRef = useRef<MountedAppearance | null>(null);
  const onStatusRef = useRef(onStatus);
  const sourceRef = useRef({ source, placementKey });
  const [prepared, setPrepared] = useState<MountedAppearance | null>(null);
  const [attachmentsQuarantined, setAttachmentsQuarantined] = useState(false);
  const [faceController] = useState(createStudioVrmAvatarForgeFaceController);
  const forgeCheckRef = useRef<(() => boolean) | null>(null);
  const costumeCheckRef = useRef<(() => boolean) | null>(null);
  const forgeState = useMemo(() => parseAvatarForgeState(source.scene.appearance.avatarForge), [source.scene.appearance.avatarForge]);
  const checkForge = needsStudioVrmLinkedForgeCheck(forgeState);

  function verifyAppearance(): boolean {
    if (projection.handProps.status === "supported") {
      for (const prop of projection.handProps.props) {
        if (!isStudioVrmLinkedHandProp(prop) && registryRef.current.mounts.get(prop.uid)?.check?.() !== true) return false;
      }
    }
    return (!checkForge || forgeCheckRef.current?.() === true)
      && (costumeCheckRef.current?.() ?? true)
      && areStudioVrmLinkedExpressionsApplied(vrm, source.scene.expressions);
  }

  // 머리 본의 배율은 StudioVrmAvatarForge의 레이아웃 정리에서 복원한다.
  // 같은 상태로 효과가 다시 연결될 수 있어 여기서 컨트롤러를 영구 종료하면 안 된다.
  useLayoutEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);

  useLayoutEffect(() => {
    sourceRef.current = { source, placementKey };
  }, [source, placementKey]);

  useLayoutEffect(() => {
    const { source: preparedSource, placementKey: preparedKey } = sourceRef.current;
    // 준비되지 않은 기본 자세나 이전 세대의 캐릭터를 화면에 내보내지 않는다.
    vrm.scene.visible = false;
    activeMountRef.current = null;
    activatedAppearanceRef.current = null;
    attachmentFailureRef.current = null;
    registryRef.current = { wardrobe: new Map(), props: new Map(), mounts: new Map() };
    baseProjectionRef.current = {
      identityKey,
      preparedIdentityKey: null,
      rigRevision: null,
      status: "pending",
    };
    setPrepared(null);
    setAttachmentsQuarantined(false);
    const report = (status: ProjectionStatus) => onStatusRef.current(preparedKey, status);
    report("loading");
    try {
      if (runtimeOwner.vrm !== vrm) throw new Error("stale-vrm-runtime-owner");
      const result = runtimeOwner.prepare(preparedSource, identityKey, {
        projectHandProps: fullySupported,
        ...(renderer ? { renderer } : {}),
      });
      if (!result.ok) {
        baseProjectionRef.current = {
          identityKey,
          preparedIdentityKey: null,
          rigRevision: null,
          status: "unavailable",
        };
        report("unavailable");
        invalidate();
        return;
      }
      if (
        result.prepared.identityKey !== identityKey
        || result.prepared.preparedIdentityKey.length === 0
        || !Number.isSafeInteger(result.prepared.rigRevision)
        || result.prepared.rigRevision < 1
        || result.prepared.receipt.applyGeneration !== result.prepared.rigRevision
        || result.prepared.receipt.modelGeneration !== runtimeOwner.modelGeneration
      ) {
        baseProjectionRef.current = {
          identityKey,
          preparedIdentityKey: null,
          rigRevision: null,
          status: "unavailable",
        };
        report("unavailable");
        invalidate();
        return;
      }

      if (!applyProjectionCostume({
        source: preparedSource,
        costumeMeshes,
        wardrobeState: result.prepared.wardrobe.state,
        includeProjectedWardrobe: false,
      })) {
        baseProjectionRef.current = {
          identityKey,
          preparedIdentityKey: null,
          rigRevision: null,
          status: "unavailable",
        };
        report("unavailable");
        invalidate();
        return;
      }
      const mounted = {
        ...result.prepared, mountId: allocateLinkedAppearanceGeneration(),
        drawing: studioActorVisibleDrawing(preparedSource.scene.characterDrawing),
      };
      activeMountRef.current = mounted;
      baseProjectionRef.current = {
        identityKey,
        preparedIdentityKey: result.prepared.preparedIdentityKey,
        rigRevision: result.prepared.rigRevision,
        status: "ready",
      };
      setPrepared(mounted);
    } catch {
      baseProjectionRef.current = {
        identityKey,
        preparedIdentityKey: null,
        rigRevision: null,
        status: "unavailable",
      };
      report("unavailable");
    }
    invalidate();
  }, [
    costumeMeshes,
    fullySupported,
    identityKey,
    invalidate,
    renderer,
    runtimeOwner,
    vrm,
  ]);

  const preparedForIdentity = prepared?.identityKey === identityKey
    && activeMountRef.current === prepared
    ? prepared
    : null;
  const webgpu = useThree(state => state.gl && "isWebGPURenderer" in state.gl && state.gl.isWebGPURenderer === true);
  const drawing = preparedForIdentity?.drawing;
  const drawingRef = useRef<ReturnType<typeof createStudioActorDrawing> | null>(null);
  useLayoutEffect(() => {
    if (!drawing) return;
    const owned = createStudioActorDrawing(vrm, drawing, webgpu, invalidate);
    drawingRef.current = owned;
    return () => {
      owned.dispose();
      drawingRef.current = null;
    };
  }, [vrm, drawing, webgpu, invalidate, preparedForIdentity]);
  const fitReport = preparedForIdentity?.wardrobe.fit;
  const basePropMetrics = preparedForIdentity?.propRigMetrics;
  const bodyScale = source.scene.appearance.bodyScale;
  const effectivePropRigMetrics = useMemo(() => basePropMetrics
    ? scaleVrmPropRigMetrics(basePropMetrics, bodyScale)
    : null, [basePropMetrics, bodyScale]);
  const attachedProps = useMemo(() => {
    if (!effectivePropRigMetrics || projection.handProps.status !== "supported") return [];
    const { props } = projection.handProps;
    const hands = props.filter(isStudioVrmLinkedHandProp).map(prop => prop.instance);
    if (!hands.length) return props.map(prop => prop.instance);
    const held = resolveStudioVrmHeldPropContacts(hands, effectivePropRigMetrics);
    if (hands.length === props.length) return held;
    const contacts = new Map(held.map(item => [item.uid, item]));
    return props.map(prop => contacts.get(prop.uid) ?? prop.instance);
  }, [effectivePropRigMetrics, projection.handProps]);

  const handleProjectionMount = useCallback((uid: string, object: Object3D, follower: Object3D | null) => {
    if (!preparedForIdentity || activeMountRef.current !== preparedForIdentity || !effectivePropRigMetrics) return;
    const branch = sourceRef.current.source.compatibility.appearanceProjection.handProps;
    const prop = branch.status === "supported" && branch.props.find(candidate => candidate.uid === uid);
    if (!prop) return;
    // 스마트 부착물은 VRM의 형제이므로 모델을 숨길 때 별도로 함께 가린다.
    if (follower) follower.visible = vrm.scene.visible;
    const mounts = registryRef.current.mounts;
    let check: (() => boolean) | null = null;
    if (!isStudioVrmLinkedHandProp(prop)) {
      try {
        check = createStudioVrmLinkedWornPropCheck({
          vrm, instance: prop.instance, object, follower, metrics: effectivePropRigMetrics,
        });
      } catch {
        // 잘못된 메시도 같은 준비 실패 경로로 보내고 재질·에셋 임대 정리를 보장한다.
        check = () => false;
      }
    }
    const mount = { follower, check };
    mounts.set(uid, mount);
    invalidate();
    return () => {
      if (mounts.get(uid) !== mount) return;
      mounts.delete(uid);
      if (follower) follower.visible = false;
    };
  }, [effectivePropRigMetrics, invalidate, preparedForIdentity, vrm]);

  function handleAttachmentsReady(): boolean {
    if (!preparedForIdentity || activeMountRef.current !== preparedForIdentity) return false;
    if (activatedAppearanceRef.current === preparedForIdentity) return true;
    if (preparedForIdentity.settleHair?.() === false) return false;
    if (!applyProjectionCostume({
      source,
      costumeMeshes,
      wardrobeState: preparedForIdentity.wardrobe.state,
      includeProjectedWardrobe: true,
      costumeCheckRef,
    })) return false;
    activatedAppearanceRef.current = preparedForIdentity;
    invalidate();
    return true;
  }

  function handleProjectionStatus(status: ProjectionStatus) {
    if (!preparedForIdentity || activeMountRef.current !== preparedForIdentity) return;
    vrm.scene.visible = status === "ready";
    for (const { follower } of registryRef.current.mounts.values()) {
      if (follower) follower.visible = vrm.scene.visible;
    }
    if (status === "loading" || status === "unavailable") {
      if (
        activatedAppearanceRef.current !== preparedForIdentity
        || status === "unavailable"
      ) {
        activatedAppearanceRef.current = null;
        applyProjectionCostume({
          source,
          costumeMeshes,
          wardrobeState: {},
          includeProjectedWardrobe: false,
        });
      }
      if (status === "unavailable") {
        // 뒤늦게 도착한 준비 신호가 실패한 장착물과 의상을 다시 노출하지 않게 한다.
        setAttachmentsQuarantined(true);
      }
    }
    onStatus(placementKey, status);
  }

  const handlePropAttachmentStatus = useCallback((
    uid: string,
    propId: string,
    status: StudioVrmProjectionAttachmentStatus,
  ) => {
    if (!preparedForIdentity || activeMountRef.current !== preparedForIdentity) return;
    const registry = registryRef.current.props;
    if (status === "detached") {
      if (registry.get(uid)?.id === propId) registry.delete(uid);
    } else {
      registry.set(uid, { id: propId, status });
    }
    if (status === "unavailable") {
      attachmentFailureRef.current = {
        identityKey,
        code: "prop-attachment-unavailable",
        detail: `Prop ${uid} could not keep ${propId} attached.`,
      };
    }
    invalidate();
  }, [identityKey, invalidate, preparedForIdentity]);

  const handleWardrobeAttachmentStatus = useCallback((
    slot: WardrobeSlot,
    itemId: string,
    status: StudioVrmProjectionAttachmentStatus,
  ) => {
    if (!preparedForIdentity || activeMountRef.current !== preparedForIdentity) return;
    const registry = registryRef.current.wardrobe;
    if (status === "detached") {
      if (registry.get(slot)?.id === itemId) registry.delete(slot);
    } else {
      registry.set(slot, { id: itemId, status });
    }
    if (status === "unavailable") {
      attachmentFailureRef.current = {
        identityKey,
        code: "wardrobe-attachment-unavailable",
        detail: `Wardrobe slot ${slot} could not keep item ${itemId} attached.`,
      };
    }
    invalidate();
  }, [identityKey, invalidate, preparedForIdentity]);

  return (
    <Fragment key={preparedForIdentity?.mountId}>
      {preparedForIdentity
        && effectivePropRigMetrics
        && fullySupported
        && !attachmentsQuarantined
        && projection.handProps.status === "supported"
        ? attachedProps.map((instance) => (
            <StudioVrmPropAttachment
              key={`${preparedForIdentity.preparedIdentityKey}:${instance.uid}`}
              vrm={vrm}
              instance={instance}
              metrics={effectivePropRigMetrics}
              rigRevision={preparedForIdentity.rigRevision}
              renderer={renderer}
              onAttachmentStatus={handlePropAttachmentStatus}
              onProjectionMount={handleProjectionMount}
            />
          ))
        : null}
      {preparedForIdentity
        && fitReport
        && fullySupported
        && !attachmentsQuarantined
        && projection.wardrobe.status === "supported"
        ? WARDROBE_SLOTS.map((slot) => {
            const equip = preparedForIdentity.wardrobe.state[slot];
            const slotFit = fitReport.slots[slot];
            return equip ? (
              <StudioVrmWardrobeAttachment
                key={`${preparedForIdentity.preparedIdentityKey}:${slot}`}
                vrm={vrm}
                slot={slot}
                equip={equip}
                metrics={preparedForIdentity.wardrobe.slotMetrics[slot]}
                effectiveFit={slotFit?.effectiveFit ?? equip.fit}
                outfit={fitReport.slots}
                rigRevision={preparedForIdentity.rigRevision}
                onSurfaceReceipt={ignoreWardrobeSurfaceReceipt}
                onAttachmentStatus={handleWardrobeAttachmentStatus}
              />
            ) : null;
          })
        : null}
      {preparedForIdentity ? (
        <StudioVrmAvatarForge
          vrm={vrm}
          state={forgeState}
          rigRevision={preparedForIdentity.rigRevision}
          faceController={faceController}
          projectionCheckRef={checkForge ? forgeCheckRef : undefined}
        />
      ) : null}
      {preparedForIdentity ? (
        <StudioBg3dSharedVrmReadinessGate
          key={placementKey}
          vrm={vrm}
          source={source}
          held={{ heldProp, capturing, metrics: effectivePropRigMetrics, renderer }}
          identityKey={identityKey}
          preparedIdentityKey={preparedForIdentity.preparedIdentityKey}
          rigRevision={preparedForIdentity.rigRevision}
          registry={registryRef.current}
          drawingRef={drawing ? drawingRef : null}
          baseProjectionRef={baseProjectionRef}
          attachmentFailureRef={attachmentFailureRef}
          onAttachmentsReady={handleAttachmentsReady}
          verifyAppearance={verifyAppearance}
          onStatus={handleProjectionStatus}
        />
      ) : null}
    </Fragment>
  );
}
