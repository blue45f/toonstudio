import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "../../packages/contracts/src/creator-marketplace-starter-catalog";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUST_STARTER_JSON_PATH = path.resolve(
  __dirname,
  "../../crates/toonstudio-core-api/src/routes/creator_marketplace/starter_catalog.json",
);

const OFFICIAL_ACCOUNT_ID = ["00000000", "0000", "4000", "8000", "000000000001"].join("-");
const VERIFIED_CC0_ACCOUNT_ID = ["00000000", "0000", "4000", "8000", "0000000000c0"].join("-");

interface RustStarterRecord {
  id: string;
  starterChannel: "official" | "verified-cc0";
  packageId: string;
  name: string;
  kind: string;
  resourceVersion: string;
  minimumStudioVersion: string;
  releaseOrdinal: number;
  license: string;
  containsAi: boolean;
  engines: string[];
  provenanceOrigin: string;
  manifestHash: string;
  manifestByteSize: number;
  createdAtMs: number;
  updatedAtMs: number;
  delistedAtMs: number | null;
}

describe("creator-marketplace Rust starter catalog parity", () => {
  it("keeps Rust embedded starter_catalog.json strictly in sync with @toonstudio/contracts", () => {
    expect(fs.existsSync(RUST_STARTER_JSON_PATH)).toBe(true);
    const parsed = JSON.parse(
      fs.readFileSync(RUST_STARTER_JSON_PATH, "utf8"),
    ) as RustStarterRecord[];

    expect(parsed.length).toBe(CREATOR_MARKETPLACE_STARTER_RECORDS.length);
    expect(parsed.length).toBe(394);

    for (let index = 0; index < CREATOR_MARKETPLACE_STARTER_RECORDS.length; index += 1) {
      const expected = CREATOR_MARKETPLACE_STARTER_RECORDS[index]!;
      const actual = parsed[index]!;
      expect(actual.id).toBe(expected.id);
      const expectedChannel =
        expected.publisher.id === OFFICIAL_ACCOUNT_ID
          ? "official"
          : expected.publisher.id === VERIFIED_CC0_ACCOUNT_ID
            ? "verified-cc0"
            : null;
      expect(actual.starterChannel).toBe(expectedChannel);
      expect(actual.packageId).toBe(expected.packageId);
      expect(actual.name).toBe(expected.name);
      expect(actual.kind).toBe(expected.kind);
      expect(actual.resourceVersion).toBe(expected.resourceVersion);
      expect(actual.minimumStudioVersion).toBe(expected.minimumStudioVersion);
      expect(actual.releaseOrdinal).toBe(1);
      expect(actual.license).toBe(expected.license);
      expect(actual.containsAi).toBe(expected.containsAi);
      expect(actual.engines).toEqual([...expected.compatibility.engines]);
      expect(actual.provenanceOrigin).toBe(expected.provenance.origin);
      expect(actual.manifestHash).toBe(expected.manifestHash);
      expect(actual.manifestByteSize).toBe(expected.manifestByteSize);
      expect(actual.createdAtMs).toBe(Date.parse(expected.createdAt));
      expect(actual.updatedAtMs).toBe(Date.parse(expected.updatedAt));
      expect(actual.delistedAtMs).toBeNull();
    }
  });
});
