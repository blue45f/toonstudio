/**
 * Studio bg3d 씬 노드 — 커스텀(GLB) 모델 메시.
 *
 * `StudioBg3dSceneNodes.tsx`에서 분리한 렌더 컴포넌트다. 지오메트리·텍스처는
 * 캐시가 소유하고, 인스턴스마다 복제된 머티리얼을 소유해 형제 배치로 조정값이
 * 새지 않게 하는 계약은 그대로 유지한다.
 */

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useStudioBg3dSkpInteractionRuntime } from "./useStudioBg3dSkpInteractionRuntime";
import { forgetStageModelFootprint, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { stageBodyRig } from "./studio-stage-body-rig";
import {
  createStudioBg3dEditableThreeClone,
  sampleStudioBg3dAnimationActionAtTime,
  type BgCustomModelInstance,
  type StudioBg3dEditableThreeClone,
} from "../workspace/background-3d-model";
import { resolveStudioBg3dAnimationSchedule } from "./studio-bg3d-animation-scheduler";
import { isStudioBg3dAnimationAdvancing } from "./studio-bg3d-render-policy";
import {
  isStudioBg3dAnimationOnceComplete,
  resolveStudioBg3dAnimationTime,
} from "./studio-bg3d-animation-time";
import { createStudioBg3dModelSelection, invalidateStudioBg3dSkinnedBounds } from "./studio-bg3d-model-selection";
import { projectStudioBg3dLodDiameterCssPx } from "./studio-bg3d-lod-selection";
import { resolveStudioBg3dUvPaintPoint } from "./studio-bg3d-material-uv-runtime";
import { useStudioBg3dModelSurfaceMaterials } from "./useStudioBg3dModelSurfaceMaterials";
import { StudioBg3dModelFacing } from "./StudioBg3dModelFacing";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import { isBgObjectVisible } from "./studio-bg3d-object-ops";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";
import { synchronizeStudioBg3dRootMatrix } from "./studio-bg3d-render-optimization";
import {
  type StudioBg3dInstanceMissingTextureState,
} from "./studio-bg3d-glb-missing-textures";
import type { StudioBg3dRigPoseBakeSnapshot } from "./studio-bg3d-rig-pose-bake";
import type { StudioBg3dAnimationPlayback } from "./studio-bg3d-scene-document";
import type { StudioBg3dPaintPointerPhase } from "./StudioBg3dSceneNodes";

interface BgCustomModelMeshProps {
  instance: BgCustomModelInstance;
  cachedRoot: THREE.Object3D | undefined;
  contentHash?: string;
  coneStandWorld?: THREE.Matrix4 | null;
  animations: readonly THREE.AnimationClip[];
  selected: boolean;
  hideSelectionOutline?: boolean;
  ignorePointer?: boolean;
  capturing: boolean;
  lineArt?: boolean;
  targetFps: number;
  lodBias: number;
  onSelect: (id: string, isMulti: boolean) => void;
  onSurfacePick: (id: string, event: ThreeEvent<MouseEvent>) => boolean;
  onComponentInteract?: (id: string, object: THREE.Object3D) => boolean;
  onSurfacePreview?: (event: ThreeEvent<PointerEvent>) => void;
  /**
   * 표면 직접 그리기 2단계(GLB)에서만 주입된다. 프리미티브 페인트와 같은 계약이며,
   * 교차의 대상 키 판정·획 확정은 studio-bg3d-glb-texture-paint-controller 세션이 맡는다.
   * 주입되지 않으면 기존 선택/스냅 동선과 완전히 동일하게 동작한다.
   */
  onPaintPointer?: (id: string, event: ThreeEvent<PointerEvent>, phase: StudioBg3dPaintPointerPhase) => void;
  registerRef: (id: string, obj: THREE.Group | null) => void;
  registerAnimationTime: (id: string, reader: (() => number) | null) => void;
  registerRigBake: (id: string, reader: StudioBg3dRigBakeReader | null) => void;
  onAnimationComplete: (id: string, timeSeconds: number) => void;
  onCloneStatus: (
    ids: readonly string[],
    status: "pending" | "ready" | "failed",
  ) => void;
  missingTextureState?: StudioBg3dInstanceMissingTextureState;
  materialRendering?: StudioBg3dMaterialRendering;
  children?: React.ReactNode;
}

export type StudioBg3dRigBakeReader = () => StudioBg3dRigPoseBakeSnapshot | null;

function studioBg3dMatricesDiffer(
  left: THREE.Matrix4 | null,
  right: THREE.Matrix4,
  epsilon = 1e-10,
): boolean {
  if (!left) return true;
  return left.elements.some((value, index) =>
    Math.abs(value - (right.elements[index] ?? Number.NaN)) > epsilon
  );
}

export function BgCustomModelMesh({ instance, cachedRoot, contentHash, coneStandWorld, animations, selected, hideSelectionOutline, ignorePointer, capturing, lineArt, targetFps, lodBias, onSelect, onSurfacePick, onComponentInteract, onSurfacePreview, onPaintPointer, registerRef, registerAnimationTime, registerRigBake, onAnimationComplete, onCloneStatus, missingTextureState, materialRendering, children }: BgCustomModelMeshProps) {
  // 소품을 포함한 배치 그룹은 유지한다. 배역을 바꾸거나 되돌릴 때 이전 복제본이
  // 새 배역의 재질·포즈에 한 프레임이라도 연결되지 않도록 렌더 시점에 구분한다.
  // 문서를 다시 읽어 수치가 같은 새 객체를 받아도 재질과 골격을 다시 복제하지 않는다.
  const { headScale, legRatio, torsoRatio, shoulderRatio, armRatio } = instance.bodyProportions ?? DEFAULT_STAGE_BODY_PROPORTIONS;
  const source = useMemo(() => ({
    id: instance.id, modelId: instance.modelId, root: cachedRoot, contentHash,
    body: { headScale, legRatio, torsoRatio, shoulderRatio, armRatio },
  }), [instance.id, instance.modelId, cachedRoot, contentHash, headScale, legRatio, torsoRatio, shoulderRatio, armRatio]);
  const [result, setResult] = useState<{
    readonly source: typeof source;
    readonly clone: StudioBg3dEditableThreeClone | null;
  } | null>(null);
  const current = result?.source === source ? result : null;
  const editableClone = current?.clone ?? null;
  const scene = useThree(state => state.scene);
  const renderer = useThree(state => state.gl);
  const invalidate = useThree(state => state.invalidate);
  const selectionRef = useRef<ReturnType<typeof createStudioBg3dModelSelection> | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const lastConstraintWorldMatrixRef = useRef<THREE.Matrix4 | null>(null);
  useLayoutEffect(() => {
    if (groupRef.current) synchronizeStudioBg3dRootMatrix(groupRef.current, selected);
  }, [instance.position, instance.rotation, instance.scale, selected]);
  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!ignorePointer || !group) return;
    // 부모 인물에서 시작한 Raycaster도 false를 받아야 가린 소품의 자식 메시를 건너뛴다.
    const raycast = group.raycast;
    group.raycast = () => false;
    return () => { group.raycast = raycast; };
  }, [ignorePointer]);
  const localBoundsRef = useRef(new THREE.Sphere(new THREE.Vector3(), 1));
  const measuredBoundsRef = useRef<{ revision: number; world: THREE.Matrix4 } | null>(null);
  const worldBoundsRef = useRef(new THREE.Sphere(new THREE.Vector3(), 1));
  const projectionMatrixRef = useRef(new THREE.Matrix4());
  const frustumRef = useRef(new THREE.Frustum());
  const cameraSpaceCenterRef = useRef(new THREE.Vector3());
  const previousProjectedLodReasonRef = useRef<"near" | "far" | "very-far" | null>(null);
  const animationRunRef = useRef<{
    readonly mixer: THREE.AnimationMixer;
    readonly action: THREE.AnimationAction;
    readonly playback: StudioBg3dAnimationPlayback;
    readonly durationSeconds: number;
    sampledTimeSeconds: number;
    completed: boolean;
    startElapsedSeconds: number | null;
    lastSampleElapsedSeconds: number;
  } | null>(null);
  const poseRef = useRef(instance.pose);
  poseRef.current = instance.pose;
  const morphRef = useRef(instance.morph);
  morphRef.current = instance.morph;
  const animationRef = useRef(instance.animation);
  animationRef.current = instance.animation;
  const constraintsRef = useRef(instance.constraints);
  constraintsRef.current = instance.constraints;
  const onCloneStatusRef = useRef(onCloneStatus);
  useLayoutEffect(() => {
    onCloneStatusRef.current = onCloneStatus;
  }, [onCloneStatus]);
  useLayoutEffect(() => {
    onCloneStatusRef.current([source.id], "pending");
    return () => onCloneStatusRef.current([source.id], "pending");
  }, [source]);
  useEffect(() => {
    setResult(null);
    if (!source.root) return;
    // 포즈 제어기가 체형을 반영한 기본 자세를 기억하도록 편집 복제 전에 적용한다.
    const rig = stageBodyRig(source.root, source.contentHash, source.body);
    if (!rig) {
      setResult({ source, clone: null });
      return;
    }
    let active = true;
    let owned: StudioBg3dEditableThreeClone | undefined;
    void createStudioBg3dEditableThreeClone(rig).then((clone) => {
      if (!active) {
        clone.dispose();
        return;
      }
      owned = clone;
      setResult({ source, clone });
    }, () => {
      if (active) setResult({ source, clone: null });
    });
    return () => {
      active = false;
      // React가 결과를 화면에 붙이기 직전에 교체된 복제본의 재질도 회수한다.
      owned?.dispose();
    };
  }, [source]);

  const materialStatus = useStudioBg3dModelSurfaceMaterials({ clone: editableClone, sourceRoot: cachedRoot, instance, coneStandWorld,
    rendering: materialRendering, missingTextures: missingTextureState, lineArt, renderer });
  const hasRigMotion = Boolean(instance.animation || instance.pose || instance.constraints?.enabled);
  const interaction = useStudioBg3dSkpInteractionRuntime(editableClone?.root, instance.skpInteractions, capturing, hasRigMotion);
  const cloneStatus = current?.clone === null || materialStatus === "failed" || interaction.status === "failed" ? "failed"
    : !editableClone || materialStatus === "pending" || interaction.status === "pending" ? "pending" : "ready";
  const visible = isBgObjectVisible(instance);
  const showSelection = visible && selected && !hideSelectionOutline && !capturing && !lineArt;
  useLayoutEffect(() => {
    if (!editableClone || !showSelection) return;
    const selection = createStudioBg3dModelSelection(scene, editableClone.root, instance.id);
    selectionRef.current = selection;
    invalidate();
    return () => {
      selectionRef.current = null;
      selection.dispose();
      invalidate();
    };
  }, [editableClone, instance.id, invalidate, scene, showSelection]);
  useEffect(() => {
    lastConstraintWorldMatrixRef.current = null;
    previousProjectedLodReasonRef.current = null;
  }, [editableClone]);
  useEffect(() => {
    animationRunRef.current?.mixer.stopAllAction();
    animationRunRef.current = null;
    const playback = instance.animation;
    const clip = playback ? (animations[playback.clipIndex] ?? animations[0]) : undefined;
    if (!editableClone || !playback || !clip) return;
    const mixer = new THREE.AnimationMixer(editableClone.root);
    const action = mixer.clipAction(clip);
    action.enabled = true;
    // The Studio clock resolves repeat/ping-pong into an absolute clip-local time. Keeping the
    // Three action paused in LoopOnce prevents Three from applying a second loop transform.
    action.clampWhenFinished = true;
    action.setLoop(THREE.LoopOnce, 1);
    action.setEffectiveWeight(playback.weight);
    action.play();
    action.paused = true;
    const durationSeconds = Math.max(0, Number.isFinite(clip.duration) ? clip.duration : 0);
    editableClone.poseController.restoreRestPose();
    editableClone.morphController.restoreRestWeights();
    const sampledTimeSeconds = sampleStudioBg3dAnimationActionAtTime(mixer, action, resolveStudioBg3dAnimationTime({
      baseTimeSeconds: playback.timeSeconds,
      elapsedSeconds: 0,
      timeScale: playback.timeScale,
      durationSeconds,
      loop: playback.loop,
    }));
    editableClone.poseController.applyToCurrentPose(poseRef.current);
    editableClone.poseController.applyConstraints(constraintsRef.current);
    editableClone.morphController.applyToCurrentWeights(morphRef.current);
    const run = {
      mixer,
      action,
      playback,
      durationSeconds,
      sampledTimeSeconds,
      completed: false,
      startElapsedSeconds: null,
      lastSampleElapsedSeconds: Number.NEGATIVE_INFINITY,
    };
    animationRunRef.current = run;
    registerAnimationTime(instance.id, () => run.sampledTimeSeconds);
    return () => {
      registerAnimationTime(instance.id, null);
      mixer.stopAllAction();
      mixer.uncacheRoot(editableClone.root);
      if (animationRunRef.current?.mixer === mixer) animationRunRef.current = null;
    };
  }, [animations, editableClone, instance.animation, instance.id, registerAnimationTime]);
  useEffect(() => {
    if (!editableClone || cloneStatus !== "ready") {
      onCloneStatusRef.current([instance.id], cloneStatus);
      registerRigBake(instance.id, null);
      return;
    }
    const reader: StudioBg3dRigBakeReader = () => {
      const pose = editableClone.poseController.captureConstraintBakePose();
      if (!pose) return null;
      const sampledTimeSeconds = animationRunRef.current?.sampledTimeSeconds ??
        animationRef.current?.timeSeconds ?? 0;
      if (!Number.isFinite(sampledTimeSeconds) || sampledTimeSeconds < 0) return null;
      return { pose, sampledTimeSeconds };
    };
    registerRigBake(instance.id, reader);
    // Clone readiness means every command exposed by the inspector, including rig bake, already
    // has its live reader registered. This avoids an enabled-button/passive-effect race.
    onCloneStatusRef.current([instance.id], "ready");
    return () => registerRigBake(instance.id, null);
  }, [editableClone, instance.id, registerRigBake, cloneStatus]);
  useEffect(() => {
    if (!editableClone) return;
    measuredBoundsRef.current = null;
    const run = animationRunRef.current;
    if (run) {
      editableClone.poseController.removeAppliedPoseOffsets();
      editableClone.morphController.removeAppliedWeightOffsets();
      run.sampledTimeSeconds = sampleStudioBg3dAnimationActionAtTime(
        run.mixer,
        run.action,
        run.sampledTimeSeconds,
      );
      editableClone.poseController.applyToCurrentPose(instance.pose);
      editableClone.poseController.applyConstraints(instance.constraints);
      editableClone.morphController.applyToCurrentWeights(instance.morph);
    } else {
      editableClone.poseController.applyFromRestPose(instance.pose);
      editableClone.poseController.applyConstraints(instance.constraints);
      editableClone.morphController.applyFromRestWeights(instance.morph);
    }
    if (editableClone.poseController.joints.length) invalidateStudioBg3dSkinnedBounds(editableClone.root);
    const group = groupRef.current;
    if (group) {
      group.updateWorldMatrix(true, false);
      (lastConstraintWorldMatrixRef.current ??= new THREE.Matrix4()).copy(group.matrixWorld);
    }
  }, [editableClone, instance.animation, instance.constraints, instance.morph, instance.pose]);
  useEffect(() => {
    const group = groupRef.current;
    return () => {
      measuredBoundsRef.current = null;
      if (group) forgetStageModelFootprint(group);
    };
  }, [editableClone]);
  // 저장된 포즈를 적용한 뒤 발밑을 잰다. 관절 드래그 중에는 발 뼈만 따라가고,
  // 촬영 전환 때는 마지막 측정 뒤 자세나 위치가 달라진 모델만 다시 측정한다.
  useEffect(() => {
    const group = groupRef.current;
    if (!editableClone || !group) return;
    group.updateWorldMatrix(true, false);
    const measured = measuredBoundsRef.current;
    if (measured?.revision === interaction.boundsRevision && measured.world.equals(group.matrixWorld)
      && !animationRef.current?.playing && !constraintsRef.current?.enabled) return;
    group.updateWorldMatrix(false, true);
    const modelBounds = measureStudioBg3dModelBounds(editableClone.root);
    const worldBounds = modelBounds.getBoundingSphere(new THREE.Sphere());
    if (!Number.isFinite(worldBounds.radius) || worldBounds.radius <= 0) {
      measuredBoundsRef.current = null;
      forgetStageModelFootprint(group);
      localBoundsRef.current.set(new THREE.Vector3(), 1);
      return;
    }
    const inverseGroup = group.matrixWorld.clone().invert();
    worldBounds.applyMatrix4(inverseGroup);
    // Skinning can move vertices outside the rest-pose geometry bounds; a conservative margin keeps
    // near-edge characters updating instead of visibly popping when they re-enter the frustum.
    worldBounds.radius *= 1.5;
    localBoundsRef.current.copy(worldBounds);
    rememberStageModelFootprint(group, modelBounds, editableClone.root, contentHash);
    measuredBoundsRef.current = { revision: interaction.boundsRevision, world: group.matrixWorld.clone() };
  }, [editableClone, contentHash, hasRigMotion, interaction.boundsRevision, capturing]);
  useEffect(() => {
    // 0배속으로 전환하면 연속 렌더가 끝나므로 선택되지 않은 모델도 적용한 자세를 한 번 그린다.
    const playback = animationRunRef.current?.playback;
    if (!selectionRef.current && !(playback?.playing && playback.timeScale === 0)) return;
    selectionRef.current?.invalidate();
    markStudioBg3dShadowMapDirty(renderer);
    invalidate();
  }, [editableClone, instance.animation, instance.constraints, instance.morph, instance.pose, interaction.boundsRevision, invalidate, renderer]);
  // 모든 모델의 상대적인 순서는 유지하고, 같은 프레임의 발 그림자를 쓰기 전에 포즈를 갱신한다.
  useFrame(({ clock, camera, size }, deltaSeconds) => {
    const run = animationRunRef.current;
    if (!editableClone) return;
    editableClone.updateMaterials(deltaSeconds);
    selectionRef.current?.sync(Boolean(run?.playback.playing), camera);
    // 정적 배치도 재질 애니메이션은 진행하되 포즈 계산용 월드 행렬은 읽지 않는다.
    const advancing = isStudioBg3dAnimationAdvancing(run?.playback);
    if (!advancing && !constraintsRef.current?.enabled) return;
    const group = groupRef.current;
    if (!group) return;
    group.updateWorldMatrix(true, false);
    const rootTransformChanged = studioBg3dMatricesDiffer(
      lastConstraintWorldMatrixRef.current,
      group.matrixWorld,
    );
    if (!run || !advancing) {
      if (rootTransformChanged && constraintsRef.current?.enabled) {
        if (run) {
          editableClone.poseController.removeAppliedPoseOffsets();
          editableClone.morphController.removeAppliedWeightOffsets();
          run.sampledTimeSeconds = sampleStudioBg3dAnimationActionAtTime(
            run.mixer,
            run.action,
            run.sampledTimeSeconds,
          );
          editableClone.poseController.applyToCurrentPose(poseRef.current);
          editableClone.poseController.applyConstraints(constraintsRef.current);
          editableClone.morphController.applyToCurrentWeights(morphRef.current);
        } else {
          editableClone.poseController.applyFromRestPose(poseRef.current);
          editableClone.poseController.applyConstraints(constraintsRef.current);
          editableClone.morphController.applyFromRestWeights(morphRef.current);
        }
        markStudioBg3dShadowMapDirty(renderer);
      }
      (lastConstraintWorldMatrixRef.current ??= new THREE.Matrix4()).copy(group.matrixWorld);
      return;
    }
    (lastConstraintWorldMatrixRef.current ??= new THREE.Matrix4()).copy(group.matrixWorld);
    run.startElapsedSeconds ??= clock.elapsedTime;
    const elapsed = clock.elapsedTime - run.startElapsedSeconds;
    const timing = {
      baseTimeSeconds: run.playback.timeSeconds,
      elapsedSeconds: elapsed,
      timeScale: run.playback.timeScale,
      durationSeconds: run.durationSeconds,
      loop: run.playback.loop,
    } as const;
    const timeSeconds = resolveStudioBg3dAnimationTime(timing);
    let visibleInHierarchy = true;
    for (let object: THREE.Object3D | null = group; object; object = object.parent) {
      if (!object.visible) {
        visibleInHierarchy = false;
        break;
      }
    }
    worldBoundsRef.current.copy(localBoundsRef.current).applyMatrix4(group.matrixWorld);
    camera.updateWorldMatrix(true, false);
    projectionMatrixRef.current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustumRef.current.setFromProjectionMatrix(projectionMatrixRef.current);
    cameraSpaceCenterRef.current.copy(worldBoundsRef.current.center)
      .applyMatrix4(camera.matrixWorldInverse);
    const projectedLod = projectStudioBg3dLodDiameterCssPx({
      worldRadius: worldBoundsRef.current.radius,
      viewDepth: -cameraSpaceCenterRef.current.z,
      verticalProjectionScale: camera.projectionMatrix.elements[5] ?? Number.NaN,
      viewportCssHeight: size.height,
      perspective: camera instanceof THREE.PerspectiveCamera,
      nearPlane: camera.near,
    });
    const schedule = resolveStudioBg3dAnimationSchedule({
      visibleInHierarchy,
      inCameraFrustum: frustumRef.current.intersectsSphere(worldBoundsRef.current),
      capturing,
      selected,
      targetFps,
      lodBias,
      projectedDiameterCssPx: projectedLod?.projectedDiameterCssPx,
      projectedForceHighestDetail: projectedLod?.forceHighestDetail,
      previousProjectedLodReason: previousProjectedLodReasonRef.current,
      distanceToCamera: camera.position.distanceTo(worldBoundsRef.current.center),
      boundingRadius: worldBoundsRef.current.radius,
    });
    if (
      schedule.reason === "near" || schedule.reason === "far" ||
      schedule.reason === "very-far"
    ) previousProjectedLodReasonRef.current = schedule.reason;
    if (
      schedule.suspended ||
      clock.elapsedTime - run.lastSampleElapsedSeconds < schedule.minimumIntervalSeconds
    ) {
      return;
    }
    run.lastSampleElapsedSeconds = clock.elapsedTime;
    editableClone.poseController.removeAppliedPoseOffsets();
    editableClone.morphController.removeAppliedWeightOffsets();
    run.sampledTimeSeconds = sampleStudioBg3dAnimationActionAtTime(
      run.mixer,
      run.action,
      timeSeconds,
    );
    editableClone.poseController.applyToCurrentPose(poseRef.current);
    editableClone.poseController.applyConstraints(constraintsRef.current);
    editableClone.morphController.applyToCurrentWeights(morphRef.current);
    markStudioBg3dShadowMapDirty(renderer);
    if (!run.completed && isStudioBg3dAnimationOnceComplete(timing)) {
      run.completed = true;
      onAnimationComplete(instance.id, timeSeconds);
    }
  }, -0.1);

  useEffect(() => {
    registerRef(instance.id, groupRef.current);
    return () => registerRef(instance.id, null);
  }, [instance.id, registerRef]);

  const handlePaintPointer = onPaintPointer
    ? (phase: StudioBg3dPaintPointerPhase) => (event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation();
        const hit = instance.materialOverride?.uvTransform
          ? { ...event, uv: resolveStudioBg3dUvPaintPoint(event) ?? undefined }
          : event;
        onPaintPointer(instance.id, hit, phase);
      }
    : null;

  return (
    <group
      ref={groupRef}
      position={instance.position}
      rotation={instance.rotation}
      scale={instance.scale}
      userData={{
        studioBg3dEntityId: instance.id,
        studioBg3dEntityKind: "model",
        studioBg3dSelected: selected,
      }}
      visible={visible}
      {...(visible && !ignorePointer ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          if (onSurfacePick(instance.id, e)) return;
          if (onComponentInteract?.(instance.id, e.object)) return;
          onSelect(instance.id, e.shiftKey || e.metaKey || e.ctrlKey);
        },
        // R3F는 이동 핸들러가 있으면 카메라 회전 중에도 스킨의 삼각형을 전부 검사한다.
        onPointerMove: handlePaintPointer ? (event: ThreeEvent<PointerEvent>) => {
          onSurfacePreview?.(event);
          if (event.buttons > 0) handlePaintPointer("move")(event);
        } : onSurfacePreview,
        ...(handlePaintPointer ? { onPointerDown: handlePaintPointer("down"), onPointerUp: handlePaintPointer("up") } : {}),
      } : {})}
    >
      <StudioBg3dModelFacing mode={instance.billboard} root={editableClone?.root ?? null}>
        {editableClone ? <primitive object={editableClone.root} /> : null}
      </StudioBg3dModelFacing>
      {children}
    </group>
  );
}

