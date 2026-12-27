import { describe, expect, it } from "vitest";

import { buildStudioPublishPackagePlan } from "./studio-host-publish-continuity-runtime";

import type { PageState } from "../project/page-state";

describe("buildStudioPublishPackagePlan per-page canvasWidth", () => {
  it("uses studioPageCanvasWidth(page) for each page instead of duplicating current canvasWidth", () => {
    const pages: PageState[] = [
      { id: "p-default", bg: "#ffffff", bgGrad: null, canvasH: 1_000, elements: [] },
      { id: "p-wide", bg: "#ffffff", bgGrad: null, canvasW: 1_920, canvasH: 1_080, elements: [] },
      { id: "p-tall", bg: "#ffffff", bgGrad: null, canvasW: 1_080, canvasH: 2_000, elements: [] },
    ];

    const plan = buildStudioPublishPackagePlan({
      open: true,
      pages,
      canvasWidth: 720,
      currentPageId: "p-default",
      title: "테스트 작품",
      episodeTitle: "1화",
      settings: {
        destination: "generic",
        outputFormat: "png",
        requestedThumbnailSlots: ["episode"],
        includeCredits: false,
        includeReviewPdf: false,
        aiDisclosure: "",
      } as never,
      getCreditsText: () => "",
    });

    expect(plan).not.toBeNull();
    const episodes = plan?.artifacts.filter((artifact) => artifact.role === "episode-image") ?? [];
    expect(episodes.map((artifact) => ({ w: artifact.width, h: artifact.height }))).toEqual([
      { w: 720, h: 1_000 },
      { w: 1_920, h: 1_080 },
      { w: 1_080, h: 2_000 },
    ]);
  });
});
