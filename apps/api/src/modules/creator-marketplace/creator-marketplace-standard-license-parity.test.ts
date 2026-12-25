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

  it("atomically widens and validates both canonical PostgreSQL CHECK constraints", () => {
    const statements = migration.replace(/^\s*--.*$/gmu, "").split(";")
      .map((statement) => statement.trim()).filter(Boolean);
    expect(statements[0]).toBe("BEGIN");
    expect(statements.at(-1)).toBe("COMMIT");
    expect(statements.join("\n")).not.toMatch(/RENAME\s+CONSTRAINT/u);
    for (const [table, name] of [
      ["creator_marketplace_resource", "creator_marketplace_resource_license_check"],
      ["creator_marketplace_resource_report", "creator_marketplace_resource_report_evidence_check"],
    ] as const) {
      const tablePrefix = `ALTER TABLE public."${table}"`;
      const drop = statements.indexOf(`${tablePrefix}\n  DROP CONSTRAINT IF EXISTS "${name}"`);
      const add = statements.findIndex((statement) => statement.startsWith(`${tablePrefix}\n  ADD CONSTRAINT "${name}"`));
      const validate = statements.indexOf(`${tablePrefix}\n  VALIDATE CONSTRAINT "${name}"`);
      expect(drop).toBeGreaterThan(0);
      expect(add).toBe(drop + 1);
      expect(validate).toBe(add + 1);
      expect(validate).toBeLessThan(statements.length - 1);
      expect(statements[add]).toMatch(/NOT VALID$/u);
      for (const license of ["toonstudio-standard", "toonspectrum-standard", "cc0-1.0", "cc-by-4.0", "cc-by-nc-4.0"]) {
        expect(statements[add]).toContain(`'${license}'`);
      }
    }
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
