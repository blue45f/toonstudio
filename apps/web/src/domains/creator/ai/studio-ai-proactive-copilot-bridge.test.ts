import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  oklchToHex,
  runCreatorHabitAndStrokeCopilot,
  runDialogueSpeechToneCheck,
  runEpisodeConditionalMacro,
  runStyleDnaDriftAndHarmonize,
} from "./studio-ai-proactive-copilot-bridge";

describe("studio-ai-proactive-copilot-bridge", () => {
  it("loads local habit learner and on-device stroke stabilizer dynamically", async () => {
    const result = await runCreatorHabitAndStrokeCopilot({
      pages: [
        {
          id: "p1",
          elements: [
            {
              id: "draw-1",
              type: "draw",
              points: [10, 10, 22, 18, 34, 14, 48, 26, 60, 22],
              pressures: [0.3, 0.45, 0.55, 0.48, 0.4],
              stroke: "#1c2438",
            },
          ],
        },
      ],
      currentBrushId: "rough-pencil",
    });

    expect(result.sourceKind).toBe("live-canvas");
    expect(result.sampleStrokeCount).toBe(1);
    expect(result.swatches.length).toBeGreaterThanOrEqual(3);
    expect(result.swatches[0]!.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(result.nextBrush).toBeTruthy();
    expect(result.jitter.recommendedStabilizationLevel).toBeGreaterThanOrEqual(0);
    expect(oklchToHex({ l: 0.72, c: 0.14, h: 240 })).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("detects and harmonizes Style DNA palette drift across cuts", async () => {
    const report = await runStyleDnaDriftAndHarmonize({ preset: "cool-noir-atelier" });
    expect(report.beforePaletteDeltaE).toBeGreaterThan(0);
    expect(report.afterPaletteDeltaE).toBeLessThanOrEqual(report.beforePaletteDeltaE);
    expect(report.deltaEReduction).toBeGreaterThanOrEqual(0);
  });

  it("executes conditional episode batch macros without rollback on valid cuts", async () => {
    const result = await runEpisodeConditionalMacro({
      blurOnlyOn3dCuts: true,
      excludeSilentCutsForTone: true,
      totalCuts: 12,
    });
    expect(result.totalCuts).toBe(12);
    expect(result.appliedCount).toBeGreaterThan(0);
    expect(result.rolledBack).toBe(false);
  });

  it("audits Korean dialogue speech tone consistency across 반말/존댓말/사극/액션", async () => {
    const mixed = await runDialogueSpeechToneCheck({
      manualLines: "지금 바로 떠나자.\n어디로 가시나요?\n오늘 안에 끝내자.",
      preferredTone: "informal",
    });
    expect(mixed.targetTone).toBe("informal");
    expect(mixed.mismatchCount).toBe(1);
    expect(mixed.cuts[1]?.detectedTone).toBe("polite");

    const historical = await runDialogueSpeechToneCheck({
      manualLines: "전하, 이리 오너라.\n소인이 그리 알겠사옵니다.",
      preferredTone: "historical",
    });
    expect(historical.consistencyScore).toBe(100);
  });

  it("keeps static imports out of heavy engines to protect studio-eager-graph", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "apps/web/src/domains/creator/ai/studio-ai-proactive-copilot-bridge.ts",
      ),
      "utf8",
    );
    expect(source).toContain('import("../local-creator-copilot/local-habit-learner")');
    expect(source).toContain('import("../creator-trust/ondevice-stroke-habit-analyzer")');
    expect(source).toContain('import("../auto-style-dna-pipeline/auto-style-dna-library")');
    expect(source).toContain('import("../batch-macro-automation/conditional-episode-batch-macro")');
    expect(source).not.toMatch(/^import\s+\{[^}]*\}\s+from\s+["']\.\.\/local-creator-copilot\/local-habit-learner/m);
  });
});
