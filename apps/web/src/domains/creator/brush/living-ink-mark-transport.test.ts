import { describe, expect, it } from "vitest";

import { SabByteRingBuffer } from "@/shared/runtime/zero-copy-transport-buffers";
import { packLivingInkMarks, unpackLivingInkMarks } from "./living-ink-mark-transport";

describe("Living Ink 마크 전송", () => {
  const water = { x: 0.3, y: Math.PI, radius: 2.1, pressure: 0.44, speed: 1 / 7, waterMass: 0.98 };
  const ink = { ...water, pigmentMass: 0.4, color: [0.1, 0.21, 0.333, 1] as const };
  const operation = { version: 1, kind: "ink", tool: "brush", sequence: 1, selection: null, marks: [ink, ink] } as const;
  it.each([false, true])("격리=%s: 저널 마크는 공유 구간 재사용 후에도 배정밀도를 보존한다", (isolated) => {
    const ring = isolated ? new SabByteRingBuffer(1024) : null;
    const packet = packLivingInkMarks(operation, ring);
    if (!packet) throw new Error("missing-packet");
    const transfer = packet.binaryBytes.buffer instanceof ArrayBuffer ? [packet.binaryBytes.buffer] : [];
    const decoded = unpackLivingInkMarks(structuredClone(packet, { transfer }), true);
    ring?.release(ring.usedBytes());
    ring?.publish(new Uint8Array(1024));
    expect(decoded).toEqual(operation.marks);
    const next = packLivingInkMarks({ ...operation, kind: "water", tool: "water-brush", marks: [water] }, null);
    if (!next) throw new Error("missing-water");
    expect(unpackLivingInkMarks(next, false)).toEqual([water]);
    expect(() => unpackLivingInkMarks(next, true)).toThrow("invalid-ink-marks");
  });
});
