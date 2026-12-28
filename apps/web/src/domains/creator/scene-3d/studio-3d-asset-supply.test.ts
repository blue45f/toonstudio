import { describe, expect, it } from "vitest";

import {
  evaluateStudio3dAssetSupply,
  type Studio3dAssetSupplyEvidence,
} from "./studio-3d-asset-supply";

const NOW = Date.UTC(2026, 11, 20);
const REVIEWED_AT = new Date(NOW - 60_000).toISOString();

function evidence(
  overrides: Partial<Studio3dAssetSupplyEvidence> = {},
): Studio3dAssetSupplyEvidence {
  return {
    assetId: "prop-table-001",
    assetVersion: "1.0.0",
    source: "creator_marketplace",
    compatibilityMode: "canonical",
    licenseId: "cc-by-4.0",
    proofReference: "rights-ledger:prop-table-001",
    distributionAgreementReference: "agreement:2026-01",
    reviewedBy: "권리 검수자",
    reviewedAt: REVIEWED_AT,
    humanReviewApproved: true,
    ownershipConfirmed: false,
    cc0DedicationConfirmed: false,
    permissions: {
      commercialUse: "allowed",
      redistribution: "allowed",
      sublicensing: "allowed",
      derivatives: "allowed",
      publicCatalog: "allowed",
    },
    ...overrides,
  };
}

describe("evaluateStudio3dAssetSupply", () => {
  it("blocks space- and underscore-separated NC and ND licenses regardless of caller permission flags", () => {
    for (const ncId of ["cc-by-nc 4.0", "cc by nc 4.0", "cc_by_nc_4.0"]) {
      const decision = evaluateStudio3dAssetSupply(evidence({ licenseId: ncId }), { now: NOW });
      expect(decision.allowedForPublicCatalog).toBe(false);
      expect(decision.diagnostics.map(({ code }) => code)).toContain("COMMERCIAL_USE_NOT_ALLOWED");
    }

    for (const ndId of ["cc-by-nd 4.0", "cc by nd 4.0", "cc_by_nd_4.0"]) {
      const decision = evaluateStudio3dAssetSupply(evidence({ licenseId: ndId }), { now: NOW });
      expect(decision.allowedForPublicCatalog).toBe(false);
      expect(decision.diagnostics.map(({ code }) => code)).toContain("DERIVATIVE_RIGHTS_NOT_ALLOWED");
    }
  });

  it("blocks future reviewedAt timestamps beyond clock skew", () => {
    const future = evaluateStudio3dAssetSupply(
      evidence({ reviewedAt: new Date(NOW + 10 * 60_000).toISOString() }),
      { now: NOW },
    );
    expect(future.allowedForPublicCatalog).toBe(false);
    expect(future.diagnostics.map(({ code }) => code)).toContain("HUMAN_REVIEW_REQUIRED");
  });
});
