import { describe, expect, it } from "vitest";

import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import {
  minimumStudioProjectFileVersion,
  resolveStudioProjectFileVersion,
} from "./studio-project-reader-version";

describe("studio-project-reader-version material stroke detection", () => {
  const materialElement = {
    id: "material-draw-1",
    type: "draw",
    points: [10, 10, 40, 40],
    brushEnginePrograms: {
      version: 1,
      material: { version: 1, seed: 7, slots: { pigment: "sumi-ink" } },
    },
  };

  it("bumps minimum file version from 2 to 3 when pages or master contain brushEnginePrograms.material", () => {
    expect(minimumStudioProjectFileVersion([{ elements: [materialElement] }], null)).toBe(3);
    expect(minimumStudioProjectFileVersion([{ elements: [] }], { elements: [materialElement] })).toBe(3);
    expect(resolveStudioProjectFileVersion([{ elements: [materialElement] }], null, 2)).toBe(3);

    // Non-material oil/legacy draw strokes without tapered spacing stay at v2.
    expect(
      minimumStudioProjectFileVersion(
        [{ elements: [{ type: "draw", brushEnginePrograms: { version: 1, oil: { impastoRelief: true } } }] }],
        null,
      ),
    ).toBe(2);

    // Roundtrip through serializeStudioProjectFile / serializeStudioAutosave never writes version 2.
    const rawProject = {
      version: 2 as const,
      title: "Material brush project",
      pagesList: [{ id: "p1", elements: [materialElement], bg: "#ffffff", bgGrad: null, canvasH: 900 }],
    };
    const serializedProject = JSON.parse(serializeStudioProjectFile(rawProject));
    expect(serializedProject.version).toBe(3);
    expect(parseStudioProjectFile(serializedProject).version).toBe(3);

    const autosaveRaw = serializeStudioAutosave({ ...rawProject, savedAt: "2026-11-05T00:00:00.000Z" });
    expect(JSON.parse(autosaveRaw)).toMatchObject({ kind: "studio-taper-spacing-autosave", version: 3 });
    expect(parseStudioAutosave(autosaveRaw)?.version).toBe(3);
  });
});
