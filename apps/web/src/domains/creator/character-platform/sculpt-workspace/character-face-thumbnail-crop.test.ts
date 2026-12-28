import { describe, expect, it } from "vitest";

import {
  CHARACTER_FACE_THUMBNAIL_ASPECT,
  characterFaceCrop,
  characterFaceViewDirection,
  deriveCharacterFaceLandmarks,
  type CharacterFaceLandmarks,
} from "./character-face-thumbnail-crop";

import type { CharacterFaceRenderKind } from "./character-face-render-plan";
import type { StudioVrmHeadFit, StudioVrmHeadProfile } from "../../vrm/studio-vrm-head-fit";

/** VRM1(얼굴 +z) 표본: sample.vrm 의 실측 규모(눈 흰자 상자 ±0.069, 턱 −0.034, 정수리 0.206). */
const VRM1: CharacterFaceLandmarks = {
  frontSign: 1,
  eyeCenter: [0, 0.058, 0.075],
  eyeHalfWidth: 0.069,
  eyeHalfHeight: 0.02,
  chinY: -0.034,
  crownY: 0.206,
  headCenter: [0, 0.09, 0.0],
  headHalfWidth: 0.104,
  faceFront: 0.104,
};

/** 같은 머리를 VRM0 규약(얼굴 −z, 좌우도 뒤집힘)으로 둔 것. */
function mirrored(landmarks: CharacterFaceLandmarks): CharacterFaceLandmarks {
  const flip = (v: readonly [number, number, number]) => [-v[0], v[1], -v[2]] as const;
  return { ...landmarks, frontSign: -1, eyeCenter: flip(landmarks.eyeCenter), headCenter: flip(landmarks.headCenter) };
}

const KINDS: readonly CharacterFaceRenderKind[] = ["face-shape", "eyes", "irises", "nose", "mouth", "ears", "expression"];

describe("얼굴 파츠 카드 크롭(G11)", () => {
  it("카드 종류마다 그 부위를 틀 가운데에 담고 4:5 비율을 지킨다", () => {
    for (const kind of KINDS) {
      const crop = characterFaceCrop(kind, VRM1);
      expect(crop.halfWidth / crop.halfHeight).toBeCloseTo(CHARACTER_FACE_THUMBNAIL_ASPECT, 6);
      expect(Math.hypot(...crop.viewDirection)).toBeCloseTo(1, 6);
      expect(crop.up).toEqual([0, 1, 0]);
    }
    const eyes = characterFaceCrop("eyes", VRM1);
    const irises = characterFaceCrop("irises", VRM1);
    const nose = characterFaceCrop("nose", VRM1);
    const mouth = characterFaceCrop("mouth", VRM1);
    const shape = characterFaceCrop("face-shape", VRM1);
    // 두 눈이 모두 들어가고(바깥 눈꼬리 + 여유), 눈동자는 화면 오른쪽 눈 하나를 가까이 잡는다.
    expect(eyes.halfWidth).toBeGreaterThan(VRM1.eyeHalfWidth * 1.05);
    expect(irises.halfWidth).toBeLessThan(VRM1.eyeHalfWidth);
    expect(irises.target[0]).toBeGreaterThan(VRM1.eyeHalfWidth * 0.4);
    expect(irises.target[0] + irises.halfWidth).toBeLessThanOrEqual(eyes.target[0] + eyes.halfWidth);
    // 코는 눈 영역보다 앞(얼굴 앞면)을 겨눈다.
    expect(nose.target[2]).toBeCloseTo(VRM1.faceFront, 9);
    // 눈 → 코 → 입 → 턱 순서로 내려간다.
    expect(eyes.target[1]).toBeLessThanOrEqual(VRM1.eyeCenter[1]);
    expect(nose.target[1]).toBeLessThan(eyes.target[1]);
    expect(mouth.target[1]).toBeLessThan(nose.target[1]);
    expect(mouth.target[1]).toBeGreaterThan(VRM1.chinY);
    // 카드는 4:5 이미지를 가운데 정사각형으로 잘라 보이기도 한다. 얼굴형은 턱 끝부터 가장 긴 카드(+16%)의 정수리까지,
    // 가장 넓은 카드(+10%)의 머리 폭까지 그 정사각형(target ± halfWidth) 안에 담는다.
    const growth = (VRM1.crownY - 0) * 0.16;
    expect(shape.target[1] - shape.halfWidth).toBeLessThan(VRM1.chinY);
    expect(shape.target[1] + shape.halfWidth).toBeGreaterThan(VRM1.crownY + growth);
    expect(shape.halfWidth).toBeGreaterThan(VRM1.headHalfWidth * 1.1);
    // 눈 · 입도 가운데 정사각형 안에 피사체가 들어온다.
    expect(Math.abs(eyes.target[1] - VRM1.eyeCenter[1]) + VRM1.eyeHalfHeight).toBeLessThan(eyes.halfWidth);
    expect(eyes.halfWidth).toBeGreaterThan(VRM1.eyeHalfWidth);
  });

  it("표정을 정면으로 확대해 정사각형 카드 안에 양 눈과 눈썹·턱을 담는다", () => {
    const crop = characterFaceCrop("expression", VRM1);
    expect(crop.viewDirection).toEqual([0, 0, 1]);
    expect(crop.target[0]).toBe(VRM1.eyeCenter[0]);
    expect(crop.halfWidth).toBeGreaterThan(VRM1.eyeHalfWidth);
    expect(crop.halfWidth).toBeLessThan(VRM1.headHalfWidth);
    expect(crop.target[1] - crop.halfWidth).toBeLessThan(VRM1.chinY);
    expect(crop.target[1] + crop.halfWidth).toBeGreaterThan(VRM1.eyeCenter[1] + VRM1.eyeHalfHeight * 1.9);
    expect(crop.target[1] + crop.halfHeight).toBeLessThan(VRM1.crownY);
  });

  it("정면 카드는 얼굴 앞에서, 코는 3/4 각도에서, 귀는 옆에서 찍는다", () => {
    const front = characterFaceCrop("eyes", VRM1).viewDirection;
    expect(front[2]).toBeCloseTo(1, 6);
    const nose = characterFaceCrop("nose", VRM1).viewDirection;
    expect(nose[2]).toBeGreaterThan(0.85);
    expect(nose[0]).toBeGreaterThan(0.3);
    const ears = characterFaceCrop("ears", VRM1);
    expect(ears.viewDirection[0]).toBeGreaterThan(0.95);
    // 귀 크롭 중심은 카메라 쪽 옆머리(화면 오른쪽 축 = +x)에 있다.
    expect(ears.target[0]).toBeGreaterThan(VRM1.headHalfWidth * 0.8);
  });

  it("얼굴이 −z 인 VRM0 도 같은 방향으로 찍는다(크롭이 머리 축으로 정확히 뒤집힌다)", () => {
    const vrm0 = mirrored(VRM1);
    for (const kind of KINDS) {
      const a = characterFaceCrop(kind, VRM1);
      const b = characterFaceCrop(kind, vrm0);
      expect(b.target[0]).toBeCloseTo(-a.target[0], 9);
      expect(b.target[1]).toBeCloseTo(a.target[1], 9);
      expect(b.target[2]).toBeCloseTo(-a.target[2], 9);
      expect(b.viewDirection[0]).toBeCloseTo(-a.viewDirection[0], 9);
      expect(b.viewDirection[1]).toBeCloseTo(a.viewDirection[1], 9);
      expect(b.viewDirection[2]).toBeCloseTo(-a.viewDirection[2], 9);
      expect(b.halfHeight).toBeCloseTo(a.halfHeight, 9);
    }
    // 카메라는 언제나 얼굴 앞(얼굴 방향 부호 쪽)에 선다.
    expect(characterFaceViewDirection(-1, 0, 0)[2]).toBeCloseTo(-1, 9);
  });

  it("실측 프로필 · 눈 영역에서 기준점을 만들고, 없으면 두상 실측으로 근사한다", () => {
    const fit: StudioVrmHeadFit = {
      source: "mesh",
      center: [0, 0.09, 0],
      eyeCenter: [0, 0.064, 0.03],
      radiusX: 0.1,
      radiusY: 0.13,
      radiusZ: 0.12,
      faceFront: 0.1,
      frontSign: 1,
    };
    const profile: StudioVrmHeadProfile = {
      version: 1,
      frontSign: 1,
      sampleCount: 200,
      slabs: [
        { y0: -0.03, y1: 0.0, count: 40, minX: -0.06, maxX: 0.06, minD: 0, maxD: 0.1, rim: [] },
        { y0: 0.0, y1: 0.2, count: 160, minX: -0.1, maxX: 0.1, minD: -0.1, maxD: 0.11, rim: [] },
        { y0: 0.2, y1: 0.24, count: 0, minX: 0, maxX: 0, minD: 0, maxD: 0, rim: [] },
      ],
    };
    const measured = deriveCharacterFaceLandmarks(fit, profile, { min: [-0.07, 0.04, 0.06], max: [0.07, 0.08, 0.09] });
    expect(measured.chinY).toBeCloseTo(-0.03, 9);
    expect(measured.crownY).toBeCloseTo(0.2, 9);
    expect(measured.eyeCenter).toEqual([0, 0.06, 0.075]);
    expect(measured.eyeHalfWidth).toBeCloseTo(0.07, 9);
    const estimated = deriveCharacterFaceLandmarks(fit, null, null);
    expect(estimated.eyeCenter).toEqual([0, 0.064, 0.1]);
    expect(estimated.chinY).toBeLessThan(estimated.eyeCenter[1]);
    expect(estimated.crownY).toBeGreaterThan(estimated.eyeCenter[1]);
    const vrm0 = deriveCharacterFaceLandmarks({ ...fit, frontSign: -1, eyeCenter: [0, 0.064, -0.03] }, null, null);
    expect(vrm0.eyeCenter[2]).toBeCloseTo(-0.1, 9);
  });
});
