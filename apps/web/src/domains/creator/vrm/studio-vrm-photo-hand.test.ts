import { describe, expect, it } from "vitest";

import {
  createStudioVrmPhotoHandInferenceResult,
  createStudioVrmPhotoHandUnavailableResult,
} from "./studio-vrm-photo-hand";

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

describe("studio VRM still-photo hand boundary", () => {
  it("accepts zero, one, and two strictly correlated 21-point hands", () => {
    const none = createStudioVrmPhotoHandInferenceResult(result([]), { mirror: false });
    expect(none).toMatchObject({ status: "not-detected", detectedSides: [], fingerEdits: {} });

    const one = createStudioVrmPhotoHandInferenceResult(result(["Left"]), {
      mirror: false,
    });
    expect(one.status).toBe("detected");
    expect(one.detectedSides).toEqual(["left"]);
    expect(one.fingerEdits.leftIndexProximal).toBeDefined();
    expect(one.fingerEdits.rightIndexProximal).toBeUndefined();

    const two = createStudioVrmPhotoHandInferenceResult(result(["Left", "Right"]), {
      mirror: false,
    });
    expect(two.detectedSides).toEqual(["left", "right"]);
    expect(two.fingerEdits.leftThumbDistal).toBeDefined();
    expect(two.fingerEdits.rightThumbDistal).toBeDefined();
  });

  it("puts each hand on the arm the pose solver gives it", () => {
    const copied = createStudioVrmPhotoHandInferenceResult(result(["Left"]), { mirror: false });
    const mirrored = createStudioVrmPhotoHandInferenceResult(result(["Left"]), { mirror: true });
    expect(copied.detectedSides).toEqual(["left"]);
    expect(mirrored.detectedSides).toEqual(["right"]);
  });

  it("leans the thumb the way it was seen, whichever arm the hand goes to", () => {
    const seen = { ...result(["Left"]), worldLandmarks: [handWithThumb()] };
    const thumb = (mirror: boolean) => {
      const { fingerEdits } = createStudioVrmPhotoHandInferenceResult(seen, { mirror });
      return (fingerEdits.leftThumbMetacarpal ?? fingerEdits.rightThumbMetacarpal)![0];
    };
    expect(Math.abs(thumb(false))).toBeGreaterThan(0.1);
    expect(thumb(true)).toBeCloseTo(thumb(false), 6);
  });

  it("trusts the wrist the hand sits on over a wrong label", () => {
    const raw = result(["Right", "Right"]);
    const body = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
    body[15] = { ...raw.landmarks[0]![0]! };
    body[16] = { ...raw.landmarks[1]![0]! };
    const hands = createStudioVrmPhotoHandInferenceResult(raw, { mirror: false, bodyLandmarks: body });
    expect(hands.detectedSides).toEqual(["left", "right"]);
    expect(hands.ambiguousSides).toEqual([]);
    expect(hands.detections.map(({ handedness }) => handedness)).toEqual(["Right", "Right"]);
  });

  it("fails closed for duplicate mapped sides instead of using detector array order", () => {
    const duplicate = createStudioVrmPhotoHandInferenceResult(result(["Left", "Left"]), {
      mirror: false,
    });
    expect(duplicate.status).toBe("not-detected");
    expect(duplicate.ambiguousSides).toEqual(["left"]);
    expect(duplicate.warnings).toContain("ambiguous-side");
    expect(duplicate.fingerEdits).toEqual({});
  });

  it("preserves the body path by representing low-confidence and unavailable hands without fingers", () => {
    const low = createStudioVrmPhotoHandInferenceResult(result(["Right"], [0.2]), {
      mirror: false,
    });
    expect(low.status).toBe("not-detected");
    expect(low.warnings).toEqual(["low-confidence"]);
    expect(createStudioVrmPhotoHandUnavailableResult("model-unavailable")).toMatchObject({
      status: "unavailable",
      warnings: ["model-unavailable"],
      fingerEdits: {},
    });
  });

  it("rejects malformed counts, coordinates, category labels, scores, and excessive hands", () => {
    const short = result(["Left"]);
    short.landmarks[0] = short.landmarks[0]!.slice(0, 20);
    expect(() => createStudioVrmPhotoHandInferenceResult(short, { mirror: false }))
      .toThrowError(expect.objectContaining({ code: "protocol" }));

    const nonFinite = result(["Left"]);
    nonFinite.worldLandmarks[0]![4]!.z = Number.NaN;
    expect(() => createStudioVrmPhotoHandInferenceResult(nonFinite, { mirror: false }))
      .toThrowError(expect.objectContaining({ code: "protocol" }));

    const invalidLabel = result(["Left"]);
    invalidLabel.handedness[0]![0]!.categoryName = "Unknown" as "Left";
    expect(() => createStudioVrmPhotoHandInferenceResult(invalidLabel, { mirror: false }))
      .toThrowError(expect.objectContaining({ code: "protocol" }));

    const invalidScore = result(["Left"]);
    invalidScore.handedness[0]![0]!.score = 2;
    expect(() => createStudioVrmPhotoHandInferenceResult(invalidScore, { mirror: false }))
      .toThrowError(expect.objectContaining({ code: "protocol" }));

    expect(() => createStudioVrmPhotoHandInferenceResult(result(["Left", "Right", "Left"]), {
      mirror: false,
    })).toThrowError(expect.objectContaining({ code: "protocol" }));

    const uncorrelated = result(["Left"]);
    uncorrelated.worldLandmarks = [];
    expect(() => createStudioVrmPhotoHandInferenceResult(uncorrelated, { mirror: false }))
      .toThrowError(expect.objectContaining({ code: "protocol" }));
  });

  it("supports the deprecated handednesses field while preferring the current field", () => {
    const legacy = result(["Right"]);
    const raw = {
      landmarks: legacy.landmarks,
      worldLandmarks: legacy.worldLandmarks,
      handednesses: legacy.handedness,
    };
    expect(createStudioVrmPhotoHandInferenceResult(raw, { mirror: false }).detectedSides)
      .toEqual(["right"]);
  });
});
