import { describe, expect, it } from "vitest";

import {
  STUDIO_VRM_HAND_POSE_TYPES,
  createRestingHand,
  createStudioVrmFingerCurlPose,
  createStudioVrmFingerSpreadPose,
  mergeStudioVrmFingerCurl,
  readStudioVrmFingerSpreadDegrees,
  studioVrmFingerSpreadControl,
  createStudioVrmHandPose,
  studioVrmHandPoseGlyphCurls,
  type StudioVrmHandPoseType,
} from "./studio-vrm-hand-poses";

const FINGERS = ["Index", "Middle", "Ring", "Little"] as const;
const DEGREES = 180 / Math.PI;

describe("natural normalized-VRM hand poses", () => {
  it.each(STUDIO_VRM_HAND_POSE_TYPES)("defines a complete, mirrored hand for %s", (type) => {
    const right = createStudioVrmHandPose("right", type);
    const left = createStudioVrmHandPose("left", type);
    expect(createStudioVrmHandPose("right", type, "card")).toEqual(type === "relaxed" ? createRestingHand("right") : right);
    expect(createStudioVrmHandPose("left", type, "card")).toEqual(type === "relaxed" ? createRestingHand("left") : left);
    expect(Object.keys(right)).toHaveLength(15);
    expect(Object.keys(left)).toHaveLength(15);
    for (const [bone, rotation] of Object.entries(right)) {
      expect(bone.startsWith("right")).toBe(true);
      expect(rotation.every(Number.isFinite)).toBe(true);
      const mirrored = left[bone.replace(/^right/, "left")];
      expect(mirrored[0]).toBeCloseTo(rotation[0], 10);
      expect(mirrored[1]).toBeCloseTo(-rotation[1], 10);
      expect(mirrored[2]).toBeCloseTo(-rotation[2], 10);
    }
    for (const finger of FINGERS) {
      const middle = right[`right${finger}Intermediate`];
      const distal = right[`right${finger}Distal`];
      expect(distal[2]).toBeLessThanOrEqual(middle[2]);
      expect(middle[1]).toBe(0);
      expect(distal[1]).toBe(0);
    }
  });

  it("새 인물의 양손은 검지부터 새끼손가락까지 조금씩 더 굽고 좌우 대칭이다", () => {
    const right = createRestingHand("right");
    const left = createRestingHand("left");
    expect(Object.keys(right)).toHaveLength(15);
    expect(Object.keys(left)).toHaveLength(15);
    for (const [bone, [x, y, z]] of Object.entries(right)) {
      expect(bone).toMatch(/^right(Thumb|Index|Middle|Ring|Little)/);
      const mirror = left[bone.replace(/^right/, "left")];
      expect(mirror[0]).toBeCloseTo(x, 10);
      expect(mirror[1]).toBeCloseTo(-y, 10);
      expect(mirror[2]).toBeCloseTo(-z, 10);
    }
    FINGERS.forEach((finger, index) => {
      const [, spread, flex] = right[`right${finger}Proximal`];
      expect(spread * DEGREES).toBeCloseTo([4, 1, -2, -7.5][index]);
      expect(flex * DEGREES).toBeCloseTo(10 + 3 * index);
      const middle = right[`right${finger}Intermediate`][2];
      const distal = right[`right${finger}Distal`][2];
      expect(middle).toBeGreaterThan(flex);
      expect(distal / middle).toBeCloseTo(2 / 3, 1);
    });
    expect(right.rightThumbDistal[2] * DEGREES).toBeCloseTo(9);
    const motion = createStudioVrmHandPose("right", "relaxed");
    expect(motion.rightThumbDistal[2] * DEGREES).toBeCloseTo(6);
    expect(motion.rightLittleProximal[1] * DEGREES).toBeCloseTo(-5);
    expect(motion.rightLittleProximal[2] * DEGREES).toBeCloseTo(24);
  });

  it("replaces every thumb segment when switching away from a grip", () => {
    const hand = {
      ...createStudioVrmHandPose("right", "holding"),
      ...createStudioVrmHandPose("right", "relaxed"),
    };
    expect(hand).toEqual(createStudioVrmHandPose("right", "relaxed"));
    expect(hand.rightThumbMetacarpal).not.toEqual(createStudioVrmHandPose("right", "holding").rightThumbMetacarpal);
  });

  it("relaxes each finger by a different amount instead of producing a uniform claw", () => {
    const hand = createStudioVrmHandPose("right", "relaxed");
    const proximal = FINGERS.map((finger) => hand[`right${finger}Proximal`][2]);
    expect(new Set(proximal).size).toBe(4);
    expect(proximal).toEqual([...proximal].sort((a, b) => a - b));
  });

  it.each(["left", "right"] as const)("%s OK 손의 실제 중지는 약하게 펴고 검지는 원을 만들 만큼 굽힌다", (side) => {
    const hand = createStudioVrmHandPose(side, "okSign");
    const fist = createStudioVrmHandPose(side, "fist");
    const flexion = (pose: typeof hand, finger: string) => ["Proximal", "Intermediate", "Distal"]
      .reduce((sum, segment) => sum + Math.abs(pose[`${side}${finger}${segment}`][2]), 0);
    expect(flexion(hand, "Middle")).toBeGreaterThan(0);
    expect(flexion(hand, "Middle")).toBeLessThan(flexion(fist, "Middle") * 0.1);
    expect(flexion(hand, "Index")).toBeGreaterThan(flexion(fist, "Index") * 0.5);
    const pip = Math.abs(hand[`${side}MiddleIntermediate`][2]);
    const dip = Math.abs(hand[`${side}MiddleDistal`][2]);
    expect(dip / pip).toBeCloseTo(2 / 3, 5);
  });

  it("authors thumb opposition through the CMC instead of hinging only MCP/IP", () => {
    for (const pose of ["fist", "holding", "penGrip", "relaxed"] as const) {
      const hand = createStudioVrmHandPose("right", pose);
      expect(Math.abs(hand.rightThumbMetacarpal[0])).toBeGreaterThan(0);
      expect(Math.abs(hand.rightThumbMetacarpal[1])).toBeGreaterThan(0);
    }
  });

  it("does not emit body, wrist or opposite-hand edits", () => {
    for (const name of Object.keys(createStudioVrmHandPose("left", "fist"))) {
      expect(name).toMatch(/^left(Thumb|Index|Middle|Ring|Little)/);
    }
  });

  it("provides independent result arrays and rejects inherited pose keys", () => {
    const first = createStudioVrmHandPose("right", "fist");
    first.rightIndexProximal[2] = 999;
    expect(createStudioVrmHandPose("right", "fist").rightIndexProximal[2]).not.toBe(999);
    for (const type of ["unknown", "__proto__", "constructor"]) {
      expect(createStudioVrmHandPose("right", type as StudioVrmHandPoseType))
        .toEqual(createStudioVrmHandPose("right", "relaxed"));
    }
  });

  it("derives thumbnail curls from the actual joint rotations", () => {
    const folded = createStudioVrmHandPose("right", "fist");
    for (const type of STUDIO_VRM_HAND_POSE_TYPES) {
      const hand = type === "relaxed" ? createRestingHand("right") : createStudioVrmHandPose("right", type);
      const curls = studioVrmHandPoseGlyphCurls(type);
      expect(curls).toHaveLength(5);
      curls.forEach((curl) => {
        expect(curl).toBeGreaterThanOrEqual(0);
        expect(curl).toBeLessThanOrEqual(1);
      });
      FINGERS.forEach((finger, index) => {
        const names = ["Proximal", "Intermediate", "Distal"].map((segment) => `right${finger}${segment}`);
        const sum = names.reduce((total, name) => total + Math.max(0, hand[name][2]), 0);
        const maximum = names.reduce((total, name) => total + folded[name][2], 0);
        expect(curls[index + 1]).toBeCloseTo(Math.min(1, sum / maximum), 10);
      });
    }
  });
});

describe("coupled finger curl control", () => {
  it.each([0, 1, 20, 45, 60, 90, 1000])("keeps the slider readback and joint order at %s degrees", (input) => {
    const expected = Math.min(90, input);
    for (const side of ["left", "right"] as const) {
      const hand = createStudioVrmFingerCurlPose(side, input);
      expect(Object.keys(hand)).toHaveLength(15);
      const proximal = Math.abs(hand[`${side}IndexProximal`][2]) * DEGREES;
      const middle = Math.abs(hand[`${side}IndexIntermediate`][2]) * DEGREES;
      const distal = Math.abs(hand[`${side}IndexDistal`][2]) * DEGREES;
      expect(proximal).toBeCloseTo(expected);
      expect(middle).toBeGreaterThanOrEqual(proximal - 1e-10);
      expect(distal).toBeLessThanOrEqual(middle);
      expect(Math.abs(hand[`${side}ThumbProximal`][1]) * DEGREES / 0.6).toBeCloseTo(expected);
    }
  });

  it.each(["thumb", "index", "middle", "ring", "little"] as const)("updates only the requested %s", (finger) => {
    const patch = createStudioVrmFingerCurlPose("left", 30, finger);
    expect(Object.keys(patch)).toHaveLength(3);
    expect(Object.keys(patch).every((bone) => bone.toLowerCase().startsWith(`left${finger}`))).toBe(true);
  });

  it("ignores non-finite input instead of resetting the hand", () => {
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(createStudioVrmFingerCurlPose("right", value)).toEqual({});
    }
    expect(createStudioVrmFingerCurlPose("right", -40)).toEqual(createStudioVrmFingerCurlPose("right", 0));
  });
});

describe("손가락 굽힘과 벌림을 따로 조절", () => {
  it.each(["left", "right"] as const)("%s에서 각 손가락의 벌림은 한 마디의 Y축만 바꾸고 굽힘은 그 값을 유지한다", side => {
    const hand = createStudioVrmHandPose(side, "peace");
    for (const finger of ["thumb", "index", "middle", "ring", "little"] as const) {
      const { bone } = studioVrmFingerSpreadControl(side, finger);
      const spread = createStudioVrmFingerSpreadPose(hand, side, finger, 6);
      expect(Object.keys(spread)).toEqual([bone]);
      expect(spread[bone][0]).toBe(hand[bone][0]);
      expect(spread[bone][2]).toBe(hand[bone][2]);
      expect(readStudioVrmFingerSpreadDegrees(spread, side, finger)).toBe(6);
      const bent = mergeStudioVrmFingerCurl({ ...hand, ...spread }, createStudioVrmFingerCurlPose(side, 37, finger));
      expect(Object.keys(bent)).toHaveLength(3);
      expect(bent[bone][1]).toBe(spread[bone][1]);
      const probe = finger === "thumb" ? bent[side + "ThumbProximal"][1] / 0.6 : bent[bone][2];
      expect(probe * DEGREES).toBeCloseTo(side === "left" ? -37 : 37);
      const whole = mergeStudioVrmFingerCurl({ ...hand, ...spread }, createStudioVrmFingerCurlPose(side, 30));
      expect(whole[bone][1]).toBe(spread[bone][1]);
    }
  });

  it("굽힘이 달라져도 직접 보정한 비틀림과 두 끝마디의 굽힘 차이를 보존한다", () => {
    const current = createStudioVrmFingerCurlPose("right", 25, "index");
    current.rightIndexProximal[1] = 0.12;
    current.rightIndexIntermediate[0] = 0.03;
    current.rightIndexIntermediate[2] += 0.06;
    current.rightIndexDistal[2] -= 0.04;
    const target = createStudioVrmFingerCurlPose("right", 40, "index");
    const result = mergeStudioVrmFingerCurl(current, target);
    expect(result.rightIndexProximal[1]).toBe(0.12);
    expect(result.rightIndexIntermediate[0]).toBe(0.03);
    expect(result.rightIndexIntermediate[2]).toBeCloseTo(target.rightIndexIntermediate[2] + 0.06);
    expect(result.rightIndexDistal[2]).toBeCloseTo(target.rightIndexDistal[2] - 0.04);
    for (const joint of Object.values(current)) joint[2] *= -1;
    const mirrored = mergeStudioVrmFingerCurl(current, target);
    expect(mirrored.rightIndexIntermediate[2]).toBeCloseTo(result.rightIndexIntermediate[2]);
    expect(mirrored.rightIndexDistal[2]).toBeCloseTo(result.rightIndexDistal[2]);
    const repeated = mergeStudioVrmFingerCurl(result, target);
    expect(repeated.rightIndexIntermediate[2]).toBeCloseTo(result.rightIndexIntermediate[2]);
    expect(repeated.rightIndexDistal[2]).toBeCloseTo(result.rightIndexDistal[2]);
  });

  it("양손에서 같은 벌림 표시값은 대칭이고 관절 한도를 넘지 않는다", () => {
    for (const finger of ["thumb", "index", "middle", "ring", "little"] as const) {
      const right = studioVrmFingerSpreadControl("right", finger);
      const left = studioVrmFingerSpreadControl("left", finger);
      for (const degrees of [82, -83, 8, -7]) {
        const a = createStudioVrmFingerSpreadPose({}, "right", finger, degrees);
        const b = createStudioVrmFingerSpreadPose({}, "left", finger, degrees);
        expect(a[right.bone][1]).toBeCloseTo(-b[left.bone][1]);
        expect(readStudioVrmFingerSpreadDegrees(a, "right", finger)).toBe(Math.max(right.min, Math.min(right.max, degrees)));
      }
      expect(createStudioVrmFingerSpreadPose({}, "right", finger, NaN)).toEqual({});
    }
  });
});
