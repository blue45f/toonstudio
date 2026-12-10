import { expect, test } from "vitest";
import { loadMigrationManifest } from "./run-production-database-migrations.mjs";

test("manifest lists every numbered SQL migration exactly once in order", () => {
  const manifest = loadMigrationManifest();
  expect(manifest).toHaveLength(164);
  expect(manifest[0].id).toBe("0001_studio_ai_usage_ledger");
  expect(manifest[130].id).toBe("0131_studio_space_poll");
  expect(manifest[132].id).toBe("0133_production_division_os");
  expect(manifest[134].id).toBe("0135_studio_ai_image_generation_ledger");
  expect(manifest[152].id).toBe("0153_studio_ai_monthly_credits_ledger");
  expect(manifest.slice(153).map(({ id }) => id)).toEqual([
    "0154_ip_governance_persistence",
    "0155_studio_layered_stage_job",
    "0156_studio_scenario_project",
    "0157_custom_voice",
    "0158_community_participation",
    "0159_character_canon_library",
    "0160_comic_world_library",
    "0161_marketplace_review_attachment",
    "0162_marketplace_review_curation",
    "0163_classroom_conversations",
    "0164_community_post_attachments",
  ]);
  expect(new Set(manifest.map(({ checksum }) => checksum)).size).toBe(manifest.length);
});
