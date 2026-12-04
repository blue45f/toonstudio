import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  STUDIO_STAGE_CROSS_MCP_QUICK_CARDS,
  STUDIO_STAGE_MESHY_PROP_PACK,
  STUDIO_STAGE_TRIPO_SET_PACK,
} from "./studio-stage-mcp-asset-packs";

function resolveRepoRoot(): string {
  let cursor = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(cursor, "pnpm-workspace.yaml"))) return cursor;
    cursor = path.dirname(cursor);
  }
  return process.cwd();
}

describe("studio-stage-mcp-asset-packs", () => {
  const repoRoot = resolveRepoRoot();

  it("verifies all 6 Tripo H3.1/P2.0 stage sets and 6 Meshy AI MCP webtoon props exist on disk with exact SHA-256 and 100/100 GLBForge scores", () => {
    expect(STUDIO_STAGE_TRIPO_SET_PACK).toHaveLength(6);
    expect(STUDIO_STAGE_MESHY_PROP_PACK).toHaveLength(6);

    for (const entry of [...STUDIO_STAGE_TRIPO_SET_PACK, ...STUDIO_STAGE_MESHY_PROP_PACK]) {
      expect(entry.kind).toBe("stage-prop");
      expect(entry.defaultHeightMeters).toBeNull();
      expect(entry.glbforgeScore).toBe(100);
      expect(entry.triangles).toBeGreaterThan(0);
      expect(entry.triangles).toBeLessThanOrEqual(30_000);
      expect(entry.assetUrl.startsWith("/models/")).toBe(true);

      const fullPath = path.join(repoRoot, entry.relativeDiskPath);
      expect(existsSync(fullPath)).toBe(true);
      const buf = readFileSync(fullPath);
      expect(buf.byteLength).toBe(entry.byteLength);
      const digest = createHash("sha256").update(buf).digest("hex");
      expect(digest).toBe(entry.sha256);
    }
  });

  it("exposes cross-MCP workflow presets linking Tripo Studio and Meshy AI pipelines", () => {
    expect(STUDIO_STAGE_CROSS_MCP_QUICK_CARDS.length).toBeGreaterThanOrEqual(3);
    for (const card of STUDIO_STAGE_CROSS_MCP_QUICK_CARDS) {
      expect(card.titleKo.length).toBeGreaterThan(2);
      expect(card.zeroCreditTagKo.length).toBeGreaterThan(2);
      expect(card.summaryKo.length).toBeGreaterThan(2);
    }
  });
});
