import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import * as ts from "typescript";
import { describe, expect, it } from "vitest";

const MODEL_PATHS = [
  "apps/web/src/domains/creator/bg3d/studio-bg3d-production-workflow.ts",
  "apps/web/src/domains/creator/bg3d/studio-bg3d-production-pass-readiness.ts",
  "apps/web/src/domains/creator/bg3d/studio-bg3d-production-multipass.ts",
];
const CONTEXT_PATH = "apps/web/src/domains/creator/bg3d/studio-bg3d-suite-runtime-context.tsx";
const GROUP_PATHS = [...MODEL_PATHS, CONTEXT_PATH];

function parseFile(file: string): ts.SourceFile {
  return ts.createSourceFile(
    file,
    readFileSync(resolve(process.cwd(), file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
}

function visitTree(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => visitTree(child, visit));
}

describe("BG3D production UI contract chunk boundary", () => {
  it("co-locates exactly the production models and their shared context, not panels or engines", () => {
    const matchedPaths: string[] = [];
    let matchingGroups = 0;
    visitTree(parseFile("apps/web/config/vite-manual-chunks.ts"), (node) => {
      if (!ts.isIfStatement(node) || !ts.isBlock(node.thenStatement)) return;
      const returnsModelChunk = node.thenStatement.statements.some((statement) =>
        ts.isReturnStatement(statement) &&
        statement.expression !== undefined &&
        ts.isStringLiteral(statement.expression) &&
        statement.expression.text === "studio-bg3d-production-models",
      );
      if (!returnsModelChunk) return;
      matchingGroups += 1;
      visitTree(node.expression, (condition) => {
        if (ts.isStringLiteral(condition)) matchedPaths.push(condition.text);
      });
    });
    expect(matchingGroups).toBe(1);
    expect(matchedPaths.toSorted()).toEqual([
      "/src/domains/creator/bg3d/studio-bg3d-production-workflow.ts",
      "/src/domains/creator/bg3d/studio-bg3d-production-pass-readiness.ts",
      "/src/domains/creator/bg3d/studio-bg3d-production-multipass.ts",
      "/src/domains/creator/bg3d/studio-bg3d-suite-runtime-context.tsx",
    ].toSorted());
  });

  it.each(GROUP_PATHS)("keeps %s within its explicit runtime dependency boundary", (file) => {
    const source = parseFile(file);
    const runtimeImports: string[] = [];
    const emitted = ts.transpileModule(source.text, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    const javascript = ts.createSourceFile(file, emitted, ts.ScriptTarget.Latest, true);
    visitTree(javascript, (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
      ) runtimeImports.push(node.moduleSpecifier.text);
      if (ts.isCallExpression(node)) {
        expect(node.expression.kind).not.toBe(ts.SyntaxKind.ImportKeyword);
        expect(ts.isIdentifier(node.expression) && node.expression.text === "require").toBe(false);
      }
    });
    const expectedImports = file === CONTEXT_PATH
      ? ["react"]
      : file.endsWith("production-pass-readiness.ts")
        ? ["./studio-bg3d-production-multipass"]
        : [];
    expect(runtimeImports).toEqual(expectedImports);
  });
});

describe("Studio startup capability chunk boundary", () => {
  it("co-locates the initial tool leaf with existing tiny capability contracts", () => {
    const matchedPaths: string[] = [];
    let matchingGroups = 0;
    visitTree(parseFile("apps/web/config/vite-manual-chunks.ts"), (node) => {
      if (!ts.isIfStatement(node) || !ts.isBlock(node.thenStatement)) return;
      const returnsCapabilityChunk = node.thenStatement.statements.some((statement) =>
        ts.isReturnStatement(statement) &&
        statement.expression !== undefined &&
        ts.isStringLiteral(statement.expression) &&
        statement.expression.text === "studio-tiny-capability-contracts",
      );
      if (!returnsCapabilityChunk) return;
      matchingGroups += 1;
      visitTree(node.expression, (condition) => {
        if (ts.isStringLiteral(condition)) matchedPaths.push(condition.text);
      });
    });
    expect(matchingGroups).toBe(1);
    expect(matchedPaths.toSorted()).toEqual([
      "/src/domains/creator/workspace/studio-id.ts",
      "/src/domains/creator/render/studio-engine-failure-policy.ts",
      "/src/domains/creator/contracts/studio-live-lock-resource.ts",
      "/packages/contracts/src/studio-live-lock-resource.ts",
      "/src/domains/creator/live/studio-live-local-transport-support.ts",
      "/src/domains/creator/fill/content-aware-fill-contract.ts",
      "/src/domains/creator/workspace/z-index.ts",
      "/src/domains/creator/workspace/initial-primary-tool.ts",
    ].toSorted());
  });

  it.each([
    "apps/web/src/domains/creator/workspace/initial-primary-tool.ts",
    "apps/web/src/domains/creator/render/studio-engine-failure-policy.ts",
    "packages/contracts/src/studio-live-lock-resource.ts",
  ])("keeps startup contract %s free from database, panel and engine runtime imports", (file) => {
    let authorityFile = file;
    if (file.endsWith("/contracts/studio-live-lock-resource.ts")) {
      // 웹 shim에 다른 런타임 연결이 생기지 않았는지 검사한 뒤 공유 계약의 AST를 확인한다.
      expect(parseFile(file).text.replace(/\/\*[\s\S]*?\*\//gu, "").trim()).toBe(
        'export * from "@toonstudio/contracts/studio-live-lock-resource";',
      );
      authorityFile = "packages/contracts/src/studio-live-lock-resource.ts";
    }
    const emitted = ts.transpileModule(parseFile(authorityFile).text, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    visitTree(ts.createSourceFile(file, emitted, ts.ScriptTarget.Latest, true), (node) => {
      expect(ts.isImportDeclaration(node)).toBe(false);
      if (ts.isExportDeclaration(node)) expect(node.moduleSpecifier).toBeUndefined();
      if (ts.isCallExpression(node)) {
        expect(node.expression.kind).not.toBe(ts.SyntaxKind.ImportKeyword);
        expect(ts.isIdentifier(node.expression) && node.expression.text === "require").toBe(false);
      }
    });
  });
});
