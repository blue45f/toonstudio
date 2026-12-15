import { describe, expect, it } from "vitest";

import {
  LIVE_PANEL_SNAPSHOT_MAX_BYTES,
  LIVE_PANEL_SNAPSHOT_SCHEMA,
  analyzeMobileScrollPacing,
  filterSemanticMarketAssets,
  resolveEpisodeStageStateFromDag,
  serializeLivePanelSnapshot,
  verifyLivePanelSnapshot,
  type EpisodeDagNode,
  type LivePanelSnapshot,
  type SemanticMarketAsset,
} from "./semantic-market-and-live-panel-snapshot";

const VALID_SHA_A = "a".repeat(64);
const VALID_SHA_B = "b".repeat(64);

const SAMPLE_CATALOG: readonly SemanticMarketAsset[] = [
  {
    assetId: "palace-ballroom-sunset",
    titleKo: "황혼의 대연회장 3D 배경",
    kind: "3d_scene",
    genres: ["romance_fantasy", "drama"],
    era: "medieval_fantasy",
    timeOfDay: "sunset",
    triangleCount: 42_000,
    vramMb: 64,
    tags: ["샹들리에", "대리석", "로판"],
    rightsBom: {
      licenseTier: "commercial_verified",
      commercialAllowed: true,
      attributionRequired: false,
      sourceHashSha256: VALID_SHA_A,
    },
  },
  {
    assetId: "palace-unverified-prop",
    titleKo: "미검증 샹들리에 소품",
    kind: "3d_scene",
    genres: ["romance_fantasy"],
    era: "medieval_fantasy",
    timeOfDay: "sunset",
    triangleCount: 12_000,
    vramMb: 18,
    tags: ["샹들리에", "로판"],
    rightsBom: {
      licenseTier: "unverified",
      commercialAllowed: true,
      attributionRequired: true,
      sourceHashSha256: VALID_SHA_B,
    },
  },
  {
    assetId: "palace-noncommercial",
    titleKo: "비상업 팬아트 전용 홀",
    kind: "3d_scene",
    genres: ["romance_fantasy"],
    era: "medieval_fantasy",
    timeOfDay: "sunset",
    triangleCount: 15_000,
    vramMb: 20,
    tags: ["샹들리에"],
    rightsBom: {
      licenseTier: "non_commercial",
      commercialAllowed: false,
      attributionRequired: true,
      sourceHashSha256: VALID_SHA_A,
    },
  },
  {
    assetId: "palace-missing-hash",
    titleKo: "해시 누락 배경",
    kind: "3d_scene",
    genres: ["romance_fantasy"],
    era: "medieval_fantasy",
    timeOfDay: "sunset",
    triangleCount: 10_000,
    vramMb: 12,
    tags: ["샹들리에"],
    rightsBom: {
      licenseTier: "cc0_verified",
      commercialAllowed: true,
      attributionRequired: false,
      sourceHashSha256: "not-a-sha256",
    },
  },
];

describe("semantic-market-and-live-panel-snapshot", () => {
  it("filters semantic assets by facets and enforces Fail-Closed Rights BOM commercial clearance by default", () => {
    const strict = filterSemanticMarketAssets(SAMPLE_CATALOG, {
      query: "샹들리에",
      genre: "romance_fantasy",
      era: "medieval_fantasy",
      timeOfDay: "sunset",
      maxTriangles: 50_000,
      maxVramMb: 128,
    });

    expect(strict.totalFacetMatched).toBe(4);
    expect(strict.clearedAssets.map((a) => a.assetId)).toEqual(["palace-ballroom-sunset"]);
    expect(strict.blockedByRightsBom).toEqual([
      { assetId: "palace-unverified-prop", reason: "UNVERIFIED_COMMERCIAL_LICENSE" },
      { assetId: "palace-noncommercial", reason: "NON_COMMERCIAL_ONLY" },
      { assetId: "palace-missing-hash", reason: "MISSING_CONTENT_HASH" },
    ]);

    // VRAM / triangle budget cap excludes heavy scene cleanly
    const tightBudget = filterSemanticMarketAssets(SAMPLE_CATALOG, {
      maxTriangles: 20_000,
    });
    expect(tightBudget.clearedAssets).toHaveLength(0);
  });

  it("serializes and verifies Live 3D Panel Snapshots with immutable R2 SHA-256 and <= 8192 byte cap", () => {
    const snapshot: LivePanelSnapshot = {
      schemaVersion: LIVE_PANEL_SNAPSHOT_SCHEMA,
      episodeId: "ep-03",
      panelId: "cut-12",
      assets: [
        {
          assetId: "palace-ballroom-sunset",
          r2Sha256: VALID_SHA_A,
          pos: [0, 0, 0],
          rotDeg: [0, 15, 0],
          scale: [1, 1, 1],
        },
      ],
      camera: {
        position: [0, 1.65, 4.2],
        target: [0, 1.35, 0],
        fovDeg: 42,
        rollDeg: 0,
      },
      poseRefs: [{ actorId: "lead", poseId: "romance-waltz-hold-lead" }],
      lighting: {
        sunAzimuthDeg: 215,
        sunElevationDeg: 24,
        keyIntensity: 1.4,
        shadowTintHex: "#314259",
      },
      ltParams: {
        lineThicknessPx: 1.5,
        creaseThresholdDeg: 32,
        screentoneSteps: 3,
        inkColorHex: "#1b1d24",
      },
    };

    const serialized = serializeLivePanelSnapshot(snapshot);
    expect(serialized.ok).toBe(true);
    expect(serialized.byteLength).toBeLessThanOrEqual(LIVE_PANEL_SNAPSHOT_MAX_BYTES);

    const verified = verifyLivePanelSnapshot(serialized.json!);
    expect(verified.valid).toBe(true);
    expect(verified.snapshot).toEqual(snapshot);

    // Rejects tampered non-SHA256 R2 hash
    const badHash = serializeLivePanelSnapshot({
      ...snapshot,
      assets: [{ ...snapshot.assets[0]!, r2Sha256: "short-hash" }],
    });
    expect(badHash.ok).toBe(false);
    expect(badHash.errorCode).toBe("INVALID_SNAPSHOT");

    // Rejects oversized snapshot exceeding 8192 bytes (adversarial bloat)
    const bloatedAssets = Array.from({ length: 80 }, (_, idx) => ({
      assetId: `prop-with-long-identifier-${idx}`,
      r2Sha256: VALID_SHA_B,
      pos: [idx, 0, 0] as const,
      rotDeg: [0, 0, 0] as const,
      scale: [1, 1, 1] as const,
    }));
    const oversized = serializeLivePanelSnapshot({ ...snapshot, assets: bloatedAssets });
    expect(oversized.ok).toBe(false);
    expect(oversized.errorCode).toBe("SNAPSHOT_EXCEEDS_8192_BYTES");
    expect(oversized.byteLength).toBeGreaterThan(LIVE_PANEL_SNAPSHOT_MAX_BYTES);

    expect(verifyLivePanelSnapshot("{".repeat(9000)).valid).toBe(false);
    expect(verifyLivePanelSnapshot("{bad-json").valid).toBe(false);
  });

  it("resolves branching, out-of-order, and side-story DAG prop damage memory with cut overrides and cycle detection", () => {
    // Deliberately submitted out-of-order with a side-story branch off ep-01
    const dagNodes: readonly EpisodeDagNode[] = [
      {
        episodeId: "ep-03",
        parentEpisodeId: "ep-02",
        stageId: "cafe-main",
        propDeltas: [{ propId: "table-1", status: "moved", position: [1.5, 0, 2.0] }],
        cutOverrides: {
          "cut-flashback": [{ propId: "window-main", status: "intact", forceOverride: true }],
        },
      },
      {
        episodeId: "side-01",
        parentEpisodeId: "ep-01",
        stageId: "cafe-main",
        propDeltas: [{ propId: "mug-blue", status: "damaged", noteKo: "외전에서 손잡이 금감" }],
      },
      {
        episodeId: "ep-01",
        parentEpisodeId: null,
        stageId: "cafe-main",
        propDeltas: [
          { propId: "window-main", status: "intact" },
          { propId: "table-1", status: "intact", position: [0, 0, 0] },
        ],
      },
      {
        episodeId: "ep-02",
        parentEpisodeId: "ep-01",
        stageId: "cafe-main",
        propDeltas: [{ propId: "window-main", status: "destroyed", noteKo: "2화 추격전 중 파손" }],
      },
    ];

    const ep3 = resolveEpisodeStageStateFromDag(dagNodes, "ep-03");
    expect(ep3.ok).toBe(true);
    expect(ep3.lineage).toEqual(["ep-01", "ep-02", "ep-03"]);
    expect(ep3.props["window-main"]?.status).toBe("destroyed");
    expect(ep3.props["table-1"]?.status).toBe("moved");
    expect(ep3.props["mug-blue"]).toBeUndefined(); // side-story branch never leaks into main branch

    // Per-cut flashback override restores window-main intact without mutating ep-03 base state
    const flashback = resolveEpisodeStageStateFromDag(dagNodes, "ep-03", { cutId: "cut-flashback" });
    expect(flashback.props["window-main"]?.status).toBe("intact");
    expect(flashback.props["window-main"]?.overriddenByCut).toBe(true);

    // Side-story branch inherits ep-01 intact window, unaffected by ep-02 destruction
    const side = resolveEpisodeStageStateFromDag(dagNodes, "side-01");
    expect(side.lineage).toEqual(["ep-01", "side-01"]);
    expect(side.props["window-main"]?.status).toBe("intact");
    expect(side.props["mug-blue"]?.status).toBe("damaged");

    // Cycle detection fails closed
    const cyclic = resolveEpisodeStageStateFromDag(
      [
        { episodeId: "a", parentEpisodeId: "b", stageId: "s", propDeltas: [] },
        { episodeId: "b", parentEpisodeId: "a", stageId: "s", propDeltas: [] },
      ],
      "a",
    );
    expect(cyclic.ok).toBe(false);
    expect(cyclic.errorCode).toBe("CYCLE_DETECTED");
  });

  it("analyzes mobile 9:16 scroll pacing deterministically without fake eye-tracking claims", () => {
    const balanced = analyzeMobileScrollPacing([
      { panelId: "p1", heightPx: 420, gapBelowPx: 120, balloonCount: 2, characterCount: 1, intensity01: 0.3 },
      { panelId: "p2", heightPx: 460, gapBelowPx: 140, balloonCount: 2, characterCount: 2, intensity01: 0.5 },
      { panelId: "p3", heightPx: 540, gapBelowPx: 180, balloonCount: 1, characterCount: 2, intensity01: 0.95, isClimaxBeat: true },
      { panelId: "p4", heightPx: 400, gapBelowPx: 140, balloonCount: 2, characterCount: 1, intensity01: 0.4 },
    ]);

    expect(balanced.mode).toBe("heuristic_deterministic");
    expect(balanced.viewport).toEqual({ widthPx: 390, heightPx: 693, aspectRatio: "9:16" });
    expect(balanced.climaxTimingGrade).toBe("balanced_arc");
    expect(balanced.rhythmScore0to100).toBe(100);

    const crampedDialogueWall = analyzeMobileScrollPacing([
      { panelId: "c1", heightPx: 300, gapBelowPx: 12, balloonCount: 9, characterCount: 2, intensity01: 0.9, isClimaxBeat: true },
      { panelId: "c2", heightPx: 340, gapBelowPx: 10, balloonCount: 8, characterCount: 2, intensity01: 0.2 },
      { panelId: "c3", heightPx: 360, gapBelowPx: 10, balloonCount: 7, characterCount: 2, intensity01: 0.2 },
    ]);
    expect(crampedDialogueWall.mode).toBe("heuristic_deterministic");
    expect(crampedDialogueWall.whitespaceRatio01).toBeLessThan(0.14);
    expect(crampedDialogueWall.balloonDensityPerScreen).toBeGreaterThan(6.5);
    expect(crampedDialogueWall.rhythmScore0to100).toBeLessThan(60);
    expect(crampedDialogueWall.diagnostics.length).toBeGreaterThanOrEqual(2);
  });
});
