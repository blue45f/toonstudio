// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioUnifiedStageBuildSection,
  type StudioUnifiedStageBuildSectionProps,
} from "./StudioUnifiedStageBuildSection";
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

  it("counts catalog entries only after the stage confirms placement", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);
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

    await screen.findByTestId("unified-stage-rights-bom-summary");
    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-star-wand"));
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("28,188"));
    expect(screen.getByTestId("unified-stage-cross-mcp-guide").textContent).toContain("0크레딧");
  });

  it("does not record a failed placement and does not claim coverage for reopened models", async () => {
    const onSpawnProp = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const saved = { customModels: [{ id: "previous-scene-model", modelId: "original" }] };
    const props = { h: saved, busy: false, onSpawnProp, onNotice: vi.fn(), onOpenFilePicker: vi.fn() };
    const { unmount } = render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    const button = screen.getByTestId("unified-tripo-item-tripo-stage-convenience-store");
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    expect((await screen.findByTestId("unified-stage-rights-bom-summary")).textContent).toContain("카탈로그 출처 기록 1종");
    unmount();
    render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });

  it("renders humanoid socket badges, spawns deduplicated genre starter bundles, and resets budget cleanly", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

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
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 3종");
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("이번 패널 배치 기록만");

    // Clicking the same bundle again skips already-spawned assets
    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByTestId("unified-stage-mcp-budget-reset"));
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });
});
