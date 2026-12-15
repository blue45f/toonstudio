import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

import {
  STUDIO_WASM_CAS_CACHE_CONTROL,
  collectLocalStudioWasmCasObjects,
  publishStudioWasmCas,
  studioWasmCasKey,
} from "./publish-studio-wasm-cas.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const ACCOUNT_ID = "a".repeat(32);

function makeWasmBytes(tagByte) {
  return Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, tagByte]);
}

function setupFixture(t) {
  const root = mkdtempSync(join(tmpdir(), "studio-wasm-cas-pub-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "config"), { recursive: true });
  mkdirSync(join(root, "wasm"), { recursive: true });

  const one = makeWasmBytes(1);
  const two = makeWasmBytes(2);
  writeFileSync(join(root, "wasm/one.wasm"), one);
  writeFileSync(join(root, "wasm/two.wasm"), two);

  const artifacts = [
    {
      path: "wasm/one.wasm",
      assetName: "one.wasm",
      sha256: createHash("sha256").update(one).digest("hex"),
      byteLength: one.byteLength,
    },
    {
      path: "wasm/two.wasm",
      assetName: "two.wasm",
      sha256: createHash("sha256").update(two).digest("hex"),
      byteLength: two.byteLength,
    },
  ];
  writeFileSync(join(root, "config/studio-wasm-artifacts.json"), JSON.stringify({ schemaVersion: 2, artifacts }, null, 2));
  return { root, artifacts, md5One: createHash("md5").update(one).digest("hex"), one, two };
}

test("dry-run은 네트워크 호출 없이 로컬 무결성을 검증하고 CAS 키 목록을 반환한다", async (t) => {
  const f = setupFixture(t);
  let fetchCalled = false;
  const result = await publishStudioWasmCas({
    root: f.root,
    dryRun: true,
    fetchImpl: async () => { fetchCalled = true; throw new Error("unexpected network"); },
  });
  assert.equal(fetchCalled, false);
  assert.equal(result.mode, "dry-run");
  assert.equal(result.verified, 2);
  assert.deepEqual(
    result.keys,
    f.artifacts.map((a) => studioWasmCasKey(a.sha256)).sort(),
  );
});

test("이미 같은 MD5·크기로 존재하는 R2 객체는 건너뛰고 누락된 객체만 불변 헤더로 업로드한다", async (t) => {
  const f = setupFixture(t);
  const puts = [];
  const fetchImpl = async (url, init = {}) => {
    if ((init.method ?? "GET") === "GET") {
      assert.match(String(url), /prefix=assets%2Fstudio%2Fwasm-cas%2F/u);
      return new Response(JSON.stringify({
        success: true,
        result: [{
          key: studioWasmCasKey(f.artifacts[0].sha256),
          size: f.artifacts[0].byteLength,
          etag: `"${f.md5One}"`,
          storage_class: "Standard",
        }],
        result_info: { is_truncated: false },
      }), { status: 200 });
    }
    puts.push({ url: String(url), headers: init.headers, body: Buffer.from(init.body) });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };
  const result = await publishStudioWasmCas({
    root: f.root,
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, CLOUDFLARE_API_TOKEN: "tok-fixture" },
    fetchImpl,
    retryBaseMs: 0,
  });
  assert.equal(result.verified, 2);
  assert.equal(result.unchanged, 1);
  assert.equal(result.uploaded, 1);
  assert.equal(puts.length, 1);
  assert.ok(puts[0].url.endsWith(`/objects/${studioWasmCasKey(f.artifacts[1].sha256).split("/").map(encodeURIComponent).join("/")}`));
  assert.equal(puts[0].headers["content-type"], "application/wasm");
  assert.equal(puts[0].headers["cache-control"], STUDIO_WASM_CAS_CACHE_CONTROL);
  assert.deepEqual(puts[0].body, f.two);
});

test("해시 불일치 로컬 바이너리와 누락된 인증을 네트워크 전 fail-closed로 차단한다", async (t) => {
  const f = setupFixture(t);
  writeFileSync(join(f.root, "wasm/two.wasm"), makeWasmBytes(99));
  await assert.rejects(
    publishStudioWasmCas({ root: f.root, dryRun: true }),
    /SHA-256 불일치/u,
  );

  const valid = setupFixture(t);
  await assert.rejects(
    publishStudioWasmCas({
      root: valid.root,
      env: {},
      readOAuthToken: () => { throw new Error("no oauth"); },
    }),
    /CLOUDFLARE_ACCOUNT_ID/u,
  );
});

test("압축 이득이 있는 WASM 바이너리는 .wasm.br 사이드카를 생성하고 멱등 MD5·크기로 건너뛴다", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "studio-wasm-cas-br-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "config"), { recursive: true });
  mkdirSync(join(root, "wasm"), { recursive: true });

  const raw = Buffer.concat([makeWasmBytes(7), Buffer.alloc(2048, 0x2a)]);
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const rawMd5 = createHash("md5").update(raw).digest("hex");
  writeFileSync(join(root, "wasm/compressible.wasm"), raw);
  writeFileSync(join(root, "config/studio-wasm-artifacts.json"), JSON.stringify({
    schemaVersion: 2,
    artifacts: [{
      path: "wasm/compressible.wasm",
      assetName: "compressible.wasm",
      sha256,
      byteLength: raw.byteLength,
    }],
  }, null, 2));

  const collected = collectLocalStudioWasmCasObjects(root);
  const rawKey = studioWasmCasKey(sha256);
  const brKey = `${rawKey}.br`;
  assert.deepEqual(collected.map((entry) => entry.key), [rawKey, brKey]);

  const brCandidate = collected.find((entry) => entry.key === brKey);
  assert.ok(brCandidate);
  assert.equal(brCandidate.contentType, "application/wasm");
  assert.equal(brCandidate.contentEncoding, "br");
  assert.equal(brCandidate.cacheControl, STUDIO_WASM_CAS_CACHE_CONTROL);
  assert.equal(brCandidate.contentDisposition, "inline");
  assert.ok(brCandidate.bytes < raw.byteLength);
  assert.deepEqual(brotliDecompressSync(brCandidate.body), raw);

  // 1) 원본 .wasm만 이미 R2에 있을 때 .wasm.br만 업로드한다.
  const firstPuts = [];
  const firstRun = await publishStudioWasmCas({
    root,
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, CLOUDFLARE_API_TOKEN: "tok-fixture" },
    retryBaseMs: 0,
    fetchImpl: async (url, init = {}) => {
      if ((init.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({
          success: true,
          result: [{ key: rawKey, size: raw.byteLength, etag: `"${rawMd5}"`, storage_class: "Standard" }],
          result_info: { is_truncated: false },
        }), { status: 200 });
      }
      firstPuts.push({ url: String(url), headers: init.headers, body: Buffer.from(init.body) });
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    },
  });
  assert.equal(firstRun.verified, 2);
  assert.equal(firstRun.unchanged, 1);
  assert.equal(firstRun.uploaded, 1);
  assert.equal(firstPuts.length, 1);
  assert.ok(firstPuts[0].url.endsWith(`.wasm.br`));
  assert.equal(firstPuts[0].headers["content-encoding"], "br");
  assert.equal(firstPuts[0].headers["content-type"], "application/wasm");
  assert.equal(firstPuts[0].headers["content-disposition"], "inline");
  assert.deepEqual(firstPuts[0].body, brCandidate.body);

  // 2) .wasm과 .wasm.br 둘 다 동일 MD5·크기로 존재하면 업로드를 0건으로 건너뛴다.
  const secondPuts = [];
  const secondRun = await publishStudioWasmCas({
    root,
    env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, CLOUDFLARE_API_TOKEN: "tok-fixture" },
    retryBaseMs: 0,
    fetchImpl: async (_url, init = {}) => {
      if ((init.method ?? "GET") === "GET") {
        return new Response(JSON.stringify({
          success: true,
          result: [
            { key: rawKey, size: raw.byteLength, etag: `"${rawMd5}"`, storage_class: "Standard" },
            { key: brKey, size: brCandidate.bytes, etag: `"${brCandidate.md5}"`, storage_class: "Standard" },
          ],
          result_info: { is_truncated: false },
        }), { status: 200 });
      }
      secondPuts.push(init);
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    },
  });
  assert.equal(secondRun.unchanged, 2);
  assert.equal(secondRun.uploaded, 0);
  assert.equal(secondPuts.length, 0);
});
