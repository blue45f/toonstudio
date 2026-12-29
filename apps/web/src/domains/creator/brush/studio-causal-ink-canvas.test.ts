import { describe, expect, it } from "vitest";

import { fillStudioCausalInkDabs, type StudioCausalInkFillContext } from "../workspace/causal-ink-canvas";

import type { StudioStrokePaintModel } from "./studio-stroke-paint-model";
import type { StudioCausalInkDab } from "../workspace/causal-ink";

class RecordingFillContext implements StudioCausalInkFillContext {
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  readonly operations: string[] = [];

  beginPath(): void {
    this.operations.push("begin");
  }

  moveTo(x: number, y: number): void {
    this.operations.push(`move:${x},${y}`);
  }

  arc(x: number, y: number, radius: number): void {
    this.operations.push(`arc:${x},${y},${radius}`);
  }

  fill(): void {
    this.operations.push("fill");
  }
}

const DABS: readonly StudioCausalInkDab[] = [
  { x: 10, y: 20, radius: 8, pressure: 1 },
  { x: 13, y: 20, radius: 8, pressure: 1 },
];

class RecordingNibFillContext extends RecordingFillContext {
  lineTo(x: number, y: number): void {
    this.operations.push(`line:${x.toFixed(3)},${y.toFixed(3)}`);
  }

  closePath(): void {
    this.operations.push("close");
  }

  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
  ): void {
    this.operations.push(`ellipse:${x},${y},${radiusX},${radiusY.toFixed(3)},${rotation.toFixed(4)}`);
  }
}

class EllipseOnlyFillContext extends RecordingFillContext {
  ellipse(x: number, y: number, radiusX: number, radiusY: number, rotation: number): void {
    this.operations.push(`ellipse:${x},${y},${radiusX},${radiusY.toFixed(3)},${rotation.toFixed(4)}`);
  }
}

function signedArea2D(points: readonly (readonly [number, number])[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[(i + 1) % points.length]!;
    area += x0 * y1 - x1 * y0;
  }
  return area * 0.5;
}

describe("causal ink Canvas fill batching", () => {
  it("keeps omitted legacy strokes on one source-over fill per dab", () => {
    const context = new RecordingFillContext();
    fillStudioCausalInkDabs(context, DABS, "#123456");

    expect(context.fillStyle).toBe("#123456");
    expect(context.operations).toEqual([
      "begin", "arc:10,20,8", "fill",
      "begin", "arc:13,20,8", "fill",
    ]);
  });

  it("fills a layered-flow-v1 stroke union once and separates every circle subpath", () => {
    const context = new RecordingFillContext();
    fillStudioCausalInkDabs(context, DABS, "#abcdef", "layered-flow-v1");

    expect(context.fillStyle).toBe("#abcdef");
    expect(context.operations).toEqual([
      "begin",
      "move:18,20", "arc:10,20,8",
      "move:21,20", "arc:13,20,8",
      "fill",
    ]);
  });

  it("starts rotated marker ellipses at their exact 0-angle point and bridges consecutive dabs with a positive-winding tangent quad", () => {
    const nib = { aspect: 0.58, angleRad: (-35 * Math.PI) / 180 };
    const dabs: readonly StudioCausalInkDab[] = [
      { x: 10, y: 20, radius: 10, pressure: 1 },
      { x: 24, y: 24, radius: 8, pressure: 0.8 },
    ];
    for (const paintModel of ["layered-flow-v1", undefined] as const) {
      const context = new RecordingNibFillContext();
      fillStudioCausalInkDabs(context, dabs, "#1f4435", paintModel, nib);

      const expectedStartX = 10 + 10 * Math.cos(nib.angleRad);
      const expectedStartY = 20 + 10 * Math.sin(nib.angleRad);
      expect(context.operations[0]).toBe("begin");
      expect(context.operations[1]).toBe(`move:${expectedStartX},${expectedStartY}`);
      expect(context.operations.filter((op) => op === "fill")).toHaveLength(1);
      expect(context.operations.filter((op) => op === "close")).toHaveLength(1);

      const quadStartIdx = context.operations.indexOf("close") - 4;
      const quadOps = context.operations.slice(quadStartIdx, quadStartIdx + 4);
      const quadPoints = quadOps.map((op) => {
        const [, coords] = op.split(":");
        const [x, y] = coords!.split(",").map(Number);
        return [x!, y!] as const;
      });
      // Positive winding matches Canvas2D ellipse(0..2pi) so nonzero union never cancels on overlaps.
      expect(signedArea2D(quadPoints)).toBeGreaterThan(0);
    }
  });

  it("keeps rotated moveTo safe on ellipse-only contexts and skips quads for single or contained dabs", () => {
    const nib = { aspect: 0.6, angleRad: (-35 * Math.PI) / 180 };
    const ellipseOnly = new EllipseOnlyFillContext();
    fillStudioCausalInkDabs(ellipseOnly, DABS, "#1f4435", "layered-flow-v1", nib);
    expect(ellipseOnly.operations[1]).toBe(
      `move:${10 + 8 * Math.cos(nib.angleRad)},${20 + 8 * Math.sin(nib.angleRad)}`,
    );
    expect(ellipseOnly.operations.filter((op) => op === "fill")).toHaveLength(1);

    const contained = new RecordingNibFillContext();
    fillStudioCausalInkDabs(
      contained,
      [
        { x: 10, y: 20, radius: 12, pressure: 1 },
        { x: 11, y: 20, radius: 4, pressure: 0.4 },
      ],
      "#1f4435",
      undefined,
      nib,
    );
    expect(contained.operations.filter((op) => op === "close")).toHaveLength(0);

    const invalidNib = new RecordingNibFillContext();
    fillStudioCausalInkDabs(invalidNib, DABS, "#111111", undefined, { aspect: 0, angleRad: 0 });
    expect(invalidNib.operations.filter((op) => op.startsWith("arc:"))).toHaveLength(2);
  });

  it("fails closed to frozen legacy semantics for an unknown future paint model", () => {
    const context = new RecordingFillContext();
    fillStudioCausalInkDabs(
      context,
      DABS,
      "#111111",
      "layered-flow-v2" as StudioStrokePaintModel,
    );

    expect(context.operations.filter((operation) => operation === "fill")).toHaveLength(2);
    expect(context.operations.some((operation) => operation.startsWith("move:"))).toBe(false);
  });

  it("does not mutate the context for an empty plan", () => {
    const context = new RecordingFillContext();
    fillStudioCausalInkDabs(context, [], "#ffffff", "layered-flow-v1");
    expect(context.fillStyle).toBe("");
    expect(context.operations).toEqual([]);
  });
});
