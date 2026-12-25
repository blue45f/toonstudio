import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { readStudioCuttoonEditorHostSource } from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";

interface ModuleShape {
  readonly allImports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly exportedDeclarations: ReadonlySet<string>;
  readonly file: ts.SourceFile;
  readonly source: string;
  readonly valueImports: readonly string[];
}

function declarationIsExported(node: ts.Node): boolean {
  return Boolean(
    ts.canHaveModifiers(node)
    && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  );
}

function moduleShape(relativePath: string): ModuleShape {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = fileUrl.pathname.endsWith("/StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorHostSource("host-relative")
    : readFileSync(fileUrl, "utf8");
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const allImports: string[] = [];
  const dynamicImports: string[] = [];
  const exportedDeclarations = new Set<string>();
  const valueImports: string[] = [];

  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      allImports.push(statement.moduleSpecifier.text);
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      const hasRuntimeValue = !clause || (
        !clause.isTypeOnly
        && (
          Boolean(clause.name)
          || Boolean(bindings && ts.isNamespaceImport(bindings))
          || Boolean(
            bindings
            && ts.isNamedImports(bindings)
            && bindings.elements.some((specifier) => !specifier.isTypeOnly),
          )
        )
      );
      if (hasRuntimeValue) valueImports.push(statement.moduleSpecifier.text);
    }
    if (
      (ts.isFunctionDeclaration(statement)
        || ts.isInterfaceDeclaration(statement)
        || ts.isTypeAliasDeclaration(statement))
      && statement.name
      && declarationIsExported(statement)
    ) {
      exportedDeclarations.add(statement.name.text);
    }
  }

  function visit(node: ts.Node): void {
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

  return { allImports, dynamicImports, exportedDeclarations, file, source, valueImports };
}

function findInterface(shape: ModuleShape, name: string): ts.InterfaceDeclaration {
  const declaration = shape.file.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === name,
  );
  if (!declaration) throw new Error(`Missing interface ${name}`);
  return declaration;
}

function propertyNames(members: ts.NodeArray<ts.TypeElement>): string[] {
  return members.flatMap((member) => {
    if (!ts.isPropertySignature(member) || !member.name) return [];
    return [member.name.getText()];
  });
}

function findJsx(shape: ModuleShape, name: string): ts.JsxSelfClosingElement {
  let match: ts.JsxSelfClosingElement | null = null;
  function visit(node: ts.Node): void {
    if (
      ts.isJsxSelfClosingElement(node)
      && ts.isIdentifier(node.tagName)
      && node.tagName.text === name
    ) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(shape.file);
  if (!match) throw new Error(`Missing ${name} JSX call site`);
  return match;
}

function jsxAttributes(node: ts.JsxSelfClosingElement): Map<string, string | null> {
  return new Map(node.attributes.properties.flatMap((property) => {
    if (!ts.isJsxAttribute(property)) return [];
    return [[property.name.getText(), property.initializer?.getText() ?? null] as const];
  }));
}

const INTERACTION_PROPS = [
  "draggable",
  "innerRef",
  "onSelect",
  "onEdit",
  "onPatch",
  "dragBoundFunc",
  "onInteractionBegin",
  "onInteractionEnd",
  "onCommitTransform",
] as const;

const PAGE_PROPS = ["key", "el", ...INTERACTION_PROPS] as const;

describe("Studio Konva lettering node boundary", () => {
  it("moves text, text-path, and sticker rendering out of StudioPage", () => {
    const viewport = moduleShape("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const nodes = moduleShape("../StudioKonvaTextNodes.tsx");

    expect(
      viewport.valueImports.filter((specifier) => specifier === "../StudioKonvaTextNodes"),
    ).toEqual(["../StudioKonvaTextNodes"]);
    expect(viewport.source.match(/<StudioKonvaTextNode\b/gu)).toHaveLength(1);
    expect(viewport.source.match(/<StudioKonvaStickerNode\b/gu)).toHaveLength(1);
    expect(viewport.source).not.toContain("<KTextPath");
    expect(viewport.source).not.toContain("textNodeProps<Partial<El>>");
    expect(viewport.source).not.toContain("buildTextPathData(");
    expect(viewport.source).not.toMatch(/el\.type === "text"\s*&&\s*el\.textPath/u);
    expect(nodes.exportedDeclarations).toEqual(new Set([
      "StudioTextTransformOptions",
      "StudioKonvaTextNodeProps",
      "StudioKonvaStickerNodeProps",
      "StudioKonvaTextNode",
      "StudioKonvaStickerNode",
    ]));
  });

  it("moves the complete bubble renderer behind one clipped Page call site", () => {
    const viewport = moduleShape("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const bubbleNode = moduleShape("../workspace/StudioKonvaBubbleNode.tsx");

    expect(
      viewport.valueImports.filter((specifier) => specifier === "../workspace/StudioKonvaBubbleNode"),
    ).toEqual(["../workspace/StudioKonvaBubbleNode"]);
    expect(viewport.source.match(/<StudioKonvaBubbleNode\b/gu)).toHaveLength(1);
    expect(viewport.source).not.toContain("const avgSize = (el.width + el.height) / 2;");
    expect(viewport.source).not.toContain("const tailHandle =");
    expect(viewport.source).not.toContain("bubblePathData(el.width");
    expect(viewport.source).not.toContain("fitBubbleFontSize(");
    expect(bubbleNode.exportedDeclarations).toEqual(new Set([
      "StudioKonvaBubbleNodeProps",
      "StudioKonvaBubbleNode",
    ]));
  });

  it("locks the shared interaction contract, Extract element types, and both Page call sites", () => {
    const viewport = moduleShape("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const nodes = moduleShape("../StudioKonvaTextNodes.tsx");

    expect(propertyNames(findInterface(nodes, "StudioKonvaTextInteractionProps").members)).toEqual(
      INTERACTION_PROPS,
    );
    expect(propertyNames(findInterface(nodes, "StudioKonvaTextNodeProps").members)).toEqual(["el"]);
    expect(propertyNames(findInterface(nodes, "StudioKonvaStickerNodeProps").members)).toEqual(["el"]);
    expect(nodes.source).toContain('el: Extract<El, { type: "text" }>;');
    expect(nodes.source).toContain('el: Extract<El, { type: "sticker" }>;');

    for (const name of ["StudioKonvaTextNode", "StudioKonvaStickerNode"] as const) {
      const attributes = jsxAttributes(findJsx(viewport, name));
      expect([...attributes.keys()]).toEqual(PAGE_PROPS);
      expect(attributes.get("el")).toBe(name === "StudioKonvaTextNode" ? "{textWithShapeFlow(el, canvasRenderElements)}" : "{el}");
      expect(attributes.get("draggable")).toBe("{draggable}");
      expect(attributes.get("innerRef")).toBe("{setRef}");
      expect(attributes.get("onSelect")).toBe("{onSelect}");
      expect(attributes.get("onEdit")).toBe("{startEditText}");
      expect(attributes.get("onPatch")).toBe("{patchElementAfterDragRestore}");
      expect(attributes.get("dragBoundFunc")).toBe("{snapBoundFunc}");
      expect(attributes.get("onInteractionBegin")).toContain("nodeInteractionBegin(el.id)");
      expect(attributes.get("onInteractionEnd")).toBe("{endLiveResourceEdit}");
      expect(attributes.get("onCommitTransform")).toBe("{commitTextTransformEnd}");
    }
  });

  it("keeps the module one-way, statically light, and independent from SFX authoring catalogs", () => {
    const nodes = moduleShape("../StudioKonvaTextNodes.tsx");

    expect(nodes.valueImports).toEqual([
      // 배경 상자는 그려진 글자의 크기를 재서 맞춘다.
      "react",
      "react-konva/lib/ReactKonvaCore",
      "./lettering/studio-bubble-text-runtime",
      // Vertical-rl ruby planner. Horizontal ruby, ranges and moved letters share one measured line layout.
      "./lettering/studio-dialogue-ruby-layout",
      "./lettering/studio-element-lines",
      "./lettering/StudioKonvaLineLetters",
      "./lettering/studio-text-baseline-shift",
      "./lettering/studio-text-box-style",
      "./lettering/studio-text-shape-flow",
      "./lettering/studio-text-path",
      "./render/studio-view-shadow",
      "./workspace/gradient-engine",
      "./workspace/node-props",
      "./workspace/skew",
      // 글꼴이 늦게 도착하면 폭을 다시 재게 한다.
      "./workspace/studio-font-epoch",
    ]);
    expect(nodes.allImports).toContain("./studio-element-model");
    expect(nodes.allImports).toContain("konva");
    expect(nodes.allImports).not.toContain("./StudioPage");
    expect(nodes.allImports).not.toContain("./studio-sfx-presets");
    expect(nodes.allImports).not.toContain("react-router-dom");
    expect(nodes.allImports.some((specifier) => /(?:crdt|collaboration|gpu)/u.test(specifier))).toBe(false);
    expect(nodes.source).toContain('import type { El } from "./studio-element-model";');
    expect(nodes.source).toContain('import type Konva from "konva";');
    expect(nodes.source).not.toContain('from "konva/lib/Core"');
  });

  it("locks the minimal bubble props and resolves the live draft at the Page boundary", () => {
    const viewport = moduleShape("../canvas/StudioCanvasViewportDocumentLayer.tsx");
    const bubbleNode = moduleShape("../workspace/StudioKonvaBubbleNode.tsx");
    const expectedProps = [
      "el",
      "theme",
      "customShapeDraftPoints",
      "selected",
      "exporting",
      "effectiveScale",
      "draggable",
      "innerRef",
      "dragBoundFunc",
      "onSelect",
      "onEdit",
      "onChange",
      "onInteractionBegin",
      "onInteractionEnd",
    ];

    expect(propertyNames(findInterface(bubbleNode, "StudioKonvaBubbleNodeProps").members)).toEqual(
      expectedProps,
    );
    expect(bubbleNode.source).toContain('el: Extract<El, { type: "bubble" }>;');
    const attributes = jsxAttributes(findJsx(viewport, "StudioKonvaBubbleNode"));
    expect([...attributes.keys()]).toEqual(["key", ...expectedProps]);
    expect(attributes.get("el")).toBe("{el}");
    expect(attributes.get("theme")).toBe("{webtoonTheme}");
    expect(attributes.get("customShapeDraftPoints")).toContain(
      "bubbleShapeDraft?.elId === el.id ? bubbleShapeDraft.points : undefined",
    );
    expect(attributes.get("selected")).toBe("{selectedId === el.id}");
    expect(attributes.get("exporting")).toBe("{isExporting}");
    expect(attributes.get("effectiveScale")).toBe("{effScale}");
    expect(attributes.get("draggable")).toBe("{draggable}");
    expect(attributes.get("innerRef")).toBe("{setRef}");
    expect(attributes.get("dragBoundFunc")).toBe("{snapBoundFunc}");
    expect(attributes.get("onSelect")).toBe("{onSelect}");
    expect(attributes.get("onEdit")).toContain("startEditText(el.id)");
    expect(attributes.get("onChange")).toContain("patchElementAfterDragRestore(el.id, patch)");
    expect(attributes.get("onInteractionBegin")).toContain("nodeInteractionBegin(el.id)");
    expect(attributes.get("onInteractionEnd")).toBe("{endLiveResourceEdit}");
  });

  it("keeps bubble rendering one-way and shares the collaboration interaction guards", () => {
    const bubbleNode = moduleShape("../workspace/StudioKonvaBubbleNode.tsx");

    expect(bubbleNode.dynamicImports).toEqual([]);
    expect(bubbleNode.valueImports).toEqual([
      "react-konva/lib/ReactKonvaCore",
      // 몸통의 모양, 점선, 손그림 외곽선은 SVG 내보내기와 함께 읽는 모듈이 정한다.
      "../lettering/studio-bubble-body",
      "../lettering/studio-bubble-custom-shape",
      "../lettering/studio-bubble-text-fit",
      "../lettering/studio-bubble-text-runtime",
      // Vertical-rl ruby planner. Horizontal ruby and ranges share one measured line layout.
      "../lettering/studio-dialogue-ruby-layout",
      "../lettering/studio-bubble-words",
      "../lettering/StudioKonvaLineLetters",
      "../canvas/studio-double-press",
      // 보기를 뒤집거나 돌려도 그림자가 문서의 같은 쪽에 지게 한다. 글과 그림도 함께 쓴다.
      "../render/studio-view-shadow",
      "../lettering/studio-text-box-style",
      "./gradient-engine",
      "./node-props",
      "./studio-font-epoch",
    ]);
    expect(bubbleNode.allImports).toContain("../studio-element-model");
    expect(bubbleNode.allImports).toContain("konva");
    expect(bubbleNode.allImports).not.toContain("../StudioPage");
    expect(bubbleNode.allImports).toContain("./node-props");
    expect(bubbleNode.allImports).not.toContain("react-router-dom");
    expect(bubbleNode.allImports.some((specifier) => /(?:crdt|collaboration|gpu)/u.test(specifier))).toBe(false);
    expect(bubbleNode.source).toContain('import type { El } from "../studio-element-model";');
    expect(bubbleNode.source).toContain('import type Konva from "konva";');
    expect(bubbleNode.source).not.toContain('from "konva/lib/Core"');
    expect(bubbleNode.source).toContain("computeBubbleShapeGeometry");
    expect(bubbleNode.source).not.toContain("const automaticTailBase =");
    expect(bubbleNode.source).not.toContain("const tailIsVertical =");
    expect(bubbleNode.source).toContain("withStudioNodeInteractionGuards");
    expect(bubbleNode.source).toContain("onInteractionBegin");
    expect(bubbleNode.source).toContain("onInteractionEnd");
    expect(bubbleNode.source).toContain("const bTailLen =");
    expect(bubbleNode.source).toContain("const tailHandle = selected && showTail && !exporting && !showCustomShape");
    // 직접 만든 윤곽은 끌던 비율 그대로 저장한다. 기본 모양만 60×50 아래로 줄지 않는다.
    expect(bubbleNode.source).toContain("const [minWidth, minHeight] = showCustomShape ? [1, 1] : [60, 50];");
    expect(bubbleNode.source).toContain("const w = Math.max(Math.min(minWidth, el.width), el.width * node.scaleX());");
    expect(bubbleNode.source).toContain("const h = Math.max(Math.min(minHeight, el.height), el.height * node.scaleY());");
  });

  it("keeps the transform commit and unconditional live-lock release in the parent", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx");
    const nodes = moduleShape("../StudioKonvaTextNodes.tsx");

    expect(page.source).toContain("function commitTextTransformEnd(");
    expect(page.source).toMatch(
      /function commitTextTransformEnd\([\s\S]*?try \{[\s\S]*?patchEl\(elId, patch\);[\s\S]*?finally \{\s*endLiveResourceEdit\(\);\s*\}/u,
    );
    expect(nodes.source).not.toContain("function commitTextTransformEnd(");
    expect(nodes.source).toContain("onCommitTransform(el.id, el.fontSize, event, { minFontSize: 10 })");
    expect(nodes.source).toContain("{ minFontSize: 10, patchWidth: true }");
    expect(nodes.source).toContain("onCommitTransform(el.id, el.fontSize, event, { minFontSize: 16 })");
  });

  it("paints horizontal and vertical-rl ruby overlays in both product lettering mounts", () => {
    const nodes = moduleShape("../StudioKonvaTextNodes.tsx");
    const bubbleNode = moduleShape("../workspace/StudioKonvaBubbleNode.tsx");
    const layout = moduleShape("../lettering/studio-dialogue-ruby-layout.ts");

    // Layout planners are pure exports used by both paint sites (not reimplemented in nodes).
    expect(layout.exportedDeclarations.has("planDialogueVerticalRubyOverlayPlacements")).toBe(true);
    expect(layout.exportedDeclarations.has("planDialogueRubyRuns")).toBe(true);
    const lines = moduleShape("../lettering/studio-line-layout.ts");
    expect(lines.exportedDeclarations.has("layoutStudioLines")).toBe(true);
    expect(lines.source).toContain("planDialogueRubyRuns(");

    expect(nodes.valueImports).toContain("./lettering/studio-dialogue-ruby-layout");
    expect(nodes.source).toContain("readDialogueRubySpans(");
    expect(nodes.source).toContain("studioTextLines(");
    expect(nodes.source).toContain("<StudioKonvaLineLetters");
    expect(nodes.source).toContain("planDialogueVerticalRubyOverlayPlacements(");
    expect(nodes.source).toContain('name="studio-vertical-ruby"');

    expect(bubbleNode.valueImports).toContain("../lettering/studio-dialogue-ruby-layout");
    expect(bubbleNode.source).toContain("readDialogueRubySpans(");
    expect(bubbleNode.source).toContain("layoutStudioBubbleWords(");
    expect(bubbleNode.source).toContain("<StudioKonvaLineLetters");
    expect(bubbleNode.source).toContain("planDialogueVerticalRubyOverlayPlacements(");
    expect(bubbleNode.source).toContain('name="studio-vertical-ruby"');
    expect(bubbleNode.source).not.toMatch(
      /const rubySpans = !el\.vertical\s*\?\s*readDialogueRubySpans\(/u,
    );
    expect(bubbleNode.source).not.toContain("planDialogueRubyRuns(");
    expect(nodes.source).not.toContain("planDialogueRubyRuns(");
    // Ruby overlays never capture pointer hits; the parent group owns selection/edit transforms.
    expect(moduleShape("../lettering/StudioKonvaLineLetters.tsx").source).toMatch(/text=\{ruby\.text\}[\s\S]*?listening=\{false\}/u);
    expect(nodes.source).toMatch(/name="studio-vertical-ruby"[\s\S]*?listening=\{false\}/u);
    expect(bubbleNode.source).toMatch(/name="studio-vertical-ruby"[\s\S]*?listening=\{false\}/u);
  });
});
