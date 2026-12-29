/* eslint-disable react-refresh/only-export-components -- The tested Three.js runtime is owned by this R3F leaf. */

import { createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { recomputeAreaWeightedNormalsInto } from "../mesh-topology/editable-mesh-fast-normals";
import { markStudioVrmShadowMapDirty } from "./studio-vrm-shadow-dirty";
import { sampleStudioVrmBodyMtoonProfile, syncStudioVrmCustomPartToActiveVrm } from "./studio-vrm-custom-part-material";
import {
  createStudioVrmXpbdSkirtSolveCadence, planStudioVrmXpbdSkirtDeviceTier, readStudioVrmXpbdSkirtDeviceSignals,
  type StudioVrmXpbdSkirtDevicePlan, type StudioVrmXpbdSkirtSolveCadence,
} from "./studio-vrm-xpbd-skirt-device";
import {
  createStudioVrmXpbdSkirtSurface,
  type StudioVrmXpbdSkirtSurface, type StudioVrmXpbdSkirtSurfaceReceipt,
} from "./studio-vrm-xpbd-skirt-surface";
import {
  createStudioVrmSkirtBodyProfileHashScratch,
  measureStudioVrmSkirtBodyProfile,
  readStudioVrmSkirtBodyProfileHash,
  type StudioVrmSkirtBodyProfile,
} from "./studio-vrm-skirt-body-profile";
import {
  createStudioVrmXpbdSkirtRigScratch,
  deriveStudioVrmXpbdSkirtMetrics,
  formatSkirtPoseSignature,
  sampleCanonicalSkirtRestRig,
  sampleSkirtRigFrame as sampleRig,
  sampleSkirtRigIntoScratch,
  syncQuantizedSkirtRigScratch,
  type SampledSkirtRig,
  type SkirtRigBoneNodes as SkirtRigNodes,
} from "./studio-vrm-xpbd-skirt-rig-sampler";
import { sanitizeWardrobeMetrics, type WardrobeEquip, type WardrobeMetrics, type WardrobeSlot } from "./studio-vrm-wardrobe";
import {
  createStudioVrmXpbdSkirtTopology,
  solveStudioVrmXpbdSkirtPose,
  type StudioVrmXpbdSkirtBodyProxies,
  type StudioVrmXpbdSkirtCapsuleProxy,
  type StudioVrmXpbdSkirtKind,
  type StudioVrmXpbdSkirtSolveReceipt,
  type StudioVrmXpbdSkirtTopology,
  type StudioVrmXpbdSkirtVec3,
} from "./studio-vrm-xpbd-skirt";

import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

export { deriveStudioVrmXpbdSkirtMetrics };

/** Runs after normalized pose/prop IK/VRM raw-bone commit and before R3F's automatic render. */
export const VRM_FRAME_XPBD_SKIRT_PRIORITY = -0.5;

export type StudioVrmXpbdSkirtAttachmentUnavailableCode =
  | "disposed"
  | "invalid-generation"
  | "missing-bone"
  | "invalid-rig-frame"
  | "stale-topology-generation"
  | "stale-pose-generation"
  | "topology-unavailable"
  | "solver-unavailable"
  | "geometry-unavailable";

export interface StudioVrmXpbdSkirtAttachmentUnavailable {
  readonly ok: false;
  readonly status: "unavailable";
  readonly code: StudioVrmXpbdSkirtAttachmentUnavailableCode;
  readonly detail: string;
}

export interface StudioVrmXpbdSkirtAttachmentFrameReceipt {
  readonly ok: true;
  readonly status: "ready";
  readonly topologyGeneration: number;
  readonly poseGeneration: number;
  readonly surface: StudioVrmXpbdSkirtSurfaceReceipt;
  readonly solve: StudioVrmXpbdSkirtSolveReceipt;
}

export type StudioVrmXpbdSkirtAttachmentFrameResult =
  | StudioVrmXpbdSkirtAttachmentFrameReceipt
  | StudioVrmXpbdSkirtAttachmentUnavailable;

/** Synchronous capture fence: solves the latest raw-bone pose into the mounted viewport mesh. */
export type StudioVrmXpbdSkirtCaptureSync = () => StudioVrmXpbdSkirtAttachmentFrameResult;

export interface StudioVrmXpbdSkirtAttachmentRuntime {
  readonly bodyProfile: StudioVrmSkirtBodyProfile;
  readonly topologyGeneration: number;
  readonly topology: StudioVrmXpbdSkirtTopology;
  readonly surface: StudioVrmXpbdSkirtSurface;
  readonly devicePlan: StudioVrmXpbdSkirtDevicePlan;
  readonly lastPoseGeneration: number;
  readonly solveCount: number;
  readonly readPoseSignature: () => string | null;
  readonly step: (
    expectedTopologyGeneration: number,
    poseGeneration: number,
  ) => StudioVrmXpbdSkirtAttachmentFrameResult;
  readonly retain: () => boolean;
  readonly release: () => void;
}

export type StudioVrmXpbdSkirtAttachmentRuntimeResult =
  | { readonly ok: true; readonly runtime: StudioVrmXpbdSkirtAttachmentRuntime }
  | StudioVrmXpbdSkirtAttachmentUnavailable;

interface StudioVrmXpbdSkirtRuntimeBinding {
  readonly vrm: VRM;
  readonly kind: StudioVrmXpbdSkirtKind;
  readonly metrics: WardrobeMetrics;
  readonly effectiveFit: number;
  readonly topologyGeneration: number;
  readonly devicePlan: StudioVrmXpbdSkirtDevicePlan;
  readonly result: StudioVrmXpbdSkirtAttachmentRuntimeResult;
  readonly releaseOwnerLease: () => void;
}

function unavailable(
  code: StudioVrmXpbdSkirtAttachmentUnavailableCode,
  detail: string,
): StudioVrmXpbdSkirtAttachmentUnavailable {
  return Object.freeze({ ok: false, status: "unavailable", code, detail });
}

function readSelectedRuntimePoseSignature(
  runtime: StudioVrmXpbdSkirtAttachmentRuntime,
): string | null {
  try {
    return runtime.readPoseSignature();
  } catch {
    return null;
  }
}

function stepSelectedRuntime(
  runtime: StudioVrmXpbdSkirtAttachmentRuntime,
  topologyGeneration: number,
  poseGeneration: number,
): StudioVrmXpbdSkirtAttachmentFrameResult {
  try {
    return runtime.step(topologyGeneration, poseGeneration);
  } catch {
    return unavailable(
      "solver-unavailable",
      "The selected XPBD skirt runtime failed while solving the current attachment epoch.",
    );
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function resolveRigNodes(
  vrm: VRM,
  kind: StudioVrmXpbdSkirtKind,
): { readonly ok: true; readonly nodes: SkirtRigNodes } | StudioVrmXpbdSkirtAttachmentUnavailable {
  const humanoid = vrm.humanoid;
  if (!humanoid) return unavailable("missing-bone", "The VRM has no humanoid rig.");
  const node = (name: VRMHumanBoneName) => humanoid.getRawBoneNode(name);
  const required = {
    hips: node("hips"),
    spine: node("spine"),
    leftUpperLeg: node("leftUpperLeg"),
    rightUpperLeg: node("rightUpperLeg"),
    leftLowerLeg: node("leftLowerLeg"),
    rightLowerLeg: node("rightLowerLeg"),
  };
  for (const [name, value] of Object.entries(required)) {
    if (!value) return unavailable("missing-bone", `The XPBD skirt requires ${name}.`);
  }
  const leftFoot = node("leftFoot");
  const rightFoot = node("rightFoot");
  if (kind === "longskirt" && (!leftFoot || !rightFoot)) {
    return unavailable("missing-bone", "The long XPBD skirt requires both foot bones.");
  }
  return {
    ok: true,
    nodes: {
      hips: required.hips!,
      spine: required.spine!,
      leftUpperLeg: required.leftUpperLeg!,
      rightUpperLeg: required.rightUpperLeg!,
      leftLowerLeg: required.leftLowerLeg!,
      rightLowerLeg: required.rightLowerLeg!,
      leftFoot,
      rightFoot,
    },
  };
}

function capsule(
  restHead: StudioVrmXpbdSkirtVec3,
  restTail: StudioVrmXpbdSkirtVec3,
  currentHead: StudioVrmXpbdSkirtVec3,
  currentTail: StudioVrmXpbdSkirtVec3,
  radius: number,
): StudioVrmXpbdSkirtCapsuleProxy {
  return {
    restHead,
    restTail,
    currentHead,
    currentTail,
    radius: clamp(radius, 0.004, 0.5),
    friction: 0.42,
  };
}

function bodyProxies(
  kind: StudioVrmXpbdSkirtKind,
  rest: SampledSkirtRig,
  current: SampledSkirtRig,
  metrics: WardrobeMetrics,
  profile?: StudioVrmSkirtBodyProfile,
): StudioVrmXpbdSkirtBodyProxies | null {
  const thighRadius = Math.max(metrics.hipW * 0.28, (
    metrics.upperLeg.left.len + metrics.upperLeg.right.len
  ) * 0.065);
  const calfRadius = Math.max(metrics.hipW * 0.22, (
    metrics.lowerLeg.left.len + metrics.lowerLeg.right.len
  ) * 0.05);
  const result: StudioVrmXpbdSkirtBodyProxies = {
    hips: capsule(
      rest.points.rightUpperLeg,
      rest.points.leftUpperLeg,
      current.points.rightUpperLeg,
      current.points.leftUpperLeg,
      profile?.capsules.hips?.radius ?? Math.max(metrics.hipW * 0.38, metrics.shoulderW * 0.2),
    ),
    leftThigh: capsule(
      rest.points.leftUpperLeg,
      rest.points.leftLowerLeg,
      current.points.leftUpperLeg,
      current.points.leftLowerLeg,
      profile?.capsules.leftThigh?.radius ?? thighRadius,
    ),
    rightThigh: capsule(
      rest.points.rightUpperLeg,
      rest.points.rightLowerLeg,
      current.points.rightUpperLeg,
      current.points.rightLowerLeg,
      profile?.capsules.rightThigh?.radius ?? thighRadius,
    ),
  };
  if (kind === "longskirt") {
    if (
      !rest.points.leftFoot || !rest.points.rightFoot
      || !current.points.leftFoot || !current.points.rightFoot
    ) return null;
    return {
      ...result,
      leftCalf: capsule(
        rest.points.leftLowerLeg,
        rest.points.leftFoot,
        current.points.leftLowerLeg,
        current.points.leftFoot,
        profile?.capsules.leftCalf?.radius ?? calfRadius,
      ),
      rightCalf: capsule(
        rest.points.rightLowerLeg,
        rest.points.rightFoot,
        current.points.rightLowerLeg,
        current.points.rightFoot,
        profile?.capsules.rightCalf?.radius ?? calfRadius,
      ),
    };
  }
  return result;
}

export function createStudioVrmXpbdSkirtAttachmentRuntime({
  vrm,
  kind,
  metrics: rawMetrics,
  effectiveFit,
  topologyGeneration,
  devicePlan,
  color,
  fabricId,
}: {
  readonly vrm: VRM;
  readonly kind: StudioVrmXpbdSkirtKind;
  readonly metrics: WardrobeMetrics;
  readonly effectiveFit: number;
  readonly topologyGeneration: number;
  readonly devicePlan: StudioVrmXpbdSkirtDevicePlan;
  readonly color: string;
  readonly fabricId: WardrobeEquip["fabricId"];
}): StudioVrmXpbdSkirtAttachmentRuntimeResult {
  if (!Number.isSafeInteger(topologyGeneration) || topologyGeneration < 0) {
    return unavailable("invalid-generation", "Topology generation must be a non-negative safe integer.");
  }
  const resolvedNodes = resolveRigNodes(vrm, kind);
  if (!resolvedNodes.ok) return resolvedNodes;
  const metrics = sanitizeWardrobeMetrics(rawMetrics);
  const restRig = sampleCanonicalSkirtRestRig(vrm, resolvedNodes.nodes, metrics);
  if (!restRig) return unavailable("invalid-rig-frame", "The skirt rig frame is non-finite or degenerate.");
  const restBody = bodyProxies(kind, restRig, restRig, metrics);
  if (!restBody) return unavailable("missing-bone", "The skirt body proxy endpoints are unavailable.");
  const bodyBones = {
    hips: resolvedNodes.nodes.hips,
    leftThigh: resolvedNodes.nodes.leftUpperLeg,
    rightThigh: resolvedNodes.nodes.rightUpperLeg,
    leftCalf: resolvedNodes.nodes.leftLowerLeg,
    rightCalf: resolvedNodes.nodes.rightLowerLeg,
  };
  const measurementBones = Object.keys(restBody).map((id) => bodyBones[id as keyof typeof bodyBones]);
  const measureBody = (proxies: StudioVrmXpbdSkirtBodyProxies) => measureStudioVrmSkirtBodyProfile(
    vrm.scene, Object.entries(proxies).map(([id, proxy]) => ({
      id,
      bone: bodyBones[id as keyof typeof bodyBones],
      head: proxy.currentHead,
      tail: proxy.currentTail,
      fallbackRadius: proxy.radius,
    })),
  );
  const initialRig = sampleRig(vrm.scene, resolvedNodes.nodes, metrics);
  const initialBody = initialRig && bodyProxies(kind, initialRig, initialRig, metrics);
  if (!initialBody) return unavailable("invalid-rig-frame", "The current body measurement frame is unavailable.");
  let bodyProfile = measureBody(initialBody);
  const rigScratch = createStudioVrmXpbdSkirtRigScratch();
  const bodyHashScratch = createStudioVrmSkirtBodyProfileHashScratch();
  readStudioVrmSkirtBodyProfileHash(vrm.scene, measurementBones, bodyHashScratch);
  let solvedBodyHashLo = bodyHashScratch.hashLo;
  let solvedBodyHashHi = bodyHashScratch.hashHi;
  let hasCachedSignature = false;
  let cachedRigCount = 0;
  let cachedBodyHashLo = 0;
  let cachedBodyHashHi = 0;
  let cachedPoseSignature = "";
  const fit = clamp(Number.isFinite(effectiveFit) ? effectiveFit : 1, 0.75, 1.35);
  const createTopology = (profile: StudioVrmSkirtBodyProfile) => createStudioVrmXpbdSkirtTopology({
    kind,
    metrics: deriveStudioVrmXpbdSkirtMetrics(metrics),
    restWaist: restRig.waist,
    restBody: bodyProxies(kind, restRig, restRig, metrics, profile)!,
    fit,
    segmentCount: devicePlan.segmentCount,
    ringCount: kind === "pleated" ? devicePlan.pleatedRingCount : devicePlan.longSkirtRingCount,
    solverIterations: devicePlan.solverIterations,
    topologyEpoch: topologyGeneration + 1,
  });
  const topologyResult = createTopology(bodyProfile);
  if (!topologyResult.ok) {
    return unavailable(
      "topology-unavailable",
      `XPBD skirt topology is unavailable (${topologyResult.code}): ${topologyResult.detail}`,
    );
  }
  let topology = topologyResult.topology;
  const mtoonProfile = sampleStudioVrmBodyMtoonProfile(vrm);
  const surface = createStudioVrmXpbdSkirtSurface(topology, color, fabricId, devicePlan, mtoonProfile);
  syncStudioVrmCustomPartToActiveVrm(surface.mesh, vrm);
  let lastPoseGeneration = -1;
  let solveCount = 0;
  const runtime: StudioVrmXpbdSkirtAttachmentRuntime = {
    get bodyProfile() {
      return bodyProfile;
    },
    topologyGeneration,
    get topology() { return topology; },
    surface,
    devicePlan,
    get lastPoseGeneration() {
      return lastPoseGeneration;
    },
    get solveCount() {
      return solveCount;
    },
    readPoseSignature() {
      const valueCount = sampleSkirtRigIntoScratch(vrm.scene, resolvedNodes.nodes, metrics, rigScratch);
      if (valueCount === 0) return null;
      readStudioVrmSkirtBodyProfileHash(vrm.scene, measurementBones, bodyHashScratch);
      const rigUnchanged = syncQuantizedSkirtRigScratch(
        rigScratch.values,
        valueCount,
        rigScratch.quantized,
        hasCachedSignature && valueCount === cachedRigCount,
      );
      if (
        rigUnchanged
        && bodyHashScratch.hashLo === cachedBodyHashLo
        && bodyHashScratch.hashHi === cachedBodyHashHi
      ) {
        return cachedPoseSignature;
      }
      hasCachedSignature = true;
      cachedRigCount = valueCount;
      cachedBodyHashLo = bodyHashScratch.hashLo;
      cachedBodyHashHi = bodyHashScratch.hashHi;
      cachedPoseSignature = formatSkirtPoseSignature(
        rigScratch.quantized,
        valueCount,
        cachedBodyHashLo,
        cachedBodyHashHi,
      );
      return cachedPoseSignature;
    },
    step(expectedTopologyGeneration, poseGeneration) {
      if (surface.disposed) return unavailable("disposed", "The XPBD skirt surface was disposed.");
      if (expectedTopologyGeneration !== topologyGeneration) {
        return unavailable(
          "stale-topology-generation",
          `Expected topology generation ${topologyGeneration}, received ${expectedTopologyGeneration}.`,
        );
      }
      if (
        !Number.isSafeInteger(poseGeneration)
        || poseGeneration < 0
        || poseGeneration <= lastPoseGeneration
      ) {
        return unavailable(
          "stale-pose-generation",
          `Pose generation ${poseGeneration} does not follow ${lastPoseGeneration}.`,
        );
      }
      const currentRig = sampleRig(vrm.scene, resolvedNodes.nodes, metrics);
      if (!currentRig) return unavailable("invalid-rig-frame", "The current skirt rig frame is unavailable.");
      readStudioVrmSkirtBodyProfileHash(vrm.scene, measurementBones, bodyHashScratch);
      const currentBodyHashLo = bodyHashScratch.hashLo;
      const currentBodyHashHi = bodyHashScratch.hashHi;
      let nextProfile = bodyProfile;
      let nextTopology = topology;
      if (currentBodyHashLo !== solvedBodyHashLo || currentBodyHashHi !== solvedBodyHashHi) {
        const currentBody = bodyProxies(kind, currentRig, currentRig, metrics);
        if (!currentBody) return unavailable("missing-bone", "The current body surface endpoints are unavailable.");
        nextProfile = measureBody(currentBody);
        const rebuilt = createTopology(nextProfile);
        if (!rebuilt.ok) return unavailable("topology-unavailable", `The changed body cannot fit the skirt: ${rebuilt.detail}`);
        nextTopology = rebuilt.topology;
      }
      const body = bodyProxies(kind, restRig, currentRig, metrics, nextProfile);
      if (!body) return unavailable("missing-bone", "The current long-skirt calf proxies are unavailable.");
      const solved = solveStudioVrmXpbdSkirtPose(nextTopology, {
        expectedPoseGeneration: poseGeneration,
        poseGeneration,
        expectedTopologySha256: nextTopology.topologySha256,
        currentWaist: currentRig.waist,
        body,
        restToPoseSteps: kind === "pleated"
          ? devicePlan.pleatedRestToPoseSteps
          : devicePlan.longSkirtRestToPoseSteps,
        solverIterations: devicePlan.solverIterations,
      });
      if (!solved.ok) {
        return unavailable(
          "solver-unavailable",
          `XPBD skirt solve is unavailable (${solved.code}): ${solved.detail}`,
        );
      }
      const position = surface.geometry.getAttribute("position");
      if (
        !(position.array instanceof Float32Array)
        || position.array.length !== solved.mesh.positions.length
      ) {
        return unavailable("geometry-unavailable", "The skirt GPU position buffer no longer matches its topology.");
      }
      // A shape edit changes rest constraints and pins atomically with a successful solve.
      // Pose-only edits preserve the same topology, GPU arrays and fixed waistband shape.
      topology = nextTopology;
      bodyProfile = nextProfile;
      solvedBodyHashLo = currentBodyHashLo;
      solvedBodyHashHi = currentBodyHashHi;
      surface.updateTopologyReceipt(topology);
      position.array.set(solved.mesh.positions);
      position.needsUpdate = true;
      const normalAttr = surface.geometry.getAttribute("normal");
      const indexArr = surface.geometry.getIndex()?.array;
      if (
        !(normalAttr?.array instanceof Float32Array)
        || !(indexArr instanceof Uint32Array || indexArr instanceof Uint16Array)
        || !recomputeAreaWeightedNormalsInto(position.array, indexArr, normalAttr.array)
      ) {
        surface.geometry.computeVertexNormals();
      }
      surface.geometry.getAttribute("normal").needsUpdate = true;
      surface.mesh.userData.studioVrmXpbdSkirtSolveReceipt = solved.mesh.receipt;
      lastPoseGeneration = poseGeneration;
      solveCount += 1;
      return Object.freeze({
        ok: true,
        status: "ready",
        topologyGeneration,
        poseGeneration,
        surface: surface.receipt,
        solve: solved.mesh.receipt,
      });
    },
    retain: surface.retain,
    release: surface.release,
  };
  return Object.freeze({ ok: true, runtime });
}

export function StudioVrmXpbdSkirtAttachment({
  vrm,
  slot,
  equip,
  metrics,
  effectiveFit,
  topologyGeneration = 0,
  capturePaused = false,
  onSurfaceReceipt,
  onAttachmentStatus,
  onCaptureSyncChange,
}: {
  readonly vrm: VRM;
  readonly slot: WardrobeSlot;
  readonly equip: WardrobeEquip;
  readonly metrics: WardrobeMetrics;
  readonly effectiveFit: number;
  readonly topologyGeneration?: number;
  readonly capturePaused?: boolean;
  readonly onSurfaceReceipt: (
    slot: WardrobeSlot,
    receipt: StudioVrmXpbdSkirtSurfaceReceipt | null,
  ) => void;
  readonly onAttachmentStatus?: (
    slot: WardrobeSlot,
    itemId: string,
    status: "ready" | "unavailable" | "detached",
  ) => void;
  readonly onCaptureSyncChange?: (
    slot: WardrobeSlot,
    sync: StudioVrmXpbdSkirtCaptureSync,
    active: boolean,
  ) => void;
}) {
  const invalidate = useThree(state => state.invalidate);
  const kind = equip.itemId as StudioVrmXpbdSkirtKind;
  const [devicePlan] = useState(() => planStudioVrmXpbdSkirtDeviceTier(
    readStudioVrmXpbdSkirtDeviceSignals(),
  ));
  const [runtimeBinding, setRuntimeBinding] = useState<StudioVrmXpbdSkirtRuntimeBinding | null>(null);
  const activeRuntimeBinding = runtimeBinding
    && runtimeBinding.vrm === vrm
    && runtimeBinding.kind === kind
    && runtimeBinding.metrics === metrics
    && runtimeBinding.effectiveFit === effectiveFit
    && runtimeBinding.topologyGeneration === topologyGeneration
    && runtimeBinding.devicePlan === devicePlan
    ? runtimeBinding
    : null;
  const runtimeResult = activeRuntimeBinding?.result ?? null;
  const runtime = runtimeResult?.ok ? runtimeResult.runtime : null;
  const [failedRuntime, setFailedRuntime] = useState<StudioVrmXpbdSkirtAttachmentRuntime | null>(null);
  const runtimePending = activeRuntimeBinding === null;
  const runtimeUnavailable = runtimeResult !== null && (!runtime || failedRuntime === runtime);

  useLayoutEffect(() => {
    let created: StudioVrmXpbdSkirtAttachmentRuntimeResult;
    try {
      created = createStudioVrmXpbdSkirtAttachmentRuntime({
        vrm,
        kind,
        metrics,
        effectiveFit,
        topologyGeneration,
        devicePlan,
        // Material-only authored changes are applied in the layout effect below and must not rebuild
        // topology/rest ownership.
        color: "#ffffff",
        fabricId: "cotton",
      });
    } catch {
      created = unavailable(
        "topology-unavailable",
        "The selected XPBD skirt runtime could not be constructed.",
      );
    }
    // GPU resources are created only after commit. An abandoned concurrent render therefore owns
    // nothing, while StrictMode cleanup/setup retains and releases each committed runtime exactly
    // once. Publishing the binding happens only after the runtime lease is held.
    if (created.ok && !created.runtime.retain()) {
      created = unavailable("disposed", "The selected XPBD skirt surface is unavailable.");
    }
    let ownerLeaseReleased = false;
    const releaseOwnerLease = () => {
      if (!created.ok || ownerLeaseReleased) return;
      ownerLeaseReleased = true;
      created.runtime.release();
    };
    const binding: StudioVrmXpbdSkirtRuntimeBinding = Object.freeze({
      vrm,
      kind,
      metrics,
      effectiveFit,
      topologyGeneration,
      devicePlan,
      result: created,
      releaseOwnerLease,
    });
    setRuntimeBinding(binding);
    return releaseOwnerLease;
  }, [devicePlan, effectiveFit, kind, metrics, topologyGeneration, vrm]);
  const gl = useThree((state) => state.gl);
  const poseFenceRef = useRef<{
    runtime: StudioVrmXpbdSkirtAttachmentRuntime | null;
    nextPoseGeneration: number;
  }>({ runtime: null, nextPoseGeneration: 0 });
  const cadenceRef = useRef<{
    runtime: StudioVrmXpbdSkirtAttachmentRuntime | null;
    controller: StudioVrmXpbdSkirtSolveCadence | null;
  }>({
    runtime: null,
    controller: null,
  });
  const reportedRuntimeRef = useRef<StudioVrmXpbdSkirtAttachmentRuntime | null>(null);
  const reportedSurfaceSignatureRef = useRef<string | null>(null);
  const reportedUnavailableBindingRef = useRef<StudioVrmXpbdSkirtRuntimeBinding | null>(null);
  const onSurfaceReceiptRef = useRef(onSurfaceReceipt);
  const onAttachmentStatusRef = useRef(onAttachmentStatus);
  const onCaptureSyncChangeRef = useRef(onCaptureSyncChange);
  const captureSyncHandlerRef = useRef<StudioVrmXpbdSkirtCaptureSync>(() => (
    unavailable("disposed", "The XPBD skirt capture runtime is not mounted.")
  ));

  useLayoutEffect(() => {
    onSurfaceReceiptRef.current = onSurfaceReceipt;
    onAttachmentStatusRef.current = onAttachmentStatus;
    onCaptureSyncChangeRef.current = onCaptureSyncChange;
  }, [onAttachmentStatus, onCaptureSyncChange, onSurfaceReceipt]);

  useLayoutEffect(() => {
    if (!activeRuntimeBinding || !runtimeUnavailable) return;
    if (reportedUnavailableBindingRef.current === activeRuntimeBinding) return;
    reportedUnavailableBindingRef.current = activeRuntimeBinding;
    reportedRuntimeRef.current = null;
    onSurfaceReceiptRef.current(slot, null);
    onAttachmentStatusRef.current?.(slot, equip.itemId, "unavailable");
  }, [activeRuntimeBinding, equip.itemId, runtimeUnavailable, slot]);

  captureSyncHandlerRef.current = () => {
    if (!runtime || runtimeUnavailable || runtime.surface.disposed) {
      return unavailable("disposed", "The XPBD skirt capture runtime is not ready.");
    }
    if (poseFenceRef.current.runtime !== runtime) {
      poseFenceRef.current = { runtime, nextPoseGeneration: 0 };
    }
    if (cadenceRef.current.runtime !== runtime) {
      cadenceRef.current = {
        runtime,
        controller: createStudioVrmXpbdSkirtSolveCadence(runtime.devicePlan.maxSolveHz),
      };
    }
    const poseSignature = readSelectedRuntimePoseSignature(runtime);
    if (!poseSignature) {
      setFailedRuntime(runtime);
      return unavailable("invalid-rig-frame", "The capture skirt rig frame is unavailable.");
    }
    const poseGeneration = poseFenceRef.current.nextPoseGeneration;
    poseFenceRef.current.nextPoseGeneration += 1;
    const stepped = stepSelectedRuntime(runtime, topologyGeneration, poseGeneration);
    if (!stepped.ok) {
      setFailedRuntime(runtime);
      return stepped;
    }
    cadenceRef.current.controller?.markSolved(poseSignature);
    if (reportedRuntimeRef.current !== runtime || reportedSurfaceSignatureRef.current !== runtime.surface.receipt.signature) {
      reportedRuntimeRef.current = runtime;
      reportedSurfaceSignatureRef.current = runtime.surface.receipt.signature;
      onSurfaceReceiptRef.current(slot, runtime.surface.receipt);
      onAttachmentStatusRef.current?.(slot, equip.itemId, "ready");
    }
    return stepped;
  };

  useLayoutEffect(() => {
    if (!runtime || runtimeUnavailable) return;
    let cancelled = false;
    const paint = () => {
      if (cancelled || runtime.surface.disposed) return;
      runtime.surface.updateMaterial(equip, paint);
      invalidate();
    };
    paint();
    return () => { cancelled = true; };
  }, [equip, invalidate, runtime, runtimeUnavailable]);

  useLayoutEffect(() => {
    if (
      !failedRuntime
      || !activeRuntimeBinding?.result.ok
      || activeRuntimeBinding.result.runtime !== failedRuntime
    ) return;
    // The failed portal has left the committed tree before layout effects run. Releasing the one
    // owner lease here avoids retaining an unusable GPU surface until a later prop change/unmount.
    activeRuntimeBinding.releaseOwnerLease();
  }, [activeRuntimeBinding, failedRuntime]);

  useLayoutEffect(() => {
    if (!runtime || runtimeUnavailable) return;
    const sync: StudioVrmXpbdSkirtCaptureSync = () => captureSyncHandlerRef.current();
    onCaptureSyncChangeRef.current?.(slot, sync, true);
    return () => onCaptureSyncChangeRef.current?.(slot, sync, false);
  }, [runtime, runtimeUnavailable, slot]);

  useEffect(() => {
    if (!runtime || runtimeUnavailable) return;
    return () => {
      if (reportedRuntimeRef.current !== runtime) return;
      reportedRuntimeRef.current = null;
      onSurfaceReceiptRef.current(slot, null);
      onAttachmentStatusRef.current?.(slot, equip.itemId, "detached");
    };
  }, [equip.itemId, runtime, runtimeUnavailable, slot]);

  useFrame((_, delta) => {
    if (capturePaused) return;
    if (!runtime || runtimeUnavailable || runtime.surface.disposed) return;
    if (poseFenceRef.current.runtime !== runtime) {
      poseFenceRef.current = { runtime, nextPoseGeneration: 0 };
    }
    if (cadenceRef.current.runtime !== runtime) {
      cadenceRef.current = {
        runtime,
        controller: createStudioVrmXpbdSkirtSolveCadence(runtime.devicePlan.maxSolveHz),
      };
    }
    const poseSignature = readSelectedRuntimePoseSignature(runtime);
    if (!poseSignature) {
      setFailedRuntime(runtime);
      return;
    }
    // Capture's rising edge bypasses cadence and synchronously updates this same GPU buffer before
    // the automatic render. Otherwise an unchanged pose never repeats the SHA-heavy solve.
    if (!cadenceRef.current.controller?.shouldSolve(delta, poseSignature, false)) return;
    const poseGeneration = poseFenceRef.current.nextPoseGeneration;
    poseFenceRef.current.nextPoseGeneration += 1;
    const stepped = stepSelectedRuntime(runtime, topologyGeneration, poseGeneration);
    if (!stepped.ok) {
      setFailedRuntime(runtime);
      return;
    }
    cadenceRef.current.controller.markSolved(poseSignature);
    markStudioVrmShadowMapDirty(gl);
    if (reportedRuntimeRef.current === runtime && reportedSurfaceSignatureRef.current === runtime.surface.receipt.signature) return;
    reportedRuntimeRef.current = runtime;
    reportedSurfaceSignatureRef.current = runtime.surface.receipt.signature;
    onSurfaceReceiptRef.current(slot, runtime.surface.receipt);
    onAttachmentStatusRef.current?.(slot, equip.itemId, "ready");
  }, VRM_FRAME_XPBD_SKIRT_PRIORITY);

  // The selected XPBD operation owns this attachment epoch. Pending and terminal-unavailable
  // states render no replacement garment; a procedural garment is a separate catalog mode and is
  // never mounted in response to an XPBD runtime or solver failure.
  if (runtimePending) return null;
  if (runtimeUnavailable || !runtime) return null;
  return createPortal(<primitive object={runtime.surface.mesh} />, vrm.scene);
}
