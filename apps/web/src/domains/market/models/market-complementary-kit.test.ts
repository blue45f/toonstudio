import { describe, expect, it } from "vitest";

import { scoreComplementarySceneKit, stageSlotForKind } from "./market-complementary-kit";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

describe("market-complementary-kit", () => {
  it("recommends cross-kind scene companions matching genre tags/synonyms and computes stage coverage", () => {
    const rofanTable = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
      (r) => r.packageId === "official/3d-asset/rofan-tea-table-set",
    )!;
    const summary = scoreComplementarySceneKit(rofanTable, CREATOR_MARKETPLACE_STARTER_RECORDS, 3);
    expect(summary.companions.length).toBeGreaterThan(0);
    expect(summary.companions.every((item) => item.kind !== rofanTable.kind)).toBe(true);
    expect(summary.coveredSlots).toContain(stageSlotForKind(rofanTable.kind));
    expect(summary.readinessPercent).toBeGreaterThanOrEqual(50);
  });
});
