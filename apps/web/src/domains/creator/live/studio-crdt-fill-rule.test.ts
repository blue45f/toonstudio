import { describe, expect, it } from "vitest";

import { studioDrawElementToCrdtStroke } from "./studio-crdt-draw-bridge";
import { studioCrdtStrokeToDrawElement } from "./studio-crdt-page-bridge";

describe("studio fill rule document round trip", () => {
  it("keeps an even-odd freehand fill and drops any other rule", () => {
    const input = studioDrawElementToCrdtStroke("page-1", {
      id: "cross",
      type: "draw",
      kind: "freehand",
      mode: "pen",
      points: [0, 0, 20, 20],
      pressures: [0.4, 0.8],
      stroke: "#222222",
      strokeWidth: 2,
      fill: "#3366cc",
      fillRule: "evenodd",
    });
    expect(input.payload.fillRule).toBe("evenodd");
    const restored = studioCrdtStrokeToDrawElement({
      ...input,
      status: "finalized",
      deleted: false,
      orderIndex: 0,
    });
    expect(restored.fill).toBe("#3366cc");
    expect(restored.fillRule).toBe("evenodd");

    const poisoned = studioCrdtStrokeToDrawElement({
      ...input,
      payload: { ...input.payload, fillRule: "nonzero" },
      status: "finalized",
      deleted: false,
      orderIndex: 1,
    });
    expect(poisoned.fillRule).toBeUndefined();
  });
});
