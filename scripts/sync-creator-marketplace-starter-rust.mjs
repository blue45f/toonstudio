#!/usr/bin/env node
/**
 * `@toonstudio/contracts/creator-marketplace-starter-catalog`의 공식·CC0·절차형 394종 스타터 정본을
 * 순수 Rust `toonstudio-core-api` 내장 JSON(`starter_catalog.json`)으로 결정적 동기화한다.
 *
 * 사용법:
 *   pnpm exec tsx scripts/sync-creator-marketplace-starter-rust.mjs
 *   pnpm exec tsx scripts/sync-creator-marketplace-starter-rust.mjs --check
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "../packages/contracts/src/creator-marketplace-starter-catalog.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(
  REPO_ROOT,
  "crates/toonstudio-core-api/src/routes/creator_marketplace/starter_catalog.json",
);

const OFFICIAL_ACCOUNT_ID = ["00000000", "0000", "4000", "8000", "000000000001"].join("-");
const VERIFIED_CC0_ACCOUNT_ID = ["00000000", "0000", "4000", "8000", "0000000000c0"].join("-");

export function buildRustStarterCatalogPayload() {
  return CREATOR_MARKETPLACE_STARTER_RECORDS.map((record) => {
    const {
      id,
      publisher,
      packageId,
      name,
      description,
      kind,
      resourceVersion,
      minimumStudioVersion,
      tags,
      license,
      containsAi,
      compatibility,
      provenance,
      manifestHash,
      manifestByteSize,
      createdAt,
      updatedAt,
      releaseNotes,
      attributionText,
      previewRef,
      entries,
      schemaVersion,
    } = record;

    const starterChannel =
      publisher.id === OFFICIAL_ACCOUNT_ID
        ? "official"
        : publisher.id === VERIFIED_CC0_ACCOUNT_ID
          ? "verified-cc0"
          : null;
    if (!starterChannel) {
      throw new Error(`Unknown starter account id for ${id}: ${publisher.id}`);
    }

    const manifest = {
      schemaVersion,
      packageId,
      name,
      description,
      ...(releaseNotes ? { releaseNotes } : {}),
      kind,
      resourceVersion,
      minimumStudioVersion,
      tags: [...tags],
      license,
      attributionText,
      containsAi,
      rightsConfirmed: true,
      provenance,
      compatibility,
      ...(previewRef ? { previewRef } : {}),
      entries,
    };

    const createdAtMs = Date.parse(createdAt);
    const updatedAtMs = Date.parse(updatedAt);
    if (!Number.isFinite(createdAtMs) || !Number.isFinite(updatedAtMs)) {
      throw new Error(`Invalid starter timestamp for ${id}: ${createdAt} / ${updatedAt}`);
    }

    return {
      id,
      starterChannel,
      packageId,
      name,
      description,
      kind,
      resourceVersion,
      minimumStudioVersion,
      releaseOrdinal: 1,
      tags: [...tags],
      license,
      containsAi,
      engines: [...compatibility.engines],
      provenanceOrigin: provenance.origin,
      manifest,
      manifestHash,
      manifestByteSize,
      createdAtMs,
      updatedAtMs,
      delistedAtMs: null,
    };
  });
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const records = buildRustStarterCatalogPayload();
  const serialized = `${JSON.stringify(records, null, 2)}\n`;

  if (checkOnly) {
    if (!fs.existsSync(OUTPUT_PATH)) {
      console.error(`[starter-sync] missing ${OUTPUT_PATH}`);
      process.exit(1);
    }
    const existing = fs.readFileSync(OUTPUT_PATH, "utf8");
    if (existing !== serialized) {
      console.error(
        `[starter-sync] drift detected in ${path.relative(REPO_ROOT, OUTPUT_PATH)}. Run: pnpm exec tsx scripts/sync-creator-marketplace-starter-rust.mjs`,
      );
      process.exit(1);
    }
    console.log(`[starter-sync] OK (${records.length} starter records in sync)`);
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, serialized, "utf8");
  console.log(
    `[starter-sync] wrote ${records.length} starter records (${Buffer.byteLength(serialized, "utf8")} bytes) to ${path.relative(REPO_ROOT, OUTPUT_PATH)}`,
  );
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectEntry) {
  main();
}
