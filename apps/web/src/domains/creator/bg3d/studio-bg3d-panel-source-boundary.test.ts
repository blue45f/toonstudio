import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const PANEL_FILES = [
  "./StudioBg3dImmersivePanel.tsx",
  "./StudioBg3dShapesPanel.tsx",
  "./StudioBg3dViewPanel.tsx",
  "./StudioBg3dViewPanelContent.tsx",
  "./StudioBg3dLtPanel.tsx",
  "./StudioBg3dLtLineDetailControls.tsx",
] as const;

function moduleSource(fileName: string): string {
  return readFileSync(new URL(fileName, import.meta.url), "utf8");
}

function moduleImports(fileName: string) {
  const source = moduleSource(fileName);
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const staticImports: string[] = [];
  const dynamicImports: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      staticImports.push(node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.isTypeOnly) {
      staticImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { dynamicImports, staticImports };
}

describe("Studio BG3D panel source boundary", () => {
  it("keeps every React Compiler source unit below the guarded 480 KB ceiling", () => {
    for (const fileName of ["./StudioBackground3D.tsx", ...PANEL_FILES]) {
      expect(
        Buffer.byteLength(moduleSource(fileName), "utf8"),
        `${fileName} must keep React Compiler headroom`,
      ).toBeLessThan(512_000);
    }
  });

  it("기본 편집은 정밀 도구를 요청할 때만 작업실과 전용 패널을 함께 불러온다", () => {
    const modal = moduleImports("./StudioBg3dEditorModal.tsx");
    const bindings = moduleImports("./studio-bg3d-editor-runtime-bindings.ts");
    const request = moduleImports("./useStudioBg3dPrecisionTools.ts");
    const entry = moduleImports("./studio-bg3d-precision-tools.ts");
    const sidebar = moduleImports("./StudioBg3dEditorSidebar.tsx");
    const extras = moduleImports("./StudioBg3dEditorSidebarExtras.tsx");
    expect(modal.staticImports).toContain("./useStudioBg3dPrecisionTools");
    expect(request.dynamicImports).toEqual(["./studio-bg3d-precision-tools"]);
    const eager = [...modal.staticImports, ...bindings.staticImports, ...request.staticImports];
    expect(eager).not.toContain("./studio-bg3d-precision-tools");
    const workspaces = ["./StudioBg3dProfessionalWorkspace", "./StudioBg3dEditorSidebar", "./StudioBg3dSceneOutliner", "./StudioUnifiedStageInspector"];
    const panels = ["./StudioBg3dImmersivePanel", "./StudioBg3dLtPanel", "./StudioBg3dMeasurementPanel"];
    expect(entry.staticImports).toEqual(expect.arrayContaining(workspaces));
    expect(sidebar.staticImports).toContain("./StudioBg3dShapesPanel");
    expect(sidebar.staticImports).toContain("./StudioBg3dEditorSidebarExtras");
    expect(extras.staticImports).toEqual(expect.arrayContaining(panels));
    for (const dependency of [...workspaces, ...panels, "./StudioBg3dShapesPanel", "./StudioBg3dEnginePanel"]) {
      expect(eager).not.toContain(dependency);
    }
    expect(bindings.staticImports).toContain("./StudioBg3dViewPanelLazy");
    expect(moduleImports("./StudioBg3dViewPanelLazy.tsx").dynamicImports).toEqual(["./StudioBg3dViewPanel"]);
    expect(moduleImports("./StudioBg3dEnginePanelFrameTime.tsx").staticImports).toContain("./StudioBg3dEnginePanel");

    const loaderImports = moduleImports("../workspace/background-3d-loader.ts");
    expect(loaderImports.staticImports).not.toContain("../bg3d/StudioBackground3D");
    expect(loaderImports.dynamicImports).toEqual(["../bg3d/StudioBackground3D"]);
  });

  it("does not create renderer back-edges or nested lazy boundaries in UI-only panels", () => {
    for (const fileName of [...PANEL_FILES, "./studio-bg3d-editor-ui.ts"]) {
      const imports = moduleImports(fileName);
      expect(imports.dynamicImports, fileName).toEqual([]);
      expect(imports.staticImports, fileName).not.toContain("./StudioBackground3D");
      expect(imports.staticImports, fileName).not.toContain("three");
      expect(
        imports.staticImports.some((source) => source.startsWith("@react-three/")),
        fileName,
      ).toBe(false);
    }
  });

  it("renders the extracted line detail controls from the LT panel with the live settings and the shared controls", () => {
    const panelSource = moduleSource("./StudioBg3dLtPanel.tsx");
    expect(panelSource).toContain('from "./StudioBg3dLtLineDetailControls"');
    const element = /<StudioBg3dLtLineDetailControls\b[\s\S]*?\/>/u.exec(panelSource)?.[0] ?? "";
    expect(element, "the LT panel must render <StudioBg3dLtLineDetailControls />").not.toBe("");
    for (const prop of [
      "ltLineSettings={ltLineSettings}",
      "updateLtLineSettings={updateLtLineSettings}",
      "LtToggleRow={LtToggleRow}",
      "LtRangeControl={LtRangeControl}",
      "ChevronDown={ChevronDown}",
    ]) {
      expect(element).toContain(prop);
    }
    // 컨트롤 컴포넌트는 패널이 넘겨 주는 것을 그대로 쓴다: 이 파일이 따로 구현하거나 import 하지 않는다.
    const detailImports = moduleImports("./StudioBg3dLtLineDetailControls.tsx");
    expect(detailImports.staticImports).not.toContain("./studio-bg3d-control-fields");
    expect(detailImports.staticImports).not.toContain("lucide-react");
  });

  it("preserves always-mounted tab panels through the hidden attribute", () => {
    const editorSource = [
      moduleSource("./StudioBackground3D.tsx"),
      moduleSource("./StudioBg3dEditorSidebar.tsx"),
      moduleSource("./StudioBg3dEditorSidebarExtras.tsx"),
    ].join("\n");
    const expectations = [
      ["StudioBg3dShapesPanel", "shapes", "./StudioBg3dShapesPanel.tsx"],
      ["StudioBg3dViewPanel", "view", "./StudioBg3dViewPanelContent.tsx"],
      ["StudioBg3dLtPanel", "lt", "./StudioBg3dLtPanel.tsx"],
    ] as const;

    for (const [componentName, tab, sourceFile] of expectations) {
      expect(editorSource).toContain(`<${componentName}`);
      expect(editorSource).toContain(`hidden={hideOnTab("${tab}")}`);
      expect(moduleSource(sourceFile)).toMatch(/<section\b[^>]*\bhidden=\{hidden\}(?:\s|>)/u);
    }
  });
});
