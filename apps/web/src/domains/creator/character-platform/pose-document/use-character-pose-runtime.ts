import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Euler, Quaternion, Vector3 } from "three";

import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "../../vrm/studio-vrm-asset-runtime";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, normalizeStudioVrmPoseTranslations } from "../../vrm/studio-vrm-pose-translations";
import { readStudioVrmPoserShaperSurface, type StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";
import type { CharacterPoseRegion, CharacterVector3 } from "../pose/character-pose";
import {
  applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3, characterPoseFingerBones,
  inspectCharacterPoseRuntime, isCharacterPoseBodyBone, readCharacterPoseRuntimeSource, resolveCharacterPoseRuntimeV3, solveCharacterPoseRuntimeV3,
  type CharacterPoseEffectorBone,
} from "./character-pose-runtime-adapter";

import { planCharacterPoseScreenState } from "./character-pose-host-state";
import { useCharacterNormalizedFingers } from "./use-character-normalized-fingers";
import { HAND_COMPARISON_PREFIX } from "./character-hand-comparison";
import type { CharacterPoseDocumentV3 } from "./character-pose";

/** 소품이 쥐는 마디는 Actor가 그린다. 원고에는 소품을 놓았을 때 돌아갈 손을 그대로 둔다. */
function poseWithoutAutoGrip(pose: CharacterPoseDocumentV3, grip: StudioVrmPoserHost["autoGripFingerOverrides"]) {
  if (!grip || !Object.keys(grip).length) return pose;
  const bones = Object.fromEntries(Object.entries(pose.bones).filter(([name]) => !Object.hasOwn(grip, name)));
  return { ...pose, bones };
}

interface PendingPoseEcho {
  readonly request: PoseRuntimeRequest;
  readonly bones: Readonly<Record<string, CharacterVector3>>;
  readonly yOffset: number;
  readonly root: readonly number[];
  readonly bodyRotation: number;
}

interface PoseRuntimeRequest {
  readonly owner: CharacterAuthoringAuthorityHookResult["authority"];
  readonly vrm: unknown;
  readonly key: string;
  readonly retry: number;
}

interface PoseRuntimeReceipt extends PoseRuntimeRequest {
  readonly status: "pending" | "ready" | "error";
  readonly error: string | null;
}

function sameRequest(left: PoseRuntimeRequest | null, right: PoseRuntimeRequest): boolean {
  return left?.owner === right.owner && left.vrm === right.vrm && left.key === right.key && left.retry === right.retry;
}

function close(value: unknown, expected: number): boolean {
  return typeof value === "number" && Math.abs(value - expected) < 1e-8;
}

function matchesEcho(host: StudioVrmPoserHost, expected: PendingPoseEcho): boolean {
  const bones: unknown = host.customBones;
  if (!bones || typeof bones !== "object") return false;
  const entries = new Map(Object.entries(bones));
  if ([...entries.keys()].some((name) => isCharacterPoseBodyBone(name) && !(name in expected.bones))) return false;
  if (!Object.entries(expected.bones).every(([name, value]) => {
    const entry: unknown = entries.get(name);
    const rotation: unknown = entry && typeof entry === "object" && "rotation" in entry ? entry.rotation : entry;
    return Array.isArray(rotation) && value.every((item, index) => close(rotation[index], item));
  })) return false;
  const translations = normalizeStudioVrmPoseTranslations(host.poseTranslations);
  return close(host.customYOffset, expected.yOffset) && close(host.bodyRotation, expected.bodyRotation)
    && Boolean(translations && expected.root.every((item, index) => close(translations.root[index], item)));
}

export function useCharacterPoseRuntime({ h, authoring, selectedRegions }: {
  readonly h: StudioVrmPoserHost;
  readonly authoring: CharacterAuthoringAuthorityHookResult;
  readonly selectedRegions: readonly CharacterPoseRegion[];
}) {
  const [preserveFootPlant, setPreserveFootPlant] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PoseRuntimeReceipt | null>(null);
  const [retry, setRetry] = useState(0);
  const { setRuntimeSyncPending } = authoring;
  const sequence = useRef(0);
  const hostRef = useRef(h); hostRef.current = h;
  const source = readCharacterPoseRuntimeSource(h.vrm);
  const capability = inspectCharacterPoseRuntime(source);
  const previewing = authoring.snapshot.previewCommandId?.startsWith("pose-v3:") ?? false;
  const displayedPose = (authoring.snapshot.previewDocument ?? authoring.snapshot.document).pose;
  // 손가락만 비교할 때 전신을 다시 적용하면 팔과 머리카락이 움직이고 손이 확대 구도를 벗어난다.
  const pose = authoring.snapshot.previewCommandId?.startsWith(HAND_COMPARISON_PREFIX)
    ? authoring.snapshot.document.pose : displayedPose;
  const fingerPose = useMemo(() => poseWithoutAutoGrip(displayedPose, h.autoGripFingerOverrides),
    [displayedPose, h.autoGripFingerOverrides]);
  useCharacterNormalizedFingers({ vrm: h.vrm, pose: fingerPose, enabled: authoring.hydrated, tracking: Boolean(h.webcamActive) });
  // 같은 관절값을 쓰는 프리셋도 원고에서 선택한 이름으로 다시 열려야 한다.
  const poseKey = JSON.stringify({ selected: pose.source === "preset" ? pose.poseId : null, root: pose.root, bones: Object.entries(pose.bones).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) });
  const poseRef = useRef(pose); poseRef.current = pose;
  const request: PoseRuntimeRequest = { owner: authoring.authority, vrm: h.vrm, key: poseKey, retry };
  const requestRef = useRef(request); requestRef.current = request;
  const currentReceipt = sameRequest(receipt, request);
  const runtimeError = currentReceipt ? receipt?.error ?? null : null;
  const pending = authoring.hydrated && h.status === "ready" && Boolean(source || Object.keys(pose.bones).length)
    && (!currentReceipt || receipt?.status === "pending");
  const pendingEcho = useRef<PendingPoseEcho | null>(null);
  const echoTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const pending = pendingEcho.current;
    if (!pending || !sameRequest(pending.request, requestRef.current)) return;
    if (!matchesEcho(hostRef.current, pending)) return;
    if (echoTimeout.current) clearTimeout(echoTimeout.current);
    echoTimeout.current = null;
    pendingEcho.current = null;
    setReceipt({ ...pending.request, status: "ready", error: null });
    setRuntimeSyncPending("pose", false);
  }, [authoring.authority, poseKey, retry, h.vrm, h.customBones, h.customYOffset, h.poseTranslations, h.bodyRotation, setRuntimeSyncPending]);

  useEffect(() => {
    if (!authoring.hydrated || h.status !== "ready") return;
    const activeRequest = requestRef.current;
    const targetPose = poseRef.current;
    const current = hostRef.current;
    const runtime = readCharacterPoseRuntimeSource(current.vrm);
    const fail = (message: string | null) => setReceipt({ ...activeRequest, status: "error", error: message });
    if (!runtime) {
      if (Object.keys(targetPose.bones).length === 0) setReceipt({ ...activeRequest, status: "ready", error: null });
      else fail(inspectCharacterPoseRuntime(null).reason);
      return;
    }
    const surface = readStudioVrmPoserShaperSurface(current);
    if (!surface.setCustomBones || !surface.setCustomYOffset || !surface.setPoseTranslations || !surface.setBodyRotation) {
      fail("이 캐릭터 화면에는 포즈 저장·복원 연결이 없어요."); return;
    }
    try {
      const resolvedPose = resolveCharacterPoseRuntimeV3(runtime, targetPose);
      const rotation = new Euler().setFromQuaternion(new Quaternion(...resolvedPose.root.rotation), "YXZ");
      if (Math.abs(rotation.x) > 1e-5 || Math.abs(rotation.z) > 1e-5) throw new Error("이 화면은 캐릭터 전체의 Y축 회전만 지원해요. 기울어진 루트 회전은 복원할 수 없어요.");
      const translations = normalizeStudioVrmPoseTranslations(current.poseTranslations) ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
      const base: unknown = runtime.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY];
      // 같은 문서의 preview/cancel/undo는 동일한 시각 상태를 다시 적용한다.
      const plan = planCharacterPoseScreenState(runtime, resolvedPose, {
        bones: current.customBones ?? {}, poseId: current.activePoseId, yOffset: current.customYOffset,
        root: translations.root, bodyRotation: current.bodyRotation,
      }, {
        poseId: targetPose.source === "preset" ? targetPose.poseId : "manual-pose",
        bodyRotation: rotation.y - (typeof base === "number" && Number.isFinite(base) ? base : 0),
      });
      setRuntimeSyncPending("pose", true);
      setReceipt({ ...activeRequest, status: "pending", error: null });
      applyCharacterPoseRuntimeV3(runtime, poseWithoutAutoGrip(resolvedPose, current.autoGripFingerOverrides));
      // 임시 스폰 자세로 정착했던 옷과 머리카락을 원고의 실제 관절·충돌체에서 다시 계산한다.
      if (!current.physicsPreview && !current.webcamActive && !current.idleAnimation) surface.resettlePhysics?.();
      pendingEcho.current = { request: activeRequest, bones: plan.rotations, yOffset: plan.yOffset, root: plan.root, bodyRotation: plan.bodyRotation };
      if (echoTimeout.current) clearTimeout(echoTimeout.current);
      echoTimeout.current = setTimeout(() => {
        if (!sameRequest(pendingEcho.current?.request ?? null, activeRequest) || !sameRequest(activeRequest, requestRef.current)) return;
        // 지연을 표시한 뒤에도 같은 문서·모델의 정확한 화면 반영은 확인할 수 있다.
        echoTimeout.current = null;
        setRuntimeSyncPending("pose", false);
        fail("포즈 변경을 화면 상태에서 확인하지 못했어요. 포즈 연결을 다시 시도해 주세요.");
      }, 5000);
      surface.setActivePoseId?.(plan.poseId);
      (plan.samePose ? surface.adoptDisplayedPose ?? surface.setCustomBones : surface.setCustomBones)(plan.bones);
      surface.setCustomYOffset(plan.yOffset);
      surface.setPoseTranslations({ ...translations, root: plan.root });
      surface.setBodyRotation(plan.bodyRotation);
    } catch (error) {
      setRuntimeSyncPending("pose", false);
      pendingEcho.current = null;
      if (echoTimeout.current) clearTimeout(echoTimeout.current);
      echoTimeout.current = null;
      fail(error instanceof Error ? error.message : "저장된 포즈를 모델에 반영하지 못했어요.");
    }
    return () => {
      setReceipt((latest) => sameRequest(latest, activeRequest) ? null : latest);
      if (!sameRequest(pendingEcho.current?.request ?? null, activeRequest)) return;
      if (echoTimeout.current) clearTimeout(echoTimeout.current);
      echoTimeout.current = null;
      pendingEcho.current = null;
      setRuntimeSyncPending("pose", false);
    };
  }, [authoring.authority, authoring.hydrated, setRuntimeSyncPending, h.status, h.vrm, poseKey, retry]);

  const preview = useCallback((target?: { readonly bone: CharacterPoseEffectorBone; readonly offset: CharacterVector3 }): boolean => {
    const current = hostRef.current;
    const runtime = readCharacterPoseRuntimeSource(current.vrm);
    const surface = readStudioVrmPoserShaperSurface(current);
    if (!runtime || !inspectCharacterPoseRuntime(runtime).supported || !authoring.hydrated || selectedRegions.length === 0
      || current.status !== "ready" || runtimeError || pending || !surface.setCustomBones || !surface.setCustomYOffset || !surface.setPoseTranslations || !surface.setBodyRotation) {
      setMessage("지원하는 캐릭터와 수정할 부위를 선택한 뒤 다시 시도해 주세요."); return false;
    }
    const snapshot = authoring.authority.getSnapshot();
    if (snapshot.previewDocument) { setMessage("현재 미리보기를 적용하거나 취소한 뒤 다음 포즈를 편집해 주세요."); return false; }
    try {
      const id = ++sequence.current;
      const captured = captureCharacterPoseRuntimeV3({ source: runtime, poseId: `pose-v3:${id}`, generationId: id });
      const effectors = target ? (() => {
        const end = runtime.humanoid.getNormalizedBoneNode(target.bone);
        if (!end) throw new Error("선택한 손·발 관절이 현재 모델에 없어요.");
        const point = end.getWorldPosition(new Vector3()).add(new Vector3(...target.offset));
        return [{ id: `manual:${target.bone}`, bone: target.bone, target: [point.x, point.y, point.z] as const, pinned: true, weight: 1 }];
      })() : [];
      const previous = snapshot.document.pose;
      const solved = solveCharacterPoseRuntimeV3({ source: runtime,
        pose: {
          ...captured, bones: { ...characterPoseFingerBones(previous), ...captured.bones },
          ...(previous.presetHands ? { presetHands: previous.presetHands } : {}),
          contacts: previous.contacts, fixedControllers: previous.fixedControllers, effectors,
        },
        selectedRegions, preserveFootPlant,
      });
      const receipt = authoring.beginPreview({ commandId: `pose-v3:${id}`, label: target ? "선택한 손·발 위치 수정" : "선택 부위 자연스러운 포즈 보정", source: "user",
        expectedDocumentId: snapshot.document.documentId, expectedRevision: snapshot.document.revision,
        operations: [{ kind: "set-pose", pose: solved.pose }],
      });
      if (receipt.status === "invalid" || receipt.status === "stale") throw new Error(receipt.reason ?? "포즈 미리보기를 시작하지 못했어요.");
      setMessage(solved.warnings.length ? solved.warnings.join(" ") : "선택 부위의 관절과 접점을 실제 뼈대에 미리 적용했어요.");
      return true;
    } catch (error) { setMessage(error instanceof Error ? error.message : "포즈 계산에 실패했어요. 다시 시도해 주세요."); return false; }
  }, [authoring, selectedRegions, preserveFootPlant, runtimeError, pending]);

  return {
    supported: capability.supported, effectors: capability.effectors, reason: capability.reason,
    pending,
    ready: authoring.hydrated && h.status === "ready" && capability.supported && currentReceipt && receipt?.status === "ready",
    previewing, blockedByPreview: Boolean(authoring.snapshot.previewDocument), preserveFootPlant, setPreserveFootPlant,
    message, runtimeError, retryRuntime: () => setRetry((value) => value + 1),
    previewStabilization: () => preview(),
    previewTarget: (bone: CharacterPoseEffectorBone, offset: CharacterVector3) => preview({ bone, offset }),
    apply: () => {
      if (!authoring.authority.getSnapshot().previewCommandId?.startsWith("pose-v3:")) {
        setMessage("적용할 포즈 미리보기가 없어요. 먼저 포즈를 미리보기 해 주세요."); return;
      }
      if (runtimeError || pending) { setMessage("화면에 포즈 반영이 확인된 뒤 적용해 주세요. 오류가 있으면 연결을 다시 시도해 주세요."); return; }
      const result = authoring.commitPreview();
      if (!result) setMessage("적용할 포즈 미리보기가 없어요.");
      else if (result.status === "invalid" || result.status === "stale") setMessage(result.reason);
      else setMessage("포즈 편집을 적용했어요. 실행 취소로 이전 포즈를 복원할 수 있어요.");
    },
    cancel: () => {
      if (!authoring.authority.getSnapshot().previewCommandId?.startsWith("pose-v3:")) { setMessage("취소할 포즈 미리보기가 없어요."); return; }
      if (authoring.cancelPreview()) setMessage("미리보기를 취소하고 이전 포즈를 복원했어요.");
    },
    undo: authoring.undo, canUndo: authoring.snapshot.canUndo,
  };
}

export type CharacterPoseRuntime = ReturnType<typeof useCharacterPoseRuntime>;
