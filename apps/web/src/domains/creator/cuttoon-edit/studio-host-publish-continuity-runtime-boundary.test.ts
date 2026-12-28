import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

// 연속성 점검·제작 인사이트·게시 패키지 계산은 세 창 중 하나를 열 때만 불러온다.
// 이 시험은 계산 모듈이 첫 청크로 되돌아오는 정적 연결과, 사용자 의도 밖의 미리 받기를 막는다.
const CUTTOON_EDIT_DIR = fileURLToPath(new URL("./", import.meta.url));
const CREATOR_DIR = path.resolve(CUTTOON_EDIT_DIR, "..");
const SRC_DIR = path.resolve(CREATOR_DIR, "../..");
const RUNTIME_MODULE = path.join(CUTTOON_EDIT_DIR, "studio-host-publish-continuity-runtime");
const LOADER_FILE = path.join(CUTTOON_EDIT_DIR, "studio-host-publish-continuity-runtime-loader.ts");
const HELPERS_FILE = path.join(CUTTOON_EDIT_DIR, "studio-host-publish-continuity-helpers.ts");
const RUNTIME_SPECIFIER_TEXT = "studio-host-publish-continuity-runtime";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "build", "coverage", "__fixtures__"]);
const TEST_SOURCE = /\.(?:test|spec)\.tsx?$|\.test-fixture\.ts$/u;
// 첫 청크에서 빠진 계산 모듈. 헬퍼는 이들의 타입만 쓸 수 있다.
const DEFERRED_CALCULATION_MODULES = [
  "../contracts/studio-bg3d-lt-layer-element",
  "../contracts/studio-stage-render-credit",
  "../project/continuity",
  "../workspace/production-insights",
  "../workspace/production-projection",
  "../studio-publish-package",
  "../studio-publish-preflight",
] as const;

interface ModuleReference {
  readonly specifier: string;
  // "value" 는 `import { type X }` 처럼 타입만 꺼내도 남는 정적 연결이다. `import type` 만 "type" 이다.
  readonly kind: "value" | "type" | "dynamic";
}

function collectSourceFiles(directory: string, output: string[] = []): string[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) collectSourceFiles(absolutePath, output);
    else if (/\.tsx?$/u.test(entry.name) && !TEST_SOURCE.test(entry.name)) output.push(absolutePath);
  }
  return output;
}

function moduleReferences(file: string, source: string): ModuleReference[] {
  const syntax = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const references: ModuleReference[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const typeOnly = node.importClause?.isTypeOnly === true;
      references.push({ specifier: node.moduleSpecifier.text, kind: typeOnly ? "type" : "value" });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      references.push({ specifier: node.moduleSpecifier.text, kind: node.isTypeOnly ? "type" : "value" });
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments[0]
      && ts.isStringLiteralLike(node.arguments[0])
    ) {
      references.push({ specifier: node.arguments[0].text, kind: "dynamic" });
    }
    ts.forEachChild(node, visit);
  };
  visit(syntax);
  return references;
}

function resolvesToRuntime(file: string, specifier: string): boolean {
  const target = specifier.startsWith("@/")
    ? path.join(SRC_DIR, specifier.slice(2))
    : specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : null;
  return target !== null && target.replace(/\.tsx?$/u, "") === RUNTIME_MODULE;
}

function readCreatorSource(relativePath: string): string {
  return readFileSync(path.join(CREATOR_DIR, relativePath), "utf8");
}

describe("publish & continuity runtime lazy boundary", () => {
  it("reaches the calculation runtime only through the loader's literal import()", () => {
    const edges: string[] = [];
    for (const file of collectSourceFiles(SRC_DIR)) {
      const source = readFileSync(file, "utf8");
      if (!source.includes(RUNTIME_SPECIFIER_TEXT)) continue;
      for (const reference of moduleReferences(file, source)) {
        if (reference.kind === "type" || !resolvesToRuntime(file, reference.specifier)) continue;
        edges.push(`${reference.kind}:${path.relative(SRC_DIR, file)}`);
      }
    }
    expect(edges).toEqual([`dynamic:${path.relative(SRC_DIR, LOADER_FILE)}`]);
  });

  it("keeps only type imports of the deferred calculation modules in the light helpers", () => {
    const helperValueImports = moduleReferences(HELPERS_FILE, readFileSync(HELPERS_FILE, "utf8"))
      .filter((reference) => reference.kind !== "type")
      .map((reference) => reference.specifier);
    for (const deferred of DEFERRED_CALCULATION_MODULES) expect(helperValueImports).not.toContain(deferred);
  });

  it("loads on surface open, gates the continuity panel and shows loading, failure and retry", () => {
    const loader = readFileSync(LOADER_FILE, "utf8");
    expect(loader).toMatch(
      /createStudioIntentLazyLoader\(\s*\(\)\s*=>\s*import\("\.\/studio-host-publish-continuity-runtime"\)\s*\)/u,
    );
    expect(loader).toContain("export const loadStudioHostPublishContinuityRuntime = loader.load;");
    expect(loader).toContain("export const preloadStudioHostPublishContinuityRuntime = loader.preload;");

    const sceneSlice = readCreatorSource("cuttoon-editor/slices/useSceneRecoveryTimelineSlice.ts");
    expect(sceneSlice).toMatch(
      /useStudioOnDemandModule\(\s*loadStudioHostPublishContinuityRuntime,\s*continuityOpen \|\| productionInsightsOpen \|\| publishPackageOpen,?\s*\)/u,
    );
    const viewportSlice = readCreatorSource("cuttoon-editor/slices/useQuickStartViewportSlice.ts");
    expect(viewportSlice).toContain("const publishContinuityModule = publishContinuityRuntime.module;");

    const panels = readCreatorSource("studio-cuttoon-editor/StudioCuttoonEditorPanels.tsx");
    expect(panels).toContain("continuityOpen={continuityOpen && continuityIssues !== null}");
    expect(panels).toMatch(
      /\(continuityOpen \|\| productionInsightsOpen \|\| publishPackageOpen\) && !publishContinuityRuntime\.module \? \(\s*<StudioOnDemandModuleStatus/u,
    );
    expect(panels).toContain("failed={publishContinuityRuntime.failed}");
    expect(panels).toContain("onRetry={publishContinuityRuntime.retry}");
  });

  it("preloads only from hover, touch and focus on the buttons that open the three surfaces", () => {
    const preloadOwners = {
      "StudioMenubarContent.tsx": 2,
      "StudioToolBeltCreateModeUtilityButtons.tsx": 1,
    } as const;
    for (const [file, buttons] of Object.entries(preloadOwners)) {
      const source = readCreatorSource(file);
      const uses = source.match(/preloadStudioHostPublishContinuityRuntime/gu) ?? [];
      const intentHandlers = source.match(
        /on(?:PointerEnter|PointerDown|Focus)=\{preloadStudioHostPublishContinuityRuntime\}/gu,
      ) ?? [];
      expect(intentHandlers, file).toHaveLength(buttons * 3);
      // 가져오기 한 줄을 빼면 모든 사용처가 의도 신호 핸들러다(마운트·효과에서 미리 받지 않는다).
      expect(uses.length - 1, file).toBe(intentHandlers.length);
    }
  });
});
