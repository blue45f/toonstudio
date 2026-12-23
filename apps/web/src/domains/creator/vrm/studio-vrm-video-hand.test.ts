import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { studioVrmControlQuaternion } from "./studio-vrm-pose-bake";
import { planStudioVrmWebcamFreeze } from "./studio-vrm-webcam-freeze";
import { serializeFullVrmState } from "./studio-vrm-poser-utils";
import { commitStudioVrmFullStateHistoryTransaction, createStudioVrmFullStateHistory, stepStudioVrmFullStateHistory } from "./studio-vrm-state-history";
import { createStudioVrmVideoHandFrameResult } from "./studio-vrm-video-hand";

function hand(offset = 0): Array<{ x: number; y: number; z: number }> {
  return Array.from({ length: 21 }, (_, index) => ({
    x: offset + index * 0.01,
    y: index * 0.02,
    z: -index * 0.005,
  }));
}

/** 엄지가 손바닥 밖으로 나온 손. 점이 한 줄에 놓인 hand()로는 손바닥이 어느 쪽인지 알 수 없다. */
function handWithThumb(): Array<{ x: number; y: number; z: number }> {
  const points = hand();
  const place = (index: number, x: number, y: number, z: number) => Object.assign(points[index]!, { x, y, z });
  place(0, 0, 0, 0);
  place(1, 0.04, -0.04, 0);
  place(2, 0.07, -0.08, -0.02);
  place(5, 0.03, -0.1, 0);
  place(9, 0, -0.105, 0);
  place(17, -0.05, -0.088, 0);
  return points;
}

function result(labels: readonly ("Left" | "Right")[], scores?: readonly number[]) {
  return {
    landmarks: labels.map((_, index) => hand(index * 0.1)),
    worldLandmarks: labels.map((_, index) => hand(index * 0.01)),
    handedness: labels.map((label, index) => [{
      categoryName: label,
      score: scores?.[index] ?? 0.9,
    }]),
  };
}

describe("studio VRM 실시간(VIDEO) 손 경계", () => {
  it("0·1·2개 손을 받아 해당 측 손가락 본만 만든다", () => {
    const none = createStudioVrmVideoHandFrameResult(result([]), { mirror: false });
    expect(none).toMatchObject({ detectedSides: [], droppedSides: [], fingers: {} });

    const one = createStudioVrmVideoHandFrameResult(result(["Left"]), { mirror: false });
    expect(one.detectedSides).toEqual(["left"]);
    expect(one.droppedSides).toEqual([]);
    expect(one.fingers.leftIndexProximal).toBeDefined();
    expect(one.fingers.rightIndexProximal).toBeUndefined();

    const two = createStudioVrmVideoHandFrameResult(result(["Left", "Right"]), { mirror: false });
    expect(two.detectedSides).toEqual(["left", "right"]);
    expect(two.fingers.leftThumbDistal).toBeDefined();
    expect(two.fingers.rightThumbDistal).toBeDefined();
  });

  it("왼손 손가락은 왼팔을 따라가는 손에 들어간다", () => {
    // 거울 따라하기에서는 사용자의 왼팔을 아바타의 오른팔이 따라간다.
    const mirrored = createStudioVrmVideoHandFrameResult(result(["Left"]), { mirror: true });
    const anatomical = createStudioVrmVideoHandFrameResult(result(["Left"]), { mirror: false });
    expect(mirrored.detectedSides).toEqual(["right"]);
    expect(anatomical.detectedSides).toEqual(["left"]);
  });

  it("손을 어느 팔에 붙이든 엄지는 본 모양대로 기운다", () => {
    const seen = { ...result(["Left"]), worldLandmarks: [handWithThumb()] };
    const thumb = (mirror: boolean) => {
      const { fingers } = createStudioVrmVideoHandFrameResult(seen, { mirror });
      return (fingers.leftThumbMetacarpal ?? fingers.rightThumbMetacarpal)![0];
    };
    expect(Math.abs(thumb(false))).toBeGreaterThan(0.1);
    expect(thumb(true)).toBeCloseTo(thumb(false), 6);
  });

  it("두 손의 라벨이 같아도 손목 자리로 팔을 가려 둘 다 쓴다", () => {
    const raw = result(["Left", "Left"]);
    const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    body[15] = { ...raw.landmarks[0]![0]! };
    body[16] = { ...raw.landmarks[1]![0]! };
    const frame = createStudioVrmVideoHandFrameResult(raw, { mirror: false, bodyLandmarks: body });
    expect(frame.detectedSides).toEqual(["left", "right"]);
    expect(frame.droppedSides).toEqual([]);
  });

  it("같은 측 중복 검출은 배열 순서 덮어쓰기 대신 그 측을 통째로 버린다", () => {
    const duplicate = createStudioVrmVideoHandFrameResult(result(["Left", "Left"]), { mirror: false });
    expect(duplicate.detectedSides).toEqual([]);
    expect(duplicate.droppedSides).toEqual(["left"]);
    expect(duplicate.fingers).toEqual({});
  });

  it("신뢰도 미달 손은 버리고 유효한 손은 유지한다", () => {
    const mixed = createStudioVrmVideoHandFrameResult(result(["Left", "Right"], [0.9, 0.2]), {
      mirror: false,
    });
    expect(mixed.detectedSides).toEqual(["left"]);
    expect(mixed.fingers.leftIndexProximal).toBeDefined();
    expect(mixed.fingers.rightIndexProximal).toBeUndefined();

    const custom = createStudioVrmVideoHandFrameResult(result(["Right"], [0.85]), {
      mirror: false,
      minimumHandednessConfidence: 0.9,
    });
    expect(custom.detectedSides).toEqual([]);
    expect(custom.fingers).toEqual({});
  });

  it("손상 프레임에는 예외 없이 빈 기여로 버린다(프레임 루프 보호)", () => {
    expect(createStudioVrmVideoHandFrameResult(null, { mirror: false }).fingers).toEqual({});
    expect(createStudioVrmVideoHandFrameResult(undefined, { mirror: false }).fingers).toEqual({});
    expect(createStudioVrmVideoHandFrameResult({}, { mirror: false }).fingers).toEqual({});

    // 21개 미만 랜드마크.
    const short = result(["Left"]);
    short.worldLandmarks[0] = short.worldLandmarks[0]!.slice(0, 20);
    short.landmarks[0] = short.landmarks[0]!.slice(0, 20);
    expect(createStudioVrmVideoHandFrameResult(short, { mirror: false }).detectedSides).toEqual([]);

    // NaN 좌표.
    const nonFinite = result(["Left"]);
    nonFinite.worldLandmarks[0]![4]!.z = Number.NaN;
    nonFinite.landmarks[0]![4]!.z = Number.NaN;
    expect(createStudioVrmVideoHandFrameResult(nonFinite, { mirror: false }).detectedSides).toEqual([]);

    // 잘못된 라벨/점수.
    const invalidLabel = result(["Left"]);
    invalidLabel.handedness[0]![0]!.categoryName = "Unknown" as "Left";
    expect(createStudioVrmVideoHandFrameResult(invalidLabel, { mirror: false }).detectedSides).toEqual([]);

    const invalidScore = result(["Left"]);
    invalidScore.handedness[0]![0]!.score = 2;
    expect(createStudioVrmVideoHandFrameResult(invalidScore, { mirror: false }).detectedSides).toEqual([]);

    // handedness 누락 — 추측(Right 기본값)으로 얹지 않고 버린다.
    const noHandedness = { landmarks: result(["Left"]).landmarks, worldLandmarks: result(["Left"]).worldLandmarks };
    expect(createStudioVrmVideoHandFrameResult(noHandedness, { mirror: false }).detectedSides).toEqual([]);
  });

  it("worldLandmarks 가 손상되면 정규화 landmarks 로 폴백한다", () => {
    const raw = result(["Right"]);
    raw.worldLandmarks[0]![4]!.z = Number.NaN;
    const frame = createStudioVrmVideoHandFrameResult(raw, { mirror: false });
    expect(frame.detectedSides).toEqual(["right"]);
    expect(frame.fingers.rightIndexProximal).toBeDefined();
  });

  it("deprecated handednesses 필드를 폴백으로 읽는다", () => {
    const legacy = result(["Right"]);
    const raw = {
      landmarks: legacy.landmarks,
      worldLandmarks: legacy.worldLandmarks,
      handednesses: legacy.handedness,
    };
    expect(createStudioVrmVideoHandFrameResult(raw, { mirror: false }).detectedSides).toEqual(["right"]);
  });

  it("3개 이상 손은 처음 2개만 처리한다", () => {
    const raw = result(["Left", "Right", "Left"]);
    const frame = createStudioVrmVideoHandFrameResult(raw, { mirror: false });
    expect(frame.detectedSides).toEqual(["left", "right"]);
    expect(frame.droppedSides).toEqual([]);
  });

  it("범위 밖 신뢰도 옵션은 기본값(0.5)으로 대체한다", () => {
    const frame = createStudioVrmVideoHandFrameResult(result(["Left"], [0.6]), {
      mirror: false,
      minimumHandednessConfidence: 7,
    });
    expect(frame.detectedSides).toEqual(["left"]);
  });
});


describe("고급 포저의 웹캠 고정", () => {
  const before = serializeFullVrmState({ modelId: "shion", expressionWeights: { happy: 0.5 }, bones: { head: { rotation: [0, 0.1, 0] } },
    fingerOverrides: { rightIndexProximal: [0.1, 0, 0], leftIndexProximal: [0, 0, -0.1] } });
  it("검출한 손만 저장하고 undo·redo와 직렬화 뒤 다시 같은 모양을 얻는다", () => {
    const after = planStudioVrmWebcamFreeze(before, { faceDetected: false, bones: { head: [0, 0.6, 0] }, expressions: { happy: 0 },
      fingers: { leftIndexProximal: [0, 0, -0.8] }, displayedFingers: { leftIndexProximal: [0, 0.2, -0.7] } }, [], () => true, false);
    expect(after?.bones).toEqual(before.bones);
    expect(after?.expressionWeights).toEqual(before.expressionWeights);
    expect(after?.fingerOverrides).toEqual({ ...before.fingerOverrides, leftIndexProximal: [0, 0.2, -0.7] });
    if (!after) throw new Error("손 포즈 고정 실패");
    const history = commitStudioVrmFullStateHistoryTransaction(createStudioVrmFullStateHistory(), before, after, "shion");
    expect(history.entries).toHaveLength(2);
    const undone = stepStudioVrmFullStateHistory(history, -1, "shion");
    expect(undone.snapshot).toEqual(before);
    expect(stepStudioVrmFullStateHistory(undone.history, 1, "shion").snapshot).toEqual(after);
    expect(serializeFullVrmState(JSON.parse(JSON.stringify(after)))).toEqual(after);
  });
  it("추적하던 팔을 화면에서 본 각도 그대로 고정한다", () => {
    const leftUpperArm = [0.5, -0.7, 0.3] as const;
    // 관절이 -Z를 앞으로 여기는 캐릭터(VRM 0.x)는 화면에 X·Z 부호를 바꿔 입히므로 고정할 때도 같은 각도여야 한다.
    for (const [facesBack, front] of [[false, 1], [true, -1]] as const) {
      const after = planStudioVrmWebcamFreeze(before, { faceDetected: true, bones: { leftUpperArm }, expressions: {} }, [], () => true, facesBack);
      const shown = new Quaternion().setFromEuler(new Euler(front * leftUpperArm[0], leftUpperArm[1], front * leftUpperArm[2], "XYZ"));
      expect(studioVrmControlQuaternion("leftUpperArm", after!.bones.leftUpperArm!.rotation!).angleTo(shown)).toBeLessThan(1e-5);
    }
  });
  it("두 다리가 다 보인 자세만 바닥에 맞춘 높이에 두고, 손만 고정할 때는 높이를 그대로 둔다", () => {
    const heightOf = (faceDetected: boolean, standing: boolean) => planStudioVrmWebcamFreeze({ ...before, yOffset: 0.2 }, {
      faceDetected, standing, bones: { leftUpperLeg: [-1, 0, 0] }, expressions: {}, fingers: { leftIndexProximal: [0, 0, -0.8] },
    }, [], () => true, false, () => -0.3)?.yOffset;
    expect([heightOf(true, true), heightOf(true, false), heightOf(false, true)]).toEqual([-0.3, 0.2, 0.2]);
  });
  it("멀리 서서 얼굴이 인식되지 않아도 몸이 보이면 자세와 높이를 고정하고 표정은 그대로 둔다", () => {
    const frame = { faceDetected: false, bodyDetected: true, standing: true, bones: { leftUpperLeg: [-1, 0, 0] as const }, expressions: { happy: 0, aa: 0.4 } };
    const after = planStudioVrmWebcamFreeze(before, frame, [], () => true, false, () => -0.3);
    expect(after?.bones.leftUpperLeg?.rotation).toEqual([-1, 0, 0]);
    expect(after).toMatchObject({ yOffset: -0.3, expressionWeights: before.expressionWeights, fingerOverrides: before.fingerOverrides });
  });
  it("손이 사라지거나 검출된 관절이 잠겼으면 고정을 건너뛴다", () => {
    const frame = { faceDetected: false, bones: {}, expressions: {} };
    expect(planStudioVrmWebcamFreeze(before, { ...frame, fingers: {} }, [], () => true, false)).toBeNull();
    expect(planStudioVrmWebcamFreeze(before, { ...frame, fingers: { leftIndexProximal: [0, 0, -0.8] } },
      ["leftIndexProximal"], () => true, false)).toBeNull();
    expect(planStudioVrmWebcamFreeze(before, { ...frame, faceDetected: true, expressions: { happy: 0.8 } }, [], () => true, false))
      .toMatchObject({ expressionWeights: { happy: 0.8 }, fingerOverrides: before.fingerOverrides });
  });
});
