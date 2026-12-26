/// <reference types="node" />
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { createStudioManualChunks } from "../apps/web/config/vite-manual-chunks";

const leaves = ["brush/material-pressure-model", "brush/hand-feel-media-load", "brush/studio-ink-pressure-model", "color/color-utils", "color/color-wheel"];
const strokeDataLeaves = ["brush/studio-brush-input-color-dynamics", "brush/studio-brush-scatter-count", "brush/studio-brush-picture-codec"];
const metadataLeaves = ["studio-project-version", "studio-revision-document-extensions", "studio-webtoon-canvas-presets", "studio-tool-search"];
const lockResourceContract = "packages/contracts/src/studio-live-lock-resource.ts";
const manual = createStudioManualChunks({ isInitialIconModule: () => false, isStudioCoreIconModule: () => false });

const archiveModule = "../save-first/studio-project-package-with-workspace";

function assertArchiveLoadOrder(source: string) {
  const file = ts.createSourceFile("save-helper.ts", source, ts.ScriptTarget.Latest, true);
  for (const declaration of file.statements.filter(ts.isImportDeclaration)) {
    if (ts.isStringLiteral(declaration.moduleSpecifier)) {
      expect(declaration.moduleSpecifier.text).not.toBe(archiveModule);
    }
    const bindings = declaration.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      expect(bindings.elements.map((item) => (item.propertyName ?? item.name).text))
        .not.toContain("buildStudioProjectPackageWithWorkspace");
    }
  }
  const action = file.statements.filter(ts.isFunctionDeclaration)
    .find((node) => node.name?.text === "runStudioSaveLocalProjectFile");
  const guarded = action?.body?.statements.find(ts.isTryStatement);
  if (!action || !guarded?.catchClause) throw new Error("프로젝트 저장 작업의 오류 처리 경계가 없습니다.");
  if (!guarded.catchClause.variableDeclaration || guarded.catchClause.block.statements.length === 0) {
    throw new Error("프로젝트 저장 오류를 받아 처리하는 catch 본문이 필요합니다.");
  }
  const tryBlock = guarded.tryBlock;
  const flags = ts.getCombinedModifierFlags(action);
  expect(flags & ts.ModifierFlags.Export).toBeTruthy();
  expect(flags & ts.ModifierFlags.Async).toBeTruthy();
  const calls: ts.CallExpression[] = [];
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) calls.push(node);
    ts.forEachChild(node, visit);
  }
  visit(file);
  function guardedCall(name: string) {
    const matches = calls.filter(({ expression, arguments: args }) => name === archiveModule
      ? expression.kind === ts.SyntaxKind.ImportKeyword && args.length === 1
        && ts.isStringLiteral(args[0]) && args[0].text === archiveModule
      : ts.isIdentifier(expression) && expression.text === name && ts.findAncestor(expression, ts.isFunctionLike) === action);
    expect(matches.length, name).toBe(1);
    const call = matches[0];
    expect(ts.findAncestor(call, ts.isFunctionLike) === action, name).toBe(true);
    expect(ts.findAncestor(call, ts.isBlock) === tryBlock, name).toBe(true);
    return call;
  }
  const picker = guardedCall("chooseStudioProjectPackageSaveTarget");
  const archive = guardedCall(archiveModule);
  const snapshot = guardedCall("currentStudioProjectSnapshot");
  const write = guardedCall("writeStudioProjectPackageToTarget");
  let load = archive;
  if (ts.isArrayLiteralExpression(archive.parent)) {
    const all = archive.parent.parent;
    if (!ts.isCallExpression(all) || all.arguments[0] !== archive.parent
      || !ts.isPropertyAccessExpression(all.expression) || !ts.isIdentifier(all.expression.expression)
      || all.expression.expression.text !== "Promise" || all.expression.name.text !== "all") {
      throw new Error("프로젝트 모듈을 기다리는 Promise.all 호출이 없습니다.");
    }
    load = all;
  }
  expect(ts.isAwaitExpression(picker.parent)).toBe(true);
  expect(ts.isAwaitExpression(load.parent)).toBe(true);
  expect(ts.isAwaitExpression(write.parent)).toBe(true);
  expect(load.parent.getStart()).toBeGreaterThan(picker.parent.end);
  expect(snapshot.getStart()).toBeGreaterThan(load.parent.end);
  expect(write.getStart()).toBeGreaterThan(load.parent.end);
}

describe("release static chunk isolation", () => {
  it("groups only already-synchronous numeric brush leaves", () => {
    for (const leaf of leaves) {
      expect(manual(resolve(`apps/web/src/domains/creator/${leaf}.ts`))).toBe("studio-brush-numeric-contracts");
    }
    for (const leaf of strokeDataLeaves) {
      expect(manual(resolve(`apps/web/src/domains/creator/${leaf}.ts`))).toBe("studio-brush-stroke-data-contracts");
    }
    for (const leaf of metadataLeaves) {
      expect(manual(resolve(`apps/web/src/domains/creator/${leaf}.ts`))).toBe("studio-document-metadata-contracts");
    }
    for (const file of ["brush/studio-native-brush-probe.worker.ts", "brush/studio-native-brush-document-session.ts", "render/studio-vello-hub.ts", "brush/StudioNativeBrushDocumentInspector.tsx"]) {
      expect(manual(resolve(`apps/web/src/domains/creator/${file}`))).toBeUndefined();
    }
  });
  it("웹과 API가 같은 잠금 계약을 읽고 브라우저에서는 이 모듈만 작은 계약 청크에 둔다", () => {
    expect(manual(resolve(lockResourceContract))).toBe("studio-tiny-capability-contracts");
    expect(manual(resolve("packages/contracts/src/index.ts"))).toBeUndefined();
    expect(manual(resolve("packages/contracts/src/studio-live-protocol.ts"))).toBeUndefined();
    for (const path of ["apps/web/src/domains/creator/contracts", "apps/web/src/shared/lib"]) {
      expect(existsSync(resolve(path, "studio-live-lock-resource.ts"))).toBe(false);
    }
    for (const file of [
      "apps/web/src/domains/creator/live/studio-live-socket-wire.ts",
      "apps/api/src/modules/creator/studio-live-lock.repository.ts",
    ]) {
      expect(readFileSync(file, "utf8")).toContain('from "@toonstudio/contracts/studio-live-lock-resource"');
    }
    const packageManifest = JSON.parse(readFileSync("packages/contracts/package.json", "utf8"));
    expect(packageManifest.exports["./studio-live-lock-resource"]).toEqual({
      types: "./src/studio-live-lock-resource.ts",
      import: "./src/studio-live-lock-resource.ts",
      default: "./src/studio-live-lock-resource.ts",
    });
  });
  it("keeps grouped contracts free of runtime imports and dynamic dependencies", () => {
    const contractFiles = [
      ...[...leaves, ...strokeDataLeaves, ...metadataLeaves, "render/studio-engine-failure-policy"]
        .map((leaf) => `apps/web/src/domains/creator/${leaf}.ts`),
      lockResourceContract,
    ];
    for (const file of contractFiles) {
      const output = ts.transpileModule(readFileSync(file, "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
      }).outputText;
      const ast = ts.createSourceFile(file, output, ts.ScriptTarget.Latest, true);
      function visit(node: ts.Node) {
        expect(ts.isImportDeclaration(node)).toBe(false);
        if (ts.isExportDeclaration(node)) expect(node.moduleSpecifier).toBeUndefined();
        if (ts.isCallExpression(node)) expect(node.expression.kind).not.toBe(ts.SyntaxKind.ImportKeyword);
        ts.forEachChild(node, visit);
      }
      visit(ast);
    }
  });
  it("loads the project archive builder after the user-activation file picker, not at editor boot", () => {
    const creator = resolve("apps/web/src/domains/creator");
    const slices = resolve(creator, "cuttoon-editor/slices");
    const host = [
      readFileSync(resolve(creator, "StudioCuttoonEditorHost.tsx"), "utf8"),
      ...readdirSync(slices).sort().map((file) => readFileSync(resolve(slices, file), "utf8")),
    ].join("\n");
    const saveHelper = readFileSync(
      "apps/web/src/domains/creator/cuttoon-edit/studio-host-project-save-export-helpers.ts",
      "utf8",
    );
    expect(host).not.toContain("buildStudioProjectPackageWithWorkspace");
    const hostStart = host.indexOf("async function saveLocalStudioProjectFile()");
    const hostEnd = host.indexOf("function openLocalStudioPersonalDrive()", hostStart);
    expect(host.slice(hostStart, hostEnd)).toContain("runStudioSaveLocalProjectFile(");
    assertArchiveLoadOrder(saveHelper);
  });

  it("저장 모듈의 직접 로드는 허용하고 문자열·주석·완료 전 접근은 거부한다", () => {
    const load = `import("${archiveModule}")`;
    const picker = "await chooseStudioProjectPackageSaveTarget();";
    const snapshot = "currentStudioProjectSnapshot();";
    const write = "await writeStudioProjectPackageToTarget();";
    const save = (body: string) => `export async function runStudioSaveLocalProjectFile() {
      try { ${body} } catch (cause) { report(cause); }
    }`;
    const direct = save(`${picker} await ${load}; ${snapshot} ${write}`);
    assertArchiveLoadOrder(direct);
    for (const invalid of [
      save(`${picker} /* await ${load} */ 'await ${load}'; ${snapshot} ${write}`),
      save(`${picker} Promise.all([${load}]); ${snapshot} ${write}`),
      save(`${picker} await Promise.race([${load}]); ${snapshot} ${write}`),
      save(`await ${load}; ${picker} ${snapshot} ${write}`),
      save(`${picker} await Promise.all([${load}, currentStudioProjectSnapshot()]); ${write}`),
      save(`${picker} await Promise.all([${load}, await writeStudioProjectPackageToTarget()]); ${snapshot}`),
      `import * as archive from "${archiveModule}";\n${direct}`,
      direct.replace("catch (cause)", "finally"),
      direct.replace("catch (cause) { report(cause); }", "catch {}"),
      direct.replace("catch (cause) { report(cause); }", "catch (cause) {}"),
    ]) expect(() => assertArchiveLoadOrder(invalid), invalid).toThrow();
  });

  it("keeps the host bridge renderer-free while the lazy inspector supplies the unchanged validator", () => {
    const file = "apps/web/src/domains/creator/brush/studio-native-brush-editor-bridge.ts";
    const output = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText;
    const ast = ts.createSourceFile(file, output, ts.ScriptTarget.Latest, true);
    expect(ast.statements.filter(ts.isImportDeclaration)).toHaveLength(0);
    const inspector = readFileSync("apps/web/src/domains/creator/brush/StudioNativeBrushDocumentInspector.tsx", "utf8");
    expect(inspector).toContain("}, prepareStudioNativeBrushDocumentCommit)");
  });
  it("does not change the accepted bundle baseline or temporary allowance", () => {
    const baseline = JSON.parse(readFileSync("scripts/bundle-baseline.json", "utf8"));
    expect(baseline).toBeTruthy();
    const source = readFileSync("apps/web/config/vite-manual-chunks.ts", "utf8");
    expect(source).not.toContain("UPDATE_BUNDLE_BASELINE");
    expect(source).not.toContain("node_modules/canvaskit-wasm");
  });
});
