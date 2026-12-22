import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "./studio-crdt-root-schema";

// 브러시로 지운 획은 표시 하나가 붙은 지우개 획이다. 서버는 판을 올리지 않고도 이 획을 받아야 하고,
// 표시 안의 칠 모델을 획 자체의 칠 모델(지우개 획에는 허용하지 않는다)로 오해하지 않아야 한다.

function strokeDocument(fields: Record<string, unknown>): Y.Doc {
  const doc = new Y.Doc(), stroke = new Y.Map<unknown>();
  doc.getMap("strokes").set("erase", stroke);
  for (const [key, value] of Object.entries({
    id: "erase", pageId: "page", layerId: "page-root", status: "finalized", deleted: false,
    payloadVersion: 1, type: "draw", kind: "freehand", mode: "eraser", brush: "watercolor", stroke: "#123456", strokeWidth: 12,
    ...fields,
  })) stroke.set(key, value);
  for (const [key, values] of Object.entries({
    points: [1, 2, 10, 20], pressures: [0.3, 0.8], tiltXs: [10, 12], tiltYs: [-5, -8], twists: [30, 60],
    speeds: [0, 1.5], tangentialPressures: [-0.2, 0.3],
  })) stroke.set(key, Y.Array.from(values));
  const order = new Y.Map<unknown>();
  for (const [key, value] of Object.entries({ strokeId: "erase", pageId: "page", layerId: "page-root", active: true })) order.set(key, value);
  doc.getArray<Y.Map<unknown>>("stroke-order").push([order]);
  return doc;
}

function accepts(fields: Record<string, unknown>): boolean {
  const doc = strokeDocument(fields);
  try {
    return hasValidStudioCrdtRootSchema(doc);
  } finally {
    doc.destroy();
  }
}

describe("브러시로 지운 획 · 서버 입장", () => {
  it("표시가 붙은 지우개 획을 둥근 지우개와 같은 판으로 받는다", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ extensions: { eraseWithBrush: { version: 1 } } })).toBe(true);
    expect(accepts({ extensions: { eraseWithBrush: { version: 1, paintModel: "bounded-flow-v2" } } })).toBe(true);
    expect(accepts({ payloadVersion: 7, extensions: { colorizeMaskEnabled: false, eraseWithBrush: { version: 1 } } })).toBe(true);
  });

  it("칠 모델을 표시 밖에 두면 거절한다", () => {
    expect(accepts({ extensions: { paintModel: "bounded-flow-v2", eraseWithBrush: { version: 1 } } })).toBe(false);
  });
});
