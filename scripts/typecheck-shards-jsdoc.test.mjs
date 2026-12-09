import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { mergeDiagnostics, verifyInShards } from "./typecheck-shards.mjs";
import {
  createPersistentWorkerSession, loadFullProgram, serializeDiagnostic, verifyProgramInputsSnapshot,
} from "./typecheck-shards-worker.mjs";

const require = createRequire(import.meta.url);
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const digest = (value) => createHash("sha256").update(value).digest("hex");

function fixture(files, options = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "toonstudio-jsdoc-typecheck-")));
  const config = {
    compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, types: [], target: "ES2020", ...options },
    files: ["entry.ts"],
  };
  for (const [path, text] of Object.entries({ "tsconfig.json": JSON.stringify(config), ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return { root, project: join(root, "tsconfig.json"), dispose: () => rmSync(root, { recursive: true, force: true }) };
}

function referenceProgram(context) {
  const ts = require("typescript");
  const config = ts.readConfigFile(context.project, ts.sys.readFile);
  assert.equal(config.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, context.root, undefined, context.project);
  assert.deepEqual(parsed.errors, []);
  const host = ts.createCompilerHost(parsed.options);
  // 수정된 wrapper를 기준값으로 쓰지 않고 기존 ParseAll 전체 프로그램을 독립 생성한다.
  host.jsDocParsingMode = ts.JSDocParsingMode.ParseAll;
  host.getCurrentDirectory = () => context.root;
  return ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options,
    projectReferences: parsed.projectReferences, configFileParsingDiagnostics: parsed.errors, host });
}

function runFull(context, resumeCheckpoint) {
  const session = createPersistentWorkerSession();
  const phases = [];
  try {
    const report = verifyInShards(
      { project: context.project, heapMb: 1024, maxBytes: 120, fastPhases: true, resumeCheckpoint },
      (job) => {
        phases.push(job.phase);
        return session.runJob({ project: context.project, cwd: context.root, ...job });
      },
    );
    return { report, phases };
  } finally {
    session.dispose();
  }
}

function assertCliAndReference(context, report) {
  const ts = require("typescript");
  const reference = referenceProgram(context);
  const diagnostics = ts.getPreEmitDiagnostics(reference);
  assert.equal(report.complete, true);
  assert.deepEqual(report.diagnostics, mergeDiagnostics([diagnostics.map(serializeDiagnostic)]));
  assert.deepEqual(report.identity.files.map((file) => file.path).sort(),
    reference.getSourceFiles().map((file) => resolve(file.fileName)).sort());
  assert.equal(report.phases.semantic.checkedFiles, report.identity.files.length);
  assert.equal(report.phases.finalSnapshot.fingerprint, report.fingerprint);
  assert.equal(report.phases.finalSnapshot.fastVerified, true);

  const cli = spawnSync(process.execPath,
    [require.resolve("typescript/bin/tsc"), "--project", context.project, "--pretty", "false"],
    { cwd: context.root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.equal(cli.error, undefined);
  assert.equal(cli.signal, null);
  assert.equal(cli.status, diagnostics.length ? 2 : 0, `${cli.stdout}${cli.stderr}`);
  const expected = ts.formatDiagnostics(diagnostics, {
    getCurrentDirectory: () => context.root,
    getCanonicalFileName: (path) => ts.sys.useCaseSensitiveFileNames ? path : path.toLowerCase(),
    getNewLine: () => ts.sys.newLine,
  });
  assert.equal(`${cli.stdout}${cli.stderr}`.replace(/\r\n/gu, "\n"), expected.replace(/\r\n/gu, "\n"));
}

for (const checkJs of [false, true]) {
  test(`JSDoc 오류 검사 모드는 allowJs/checkJs=${checkJs}의 type·param·returns·template 진단을 실제 CLI와 동일하게 보존한다`, () => {
    const context = fixture({
      "entry.ts": [
        'import { count, takeNumber, declaredReturn, identity } from "./typed.js";',
        "export const badType: string = count;",
        'export const badParam = takeNumber("bad-param");',
        "export const badReturn: string = declaredReturn();",
        'export const badTemplate: number = identity("bad-template");',
      ].join("\n"),
      "typed.js": [
        "/** @type {number} */",
        'export const count = "bad-type";',
        "/** @param {number} value */",
        "export function takeNumber(value) { return value; }",
        "/** @returns {number} */",
        'export function declaredReturn() { return "bad-return"; }',
        "/**",
        " * @template T",
        " * @param {T} value",
        " * @returns {T}",
        " */",
        "export function identity(value) { return value; }",
      ].join("\n"),
    }, { allowJs: true, checkJs });
    try {
      const { report } = runFull(context);
      assertCliAndReference(context, report);
      const entry = report.diagnostics.filter((diagnostic) => diagnostic.file === join(context.root, "entry.ts"));
      assert.deepEqual(entry.map((diagnostic) => diagnostic.code).sort(), [2322, 2322, 2322, 2345]);
      const js = report.diagnostics.filter((diagnostic) => diagnostic.file === join(context.root, "typed.js"));
      assert.deepEqual(js.map((diagnostic) => diagnostic.code).sort(), checkJs ? [2322, 2322] : []);
    } finally { context.dispose(); }
  });
}

test("TS의 link·linkcode·linkplain·see 문서 참조는 보존하고 실제 미사용 import 진단도 유지한다", () => {
  const context = fixture({
    "entry.ts": [
      'import type { Linked, Code, Plain, Seen, Unused } from "./types";',
      "/** {@link Linked} {@linkcode Code} {@linkplain Plain}",
      " * @see {@link Seen}",
      " * {@link DoesNotExist}",
      " */",
      "export const documented = 1;",
    ].join("\n"),
    "types.ts": ["Linked", "Code", "Plain", "Seen", "Unused"].map((name) => `export interface ${name} { value: string }`).join("\n"),
  }, { noUnusedLocals: true });
  try {
    const { report } = runFull(context);
    assertCliAndReference(context, report);
    assert.equal(report.diagnostics.length, 1);
    // 타입 전용 import의 미사용 심볼은 실제 TS 6.0.3에서 TS6196으로 보고된다.
    assert.equal(report.diagnostics[0].code, 6196);
    assert.match(report.diagnostics[0].message, /'Unused'/u);
  } finally { context.dispose(); }
});

for (const skipLibCheck of [false, true]) {
  test(`선언 파일의 JSDoc 최적화는 skipLibCheck=${skipLibCheck}의 진단과 전체 파일 coverage를 바꾸지 않는다`, () => {
    const context = fixture({
      "entry.ts": 'import type { Declared } from "./decl"; export const value: Declared = { value: 1 };',
      "decl.d.ts": [
        "/** 문서 설명은 타입 선언을 대체하지 않는다. */",
        "export interface Declared { value: string }",
        "/** @see {@link Declared} */",
        "export declare const invalid: MissingType;",
      ].join("\n"),
    }, { skipLibCheck });
    try {
      const { report } = runFull(context);
      assertCliAndReference(context, report);
      assert.ok(report.identity.files.some((file) => file.path === join(context.root, "decl.d.ts") && file.declaration));
      assert.ok(report.diagnostics.some((diagnostic) => diagnostic.code === 2322));
      assert.equal(report.diagnostics.some((diagnostic) => diagnostic.code === 2304), !skipLibCheck);
    } finally { context.dispose(); }
  });
}

test("JSDoc 모드를 identity와 최종 snapshot에 반영하고 누락·과거 모드의 완료 체크포인트를 재검사한다", () => {
  const ts = require("typescript");
  const context = fixture({ "entry.ts": "/** 타입 오류와 무관한 문서 설명 */\nexport const value: number = 1;" });
  try {
    const loaded = loadFullProgram(context.project, context.root);
    const source = loaded.program.getSourceFile(join(context.root, "entry.ts"));
    assert.equal(source.jsDocParsingMode, ts.JSDocParsingMode.ParseForTypeErrors);
    assert.equal(source.statements[0].jsDoc?.length ?? 0, 0);
    assert.equal(loaded.identity.jsDocParsingMode, ts.JSDocParsingMode.ParseForTypeErrors);
    assert.equal(loaded.fingerprint, digest(JSON.stringify(loaded.identity)));
    const file = loaded.identity.files.find((entry) => entry.path === join(context.root, "entry.ts"));
    assert.equal(file.sha256, digest(Buffer.from(source.text, "utf8")));
    assert.equal(file.bytes, Buffer.byteLength(source.text, "utf8"));
    assert.equal(verifyProgramInputsSnapshot(context.project, context.root, loaded.identity, loaded.fingerprint).matched, true);

    const cold = runFull(context).report;
    assertCliAndReference(context, cold);
    const warm = runFull(context, cold);
    assert.deepEqual(warm.phases, ["verify-snapshot"]);
    assert.equal(warm.report.cacheReuse?.mode, "complete");
    assert.equal(warm.report.identity.jsDocParsingMode, ts.JSDocParsingMode.ParseForTypeErrors);
    assert.equal(warm.report.phases.finalSnapshot.fingerprint, loaded.fingerprint);

    for (const mode of [undefined, ts.JSDocParsingMode.ParseAll, ts.JSDocParsingMode.ParseNone, ts.JSDocParsingMode.ParseForTypeInfo]) {
      const previous = structuredClone(cold);
      if (mode === undefined) delete previous.identity.jsDocParsingMode;
      else previous.identity.jsDocParsingMode = mode;
      const fingerprint = digest(JSON.stringify(previous.identity));
      // digest까지 일관된 과거 증거를 만들므로 단순 변조 검사가 아닌 모드 경계가 작동해야 한다.
      for (const result of [previous, previous.phases.preflight, previous.phases.finalSnapshot, ...previous.workers]) {
        result.fingerprint = fingerprint;
      }
      assert.notEqual(fingerprint, loaded.fingerprint);
      assert.deepEqual(verifyProgramInputsSnapshot(context.project, context.root, previous.identity, fingerprint),
        { matched: false, reason: "jsdoc-parsing-mode-mismatch" });
      if (mode !== undefined && mode !== ts.JSDocParsingMode.ParseAll) continue;
      const resumed = runFull(context, previous);
      assert.deepEqual(resumed.phases.slice(0, 2), ["verify-snapshot", "inventory-preflight"]);
      assert.ok(resumed.phases.includes("semantic"));
      assert.equal(resumed.phases.at(-1), "verify-snapshot");
      assert.equal(resumed.report.complete, true);
      assert.equal(resumed.report.cacheReuse?.mode, undefined);
      assert.deepEqual(resumed.report.diagnostics, cold.diagnostics);
      assert.deepEqual(resumed.report.phases.semantic, cold.phases.semantic);
      assert.equal(resumed.report.fingerprint, loaded.fingerprint);
      assert.equal(resumed.report.phases.finalSnapshot.fingerprint, loaded.fingerprint);
    }
  } finally { context.dispose(); }
});
