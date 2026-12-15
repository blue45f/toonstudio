// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";
import { StudioStoryRemixToolHost } from "./StudioStoryRemixToolHost";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "./studio-seeded-canvas-pages-merge";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

const SAMPLE_LIVE_PAGES: PageState[] = [
  {
    id: "live-page-1",
    bg: "#ffffff",
    bgGrad: null,
    canvasH: 1400,
    elements: [
      {
        id: "existing-draw-1",
        type: "draw",
        points: [10, 10, 80, 90],
        stroke: "#111111",
        strokeWidth: 3,
      },
      {
        id: "live-frame-1",
        type: "frame",
        x: 40,
        y: 60,
        width: 640,
        height: 460,
      },
      {
        id: "live-bubble-1",
        type: "bubble",
        variant: "speech",
        text: "열린 캔버스 첫 컷의 실제 대사예요.",
        x: 80,
        y: 100,
        width: 260,
        height: 96,
        fill: "#ffffff",
        textFill: "#111111",
        rotation: 0,
        frameClipId: "live-frame-1",
      },
      {
        id: "live-frame-2",
        type: "frame",
        x: 40,
        y: 560,
        width: 640,
        height: 460,
      },
      {
        id: "live-bg3d-2",
        type: "image",
        src: "data:image/png;base64,iVBORw0KGgo=",
        x: 40,
        y: 560,
        width: 640,
        height: 460,
        rotation: 0,
        frameClipId: "live-frame-2",
        bg3dLtBundleId: "bundle-bg3d-1",
      },
    ],
  },
];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  database.reset();
});

afterEach(cleanup);

describe("StudioStoryRemixToolHost & live Konva canvas injection", () => {
  it("loads fresh-ideas-workbench lazily, feeds live Konva canvas pages into real telemetry, and commits seeded Konva frames & bubbles via commitPages", async () => {
    const commitPages = vi.fn<(nextPages: PageState[], options?: { readonly bypassReviewLock?: boolean }) => boolean>(() => true);
    render(
      <StudioStoryRemixToolHost
        projectId="proj-live-canvas"
        documentTitleKo="지하 서고 3화"
        pages={SAMPLE_LIVE_PAGES}
        currentPageId="live-page-1"
        commitPages={commitPages}
      />,
    );

    expect(screen.getByTestId("studio-fresh-ideas-tool-drawer")).toBeTruthy();

    // Wait for lazy fresh-ideas-workbench to mount with real live telemetry (2 measured cuts, NOT 0-cut fallback)
    const generateBtn = await screen.findByTestId(
      "fresh-ideas-v3-generate-storyboard-btn",
      {},
      { timeout: 10_000 },
    );
    const workbenchStageText = screen.getByTestId("expanded-fresh-ideas-workbench-stage").textContent ?? "";
    expect(workbenchStageText).toContain("열린 원고 실측 바인딩");
    expect(workbenchStageText).toContain("컷 2컷");
    expect(workbenchStageText).toContain("3D 배경 50% (1/2컷)");

    // Generate storyboard packet and immediately commit frames + bubbles into live Konva canvas
    fireEvent.click(generateBtn);
    const commitBtn = await screen.findByTestId("expanded-fresh-ideas-commit-canvas-btn");
    fireEvent.click(commitBtn);

    expect(commitPages).toHaveBeenCalledTimes(1);
    const committedPages = commitPages.mock.calls[0]?.[0] ?? [];
    expect(committedPages).toHaveLength(1);
    // Existing artwork stroke & original frames are preserved non-destructively
    expect(committedPages[0]!.elements.some((el) => el.id === "existing-draw-1")).toBe(true);
    const frameCount = committedPages[0]!.elements.filter((el) => el.type === "frame").length;
    expect(frameCount).toBeGreaterThanOrEqual(5);
    expect(screen.getByTestId("studio-fresh-ideas-tool-activity").textContent).toContain(
      "열린 캔버스에 주입했어요",
    );
  });

  it("merges seeded frames and multi-tail bubbles into live PageState while preserving non-dialogue layers and expanding canvasH", () => {
    const merged = mergeSeededDialoguePagesIntoLiveCanvasPages(
      SAMPLE_LIVE_PAGES,
      "live-page-1",
      [
        {
          id: "conti-new-page",
          canvasH: 1800,
          elements: [
            { id: "f-seed-1", type: "frame", name: "컷 1 · WS", x: 48, y: 120, width: 624, height: 500 },
            {
              id: "b-seed-1",
              type: "bubble",
              variant: "round",
              text: "같이 가자!",
              frameId: "f-seed-1",
              x: 80,
              y: 160,
              width: 280,
              height: 96,
              tail: "left",
              tailDirection: "bottom",
              tailXRatio: 0.32,
              tailHeight: 34,
              extraTails: [{ direction: "bottom", ratio: 0.72, length: 34, base: 22, side: "right" }],
              tailAnchorPoint: { x: 200, y: 420 },
              extraTailAnchorPoints: [{ x: 480, y: 420 }],
            },
          ],
        },
      ],
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]!.elements.some((el) => el.id === "existing-draw-1")).toBe(true);
    const injectedBubble = merged[0]!.elements.find((el) => el.id === "b-seed-1");
    expect(injectedBubble?.type).toBe("bubble");
    if (injectedBubble?.type === "bubble") {
      expect(injectedBubble.extraTails).toHaveLength(1);
      expect(injectedBubble.tailDirection).toBe("bottom");
      expect(injectedBubble.frameClipId).toBe("f-seed-1");
    }
    expect(merged[0]!.canvasH).toBeGreaterThan(1400);
  });
});
