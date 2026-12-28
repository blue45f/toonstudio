import { Box3, MathUtils, Matrix4, Quaternion, SkinnedMesh, Vector3 } from "three";
import { gripIntersectsBody, pencilClearanceSolid, bookSolids, gripBodySurface, turnGripSolids, type GripBodyCollisionSolid } from "./studio-vrm-grip-body-surface";
import { mugCollisionSolid, mugFrontClearance } from "./studio-vrm-mug-collision-shape";
import { STUDIO_VRM_MATH_SCRATCH_LANES } from "./studio-vrm-math-scratch-pool";
import { solveTwoBoneTarget } from "../workspace/rig-two-bone-ik";
import { NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { applyVrmTwoBoneGrip, createVrmTwoBoneGripState, releaseVrmTwoBoneGripState } from "./studio-vrm-prop-ik";
import { usesDefaultFittedThumbGrip } from "./studio-vrm-microphone-grip";
import { createAutoGripFingerOverrides, resolvePropAttachment } from "./studio-vrm-prop-rig";
import { propDefById, type PropInstance } from "./studio-vrm-props";
import type { VRM } from "@pixiv/three-vrm";
import type { Object3D } from "three";
import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";

const _idleScratch = STUDIO_VRM_MATH_SCRATCH_LANES.idleClearance;

function supportsIdleGrip(item: PropInstance) {
  return item.propId === "pencil" || item.propId === "book" || item.propId === "mug";
}

function usesFittedGrip(item: PropInstance, metrics: VrmPropRigMetrics) {
  // 손에서 연필을 미세하게 옮겨도 보정한 위치를 유지하고 팔만 옷에서 떼어 낸다.
  const rig = item.rig;
  return item.propId === "pencil" && rig && Math.hypot(...rig.deltaPosition) <= 0.01
    ? usesDefaultFittedThumbGrip({ ...item, rig: { ...rig, deltaPosition: [0, 0, 0] } }, metrics)
    : usesDefaultFittedThumbGrip(item, metrics);
}

export function idleGripClearanceItems(items: readonly PropInstance[], metrics: VrmPropRigMetrics, poseId?: string) {
  if (!items.some(supportsIdleGrip) || !NATURAL_IDLE_POSES.some(pose => pose.id === poseId)) return [];
  const authority = createAutoGripFingerOverrides(items, propDefById, metrics);
  return items.filter(item => supportsIdleGrip(item) && usesFittedGrip(item, metrics)
    && Boolean(authority[item.bone === "leftHand" ? "leftIndexProximal" : "rightIndexProximal"]));
}

export function createIdleGripBodyClearance(vrm: VRM, item: PropInstance, metrics: VrmPropRigMetrics, root: Object3D | null, locked: readonly string[]) {
  const side = item.bone === "leftHand" ? "left" : "right";
  const names = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`] as const;
  if (names.some(name => locked.includes(name)) || !usesFittedGrip(item, metrics) || !supportsIdleGrip(item)) return null;
  const hand = vrm.humanoid.getNormalizedBoneNode(names[2]);
  const upper = vrm.humanoid.getNormalizedBoneNode(names[0]), lower = vrm.humanoid.getNormalizedBoneNode(names[1]);
  const leg = vrm.humanoid.getNormalizedBoneNode(`${side}UpperLeg`);
  const other = vrm.humanoid.getNormalizedBoneNode(side === "left" ? "rightUpperLeg" : "leftUpperLeg");
  const hips = vrm.humanoid.getNormalizedBoneNode("hips"), spine = vrm.humanoid.getNormalizedBoneNode("spine");
  const def = propDefById(item.propId);
  if (!hand || !upper || !lower || !leg || !other || !hips || !spine || !def) return null;
  const fit = resolvePropAttachment(def, item, metrics);
  const mug = item.propId === "mug";
  const pencil = item.propId === "pencil";
  if (!root && !pencil) return null;
  let solids: GripBodyCollisionSolid[] | null = null;
  const rig = { hand, upper, lower, leg, other, hips, spine };
  const rotEuler = _idleScratch.euler[0]!.set(
    MathUtils.degToRad(fit.rotationDeg[0]),
    MathUtils.degToRad(fit.rotationDeg[1]),
    MathUtils.degToRad(fit.rotationDeg[2]),
  );
  const rotation = new Quaternion().setFromEuler(rotEuler);
  const size = new Vector3().setScalar(fit.scale);
  const state = createVrmTwoBoneGripState();
  const basis = _idleScratch.mat4[0]!, comparison = _idleScratch.mat4[1]!;
  // 실제 장착 의상은 같은 VRM의 루트에 연결된다. 루트 구성 변경 때만 메시를 다시 수집한다.
  const surfaces: SkinnedMesh[] = [];
  let sceneChildren: readonly Object3D[] = [];
  function refreshSurfaces() {
    const children = vrm.scene.children;
    if (sceneChildren.length === children.length && sceneChildren.every((child, i) => child === children[i])) return;
    sceneChildren = [...children];
    surfaces.length = 0;
    vrm.scene.traverse(node => { if (node instanceof SkinnedMesh) surfaces.push(node); });
  }
  function visibleSurfaceKey(mesh: SkinnedMesh) {
    let visible = true;
    for (let node: Object3D | null = mesh; node; node = node.parent) {
      visible &&= node.visible;
      if (node === vrm.scene) break;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    return [mesh.id, Number(visible), materials.length, ...materials.map(material => Number(Boolean(material?.visible)))];
  }
  const key = () => {
    refreshSurfaces();
    hips.updateWorldMatrix(true, false);
    basis.copy(hips.matrixWorld).invert();
    return [hand, leg, other].flatMap(bone => {
      bone.updateWorldMatrix(true, false);
      return [...comparison.multiplyMatrices(basis, bone.matrixWorld).elements];
    }).concat(hips.getWorldScale(_idleScratch.vec3[0]!).toArray(), surfaces.flatMap(visibleSurfaceKey));
  };
  let previous: number[] | null = null;
  let pending: Generator<void> | null = null;
  const matches = (pose: number[]) => previous !== null && previous.length === pose.length && previous.every((value, i) => Math.abs(value - pose[i]!) < 1e-7);
  const release = () => { pending = null; previous = null; return releaseVrmTwoBoneGripState(state); };
  function* solve() {
    if (pencil) solids ??= [pencilClearanceSolid(fit.scale)];
    else if (root) solids ??= mug ? yield* mugCollisionSolid(root) : yield* bookSolids(root);
    if (!solids?.length) return;
    const { hand, upper, lower, leg, other, hips, spine } = rig;
    const wrist = hand.getWorldPosition(new Vector3()), wristRotation = hand.getWorldQuaternion(new Quaternion());
    const orientation = wristRotation.clone().multiply(rotation), inverseRotation = orientation.clone().invert();
    const origin = hand.localToWorld(new Vector3(...fit.socketPosition)).sub(new Vector3(...fit.anchor.position).multiplyScalar(fit.scale).applyQuaternion(orientation));
    const inverseGrip = new Matrix4().compose(origin, orientation, size).invert();
    const up = spine.getWorldPosition(new Vector3()).sub(hips.getWorldPosition(new Vector3())).normalize();
    const outward = leg.getWorldPosition(new Vector3()).sub(other.getWorldPosition(new Vector3()));
    outward.addScaledVector(up, -outward.dot(up)).normalize();
    if (outward.lengthSq() < 0.9 || up.lengthSq() < 0.9) return;
    const forward = up.clone().cross(outward).normalize();
    // 캐릭터의 좌우와 모델의 위쪽 축을 써서 카메라를 돌려도 같은 원고 파지를 유지한다.
    const opening = mug && root ? mugFrontClearance(root,
      new Vector3(0, 1, 0).applyQuaternion(vrm.scene.getWorldQuaternion(new Quaternion()))
        .cross(outward).normalize().multiplyScalar(side === "right" ? 1 : -1).applyQuaternion(inverseRotation),
    ) : null;
    const shapes = opening ? [...solids, opening] : solids;
    const bounds = shapes.reduce((box, solid) => box.union(solid.bounds), new Box3());
    // 크게 확대한 연필은 끝이 치맛단 깊이 들어갈 수 있어 책과 같은 범위까지 탐색한다.
    const shiftFraction = pencil ? MathUtils.clamp((item.rig?.deltaScale ?? 1) * 0.1, 0.1, 0.22) : 0.22;
    const maxShift = metrics.avatarHeight * shiftFraction / fit.scale;
    const gripPivot = wrist.clone().applyMatrix4(inverseGrip);
    const maxTurn = pencil ? Math.PI / 6 : Math.PI / 9;
    // 기울어진 끝과 팔꿈치 가동 범위에서의 마지막 4mm 보정까지 탐색 영역에 포함한다.
    const reach = bounds.getSize(new Vector3()).length() / 2 + bounds.getCenter(new Vector3()).distanceTo(gripPivot);
    const sweep = pencil ? 2 * Math.sin(maxTurn / 2) * reach + 0.013 / fit.scale : 0;
    const surface = yield* gripBodySurface(vrm, inverseGrip, bounds.expandByScalar(maxShift + sweep), mug || pencil);
    const offset = new Vector3();
    if (!(yield* gripIntersectsBody(surface, shapes, offset))) return;
    const shoulder = upper.getWorldPosition(new Vector3()), elbow = lower.getWorldPosition(new Vector3());
    function reachableTarget(axis: Vector3, distance: number) {
      const requested = _idleScratch.vec3[1]!.copy(wrist).addScaledVector(axis, distance * fit.scale);
      return solveTwoBoneTarget(shoulder, elbow, wrist, requested, elbow)?.end ?? wrist;
    }
    const oriented = (turn: Quaternion) => turnGripSolids(
      shapes,
      gripPivot,
      _idleScratch.quat[0]!.copy(inverseRotation).multiply(turn).multiply(orientation),
    );
    type Solution = { axis: Vector3; distance: number; turn: Quaternion; shapes: GripBodyCollisionSolid[] };
    const best: { score: number; solution?: Solution } = { score: Infinity };
    const coroutineAxis = new Vector3();
    function* tryDirection(axis: Vector3, turn: Quaternion, angle: number, candidates: GripBodyCollisionSolid[]) {
      const occupied = (distance: number) => gripIntersectsBody(surface, candidates, offset.copy(reachableTarget(axis, distance))
        .sub(wrist).applyQuaternion(inverseRotation).divideScalar(fit.scale));
      const turnCost = Math.abs(angle) * metrics.hand * 0.6;
      const ceiling = Math.min(maxShift, (best.score - turnCost) / fit.scale);
      if (ceiling <= 0) return;
      let lo = 0, hi = Math.min(0.008 / fit.scale, ceiling);
      while (hi < ceiling && (yield* occupied(hi))) { lo = hi; hi = Math.min(ceiling, hi * 2); }
      if (yield* occupied(hi)) return;
      while (hi - lo > 0.001 / fit.scale) {
        const mid = 0.5 * (lo + hi);
        if (yield* occupied(mid)) lo = mid; else hi = mid;
      }
      const score = hi * fit.scale + turnCost;
      if (score < best.score) {
        best.score = score;
        best.solution = { axis: axis.clone(), distance: hi, turn: turn.clone(), shapes: candidates };
      }
    }
    const identity = new Quaternion();
    for (const lift of [0, 0.55, 1.5]) for (const yaw of [0, 40, -40, 75, -75]) {
      const angle = MathUtils.degToRad(yaw);
      coroutineAxis.copy(outward).multiplyScalar(Math.cos(angle)).addScaledVector(forward, Math.sin(angle)).addScaledVector(up, lift).normalize();
      yield* tryDirection(coroutineAxis, identity, 0, shapes);
    }
    const alternative = best.solution?.axis ?? outward;
    // 소매나 넓은 치맛단 때문에 손을 멀리 옮겨야 할 때만 작은 손목 회전과 비교한다.
    if (!mug && best.score > metrics.hand * (pencil ? 0.35 : 0.48)) {
      const wristTurn = best.score > metrics.hand * 0.75 ? maxTurn : Math.PI / 9;
      const turnAxes = [up, forward];
      if (pencil) {
        const radius = bounds.getCenter(new Vector3()).sub(gripPivot).applyQuaternion(orientation);
        for (const axis of [outward, alternative]) {
          const toward = radius.clone().cross(axis).normalize();
          if (toward.lengthSq() > 0.9 && turnAxes.every(axis => Math.abs(axis.dot(toward)) < 0.999)) turnAxes.push(toward);
        }
      }
      for (const pivotAxis of turnAxes) for (const sign of [1, -1]) {
        const angle = sign * wristTurn;
        const turn = new Quaternion().setFromAxisAngle(pivotAxis, angle);
        const candidates = oriented(turn);
        if (!(yield* gripIntersectsBody(surface, candidates, offset.set(0, 0, 0)))) {
          let lo = 0, hi = Math.abs(angle);
          while (hi - lo > MathUtils.degToRad(1)) {
            const mid = 0.5 * (lo + hi);
            const trial = new Quaternion().setFromAxisAngle(pivotAxis, mid * sign);
            if (yield* gripIntersectsBody(surface, oriented(trial), offset)) lo = mid; else hi = mid;
          }
          const score = hi * metrics.hand * 0.6;
          if (score < best.score) {
            best.score = score;
            turn.setFromAxisAngle(pivotAxis, hi * sign);
            best.solution = { axis: outward, distance: 0, turn, shapes: oriented(turn) };
          }
        } else {
          yield* tryDirection(alternative, turn, angle, candidates);
          if (!outward.equals(alternative)) yield* tryDirection(outward, turn, angle, candidates);
          if (pencil && best.score > metrics.hand * 0.85) {
            for (const yaw of [0.8, -0.8]) {
              coroutineAxis.copy(outward).addScaledVector(forward, yaw).normalize();
              yield* tryDirection(coroutineAxis, turn, angle, candidates);
            }
          }
        }
      }
    }
    const chosen = best.solution;
    if (!chosen) return;
    const targetRotation = chosen.turn.clone().multiply(wristRotation);
    const target = chosen.distance ? reachableTarget(chosen.axis, chosen.distance + 0.001 / fit.scale) : wrist.clone();
    let clear = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!applyVrmTwoBoneGrip(vrm, side, target, 1, undefined, { targetQuaternion: targetRotation, state })) break;
      const actual = hand.getWorldPosition(_idleScratch.vec3[2]!).sub(wrist).applyQuaternion(inverseRotation).divideScalar(fit.scale);
      const check = gripIntersectsBody(surface, chosen.shapes, actual);
      let result = check.next();
      while (!result.done) result = check.next();
      if (!result.value) { clear = true; break; }
      target.addScaledVector(chosen.axis, 0.004);
    }
    if (!clear) releaseVrmTwoBoneGripState(state);
  }
  function runUntil(deadline: number) {
    const pose = key();
    if (!pose.every(Number.isFinite)) { release(); return true; }
    if (!matches(pose)) {
      release();
      previous = key();
      pending = solve();
    }
    while (pending && (deadline === Infinity || performance.now() < deadline)) {
      if (pending.next().done) { pending = null; previous = key(); }
    }
    return !pending;
  }
  return { release, runUntil, run: () => { runUntil(Infinity); } };
}
