import { describe, expect, it } from "vitest";

import {
  characterFaceFrameFromLandmarks,
  characterFaceFromCanonical,
  characterFaceToCanonical,
  classifyCharacterFaceRegion,
  type CharacterFaceFrame,
  type CharacterFaceLandmarkInput,
} from "./character-face-canonical-frame";

const point = (x: number, y: number, z: number) => ({ x, y, z });

/** 눈 간격 0.064, 눈 반높이 0.006 인 정면 얼굴(VRM1 이면 +z 가 앞). */
function landmarks(frontSign: 1 | -1, scale = 1, eyeHalfHeight = 0.006): CharacterFaceLandmarkInput {
  const z = 0.05 * frontSign;
  return {
    source: "mesh", frontSign, midX: 0, unit: 0.064 * scale,
    eyes: [
      { center: point(-0.032 * scale, 1.5, z), side: -1, halfWidth: 0.012 * scale, halfHeight: eyeHalfHeight },
      { center: point(0.032 * scale, 1.5, z), side: 1, halfWidth: 0.012 * scale, halfHeight: eyeHalfHeight },
    ],
    nose: point(0, 1.47, z + 0.01 * frontSign),
    mouth: point(0, 1.43, z),
    mouthHalfWidth: 0.015 * scale,
    ears: [{ center: point(-0.075, 1.49, 0), side: -1 }, { center: point(0.075, 1.49, 0), side: 1 }],
  };
}

function frame(frontSign: 1 | -1 = 1, scale = 1, eyeHalfHeight = 0.006): CharacterFaceFrame {
  const value = characterFaceFrameFromLandmarks(landmarks(frontSign, scale, eyeHalfHeight));
  if (!value) throw new Error("기준점 없음");
  return value;
}

describe("얼굴 표준 좌표", () => {
  it("캐릭터 자신의 왼쪽을 앞 방향 부호로 정한다(VRM1 +x, VRM0 −x)", () => {
    expect(frame(1).eyes.left.center[0]).toBeCloseTo(0.032);
    expect(frame(-1).eyes.left.center[0]).toBeCloseTo(-0.032);
    expect(classifyCharacterFaceRegion(frame(1), [0.032, 1.5, 0.05])).toEqual({ region: "eyes", side: "left" });
    expect(classifyCharacterFaceRegion(frame(-1), [0.032, 1.5, -0.05])).toEqual({ region: "eyes", side: "right" });
  });

  it.each([
    ["eyes", [0.032, 1.501, 0.05], "left"],
    ["eye-creases", [0.03, 1.5 + 0.006 * 1.6, 0.05], "left"],
    ["brows", [-0.033, 1.518, 0.05], "right"],
    ["nose", [0, 1.465, 0.06], undefined],
    ["mouth", [0.005, 1.432, 0.05], undefined],
    ["cheeks", [0.045, 1.46, 0.045], "left"],
    ["forehead", [0, 1.56, 0.048], undefined],
    ["ears", [0.075, 1.49, 0.001], "left"],
    ["face", [0.09, 1.52, 0.04], undefined],
  ] as const)("%s 영역을 가른다", (region, at, side) => {
    expect(classifyCharacterFaceRegion(frame(), at)).toEqual(side ? { region, side } : { region });
  });

  it("머리 앞면 밖(목 아래 · 뒤통수 · 어깨)은 얼굴이 아니다", () => {
    expect(classifyCharacterFaceRegion(frame(), [0, 1.2, 0.04])).toBeNull();
    expect(classifyCharacterFaceRegion(frame(), [0, 1.5, -0.1])).toBeNull();
    expect(classifyCharacterFaceRegion(frame(), [0.2, 1.4, 0])).toBeNull();
  });

  it("영역 좌표로 갔다가 돌아오면 같은 자리이고, 다른 두상에서는 그 영역 크기만큼 늘어난다", () => {
    const source = frame();
    const p = [0.03, 1.5 + 0.006 * 1.6, 0.05] as const;
    const uv = characterFaceToCanonical(source, "eye-creases", "left", p);
    // 선을 못 잰 얼굴: 눈꺼풀 선(눈 반높이의 1.15배)과 눈썹 아랫변 사이의 비율이다.
    const gap = Math.max(0.006 * 0.9, 0.064 * 0.12);
    expect(uv[1]).toBeCloseTo((0.006 * 1.6 - 0.006 * 1.15) / gap, 6);
    const [x, y] = characterFaceFromCanonical(source, "eye-creases", "left", uv);
    expect(x).toBeCloseTo(p[0], 9);
    expect(y).toBeCloseTo(p[1], 9);
    // 눈이 1.5배 높은 얼굴: 그 얼굴의 눈꺼풀 선과 눈썹 사이 같은 비율에 놓인다.
    const tall = frame(1, 1.125, 0.009);
    const [tx, ty] = characterFaceFromCanonical(tall, "eye-creases", "left", uv);
    expect(ty).toBeCloseTo(1.5 + 0.009 * 1.15 + uv[1] * Math.max(0.009 * 0.9, 0.072 * 0.12), 9);
    expect(classifyCharacterFaceRegion(tall, [tx, ty, 0.05])?.region).toBe("eye-creases");
  });

  it("잰 눈꺼풀 선 · 눈썹 띠가 있으면 그 선으로 눈 · 눈가 주름 · 눈썹을 가르고 비율을 옮긴다", () => {
    const line = (y: number) => [0.02, 0.026, 0.032, 0.038, 0.044].map((x) => [x, y] as const);
    const base = frame();
    const measured: CharacterFaceFrame = { ...base, lids: { left: line(1.512) }, brows: { left: [...line(1.53), ...line(1.535)] } };
    expect(classifyCharacterFaceRegion(measured, [0.032, 1.509, 0.05])).toEqual({ region: "eyes", side: "left" });
    expect(classifyCharacterFaceRegion(measured, [0.032, 1.52, 0.05])).toEqual({ region: "eye-creases", side: "left" });
    expect(classifyCharacterFaceRegion(measured, [0.032, 1.532, 0.05])).toEqual({ region: "brows", side: "left" });
    const crease = characterFaceToCanonical(measured, "eye-creases", "left", [0.032, 1.521, 0.05]);
    expect(crease[1]).toBeCloseTo((1.521 - 1.512) / (1.53 - 1.512), 9);
    const browV = characterFaceToCanonical(measured, "brows", "left", [0.032, 1.5325, 0.05]);
    expect(browV[1]).toBeCloseTo(0.5, 9);
    // 눈꺼풀 선이 더 높은 다른 얼굴에서도 같은 비율 자리에 놓인다.
    const other: CharacterFaceFrame = { ...base, lids: { left: line(1.515) }, brows: { left: [...line(1.54), ...line(1.546)] } };
    const [, y] = characterFaceFromCanonical(other, "eye-creases", "left", crease);
    expect(y).toBeCloseTo(1.515 + crease[1] * (1.54 - 1.515), 9);
    const eyeTop = characterFaceToCanonical(measured, "eyes", "left", [0.032, 1.512, 0.05]);
    expect(eyeTop[1]).toBeCloseTo(1, 9);
    expect(characterFaceFromCanonical(other, "eyes", "left", eyeTop)[1]).toBeCloseTo(1.515, 9);
  });

  it("VRM1 의 왼눈 바깥쪽 선은 VRM0 에서도 왼눈 바깥쪽으로 간다", () => {
    const vrm1 = frame(1);
    const vrm0 = frame(-1);
    const outer = characterFaceToCanonical(vrm1, "eyes", "left", [0.032 + 0.01, 1.5, 0.05]);
    const [x] = characterFaceFromCanonical(vrm0, "eyes", "left", outer);
    expect(x).toBeCloseTo(-0.042, 9);
  });

  it("두 눈이 없거나 값이 비정상이면 표준 좌표계를 만들지 않는다", () => {
    expect(characterFaceFrameFromLandmarks(null)).toBeNull();
    expect(characterFaceFrameFromLandmarks({ ...landmarks(1), eyes: [landmarks(1).eyes[0]!] })).toBeNull();
    expect(characterFaceFrameFromLandmarks({ ...landmarks(1), midX: Number.NaN })).toBeNull();
  });
});
