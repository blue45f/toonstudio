import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path) => readFileSync(resolve(root, path), "utf8");

const migrationPath =
  "apps/api/src/platform/database/migrations/0039_creator_asset_platform_foundation.sql";
const drizzlePath = "apps/api/src/platform/database/creator-asset-platform.schema.ts";
const processingPath = "apps/api/src/platform/database/creator-asset-processing.schema.ts";
const rightsPath = "apps/api/src/platform/database/creator-asset-rights-evidence.schema.ts";
const sharedContractPath =
  "packages/contracts/src/creator-asset-platform-contract.ts";
const publishPagePath =
  "apps/web/src/domains/market/pages/MarketPublishAuthorityPage.tsx";

const managedTables = [
  "creator_marketplace_draft",
  "creator_marketplace_draft_revision",
  "creator_asset_upload_session",
  "creator_asset_processing_run",
  "creator_asset_processing_step",
  "creator_asset_artifact_set",
  "creator_asset_artifact",
  "creator_asset_qa_report",
  "creator_asset_license_snapshot",
  "creator_asset_rights_evidence",
  "creator_marketplace_release_artifact_binding",
  "creator_marketplace_release_availability",
  "creator_marketplace_entitlement_grant",
  "creator_work_catalog_asset_binding",
];

describe("asset platform production migration", () => {
  it("preserves the ordered foundation migrations when later migrations are appended", () => {
    const manifest = read("scripts/production-database-migrations.manifest")
      .trim()
      .split("\n");
    expect(manifest.slice(38, 42)).toEqual([
      migrationPath,
      "apps/api/src/platform/database/migrations/0040_creator_asset_platform_integrity.sql",
      "apps/api/src/platform/database/migrations/0041_creator_asset_evidence_lineage.sql",
      "apps/api/src/platform/database/migrations/0042_creator_asset_publication_retention.sql",
    ]);
    expect(manifest[43]).toBe("apps/api/src/platform/database/migrations/0044_creator_work_entitlement_authorization.sql");
    expect(new Set(manifest).size).toBe(manifest.length);
  });

  it("creates every platform relation and keeps public access closed", () => {
    const migration = read(migrationPath);
    for (const table of managedTables) {
      expect(migration).toContain(`CREATE TABLE public.\"${table}\"`);
      expect(migration).toContain(`public.\"${table}\"`);
    }
    expect(migration).toContain("REVOKE ALL ON TABLE");
    expect(migration).toContain("FROM PUBLIC;");
    expect(migration).not.toMatch(/\bDROP\s+TABLE\b/iu);
    expect(migration).not.toMatch(/\bTRUNCATE\b/iu);
  });

  it("enforces the lifecycle and immutable release boundaries in PostgreSQL", () => {
    const migration = read(migrationPath);
    for (const marker of [
      "creator_marketplace_draft_state_transition",
      "creator_marketplace_draft_revision_monotonic",
      "creator_asset_artifact_sealed_immutable",
      "creator_asset_artifact_set_seal_contents",
      "creator_asset_artifact_set_seal_qa",
      "creator_asset_license_snapshot_content_immutable",
      "creator_marketplace_release_artifact_binding_immutable",
      "creator_marketplace_release_availability_monotonic",
      "creator_marketplace_entitlement_content_immutable",
      "creator_marketplace_entitlement_revocation",
    ]) {
      expect(migration).toContain(marker);
    }
  });

  it("binds artifacts to the existing content-addressed storage ledger", () => {
    const migration = read(migrationPath);
    expect(migration).toContain(
      'REFERENCES public.creator_asset_storage_object("purpose", "digest")',
    );
    expect(migration).toContain(
      'REFERENCES public."creator_marketplace_resource"("id")',
    );
    expect(migration).toContain(
      'REFERENCES public."creator_work"("id")',
    );
  });
});

describe("asset platform code contracts", () => {
  it("웹 호환 진입점은 공유 패키지의 동일한 계약을 그대로 전달한다", () => {
    const facadePath = "apps/web/src/shared/lib/creator-asset-platform-contract.ts";
    const parse = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest).statements;
    const expected = parse(sharedContractPath).flatMap((node) => {
      if (!ts.canHaveModifiers(node) || !ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return [];
      if (ts.isVariableStatement(node)) return node.declarationList.declarations.map((item) => {
        if (!ts.isIdentifier(item.name)) throw new Error("공유 계약의 변수 이름을 확인해 주세요.");
        return item.name.text;
      });
      if (ts.isFunctionDeclaration(node) && node.name) return [node.name.text];
      if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return ["type " + node.name.text];
      throw new Error("공유 계약에 새 내보내기 형식이 생겼어요. 계약 검사를 갱신해 주세요.");
    });
    // 값과 타입을 구분하고, 별칭이나 웹 전용 구현 없이 공유 계약을 직접 전달해야 한다.
    const actual = parse(facadePath).flatMap((node) => {
      if (!ts.isExportDeclaration(node) || !node.exportClause || !ts.isNamedExports(node.exportClause)
        || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) {
        throw new Error("웹 진입점에는 이름을 지정한 재내보내기만 허용해요.");
      }
      expect(node.moduleSpecifier.text).toBe("@toonstudio/contracts/creator-asset-platform-contract");
      return node.exportClause.elements.map((item) => {
        expect(item.propertyName).toBeUndefined();
        return (node.isTypeOnly || item.isTypeOnly ? "type " : "") + item.name.text;
      });
    });
    expect(actual.sort()).toEqual(expected.sort());
  });

  it("exports every Drizzle schema from the API database boundary", () => {
    const parse = (path) => ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest).statements;
    const indexStatements = parse("apps/api/src/platform/database/index.ts");
    const wildcardReexports = indexStatements.filter(
      (node) => ts.isExportDeclaration(node) && !node.isTypeOnly && !node.exportClause,
    );
    expect(wildcardReexports).toEqual([]);

    const reexportsBySpecifier = new Map();
    for (const node of indexStatements) {
      if (
        !ts.isExportDeclaration(node)
        || node.isTypeOnly
        || !node.exportClause
        || !ts.isNamedExports(node.exportClause)
        || !node.moduleSpecifier
        || !ts.isStringLiteral(node.moduleSpecifier)
      ) {
        continue;
      }
      const specifier = node.moduleSpecifier.text;
      const names = reexportsBySpecifier.get(specifier) ?? [];
      for (const item of node.exportClause.elements) {
        if (item.isTypeOnly) continue;
        expect(item.propertyName).toBeUndefined();
        names.push(item.name.text);
      }
      reexportsBySpecifier.set(specifier, names);
    }

    const extractExportedValues = (filePath) =>
      parse(filePath).flatMap((node) => {
        if (!ts.canHaveModifiers(node) || !ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
          return [];
        }
        if (ts.isVariableStatement(node)) {
          return node.declarationList.declarations.map((item) => {
            if (!ts.isIdentifier(item.name)) throw new Error(`스키마 변수 이름을 확인해 주세요: ${filePath}`);
            return item.name.text;
          });
        }
        return [];
      });

    for (const [specifier, filePath] of [
      ["./creator-asset-platform.schema", drizzlePath],
      ["./creator-asset-processing.schema", processingPath],
      ["./creator-asset-rights-evidence.schema", rightsPath],
    ]) {
      const expected = extractExportedValues(filePath).sort();
      const actual = [...(reexportsBySpecifier.get(specifier) ?? [])].sort();
      expect(expected.length, specifier).toBeGreaterThan(0);
      expect(actual, specifier).toEqual(expected);
    }
  });

  it("keeps SQL, Drizzle and shared contracts on the same durable concepts", () => {
    const sources = [
      read(drizzlePath),
      read(processingPath),
      read(rightsPath),
      read(sharedContractPath),
    ].join("\n");
    for (const marker of [
      "creatorMarketplaceDrafts",
      "creatorAssetUploadSessions",
      "creatorAssetProcessingRuns",
      "creatorAssetProcessingSteps",
      "creatorAssetArtifactSets",
      "creatorAssetArtifacts",
      "creatorAssetQaReports",
      "creatorAssetLicenseSnapshots",
      "creatorAssetRightsEvidence",
      "creatorMarketplaceReleaseArtifactBindings",
      "creatorMarketplaceEntitlementGrants",
      "creatorWorkCatalogAssetBindings",
      "resolveCreatorMarketplaceEntitlement",
      "CreatorWorkCatalogAssetBindingSchema",
    ]) {
      expect(sources).toContain(marker);
    }
  });

  it("never persists signed delivery URLs in the catalog binding contract", () => {
    const contract = read(sharedContractPath);
    const bindingStart = contract.indexOf(
      "export const CreatorWorkCatalogAssetBindingSchema",
    );
    expect(bindingStart).toBeGreaterThanOrEqual(0);
    const binding = contract.slice(bindingStart);
    expect(binding).not.toMatch(/signedUrl|bucket|objectPath|accessToken/iu);
    expect(binding).toContain("expectedContentDigest");
    expect(binding).toContain("artifactSetId");
  });
});

describe("market publish truthfulness", () => {
  it("shows success only for the server-returned immutable release", () => {
    const page = read(publishPagePath);
    expect(page).toContain(
      "const record = await publishCreatorMarketplaceResource",
    );
    expect(page).toContain("setPublishedRecord(record);");
    expect(page).toContain("setError(");
    expect(page).toContain('role="alert"');
    expect(page).not.toContain("safe fallback to client registry");
    expect(page).not.toContain("saveCustomPublishedResource");
    expect(page).not.toContain("setPublishedRecord(finalRecord)");
  });
});
