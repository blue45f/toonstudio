import { expect, it } from "vitest";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { asStudioCrdtDocumentHost } from "../live/studio-crdt-document-host";
import type { PageState } from "../project/page-state";
import { canRehydrateStudioServerRevision } from "./server-revision-rehydrate";

const pages: PageState[] = [{ id: "page", elements: [], bg: "#fff", bgGrad: null, canvasH: 720 }];
const runtime = {};

it("allows raw server rehydration without a live document", () => {
  expect(canRehydrateStudioServerRevision(pages, null, null)).toBe(true);
  expect(canRehydrateStudioServerRevision(pages, null, runtime)).toBe(false);
});

it("does not mistake browser-initialized empty raster maps for retained raster data", () => {
  const document = new StudioCrdtDocument();
  try {
    const before = document.encodeStateAsUpdate();
    expect(canRehydrateStudioServerRevision(pages, document, runtime)).toBe(true);
    expect(document.encodeStateAsUpdate()).toEqual(before);
    // An unacknowledged local raster entry has no historical proof. The
    // guard rejects its actual persisted root before trying scene materialization.
    asStudioCrdtDocumentHost(document).rasterSurfaces.set("local", "{}");
    const raster = document.encodeStateAsUpdate();
    expect(canRehydrateStudioServerRevision(pages, document, runtime)).toBe(false);
    expect(document.encodeStateAsUpdate()).toEqual(raster);
  } finally {
    document.destroy();
  }
});

it("requires the live runtime and refuses pending offline changes", () => {
  const document = new StudioCrdtDocument();
  try {
    const before = document.encodeStateAsUpdate();
    expect(canRehydrateStudioServerRevision(pages, document, null)).toBe(false);
    const pending = { offlineBranch: { status: { pendingOperations: 1 } } };
    expect(canRehydrateStudioServerRevision(pages, document, pending)).toBe(false);
    expect(document.encodeStateAsUpdate()).toEqual(before);
  } finally {
    document.destroy();
  }
});
