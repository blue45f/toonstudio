import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const sourceUrl = new URL("./studio-p5-brush-standalone-runtime-adapter.ts",
  import.meta.url,
);
const source = readFileSync(sourceUrl, "utf8");
const file = ts.createSourceFile(
  sourceUrl.pathname,
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);

const envUrl = new URL("./studio-p5-brush-standalone-env.ts",
  import.meta.url,
);
const envSource = readFileSync(envUrl, "utf8");
const envFile = ts.createSourceFile(
  envUrl.pathname,
  envSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);
const combinedSource = `${source}\n${envSource}`;

const staticPackages: string[] = [];
const envStaticPackages: string[] = [];
const dynamicPackages: string[] = [];

function visit(node: ts.Node, targetStatic: string[]): void {
  if (
    ts.isImportDeclaration(node)
    && ts.isStringLiteral(node.moduleSpecifier)
  ) targetStatic.push(node.moduleSpecifier.text);
  if (
    ts.isCallExpression(node)
    && node.expression.kind === ts.SyntaxKind.ImportKeyword
    && node.arguments.length === 1
    && ts.isStringLiteral(node.arguments[0])
  ) dynamicPackages.push(node.arguments[0].text);
  ts.forEachChild(node, (child) => visit(child, targetStatic));
}

visit(file, staticPackages);
visit(envFile, envStaticPackages);

describe("Studio p5.brush standalone adapter bundle boundary", () => {
  it("uses one literal lazy standalone import and never loads the p5 addon entry", () => {
    expect(dynamicPackages).toEqual(["p5.brush/standalone"]);
    expect(staticPackages).toEqual([
      "../workspace/procedural-artistic-brush-provider",
      "./studio-p5-brush-standalone-env",
    ]);
    expect(envStaticPackages).toEqual([]);
    expect(combinedSource).not.toMatch(
      /(?:from|import\s*\()\s*["'](?:p5|p5\.brush)["']/u,
    );
  });

  it("keeps the runtime settled-only, Worker-isolated and non-authoritative", () => {
    expect(source).toContain('"2.2.1-adapter.7"');
    expect(source).toContain('"execution:settled-only"');
    expect(source).toContain('"surface:offscreen-canvas"');
    expect(source).toContain('"gpu:webgl2"');
    expect(source).toContain('"authority:none"');
    expect(combinedSource).toContain("globalRuntimeTail");
    expect(combinedSource).toContain("globalImportTail");
    expect(combinedSource).toContain("importWithDeterministicBootstrap");
    expect(combinedSource).toContain("Math.random = previousRandom");
    expect(source).toContain("isDedicatedWorkerScope");
    expect(source).toContain("isOffscreenCanvas");
    expect(source).toContain("isWebGl2Context");
    expect(source).toContain("readTopLeftRgbaInPlace");
    expect(source).toContain("contextAuthority");
    expect(source).toContain("targetLoaded");
    expect(source).toContain("context-affine");
    expect(source).toContain("gl.disable(gl.DITHER)");
    expect(source).toContain("await runtime.render();");
    expect(source).toContain("pixels.copyWithin");
    expect(combinedSource).not.toContain("new Uint8Array(pixels)");
    expect(combinedSource).not.toContain('"tip:image"');
    expect(combinedSource).not.toContain('"tip:custom"');
  });

  it("requires the official standalone fill APIs and keeps their state isolated", () => {
    expect(combinedSource).toContain('"fill"');
    expect(combinedSource).toContain('"fillBleed"');
    expect(combinedSource).toContain('"fillTexture"');
    expect(combinedSource).toContain('"wash"');
    expect(source).toContain("runtime.fillBleed(");
    expect(source).toContain('"out"');
    expect(source).toContain("runtime.fillTexture(");
    expect(source).toContain("runtime.wash(");
    expect(source).toContain("runtime.noWash();");
    expect(source).toContain("runtime.noFill();");
  });
});
