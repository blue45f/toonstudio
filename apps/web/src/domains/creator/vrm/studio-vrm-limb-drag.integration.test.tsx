// @vitest-environment jsdom
/**
 * 손·발을 끌거나 관절 하나를 고칠 때 팔다리가 사람처럼 접히는지, 실제 캐릭터의 화면 위치로 확인한다.
 * 라이브러리 캐릭터 대부분인 VRM 0.x는 관절이 -Z를 앞으로 여겨 한계의 앞뒤가 뒤집히기 쉬우므로 두 판을 모두 돌린다.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { lowestStudioVrmBodyHeight, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { differences, openStudio, type Studio } from "./studio-vrm-pose-history.test-fixture";
import { StudioVrmPoserPanelBodyB } from "./StudioVrmPoserPanelBodyB";

import type { StudioHumanoidBoneName } from "./humanoid-bones";
import type { StudioVrmUserIkEffector } from "./studio-vrm-user-ik";

const CHARACTERS = [["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]] as const;
const EFFECTORS = ["leftHand", "rightHand", "leftFoot", "rightFoot"] as const;
type Point = readonly [x: number, y: number, z: number];

const at = ({ vrm }: Studio, name: StudioHumanoidBoneName) => {
  vrm.scene.updateMatrixWorld(true);
  return vrm.humanoid.getNormalizedBoneNode(name)!.getWorldPosition(new Vector3());
};
const pose = (studio: Studio, id: string) => act(() => { studio.h().handlePoseSelect(id); });
const chainOf = (effector: StudioVrmUserIkEffector) => {
  const side = effector.startsWith("left") ? "left" : "right";
  const limb = effector.endsWith("Hand") ? "Arm" : "Leg";
  return { upper: `${side}Upper${limb}`, lower: `${side}Lower${limb}` } as const;
};
/** 손·발을 `target`까지 끌고, 끈 곳에서 벗어난 거리(cm)와 어깨·고관절 한계에 걸렸는지를 넘긴다. 끝나면 되돌린다. */
const draggedTo = <T,>(studio: Studio, effector: StudioVrmUserIkEffector, target: Vector3, look: (miss: number, limited: boolean) => T): T => {
  let limited = false;
  act(() => {
    const result = studio.h().previewJointHandleIk(effector, [target.x, target.y, target.z]);
    expect(result).not.toBeNull();
    limited = result!.limited;
  });
  const seen = look(at(studio, effector).distanceTo(target) * 100, limited);
  act(() => { studio.h().handleJointHandleIkRollback(effector); });
  return seen;
};
const dragged = <T,>(studio: Studio, effector: StudioVrmUserIkEffector, by: Point, look: (miss: number, limited: boolean) => T): T => (
  draggedTo(studio, effector, at(studio, effector).add(new Vector3(...by)), look)
);
/** 어깨–손(골반–발)을 잇는 선에서 팔꿈치(무릎)가 튀어나온 방향. */
const bendDirection = (studio: Studio, effector: StudioVrmUserIkEffector) => {
  const { upper, lower } = chainOf(effector);
  const start = at(studio, upper);
  const axis = at(studio, effector).sub(start).normalize();
  const out = at(studio, lower).sub(start);
  return out.addScaledVector(axis, -out.dot(axis)).normalize();
};
const straightArms = { leftUpperArm: { rotation: [0, 0, 0] }, leftLowerArm: { rotation: [0, 0, 0] }, rightUpperArm: { rotation: [0, 0, 0] }, rightLowerArm: { rotation: [0, 0, 0] } } as const;

describe.each(CHARACTERS)("%s 캐릭터의 팔다리", (_version, model) => {
  it("선 자세에서 발을 끌면 무릎이 앞으로 접히며 발이 끈 곳에 온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const id of ["default", "point", "cheer", "xp_kick"]) {
      pose(studio, id);
      for (const by of [[0, 0.12, 0], [0, 0.2, 0.15], [0, 0.12, -0.12]] as const) {
        dragged(studio, "leftFoot", by, (miss) => {
          expect(miss, `${id} 발 ${by.join(",")}`).toBeLessThan(1);
          // 발차기의 디딤발은 바깥으로 40°쯤 돌아가 있어, 무릎도 그쪽을 향한다.
          expect(bendDirection(studio, "leftFoot").z, `${id} 무릎 방향`).toBeGreaterThan(0.6);
        });
      }
    }
  });

  it("무릎을 굽힌 자세와 팔을 접은 자세에서도 손·발이 끈 곳에 온다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const missed: string[] = [];
    for (const id of ["run", "crossArms", "xp_chin_rest", "pray", "salute"]) {
      pose(studio, id);
      for (const effector of EFFECTORS) for (const by of [[0, 0.06, 0.06], [0.06, 0, 0.06], [-0.06, 0.06, 0]] as const) {
        const { upper, lower } = chainOf(effector);
        const [start, middle, end] = [at(studio, upper), at(studio, lower), at(studio, effector)];
        // 팔다리 길이로 닿지 않는 곳은 뺀다. 어깨가 더 돌지 못하는 곳에서는 조금 못 미친다.
        if (end.clone().add(new Vector3(...by)).distanceTo(start) > start.distanceTo(middle) + middle.distanceTo(end)) continue;
        dragged(studio, effector, by, (miss, limited) => {
          if (miss > (limited ? 4 : 0.1)) missed.push(`${id} ${effector} ${by.join(",")}: ${miss.toFixed(1)}cm`);
        });
      }
    }
    expect(missed).toEqual([]);
  });

  it("핸들을 제자리에 두면 팔다리가 움직이지 않는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const id of ["crossArms", "xp_chin_rest", "pray", "xp_sit_floor"]) {
      pose(studio, id);
      const before = studio.shown();
      for (const effector of EFFECTORS) {
        dragged(studio, effector, [0, 0, 0], (miss) => {
          expect(miss, `${id} ${effector}`).toBeLessThan(0.01);
          // 완전히 곧은 다리는 접히는 면을 잃지 않게 0.2°만큼 굽혀 둔다.
          expect(Math.max(0, ...Object.values(differences(before, studio.shown()))), `${id} ${effector}`).toBeLessThan(0.2);
        });
      }
    }
  });

  it("손을 머리 위까지, 발을 얼굴 앞까지 들어 올리는 동안 팔꿈치와 무릎이 튀지 않는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const [effector, last] of [["leftHand", 180], ["leftFoot", 150]] as const) {
      pose(studio, "default");
      const { upper, lower } = chainOf(effector);
      const start = at(studio, upper);
      const reach = (start.distanceTo(at(studio, lower)) + at(studio, lower).distanceTo(at(studio, effector))) * 0.8;
      let before: Vector3 | null = null;
      // 앞으로 5°씩 들어 올린다. 0°는 아래, 90°는 정면, 180°는 머리 위다.
      for (let degrees = 0; degrees <= last; degrees += 5) {
        const angle = degrees * Math.PI / 180;
        const target = start.clone().add(new Vector3(0, -Math.cos(angle), Math.sin(angle)).multiplyScalar(reach));
        act(() => { studio.h().previewJointHandleIk(effector, [target.x, target.y, target.z]); });
        const [middle, end] = [at(studio, lower), at(studio, effector)];
        const where = `${effector} ${degrees}°`;
        if (before) expect(middle.distanceTo(before) * 100, `${where} 튐`).toBeLessThan(5);
        before = middle;
        // 어깨·골반이 더 돌지 못하는 높이에서는 목표에 못 미친 채 멈춘다.
        if (degrees <= (effector === "leftHand" ? 140 : 60)) expect(end.distanceTo(target) * 100, where).toBeLessThan(0.1);
        if (effector === "leftFoot") expect(end.z, `${where} 발이 몸 앞에 있다`).toBeGreaterThan(start.z - 0.01);
        else if (degrees >= 30 && degrees <= 120) expect(bendDirection(studio, effector).y, `${where} 팔꿈치가 처진다`).toBeLessThan(0);
      }
      act(() => { studio.h().handleJointHandleIkRollback(effector); });
    }
  });

  it("이미 깊이 앉은 자세에서도 발이 끈 곳을 따라오고, 놓은 뒤에는 되돌리고 다시 실행해도 밀리지 않는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    // 허벅지가 처음부터 저항 구간에 들어가 있는 자세들이다. 고치기 전에는 4~11cm 모자랐다.
    for (const [id, effector, by] of [
      ["crouch", "rightFoot", [0, 0.12, 0]], ["crouch", "rightFoot", [0, 0, 0.12]], ["xp_sad_sit", "rightFoot", [0, 0.12, 0]],
    ] as const) {
      pose(studio, id);
      dragged(studio, effector, by, (miss) => expect(miss, `${id} ${by.join(",")}`).toBeLessThan(3));
    }

    pose(studio, "crouch");
    const other = at(studio, "leftFoot");
    act(() => {
      studio.h().previewJointHandleIk("leftFoot", [other.x, other.y, other.z]);
      studio.h().handleJointHandleIkCommit("leftFoot", [other.x, other.y, other.z]);
    });
    await studio.settle();
    // 왼발을 고정했으므로 이번에는 온몸을 함께 푸는 길로 간다. 닿지 않는 곳까지 끌어 끝 한계에서 멈추게 한다.
    dragged(studio, "rightFoot", [0, 0.12, 0], (miss) => expect(miss, "왼발을 고정한 채").toBeLessThan(3));
    const far = at(studio, "rightFoot").add(new Vector3(0, 0.3, 0));
    act(() => { studio.h().previewJointHandleIk("rightFoot", [far.x, far.y, far.z]); });
    const stopped = studio.shown();
    act(() => { studio.h().handleJointHandleIkCommit("rightFoot", [far.x, far.y, far.z]); });
    await studio.settle();
    expect(differences(stopped, studio.shown()), "놓은 뒤").toEqual({});
    await studio.undo();
    await studio.redo();
    expect(differences(stopped, studio.shown()), "되돌리고 다시 실행한 뒤").toEqual({});
  }, 60_000);

  it("손·발을 놓으면 끌던 자세 그대로 멈춘다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    // 두 번째는 팔짱 낀 손을 더 안쪽으로 당겨 어깨가 먼저 멈추는 경우다.
    for (const [id, effector, by] of [
      ["default", "leftHand", [0.05, 0.2, 0.25]], ["crossArms", "leftHand", [-0.12, 0, 0]], ["default", "leftFoot", [0, 0.2, 0.15]],
    ] as const) {
      pose(studio, id);
      const spot = at(studio, effector).add(new Vector3(...by));
      const target: Point = [spot.x, spot.y, spot.z];
      act(() => { studio.h().previewJointHandleIk(effector, target); });
      const dropped = studio.shown();
      act(() => { studio.h().handleJointHandleIkCommit(effector, target); });
      await studio.settle();
      expect(differences(dropped, studio.shown()), `${id} ${effector}`).toEqual({});
      await studio.undo(); // 다음 경우에 고정점이 남지 않게 되돌린다.
    }
  });

  it("「발 접지·균형 맞춤」은 밑창을 바닥에 붙이고, 양발을 고정한 채 손을 끌어도 떨어지지 않는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    const soles = () => {
      const surface = sampleStudioVrmBodySurface(studio.vrm);
      return (["leftFoot", "rightFoot"] as const).map((foot) => lowestStudioVrmBodyHeight(surface, foot)! * 100);
    };
    pose(studio, "default");
    act(() => { studio.h().setCustomYOffset(0.2); });
    await studio.settle();
    expect(Math.min(...soles())).toBeGreaterThan(15);
    act(() => { studio.h().handleGroundAndBalancePose(); });
    await studio.settle();
    expect(Math.min(...soles())).toBeCloseTo(0, 0);
    act(() => { studio.h().handleGroundAndBalancePose(); });
    expect(studio.h().jointHandleStatus).toContain("이미 바닥에 접지되어 있고");

    act(() => { studio.h().setFullBodyIkEnabled(true); studio.h().setFootPlantEnabled(true); });
    for (const by of [[0, 0.05, 0.1], [0, -0.15, 0.1]] as const) {
      const hand = at(studio, "leftHand").add(new Vector3(...by));
      act(() => { studio.h().previewJointHandleIk("leftHand", [hand.x, hand.y, hand.z]); });
      act(() => { studio.h().handleJointHandleIkCommit("leftHand", [hand.x, hand.y, hand.z]); });
      await studio.settle();
      expect(at(studio, "leftHand").distanceTo(hand) * 100, `손 ${by.join(",")}`).toBeLessThan(1);
      for (const sole of soles()) expect(Math.abs(sole), `밑창 ${by.join(",")}`).toBeLessThan(1.5);
    }
  });

  it("「발 접지·균형 맞춤」은 이미 균형 잡힌 자세를 밀지 않고, 맞출 수 없는 자세는 그대로 둔 채 까닭을 말한다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const [id, says] of [
      ["xp_sit_floor", "이미 바닥에 접지되어 있고"], ["xp_lying_down", "이미 바닥에 접지되어 있고"], ["xp_bow_deep", "이미 바닥에 접지되어 있고"],
      ["xp_chair_sit", "이미 바닥에 접지되어 있고"], ["run", "균형을 맞출 수 없어요"], ["xp_kick", "균형을 맞출 수 없어요"],
    ] as const) {
      pose(studio, id);
      await studio.settle();
      const chosen = [studio.shown(), studio.h().poseTranslations, studio.h().customYOffset, studio.history()];
      act(() => { studio.h().handleGroundAndBalancePose(); });
      await studio.settle();
      expect([studio.shown(), studio.h().poseTranslations, studio.h().customYOffset, studio.history()], id).toEqual(chosen);
      expect(studio.h().jointHandleStatus, id).toContain(says);
    }
  });

  it("다듬은 결과를 누른 단추 바로 밑에서 알리고, 자세가 또 바뀌면 거둔다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().handlePanelTabChange("pose"); });
    pose(studio, "default");
    await studio.settle();
    const panel = render(<StudioVrmPoserPanelBodyB h={studio.h()} />);
    screen.getByText(/^관절 미세 조정/u).closest("details")!.open = true;
    const button = (name: string) => screen.getByRole("button", { name });
    const below = () => button("발 접지·균형 맞춤").nextElementSibling!;
    const after = async (step: () => void) => {
      step();
      await studio.settle();
      panel.rerender(<StudioVrmPoserPanelBodyB h={studio.h()} />);
      return studio.h().jointHandleStatus;
    };
    for (const [name, change] of [
      ["다른 자세", () => studio.h().handlePoseSelect("xp_bow_deep")],
      ["좌우 반전", () => studio.h().handleMirrorPose("arms")],
      ["관절 조절기", () => studio.h().handleBoneRotationChange("leftLowerArm", 1, 20)],
      ["높이 조절기", () => studio.h().handleYOffsetChange(studio.h().customYOffset + 0.1)],
      ["실행 취소", () => studio.h().doUndo()],
    ] as const) {
      const message = await after(() => fireEvent.click(button("발 접지·균형 맞춤")));
      expect(message, name).toContain("접지");
      expect(below().textContent, name).toBe(message);
      expect(await after(() => act(() => { change(); })), name).toBe("");
      expect(below().textContent, name).toBe("팔만 반전");
    }
    const message = await after(() => fireEvent.click(button("포즈 자연스럽게")));
    expect(message).not.toBe("");
    expect(below().textContent).toBe(message);
    // 소리로는 관절 핸들 카드의 상태 줄이 읽는다. 같은 말을 두 번 읽지 않게 한다.
    expect(below().getAttribute("aria-hidden")).toBe("true");
  });

  it("곧게 편 팔을 끌면 두 팔꿈치가 똑같이 뒤와 아래로 나간다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    act(() => { studio.h().setCustomBones(straightArms); });
    const elbows = (["leftHand", "rightHand"] as const).map((effector) => {
      const inward = effector === "leftHand" ? -0.12 : 0.12;
      return dragged(studio, effector, [inward, 0, 0.12], (miss) => {
        expect(miss, effector).toBeLessThan(1);
        return bendDirection(studio, effector);
      });
    });
    for (const elbow of elbows) { expect(elbow.y).toBeLessThan(-0.2); expect(elbow.z).toBeLessThan(-0.2); }
    expect(elbows[0]!.clone().multiply(new Vector3(-1, 1, 1)).distanceTo(elbows[1]!)).toBeLessThan(0.05);
  });

  it("무릎 슬라이더는 종아리가 뒤로 접히는 쪽으로만 열린다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    pose(studio, "cheer");
    const kneeBehindFoot = () => at(studio, "leftLowerLeg").z - at(studio, "leftFoot").z;
    const shinWith = (degrees: number) => {
      act(() => { studio.h().handleBoneRotationChange("leftLowerLeg", 0, degrees); });
      return kneeBehindFoot();
    };
    const [one, other] = [shinWith(90), shinWith(-90)];
    expect(Math.max(one, other), "접히는 쪽").toBeGreaterThan(0.3);
    expect(Math.min(one, other), "꺾이는 쪽").toBeGreaterThan(-0.1);
  });

  it("팔을 접은 자세에서 팔꿈치 값을 그대로 다시 넣거나 1°만 돌려도 팔이 펴지지 않는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const id of ["crossArms", "xp_chin_rest", "xp_archer"]) {
      pose(studio, id);
      const before = studio.shown();
      for (const bone of ["leftLowerArm", "rightLowerArm"] as const) {
        act(() => {
          studio.h().handleViewportJointRotationGesture(bone, [0, 0, 0], "start");
          studio.h().handleViewportJointRotationGesture(bone, [1, 0, 0], "move");
          studio.h().handleViewportJointRotationGesture(bone, [1, 0, 0], "end");
        });
        const { [bone]: turned = 0, ...others } = differences(before, studio.shown());
        expect(turned, `${id} ${bone} 핸들`).toBeLessThan(1.1);
        expect(others, `${id} ${bone} 핸들`).toEqual({});
        const value = (studio.h().customBones[bone]?.rotation?.[0] ?? 0) * 180 / Math.PI;
        act(() => { studio.h().handleBoneRotationChange(bone, 0, value); });
        expect(differences(before, studio.shown())[bone] ?? 0, `${id} ${bone} 슬라이더`).toBeLessThan(1.1);
        pose(studio, id);
      }
    }
  });

  it("「포즈 자연스럽게」는 접은 팔다리를 펴지 않고 조금만 다듬는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    for (const id of ["crossArms", "xp_chin_rest", "xp_archer", "pray", "run", "xp_kick"]) {
      pose(studio, id);
      const before = studio.shown();
      act(() => { studio.h().handleNaturalizePose(); });
      for (const [bone, degrees] of Object.entries(differences(before, studio.shown()))) {
        expect(degrees, `${id} ${bone}`).toBeLessThan(10);
      }
    }
  });

  it("무릎 방향 핸들을 돌리면 다리가 통째로 돌고, 무릎은 접히는 각도만 남는다", async () => {
    const studio = await openStudio({ withDocument: false, model });
    pose(studio, "default");
    const lifted = at(studio, "leftFoot").add(new Vector3(0, 0.25, 0));
    const lift: Point = [lifted.x, lifted.y, lifted.z];
    act(() => { studio.h().previewJointHandleIk("leftFoot", lift); studio.h().handleJointHandleIkCommit("leftFoot", lift); });
    await studio.settle();
    const local = () => studio.vrm.humanoid.getNormalizedBoneNode("leftLowerLeg")!.quaternion.clone();
    const [knee, folded] = [at(studio, "leftLowerLeg"), local()];
    // 무릎 앞에 있던 방향점을 바깥으로 35° 옮긴다.
    act(() => { studio.h().previewJointHandlePole("leftFoot", [knee.x + Math.sin(0.61), knee.y, knee.z + Math.cos(0.61)]); });
    expect(at(studio, "leftFoot").distanceTo(lifted) * 100).toBeLessThan(1);
    expect(bendDirection(studio, "leftFoot").x).toBeGreaterThan(0.4);
    expect(local().angleTo(folded) * 180 / Math.PI).toBeLessThan(3);
    expect(new Quaternion().angleTo(local())).toBeGreaterThan(1);
  });
});
