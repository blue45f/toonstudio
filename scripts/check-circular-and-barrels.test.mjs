import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";

import { main } from "./check-circular-and-barrels.mjs";

const tempRoots = [];

function createWorkspace(files, baseline = undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "toonstudio-graph-guard-"));
  tempRoots.push(root);
  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        baseUrl: ".",
        paths: {
          "@/*": ["apps/web/src/*"],
          "@toonstudio/demo": ["packages/demo/src/index.ts"],
        },
      },
    }),
  );
  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
    fs.writeFileSync(absolutePath, content);
  }
  if (baseline !== undefined) {
    const baselinePath = path.join(root, "config/circular-imports-ratchet.json");
    fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
    fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  return root;
}

function invokeGuard(argv) {
  const stdout = [];
  const stderr = [];
  const exitCode = main(argv, {
    log: (line) => stdout.push(String(line)),
    error: (line) => stderr.push(String(line)),
  });
  return {
    exitCode,
    stdout: stdout.join("\n"),
    stderr: stderr.join("\n"),
  };
}

afterEach(() => {
  while (tempRoots.length > 0) {
    fs.rmSync(tempRoots.pop(), { recursive: true, force: true });
  }
});

describe("check-circular-and-barrels", () => {
  it("detects runtime cycle edges while ignoring type-only imports, comments, templates, and JSX closing tags", () => {
    const emptyBaseline = {
      version: 1,
      maxCircularSccs: 0,
      circularSccs: [],
      maxWildcardBarrelFiles: 0,
      wildcardBarrelFiles: [],
    };
    const rootClean = createWorkspace({
      "apps/web/src/a.tsx": [
        'import { helperB } from "./b";',
        'export type TypeA = { name: string };',
        '// import "./c";',
        'export const Box = () => <div>{helperB()}</div>;',
        'const tpl = `import "./b"`;',
        'void tpl;',
      ].join("\n"),
      "apps/web/src/b.ts": [
        'import type { TypeA } from "./a";',
        'import type { Box } from "./a";',
        'export type { TypeA as AliasA } from "./a";',
        'const dyn = () => import("./a");',
        'export function helperB(): string { return String(typeof dyn); }',
        'export const refType: TypeA | null = null;',
        'void (null as unknown as typeof Box);',
      ].join("\n"),
      "apps/web/src/a.test.tsx": 'import "./b";\n',
    }, emptyBaseline);

    const cleanResult = invokeGuard(["--root", rootClean, "--json"]);
    assert.equal(cleanResult.exitCode, 0);
    const cleanPayload = JSON.parse(cleanResult.stdout);
    assert.equal(cleanPayload.ok, true);
    assert.deepEqual(cleanPayload.actual.circularSccs, []);

    const rootCycle = createWorkspace({
      "apps/web/src/a.ts": 'import { b } from "./b"; export const a = 1 + b;\n',
      "apps/web/src/b.ts": 'import { type a } from "./a"; export const b = 2;\n',
    }, emptyBaseline);

    const cycleResult = invokeGuard(["--root", rootCycle, "--json"]);
    assert.equal(cycleResult.exitCode, 1);
    const cyclePayload = JSON.parse(cycleResult.stdout);
    assert.equal(cyclePayload.ok, false);
    assert.deepEqual(cyclePayload.newCircularSccs, [
      "apps/web/src/a.ts -> apps/web/src/b.ts",
    ]);
  });

  it("canonicalizes multi-node SCCs deterministically and ignores acyclic leaves", () => {
    const root = createWorkspace({
      "apps/api/src/c.ts": 'import { a } from "./a.js"; export const c = a;\n',
      "apps/api/src/a.ts": 'import { b } from "./b.js"; import { leaf } from "./leaf.js"; export const a = b + leaf;\n',
      "apps/api/src/b.ts": 'import { c } from "./c.js"; export const b = c;\n',
      "apps/api/src/leaf.ts": "export const leaf = 42;\n",
      "apps/api/src/x.ts": 'import { type as ValueType } from "./y.js"; export const x = ValueType;\n',
      "apps/api/src/y.ts": 'import { x } from "./x.js"; export const type = x;\n',
    }, {
      version: 1,
      maxCircularSccs: 0,
      circularSccs: [],
      maxWildcardBarrelFiles: 0,
      wildcardBarrelFiles: [],
    });

    const result = invokeGuard(["--root", root, "--json"]);
    assert.equal(result.exitCode, 1);
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(payload.actual.circularSccs, [
      "apps/api/src/a.ts -> apps/api/src/b.ts -> apps/api/src/c.ts",
      "apps/api/src/x.ts -> apps/api/src/y.ts",
    ]);
  });

  it("resolves workspace path aliases and detects wildcard export * barrels without false positives", () => {
    const root = createWorkspace({
      "packages/demo/src/index.ts": 'export * from "./leaf";\nexport { value } from "@/entry";\n',
      "packages/demo/src/leaf.ts": 'export type * from "./type-only";\nexport const leaf = 1;\n',
      "packages/demo/src/type-only.ts": "export interface Secret { id: string }\n",
      "packages/demo/src/ns.ts": 'export * as leafNs from "./leaf";\n',
      "apps/web/src/entry.ts": 'import { leaf } from "@toonstudio/demo";\nexport const value = leaf + 1;\n',
    }, {
      version: 1,
      maxCircularSccs: 0,
      circularSccs: [],
      maxWildcardBarrelFiles: 0,
      wildcardBarrelFiles: [],
    });

    const result = invokeGuard(["--root", root, "--json"]);
    assert.equal(result.exitCode, 1);
    const payload = JSON.parse(result.stdout);
    assert.deepEqual(payload.actual.circularSccs, [
      "apps/web/src/entry.ts -> packages/demo/src/index.ts",
    ]);
    assert.deepEqual(payload.actual.wildcardBarrelFiles, [
      "packages/demo/src/index.ts",
    ]);
    assert.deepEqual(payload.newWildcardBarrelFiles, [
      "packages/demo/src/index.ts",
    ]);
  });

  it("enforces ratchet baseline, rejects regressions, and lowers counts with --tighten", () => {
    const initialBaseline = {
      version: 1,
      maxCircularSccs: 1,
      circularSccs: ["apps/web/src/old-a.ts -> apps/web/src/old-b.ts"],
      maxWildcardBarrelFiles: 1,
      wildcardBarrelFiles: ["packages/demo/src/old-barrel.ts"],
    };
    const rootShrunk = createWorkspace({
      "apps/web/src/old-a.ts": "export const oldA = 1;\n",
      "apps/web/src/old-b.ts": "export const oldB = 2;\n",
      "packages/demo/src/old-barrel.ts": 'export { leaf } from "./leaf";\n',
      "packages/demo/src/leaf.ts": "export const leaf = 1;\n",
    }, initialBaseline);

    const passBeforeTighten = invokeGuard(["--root", rootShrunk, "--json"]);
    assert.equal(passBeforeTighten.exitCode, 0);
    const beforePayload = JSON.parse(passBeforeTighten.stdout);
    assert.deepEqual(beforePayload.resolvedCircularSccs, [
      "apps/web/src/old-a.ts -> apps/web/src/old-b.ts",
    ]);

    const dryRun = invokeGuard(["--root", rootShrunk, "--tighten", "--dry-run", "--json"]);
    assert.equal(dryRun.exitCode, 0);
    const unchangedBaseline = JSON.parse(
      fs.readFileSync(path.join(rootShrunk, "config/circular-imports-ratchet.json"), "utf8"),
    );
    assert.equal(unchangedBaseline.maxCircularSccs, 1);

    const tightened = invokeGuard(["--root", rootShrunk, "--tighten", "--json"]);
    assert.equal(tightened.exitCode, 0);
    const updatedBaseline = JSON.parse(
      fs.readFileSync(path.join(rootShrunk, "config/circular-imports-ratchet.json"), "utf8"),
    );
    assert.equal(updatedBaseline.maxCircularSccs, 0);
    assert.deepEqual(updatedBaseline.circularSccs, []);
    assert.equal(updatedBaseline.maxWildcardBarrelFiles, 0);
    assert.deepEqual(updatedBaseline.wildcardBarrelFiles, []);

    const regressedRoot = createWorkspace({
      "apps/web/src/a.ts": 'export * from "./b";\n',
      "apps/web/src/b.ts": 'import { a } from "./a"; export const b = a;\n',
    }, updatedBaseline);
    const refuseTighten = invokeGuard(["--root", regressedRoot, "--tighten"]);
    assert.equal(refuseTighten.exitCode, 1);
  });

  it("exits with code 2 when baseline is missing or CLI flags conflict", () => {
    const rootMissing = createWorkspace({
      "apps/web/src/index.ts": "export const ready = true;\n",
    });
    const missing = invokeGuard(["--root", rootMissing]);
    assert.equal(missing.exitCode, 2);

    const invalidArgs = invokeGuard(["--tighten", "--init-baseline"]);
    assert.equal(invalidArgs.exitCode, 2);
  });
});
