import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

interface ModuleEdges {
  readonly allImports: readonly string[];
  readonly dynamicImports: readonly string[];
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
  return { allImports, dynamicImports, source, valueImports };
}

describe("Studio Writer Room review surface boundary", () => {
  it("keeps the modal shell as the static owner of controlled review leaves", () => {
    const panel = moduleEdges("./StudioWriterRoomPanel.tsx");
    const review = moduleEdges("../StudioWriterRoomReviewSurfaces.tsx");
    const ui = moduleEdges("./writer-room-ui.ts");

    expect(
      panel.valueImports.filter(
        (specifier) => specifier === "../StudioWriterRoomReviewSurfaces"
      )
    ).toEqual(["../StudioWriterRoomReviewSurfaces"]);
    expect(panel.valueImports).toContain("./writer-room-ui");
    expect(panel.dynamicImports).toEqual([]);
    expect(review.dynamicImports).toEqual([]);
    expect(ui.dynamicImports).toEqual([]);
    expect(review.allImports).not.toContain("./workspace/StudioWriterRoomPanel");
    expect(ui.allImports).not.toContain("./StudioWriterRoomPanel");
    expect(panel.source).toContain("<StudioWriterRoomAiReviewPanel");
    expect(panel.source).toContain("<StudioWriterRoomCanvasPlanHandoff");
    expect(panel.source).toContain("<StudioWriterRoomSuggestionsPanel");
  });

  it("prevents review leaves from reaching orchestration, stores, CRDT, or AI clients", () => {
    const review = moduleEdges("../StudioWriterRoomReviewSurfaces.tsx");
    const reviewI18n = moduleEdges("../studio-writer-room-review-status-i18n.ts");
    const reviewErrorI18n = moduleEdges("../status-i18n/studio-producer-error-i18n-comments.ts");
    const ui = moduleEdges("./writer-room-ui.ts");
    const forbiddenDependency =
      /(?:StudioPage|StudioCuttoonEditorHost|StudioLazyPanelStack|studio-page-lazy-ui|collaborat|(?:^|[-/])crdt(?:[-/]|$)|ai-client|stores?\/)/iu;

    for (const specifier of [
      ...review.allImports,
      ...ui.allImports,
      ...reviewI18n.allImports,
      ...reviewErrorI18n.allImports,
    ]) {
      expect(specifier).not.toMatch(forbiddenDependency);
    }
    // 개정 (A4 잔여 3라운드 WriterRoom 과제, 2026-10-22): 리뷰 표면의 로딩·실패·
    // 빈 상태 문구 9건을 키로 이관하기 위해 표면 전용 사전 모듈 1개를 화이트리스트에
    // 추가했다. 목록은 여전히 닫힌 정확 일치이며, 사전 모듈 자체도 i18n 인프라
    // (@/shared/lib/i18n) 하나만 의존하도록 아래에서 함께 고정한다.
    // 개정 (A4 D4 14라운드 코멘트 클러스터, 2026-10-23, 217c9d59): 작가실 오류를 구조화 코드로
    // 바꾸면서 리뷰 표면이 표시 지점 해석 모듈(resolveStudioWriterRoomErrorFromCause) 1개를 더
    // 불러온다. 이 모듈도 런타임으로는 i18n 인프라 하나만 의존하도록(나머지는 오류 코드 타입
    // import) 아래에서 함께 고정한다.
    expect(review.valueImports).toEqual([
      "lucide-react",
      "react",
      "./studio-writer-room",
      "./workspace/writer-room-ui",
      "./studio-writer-room-review-status-i18n",
      "./status-i18n/studio-producer-error-i18n-comments",
    ]);
    expect(reviewI18n.valueImports).toEqual(["@/shared/lib/i18n"]);
    expect(reviewI18n.dynamicImports).toEqual([]);
    expect(reviewErrorI18n.valueImports).toEqual(["@/shared/lib/i18n"]);
    expect(reviewErrorI18n.dynamicImports).toEqual([]);
    expect(ui.valueImports).toEqual([]);
    expect(review.source).not.toMatch(/\b(?:memo|useCallback|useMemo)\s*\(/u);
    expect(review.source).not.toContain('"use no memo"');
  });

  it("preserves one literal Writer Room lazy boundary instead of splitting review leaves", () => {
    const registry = moduleEdges("../studio-page-lazy-ui.ts");

    expect(
      registry.dynamicImports.filter((specifier) => specifier === "./workspace/StudioWriterRoomPanel")
    ).toEqual(["./workspace/StudioWriterRoomPanel"]);
    expect(registry.dynamicImports).not.toContain("./StudioWriterRoomReviewSurfaces");
    expect(registry.valueImports).not.toContain("./workspace/StudioWriterRoomPanel");
    expect(registry.valueImports).not.toContain("./StudioWriterRoomReviewSurfaces");
  });
});
