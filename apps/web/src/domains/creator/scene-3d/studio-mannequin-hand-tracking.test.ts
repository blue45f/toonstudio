import { MathUtils, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import {
  createStudioMannequinHandFrameResult,
  solveMannequinHandTurn,
  solveMannequinHandTurnsFromDetections,
  STUDIO_MANNEQUIN_HAND_LANDMARK_COUNT,
  STUDIO_MANNEQUIN_HAND_MAX_HANDS,
  type StudioMannequinHandSide,
} from "./studio-mannequin-hand-tracking";

import type { HandLandmark } from "../vrm/studio-vrm-hand-solver";
import { avatarSideForHand } from "../vrm/studio-vrm-hand-solver";

const turnAbout = (axis: readonly [number, number, number], degrees: number) =>
  new Quaternion().setFromAxisAngle(new Vector3(...axis), MathUtils.degToRad(degrees));
const UNTURNED = new Quaternion();
/** 손바닥이 화면 오른쪽을 본다. */
const PALM_RIGHT = turnAbout([0, 1, 0], 90);
const PALM_LEFT = turnAbout([0, 1, 0], -90);

/** 읽은 손과 있어야 할 손이 벌어진 각(도). */
function degreesOff(turn: Quaternion | null | undefined, expected: Quaternion): number {
  if (!turn) throw new Error("손의 회전을 읽지 못했습니다.");
  return MathUtils.radToDeg(turn.angleTo(expected));
}

/**
 * 합성 열린 손바닥. 랜드마크 공간(x=오른쪽, y=아래, z=카메라에서 멀어지는 쪽)에서
 * 손가락은 아래(+y), 손바닥은 카메라를 향한 휴식 자세다. 엄지는 손바닥 쪽으로 조금 나온다.
 * 중지 x=0 으로 손목→중지 축을 정확히 세워 휴식 회전이 0이 되게 한다.
 */
function openPalm(side: StudioMannequinHandSide): HandLandmark[] {
  const sign = side === "left" ? 1 : -1;
  const points: Array<[number, number, number]> = [
    [0, 0, 0], // 0 wrist
    [sign * 0.06, 0.02, -0.01], // 1 thumbCmc
    [sign * 0.09, 0.05, -0.02], // 2 thumbMcp
    [sign * 0.11, 0.08, -0.02], // 3 thumbIp
    [sign * 0.13, 0.11, -0.02], // 4 thumbTip
    [sign * 0.045, 0.1, 0], // 5 indexMcp
    [sign * 0.045, 0.16, 0], // 6 indexPip
    [sign * 0.045, 0.21, 0], // 7 indexDip
    [sign * 0.045, 0.25, 0], // 8 indexTip
    [0, 0.11, 0], // 9 middleMcp
    [0, 0.18, 0], // 10 middlePip
    [0, 0.24, 0], // 11 middleDip
    [0, 0.29, 0], // 12 middleTip
    [sign * -0.015, 0.1, 0], // 13 ringMcp
    [sign * -0.015, 0.16, 0], // 14 ringPip
    [sign * -0.015, 0.2, 0], // 15 ringDip
    [sign * -0.015, 0.24, 0], // 16 ringTip
    [sign * -0.045, 0.09, 0], // 17 littleMcp
    [sign * -0.045, 0.14, 0], // 18 littlePip
    [sign * -0.045, 0.18, 0], // 19 littleDip
    [sign * -0.045, 0.21, 0], // 20 littleTip
  ];
  return points.map(([x, y, z]) => ({ x, y, z }));
}

/** 손바닥이 화면 오른쪽을 향하도록 돌린 손. 너비가 카메라 앞뒤로 놓인다. */
function palmFacingRight(side: StudioMannequinHandSide): HandLandmark[] {
  return openPalm(side).map(({ x, y, z }) => ({ x: -z, y, z: x }));
}

/** 손가락이 위(-y)를 향하도록 Z축 180° 회전한 손(손바닥은 정면 유지). */
function fingersUp(side: StudioMannequinHandSide): HandLandmark[] {
  return openPalm(side).map(({ x, y, z }) => ({ x: -x, y: -y, z }));
}

/** 인식기가 반대쪽 손으로 잘못 본 손. 손가락 쪽 깊이는 맞고 너비의 깊이만 앞뒤가 바뀐다. */
function seenAsOtherHand(landmarks: readonly HandLandmark[]): HandLandmark[] {
  return landmarks.map(({ x, y, z }) => ({ x, y, z: -z }));
}

function frameResult(
  labels: readonly ("Left" | "Right")[],
  scores?: readonly number[],
  mutate?: (raw: { landmarks: HandLandmark[][]; worldLandmarks: HandLandmark[][] }) => void,
) {
  // 라벨은 그림 속 사람의 실제 손이다.
  const landmarks = labels.map((label) => openPalm(avatarSideForHand(label, false)));
  const worldLandmarks = landmarks.map((hand) =>
    hand.map(({ x, y, z }) => ({ x: x * 10, y: y * 10, z: z * 10 })),
  );
  mutate?.({ landmarks, worldLandmarks });
  return {
    landmarks,
    worldLandmarks,
    handedness: labels.map((label, index) => [
      { categoryName: label, score: scores?.[index] ?? 0.9 },
    ]),
  };
}

describe("solveMannequinHandTurn", () => {
  it.each(["left", "right"] as const)("%s: 손가락이 아래로, 손바닥이 정면을 보는 손이 0이고 돌린 손은 돌린 만큼 읽는다", (side) => {
    expect(degreesOff(solveMannequinHandTurn(openPalm(side), side), UNTURNED)).toBeLessThan(0.1);
    expect(degreesOff(solveMannequinHandTurn(palmFacingRight(side), side), PALM_RIGHT)).toBeLessThan(0.1);
    expect(degreesOff(solveMannequinHandTurn(fingersUp(side), side), turnAbout([0, 0, 1], 180))).toBeLessThan(0.1);
  });

  it("라벨이 실제 손과 다르면 너비의 깊이를 되돌려 읽는다", () => {
    const mistaken = seenAsOtherHand(palmFacingRight("right"));
    expect(degreesOff(solveMannequinHandTurn(mistaken, "right", "left"), PALM_RIGHT)).toBeLessThan(0.1);
    expect(degreesOff(solveMannequinHandTurn(mistaken, "right"), PALM_RIGHT)).toBeGreaterThan(170);
  });

  it("퇴화한 입력에는 null 을 돌리고 절대 예외를 던지지 않는다", () => {
    expect(solveMannequinHandTurn(undefined, "left")).toBeNull();
    expect(solveMannequinHandTurn([], "left")).toBeNull();
    expect(solveMannequinHandTurn(openPalm("left").slice(0, 20), "left")).toBeNull();
    // 모든 점이 같으면 분절 길이가 0이라 방향을 정할 수 없다.
    const degenerate = Array.from(
      { length: STUDIO_MANNEQUIN_HAND_LANDMARK_COUNT },
      () => ({ x: 0.5, y: 0.5, z: 0 }),
    );
    expect(solveMannequinHandTurn(degenerate, "left")).toBeNull();
    // 모든 점이 한 줄에 있으면 손바닥이 어느 쪽인지 알 수 없다.
    const line = openPalm("left").map(({ y }) => ({ x: 0, y, z: 0 }));
    expect(solveMannequinHandTurn(line, "left")).toBeNull();
    const withNaN = openPalm("left");
    withNaN[9] = { x: Number.NaN, y: 0.11, z: 0 };
    expect(solveMannequinHandTurn(withNaN, "left")).toBeNull();
  });
});

describe("createStudioMannequinHandFrameResult", () => {
  it("0·1·2개 손을 받아 해당 측 손만 읽는다", () => {
    const none = createStudioMannequinHandFrameResult(frameResult([]), { mirror: true });
    expect(none).toMatchObject({ detectedSides: [], droppedSides: [], hands: {} });

    const one = createStudioMannequinHandFrameResult(frameResult(["Right"]), {
      mirror: true,
    });
    expect(one.detectedSides).toEqual(["left"]);
    expect(one.droppedSides).toEqual([]);
    expect(one.hands.left).toBeDefined();
    expect(one.hands.right).toBeUndefined();

    const two = createStudioMannequinHandFrameResult(frameResult(["Right", "Left"]), {
      mirror: true,
    });
    expect(two.detectedSides).toEqual(["left", "right"]);
    expect(two.hands.left).toBeDefined();
    expect(two.hands.right).toBeDefined();
  });

  it("미러 설정에 따라 handedness 라벨을 마네킹 측으로 매핑한다", () => {
    const mirrored = createStudioMannequinHandFrameResult(frameResult(["Right"]), {
      mirror: true,
    });
    const anatomical = createStudioMannequinHandFrameResult(frameResult(["Right"]), {
      mirror: false,
    });
    expect(mirrored.detectedSides).toEqual(["left"]);
    expect(anatomical.detectedSides).toEqual(["right"]);
  });

  const seenHand = (label: "Left" | "Right", landmarks: HandLandmark[]) => ({
    landmarks: [landmarks],
    worldLandmarks: [landmarks.map(({ x, y, z }) => ({ x: x * 10, y: y * 10, z: z * 10 }))],
    handedness: [[{ categoryName: label, score: 0.9 }]],
  });

  it("거울 모드에서는 손을 좌우로 비춰 반대쪽 팔에 준다(거울 따라하기)", () => {
    // 사람의 왼손 손바닥이 화면 오른쪽을 보면, 인형의 오른손 손바닥은 왼쪽을 본다.
    const framed = createStudioMannequinHandFrameResult(seenHand("Left", palmFacingRight("left")), { mirror: true });
    expect(framed.detectedSides).toEqual(["right"]);
    expect(degreesOff(framed.hands.right, PALM_LEFT)).toBeLessThan(0.1);
  });

  it("거울 모드가 아니면 본 그대로 같은 쪽 팔에 준다", () => {
    const framed = createStudioMannequinHandFrameResult(seenHand("Right", palmFacingRight("right")), { mirror: false });
    expect(framed.detectedSides).toEqual(["right"]);
    expect(degreesOff(framed.hands.right, PALM_RIGHT)).toBeLessThan(0.1);
  });

  it("몸의 손목이 뚜렷하게 가까우면 라벨이 달라도 그 팔의 손으로 읽는다", () => {
    const bodyLandmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    bodyLandmarks[15] = { x: 1, y: 0 };
    bodyLandmarks[16] = { x: 0, y: 0 };
    // 오른손을 인식기가 왼손으로 잘못 보았다. 손목(0, 0)은 몸의 오른 손목 자리다.
    const mistaken = seenHand("Left", seenAsOtherHand(palmFacingRight("right")));
    const framed = createStudioMannequinHandFrameResult(mistaken, { mirror: false, bodyLandmarks });
    expect(framed.detectedSides).toEqual(["right"]);
    expect(degreesOff(framed.hands.right, PALM_RIGHT)).toBeLessThan(0.1);
    expect(createStudioMannequinHandFrameResult(mistaken, { mirror: false }).detectedSides).toEqual(["left"]);
  });

  it("같은 측 중복 검출은 배열 순서 덮어쓰기 대신 그 측을 통째로 버린다", () => {
    const duplicate = createStudioMannequinHandFrameResult(frameResult(["Right", "Right"]), {
      mirror: true,
    });
    expect(duplicate.detectedSides).toEqual([]);
    expect(duplicate.droppedSides).toEqual(["left"]);
    expect(duplicate.hands).toEqual({});
  });

  it("신뢰도 미달 손은 버리고 유효한 손은 유지한다", () => {
    const mixed = createStudioMannequinHandFrameResult(frameResult(["Right", "Left"], [0.9, 0.2]), {
      mirror: true,
    });
    expect(mixed.detectedSides).toEqual(["left"]);
    expect(mixed.hands.left).toBeDefined();
    expect(mixed.hands.right).toBeUndefined();

    const custom = createStudioMannequinHandFrameResult(frameResult(["Left"], [0.85]), {
      mirror: true,
      minimumHandednessConfidence: 0.9,
    });
    expect(custom.detectedSides).toEqual([]);
    expect(custom.hands).toEqual({});
  });

  it("손상 프레임에는 예외 없이 빈 기여로 버린다(프레임 루프 보호)", () => {
    expect(createStudioMannequinHandFrameResult(null, { mirror: true }).hands).toEqual({});
    expect(createStudioMannequinHandFrameResult(undefined, { mirror: true }).hands).toEqual({});
    expect(createStudioMannequinHandFrameResult({}, { mirror: true }).hands).toEqual({});
    expect(
      createStudioMannequinHandFrameResult({ landmarks: "broken" }, { mirror: true }).hands,
    ).toEqual({});
    expect(
      createStudioMannequinHandFrameResult({ landmarks: [] }, { mirror: true }).hands,
    ).toEqual({});
  });

  it("21개 미만 랜드마크·비유한 좌표 손은 버린다", () => {
    const short = createStudioMannequinHandFrameResult(
      frameResult(["Right"], undefined, ({ landmarks, worldLandmarks }) => {
        const normalized = landmarks[0];
        const world = worldLandmarks[0];
        if (normalized) landmarks[0] = normalized.slice(0, 20);
        if (world) worldLandmarks[0] = world.slice(0, 20);
      }),
      { mirror: true },
    );
    expect(short.detectedSides).toEqual([]);
    expect(short.hands).toEqual({});

    const nonFinite = createStudioMannequinHandFrameResult(
      frameResult(["Right"], undefined, ({ landmarks, worldLandmarks }) => {
        const normalized = landmarks[0];
        const world = worldLandmarks[0];
        const normalizedPoint = normalized?.[0];
        const worldPoint = world?.[0];
        if (normalized && normalizedPoint) {
          normalized[0] = { ...normalizedPoint, x: Number.POSITIVE_INFINITY };
        }
        if (world && worldPoint) {
          world[0] = { ...worldPoint, x: Number.POSITIVE_INFINITY };
        }
      }),
      { mirror: true },
    );
    expect(nonFinite.detectedSides).toEqual([]);
    expect(nonFinite.hands).toEqual({});
  });

  it("worldLandmarks 가 손상되면 정규화 landmarks 로 폴백한다", () => {
    const raw = frameResult(["Right"]);
    const fallback = createStudioMannequinHandFrameResult(
      { ...raw, worldLandmarks: [[{ x: 0, y: 0, z: 0 }]] },
      { mirror: true },
    );
    expect(fallback.detectedSides).toEqual(["left"]);
    expect(fallback.hands.left).toBeDefined();
  });

  it("deprecated handednesses 필드를 폴백으로 읽는다", () => {
    const raw = frameResult(["Left"]);
    const legacy = createStudioMannequinHandFrameResult(
      { landmarks: raw.landmarks, handednesses: raw.handedness },
      { mirror: true },
    );
    expect(legacy.detectedSides).toEqual(["right"]);
  });

  it("3개 이상 손은 처음 2개만 처리한다", () => {
    const three = createStudioMannequinHandFrameResult(
      frameResult(["Right", "Left", "Right"]),
      { mirror: true },
    );
    expect(three.detectedSides).toEqual(["left", "right"]);
    expect(Object.keys(three.hands)).toHaveLength(2);
  });

  it("범위 밖 신뢰도 옵션은 기본값(0.5)으로 대체한다", () => {
    const low = createStudioMannequinHandFrameResult(frameResult(["Right"], [0.4]), {
      mirror: true,
      minimumHandednessConfidence: 99,
    });
    expect(low.detectedSides).toEqual([]);
  });
});

describe("solveMannequinHandTurnsFromDetections", () => {
  it("검증된 검출 목록을 손의 회전으로 바꾼다", () => {
    const result = solveMannequinHandTurnsFromDetections([
      { side: "left", handedness: "Left", worldLandmarks: openPalm("left") },
      { side: "right", handedness: "Right", worldLandmarks: openPalm("right") },
    ]);
    expect(result.appliedSides).toEqual(["left", "right"]);
    expect(result.skippedSides).toEqual([]);
    expect(result.hands.left).toBeDefined();
    expect(result.hands.right).toBeDefined();
  });

  it("사진은 거울처럼 뒤집지 않고 화면에서 본 그대로 읽는다", () => {
    const { hands } = solveMannequinHandTurnsFromDetections([
      { side: "left", handedness: "Left", worldLandmarks: palmFacingRight("left") },
      // 스캐너가 손목을 보고 오른팔에 붙인 손. 라벨은 왼손이다.
      { side: "right", handedness: "Left", worldLandmarks: seenAsOtherHand(palmFacingRight("right")) },
    ]);
    expect(degreesOff(hands.left, PALM_RIGHT)).toBeLessThan(0.1);
    expect(degreesOff(hands.right, PALM_RIGHT)).toBeLessThan(0.1);
  });

  it("같은 측 중복 검출은 그 측을 fail-closed 로 버린다", () => {
    // 스캐너는 최대 2손만 보장하므로 현실적인 중복은 2개 검출이 같은 측에 매핑되는 경우.
    const result = solveMannequinHandTurnsFromDetections([
      { side: "left", handedness: "Left", worldLandmarks: openPalm("left") },
      { side: "left", handedness: "Left", worldLandmarks: openPalm("left") },
    ]);
    expect(result.appliedSides).toEqual([]);
    expect(result.skippedSides).toEqual(["left"]);
    expect(result.hands).toEqual({});
  });

  it("손상된 검출은 건너뛰고 유효한 측만 적용한다", () => {
    const broken = openPalm("left").slice(0, 10);
    const result = solveMannequinHandTurnsFromDetections([
      { side: "left", handedness: "Left", worldLandmarks: broken },
      { side: "right", handedness: "Right", worldLandmarks: openPalm("right") },
    ]);
    expect(result.appliedSides).toEqual(["right"]);
    expect(result.skippedSides).toEqual(["left"]);
  });

  it("handedness 가 비정상이면 그 검출을 건너뛴다", () => {
    const result = solveMannequinHandTurnsFromDetections([
      {
        side: "left",
        handedness: "Unknown" as "Right",
        worldLandmarks: openPalm("left"),
      },
      { side: "right", handedness: "Right", worldLandmarks: openPalm("right") },
    ]);
    expect(result.appliedSides).toEqual(["right"]);
    expect(result.skippedSides).toEqual(["left"]);
    expect(result.hands.left).toBeUndefined();
  });

  it("빈 입력·3개 초과 입력은 안전하게 처리한다", () => {
    expect(solveMannequinHandTurnsFromDetections(undefined).appliedSides).toEqual([]);
    expect(solveMannequinHandTurnsFromDetections([]).hands).toEqual({});
    const overflow = solveMannequinHandTurnsFromDetections(
      Array.from({ length: STUDIO_MANNEQUIN_HAND_MAX_HANDS + 1 }, () => ({
        side: "left" as const,
        handedness: "Left" as const,
        worldLandmarks: openPalm("left"),
      })),
    );
    expect(overflow.hands).toEqual({});
    expect(overflow.skippedSides).toEqual(["left", "right"]);
  });
});
