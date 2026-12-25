import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  matchesMarketplaceLicenseFilter,
  starterListCandidates,
} from "./creator-marketplace-list-helpers";
import { appendMarketplaceFacetFilters } from "./creator-marketplace.repository-filters";

import type { SQL } from "drizzle-orm";

const root = process.cwd();
const resourceSchema = readFileSync(
  resolve(root, "apps/api/src/platform/database/creator-marketplace-resource.schema.ts"),
  "utf8",
);
const reportSchema = readFileSync(
  resolve(root, "apps/api/src/platform/database/creator-marketplace-report.schema.ts"),
  "utf8",
);
const migration = readFileSync(
  resolve(
    root,
    "apps/api/src/platform/database/migrations/0170_creator_marketplace_toonstudio_standard_license.sql",
  ),
  "utf8",
);

describe("creator marketplace toonstudio-standard license parity", () => {
  it("admits toonstudio-standard alongside legacy licenses in both Drizzle schemas", () => {
    const expected =
      "'toonstudio-standard', 'toonspectrum-standard', 'cc0-1.0', 'cc-by-4.0', 'cc-by-nc-4.0'";
    expect(resourceSchema).toContain(expected);
    expect(reportSchema).toContain(expected);
  });

  it("widens both PostgreSQL CHECK constraints with NOT VALID + VALIDATE CONSTRAINT", () => {
    expect(migration).toContain("creator_marketplace_resource_license_check_expanded");
    expect(migration).toContain("creator_marketplace_resource_report_evidence_check_expanded");
    expect(migration).toContain("'toonstudio-standard'");
    expect(migration).toContain("'toonspectrum-standard'");
    expect(migration).toContain("NOT VALID");
    expect(migration).toContain("VALIDATE CONSTRAINT");
    expect(migration).toContain('RENAME CONSTRAINT "creator_marketplace_resource_license_check_expanded"');
    expect(migration).toContain('RENAME CONSTRAINT "creator_marketplace_resource_report_evidence_check_expanded"');
  });

  it("treats toonstudio-standard and toonspectrum-standard as equivalent in starter & DB filters", () => {
    expect(matchesMarketplaceLicenseFilter("toonspectrum-standard", "toonstudio-standard")).toBe(true);
    expect(matchesMarketplaceLicenseFilter("toonstudio-standard", "toonspectrum-standard")).toBe(true);
    expect(matchesMarketplaceLicenseFilter("cc0-1.0", "toonstudio-standard")).toBe(false);

    const studioStarters = starterListCandidates({
      license: "toonstudio-standard",
      sort: "newest",
    });
    const spectrumStarters = starterListCandidates({
      license: "toonspectrum-standard",
      sort: "newest",
    });
    expect(studioStarters.length).toBeGreaterThan(0);
    expect(studioStarters.map((c) => c.record.id)).toEqual(
      spectrumStarters.map((c) => c.record.id),
    );

    const dialect = new PgDialect();
    for (const license of ["toonstudio-standard", "toonspectrum-standard"] as const) {
      const filters: SQL[] = [];
      appendMarketplaceFacetFilters(filters, { license });
      expect(filters).toHaveLength(1);
      const query = dialect.sqlToQuery(filters[0]!);
      expect(query.params).toEqual(["toonstudio-standard", "toonspectrum-standard"]);
    }
  });
});
