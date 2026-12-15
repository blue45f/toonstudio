import assert from "node:assert/strict";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { verifyVirtualStudioV4Art } from "./verify-virtual-studio-art-scripts.mjs";

test("verifies the generated Virtual Studio v4 campus and NPC package", async () => {
  const result = await verifyVirtualStudioV4Art();
  assert.ok(result.assetCount >= 400);
  assert.ok(result.totalBytes > 1_000_000);
  assert.equal(result.worldStyleCount, 6);
  assert.equal(result.npcRoleCount, 8);
});
