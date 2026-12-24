import { describe, expect, it } from "vitest";

import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import {
  assertStudioAutosaveReaderSupported,
  parseStudioAutosave,
  serializeStudioAutosave,
  serializeStudioAutosaveBackup,
  StudioAutosaveUnsupportedVersionError,
  type StudioAutosavePayload,
} from "../studio-autosave";

const V4_PIPELINE = "causal-deposit-v4-taper-spacing";
const stroke = (pipeline: string) => ({
  id: "persisted-pencil", type: "draw", brush: "dry-media", points: [10, 20, 30, 40],
  brushDynamics: { version: 1, depositPipeline: pipeline, seed: 123, spacingRatio: 0.2048 },
});
const page = (elements: unknown[]) => ({ id: "page-1", elements, bg: "#fff", bgGrad: null, canvasH: 900 });
const project = (elements: unknown[]) => ({ version: 2 as const, title: "Saved pencil", pagesList: [page(elements)] });

describe("project file reader version for tapered station spacing", () => {
  it("stores tapered strokes in the V3 private autosave and public backup formats", () => {
    const element = stroke(V4_PIPELINE);
    const source: StudioAutosavePayload = { ...project([element]), savedAt: "2026-09-08T00:00:00.000Z" };
    const saved = serializeStudioAutosave(source);
    expect(JSON.parse(saved).version).toBe(3);
    expect(JSON.parse(saved).pagesList).toBeUndefined();
    const recovered = parseStudioAutosave(saved);
    expect(recovered?.version).toBe(3);
    expect(recovered?.pagesList[0].elements).toEqual([element]);
    const backup = JSON.parse(serializeStudioAutosaveBackup(source));
    expect(backup.version).toBe(3);
    expect(parseStudioProjectFile(backup).pagesList[0].elements).toEqual([element]);
  });
  it("exports a new V4 stroke with its V3 file envelope without changing the stored stroke", () => {
    const element = stroke(V4_PIPELINE);
    const source = project([element]);
    const sourceBytes = JSON.stringify(source);
    const saved = JSON.parse(serializeStudioProjectFile(source));
    expect(saved.version).toBe(3);
    expect(saved.pagesList[0].elements[0]).toEqual(element);
    expect(JSON.stringify(source)).toBe(sourceBytes);
    expect(parseStudioProjectFile(saved).pagesList[0].elements[0]).toEqual(element);
  });

  it("checks every page and the document master when selecting the minimum reader", () => {
    const element = stroke(V4_PIPELINE);
    const laterPage = { ...page([element]), id: "page-2" };
    expect(JSON.parse(serializeStudioProjectFile({
      ...project([]), pagesList: [page([]), laterPage],
    })).version).toBe(3);
    const withMaster = { ...project([]), master: { elements: [element], enabled: true } };
    const saved = JSON.parse(serializeStudioProjectFile(withMaster));
    expect(saved.version).toBe(3);
    expect(saved.master).toEqual(withMaster.master);
  });

  it.each(["causal-deposit-v2", "causal-deposit-v3-segmented"])(
    "keeps the V2 file envelope and exact stored %s stroke on roundtrip",
    (pipeline) => {
      const element = stroke(pipeline);
      const saved = serializeStudioProjectFile(project([element]));
      const parsed = parseStudioProjectFile(JSON.parse(saved));
      expect(parsed.version).toBe(2);
      expect(JSON.stringify(parsed.pagesList[0].elements[0])).toBe(JSON.stringify(element));
      expect(serializeStudioProjectFile(parsed)).toBe(saved);
    },
  );

  it("does not upgrade an empty document, an ordinary shape or a snapshot-less historical stroke", () => {
    const historicalStroke = { id: "legacy", type: "draw", brush: "dry-media", points: [1, 2, 3, 4] };
    const shape = { id: "shape", type: "rect", note: V4_PIPELINE };
    expect(JSON.parse(serializeStudioProjectFile(project([]))).version).toBe(2);
    expect(JSON.parse(serializeStudioProjectFile(project([historicalStroke, shape]))).version).toBe(2);
  });

  it("retains an explicit supported V3 version even without tapered strokes", () => {
    expect(parseStudioProjectFile({ ...project([]), version: 3 }).version).toBe(3);
  });

  it("writes and reopens V7 when the document uses a per-page canvas width", () => {
    const currentPage = { ...page([stroke(V4_PIPELINE)]), canvasW: 1080 };
    const source: StudioAutosavePayload = {
      ...project([]),
      pagesList: [currentPage],
      savedAt: "2026-09-08T00:00:00.000Z",
    };
    const expected = { version: 7, pagesList: [currentPage] };
    const saved = JSON.parse(serializeStudioProjectFile(source));
    expect(saved).toMatchObject(expected);
    expect(parseStudioProjectFile(saved)).toMatchObject(expected);

    const autosave = serializeStudioAutosave(source);
    const envelope = JSON.parse(autosave);
    expect(envelope).toMatchObject({
      kind: "studio-authoring-geometry-autosave",
      version: 7,
      payload: expected,
    });
    expect(envelope).not.toHaveProperty("pagesList");
    expect(parseStudioAutosave(autosave)).toMatchObject(expected);

    const backup = JSON.parse(serializeStudioAutosaveBackup(source));
    expect(backup).toMatchObject(expected);
    expect(parseStudioProjectFile(backup)).toMatchObject(expected);
  });

  it("rejects V9 project files and autosaves without recovering them as older documents", () => {
    const future = { ...project([stroke(V4_PIPELINE)]), version: 9 };
    expect(() => parseStudioProjectFile(future)).toThrow(/프로젝트/);
    expect(() => serializeStudioProjectFile(future)).toThrow(/프로젝트/);

    const current = { ...future, version: 7 };
    for (const candidate of [
      future,
      { kind: "studio-authoring-geometry-autosave", version: 8, payload: current },
      { kind: "studio-authoring-geometry-autosave", version: 7, payload: future },
    ]) {
      const raw = JSON.stringify(candidate);
      expect(parseStudioAutosave(raw)).toBeNull();
      expect(() => assertStudioAutosaveReaderSupported(raw)).toThrow(StudioAutosaveUnsupportedVersionError);
    }
  });
});
