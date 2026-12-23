import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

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
});
