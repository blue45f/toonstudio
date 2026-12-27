import { describe, expect, it } from "vitest";

import {
  CROQUIS_TIMER_PRESETS,
  INTERACTION_PRESETS,
  MAX_STAGE_ACTORS,
  MIN_STAGE_ACTORS,
  addActorToStage,
  applyInteractionPreset,
  attachPropToStage,
  buildActorAnatomyGuide,
  buildCutLightingSync,
  buildStageExportSnapshot,
  createMultiActorStage,
  detectStageAabbOverlaps,
  kelvinToHex,
  removeActorFromStage,
  removePropFromStage,
  resolveStageCollisions,
  simulateSpringClothHair,
  updateActorProportion,
  type InteractionPresetId,
  type LightingMoodId,
  type MultiActorStageState,
} from "./multi-actor-physics-compositor";

describe("multi-actor-physics-compositor engine", () => {
  it("creates a grounded 1~4 actor stage with bounds clamping and zero collisions", () => {
    const single = createMultiActorStage({ actorCount: 0 });
    expect(single.actors).toHaveLength(MIN_STAGE_ACTORS);
    expect(single.actors[0]?.position[1]).toBe(0);

    const quartet = createMultiActorStage({ actorCount: 9 });
    expect(quartet.actors).toHaveLength(MAX_STAGE_ACTORS);
    expect(detectStageAabbOverlaps(quartet.actors, quartet.props)).toHaveLength(0);
    for (const actor of quartet.actors) {
      expect(actor.position[1]).toBe(0);
    }

    const capped = addActorToStage(quartet);
    expect(capped.stage.actors).toHaveLength(MAX_STAGE_ACTORS);

    const shrunk = removeActorFromStage(quartet, "actor-4");
    expect(shrunk.stage.actors).toHaveLength(3);
    expect(shrunk.remainingCollisions).toBe(0);
  });

  it("applies all 5 two-actor interaction presets cleanly with zero AABB collisions", () => {
    const base = createMultiActorStage({ actorCount: 1 });
    const presetIds: readonly InteractionPresetId[] = INTERACTION_PRESETS.map((p) => p.id);
    expect(presetIds).toHaveLength(5);

    for (const presetId of presetIds) {
      const result = applyInteractionPreset(base, presetId);
      expect(result.stage.presetId).toBe(presetId);
      expect(result.stage.actors.length).toBeGreaterThanOrEqual(2);
      expect(result.remainingCollisions).toBe(0);
    }

    const cafe = applyInteractionPreset(base, "cafe-table").stage;
    const table = cafe.props.find((p) => p.snapSlot === "floorSnap");
    const mug = cafe.props.find((p) => p.snapSlot === "deskSurface");
    expect(table?.position[1]).toBe(0);
    expect(mug).toBeDefined();
    expect(mug?.position[1]).toBeCloseTo((table?.halfExtents[1] ?? 0) * 2, 3);
    expect(mug?.supportPropId).toBe(table?.id);

    const combat = applyInteractionPreset(base, "combat-standoff").stage;
    const blade = combat.props.find((p) => p.snapSlot === "rightHand");
    expect(blade?.attachedActorId).toBe("actor-1");
  });

  it("resolves intentionally overlapping actors and props to 0 collisions via 3D AABB separation", () => {
    const initial = createMultiActorStage({ actorCount: 3 });
    const stacked: MultiActorStageState = {
      ...initial,
      actors: initial.actors.map((actor) => ({
        ...actor,
        position: [0, 0, 0] as const,
      })),
    };
    expect(detectStageAabbOverlaps(stacked.actors, stacked.props).length).toBeGreaterThan(0);

    const solved = resolveStageCollisions(stacked);
    expect(solved.resolvedCount).toBeGreaterThan(0);
    expect(solved.remainingCollisions).toBe(0);
    for (const actor of solved.stage.actors) {
      expect(actor.position[1]).toBe(0);
    }

    // Two tabletop mugs and two floor tables placed identically must all separate cleanly
    const withTable1 = attachPropToStage(solved.stage, {
      catalogId: "cafe-round-table",
      snapSlot: "floorSnap",
      position: [0, 0, 0],
    }).stage;
    const withTable2 = attachPropToStage(withTable1, {
      catalogId: "studio-stool",
      snapSlot: "floorSnap",
      position: [0, 0, 0],
    });
    expect(withTable2.remainingCollisions).toBe(0);

    const withMug1 = attachPropToStage(withTable2.stage, {
      catalogId: "ceramic-mug",
      snapSlot: "deskSurface",
    });
    const withMug2 = attachPropToStage(withMug1.stage, {
      catalogId: "ceramic-mug",
      snapSlot: "deskSurface",
    });
    expect(withMug2.remainingCollisions).toBe(0);

    // Replacing a hand prop on the same socket keeps 1 prop in that socket with 0 collisions
    const hand1 = attachPropToStage(withMug2.stage, {
      catalogId: "practice-blade",
      snapSlot: "rightHand",
      actorId: "actor-1",
    });
    const hand2 = attachPropToStage(hand1.stage, {
      catalogId: "sketch-tablet",
      snapSlot: "rightHand",
      actorId: "actor-1",
    });
    expect(hand2.remainingCollisions).toBe(0);
    expect(
      hand2.stage.props.filter((p) => p.snapSlot === "rightHand" && p.attachedActorId === "actor-1"),
    ).toHaveLength(1);

    const removed = removePropFromStage(hand2.stage, hand2.stage.props[0]?.id ?? "");
    expect(removed.stage.props.length).toBe(hand2.stage.props.length - 1);
  });

  it("updates actor body proportions (5.0~8.0 heads, shoulder & limb ratios) without clipping", () => {
    const stage = applyInteractionPreset(createMultiActorStage({ actorCount: 2 }), "back-to-back").stage;
    const sd = updateActorProportion(stage, "actor-1", { headCount: 5.0, shoulderRatio: 0.8, limbRatio: 0.85 });
    const realistic = updateActorProportion(sd.stage, "actor-1", { headCount: 8.0, shoulderRatio: 1.35, limbRatio: 1.25 });

    const sdActor = sd.stage.actors.find((a) => a.id === "actor-1");
    const realActor = realistic.stage.actors.find((a) => a.id === "actor-1");
    expect(sdActor?.proportion.headCount).toBe(5.0);
    expect(realActor?.proportion.headCount).toBe(8.0);
    expect((realActor?.proportion.heightCm ?? 0)).toBeGreaterThan(sdActor?.proportion.heightCm ?? 0);
    expect(realistic.remainingCollisions).toBe(0);

    expect(sdActor).toBeDefined();
    expect(realActor).toBeDefined();
    if (!sdActor || !realActor) throw new Error("Expected actors to exist");
    const sdGuide = buildActorAnatomyGuide(sdActor);
    const realGuide = buildActorAnatomyGuide(realActor);
    expect(realGuide.headCenterY).toBeGreaterThan(sdGuide.headCenterY);
    expect(realGuide.shoulderHalfWidthM).toBeGreaterThan(sdGuide.shoulderHalfWidthM);
  });

  it("simulates deterministic Verlet hair/cape/skirt spring physics with zero torso capsule penetration", () => {
    const stage = createMultiActorStage({ actorCount: 2 });
    const actor = stage.actors[0];
    expect(actor).toBeDefined();
    if (!actor) throw new Error("Expected default actor");

    const calm = simulateSpringClothHair(actor, { windSpeedMs: 0, windAngleDeg: 0, gravityMs2: 9.81, stiffness: 0.45 });
    const gust = simulateSpringClothHair(actor, { windSpeedMs: 14, windAngleDeg: 0, gravityMs2: 9.81, stiffness: 0.45 });
    const gustRepeat = simulateSpringClothHair(actor, { windSpeedMs: 14, windAngleDeg: 0, gravityMs2: 9.81, stiffness: 0.45 });
    const stiffGust = simulateSpringClothHair(actor, { windSpeedMs: 14, windAngleDeg: 0, gravityMs2: 9.81, stiffness: 0.95 });
    const lowGravity = simulateSpringClothHair(actor, { windSpeedMs: 10, windAngleDeg: 0, gravityMs2: 2.0, stiffness: 0.35 });
    const highGravity = simulateSpringClothHair(actor, { windSpeedMs: 10, windAngleDeg: 0, gravityMs2: 18.0, stiffness: 0.35 });

    // Deterministic repeatability
    expect(gust.chains).toEqual(gustRepeat.chains);
    expect(gust.chains).toHaveLength(3);

    // Wind increases displacement along +X
    const calmHair = calm.chains.find((c) => c.kind === "hair");
    const gustHair = gust.chains.find((c) => c.kind === "hair");
    const stiffHair = stiffGust.chains.find((c) => c.kind === "hair");
    expect((gustHair?.tipDisplacementM ?? 0)).toBeGreaterThan(calmHair?.tipDisplacementM ?? 0);
    expect((gustHair?.nodes.at(-1)?.x ?? 0)).toBeGreaterThan(calmHair?.nodes.at(-1)?.x ?? 0);

    // Higher stiffness restrains tip displacement
    expect((stiffHair?.tipDisplacementM ?? 0)).toBeLessThan(gustHair?.tipDisplacementM ?? 0);

    // Higher gravity lowers cloth tip Y
    const lowGravCapeTipY = lowGravity.chains.find((c) => c.kind === "cape")?.nodes.at(-1)?.y ?? 0;
    const highGravCapeTipY = highGravity.chains.find((c) => c.kind === "cape")?.nodes.at(-1)?.y ?? 0;
    expect(highGravCapeTipY).toBeLessThan(lowGravCapeTipY);

    // Extreme inward wind still respects torso capsule collision constraint (0 violations)
    const inwardWind = simulateSpringClothHair(actor, { windSpeedMs: 18, windAngleDeg: 180, stiffness: 0.1 });
    expect(inwardWind.totalCapsuleViolations).toBe(0);
    expect(gust.totalCapsuleViolations).toBe(0);

    // glTF/VRM SpringBone export schema check
    expect(gust.springBoneExport.schema).toBe("gltf-vrm-springbone/1.0");
    expect(gust.springBoneExport.jointGroups).toHaveLength(3);
  });

  it("synchronizes 3-point cut lighting across all actors, exposes croquis presets, and builds JSON export snapshot", () => {
    const stage = createMultiActorStage({ actorCount: 3 });
    const moods: readonly LightingMoodId[] = [
      "morning-sun",
      "sunset-backlight",
      "night-neon",
      "indoor-fluorescent",
    ];

    for (const mood of moods) {
      const sync = buildCutLightingSync(stage, mood);
      expect(sync.lights).toHaveLength(3);
      expect(sync.actorSync).toHaveLength(3);
      expect(sync.atmosphere.skyTopHex).toMatch(/^#[0-9a-fA-F]{6}$/u);
      expect(sync.atmosphere.horizonHex).toMatch(/^#[0-9a-fA-F]{6}$/u);
      expect(sync.atmosphere.keyBeamHex).toMatch(/^#[0-9a-fA-F]{6}$/u);
      expect(sync.atmosphere.rimGlowHex).toMatch(/^#[0-9a-fA-F]{6}$/u);
      expect(sync.atmosphere.shadowOpacity).toBeGreaterThan(0.1);
      const uniqueShadows = new Set(sync.actorSync.map((entry) => entry.shadowAzimuthDeg));
      expect(uniqueShadows.size).toBe(1);
      for (const entry of sync.actorSync) {
        expect(Number.isFinite(entry.shadowOffsetXRatio)).toBe(true);
        expect(Number.isFinite(entry.shadowOffsetZRatio)).toBe(true);
        expect(["left", "right", "center"]).toContain(entry.rimSide);
      }
      for (const light of sync.lights) {
        expect(light.colorHex).toMatch(/^#[0-9a-f]{6}$/u);
      }
    }
    const sunsetSync = buildCutLightingSync(stage, "sunset-backlight");
    const indoorSync = buildCutLightingSync(stage, "indoor-fluorescent");
    expect(sunsetSync.actorSync[0]?.shadowLengthRatio).toBeGreaterThan(
      indoorSync.actorSync[0]?.shadowLengthRatio ?? 0,
    );
    expect(sunsetSync.atmosphere.horizonHex).not.toBe(indoorSync.atmosphere.horizonHex);

    expect(kelvinToHex(3200)).toMatch(/^#[0-9a-f]{6}$/u);
    expect(CROQUIS_TIMER_PRESETS.map((p) => p.seconds)).toEqual([30, 60, 120]);

    const firstActor = stage.actors[0];
    if (!firstActor) throw new Error("Expected first actor");
    const springPhysics = simulateSpringClothHair(firstActor);
    const lighting = buildCutLightingSync(stage, "sunset-backlight");
    const snapshot = buildStageExportSnapshot({
      stage,
      springPhysics,
      lighting,
      anatomyGuideEnabled: true,
    });
    expect(snapshot.schema).toBe("toonstudio.multi-actor-physics-stage/1.0");
    expect(snapshot.remainingCollisions).toBe(0);
    expect(snapshot.actorCount).toBe(3);
    expect(snapshot.anatomyGuideEnabled).toBe(true);
  });

  it("allocates unique actor IDs when adding an actor after a middle actor is removed", () => {
    const stage3 = createMultiActorStage({ actorCount: 3 });
    expect(stage3.actors.map((actor) => actor.id)).toEqual(["actor-1", "actor-2", "actor-3"]);

    const afterRemoval = removeActorFromStage(stage3, "actor-2").stage;
    expect(afterRemoval.actors.map((actor) => actor.id)).toEqual(["actor-1", "actor-3"]);

    const afterAdd = addActorToStage(afterRemoval).stage;
    const ids = afterAdd.actors.map((actor) => actor.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });
});
