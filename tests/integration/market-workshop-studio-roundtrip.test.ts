import {
  canonicalizeCreatorMarketplaceJson,
  creatorMarketplaceJsonByteSize,
  type CreatorMarketplaceJsonValue,
  type CreatorMarketplaceResourceManifest,
  type CreatorMarketplaceResourceRecord,
} from "@toonstudio/contracts/creator-marketplace-resource-contract";
import { describe, expect, it } from "vitest";

import {
  STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  type StudioMarketplaceRuntimeCompatibilityContext,
} from "../../apps/web/src/domains/creator/assets/marketplace-runtime-compatibility";
import { validateStudioCreatorPack } from "../../apps/web/src/domains/creator/studio-creator-pack-runtime";
import {
  projectCreatorMarketplaceRecordToAssets,
  projectCreatorMarketplaceRecordToStudioPack,
} from "../../apps/web/src/domains/creator/workspace/community-marketplace";
import {
  parseAuthoritativeMarketManifest,
  sha256Hex,
} from "../../apps/web/src/domains/market/models/market-authority";
import {
  CREATOR_MARKETPLACE_AUTHORING_KINDS,
  CREATOR_MARKETPLACE_REQUIRED_QUALITY_SCENARIOS,
  buildCreatorMarketplaceAuthoringManifest,
  createCreatorMarketplaceAuthoringDraft,
  type CreatorMarketplaceAuthoringKind,
} from "../../apps/web/src/shared/lib/creator-marketplace-authoring-workshop";
import { createMarketplaceAuthoringDraftFromPublishedRecord } from "../../apps/web/src/shared/lib/creator-marketplace-studio-draft-handoff";

const STUDIO_COMPAT: StudioMarketplaceRuntimeCompatibilityContext = {
  currentStudioVersion: STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  supportedEngines: ["canvas2d", "webgl2", "webgpu", "three"],
  unverifiedEngines: [],
};

function manifestToPublishedRecord(
  manifest: CreatorMarketplaceResourceManifest,
  id: string,
): CreatorMarketplaceResourceRecord {
  const { rightsConfirmed: _rightsConfirmed, ...publicManifest } = manifest;
  const canonical = canonicalizeCreatorMarketplaceJson(
    manifest as unknown as CreatorMarketplaceJsonValue,
  );
  return {
    ...publicManifest,
    id,
    manifestHash: sha256Hex(canonical),
    manifestByteSize: creatorMarketplaceJsonByteSize(
      manifest as unknown as CreatorMarketplaceJsonValue,
    ),
    publisher: { id: "creator-roundtrip-tester", name: "라운드트립 테스트 작가", avatar: null },
    createdAt: "2026-12-24T00:00:00.000Z",
    updatedAt: "2026-12-24T00:00:00.000Z",
    isOwner: true,
    access: "free",
  };
}

function assertRecordProjectsIntoStudio(record: CreatorMarketplaceResourceRecord): void {
  if (record.kind === "asset") {
    const projected = projectCreatorMarketplaceRecordToAssets(record, STUDIO_COMPAT);
    expect(projected.reason).toBeNull();
    expect(projected.unsupportedCount).toBe(0);
    expect(projected.assets.length).toBeGreaterThan(0);
    return;
  }
  const projected = projectCreatorMarketplaceRecordToStudioPack(record, STUDIO_COMPAT);
  expect(projected.status).toBe("installable");
  if (projected.status !== "installable") return;
  const validation = validateStudioCreatorPack(projected.pack);
  expect(validation.issues).toEqual([]);
  expect(validation.valid).toBe(true);
}

describe("market workshop <-> authority <-> Studio roundtrip", () => {
  it.each(CREATOR_MARKETPLACE_AUTHORING_KINDS)(
    "converts a new %s workshop draft into a valid manifest and passes Studio projection",
    (kind: CreatorMarketplaceAuthoringKind) => {
      const base = createCreatorMarketplaceAuthoringDraft(kind);
      const manifestEnvelope = buildCreatorMarketplaceAuthoringManifest({
        ...base,
        title: `신규 ${kind} 소재`,
        summary: `${kind} 워크숍 라운드트립 테스트 요약 문장`,
        description: `${kind} 탭에서 생성한 초안을 공개 manifest와 Studio 투영까지 검증합니다.`,
        tags: [kind, "roundtrip"],
        technical: {
          ...base.technical,
          qualityScenarios: CREATOR_MARKETPLACE_REQUIRED_QUALITY_SCENARIOS[kind],
        },
        rights: {
          ...base.rights,
          originalWorkAttested: true,
          previewRightsAttested: true,
        },
      });

      const parsed = parseAuthoritativeMarketManifest(JSON.stringify(manifestEnvelope));
      expect(parsed.state).toBe("valid");
      if (parsed.state !== "valid") return;

      const record = manifestToPublishedRecord(
        parsed.manifest,
        "10000000-0000-4000-8000-000000000101",
      );
      assertRecordProjectsIntoStudio(record);
    },
  );

  it("roundtrips all 7 published record kinds (including original & CC0 assets) through update drafts and Studio projection", () => {
    const seedCases: readonly {
      readonly label: string;
      readonly id: string;
      readonly authoringKind: CreatorMarketplaceAuthoringKind;
      readonly technicalOverride?: Readonly<Record<string, string>>;
      readonly licenseOverride?: "toonstudio-standard" | "cc0-1.0" | "cc-by-4.0";
      readonly attribution?: string;
    }[] = [
      { label: "brush", id: "20000000-0000-4000-8000-000000000001", authoringKind: "brush" },
      {
        label: "palette",
        id: "20000000-0000-4000-8000-000000000002",
        authoringKind: "palette",
        licenseOverride: "cc-by-4.0",
        attribution: "색채 작가 김테스트",
      },
      { label: "filter", id: "20000000-0000-4000-8000-000000000003", authoringKind: "tone" },
      { label: "template", id: "20000000-0000-4000-8000-000000000004", authoringKind: "template" },
      {
        label: "asset-original",
        id: "20000000-0000-4000-8000-000000000005",
        authoringKind: "background",
      },
      {
        label: "asset-cc0",
        id: "20000000-0000-4000-8000-000000000006",
        authoringKind: "material",
        technicalOverride: { recipeId: "polyhaven-background-machine-shop-02" },
        licenseOverride: "cc0-1.0",
      },
      { label: "3d-preset", id: "20000000-0000-4000-8000-000000000007", authoringKind: "pose" },
      { label: "3d-asset-cc0", id: "20000000-0000-4000-8000-000000000008", authoringKind: "3d" },
    ];

    for (const testCase of seedCases) {
      const seedDraft = createCreatorMarketplaceAuthoringDraft(testCase.authoringKind);
      const seedLicense = testCase.licenseOverride ?? seedDraft.rights.license;
      const seedEnvelope = buildCreatorMarketplaceAuthoringManifest({
        ...seedDraft,
        title: `초기 ${testCase.label}`,
        summary: `${testCase.label} 초기 공개 버전 요약`,
        description: `${testCase.label} 초기 공개 설명입니다.`,
        tags: [testCase.label, "v1"],
        technical: {
          ...seedDraft.technical,
          ...testCase.technicalOverride,
          qualityScenarios: CREATOR_MARKETPLACE_REQUIRED_QUALITY_SCENARIOS[testCase.authoringKind],
        },
        rights: {
          ...seedDraft.rights,
          license: seedLicense,
          commercialUse: true,
          redistribution: seedLicense === "cc0-1.0" || seedLicense === "cc-by-4.0",
          thirdPartyAttribution: testCase.attribution ?? "",
          originalWorkAttested: true,
          previewRightsAttested: true,
        },
      });
      const initialParsed = parseAuthoritativeMarketManifest(JSON.stringify(seedEnvelope));
      expect(initialParsed.state, `initial parse failed for ${testCase.label}`).toBe("valid");
      if (initialParsed.state !== "valid") continue;

      const publishedRecord = manifestToPublishedRecord(initialParsed.manifest, testCase.id);
      assertRecordProjectsIntoStudio(publishedRecord);

      const updateDraft = createMarketplaceAuthoringDraftFromPublishedRecord(publishedRecord);
      const updateEnvelope = buildCreatorMarketplaceAuthoringManifest({
        ...updateDraft,
        title: `업데이트 ${testCase.label}`,
        release: {
          ...updateDraft.release,
          changelog: `${testCase.label} 1.0.1 개선`,
        },
        rights: {
          ...updateDraft.rights,
          originalWorkAttested: true,
          previewRightsAttested: true,
        },
      });

      const updatedParsed = parseAuthoritativeMarketManifest(
        JSON.stringify(updateEnvelope),
        {
          id: publishedRecord.id,
          publisherId: publishedRecord.publisher.id,
          packageId: publishedRecord.packageId,
          kind: publishedRecord.kind,
          availability: "listed",
        },
      );
      expect(
        updatedParsed.state,
        `update parse failed for ${testCase.label}: ${updatedParsed.message}`,
      ).toBe("valid");
      if (updatedParsed.state !== "valid") continue;

      expect(updatedParsed.manifest.packageId).toBe(publishedRecord.packageId);
      expect(updatedParsed.manifest.kind).toBe(publishedRecord.kind);
      expect(updatedParsed.manifest.resourceVersion).toBe("1.0.1");
      expect(updatedParsed.manifest.entries[0]?.name).toBe(`업데이트 ${testCase.label}`);

      const updatedRecord = manifestToPublishedRecord(
        updatedParsed.manifest,
        testCase.id.replace(/^2/u, "3"),
      );
      assertRecordProjectsIntoStudio(updatedRecord);
    }
  });
});
