// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as animaticTimeline from "../timeline/animatic-timeline";
import { createStudioAnimaticWorkspace } from "./studio-animatic-workspace";
import { StudioAnimaticCanvas } from "./StudioAnimaticCanvas";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    drawImage: vi.fn(),
    globalAlpha: 1,
    fillStyle: "",
    font: "",
    textAlign: "left",
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioAnimaticCanvas plan short-circuiting", () => {
  it("skips planStudioAnimaticPreview across playback frames when sample is passed", () => {
    const base = createStudioAnimaticWorkspace([{ id: "page-1", name: "도입", canvasH: 1280 }], "ep-1");
    const planned = animaticTimeline.planStudioAnimaticPreview(base.timeline, false);
    if (!planned.ok) throw new Error("plan failed");
    const sample0 = animaticTimeline.sampleStudioAnimaticPreview(base.timeline, planned.plan, 0, false)!;
    const sample1 = animaticTimeline.sampleStudioAnimaticPreview(base.timeline, planned.plan, 500, false)!;

    const planSpy = vi.spyOn(animaticTimeline, "planStudioAnimaticPreview");
    const { rerender } = render(<StudioAnimaticCanvas snapshot={base} images={new Map()} sample={sample0} plan={planned.plan} />);
    rerender(<StudioAnimaticCanvas snapshot={base} images={new Map()} sample={sample1} plan={planned.plan} />);
    expect(planSpy).not.toHaveBeenCalled();
  });

  it("uses precomputed plan for timeMs thumbnails without re-planning, and falls back when omitted", () => {
    const base = createStudioAnimaticWorkspace([{ id: "page-1", name: "도입", canvasH: 1280 }], "ep-1");
    const planned = animaticTimeline.planStudioAnimaticPreview(base.timeline, false);
    if (!planned.ok) throw new Error("plan failed");
    const planSpy = vi.spyOn(animaticTimeline, "planStudioAnimaticPreview");
    const sampleSpy = vi.spyOn(animaticTimeline, "sampleStudioAnimaticPreview");

    render(<StudioAnimaticCanvas snapshot={base} images={new Map()} plan={planned.plan} timeMs={200} thumbnail />);
    expect(planSpy).not.toHaveBeenCalled();
    expect(sampleSpy).toHaveBeenCalledWith(base.timeline, planned.plan, 200, false);

    render(<StudioAnimaticCanvas snapshot={base} images={new Map()} timeMs={0} />);
    expect(planSpy).toHaveBeenCalledTimes(1);
  });
});
