import { describe, expect, it } from "vitest";

import {
  auditBg3dSceneGlbBudget,
  BG3D_SCENE_MEASUREMENT_PENDING_TAG,
  buildBg3dFiveLensChoreography,
  computeDutchRollUpVector,
  focalLengthMmToVerticalFovDeg,
  resolveFullSixPassLtSettings,
} from "./studio-bg3d-5lens-choreography-bridge";
import type { StudioBg3dProductionSceneSummary } from "./studio-bg3d-production-workflow";

const SAMPLE_LOADED_SCENE: StudioBg3dProductionSceneSummary = Object.freeze({
  nodeCount: 42,
  visibleNodeCount: 40,
  lockedNodeCount: 2,
  primitiveNodeCount: 36,
  modelNodeCount: 6,
  attachmentCount: 4,
  selectedNodeCount: 1,
  posedModelCount: 1,
  animatedModelCount: 0,
  constrainedModelCount: 0,
  activeShotId: "shot-1",
  lineOutputEnabled: true,
  lineArtPreview: true,
  toneMode: "cel",
  transparentBackground: false,
});

describe("studio-bg3d-5lens-choreography-bridge", () => {
  it("converts 18mm/35mm/50mm/85mm focal lengths to accurate vertical FOV degrees", () => {
    expect(focalLengthMmToVerticalFovDeg(18)).toBe(67.4);
    expect(focalLengthMmToVerticalFovDeg(35)).toBe(37.8);
    expect(focalLengthMmToVerticalFovDeg(50)).toBe(27.0);
    expect(focalLengthMmToVerticalFovDeg(85)).toBe(16.1);
  });

  it("computes normalized unit up vectors for Dutch roll camera tilts", () => {
    const level = computeDutchRollUpVector(0);
    expect(level).toEqual([0, 1, 0]);

    const tilted = computeDutchRollUpVector(12);
    expect(tilted[0]).toBeGreaterThan(0.2);
    expect(tilted[1]).toBeLessThan(1);
    expect(Math.hypot(tilted[0], tilted[1], tilted[2])).toBeCloseTo(1, 3);

    const negativeTilt = computeDutchRollUpVector(-14);
    expect(negativeTilt[0]).toBeLessThan(-0.2);
    expect(Math.hypot(negativeTilt[0], negativeTilt[1], negativeTilt[2])).toBeCloseTo(1, 3);
  });

  it("deterministically maps lens, archetype, and camera shot codes to camera + sixPassLt payloads with zero emojis", () => {
    const contrarianAction = buildBg3dFiveLensChoreography({
      lensId: "contrarian-take",
      archetypeId: "action-impact",
      cameraShotCode: "LOW",
      sceneSummary: SAMPLE_LOADED_SCENE,
    });
    expect(contrarianAction.focalLengthMm).toBe(18);
    expect(contrarianAction.camera.fovDegrees).toBe(67.4);
    expect(contrarianAction.dutchRollDeg).toBe(12);
    expect(contrarianAction.camera.lensShift).toEqual([0, 0.14]);
    expect(contrarianAction.sixPassLt.shadowOpacity).toBe(0.72);
    expect(contrarianAction.celShadeProfile.contourThicknessPx).toBe(2.6);
    expect(contrarianAction.glbBudgetAudit.status).toBe("pass");
    expect(contrarianAction.choreographySummaryKo).not.toMatch(/[🔥📖📊✅🎯💡]/u);
    expect(contrarianAction.choreographySummaryEn).not.toMatch(/[🔥📖📊✅🎯💡]/u);

    const closeupEmotion = buildBg3dFiveLensChoreography({
      lensId: "personal-story-hook",
      archetypeId: "emotion-closeup",
      cameraShotCode: "ECU",
      sceneSummary: SAMPLE_LOADED_SCENE,
    });
    expect(closeupEmotion.focalLengthMm).toBe(85);
    expect(closeupEmotion.camera.fovDegrees).toBe(16.1);
    expect(closeupEmotion.dutchRollDeg).toBe(0);
    expect(closeupEmotion.camera.up).toEqual([0, 1, 0]);
    expect(closeupEmotion.sixPassLt.shadowOpacity).toBe(0.5);

    const salonMcu = buildBg3dFiveLensChoreography({
      lensId: "practical-playbook",
      archetypeId: "rofan-salon-closeup",
      cameraShotCode: "MCU",
    });
    expect(salonMcu.focalLengthMm).toBe(50);
    expect(salonMcu.camera.fovDegrees).toBe(27.0);
    expect(salonMcu.celShadeProfile.contourThicknessPx).toBe(1.35);
    expect(salonMcu.glbBudgetAudit.status).toBe("pending");
    expect(salonMcu.glbBudgetAudit.summaryKo).toBe(BG3D_SCENE_MEASUREMENT_PENDING_TAG);
  });

  it("audits live sceneSummary against desktop-hero@1 and mobile-hero@1 budgets honestly", () => {
    const emptyAudit = auditBg3dSceneGlbBudget(null);
    expect(emptyAudit.status).toBe("pending");
    expect(emptyAudit.sceneLoaded).toBe(false);
    expect(emptyAudit.summaryKo).toBe(BG3D_SCENE_MEASUREMENT_PENDING_TAG);

    const passAudit = auditBg3dSceneGlbBudget(SAMPLE_LOADED_SCENE);
    expect(passAudit.status).toBe("pass");
    expect(passAudit.desktopHeroPassed).toBe(true);
    expect(passAudit.mobileHeroPassed).toBe(true);

    const desktopOnlyAudit = auditBg3dSceneGlbBudget({
      ...SAMPLE_LOADED_SCENE,
      nodeCount: 150,
      modelNodeCount: 12,
    });
    expect(desktopOnlyAudit.status).toBe("desktop-only");
    expect(desktopOnlyAudit.desktopHeroPassed).toBe(true);
    expect(desktopOnlyAudit.mobileHeroPassed).toBe(false);

    const overBudgetAudit = auditBg3dSceneGlbBudget({
      ...SAMPLE_LOADED_SCENE,
      nodeCount: 300,
      modelNodeCount: 30,
      attachmentCount: 20,
    });
    expect(overBudgetAudit.status).toBe("over-budget");
    expect(overBudgetAudit.desktopHeroPassed).toBe(false);
    expect(overBudgetAudit.mobileHeroPassed).toBe(false);
  });

  it("merges partial sixPassLt patches into valid canonical settings", () => {
    const resolved = resolveFullSixPassLtSettings(
      { shadowOpacity: 0.72, fogNearMeters: 4.5, fogFarMeters: 26 },
      null,
    );
    expect(resolved.version).toBe(1);
    expect(resolved.shadowOpacity).toBe(0.72);
    expect(resolved.fogNearMeters).toBe(4.5);
    expect(resolved.fogFarMeters).toBe(26);
    expect(resolved.fogFarMeters).toBeGreaterThan(resolved.fogNearMeters);
  });
});
