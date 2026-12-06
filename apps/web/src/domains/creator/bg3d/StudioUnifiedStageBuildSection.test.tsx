// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedStageBuildSection } from "./StudioUnifiedStageBuildSection";
import { evaluateStudioStageMcpPackBudget } from "./studio-stage-mcp-asset-packs";

afterEach(() => {
  cleanup();
});

describe("StudioUnifiedStageBuildSection (Tripo × Meshy MCP Stage Integration)", () => {
  it("computes cumulative polygon & KB headroom across Tripo sets and Meshy hero props", () => {
    const empty = evaluateStudioStageMcpPackBudget([]);
    expect(empty.selectedCount).toBe(0);
    expect(empty.grade).toBe("optimal");

    const combo = evaluateStudioStageMcpPackBudget([
      "tripo-stage-convenience-store",
      "meshy-prop-fantasy-longsword",
    ]);
    expect(combo.selectedCount).toBe(2);
    expect(combo.totalTriangles).toBe(24_000 + 7_793);
    expect(combo.grade).toBe("optimal");
    expect(combo.statusKo).toContain("31,793△");
  });

  it("spawns Tripo sets and Meshy props onto Y=0 floor and updates the live stage budget badge", () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn();
    const onOpenFilePicker = vi.fn();

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={onOpenFilePicker}
      />,
    );

    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");

    fireEvent.click(screen.getByTestId("unified-tripo-item-tripo-stage-convenience-store"));
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(onSpawnProp.mock.calls[0]?.[0]).toMatchObject({
      id: "tripo-stage-convenience-store",
      kind: "stage-prop",
      assetUrl: "/models/tripo3d-mcp/tripo_h31_korean_convenience_store.glb",
    });

    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-star-wand"));
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("28,188");
    expect(screen.getByTestId("unified-stage-cross-mcp-guide").textContent).toContain("0크레딧");
  });

  it("renders humanoid socket badges, spawns deduplicated genre starter bundles, and resets budget cleanly", () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn();

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-fantasy-longsword").textContent).toContain(
      "오른손 그립",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치");
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("고유 3종 SHA-256");

    // Clicking the same bundle again skips already-spawned assets
    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByTestId("unified-stage-mcp-budget-reset"));
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });
});
