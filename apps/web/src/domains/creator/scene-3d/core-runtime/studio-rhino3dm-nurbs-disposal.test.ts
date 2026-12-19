import { describe, expect, it, vi } from "vitest";

import {
  createStudioRhino3dmNurbsFixture,
  evaluateStudioNurbsCurve,
  evaluateStudioNurbsSurfaceSphere,
  evaluateStudioNurbsSurfaceSuite,
  evaluateStudioRationalNurbsCircle,
  loadStudioRhino3dm,
  observeStudioRhino3dmDisposalsForTests,
  parseStudioRhino3dmOpenNurbs,
} from "../../studio-rhino3dm-nurbs";

function isDeletedEmbindHandle(object: object): boolean {
  // File3dmObject shadows this with a ModelComponent status getter in Rhino 9.
  let proto: object | null = object;
  while (proto) {
    const method = Object.getOwnPropertyDescriptor(proto, "isDeleted")?.value;
    if (typeof method === "function") return method.call(object) === true;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return false;
}

describe("Studio rhino3dm deterministic disposal", () => {
  it("runs real Embind destructors for operation, document, table, and geometry wrappers", async () => {
    const disposedKinds: string[] = [];
    const deleteSpy = vi.fn((object: object, constructorName: string) => {
      expect(isDeletedEmbindHandle(object)).toBe(true);
      disposedKinds.push(constructorName);
    });
    const stopObserving = observeStudioRhino3dmDisposalsForTests(deleteSpy);

    try {
      const curve = await evaluateStudioNurbsCurve(
        [
          [0, 0, 0],
          [1, 1, 0],
          [2, 0, 0],
          [3, 1, 0],
        ],
        12,
        3,
      );
      const circle = await evaluateStudioRationalNurbsCircle(1, 16);
      const surface = await evaluateStudioNurbsSurfaceSphere(1, 8, 6);
      const suite = await evaluateStudioNurbsSurfaceSuite();
      const fixture = await createStudioRhino3dmNurbsFixture();
      const parsed = await parseStudioRhino3dmOpenNurbs(fixture);

      expect(curve.file3dmBytes).toBeGreaterThan(100);
      expect(circle.sampleCount).toBe(16);
      expect(surface.mesh.vertices.length).toBe(surface.vertexCount);
      expect(suite.totalFaces).toBeGreaterThan(20);
      expect(parsed.ok).toBe(true);
      expect(parsed.hasNurbsEval).toBe(true);
    } finally {
      stopObserving();
    }

    expect(deleteSpy.mock.calls.length).toBeGreaterThan(20);
    for (const expectedKind of [
      "File3dm",
      "File3dmLayerTable",
      "File3dmObject",
      "File3dmObjectTable",
      "File3dmObjectTableIter",
      "Layer",
      "Mesh",
      "MeshFaceList",
      "MeshVertexList",
      "NurbsCurve",
      "NurbsCurveKnotList",
      "NurbsSurface",
    ]) {
      expect(disposedKinds).toContain(expectedKind);
    }
  }, 120_000);

  it("releases already-owned wrappers if serializing the document throws", async () => {
    const rhino = await loadStudioRhino3dm();
    const brokenWrite = vi.spyOn(rhino.File3dm.prototype, "toByteArray").mockImplementation(() => {
      throw new Error("injected File3dm write failure");
    });
    const disposedKinds: string[] = [];
    const stopObserving = observeStudioRhino3dmDisposalsForTests((object, kind) => {
      expect(isDeletedEmbindHandle(object)).toBe(true);
      disposedKinds.push(kind);
    });

    try {
      await expect(evaluateStudioNurbsCurve(
        [[0, 0, 0], [1, 1, 0], [2, 0, 0]],
        8,
        2,
      )).rejects.toThrow("injected File3dm write failure");
    } finally {
      stopObserving();
      brokenWrite.mockRestore();
    }

    expect(disposedKinds).toEqual(["File3dmObjectTable", "File3dm", "NurbsCurveKnotList", "NurbsCurve"]);
  }, 120_000);
});
