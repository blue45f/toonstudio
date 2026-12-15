import { describe, expect, it } from "vitest";

import {
  WEBTOON_PROCEDURAL_POSE_PRESETS,
  listWebtoonPosePresets,
  solveMultiActorStageGrounding,
} from "./webtoon-pose-and-multi-actor-grounding";

describe("webtoon-pose-and-multi-actor-grounding", () => {
  it("provides 40 curated procedural webtoon poses evenly spanning all 4 categories", () => {
    expect(WEBTOON_PROCEDURAL_POSE_PRESETS.length).toBeGreaterThanOrEqual(40);
    expect(listWebtoonPosePresets({ category: "action" })).toHaveLength(10);
    expect(listWebtoonPosePresets({ category: "romance_couple" })).toHaveLength(10);
    expect(listWebtoonPosePresets({ category: "daily_school_cafe" })).toHaveLength(10);
    expect(listWebtoonPosePresets({ category: "dramatic_dialogue" })).toHaveLength(10);

    const uniqueIds = new Set(WEBTOON_PROCEDURAL_POSE_PRESETS.map((p) => p.id));
    expect(uniqueIds.size).toBe(WEBTOON_PROCEDURAL_POSE_PRESETS.length);

    for (const pose of WEBTOON_PROCEDURAL_POSE_PRESETS) {
      expect(pose.labelKo.trim().length).toBeGreaterThan(2);
      expect(pose.footFloorClearance.leftY).toBeGreaterThanOrEqual(0);
      expect(pose.footFloorClearance.rightY).toBeGreaterThanOrEqual(0);
      expect(pose.cameraSuggestion.fovDeg).toBeGreaterThanOrEqual(24);
      expect(pose.cameraSuggestion.fovDeg).toBeLessThanOrEqual(75);
      if (pose.pairedWithPoseId) {
        expect(uniqueIds.has(pose.pairedWithPoseId)).toBe(true);
      }
    }
  });

  it("filters poses by category, pairRole, and Korean keyword", () => {
    const partners = listWebtoonPosePresets({
      category: "romance_couple",
      pairRole: "partner",
    });
    expect(partners).toHaveLength(5);
    const umbrella = listWebtoonPosePresets({ query: "우산" });
    expect(umbrella).toHaveLength(2);
  });

  it("clamps sunken actors so every foot effector satisfies Y >= 0", () => {
    const solved = solveMultiActorStageGrounding([
      {
        actorId: "hero",
        poseId: "action-hero-landing",
        position: [0, 0.3, 0], // leftFoot at 0.3 - 0.92 = -0.62 -> must lift +0.62
        yawDeg: 0,
        leftFootLocalY: -0.92,
        rightFootLocalY: -0.85,
      },
      {
        actorId: "rival",
        poseId: "action-high-roundhouse",
        position: [2, -0.5, 0], // deeply sunken below floor
        yawDeg: 180,
        leftFootLocalY: -0.9,
        rightFootLocalY: -0.2,
      },
    ]);

    expect(solved.allFeetGrounded).toBe(true);
    for (const actor of solved.actors) {
      expect(actor.leftFootWorldY).toBeGreaterThanOrEqual(0);
      expect(actor.rightFootWorldY).toBeGreaterThanOrEqual(0);
      expect(actor.floorLiftAppliedMeters).toBeGreaterThan(0);
    }
  });

  it("separates unintended torso overlap while permitting intentional romance close contact", () => {
    const standard = solveMultiActorStageGrounding([
      { actorId: "a", position: [0, 0.92, 0], yawDeg: 90, torsoRadiusMeters: 0.24 },
      { actorId: "b", position: [0.05, 0.92, 0], yawDeg: -90, torsoRadiusMeters: 0.24 },
    ]);
    expect(standard.collisionResolutions).toBeGreaterThan(0);
    const [sa, sb] = standard.actors;
    const standardDist = Math.hypot(sb!.position[0] - sa!.position[0], sb!.position[2] - sa!.position[2]);
    expect(standardDist).toBeGreaterThanOrEqual(0.24 + 0.24 + 0.06 - 1e-3);

    const romance = solveMultiActorStageGrounding([
      {
        actorId: "lead",
        poseId: "romance-back-hug-lead",
        position: [0, 0.92, 0],
        yawDeg: 0,
        torsoRadiusMeters: 0.24,
        interactionMode: "romance_close_contact",
        closeContactPartnerId: "partner",
      },
      {
        actorId: "partner",
        poseId: "romance-back-hug-partner",
        position: [0.3, 0.92, 0],
        yawDeg: 180,
        torsoRadiusMeters: 0.24,
        interactionMode: "romance_close_contact",
        closeContactPartnerId: "lead",
      },
    ]);
    expect(romance.closeContactPairs).toEqual([["lead", "partner"]]);
    expect(romance.collisionResolutions).toBe(0);
    const [rl, rp] = romance.actors;
    const romanceDist = Math.hypot(rp!.position[0] - rl!.position[0], rp!.position[2] - rl!.position[2]);
    expect(romanceDist).toBeCloseTo(0.3, 3);
    expect(romanceDist).toBeLessThan(standardDist);
  });

  it("computes deterministic reciprocal eye-line gaze vectors and handles coincident spawns & duplicates", () => {
    const solved = solveMultiActorStageGrounding([
      {
        actorId: "tall",
        position: [0, 0.95, 0],
        yawDeg: 0,
        eyeHeightMeters: 1.78,
        gazeTargetActorId: "short",
      },
      {
        actorId: "short",
        position: [0, 0.95, 1.2],
        yawDeg: 180,
        eyeHeightMeters: 1.54,
        gazeTargetActorId: "tall",
      },
    ]);
    const tall = solved.actors[0]!;
    const short = solved.actors[1]!;

    expect(tall.gaze.targetFound).toBe(true);
    expect(short.gaze.targetFound).toBe(true);
    // Tall looks slightly downward toward short; short looks upward toward tall
    expect(tall.gaze.pitchDeg).toBeLessThan(0);
    expect(short.gaze.pitchDeg).toBeGreaterThan(0);
    expect(tall.gaze.direction[2]).toBeGreaterThan(0.9);
    expect(short.gaze.direction[2]).toBeLessThan(-0.9);
    expect(tall.gaze.distanceMeters).toBeCloseTo(short.gaze.distanceMeters, 3);

    // Coincident spawn resolves deterministically without NaN
    const coincident = solveMultiActorStageGrounding([
      { actorId: "x1", position: [0, 0.92, 0], yawDeg: 0 },
      { actorId: "x2", position: [0, 0.92, 0], yawDeg: 0 },
    ]);
    expect(Number.isFinite(coincident.actors[0]!.position[0])).toBe(true);
    expect(coincident.actors[0]!.position[0]).not.toBe(coincident.actors[1]!.position[0]);

    // Reject duplicate actor IDs
    expect(() =>
      solveMultiActorStageGrounding([
        { actorId: "dup", position: [0, 1, 0], yawDeg: 0 },
        { actorId: "dup", position: [1, 1, 0], yawDeg: 0 },
      ]),
    ).toThrow(/Duplicate actorId/u);
  });
});
