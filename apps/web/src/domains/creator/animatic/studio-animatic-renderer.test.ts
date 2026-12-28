import { describe, expect, it, vi } from "vitest";

import {
  planStudioAnimaticPreview,
  sampleStudioAnimaticPreview,
  setStudioAnimaticCameraEndpoint,
  setStudioAnimaticPreviewMode,
} from "../timeline/animatic-timeline";
import { drawStudioAnimaticFrame } from "./studio-animatic-renderer";
import { createStudioAnimaticWorkspace } from "./studio-animatic-workspace";

function makeContext() {
  const translates: Array<[number, number]> = [];
  const drawCalls: unknown[][] = [];
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn((x: number, y: number) => translates.push([x, y])),
    drawImage: vi.fn((...args: unknown[]) => drawCalls.push(args)),
    globalAlpha: 1,
    fillStyle: "",
    font: "",
    textAlign: "left",
  };
  return { context: context as unknown as CanvasRenderingContext2D, translates, drawCalls };
}

function makeSnapshot(previewMode: "vertical-scroll" | "cuts") {
  const hash = `sha256:${"a".repeat(64)}` as const;
  const base = createStudioAnimaticWorkspace([{ id: "page-1", name: "도입", canvasW: 720, canvasH: 1280 }], "ep-1");
  let timeline = setStudioAnimaticPreviewMode(base.timeline, previewMode);
  const segId = timeline.segments[0]!.id;
  timeline = setStudioAnimaticCameraEndpoint(timeline, segId, "start", { panXPercent: 10, panYPercent: 25, zoom: 1 });
  timeline = setStudioAnimaticCameraEndpoint(timeline, segId, "end", { panXPercent: 10, panYPercent: 25, zoom: 1 });
  const planned = planStudioAnimaticPreview(timeline, false);
  if (!planned.ok) throw new Error("plan failed");
  const sample = sampleStudioAnimaticPreview(timeline, planned.plan, 0, false)!;
  const snapshot = {
    ...base,
    timeline,
    artwork: [{ pageId: "page-1", asset: { hash, bytes: 100, mime: "image/png" }, width: 720, height: 1280, documentWidth: 720, documentHeight: 1280 }],
  };
  return { snapshot, sample, image: {} as CanvasImageSource, hash };
}

describe("drawStudioAnimaticFrame vertical-scroll panY handling", () => {
  it("does not apply panYPercent to canvas translate in vertical-scroll mode because sample.scrollY already includes it", () => {
    const { snapshot, sample, image, hash } = makeSnapshot("vertical-scroll");
    const { context, translates, drawCalls } = makeContext();
    drawStudioAnimaticFrame(context, 360, 640, snapshot, sample, new Map([[hash, image]]));

    expect(translates[0]).toEqual([360 / 2 + 10 * 360 / 100, 640 / 2]);
    expect(drawCalls).toHaveLength(1);
    expect(drawCalls[0]).toEqual([image, 0, -sample.scrollY * (360 / 720), 360, 1280 * (360 / 720)]);
  });

  it("still applies panYPercent to canvas translate in cuts mode", () => {
    const { snapshot, sample, image, hash } = makeSnapshot("cuts");
    const { context, translates } = makeContext();
    drawStudioAnimaticFrame(context, 360, 640, snapshot, sample, new Map([[hash, image]]));

    expect(translates[0]).toEqual([360 / 2 + 10 * 360 / 100, 640 / 2 + 25 * 640 / 100]);
  });
});
