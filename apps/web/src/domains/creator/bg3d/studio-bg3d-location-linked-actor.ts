import { Vector3, type Camera, type Object3D } from "three";
import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";
import { studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import type { StudioBg3dCameraFramingBounds } from "./studio-bg3d-camera-framing";
import { readStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { studioSixPassActorForObject } from "./studio-bg3d-six-pass-cast";
import { measureStudioBg3dVrmSoles } from "./studio-bg3d-vrm-sole";
import type { SettingSubject } from "./studio-stage-setting-clearance";

type Actor = StudioShared3dCharacterSource;
export interface LinkedActorViewHost {
  readonly captureRef?: { readonly current: { readonly camera?: Camera | null } | null };
}
type Host = LinkedActorViewHost;

export interface LocationActorContact {
  readonly subject: SettingSubject;
  readonly bounds: StudioBg3dCameraFramingBounds;
  readonly contacts: readonly [Vector3, Vector3];
  readonly clearance: number;
}

/** userData는 파일에서 올 수 있다. 연결 원본과 배치가 일치하는 렌더러 등록 인물 하나만 허용한다. */
export function mountedLinkedStageActor(h: Host, actor: Pick<Actor, "elementId" | "sourceHash" | "placementHash">) {
  const actors: Object3D[] = [];
  h.captureRef?.current?.camera?.parent?.traverseVisible(object => {
    if (object.userData.studioShared3dCharacterElementId !== actor.elementId) return;
    const bound = studioSixPassActorForObject(object);
    if (bound?.elementId === actor.elementId && bound.sourceHash === actor.sourceHash
      && bound.placementHash === actor.placementHash && readStagePortraitRig(object)) actors.push(object);
  });
  return actors.length === 1 ? actors[0] : undefined;
}

function measureSoles(root: Object3D, humanoid: ReturnType<typeof readStagePortraitRig>, compatibility: Actor["compatibility"]) {
  const wardrobe = compatibility.appearanceProjection.wardrobe;
  const shoes = wardrobe.status === "supported" && wardrobe.slots.some(slot => slot.slot === "shoes");
  return { shoes, soles: measureStudioBg3dVrmSoles({ scene: root, humanoid }, shoes) };
}

/** 원점이 바닥에서 높아도 화면에 그려진 발이 1cm 안으로 바닥에 닿는지 잰다. 아직 화면에 없는 인물은 닿았다고 보지 않는다. */
export function linkedStageActorFeetOnFloor(h: Host, actor: Pick<Actor, "elementId" | "sourceHash" | "placementHash" | "compatibility">) {
  const root = mountedLinkedStageActor(h, actor);
  if (!root) return false;
  const { left, right } = measureSoles(root, readStagePortraitRig(root), actor.compatibility).soles;
  return left !== null && right !== null && Math.abs(Math.min(left.point.y, right.point.y)) < 0.01;
}

/** 장면을 불러오는 동안에는 골격만 대조한다. 변형된 피부와 덧신은 배치를 계산할 때 한 번 잰다. */
export function captureLocationActor(h: Host, actor: Actor) {
  const root = mountedLinkedStageActor(h, actor);
  const rig = root && readStagePortraitRig(root);
  if (!root || !rig || studioShared3dCharacterStageTransformHash(actor.stageTransform) !== actor.placementHash) return;
  const head = rig.getRawBoneNode("head"), chest = rig.getRawBoneNode("chest"), hips = rig.getRawBoneNode("hips");
  const left = rig.getRawBoneNode("leftHand"), right = rig.getRawBoneNode("rightHand");
  const leftFoot = rig.getRawBoneNode("leftFoot"), rightFoot = rig.getRawBoneNode("rightFoot");
  if (!head || !chest || !hips || !left || !right || !leftFoot || !rightFoot) return;
  const joints = [root, head, chest, hips, left, right, leftFoot, rightFoot];
  const transforms = () => joints.flatMap(joint => {
    joint.updateWorldMatrix(true, false);
    return joint.matrixWorld.toArray();
  });
  const initial = transforms();
  if (!initial.every(Number.isFinite)) return;
  const current = () => mountedLinkedStageActor(h, actor) === root && readStagePortraitRig(root) === rig
    && transforms().every((value, index) => value === initial[index]);
  const measure = (): LocationActorContact | undefined => {
    if (!current()) return;
    const { shoes, soles } = measureSoles(root, rig, actor.compatibility);
    if (!soles.left || !soles.right || shoes && (!soles.left.projected || !soles.right.projected)) return;
    const contacts = [soles.left.point, soles.right.point] as const;
    const [a, b] = contacts;
    const feet = a.clone().lerp(b, 0.5).setY(Math.min(a.y, b.y));
    const point = (node: Object3D) => node.getWorldPosition(new Vector3());
    const subject = { feet, head: point(head), chest: point(chest), hips: point(hips), hands: [point(left), point(right)] };
    const height = subject.head.y - feet.y;
    // 한쪽 발을 든 포즈나 착석 동작을 서 있는 인물로 추정하지 않는다.
    if (Math.abs(a.y - b.y) > 0.045 || !(height > 0) || subject.hips.y < feet.y + height * 0.35
      || ![subject.head, subject.hips, subject.chest, ...subject.hands].every(point => soles.bounds.containsPoint(point))) return;
    const bounds = { min: soles.bounds.min.toArray(), max: soles.bounds.max.toArray() };
    return { subject, bounds, contacts, clearance: shoes ? 0.006 : 0 };
  };
  return { current, measure };
}
