import { isStudioFrameClipHidden } from "@toonstudio/studio-project-model/frame-clip";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { assertStudioDraftExportScope, studioExportedPage } from "./studio-draft-export";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";

// Execute the product's small Host orchestration directly, without mounting the entire GPU editor.
// The AST extraction keeps the actual awaits/finally and metadata selection under test.
const source = ts.createSourceFile("Host.tsx", readStudioCuttoonEditorHostSource(), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let declaration: ts.FunctionDeclaration | undefined;
function find(node: ts.Node): void {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "exportCurrentPageToPsd") declaration = node;
  else ts.forEachChild(node, find);
}
find(source);
if (!declaration) throw new Error("Missing product PSD orchestration");
const executable = ts.transpileModule(declaration.getText(source), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("product PSD capture lifetime and canonical metadata", () => {
  it.each(["resolve", "reject"] as const)("holds capture mode through every layer until the PSD operation %ss", async (result) => {
    const activePage: PageState = { id: "A", elements: [], canvasW: 720, canvasH: 1080, bg: "#ffffff", bgGrad: null };
    const accepted: El = { id: "accepted", type: "draw", mode: "pen", kind: "freehand", brush: "pencil", points: [10, 10, 20, 30], stroke: "#ff00ff", strokeWidth: 8, frameClipId: "panel" };
    const panel: El = { id: "panel", type: "frame", x: 0, y: 0, width: 100, height: 100 };
    const hiddenPanel: El = { ...panel, id: "hidden-panel", hidden: true };
    const capturedPage: PageState = {
      ...activePage, canvasW: 1080, canvasH: 1440, bg: "#123456",
      elements: [panel, accepted, hiddenPanel, { ...accepted, id: "in-hidden-panel", frameClipId: "hidden-panel" }],
    };
    const layerWork = deferred<unknown>();
    const started = deferred<void>();
    const exportPagePsd = vi.fn(() => { started.resolve(); return layerWork.promise; });
    const context = {
      ensureSharedDocumentAvailableForExport: () => true,
      activePage, masterEditMode: true,
      setSelectedId: vi.fn(), setMasterEditMode: vi.fn(),
      preserveStudioViewBeforeCapture: vi.fn(), hideStrokeGuide: vi.fn(), setIsExporting: vi.fn(),
      loadStudioPsdExportModule: async () => ({ exportPagePsd }),
      captureReadyStageForPage: async (_page: PageState, onReady: (page: PageState) => void) => {
        onReady(capturedPage); return "ready-stage";
      },
      EMPTY_LAYER_GROUPS: [], isEffectivelyHidden: (element: { readonly hidden?: boolean }) => element.hidden === true, isStudioFrameClipHidden,
      studioPageCanvasWidth, studioExportedPage, assertStudioDraftExportScope, effScale: 1, exportScale: 2,
    };
    const run = new Function(...Object.keys(context), `${executable}; return exportCurrentPageToPsd;`)(
      ...Object.values(context),
    ) as () => Promise<unknown>;
    const operation = run();
    // 내보내기 모듈을 호출하기 전에 실패하면 30초 타임아웃 대신 실제 오류를 보고한다.
    await Promise.race([started.promise, operation]);

    expect(context.setIsExporting.mock.calls).toEqual([[true]]);
    expect(context.setMasterEditMode.mock.calls).toEqual([[false]]);
    expect(exportPagePsd).toHaveBeenCalledWith("ready-stage", [panel, accepted], 1080, 1440, 1, {
      scale: 2, background: { color: "#123456", gradient: null },
      groups: [], clipPanels: [panel, hiddenPanel], pageGrade: undefined,
    });

    if (result === "resolve") {
      layerWork.resolve("complete-psd");
      await expect(operation).resolves.toBe("complete-psd");
    } else {
      const assertion = expect(operation).rejects.toThrow("layer failed");
      layerWork.reject(new Error("layer failed"));
      await assertion;
    }
    expect(context.setIsExporting.mock.calls).toEqual([[true], [false]]);
    expect(context.setMasterEditMode.mock.calls).toEqual([[false], [true]]);
  });
});
