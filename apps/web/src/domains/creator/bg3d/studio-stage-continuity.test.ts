import { describe, expect, it } from "vitest";

import { suggestScrollBalloonOrder } from "./studio-stage-continuity";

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
});
