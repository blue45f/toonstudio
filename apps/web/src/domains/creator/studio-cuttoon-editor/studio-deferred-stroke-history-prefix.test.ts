import { describe, expect, it } from "vitest";

import { planStudioDeferredStrokeHistoryPrefixes } from "./studio-deferred-stroke-history-prefix";

function objects(ids: readonly string[]) {
  return ids.map((id, index) => ({ id, index }));
}

describe("deferred stroke history prefix planning", () => {
  it("keeps exact payloads and each undo step on a large mixed drawing", () => {
    const older = objects(Array.from({ length: 8192 }, (_, i) => `older-${i}`));
    const strokes = objects(Array.from({ length: 32 }, (_, i) => `new-${i}`));
    const unchanged = { id: "another-page", elements: objects(["its-stroke"]) };
    const page = { id: "drawing", elements: [...older, ...strokes] };
    const final = [unchanged, page];
    const at = planStudioDeferredStrokeHistoryPrefixes(final, page.id, strokes);
    const snapshot = at(12);
    expect(snapshot[0]).toBe(unchanged);
    expect(snapshot[1]?.elements).toEqual([...older, ...strokes.slice(0, 12)]);
    expect(snapshot[1]?.elements.at(-1)).toBe(strokes[11]);
    expect(at(32)).toBe(final);
  });

  it.each([
    { order: ["old", "b", "remote", "a", "c"], batch: ["a", "b", "c"] },
    { order: ["a", "old", "a", "b", "c"], batch: ["a", "b", "c"] },
    { order: ["old", "b", "a"], batch: ["a", "b", "a"] },
    { order: ["b"], batch: ["a", "b", "c"] },
  ])("preserves suffix exclusion for interleaved, echoed or missing IDs: $order", ({ order, batch }) => {
    const page = { id: "drawing", elements: objects(order) };
    const strokes = objects(batch);
    const at = planStudioDeferredStrokeHistoryPrefixes([page], page.id, strokes);
    for (let kept = 1; kept <= batch.length; kept += 1) {
      const dropped = new Set(batch.slice(kept));
      expect(at(kept)[0]?.elements).toEqual(page.elements.filter(({ id }) => !dropped.has(id)));
    }
  });
});
