import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { materializeThorvgWasm } from "./materialize-thorvg-wasm.mjs";

const fixtureBytes = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
const hash = createHash("sha256").update(fixtureBytes).digest("hex");

function fixture(t, { installedVersion = "1.1.4", dependency = "1.1.4", bytes = fixtureBytes } = {}) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-thorvg-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const packageDir = join(root, "packages", "studio-engine-thorvg");
  const installed = join(packageDir, "node_modules", "@thorvg", "webcanvas");
  const installedDist = join(installed, "dist");
  const wasmDir = join(packageDir, "wasm");
  const destination = join(wasmDir, "thorvg.wasm");
  mkdirSync(installedDist, { recursive: true });
  mkdirSync(wasmDir);
  writeFileSync(join(packageDir, "package.json"), JSON.stringify({ dependencies: { "@thorvg/webcanvas": dependency } }));
  writeFileSync(join(installed, "package.json"), JSON.stringify({ name: "@thorvg/webcanvas", version: installedVersion, exports: "./dist/runtime.cjs" }));
  writeFileSync(join(installedDist, "runtime.cjs"), "throw new Error('It must only resolve the package')");
  writeFileSync(join(installedDist, "thorvg.wasm"), bytes);
  writeFileSync(join(wasmDir, "INTEGRITY.sha256"), `${hash}  thorvg.wasm\n`);
  return { root, wasmDir, destination };
}

test("락된 패키지의 동일 바이트만 생성하고 검증을 반복해도 현재 파일을 교체하지 않는다", (t) => {
  const { root, wasmDir, destination } = fixture(t);
  assert.deepEqual(materializeThorvgWasm({ root }), {
    version: "1.1.4", byteLength: fixtureBytes.length, sha256: hash, created: true,
  });
  assert.deepEqual(readFileSync(destination), fixtureBytes);
  const { ino, mtimeMs } = statSync(destination);
  assert.equal(materializeThorvgWasm({ root, checkOnly: true }).created, false);
  assert.equal(materializeThorvgWasm({ root }).created, false);
  assert.deepEqual([statSync(destination).ino, statSync(destination).mtimeMs], [ino, mtimeMs]);
  assert.deepEqual(readdirSync(wasmDir).sort(), ["INTEGRITY.sha256", "thorvg.wasm"]);
});

test("검증 모드에서는 누락된 파일을 만들지 않는다", (t) => {
  const { root, destination } = fixture(t);
  assert.throws(() => materializeThorvgWasm({ root, checkOnly: true }), /먼저 pnpm run prepare:thorvg-wasm/u);
  assert.equal(existsSync(destination), false);
});

test("설치 패키지의 잘못된 버전, 느슨한 선언 또는 잘못된 해시를 거부한다", (t) => {
  for (const [options, pattern] of [
    [{ installedVersion: "1.1.3" }, /고정 버전/u],
    [{ dependency: "^1.1.4" }, /정확히 고정/u],
    [{ bytes: Buffer.from([0, 97, 115, 109, 2, 0, 0, 0]) }, /설치된 ThorVG WASM SHA-256 불일치/u],
  ]) {
    const { root, destination } = fixture(t, options);
    assert.throws(() => materializeThorvgWasm({ root }), pattern);
    assert.equal(existsSync(destination), false);
  }
});

test("이미 있는 다른 바이트나 심볼릭 링크를 자동으로 덮어쓰지 않는다", (t) => {
  const { root, destination } = fixture(t);
  const wrong = Buffer.from("different content");
  writeFileSync(destination, wrong);
  assert.throws(() => materializeThorvgWasm({ root }), /기존 ThorVG WASM SHA-256 불일치/u);
  assert.deepEqual(readFileSync(destination), wrong);
  const linkFixture = fixture(t);
  symlinkSync(destination, linkFixture.destination);
  assert.throws(() => materializeThorvgWasm({ root: linkFixture.root }), /일반 파일이 아닙니다/u);
  assert.deepEqual(readFileSync(destination), wrong);
});

test("잘못된 무결성 명세는 정해진 경로에 파일을 남기지 않는다", (t) => {
  const { root, wasmDir, destination } = fixture(t);
  writeFileSync(join(wasmDir, "INTEGRITY.sha256"), `${hash}  ../other.wasm
`);
  assert.throws(() => materializeThorvgWasm({ root }), /고정된 바이트 해시가 없습니다/u);
  assert.equal(existsSync(destination), false);
});
