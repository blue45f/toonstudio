import { describe, expect, it } from "vitest";

import {
  buildStudioStageMcpRightsBomManifest,
  suggestScrollBalloonOrder,
} from "./studio-stage-continuity";

describe("suggested balloon reading order", () => {
  it("separates coincident edge placements when space permits and retains exact tail anchors", () => {
    const anchor = {
      balloonCenterUV: [0.86, 0.86] as const,
      balloonTailUV: [0.97, 0.65] as const,
      emotionSymbolUV: [0.9, 0.8] as const,
    };
    const [first, second] = suggestScrollBalloonOrder([
      { ...anchor, actorId: "finish", headScreenUV: [0.8, 0.3] },
      { ...anchor, actorId: "start", headScreenUV: [0.2, 0.3] },
    ]);
    expect(first?.actorId).toBe("start");
    expect(second?.readingOrder).toBe(2);
    expect(first?.balloonTailUV).toBe(anchor.balloonTailUV);
    expect(second?.balloonTailUV).toBe(anchor.balloonTailUV);
    const [x1, y1] = first!.balloonCenterUV;
    const [x2, y2] = second!.balloonCenterUV;
    expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThanOrEqual(0.2199);
  });

  it("builds deduplicated Rights BOM provenance records for verified MCP stage assets", () => {
    const empty = buildStudioStageMcpRightsBomManifest([]);
    expect(empty.uniqueAssetCount).toBe(0);
    expect(empty.uncataloguedCount).toBe(0);

    const manifest = buildStudioStageMcpRightsBomManifest([
      "tripo-stage-convenience-store",
      "meshy-prop-fantasy-longsword",
      "tripo-stage-convenience-store",
      "unknown-asset-id",
    ]);
    expect(manifest.uniqueAssetCount).toBe(2);
    expect(manifest.uncataloguedCount).toBe(1);
    expect(manifest.records).toHaveLength(2);
    expect(manifest.records[0]?.sha256Short).toHaveLength(12);
    expect(manifest.summaryKo).toContain("카탈로그에 없는 항목 1종");
    expect(manifest.summaryEn).not.toMatch(/rights cleared/i);
    expect(manifest.records[0]?.sourceTaskId).toBeNull();
  });

  it("reports the catalog task for the generating provider without inventing a legacy task ID", () => {
    const { records } = buildStudioStageMcpRightsBomManifest([
      "tripo-stage-pocha-street-tent",
      "meshy-prop-fantasy-longsword",
      "tripo-stage-convenience-store",
    ]);

    expect(records).toMatchObject([
      {
        assetId: "tripo-stage-pocha-street-tent",
        providerId: "tripo-3d",
        sourceTaskId: "01a26d93-9b27-76c0-8893-42d908223bb3",
      },
      {
        assetId: "meshy-prop-fantasy-longsword",
        providerId: "meshy-3d",
        sourceTaskId: "01a23a98-7435-7023-9fec-1690d0d88eac",
      },
      {
        assetId: "tripo-stage-convenience-store",
        providerId: "tripo-3d",
        sourceTaskId: null,
      },
    ]);
  });
});
