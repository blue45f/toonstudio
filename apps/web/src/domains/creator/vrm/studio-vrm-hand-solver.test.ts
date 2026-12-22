import { describe, expect, it } from "vitest";

import {
  avatarSideForHand,
  bodySideOfHand,
  HAND_LM,
  solveHandToFingerBones,
  type HandLandmark,
} from "./studio-vrm-hand-solver";

// 21개 랜드마크 배열을 만든다(나머지는 원점). set 으로 일부 지정.
function makeHand(set: Record<number, [number, number, number]>): HandLandmark[] {
  const arr: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  for (const [i, v] of Object.entries(set)) {
    arr[Number(i)] = { x: v[0], y: v[1], z: v[2] };
  }
  return arr;
}

// 곧게 편 검지(손목→MCP→PIP→DIP→TIP 일직선 +y).
function straightIndex(): Record<number, [number, number, number]> {
  return {
    [HAND_LM.wrist]: [0, 0, 0],
    [HAND_LM.indexMcp]: [0, 1, 0],
    [HAND_LM.indexPip]: [0, 2, 0],
    [HAND_LM.indexDip]: [0, 3, 0],
    [HAND_LM.indexTip]: [0, 4, 0],
  };
}

describe("studio-vrm-hand-solver", () => {
  it("곧게 편 손가락은 컬 회전이 0에 가깝다", () => {
    const hand = makeHand(straightIndex());
    const bones = solveHandToFingerBones(hand, "left");
    for (const seg of ["Proximal", "Intermediate", "Distal"]) {
      const r = bones[`leftIndex${seg}`];
      expect(r).toBeDefined();
      expect(Math.abs(r[2])).toBeLessThan(0.05); // Z 컬 ≈ 0
    }
  });

  it("굽힌 손가락은 컬 회전이 커지고 Z축에 실린다", () => {
    // PIP·DIP 에서 -z 로 굽힘.
    const hand = makeHand({
      ...straightIndex(),
      [HAND_LM.indexDip]: [0, 2.5, -0.7],
      [HAND_LM.indexTip]: [0, 2.4, -1.7],
    });
    const bones = solveHandToFingerBones(hand, "left");
    const inter = bones.leftIndexIntermediate;
    expect(Math.abs(inter[2])).toBeGreaterThan(0.3); // 굽힘 → Z 컬 존재
    expect(inter[0]).toBe(0); // X 성분 없음
    expect(inter[1]).toBe(0); // Y 성분 없음
  });

  it("좌우 부호가 반대다(left=-, right=+)", () => {
    const hand = makeHand({
      ...straightIndex(),
      [HAND_LM.indexDip]: [0, 2.5, -0.7],
      [HAND_LM.indexTip]: [0, 2.4, -1.7],
    });
    const left = solveHandToFingerBones(hand, "left").leftIndexIntermediate;
    const right = solveHandToFingerBones(hand, "right").rightIndexIntermediate;
    expect(Math.sign(left[2])).toBe(-1);
    expect(Math.sign(right[2])).toBe(1);
    expect(left[2]).toBeCloseTo(-right[2]); // 크기 동일, 부호 반대
  });

  it("엄지는 Y·Z 복합으로 매핑된다", () => {
    const hand = makeHand({
      [HAND_LM.thumbCmc]: [0, 0, 0],
      [HAND_LM.thumbMcp]: [1, 0, 0],
      [HAND_LM.thumbIp]: [1.7, 0, -0.7],
      [HAND_LM.thumbTip]: [1.7, 0, -1.7],
    });
    const bones = solveHandToFingerBones(hand, "right");
    const prox = bones.rightThumbProximal;
    expect(prox).toBeDefined();
    expect(prox[1]).not.toBe(0); // Y 성분 존재(엄지 규약)
    expect(prox[2]).not.toBe(0); // Z 성분 존재
    expect(bones.rightThumbDistal[2]).toBeGreaterThan(0); // 우측 부호 +
  });

  it("손바닥 평면에서 MCP 벌림과 엄지 CMC opposition을 복원한다", () => {
    const hand = makeHand({
      [HAND_LM.wrist]: [0, 0, 0],
      [HAND_LM.indexMcp]: [-0.32, 1, 0],
      [HAND_LM.indexPip]: [-0.48, 1.9, 0],
      [HAND_LM.indexDip]: [-0.58, 2.8, 0],
      [HAND_LM.indexTip]: [-0.64, 3.6, 0],
      [HAND_LM.middleMcp]: [0, 1.05, 0],
      [HAND_LM.middlePip]: [0, 2, 0],
      [HAND_LM.middleDip]: [0, 2.9, 0],
      [HAND_LM.middleTip]: [0, 3.7, 0],
      [HAND_LM.ringMcp]: [0.28, 1, 0],
      [HAND_LM.ringPip]: [0.36, 1.9, 0],
      [HAND_LM.ringDip]: [0.42, 2.75, 0],
      [HAND_LM.ringTip]: [0.46, 3.5, 0],
      [HAND_LM.littleMcp]: [0.54, 0.88, 0],
      [HAND_LM.littlePip]: [0.7, 1.68, 0],
      [HAND_LM.littleDip]: [0.8, 2.38, 0],
      [HAND_LM.littleTip]: [0.88, 3, 0],
      [HAND_LM.thumbCmc]: [-0.38, 0.42, 0],
      [HAND_LM.thumbMcp]: [-0.72, 0.78, 0.18],
      [HAND_LM.thumbIp]: [-0.9, 1.02, 0.24],
      [HAND_LM.thumbTip]: [-1.02, 1.22, 0.28],
    });
    const bones = solveHandToFingerBones(hand, "right");
    expect(bones.rightIndexProximal[1]).toBeGreaterThan(0);
    expect(bones.rightRingProximal[1]).toBeLessThan(0);
    expect(bones.rightLittleProximal[1]).toBeLessThan(bones.rightRingProximal[1]);
    expect(bones.rightThumbMetacarpal).toBeDefined();
    expect(Math.abs(bones.rightThumbMetacarpal[1])).toBeGreaterThan(0.1);
    expect(Math.abs(bones.rightThumbMetacarpal[0])).toBeGreaterThan(0.01);
  });

  it("엄지는 손바닥 쪽으로 기울면 어느 손이든 손바닥 쪽으로 돈다", () => {
    // 카메라가 손바닥을 본다. x=오른쪽, y=아래, z=카메라에서 멀어지는 쪽이라 손바닥 쪽은 -z 다.
    const palmToCamera = (thumbSide: 1 | -1) => makeHand({
      [HAND_LM.wrist]: [0, 0, 0],
      [HAND_LM.indexMcp]: [thumbSide * 0.3, -1, 0],
      [HAND_LM.middleMcp]: [0, -1.05, 0],
      [HAND_LM.littleMcp]: [thumbSide * -0.5, -0.88, 0],
      [HAND_LM.thumbCmc]: [thumbSide * 0.38, -0.42, 0],
      [HAND_LM.thumbMcp]: [thumbSide * 0.72, -0.78, -0.18],
      [HAND_LM.thumbIp]: [thumbSide * 0.9, -1.02, -0.24],
      [HAND_LM.thumbTip]: [thumbSide * 1.02, -1.22, -0.28],
    });
    // 손가락을 세우고 손바닥을 보이면 엄지는 몸 가운데 쪽, 곧 왼손은 화면 왼쪽에 오고 오른손은 오른쪽에 온다.
    const [left, right] = [palmToCamera(-1), palmToCamera(1)];
    expect(solveHandToFingerBones(left, "left").leftThumbMetacarpal![0]).toBeGreaterThan(0.1);
    expect(solveHandToFingerBones(right, "right").rightThumbMetacarpal![0]).toBeGreaterThan(0.1);
    // 거울 따라하기에서는 왼손을 본 점으로 아바타 오른손을 움직인다.
    expect(solveHandToFingerBones(left, "right", "left").rightThumbMetacarpal![0]).toBeGreaterThan(0.1);
  });

  it("라벨은 사진 속 사람의 실제 손이라 거울 따라하기일 때만 좌우를 바꾼다", () => {
    expect(avatarSideForHand("Left", false)).toBe("left");
    expect(avatarSideForHand("Right", false)).toBe("right");
    expect(avatarSideForHand("Left", true)).toBe("right");
    expect(avatarSideForHand("Right", true)).toBe("left");
  });

  it("손목이 한쪽 팔 끝에 있으면 라벨이 달라도 그 팔의 손이다", () => {
    const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    body[15] = { x: 0.7, y: 0.4 }; // 왼손목
    body[16] = { x: 0.3, y: 0.4 }; // 오른손목
    expect(bodySideOfHand("Right", { x: 0.69, y: 0.41 }, body)).toBe("left");
    expect(bodySideOfHand("Left", { x: 0.31, y: 0.42 }, body)).toBe("right");
    // 두 손목의 가운데쯤이거나 몸을 못 찾았으면 라벨을 따른다.
    expect(bodySideOfHand("Right", { x: 0.52, y: 0.4 }, body)).toBe("right");
    expect(bodySideOfHand("Left", { x: 0.69, y: 0.41 }, undefined)).toBe("left");
    expect(bodySideOfHand("Left", { x: 0.31, y: 0.42 }, body.slice(0, 16))).toBe("left");
  });

  it("랜드마크가 21개 미만이면 빈 맵", () => {
    expect(solveHandToFingerBones([], "left")).toEqual({});
    expect(solveHandToFingerBones(undefined, "left")).toEqual({});
  });
});
