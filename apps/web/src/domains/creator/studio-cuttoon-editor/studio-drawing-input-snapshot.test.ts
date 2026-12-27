import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioAdvancedRuler } from "../workspace/advanced-ruler-document";
import {
  cloneDrawingInputSettingsSnapshot,
  cloneStudioAdvancedRuler,
} from "./studio-drawing-input-snapshot";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("studio-drawing-input-snapshot", () => {
  it("clones all five advanced ruler variants with isolated nested objects", () => {
    const rulers: StudioAdvancedRuler[] = [
      {
        id: "r-curve",
        type: "curve",
        name: "곡선 1",
        enabled: true,
        visible: true,
        scope: { kind: "group", groupId: "g-1" },
        snapMode: "through-start",
        fixedOffset: 0,
        p0: { x: 0, y: 0 },
        p1: { x: 10, y: 20 },
        p2: { x: 30, y: 40 },
        p3: { x: 50, y: 60 },
      },
      {
        id: "r-fisheye",
        type: "fisheye",
        name: "어안 1",
        enabled: true,
        visible: true,
        scope: { kind: "page", groupId: null },
        guideFamily: "auto",
        centerX: 100,
        centerY: 100,
        radius: 200,
        rotationDeg: 15,
        fovDeg: 120,
        strength: 0.7,
        outsidePolicy: "clamp",
      },
      {
        id: "r-parallel",
        type: "parallel",
        name: "평행선 1",
        enabled: true,
        visible: true,
        scope: { kind: "page", groupId: null },
        angleDeg: 30,
        originX: 50,
        originY: 60,
        guideSpacing: 24,
      },
      {
        id: "r-concentric-ellipse",
        type: "concentric",
        name: "타원 1",
        enabled: true,
        visible: true,
        scope: { kind: "group", groupId: "g-2" },
        centerX: 120,
        centerY: 180,
        guideSpacing: 32,
        ellipse: { ratio: 0.55, angleDeg: 40 },
      },
      {
        id: "r-concentric-circle",
        type: "concentric",
        name: "동심원 1",
        enabled: true,
        visible: true,
        scope: { kind: "page", groupId: null },
        centerX: 80,
        centerY: 90,
        guideSpacing: 28,
      },
      {
        id: "r-radial",
        type: "radial",
        name: "방사선 1",
        enabled: true,
        visible: true,
        scope: { kind: "page", groupId: null },
        centerX: 200,
        centerY: 220,
      },
    ];

    const structuredCloneSpy = vi.spyOn(globalThis, "structuredClone");
    const cloned = rulers.map((ruler) => cloneStudioAdvancedRuler(ruler));

    expect(structuredCloneSpy).not.toHaveBeenCalled();
    expect(cloned).toEqual(rulers);

    // Mutate every nested object in the source and verify snapshots stay untouched.
    const curve = rulers[0]!;
    curve.scope.groupId = "mutated";
    if (curve.type === "curve") {
      (curve.p0 as { x: number; y: number }).x = 999;
      (curve.p1 as { x: number; y: number }).y = 888;
      (curve.p2 as { x: number; y: number }).x = 777;
      (curve.p3 as { x: number; y: number }).y = 666;
    }
    const ellipseRuler = rulers[3]!;
    if (ellipseRuler.type === "concentric" && ellipseRuler.ellipse) {
      ellipseRuler.ellipse = { ratio: 0.9, angleDeg: 170 };
    }

    expect(cloned[0]!.scope.groupId).toBe("g-1");
    expect(cloned[0]!.type === "curve" && cloned[0]!.p0.x).toBe(0);
    expect(cloned[0]!.type === "curve" && cloned[0]!.p1.y).toBe(20);
    expect(cloned[0]!.type === "curve" && cloned[0]!.p2.x).toBe(30);
    expect(cloned[0]!.type === "curve" && cloned[0]!.p3.y).toBe(60);
    expect(cloned[3]!.type === "concentric" && cloned[3]!.ellipse).toEqual({
      ratio: 0.55,
      angleDeg: 40,
    });
    expect("ellipse" in cloned[4]!).toBe(false);
  });

  it("isolates drawing input settings mutations without calling structuredClone", () => {
    const structuredCloneSpy = vi.spyOn(globalThis, "structuredClone");
    const settings = {
      version: 1 as const,
      stabilizer: 4,
      pressureMinSize: 0.15,
      vanishingPoints: [{ x: 10, y: 20 }, { x: 300, y: 40 }],
      stylusPressureProfile: {
        version: 1 as const,
        enabled: true,
        deadZone: 0.02,
        saturation: 0.95,
        points: [{ input: 0, output: 0 }, { input: 0.5, output: 0.7 }, { input: 1, output: 1 }],
      },
      advancedRuler: {
        id: "r-1",
        type: "concentric" as const,
        name: "동심원",
        enabled: true,
        visible: true,
        scope: { kind: "page" as "page" | "group", groupId: null as string | null },
        centerX: 10,
        centerY: 20,
        guideSpacing: 16,
        ellipse: { ratio: 0.6, angleDeg: 25 },
      },
      appSettings: {
        touch: { oneFingerDrag: "draw", palmRejection: true },
      },
    };

    const snapshot = cloneDrawingInputSettingsSnapshot(settings);
    expect(structuredCloneSpy).not.toHaveBeenCalled();
    expect(snapshot).toEqual(settings);

    settings.vanishingPoints[0]!.x = 999;
    settings.vanishingPoints.push({ x: 500, y: 500 });
    settings.stylusPressureProfile.points[1]!.output = 0.1;
    settings.advancedRuler.scope.kind = "group";
    settings.advancedRuler.ellipse.ratio = 0.95;
    settings.appSettings.touch.oneFingerDrag = "pan";

    expect(snapshot.vanishingPoints).toEqual([{ x: 10, y: 20 }, { x: 300, y: 40 }]);
    expect(snapshot.stylusPressureProfile.points[1]!.output).toBe(0.7);
    expect(snapshot.advancedRuler.scope.kind).toBe("page");
    expect(snapshot.advancedRuler.ellipse.ratio).toBe(0.6);
    expect(snapshot.appSettings.touch.oneFingerDrag).toBe("draw");
    expect(cloneDrawingInputSettingsSnapshot(null)).toBeNull();
  });
});
