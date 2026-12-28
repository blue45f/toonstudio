import { Box3, Triangle, Vector3 } from "three";

import { studioVrmHandSupportFront } from "./studio-vrm-body-spots";
import { createStudioVrmTriangles, depthOnStudioVrmTriangle, STUDIO_VRM_TORSO } from "./studio-vrm-body-surface";
import { isStudioVrmLimbFree, moveStudioVrmLimbEnd } from "./studio-vrm-limb-end";
import { createStudioVrmFrontRig } from "./studio-vrm-pose-evaluation-rig";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

import type { StudioVrmHandSupport } from "./studio-vrm-body-spots";
import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { VRM, VRMHumanBoneName } from "@pixiv/three-vrm";

/** 자기 몸에 얹거나 기댄 손. */
export interface StudioVrmHandRest {
  readonly hand: "leftHand" | "rightHand";
  readonly on: StudioVrmHandSupport;
}

type Parts = readonly VRMHumanBoneName[];
/**
 * 살갗을 이루는 면. 모든 꼭짓점이 가운데 점에서 `reach`(m) 안에 있다. 팔(`isArm`)에서는 손을 어느 쪽으로든 뺀다. 팔짱은 한 손을
 * 반대쪽 팔 뒤로 끼우기도 하므로, 앞으로만 빼면 두 팔이 서로를 타고 넘어 올라간다. 나머지 몸에서는 앞면으로만 뺀다.
 */
interface Face {
  readonly triangle: Triangle;
  readonly middle: Vector3;
  readonly reach: number;
  readonly normal: Vector3;
  readonly isArm: boolean;
}

/** 살갗에서 이만큼(m) 안에 묻히거나 떠 있으면 얹은 것으로 본다. */
const RESTING = 0.007;
/** 손을 옮겨 보는 횟수. */
const PASSES = 10;
/** 손의 겉면 점은 이만큼까지만 고루 골라 본다. */
const HAND_POINTS = 700;

const otherHand = (hand: StudioVrmHandRest["hand"]) => (hand === "leftHand" ? "rightHand" : "leftHand");

/** 손이 닿아야 하는 부위 `touch`와, 닿지 않아도 되지만 뚫지는 말아야 하는 부위 `beside`. */
function bodyUnder({ hand, on }: StudioVrmHandRest): { readonly touch: Parts; readonly beside: Parts } {
  const [side, other] = hand === "leftHand" ? ["left", "right"] as const : ["right", "left"] as const;
  if (on === "knee") return { touch: [`${side}UpperLeg`, `${side}LowerLeg`], beside: [] };
  if (on === "waist") return { touch: [...STUDIO_VRM_TORSO], beside: [] };
  if (on === "head") return { touch: ["head"], beside: [] };
  const arm = [`${other}Shoulder`, `${other}UpperArm`, `${other}LowerArm`] as const;
  return on === "arm" ? { touch: arm, beside: [...STUDIO_VRM_TORSO, "neck"] } : { touch: [...STUDIO_VRM_TORSO], beside: ["neck", ...arm] };
}

/** `rig`가 지금 취한 자세에서 부위의 면을 재는 함수. 팔을 옮겨도 그대로인 부위는 처음 잰 면을 다시 쓴다. */
function createSkin(vrm: VRM, rig: VRM) {
  const measures = new Map<string, () => readonly Face[]>();
  return (parts: Parts, surface: "body" | "waist" = "body"): readonly Face[] => {
    const key = surface + parts.join();
    let measure = measures.get(key);
    if (!measure) {
      const visit = createStudioVrmTriangles(vrm, new Set(parts), surface);
      const isArm = parts.some((part) => part.endsWith("Arm"));
      const read = () => {
        const faces: Face[] = [];
        visit(rig, (a, b, c) => {
          const triangle = new Triangle(a, b, c);
          const middle = triangle.getMidpoint(new Vector3());
          const reach = Math.max(a.distanceTo(middle), b.distanceTo(middle), c.distanceTo(middle));
          faces.push({ triangle, middle, reach, normal: triangle.getNormal(new Vector3()), isArm });
        });
        return faces;
      };
      const still = isArm ? null : read();
      measures.set(key, measure = still ? () => still : read);
    }
    return measure();
  };
}

/** 점에서 `within`(m)보다 가까운 면 가운데 가장 가까운 면으로 가는 길. */
function wayToNearest(point: Vector3, faces: readonly Face[], within: number): Vector3 | null {
  const found = new Vector3();
  let nearest: Vector3 | null = null;
  let distance = within;
  for (const { triangle, middle, reach } of faces) {
    if (middle.distanceToSquared(point) >= (distance + reach) ** 2) continue;
    const length = triangle.closestPointToPoint(point, found).sub(point).length();
    if (length < distance) [nearest, distance] = [found.clone(), length];
  }
  return nearest;
}

/** 묻힌 점에서 겉으로 나오는 가장 짧은 길. `outward`는 몸의 앞쪽이다. `enough`(m)보다 짧게 나올 수 있으면 더 찾지 않고 null을 돌려준다. */
function wayOut(point: Vector3, faces: readonly Face[], outward: Vector3, within: number, enough: number): Vector3 | null {
  const found = new Vector3();
  let nearest: Vector3 | null = null;
  let distance = within;
  for (const { triangle, middle, reach, normal, isArm } of faces) {
    if (middle.distanceToSquared(point) >= (distance + reach) ** 2) continue;
    const length = triangle.closestPointToPoint(point, found).sub(point).length();
    if (length >= distance || found.dot(normal) <= 0 || (!isArm && found.dot(outward) <= 0)) continue;
    if (length <= enough) return null;
    [nearest, distance] = [found.clone(), length];
  }
  return nearest;
}

/**
 * 겉면 안에 든 점과 `outward`로 처음 나오는 면까지의 거리를 깊은 것부터 돌려준다. 안쪽에 있으면 그쪽으로 가며 들어가는 면보다
 * 나오는 면을 더 많이 만난다.
 */
function pointsInside(points: readonly Vector3[], faces: readonly Face[], outward: Vector3): { readonly point: Vector3; readonly ahead: number }[] {
  const across = new Vector3(0, 1, 0).cross(outward);
  if (across.lengthSq() < 0.01) across.set(1, 0, 0).cross(outward);
  const right = across.normalize();
  const up = outward.clone().cross(right);
  const flat = (point: Vector3, target = new Vector3()) => target.set(point.dot(right), point.dot(up), point.dot(outward));
  const lines = points.map((point) => ({ point, at: flat(point), layers: 0, ahead: Infinity })).sort((one, other) => one.at.x - other.at.x);
  const { min, max } = new Box3().setFromPoints(lines.map(({ at }) => at));
  const [middleAt, a, b, c] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (const { triangle, middle, reach } of faces) {
    flat(middle, middleAt);
    if (middleAt.x + reach < min.x || middleAt.x - reach > max.x || middleAt.y + reach < min.y || middleAt.y - reach > max.y || middleAt.z + reach < min.z) continue;
    flat(triangle.a, a);
    flat(triangle.b, b);
    flat(triangle.c, c);
    const last = Math.max(a.x, b.x, c.x);
    const first = Math.min(a.x, b.x, c.x);
    const isOut = (b.x - a.x) * (c.y - a.y) > (c.x - a.x) * (b.y - a.y);
    let [low, high] = [0, lines.length];
    while (low < high) {
      const half = (low + high) >> 1;
      if (lines[half]!.at.x < first) low = half + 1;
      else high = half;
    }
    for (let index = low; index < lines.length && lines[index]!.at.x <= last; index += 1) {
      const line = lines[index]!;
      const depth = depthOnStudioVrmTriangle(a, b, c, line.at.x, line.at.y);
      if (depth === null || depth <= line.at.z) continue;
      line.layers += isOut ? 1 : -1;
      if (isOut) line.ahead = Math.min(line.ahead, depth - line.at.z);
    }
  }
  return lines.filter(({ layers }) => layers > 0).sort((one, other) => other.ahead - one.ahead);
}

/** 손이 살갗에 얹히려면 갈 거리와 방향. 이미 얹혔거나 잴 몸이 없으면 null이다. */
function wayToRest(points: readonly Vector3[], skin: ReturnType<typeof createSkin>, rig: VRM, rest: StudioVrmHandRest): Vector3 | null {
  const { touch, beside } = bodyUnder(rest);
  const around = new Box3().setFromPoints([...points]);
  const isNear = (within: number) => ({ middle, reach }: Face) => around.distanceToPoint(middle) < within + reach;
  let nearby = skin(touch, rest.on === "waist" ? "waist" : "body");
  const solid = beside.length > 0 ? [...nearby, ...skin(beside)] : nearby;
  const outward = studioVrmHandSupportFront(rig, rest.on, rest.hand);
  const inside = pointsInside(points, solid, outward);
  if (inside.length > 0) {
    const exits = solid.filter(isNear(inside[0]!.ahead));
    let deepest: Vector3 | null = null;
    for (const { point, ahead } of inside) {
      const least: number = deepest?.length() ?? RESTING;
      // 이보다 뒤의 점은 더 얕게 묻혔다.
      if (ahead <= least) break;
      deepest = wayOut(point, exits, outward, ahead * 1.01, least) ?? deepest;
    }
    if (deepest) return deepest;
  }
  let gap: Vector3 | null = null;
  for (const point of points) {
    const nearer = wayToNearest(point, nearby, gap?.length() ?? Infinity);
    if (nearer) nearby = nearby.filter(isNear((gap = nearer).length()));
  }
  return gap && gap.length() > RESTING ? gap : null;
}

/**
 * 손을 몸에 얹은 자세를 지금 캐릭터에 맞춘다. 몸이 두꺼우면 손이 살을 뚫고, 가늘면 뜬다. 묻힌 손은 가장 얕은 쪽으로 빼고 뜬 손은 가장
 * 가까운 살갗까지 옮기므로, 이미 얹혀 있는 손은 그대로다. 손바닥이 향한 쪽은 바꾸지 않는다. 잠근 팔은 고른 자세와 다른 곳에 있으므로,
 * 그 팔은 옮기지도 않고 반대쪽 손이 얹으러 가지도 않는다.
 */
export function restStudioVrmHands(
  vrm: VRM | null | undefined,
  { bones, fingerEdits }: { readonly bones: PoseBoneMap; readonly fingerEdits?: FingerRotationMap },
  rests: readonly StudioVrmHandRest[],
  lockedBones: readonly string[] = [],
): PoseBoneMap {
  const free = rests.filter(({ hand, on }) => (
    isStudioVrmLimbFree(hand, lockedBones) && (on !== "arm" || isStudioVrmLimbFree(otherHand(hand), lockedBones))
  ));
  if (!vrm?.scene || free.length === 0) return bones;
  const rig = createStudioVrmFrontRig(vrm);
  const show = (next: PoseBoneMap) => {
    applyPoserVisualState(rig, { bones: next, fingerEdits, yOffset: 0 });
    return next;
  };
  const skin = createSkin(vrm, rig);
  const hands = free.map((rest) => ({ rest, visit: createStudioVrmTriangles(vrm, new Set([rest.hand])) }));
  let pose = show(bones);
  let rested = pose;
  let least = Infinity;
  // 서로의 팔에 얹은 두 손은 한 손을 옮기면 다른 손이 다시 어긋난다. 가장 어긋난 손부터 하나씩 옮기며 가장 덜 어긋난 자세를 고른다.
  for (let pass = 0; pass <= PASSES; pass += 1) {
    const ways = hands.flatMap(({ rest, visit }) => {
      const corners = new Set<Vector3>();
      visit(rig, (a, b, c) => { corners.add(a).add(b).add(c); });
      const every = Math.ceil(corners.size / HAND_POINTS);
      const way = wayToRest([...corners].filter((_, index) => index % every === 0), skin, rig, rest);
      return way ? [{ hand: rest.hand, way, off: way.length() }] : [];
    });
    const worst = ways.reduce<(typeof ways)[number] | null>((most, one) => (most && most.off >= one.off ? most : one), null);
    if (!worst) return pose;
    if (worst.off < least) [rested, least] = [pose, worst.off];
    const wrist = rig.humanoid.getNormalizedBoneNode(worst.hand)!.getWorldPosition(new Vector3());
    pose = show({ ...pose, ...moveStudioVrmLimbEnd(rig, worst.hand, wrist.add(worst.way)) });
  }
  return rested;
}
