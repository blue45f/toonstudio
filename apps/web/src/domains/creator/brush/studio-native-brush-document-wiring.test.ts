import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

function source(file: string) { return readFileSync(new URL(file, import.meta.url), "utf8"); }

describe("native document product wiring", () => {
  it("captures a mutation ticket and reads the current history frontier before a single normal commit", () => {
    const host = readStudioCuttoonEditorHostSource();
    expect(host).toContain("prepareNativeBrushDocumentConversion: createNativeBrushDocumentEditorPreparer({");
    const bridge = source("./studio-native-brush-editor-bridge.ts");
    expect(bridge.indexOf("ports.captureStudioMutationTicket()")).toBeGreaterThan(bridge.indexOf("return (target, prepare) =>"));
    for (const token of ["captureStudioMutationTicket()", "canApplyStudioMutation(ticket)", "pagesHistoryRef.current",
      "pagesHiRef.current", "currentPageIdRef.current", "documentSaveInFlightRef.current",
      "collaborationAccessRef.current.locked", "activeSurfaceReviewLockedRef.current", "pendingStrokeCommitsRef.current", "ports.commit(elements)"]) {
      expect(bridge).toContain(token);
    }
    const adapter = source("./studio-native-brush-editor-commit.ts");
    for (const token of ["prepareStudioNativeBrushDocumentCommit", "ports.canApply(ticket)",
      "ports.history.current", "ports.index.current", "ports.pageId.current", "ports.saving.current",
      "ports.collaboration.current.locked", "ports.surfaceLocked.current", "ports.pending.current"]) {
      expect(adapter).toContain(token);
    }
  });
  it("reaches the document conversion from both drawing and selected-freehand inspectors", () => {
    expect(source("../StudioInspectorDrawingSection.tsx")).toContain("onPrepare={prepareNativeBrushDocumentConversion}");
    expect(source("../StudioInspectorSelectionSection.tsx")).toContain("prepareNativeBrushDocumentConversion={prepareNativeBrushDocumentConversion}");
    expect(source("../StudioInspectorShapeSection.tsx")).toContain("onNativePrepare={prepareNativeBrushDocumentConversion}");
    expect(source("../inspector/StudioInspectorFreehandPathControls.tsx")).toContain("onPrepare={onNativePrepare}");
    expect(source("./StudioNativeBrushDocumentInspectorMount.tsx")).toMatch(/lazyRetry\(\s*\(\) => import\("\.\/StudioNativeBrushDocumentInspector"\)/u);
  });
  it("keeps native rendering and final PNG encode in the selected Dedicated Worker", () => {
    const worker = source("./studio-native-brush-probe.worker.ts");
    expect(worker).toContain('request.type === "render-document"');
    expect(worker).toContain("encodeNativeBrushDocumentFrame(frame, surface, request.clipEdges)");
    expect(worker).toContain('reply.type === "document" ? [reply.png]');
    expect(source("./studio-native-brush-document-product.ts")).toContain('client.request({ type: "render-document"');
    expect(source("./studio-native-brush-document-product.ts")).not.toContain('getContext("2d")');
  });
});
