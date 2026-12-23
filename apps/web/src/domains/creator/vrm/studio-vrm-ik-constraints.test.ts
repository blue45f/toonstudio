import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  canCommitStudioVrmIkResult,
  enabledStudioVrmIkPolesSceneLocal,
  enabledStudioVrmIkTargetsWorld,
  mirrorStudioVrmIkConstraints,
  parseStudioVrmIkConstraints,
  releaseUnreachedStudioVrmIkConstraints,
  studioVrmSceneLocalPointToWorld,
  studioVrmWorldPointToSceneLocal,
  turnStudioVrmIkConstraints,
  upsertStudioVrmIkConstraint,
} from "./studio-vrm-ik-constraints";

import type { StudioVrmFullBodyIkResult } from "./studio-vrm-full-body-ik";
import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import type { StudioVrmUserIkResult } from "./studio-vrm-user-ik";

const leftHand: StudioVrmIkConstraint = {
  effector: "leftHand",
  enabled: true,
  locked: true,
  target: [-0.5, 1.25, 0.2],
  pole: [-0.8, 1.1, 0.35],
};

describe("studio-vrm-ik-constraints", () => {
  it("strictly parses exact unique constraints in canonical effector order", () => {
    expect(parseStudioVrmIkConstraints([
      { ...leftHand, effector: "rightFoot", pole: null },
      leftHand,
    ])?.map((constraint) => constraint.effector)).toEqual(["leftHand", "rightFoot"]);
    expect(parseStudioVrmIkConstraints([leftHand, leftHand])).toBeNull();
    expect(parseStudioVrmIkConstraints([{ ...leftHand, future: true }])).toBeNull();
    expect(parseStudioVrmIkConstraints([{ ...leftHand, target: [0, Number.NaN, 0] }])).toBeNull();
    expect(parseStudioVrmIkConstraints([{ ...leftHand, target: [10_001, 0, 0] }])).toBeNull();
  });

  it("keeps canvas-scene targets stable across avatar root, yaw, and body-scale edits", () => {
    const parent = new THREE.Group();
    parent.position.set(2, -1, 3);
    parent.rotation.set(0.1, -0.2, 0.05);
    const scene = new THREE.Group();
    scene.position.set(0.75, 1.1, -0.4);
    scene.rotation.y = Math.PI / 3;
    scene.scale.set(0.85, 1.25, 0.85);
    parent.add(scene);
    parent.updateMatrixWorld(true);

    const local = [-0.45, 1.3, 0.15] as const;
    const world = studioVrmSceneLocalPointToWorld(parent, local);
    expect(world).not.toBeNull();
    const roundTrip = studioVrmWorldPointToSceneLocal(parent, world!);
    expect(roundTrip).not.toBeNull();
    roundTrip?.forEach((coordinate, index) => expect(coordinate).toBeCloseTo(local[index]!, 10));

    scene.position.set(-1, 0.25, 2);
    scene.rotation.y = -Math.PI / 4;
    scene.scale.set(1.4, 0.7, 1.4);
    parent.updateMatrixWorld(true);
    const movedWorld = studioVrmSceneLocalPointToWorld(parent, local);
    movedWorld?.forEach((coordinate, index) => expect(coordinate).toBeCloseTo(world![index]!, 10));
    const movedRoundTrip = studioVrmWorldPointToSceneLocal(parent, movedWorld!);
    movedRoundTrip?.forEach((coordinate, index) => expect(coordinate).toBeCloseTo(local[index]!, 10));
  });

  it("캐릭터를 돌리면 고정점과 방향점도 몸에 붙은 자리 그대로 따라 돈다", () => {
    const character = new THREE.Group();
    character.position.set(0.75, 1.1, -0.4);
    character.rotation.y = 0.3;
    const onBody = (point: readonly [number, number, number]) => character.worldToLocal(new THREE.Vector3(...point)).toArray();
    const foot: StudioVrmIkConstraint = { ...leftHand, effector: "rightFoot", pole: null };
    character.updateMatrixWorld(true);
    const before = [onBody(leftHand.target), onBody(leftHand.pole!), onBody(foot.target)];

    const turned = turnStudioVrmIkConstraints([leftHand, foot], 2.1, [0.75, 1.1, -0.4]);
    character.rotation.y += 2.1;
    character.updateMatrixWorld(true);
    [onBody(turned[0]!.target), onBody(turned[0]!.pole!), onBody(turned[1]!.target)].forEach((point, index) => {
      point.forEach((coordinate, axis) => expect(coordinate).toBeCloseTo(before[index]![axis]!, 10));
    });
    expect(turned[1]).toMatchObject({ effector: "rightFoot", enabled: true, locked: true, pole: null });
    expect(leftHand.target).toEqual([-0.5, 1.25, 0.2]);
  });

  it("requires convergence only for full-body IK commit candidates", () => {
    expect(canCommitStudioVrmIkResult({} as StudioVrmUserIkResult)).toBe(true);
    expect(canCommitStudioVrmIkResult({
      constraints: [],
      converged: true,
    } as unknown as StudioVrmFullBodyIkResult)).toBe(true);
    expect(canCommitStudioVrmIkResult({
      constraints: [],
      converged: false,
    } as unknown as StudioVrmFullBodyIkResult)).toBe(false);
  });

  it("mirrors only the requested limb scope and exchanges target/pole ownership", () => {
    const rightFoot: StudioVrmIkConstraint = {
      effector: "rightFoot",
      enabled: false,
      locked: false,
      target: [0.25, 0, -0.1],
      pole: [0.4, 0.5, -0.2],
    };
    expect(mirrorStudioVrmIkConstraints([leftHand, rightFoot], "arms")).toEqual([
      {
        ...leftHand,
        effector: "rightHand",
        target: [0.5, 1.25, 0.2],
        pole: [0.8, 1.1, 0.35],
      },
      rightFoot,
    ]);
    expect(mirrorStudioVrmIkConstraints([leftHand, rightFoot], "legs")).toEqual([
      leftHand,
      {
        ...rightFoot,
        effector: "leftFoot",
        target: [-0.25, 0, -0.1],
        pole: [-0.4, 0.5, -0.2],
      },
    ]);
  });

  it("releases only the held pins a chosen pose cannot reach", () => {
    const rightHand: StudioVrmIkConstraint = { ...leftHand, effector: "rightHand", target: [0.5, 1.25, 0.2] };
    const looseFoot: StudioVrmIkConstraint = { effector: "leftFoot", enabled: true, locked: false, target: [0, 0, 0], pole: null };
    const switchedOffFoot: StudioVrmIkConstraint = { ...looseFoot, effector: "rightFoot", enabled: false, locked: true };
    const pins = [leftHand, rightHand, looseFoot, switchedOffFoot];
    const solved = (residuals: Partial<Record<StudioVrmIkConstraint["effector"], number>>) => ({
      constraints: Object.entries(residuals).map(([effector, residual]) => ({ effector, residual })),
    }) as unknown as StudioVrmFullBodyIkResult;

    // 2 mm까지는 닿은 것이다. 유지하지 않거나 꺼 둔 발은 닿지 못해도 남긴다.
    expect(releaseUnreachedStudioVrmIkConstraints(pins, solved({ leftHand: 0.002, rightHand: 0.0021, leftFoot: 0.3 })))
      .toEqual([leftHand, looseFoot, switchedOffFoot]);
    // 손은 모두 닿았는데 바닥에 붙인 발 때문에 풀지 못했다. 유지하던 고정점을 다 풀어야 자세를 입힐 수 있다.
    expect(releaseUnreachedStudioVrmIkConstraints(pins, solved({ leftHand: 0, rightHand: 0, rightFoot: 0.3 })))
      .toEqual([looseFoot, switchedOffFoot]);
  });

  it("updates a single pin and exposes enabled targets only", () => {
    const disabled = { ...leftHand, enabled: false };
    const updated = upsertStudioVrmIkConstraint([disabled], {
      ...leftHand,
      target: [-0.25, 1.4, 0.1],
    });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.target).toEqual([-0.25, 1.4, 0.1]);

    const scene = new THREE.Group();
    scene.updateMatrixWorld(true);
    expect(enabledStudioVrmIkTargetsWorld(scene, [disabled])).toEqual({});
    expect(enabledStudioVrmIkTargetsWorld(scene, updated)).toEqual({
      leftHand: [-0.25, 1.4, 0.1],
    });
    expect(enabledStudioVrmIkPolesSceneLocal([disabled])).toEqual({});
    const poles = enabledStudioVrmIkPolesSceneLocal(updated);
    expect(poles).toEqual({ leftHand: leftHand.pole });
    expect(poles.leftHand).not.toBe(leftHand.pole);
  });
});
