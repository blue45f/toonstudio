import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "./studio-crdt-root-schema";
import { snapshotStudioCrdtR8GrainReferences } from "./studio-crdt-r8-reference-snapshot";

// 질감 타일은 획이 스스로 들고 다니는 이름이나 작은 그림이다. 서버는 저장된 파일을 찾지 않고 받아야 한다.
// 파일 참조(`source`)로 적으면 작품에 저장되지 않은 파일이라 거절되고, 웹은 공동 편집을 잠근다.

function strokeDocument(grain: Record<string, unknown>): Y.Doc {
  const doc = new Y.Doc(), stroke = new Y.Map<unknown>();
  doc.getMap("strokes").set("tile", stroke);
  for (const [key, value] of Object.entries({
    id: "tile", pageId: "page", layerId: "page-root", status: "finalized", deleted: false,
    payloadVersion: 3, type: "draw", kind: "freehand", mode: "pen", brush: "dry-media", stroke: "#123456", strokeWidth: 12,
    brushDynamics: { grain: { space: "canvas-fixed", amount: 0.6, scale: 8, contrast: 0.35, seed: 1, ...grain } },
  })) stroke.set(key, value);
  for (const [key, values] of Object.entries({
    points: [1, 2, 10, 20], pressures: [0.3, 0.8], tiltXs: [10, 12], tiltYs: [-5, -8], twists: [30, 60],
    speeds: [0, 1.5], tangentialPressures: [-0.2, 0.3],
  })) stroke.set(key, Y.Array.from(values));
  const order = new Y.Map<unknown>();
  for (const [key, value] of Object.entries({ strokeId: "tile", pageId: "page", layerId: "page-root", active: true })) order.set(key, value);
  doc.getArray<Y.Map<unknown>>("stroke-order").push([order]);
  return doc;
}

describe("질감 타일을 든 획 · 서버 입장", () => {
  it.each([
    ["내장 질감 이름", { tile: { kind: "builtin", id: "pattern:canvas-weave" } }],
    ["그림(256칸)", { tile: { kind: "picture", width: 256, height: 256, data: "A".repeat(6_144) } }],
  ])("%s: 저장된 파일을 찾지 않고 받는다", (_name, grain) => {
    const doc = strokeDocument(grain);
    try {
      expect(hasValidStudioCrdtRootSchema(doc)).toBe(true);
      expect(JSON.stringify(snapshotStudioCrdtR8GrainReferences(doc))).not.toContain("assetId");
    } finally {
      doc.destroy();
    }
  });
});
