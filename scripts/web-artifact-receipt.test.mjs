import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { test, onTestFinished } = process.env.VITEST ? await import("vitest") : await import("node:test");
import { fileURLToPath } from "node:url";
import { buildWebArtifactReceipt, verifyWebArtifactReceipt } from "./web-artifact-receipt.mjs";

const releaseSha = "a".repeat(40);
const entry = "assets/index-F72_.js";
const secretFixture = "example-value-never-output";
const cli = fileURLToPath(new URL("./web-artifact-receipt.mjs", import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "web-receipt-test-"));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  if (typeof t?.after === "function") {
    t.after(cleanup);
  } else if (typeof onTestFinished === "function") {
    onTestFinished(cleanup);
  }
  const distDirectory = join(dir, "dist");
  mkdirSync(join(distDirectory, ".vite"), { recursive: true });
  mkdirSync(join(distDirectory, "assets"));
  const data = {
    "index.html": `<!doctype html><script type="module" src="/${entry}"></script>`,
    ".vite/manifest.json": JSON.stringify({ "index.html": { file: entry, isEntry: true } }),
    ".vite/build-meta.json": JSON.stringify({ gitSha: releaseSha }),
    "sw.js": "/* fixture worker */",
    ".assetsignore": "assets/private/**\n",
    [entry]: `/* ${secretFixture} */`,
  };
  for (const [name, bytes] of Object.entries(data)) writeFileSync(join(distDirectory, name), bytes);
  return { dir, distDirectory, releaseSha, data };
}

test("records independent exact byte digests, selected paths only, and never forwards file text", (t) => {
  const options = fixture(t);
  const result = buildWebArtifactReceipt(options);
  assert.equal(result.releaseSha, releaseSha);
  assert.equal(result.scope, "selected-web-entry-and-sidecars");
  assert.deepEqual(result.files.map(({ path }) => path), Object.keys(options.data));
  for (const { path, bytes, sha256 } of result.files) {
    assert.equal(bytes, Buffer.byteLength(options.data[path]));
    assert.equal(sha256, createHash("sha256").update(options.data[path]).digest("hex"));
  }
  assert.doesNotMatch(JSON.stringify(result), new RegExp(secretFixture, "u"));
  writeFileSync(join(options.distDirectory, "assets/unchosen.js"), "not checked");
  assert.deepEqual(result, buildWebArtifactReceipt(options));
});

test("rejects commit mismatch, same-length byte drift, and a changed receipt scope", (t) => {
  const options = fixture(t);
  const receipt = buildWebArtifactReceipt(options);
  assert.throws(() => buildWebArtifactReceipt({ ...options, releaseSha: "b".repeat(40) }), /metadata.*release SHA/u);
  assert.throws(() => verifyWebArtifactReceipt({ ...receipt, scope: "whole-tree" }, options), /do not match/u);
  writeFileSync(join(options.distDirectory, "sw.js"), options.data["sw.js"].replace("worker", "otherx"));
  assert.throws(() => verifyWebArtifactReceipt(receipt, options), /do not match/u);
});

test("fails closed on file and directory symlinks, mismatching index, and invalid manifest paths", (t) => {
  const options = fixture(t);
  const manifest = join(options.distDirectory, ".vite/manifest.json");
  for (const file of ["../input.js", "https://example.invalid/file.js", "assets/../input.js"]) {
    writeFileSync(manifest, JSON.stringify({ "index.html": { file, isEntry: true } }));
    assert.throws(() => buildWebArtifactReceipt(options), /unsupported file path/u);
  }
  writeFileSync(manifest, options.data[".vite/manifest.json"]);
  const html = join(options.distDirectory, "index.html");
  writeFileSync(html, options.data["index.html"].replace("index-F72_", "wrong"));
  assert.throws(() => buildWebArtifactReceipt(options), /HTML does not reference/u);
  writeFileSync(html, options.data["index.html"]);
  const worker = join(options.distDirectory, "sw.js");
  rmSync(worker);
  symlinkSync(html, worker);
  assert.throws(() => buildWebArtifactReceipt(options), /input missing, unsupported/u);
  rmSync(worker);
  writeFileSync(worker, options.data["sw.js"]);
  const assets = join(options.distDirectory, "assets");
  rmSync(assets, { recursive: true });
  symlinkSync(options.dir, assets, "dir");
  assert.throws(() => buildWebArtifactReceipt(options), /input missing, unsupported/u);
});

test("create and verify use the same bytes with empty env and refuse mismatches", (t) => {
  const { dir, distDirectory } = fixture(t);
  const execOptions = { cwd: dir, env: {}, encoding: "utf8" };
  const output = execFileSync(process.execPath, [cli, "create", distDirectory, releaseSha], execOptions);
  assert.doesNotMatch(output, new RegExp(secretFixture, "u"));
  writeFileSync(join(dir, "receipt.json"), output);
  assert.match(execFileSync(process.execPath, [cli, "verify", distDirectory, releaseSha, "receipt.json"], execOptions), / matched/u);
  writeFileSync(join(distDirectory, entry), "changed");
  const result = spawnSync(process.execPath, [cli, "verify", distDirectory, releaseSha, "receipt.json"], execOptions);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, new RegExp(secretFixture, "u"));
});
