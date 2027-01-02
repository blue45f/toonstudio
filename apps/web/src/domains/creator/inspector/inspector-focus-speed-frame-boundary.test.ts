import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

interface ModuleEdges {
  readonly allImports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly file: ts.SourceFile;
  readonly source: string;
  readonly valueImports: readonly string[];
}

function moduleEdges(relativePath: string): ModuleEdges {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const allImports: string[] = [];
  const dynamicImports: string[] = [];
  const valueImports: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      allImports.push(specifier);
      const clause = node.importClause;
      const namedBindings = clause?.namedBindings;
      const hasRuntimeValue = !clause || (
        !clause.isTypeOnly
        && (
          Boolean(clause.name)
          || Boolean(namedBindings && ts.isNamespaceImport(namedBindings))
          || Boolean(
            namedBindings
            && ts.isNamedImports(namedBindings)
            && namedBindings.elements.some((element) => !element.isTypeOnly)
          )
        )
      );
      if (hasRuntimeValue) valueImports.push(specifier);
    }
    if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return { allImports, dynamicImports, file, source, valueImports };
}

function descendants<T extends ts.Node>(root: ts.Node, matches: (node: ts.Node) => node is T): T[] {
  const result: T[] = [];
  function visit(node: ts.Node): void {
    if (matches(node)) result.push(node);
    ts.forEachChild(node, visit);
  }
  visit(root);
  return result;
}

describe("Studio inspector focus, speed, and frame boundary", () => {
  it("keeps StudioInspectorAside as the static owner of one controlled leaf", () => {
    const inspector = moduleEdges("../StudioInspectorSelectionSection.tsx");
    const leaf = moduleEdges("../StudioInspectorFocusSpeedFrameControls.tsx");

    expect(
      inspector.valueImports.filter(
        (specifier) => specifier === "./StudioInspectorFocusSpeedFrameControls"
      )
    ).toEqual(["./StudioInspectorFocusSpeedFrameControls"]);
    expect(inspector.dynamicImports).not.toContain("./StudioInspectorFocusSpeedFrameControls");
    expect(leaf.allImports).not.toContain("./StudioInspectorAside");
    expect(leaf.allImports).not.toContain("./StudioPage");
    expect(inspector.source).toContain("<StudioInspectorFocusSpeedFrameControls");
  });

  it("leaves selection, document locks, panel state, history, CRDT, and saving outside the leaf", () => {
    const inspector = moduleEdges("../StudioInspectorSelectionSection.tsx").source;
    const leaf = moduleEdges("../StudioInspectorFocusSpeedFrameControls.tsx");
    const forbiddenDependency =
      /(?:StudioPage|StudioInspectorAside|collaborat|(?:^|[-/])crdt(?:[-/]|$)|history|stores?\/|save)/iu;

    for (const controlled of [leaf, moduleEdges("../comic/StudioComicEffectDrawer.tsx")]) {
      for (const specifier of [...controlled.allImports, ...controlled.dynamicImports]) {
        expect(specifier).not.toMatch(forbiddenDependency);
      }
      expect(controlled.source).not.toContain("patchEl(");
      expect(controlled.source).not.toContain("collaborationDocumentLocked");
      expect(controlled.source).not.toContain("setPanelSplitActive");
      expect(controlled.source).not.toContain("setSharedDocumentNotice");
      expect(controlled.source).not.toContain("disarmAllPixelTools");
    }
    expect(inspector).toContain("onPatch={(patch) => patchEl(selected.id, patch)}");
    expect(inspector).toContain("if (collaborationDocumentLocked) return;");
    expect(inspector).toContain("setSharedDocumentNotice(null);");
    expect(inspector).toContain(
      "executeStudioInspectorArmedToggle(panelSplitActive, {",
    );
    expect(inspector).toContain("setActive: setPanelSplitActive");
  });

  it("만화 효과 V2는 선택한 요소의 지연 표시와 상위 변경 콜백만 사용한다", () => {
    const leaf = moduleEdges("../StudioInspectorFocusSpeedFrameControls.tsx");
    const drawerPath = "./comic/StudioComicEffectDrawer";

    expect(leaf.dynamicImports).toEqual([drawerPath]);
    expect(leaf.valueImports).not.toContain(drawerPath);
    expect(leaf.source).toMatch(/const StudioComicEffectV2Drawer = lazyRetry\(\s*\(\) =>\s*import\("\.\/comic\/StudioComicEffectDrawer"\)/u);

    const mounts = descendants(leaf.file, ts.isBinaryExpression).flatMap((node) => {
      if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
        || !ts.isBinaryExpression(node.left)
        || node.left.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
        || node.left.left.getText(leaf.file) !== "selected.type"
        || !ts.isStringLiteral(node.left.right)) return [];
      const selectedType = node.left.right.text;
      return descendants(node.right, ts.isJsxSelfClosingElement)
        .filter((element) => element.tagName.getText(leaf.file) === "StudioComicEffectV2Drawer")
        .map((element) => ({
          selectedType,
          props: Object.fromEntries(element.attributes.properties.flatMap((attribute) => {
            if (!ts.isJsxAttribute(attribute)
              || !attribute.initializer
              || !ts.isJsxExpression(attribute.initializer)
              || !attribute.initializer.expression
              || !ts.isIdentifier(attribute.initializer.expression)) return [];
            return [[attribute.name.getText(leaf.file), attribute.initializer.expression.text] as const];
          })),
        }));
    });
    const sharedProps = {
      selected: "selected",
      panelGutter: "panelGutter",
      panelSplitRatio: "panelSplitRatio",
      onPatch: "onPatch",
    };
    expect(mounts).toEqual([
      { selectedType: "focusLines", props: sharedProps },
      { selectedType: "speedLines", props: sharedProps },
      { selectedType: "frame", props: { ...sharedProps, onCommitKnifeSplit: "onCommitKnifeSplit" } },
    ]);
    expect(descendants(leaf.file, ts.isJsxSelfClosingElement)
      .filter((element) => element.tagName.getText(leaf.file) === "StudioComicEffectV2Drawer"))
      .toHaveLength(mounts.length);
  });

  it("retains optional continuity and panel split loading in the neutral registry", () => {
    const leaf = moduleEdges("../StudioInspectorFocusSpeedFrameControls.tsx");
    const registry = moduleEdges("../studio-page-lazy-ui.ts");

    expect(leaf.valueImports).toContain("./studio-page-lazy-ui");
    expect(leaf.valueImports).not.toContain("./planning/StudioContinuityMetadataEditor");
    expect(leaf.valueImports).not.toContain("./canvas/StudioPanelSplitTool");
    expect(
      registry.dynamicImports.filter(
        (specifier) => specifier === "./planning/StudioContinuityMetadataEditor"
      )
    ).toEqual(["./planning/StudioContinuityMetadataEditor"]);
    expect(
      registry.dynamicImports.filter((specifier) => specifier === "./canvas/StudioPanelSplitTool")
    ).toEqual(["./canvas/StudioPanelSplitTool"]);
  });

  it("keeps leaf render paths compatible with the React Compiler", () => {
    const leaf = moduleEdges("../StudioInspectorFocusSpeedFrameControls.tsx").source;

    expect(leaf).not.toContain('"use no memo"');
    expect(leaf).not.toMatch(/\b(?:memo|useCallback|useMemo)\s*\(/u);
    expect(leaf).toContain("export function StudioInspectorFocusSpeedFrameControls(");
  });
});
