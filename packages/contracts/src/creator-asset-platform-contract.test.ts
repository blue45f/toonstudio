import { describe, expect, it } from "vitest";

import {
  CREATOR_ASSET_PLATFORM_SCHEMA,
  CREATOR_ASSET_PLATFORM_VERSION,
  CreatorAssetLicenseSnapshotSchema,
  CreatorMarketplaceEntitlementDecisionSchema,
  CreatorMarketplaceEntitlementGrantSchema,
  resolveCreatorMarketplaceEntitlement,
} from "./creator-asset-platform-contract";

const NOW = "2026-09-07T06:00:00.000Z";
const DIGEST = `sha256:${"a".repeat(64)}` as const;

function licenseSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    schema: CREATOR_ASSET_PLATFORM_SCHEMA, version: CREATOR_ASSET_PLATFORM_VERSION,
    id: "license/1", licenseCode: "CC-BY-4.0", policyVersion: 1,
    capabilities: {
      commercialWebtoonUse: true, commercialPrintUse: true, videoUse: false, advertisingUse: false,
      derivativesAllowed: true, renderedOutputAllowed: true, sourceRedistributionAllowed: false,
      teamUseAllowed: true, organizationUseAllowed: false, attributionRequired: false,
      shareAlikeRequired: false, aiTrainingAllowed: false, existingWorkSurvives: true,
    },
    legalTextDigest: DIGEST, sourceReference: "https://example.com/license", capturedAt: NOW,
    reviewState: "pending", reviewedBy: null, ...overrides,
  };
}

function baseGrant(overrides: Record<string, unknown> = {}) {
  return {
    id: "grant/1", subjectType: "user", subjectId: "user/buyer", publisherId: "user/creator",
    packageId: "community/3d-asset/classroom", releasePolicy: "exact", releaseId: "release/v1",
    minimumOrdinal: null, maximumOrdinal: null, grantType: "purchase", scope: "personal",
    seatCount: 1, validFrom: "2026-01-01T00:00:00.000Z", validUntil: null,
    existingWorkSurvives: true, revokedAt: null, ...overrides,
  };
}
describe("creator asset license & entitlement integrity", () => {
  it("requires reviewedBy for both approved and rejected snapshots", () => {
    expect(CreatorAssetLicenseSnapshotSchema.safeParse(licenseSnapshot({ reviewState: "pending", reviewedBy: null })).success).toBe(true);
    expect(CreatorAssetLicenseSnapshotSchema.safeParse(licenseSnapshot({ reviewState: "approved", reviewedBy: null })).success).toBe(false);
    expect(CreatorAssetLicenseSnapshotSchema.safeParse(licenseSnapshot({ reviewState: "rejected", reviewedBy: null })).success).toBe(false);
    expect(CreatorAssetLicenseSnapshotSchema.safeParse(licenseSnapshot({ reviewState: "rejected", reviewedBy: "mod/1" })).success).toBe(true);
  });

  it("enforces mutually exclusive releasePolicy fields on entitlement grants", () => {
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "exact", minimumOrdinal: 1 })).success).toBe(false);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "exact", maximumOrdinal: 2 })).success).toBe(false);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "range", releaseId: "r/1", minimumOrdinal: 1, maximumOrdinal: 2 })).success).toBe(false);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "package-head", releaseId: "r/1" })).success).toBe(false);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "package-head", releaseId: null, minimumOrdinal: 1 })).success).toBe(false);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "range", releaseId: null, minimumOrdinal: 1, maximumOrdinal: 3 })).success).toBe(true);
    expect(CreatorMarketplaceEntitlementGrantSchema.safeParse(baseGrant({ releasePolicy: "package-head", releaseId: null })).success).toBe(true);
  });

  it("rejects contradictory decision code / allowed / attributionRequired pairs", () => {
    expect(CreatorMarketplaceEntitlementDecisionSchema.safeParse({ code: "security-blocked", allowed: true, grantId: null, reason: "bad" }).success).toBe(false);
    expect(CreatorMarketplaceEntitlementDecisionSchema.safeParse({ code: "allow", allowed: false, grantId: null, reason: "bad" }).success).toBe(false);
    expect(CreatorMarketplaceEntitlementDecisionSchema.safeParse({ code: "allow-with-attribution", allowed: true, attributionRequired: false, grantId: "g/1", reason: "bad" }).success).toBe(false);
    expect(CreatorMarketplaceEntitlementDecisionSchema.safeParse({ code: "allow-existing-work-only", allowed: true, attributionRequired: true, grantId: "g/1", reason: "ok" }).success).toBe(true);
  });
  it("preserves attributionRequired when an expired surviving grant authorizes existing work", () => {
    const decision = resolveCreatorMarketplaceEntitlement({
      actorId: "user/buyer", organizationId: null, publisherId: "user/creator", packageId: "community/3d-asset/classroom",
      releaseId: "release/v1", releaseOrdinal: 1, accessModel: "paid", availability: "active", purpose: "export",
      attributionRequired: true, requestedSeats: 1, existingWorkReference: true, now: NOW,
      grants: [baseGrant({ validUntil: "2026-08-01T00:00:00.000Z" })],
    });
    expect(decision).toMatchObject({ code: "allow-existing-work-only", allowed: true, attributionRequired: true, grantId: "grant/1" });
    expect(CreatorMarketplaceEntitlementDecisionSchema.safeParse(decision).success).toBe(true);
  });

  it("returns version-not-included when valid package grants exclude the requested release", () => {
    const decision = resolveCreatorMarketplaceEntitlement({
      actorId: "user/buyer", organizationId: null, publisherId: "user/creator", packageId: "community/3d-asset/classroom",
      releaseId: "release/v3", releaseOrdinal: 3, accessModel: "paid", availability: "active", purpose: "insert",
      attributionRequired: false, requestedSeats: 1, existingWorkReference: false, now: NOW,
      grants: [baseGrant({ releasePolicy: "range", releaseId: null, minimumOrdinal: 1, maximumOrdinal: 2 })],
    });
    expect(decision).toMatchObject({ code: "version-not-included", allowed: false, grantId: null });
  });

  it("allows active free releases in organization context despite personal or low-seat grants", () => {
    const orgInput = {
      actorId: "user/buyer", organizationId: "org/studio", publisherId: "user/creator", packageId: "community/3d-asset/classroom",
      releaseId: "release/v1", releaseOrdinal: 1, accessModel: "free" as const, availability: "active" as const, purpose: "insert" as const,
      attributionRequired: true, requestedSeats: 5, existingWorkReference: false, now: NOW,
    };
    expect(resolveCreatorMarketplaceEntitlement({ ...orgInput, grants: [baseGrant({ scope: "personal", seatCount: 1 })] }))
      .toMatchObject({ code: "allow-with-attribution", allowed: true, attributionRequired: true });
    expect(resolveCreatorMarketplaceEntitlement({ ...orgInput, grants: [baseGrant({ subjectType: "organization", subjectId: "org/studio", scope: "team", seatCount: 2 })] }))
      .toMatchObject({ code: "allow-with-attribution", allowed: true, attributionRequired: true });
  });
});