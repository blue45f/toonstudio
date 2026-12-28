import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

import { captureStudioAdvancedFillIntent, captureStudioAdvancedFillPreviewOwnership, loadStudioAdvancedFillRun, runStudioAdvancedFillIntent } from "./studio-cuttoon-advanced-fill-run-loader";

// 고급 채우기·올가미 채우기 실행 어댑터는 실제 채우기를 실행할 때만 동적 import()로 불러온다.
// 이 시험은 첫 청크로 정적 import가 되돌아오는 회귀를 막는다.
const EDITOR_DIR = fileURLToPath(new URL("./", import.meta.url));
const SRC_DIR = path.resolve(EDITOR_DIR, "../../..");
const RUN_MODULE = path.join(EDITOR_DIR, "studio-cuttoon-advanced-fill-run");
const LOADER_FILE = path.join(EDITOR_DIR, "studio-cuttoon-advanced-fill-run-loader.ts");
const RUN_SPECIFIER_TEXT = "studio-cuttoon-advanced-fill-run";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "build", "coverage", "__fixtures__"]);
const TEST_SOURCE = /\.(?:test|spec)\.tsx?$|\.test-fixture\.ts$/u;

interface ModuleReference {
  readonly specifier: string;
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

function resolvesToRunModule(file: string, specifier: string): boolean {
  const target = specifier.startsWith("@/")
    ? path.join(SRC_DIR, specifier.slice(2))
    : specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : null;
  return target !== null && target.replace(/\.tsx?$/u, "") === RUN_MODULE;
}

describe("advanced fill execution adapter lazy boundary", () => {
  it("reaches studio-cuttoon-advanced-fill-run only through the loader's literal import()", () => {
    const edges: string[] = [];
    for (const file of collectSourceFiles(SRC_DIR)) {
      const source = readFileSync(file, "utf8");
      if (!source.includes(RUN_SPECIFIER_TEXT)) continue;
      for (const reference of moduleReferences(file, source)) {
        if (reference.kind === "type" || !resolvesToRunModule(file, reference.specifier)) continue;
        edges.push(`${reference.kind}:${path.relative(SRC_DIR, file)}`);
      }
    }
    expect(edges).toEqual([`dynamic:${path.relative(SRC_DIR, LOADER_FILE)}`]);
  });

  it("loads bindStudioAdvancedFillRun and bindStudioLassoFillRun on demand", async () => {
    const mod = await loadStudioAdvancedFillRun();
    expect(typeof mod.bindStudioAdvancedFillRun).toBe("function");
    expect(typeof mod.bindStudioLassoFillRun).toBe("function");
  });
});

describe("advanced fill intent across the first lazy load", () => {
  function fixture() {
    let document = 1;
    const host = {
      captureStudioMutationTicket: () => document,
      canApplyStudioMutation: (ticket: number) => ticket === document,
      pagesHiRef: { current: 1 },
      activeElementsRef: { current: [] as readonly unknown[] },
      advancedFillRunIdRef: { current: 1 },
    };
    let release!: () => void;
    let reject!: (error: Error) => void;
    const deferred = new Promise<void>((resolve, fail) => { release = resolve; reject = fail; });
    const run = vi.fn(async () => undefined);
    const intent = captureStudioAdvancedFillIntent(host);
    const operation = runStudioAdvancedFillIntent(intent, () => deferred, run);
    return { host, release, reject, run, operation, changeDocument: () => { document += 1; } };
  }

  it.each(["document", "history", "elements", "cancel"] as const)("does not bind after %s changes during loading", async (change) => {
    const f = fixture();
    if (change === "document") f.changeDocument();
    if (change === "history") f.host.pagesHiRef.current += 1;
    if (change === "elements") f.host.activeElementsRef.current = [];
    if (change === "cancel") f.host.advancedFillRunIdRef.current += 1;
    f.release();
    await f.operation;
    expect(f.run).not.toHaveBeenCalled();
  });

  it("binds once when the original intent is still current", async () => {
    const f = fixture();
    f.release();
    await f.operation;
    expect(f.run).toHaveBeenCalledTimes(1);
  });

  it("preserves a current loader failure but ignores one after cancellation", async () => {
    const current = fixture();
    current.reject(new Error("load failed"));
    await expect(current.operation).rejects.toThrow("load failed");
    const canceled = fixture();
    canceled.host.advancedFillRunIdRef.current += 1;
    canceled.reject(new Error("load failed"));
    await expect(canceled.operation).resolves.toBeUndefined();
    expect(canceled.run).not.toHaveBeenCalled();
  });
});

describe("ColorDrop preview cleanup ownership", () => {
  function fixture() {
    const host = {
      captureStudioMutationTicket: () => 1,
      canApplyStudioMutation: (ticket: number) => ticket === 1,
      pagesHiRef: { current: 1 },
      activeElementsRef: { current: [] as readonly unknown[] },
      advancedFillRunIdRef: { current: 1 },
    };
    let pointers: readonly number[] = [1];
    const capture = () => captureStudioAdvancedFillIntent(host);
    const ownership = captureStudioAdvancedFillPreviewOwnership(capture, () => pointers);
    return { host, ownership, restart: () => { pointers = [1]; } };
  }

  it("adopts the admitted run and allows an ordinary pending drag retry", async () => {
    const { host, ownership } = fixture();
    await runStudioAdvancedFillIntent(ownership.intent, async () => undefined, async () => {
      host.advancedFillRunIdRef.current += 1;
      ownership.adoptRun();
      expect(ownership.isOwner()).toBe(true);
      expect(ownership.canRetry()).toBe(true);
    });
    // A document edit without a new run may clear its old busy state, but cannot retry.
    host.pagesHiRef.current += 1;
    expect(ownership.isOwner()).toBe(true);
    expect(ownership.canRetry()).toBe(false);
  });

  it("does not let an admitted preview clear a replacement gesture after its deferred work", async () => {
    const { host, ownership, restart } = fixture();
    let release!: () => void;
    const deferred = new Promise<void>((resolve) => { release = resolve; });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const cleanup = vi.fn();
    const operation = runStudioAdvancedFillIntent(ownership.intent, async () => undefined, () => {
      host.advancedFillRunIdRef.current += 1;
      ownership.adoptRun();
      entered();
      return deferred;
    }).finally(() => { if (ownership.isOwner()) cleanup(); });
    await started;
    expect(ownership.canRetry()).toBe(true);
    host.advancedFillRunIdRef.current += 1;
    restart();
    release();
    await operation;
    expect(cleanup).not.toHaveBeenCalled();
    expect(ownership.canRetry()).toBe(false);
  });

  it("handles cancellation before admission, no-admission return, and changed gesture identity", () => {
    const canceled = fixture();
    canceled.host.advancedFillRunIdRef.current += 1;
    expect(canceled.ownership.isOwner()).toBe(false);
    const unchanged = fixture();
    unchanged.ownership.adoptRun();
    expect(unchanged.ownership.isOwner()).toBe(true);
    expect(unchanged.ownership.canRetry()).toBe(true);
    unchanged.restart();
    expect(unchanged.ownership.intent.isCurrent()).toBe(false);
    expect(unchanged.ownership.isOwner()).toBe(false);
  });
});
