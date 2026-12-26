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
  readonly topLevelDeclarations: ReadonlySet<string>;
  readonly valueImports: readonly string[];
}

function declarationIsExported(node: ts.Node): boolean {
  return Boolean(
    ts.canHaveModifiers(node)
    && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function moduleShape(relativePath: string, sourceOverride?: string): ModuleShape {
  const fileUrl = new URL(relativePath, import.meta.url);
  const source = sourceOverride ?? (fileUrl.pathname.endsWith("/StudioCuttoonEditorHost.tsx")
    ? readStudioCuttoonEditorHostSource()
    : readFileSync(fileUrl, "utf8"));
  const file = ts.createSourceFile(
    fileUrl.pathname,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const allImports: string[] = [];
  const dynamicImports: string[] = [];
  const exportedDeclarations = new Set<string>();
  const topLevelDeclarations = new Set<string>();
  const valueImports: string[] = [];

  function rememberDeclaration(name: string, node: ts.Node): void {
    topLevelDeclarations.add(name);
    if (declarationIsExported(node)) exportedDeclarations.add(name);
  }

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
            && bindings.elements.some((specifier) => !specifier.isTypeOnly)
          )
        )
      );
      if (hasRuntimeValue) valueImports.push(statement.moduleSpecifier.text);
    }
    if (
      ts.isInterfaceDeclaration(statement)
      || ts.isTypeAliasDeclaration(statement)
      || ts.isFunctionDeclaration(statement)
    ) {
      if (statement.name) rememberDeclaration(statement.name.text, statement);
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          rememberDeclaration(declaration.name.text, statement);
        }
      }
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

  return {
    allImports,
    dynamicImports,
    exportedDeclarations,
    file,
    source,
    topLevelDeclarations,
    valueImports,
  };
}

function findInterface(shape: ModuleShape, name: string): ts.InterfaceDeclaration {
  const declaration = shape.file.statements.find(
    (statement): statement is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(statement) && statement.name.text === name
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

function findVariable(shape: ModuleShape, name: string): ts.VariableDeclaration {
  let match: ts.VariableDeclaration | null = null;
  function visit(node: ts.Node): void {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === name
    ) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(shape.file);
  if (!match) throw new Error(`Missing variable ${name}`);
  return match;
}

function objectPropertyNames(object: ts.ObjectLiteralExpression): string[] {
  return object.properties.flatMap((property) => {
    if (
      ts.isPropertyAssignment(property)
      || ts.isShorthandPropertyAssignment(property)
      || ts.isMethodDeclaration(property)
    ) {
      return [property.name.getText()];
    }
    return [];
  });
}

function findToolBeltJsxAttributes(shape: ModuleShape): string[] {
  let attributes: string[] | null = null;
  function visit(node: ts.Node): void {
    if (
      ts.isJsxSelfClosingElement(node)
      && ts.isIdentifier(node.tagName)
      && node.tagName.text === "StudioToolBeltContent"
    ) {
      attributes = node.attributes.properties.flatMap((property) =>
        ts.isJsxAttribute(property) ? [property.name.getText()] : []
      );
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(shape.file);
  if (!attributes) throw new Error("Missing StudioToolBeltContent JSX call site");
  return attributes;
}

const CHROME_FILE = "../studio-cuttoon-editor/StudioCuttoonEditorChrome.tsx";
const BELT_MODULE = "../StudioToolBeltContent";

function expectLazyToolBeltOwner(editorView: ModuleShape): void {
  expect(editorView.valueImports).not.toContain(BELT_MODULE);
  expect(editorView.valueImports).toContain("@/shared/lib/lazy-retry");
  expect(editorView.dynamicImports.filter((specifier) => specifier === BELT_MODULE))
    .toEqual([BELT_MODULE]);
  const declaration = findVariable(editorView, "StudioToolBeltContent");
  expect(declaration.initializer?.getText().replace(/\s+/gu, "")).toBe(
    'lazyRetry(()=>import("../StudioToolBeltContent").then((module)=>({default:module.StudioToolBeltContent})),"StudioToolBeltContent")'
  );
  const calls: ts.JsxSelfClosingElement[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText() === "StudioToolBeltContent") {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(editorView.file);
  expect(calls).toHaveLength(1);
  const boundary = calls[0]?.parent;
  if (!boundary || !ts.isJsxElement(boundary)) throw new Error("Missing ToolBelt Suspense");
  expect(boundary.openingElement.tagName.getText()).toBe("Suspense");
  const wrapper = boundary.parent;
  if (!ts.isJsxElement(wrapper)) throw new Error("Missing ToolBelt wrapper");
  expect(wrapper.openingElement.tagName.getText()).toBe("StudioToolBelt");
}

const REPRESENTATIVE_OPTIONAL_SURFACES = [
  "./ai/StudioAiAssistHub",
  "./assets/StudioAssetMenuPanel",
  "./StudioBackgroundPanel",
  "./StudioPaletteLibraryPanel",
  "./StudioStockImagePanel",
  "./workspace/StudioTonePanel",
] as const;

const TOOL_BELT_TYPES_SPECIFIER = "./studio-cuttoon-editor/studio-tool-belt-content-types";
const TOOL_BELT_TYPES_FILE = "../studio-cuttoon-editor/studio-tool-belt-content-types.ts";

describe("Studio ToolBelt content module boundary", () => {
  it("keeps the Chrome as the one-way lazy owner", () => {
    const editorView = moduleShape(CHROME_FILE);
    const toolBelt = moduleShape("../StudioToolBeltContent.tsx");

    expectLazyToolBeltOwner(editorView);
    expect(toolBelt.allImports).not.toContain("./StudioPage");
    expect(toolBelt.allImports).not.toContain("./StudioCuttoonEditorHost");
    expect(toolBelt.dynamicImports).not.toContain("./StudioPage");
    expect(toolBelt.dynamicImports).not.toContain("./StudioCuttoonEditorHost");
    expect(toolBelt.source).not.toContain('from "./StudioPage"');
    expect(toolBelt.source).not.toContain('from "./StudioCuttoonEditorHost"');
  });

  it("rejects eager, wrong-export and missing-boundary owner regressions", () => {
    const source = moduleShape(CHROME_FILE).source;
    for (const changed of [
      `import { StudioToolBeltContent } from "${BELT_MODULE}";\n${source}`,
      source.replace("default: module.StudioToolBeltContent", "default: module.StudioOptionsBars"),
      source.replace(/<Suspense fallback=\{null\}>\s*(<StudioToolBeltContent\b)/u, "$1")
        .replace(/(stableHandlers=\{studioToolBeltContentHandlers\}\s*\/>)[\s]*<\/Suspense>/u, "$1"),
    ]) {
      expect(changed).not.toBe(source);
      expect(() => expectLazyToolBeltOwner(moduleShape(CHROME_FILE, changed))).toThrow();
    }
  });

  it("moves the memo component and public contracts out of StudioPage", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx");
    const toolBelt = moduleShape("../StudioToolBeltContent.tsx");
    const contracts = moduleShape(TOOL_BELT_TYPES_FILE);
    const publicContracts = [
      "StudioToolBeltHintMap",
      "StudioBgScene",
      "StudioFxAsset",
      "StudioEmeresTemplate",
      "StudioOptionalAssetPacks",
      "StudioSceneTemplatePacks",
      "StudioSfxPacks",
      "FxPickerSection",
      "StudioToolBeltContentHandlers",
      "StudioToolBeltContentProps",
    ] as const;
    const reexports = toolBelt.file.statements.flatMap((statement) =>
      ts.isExportDeclaration(statement)
      && statement.moduleSpecifier
      && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === TOOL_BELT_TYPES_SPECIFIER
        ? [statement] : []
    );
    expect(reexports).toHaveLength(1);
    const reexport = reexports[0];
    if (!reexport?.exportClause || !ts.isNamedExports(reexport.exportClause)) {
      throw new Error("툴바의 공개 타입 재수출을 찾지 못했어요.");
    }
    expect(reexport.isTypeOnly).toBe(true);
    expect(reexport.exportClause.elements.map((element) => [
      (element.propertyName ?? element.name).text, element.name.text,
    ])).toEqual(publicContracts.map((name) => [name, name]));

    expect(toolBelt.exportedDeclarations.has("StudioToolBeltContent")).toBe(true);
    expect(page.topLevelDeclarations.has("StudioToolBeltContent")).toBe(false);
    for (const declaration of publicContracts) {
      expect(contracts.exportedDeclarations.has(declaration)).toBe(true);
      expect(page.topLevelDeclarations.has(declaration)).toBe(false);
    }
    expect(toolBelt.valueImports).not.toContain(TOOL_BELT_TYPES_SPECIFIER);
    expect(contracts.valueImports).toEqual([]);
    expect(contracts.dynamicImports).toEqual([]);
    expect(contracts.file.statements.every((statement) =>
      (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly)
      || ts.isInterfaceDeclaration(statement)
      || ts.isTypeAliasDeclaration(statement)
    )).toBe(true);
    expect(toolBelt.source).toContain(
      "export const StudioToolBeltContent = memo(function StudioToolBeltContent("
    );
    expect(toolBelt.source).not.toContain('"use no memo"');
  });

  it("preserves all 88 stable handlers including manuscript source insertion", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx");
    const toolBelt = moduleShape(TOOL_BELT_TYPES_FILE);
    const handlerNames = propertyNames(
      findInterface(toolBelt, "StudioToolBeltContentHandlers").members
    ).toSorted();
    const stableHandlers = findVariable(page, "studioToolBeltContentHandlers");
    expect(stableHandlers.initializer).toBeDefined();
    expect(ts.isCallExpression(stableHandlers.initializer!)).toBe(true);
    const initializer = stableHandlers.initializer as ts.CallExpression;
    expect(initializer.arguments).toHaveLength(1);
    expect(ts.isObjectLiteralExpression(initializer.arguments[0]!)).toBe(true);
    const wiredHandlerNames = objectPropertyNames(
      initializer.arguments[0] as ts.ObjectLiteralExpression
    ).toSorted();

    // 76 = 75 + 3ef5d97d 가 더한 onSavedLocalAsset. 구매 소재를 개인 라이브러리에 저장한 뒤 호스트가
    //      loadAssetsList 로 소재 목록을 다시 읽는 선택 핸들러이며, 번들 소재 라이브러리의
    //      onSavedAsset 으로 내려간다.
    // 77 = 76 + 진행 중인 AI 대사 요청을 중단하는 cancelSuggestDialogueLines.
    // 80 = 77 + 배경·캐릭터 생성과 팔레트 추천을 중단하는 핸들러 3개.
    // 81 = 80 + 로컬 3D 소재 삽입 시 현재 권한과 컷을 확인하는 핸들러.
    // 83 = 81 + 실제 컷 프레임 삽입과 페이지 대지 크기 적용 핸들러.
    // 85 = 84 + 저장한 스토리 및 3D 이미지 삽입.
    // 86 = 85 + 컷 창에서 고른 컷을 나누는 splitFrameSelected.
    // 87 = 86 + 감정 말풍선 패널에서 다듬은 모양을 그대로 넣는 addShapedBubble.
    // 88 = 87 + 컷 창에서 함께 고른 컷 둘을 합치는 mergeSelectedCuts.
    // 89 = 88 + 현재 페이지의 컷 수를 한 번에 조절하는 setPageCutCount.
    // 개수는 변경을 알아차리게 하는 래칫이고, 계약 본체는 선언된 핸들러와 호스트가 배선한 핸들러가
    // 정확히 같다는 아래 동등 단언이다.
    expect(handlerNames).toHaveLength(89);
    expect(wiredHandlerNames).toHaveLength(89);
    expect(wiredHandlerNames).toEqual(handlerNames);
    expect(handlerNames).toContain("openInspectorRoute");
    expect(handlerNames).toContain("onSavedLocalAsset");
    expect(handlerNames).toContain("insertSavedBg3dMaterial");
    expect(handlerNames).toContain("beginSourceInsert");
    expect(handlerNames).toContain("addEditableFrame");
    expect(handlerNames).toContain("applyStudioArtboardSize");
    expect(handlerNames).toContain("setPageCutCount");
    expect(handlerNames).toContain("cancelSuggestDialogueLines");
    expect(handlerNames).toEqual(
      expect.arrayContaining(["onCancelAiBackground", "onCancelAiCharacter", "onCancelSuggestColorPalette"]),
    );
    expect(page.source).toContain("studioToolBeltContentHandlers={studioToolBeltContentHandlers}");
  });

  // 계약 변경(2026-08, docs/rewrite/ux-audit-v5.md §2.4): 벨트가 disarm+setTool 을 직접 조합하면
  // 진행 중인 획 취소가 이 경로에서만 빠진다. 레일·키보드·컴패니언과 같은 정본 전이를 쓴다.
  it("routes mobile select, pen, and eraser through the stroke-safe primary transition", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx").source;
    const toolBelt = moduleShape(TOOL_BELT_TYPES_FILE).source;
    const createModeGroups = moduleShape("../StudioToolBeltCreateModeGroups.tsx").source;

    expect(page).toContain("activatePrimaryCanvasTool,");
    expect(toolBelt).toContain(
      'activatePrimaryCanvasTool: (tool: "select" | "draw", drawMode?: DrawMode) => void;',
    );
    expect(createModeGroups.match(/activatePrimaryCanvasTool\("select"\)/gu)).toHaveLength(1);
    expect(createModeGroups.match(/activatePrimaryCanvasTool\("draw", "(?:pen|eraser)"\)/gu))
      .toHaveLength(2);
    expect(createModeGroups).not.toContain('setTool("select")');
    expect(createModeGroups).not.toContain('setTool("draw")');
  });

  it("preserves all 215 props at the single Page call site", () => {
    const editorView = moduleShape("../studio-cuttoon-editor/StudioCuttoonEditorChrome.tsx");
    const toolBelt = moduleShape(TOOL_BELT_TYPES_FILE);
    const propNames = propertyNames(
      findInterface(toolBelt, "StudioToolBeltContentProps").members
    ).toSorted();
    const wiredPropNames = findToolBeltJsxAttributes(editorView).toSorted();

    // 212 = 205 + 캐릭터 셰이퍼 툴 벨트 진입점이 더한 characterShaperOpen/setCharacterShaperOpen
    //     + 독자 미리보기 진입점이 더한 readerPreviewOpen/setReaderPreviewOpen
    //     + 작업 모드·첫 화면 노출 판정이 더한 선택 props 3개(workMode, uiAdvancedToolsExpanded,
    //       uiFirstScreenExposure — 호스트가 세 개 모두 배선한다. workMode 가 없으면 "all" 로 보아
    //       작업 모드 접힘이 없다).
    // 213 = 212 + 제안 결과와 원본 컷을 연결하는 aiDialogueSuggestLockedTarget.
    // 214 = 213 + 컷 합치기와 선택에 맞춰 자르기가 함께 고른 요소를 읽는 marqueeIds.
    // 215 = 214 + 페이지를 자르기 전에 밖으로 나갈 댓글 핀을 세는 studioComments.
    // 개수는 변경을 알아차리게 하는 래칫이고, 계약 본체는 호출 지점이 선언된 props 를 하나도
    // 빠뜨리거나 더하지 않는다는 아래 동등 단언이다.
    expect(propNames).toHaveLength(215);
    expect(wiredPropNames).toHaveLength(215);
    expect(wiredPropNames).toEqual(propNames);
    expect(propNames).toContain("aiDialogueSuggestLockedTarget");
    expect(propNames).toEqual(
      expect.arrayContaining(["workMode", "uiAdvancedToolsExpanded", "uiFirstScreenExposure"]),
    );
  });

  // 호출 지점(StudioCuttoonEditorChrome)은 @ts-nocheck라 props 누락을 타입이 잡지 못한다.
  // 2026-10-06 a0dd23315는 AI 팝업의 타입 오류를 addRenderedImage props 선언으로 덮었지만
  // 호출 지점은 그 prop을 넘기지 않아 LoRA 생성 이미지 캔버스 삽입이 런타임에 실패했다.
  // 호스트 동작은 안정 핸들러 묶음 한 곳으로만 흐른다.
  it("keeps stable handlers out of the per-render props contract", () => {
    const toolBelt = moduleShape(TOOL_BELT_TYPES_FILE);
    const handlerNames = new Set(
      propertyNames(findInterface(toolBelt, "StudioToolBeltContentHandlers").members)
    );
    const propNames = propertyNames(
      findInterface(toolBelt, "StudioToolBeltContentProps").members
    );

    expect(propNames.filter((name) => handlerNames.has(name))).toEqual([]);
  });

  it("keeps menu ownership and the body-portal dismissal contract in StudioPage", () => {
    const page = moduleShape("../StudioCuttoonEditorHost.tsx").source;
    const toolBelt = moduleShape("../StudioToolBeltContent.tsx").source;
    const createModeGroups = moduleShape("../StudioToolBeltCreateModeGroups.tsx").source;
    const insertTools = moduleShape("../StudioToolBeltCreateModeInsertTools.tsx").source;
    const beltSources = `${toolBelt}\n${createModeGroups}\n${insertTools}`;

    expect(page).toContain("const menuRef = useRef<HTMLDivElement>(null)");
    expect(page).toContain('target.closest("[data-studio-tool-popover]")');
    expect(page).toContain(
      "const activeToolbarGroup: StudioToolbarGroupId | null = resolveStudioToolbarGroup(menu);"
    );
    expect(page).toContain("menuRef={menuRef}");
    expect(beltSources).toContain('id="asset-group"');
    expect(beltSources).toContain('id="bg-group"');
    expect(beltSources).toContain('id="style-group"');
    expect(beltSources).toContain('id="ai-group"');
    expect(beltSources).toContain('id="bubble-menu"');
  });

  it("stays canvas-runtime-free and uses the neutral view helpers", () => {
    const toolBelt = moduleShape("../StudioToolBeltContent.tsx");
    const canvasControls = moduleShape("./StudioToolBeltCanvasControls.tsx");
    const viewHelpers = `${toolBelt.source}\n${canvasControls.source}`;

    expect(
      toolBelt.allImports.some((specifier) =>
        specifier === "konva"
        || specifier.startsWith("konva/")
        || specifier.startsWith("react-konva")
        || specifier === "three"
        || specifier.startsWith("three/")
      )
    ).toBe(false);
    expect(viewHelpers).toContain("stepStudioViewZoom");
    expect(viewHelpers).toContain("STUDIO_VIEW_ZOOM_MIN");
    expect(viewHelpers).toContain("STUDIO_VIEW_ZOOM_MAX");
    expect(toolBelt.source).not.toMatch(/\bclampZoom\b/u);
    expect(toolBelt.source).not.toMatch(/\bZOOM_(?:MIN|MAX)\b/u);
  });

  it("loads optional popup leaves only through the neutral lazy registry", () => {
    const toolBelt = moduleShape("../StudioToolBeltContent.tsx");
    const createModeGroups = moduleShape("../StudioToolBeltCreateModeGroups.tsx");
    const registry = moduleShape("../studio-page-lazy-ui.ts");

    expect(createModeGroups.valueImports).toContain("./studio-page-lazy-ui");
    for (const optionalModule of REPRESENTATIVE_OPTIONAL_SURFACES) {
      expect(toolBelt.valueImports).not.toContain(optionalModule);
      expect(toolBelt.dynamicImports).not.toContain(optionalModule);
      expect(createModeGroups.valueImports).not.toContain(optionalModule);
      expect(createModeGroups.dynamicImports).not.toContain(optionalModule);
      expect(registry.valueImports).not.toContain(optionalModule);
      expect(
        registry.dynamicImports.filter((specifier) => specifier === optionalModule)
      ).toEqual([optionalModule]);
    }
  });
});
