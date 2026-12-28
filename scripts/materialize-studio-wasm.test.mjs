import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliCompressSync } from "node:zlib";

import {
  STUDIO_WASM_ARTIFACTS, collectStudioWasmSource, main,
  materializeStudioWasm, validateStudioWasmManifest,
} from "./materialize-studio-wasm.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sourcePaths = [
  "crates/studio-engine-vello/Cargo.toml", "crates/studio-engine-vello/Cargo.lock",
  "crates/studio-engine-vello/src/lib.rs", "scripts/build-vello-artifacts.mjs",
  "scripts/vello-artifact-contract.mjs",
  ...["wgpu-toon", "vello-hybrid", "velato", "vello-svg"].map((name) => `crates/vendor/${name}/src/lib.rs`),
  "crates/Cargo.toml", "crates/Cargo.lock",
  "crates/studio-wasm64-drawing-core/Cargo.toml", "crates/studio-wasm64-drawing-core/src/lib.rs",
  "crates/studio-wasm-ffi-core/Cargo.toml", "crates/studio-wasm-ffi-core/src/lib.rs",
  "crates/studio-wasm64-fast-kernels/Cargo.toml", "crates/studio-wasm64-fast-kernels/src/lib.rs",
  "crates/studio-wasm64-scene3d-kernels/Cargo.toml", "crates/studio-wasm64-scene3d-kernels/src/lib.rs",
  "crates/studio-wasm64-workflow-kernels/Cargo.toml", "crates/studio-wasm64-workflow-kernels/src/lib.rs",
  "scripts/build-wasm64-drawing-core.mjs", "scripts/build-wasm64-fast-kernels.mjs", "scripts/build-wasm64-scene3d-kernels.mjs", "scripts/build-wasm64-workflow-kernels.mjs", "scripts/build-wasm64-extended-suite.mjs",
  "scripts/build-wasm64-memory64.mjs", "scripts/lib/wasm64-extended-suite-smoke.mjs",
  "scripts/lib/wasm64-memory64-abi-adapter.mjs", "scripts/lib/wasm64-scene3d-kernels-smoke.mjs", "scripts/lib/wasm64-slicer-audio-color-smoke.mjs",
  "packages/studio-hokusai-wasm/Cargo.toml", "packages/studio-hokusai-wasm/Cargo.lock",
  "packages/studio-hokusai-wasm/src/lib.rs", "scripts/studio-hokusai-wasm-release-contract.mjs",
  "scripts/verify-studio-hokusai-wasm.mjs",
];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "studio-wasm-artifact-test-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, bytes) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  };
  for (const path of sourcePaths) write(path, `source ${path}\n`);
  const bytes = new Map(STUDIO_WASM_ARTIFACTS.map(({ assetName }, index) => [
    assetName, Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, 2, 1, 97 + index]),
  ]));
  const source = collectStudioWasmSource(root);
  const artifacts = STUDIO_WASM_ARTIFACTS.map(({ path, assetName }) => ({
    path, assetName, sha256: sha256(bytes.get(assetName)), byteLength: bytes.get(assetName).length,
  }));
  const casBytes = new Map(artifacts.map((artifact) => [`${artifact.sha256}.wasm`, bytes.get(artifact.assetName)]));
  const manifest = {
    schemaVersion: 2,
    storage: {
      kind: "cloudflare-r2-cas",
      origin: "https://www.toonstudio.cloud",
      pathPrefix: "/assets/studio/wasm-cas",
    },
    source,
    artifacts,
  };
  const save = (value = manifest) => write("config/studio-wasm-artifacts.json", `${JSON.stringify(value, null, 2)}\n`);
  const install = (artifact, contents = bytes.get(artifact.assetName)) => write(artifact.path, contents);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const casFileName = new URL(url).pathname.split("/").at(-1);
    assert.ok(casBytes.has(casFileName), url);
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers?.["accept-encoding"], "br");
    return new Response(casBytes.get(casFileName), { headers: { "content-length": String(casBytes.get(casFileName).length) } });
  };
  save();
  return { root, manifest, bytes, casBytes, write, save, install, calls, fetchImpl };
}

test("Git의 줄끝 설정과 무관하게 WASM 검증 소스의 원본 바이트를 유지한다", (t) => {
  const f = fixture(t);
  const temporary = mkdtempSync(join(tmpdir(), "studio-wasm-git-checkout-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(temporary, { recursive: true, force: true }));
  f.write(".gitattributes", readFileSync(new URL("../.gitattributes", import.meta.url)));
  const env = { ...process.env };
  for (const variable of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_CONFIG"]) {
    delete env[variable];
  }
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: f.root, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || String(result.error));
  };
  git("init", "--quiet");
  git("-c", "core.autocrlf=false", "add", "--force", ".");
  for (const autocrlf of [false, true]) {
    const target = join(temporary, String(autocrlf));
    mkdirSync(target);
    // Git checkout-index requires a forward-slash directory prefix on Windows too.
    const prefix = `${target.replaceAll("\\", "/")}/`;
    git("-c", `core.autocrlf=${autocrlf}`, "checkout-index", "--all", `--prefix=${prefix}`);
    assert.deepEqual(collectStudioWasmSource(target), f.manifest.source);
    validateStudioWasmManifest(f.manifest, { root: target });
    writeFileSync(join(target, sourcePaths[0]), "changed source\n");
    assert.throws(() => validateStudioWasmManifest(f.manifest, { root: target }), /빌드 입력과 다릅니다/u);
  }
});

test("WASM 소스 체크아웃 규칙이 변하면 Windows 데스크톱 검증이 실행된다", () => {
  // Vello 검사는 의존성 설치 없이 돌기 때문에 YAML 파서 대신 워크플로 본문을 직접 확인한다.
  const workflow = readFileSync(new URL("../.github/workflows/desktop-installer.yml", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n");
  const pullRequest = /^ {2}pull_request:\n((?: {4,}.*\n)+)/mu.exec(workflow)?.[1] ?? "";
  assert.match(pullRequest, /^ {4}branches: \[main\]$/mu);
  assert.match(pullRequest, /^ {6}- "\.gitattributes"$/mu);
  assert.match(workflow, /^ {12}platform: windows$/mu);
  assert.match(workflow, /^ {8}run: node scripts\/materialize-studio-wasm\.mjs$/mu);
});

const noNetwork = async () => { assert.fail("이 경로에서는 네트워크를 사용하면 안 됩니다."); };
const absent = (f) => f.manifest.artifacts.every(({ path }) => !existsSync(join(f.root, path)));

test("새 checkout에 R2 CAS의 모든 필수 파일을 생성하고 출처를 그대로 유지한다", async (t) => {
  const f = fixture(t), before = collectStudioWasmSource(f.root);
  const result = await materializeStudioWasm(f);
  assert.equal(STUDIO_WASM_ARTIFACTS.length, 15);
  assert.equal(result.storageKind, "cloudflare-r2-cas");
  assert.equal(result.created, STUDIO_WASM_ARTIFACTS.length);
  assert.equal(result.verified, STUDIO_WASM_ARTIFACTS.length);
  assert.equal(f.calls.length, STUDIO_WASM_ARTIFACTS.length);
  for (const artifact of f.manifest.artifacts) {
    assert.ok(readFileSync(join(f.root, artifact.path)).equals(f.bytes.get(artifact.assetName)));
    assert.ok(f.calls.some(({ url }) => url === `https://www.toonstudio.cloud/assets/studio/wasm-cas/${artifact.sha256}.wasm`));
  }
  assert.deepEqual(collectStudioWasmSource(f.root), before);
});

test("유효한 로컬 파일은 재생성과 다운로드 없이 반복 사용하고 --check도 검증한다", async (t) => {
  const f = fixture(t);
  for (const artifact of f.manifest.artifacts) f.install(artifact);
  for (const checkOnly of [false, true]) {
    assert.deepEqual(await materializeStudioWasm({ root: f.root, checkOnly, fetchImpl: noNetwork }), {
      storageKind: "cloudflare-r2-cas", created: 0, verified: STUDIO_WASM_ARTIFACTS.length,
    });
  }
});

test("일부 산출물만 없으면 누락된 파일만 다운로드한다", async (t) => {
  const f = fixture(t);
  for (const artifact of f.manifest.artifacts.slice(1)) f.install(artifact);
  const result = await materializeStudioWasm(f);
  assert.equal(result.created, 1);
  assert.equal(f.calls.length, 1);
});

test("--check는 누락 파일을 만들거나 네트워크로 복구하지 않는다", async (t) => {
  const f = fixture(t);
  await assert.rejects(materializeStudioWasm({ root: f.root, checkOnly: true, fetchImpl: noNetwork }), /누락된 산출물/u);
  assert.ok(absent(f));
});

test("스키마·저장소·경로·해시·크기·중복·추가 필드를 검증 전에 거부한다", (t) => {
  const f = fixture(t);
  const mutations = [
    (m) => { m.schemaVersion = 1; },
    (m) => { m.schemaVersion = 3; },
    (m) => { m.releaseTag = `studio-wasm-${m.source.sha256}`; },
    (m) => { m.storage = null; },
    (m) => { m.storage.kind = "github-release"; },
    (m) => { m.storage.origin = "https://example.invalid"; },
    (m) => { m.storage.pathPrefix = "/other"; },
    (m) => { m.storage.extra = "bad"; },
    (m) => { m.source.sha256 = "bad"; },
    (m) => { m.artifacts[0].path = "../escape.wasm"; },
    (m) => { m.artifacts[0].assetName = "https://example.invalid/file"; },
    (m) => { m.artifacts[0].sha256 = "bad"; },
    (m) => { m.artifacts[0].byteLength = 0; },
    (m) => { m.artifacts[0].byteLength = STUDIO_WASM_ARTIFACTS[0].maxBytes + 1; },
    (m) => { m.artifacts[0].byteLength = 9.5; },
    (m) => { m.artifacts[1] = { ...m.artifacts[0] }; },
    (m) => { m.artifacts.pop(); },
    (m) => { m.artifacts[0].url = "https://example.invalid/file"; },
    (m) => { m.source.roots = []; },
    (m) => { m.url = "https://example.invalid/file"; },
  ];
  for (const mutate of mutations) {
    const manifest = structuredClone(f.manifest);
    mutate(manifest);
    assert.throws(() => validateStudioWasmManifest(manifest, { root: f.root }), /Studio WASM 준비 실패/u);
  }
  for (const malformed of [null, [], "manifest", {}]) {
    assert.throws(() => validateStudioWasmManifest(malformed, { root: f.root }), /형식/u);
  }
});

test("Vello·drawing·fast·Hokusai 소스와 빌드 입력 변경은 과거 릴리스를 거부한다", (t) => {
  const f = fixture(t);
  for (const path of sourcePaths) {
    const original = readFileSync(join(f.root, path));
    f.write(path, "changed source\n");
    assert.throws(() => validateStudioWasmManifest(f.manifest, { root: f.root }), /현재 소스가/u, path);
    f.write(path, original);
  }
  f.write("crates/studio-wasm64-fast-kernels/src/added.rs", "new kernel\n");
  assert.throws(() => validateStudioWasmManifest(f.manifest, { root: f.root }), /현재 소스가/u);
});

test("소스 파일의 심볼릭 링크를 허용하지 않는다", (t) => {
  const f = fixture(t), path = "packages/studio-hokusai-wasm/src/lib.rs";
  f.write("external-source.rs", readFileSync(join(f.root, path)));
  rmSync(join(f.root, path));
  symlinkSync(join(f.root, "external-source.rs"), join(f.root, path));
  assert.throws(() => collectStudioWasmSource(f.root), /심볼릭 링크/u);
});

test("새 build.rs와 Cargo·툴체인 설정도 기존 릴리스 출처를 무효화한다", (t) => {
  const f = fixture(t);
  const paths = [
    ...["crates/studio-engine-vello", "crates/studio-wasm64-drawing-core", "crates/studio-wasm64-fast-kernels", "crates/studio-wasm64-scene3d-kernels", "crates/studio-wasm64-workflow-kernels", "packages/studio-hokusai-wasm"]
      .flatMap((path) => ["build.rs", ".cargo/config.toml", "rust-toolchain", "rust-toolchain.toml"].map((name) => `${path}/${name}`)),
    ".cargo/config.toml", "rust-toolchain", "rust-toolchain.toml", "crates/.cargo/config.toml", "crates/rust-toolchain", "crates/rust-toolchain.toml",
  ];
  for (const path of paths) {
    f.write(path, "new build input\n");
    assert.throws(() => validateStudioWasmManifest(f.manifest, { root: f.root }), /현재 소스가/u, path);
    rmSync(join(f.root, path));
    if (path.endsWith(".cargo/config.toml")) rmdirSync(dirname(join(f.root, path)));
  }
});

test("기존 손상 파일을 다운로드나 덮어쓰기로 숨기지 않는다", async (t) => {
  const f = fixture(t), artifact = f.manifest.artifacts[0], wrong = Buffer.alloc(artifact.byteLength);
  f.install(artifact, wrong);
  await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl: noNetwork }), /SHA-256/u);
  assert.ok(readFileSync(join(f.root, artifact.path)).equals(wrong));
});

test("일반 파일이 아닌 FIFO를 기다리지 않고 거부한다", (t) => {
  const f = fixture(t), destination = join(f.root, f.manifest.artifacts[0].path);
  mkdirSync(dirname(destination), { recursive: true });
  assert.equal(spawnSync("mkfifo", [destination]).status, 0);
  const script = `import { materializeStudioWasm } from ${JSON.stringify(new URL("./materialize-studio-wasm.mjs", import.meta.url).href)};
    await materializeStudioWasm({root: process.argv[1], fetchImpl: () => { throw new Error("unexpected network"); }});`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script, f.root], { encoding: "utf8", timeout: 3000 });
  assert.equal(result.error, undefined, "FIFO 읽기로 대기하면 안 됩니다.");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /일반 파일이 아니거나/u);
});

test("대상 파일·부모 디렉터리·매니페스트 심볼릭 링크를 거부한다", async (t) => {
  for (const kind of ["file", "directory", "manifest"]) {
    const f = fixture(t), artifact = f.manifest.artifacts[0];
    if (kind === "file") {
      f.write("external.wasm", f.bytes.get(artifact.assetName));
      mkdirSync(dirname(join(f.root, artifact.path)), { recursive: true });
      symlinkSync(join(f.root, "external.wasm"), join(f.root, artifact.path));
    } else if (kind === "directory") {
      mkdirSync(join(f.root, "outside"));
      mkdirSync(join(f.root, "apps/web/public"), { recursive: true });
      symlinkSync(join(f.root, "outside"), join(f.root, "apps/web/public/wasm"));
    } else {
      f.write("manifest.json", JSON.stringify(f.manifest));
      rmSync(join(f.root, "config/studio-wasm-artifacts.json"));
      symlinkSync(join(f.root, "manifest.json"), join(f.root, "config/studio-wasm-artifacts.json"));
    }
    await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl: noNetwork }), /심볼릭 링크|ELOOP/u);
  }
});

test("다운로드 오류·손상·잘린 바이트·초과 스트림은 어떤 산출물도 게시하지 않는다", async (t) => {
  for (const kind of ["http", "corrupt", "short", "oversize", "length", "transport"]) {
    const f = fixture(t);
    let count = 0;
    const fetchImpl = async (url, options) => {
      if (++count === 1) return f.fetchImpl(url, options);
      const artifact = f.manifest.artifacts[1], bytes = f.bytes.get(artifact.assetName);
      if (kind === "http") return new Response(null, { status: 404 });
      if (kind === "transport") throw new Error("offline");
      if (kind === "short") return new Response(bytes.subarray(0, bytes.length - 1));
      if (kind === "oversize") return new Response(Buffer.concat([bytes, Buffer.from([0])]));
      if (kind === "length") return new Response(bytes, { headers: { "content-length": "999999999" } });
      const corrupt = Buffer.from(bytes); corrupt[corrupt.length - 1] ^= 1;
      return new Response(corrupt);
    };
    await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl }), /HTTP 404|SHA-256|크기|offline/u, kind);
    assert.ok(absent(f), kind);
  }
});

test("해시가 맞아도 WASM이 아닌 다운로드를 거부한다", async (t) => {
  const f = fixture(t), artifact = f.manifest.artifacts[0], bytes = Buffer.from("not wasm data");
  artifact.sha256 = sha256(bytes); artifact.byteLength = bytes.length; f.save();
  for (const other of f.manifest.artifacts.slice(1)) f.install(other);
  await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl: async () => new Response(bytes) }), /WASM 헤더/u);
  assert.equal(existsSync(join(f.root, artifact.path)), false);
});

test("잘게 분할된 스트림도 정확한 순서로 고정 버퍼에 담아 검증한다", async (t) => {
  const f = fixture(t);
  const fetchImpl = async (url) => {
    const bytes = f.casBytes.get(new URL(url).pathname.split("/").at(-1));
    return new Response(new ReadableStream({ start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    } }));
  };
  assert.equal((await materializeStudioWasm({ root: f.root, fetchImpl })).created, STUDIO_WASM_ARTIFACTS.length);
});

test("잘린 응답을 미리 할당한 버퍼의 0 바이트로 보충하지 않는다", async (t) => {
  const f = fixture(t), artifact = f.manifest.artifacts[0];
  const bytes = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, 0, 0, 0]);
  artifact.sha256 = sha256(bytes); artifact.byteLength = bytes.length; f.save();
  for (const other of f.manifest.artifacts.slice(1)) f.install(other);
  await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl: async () => new Response(bytes.subarray(0, 8)) }), /크기가 부족/u);
  assert.equal(existsSync(join(f.root, artifact.path)), false);
});

test("R2 CAS 다운로드에서의 모든 HTTP 리다이렉트를 거부하고 게시하지 않는다", async (t) => {
  for (const status of [301, 302, 303, 307, 308]) {
    const f = fixture(t);
    for (const artifact of f.manifest.artifacts.slice(1)) f.install(artifact);
    let calls = 0;
    await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl: async (url) => {
      calls += 1;
      return new Response(null, { status, headers: { location: url } });
    } }), /허용하지 않은 다운로드 리다이렉트/u);
    assert.equal(calls, 1);
    assert.equal(existsSync(join(f.root, f.manifest.artifacts[0].path)), false);
  }
});

test("응답과 본문 읽기의 제한 시간이 지나면 취소하고 게시하지 않는다", async (t) => {
  for (const stallBody of [false, true]) {
    const f = fixture(t);
    let signal;
    const fetchImpl = async (_, options) => {
      signal = options.signal;
      return stallBody ? new Response(new ReadableStream({ start() {} })) : new Promise(() => {});
    };
    await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl, timeoutMs: 20 }), /시간 초과/u);
    assert.equal(signal.aborted, true);
    assert.ok(absent(f));
  }
});

test("첫 다운로드만 시간 초과하면 새 요청으로 산출물 전체를 검증한다", async (t) => {
  const f = fixture(t);
  let firstSignal;
  const result = await materializeStudioWasm({
    root: f.root,
    timeoutMs: 100,
    fetchImpl: (url, options) => {
      if (firstSignal) return f.fetchImpl(url, options);
      firstSignal = options.signal;
      return new Promise(() => {});
    },
  });
  assert.equal(firstSignal.aborted, true);
  assert.equal(result.verified, STUDIO_WASM_ARTIFACTS.length);
});

test("다운로드 도중 소스나 매니페스트가 바뀌면 게시하지 않는다", async (t) => {
  for (const manifestChanged of [false, true]) {
    const f = fixture(t);
    const fetchImpl = async (url, options) => {
      const response = await f.fetchImpl(url, options);
      if (manifestChanged) f.save({ ...f.manifest, storage: { ...f.manifest.storage, pathPrefix: "/changed" } });
      else f.write("crates/studio-wasm64-fast-kernels/src/lib.rs", "changed\n");
      return response;
    };
    await assert.rejects(materializeStudioWasm({ root: f.root, fetchImpl }), /매니페스트가 변경|현재 소스가/u);
    assert.ok(absent(f));
  }
});

test("동시 작업자가 게시한 정상 파일을 보존하고 새 파일만 원자적으로 생성한다", async (t) => {
  const f = fixture(t);
  const fetchImpl = async (url, options) => {
    f.install(f.manifest.artifacts[0]);
    return f.fetchImpl(url, options);
  };
  const result = await materializeStudioWasm({ root: f.root, fetchImpl });
  assert.equal(result.created, STUDIO_WASM_ARTIFACTS.length - 1);
  assert.equal(result.verified, STUDIO_WASM_ARTIFACTS.length);
});

test("명령행의 알 수 없는 옵션과 잘못된 제한 시간·동시 실행 수를 거부한다", async (t) => {
  const f = fixture(t);
  await assert.rejects(main(["--skip-integrity"]), /사용법/u);
  for (const timeoutMs of [0, -1, 30_001, Infinity, 1.5]) {
    await assert.rejects(materializeStudioWasm({ root: f.root, timeoutMs, fetchImpl: noNetwork }), /제한 시간/u);
  }
  for (const concurrency of [0, -1, 17, Infinity, 1.5]) {
    await assert.rejects(materializeStudioWasm({ root: f.root, concurrency, fetchImpl: noNetwork }), /동시 실행 수/u);
  }
});

test("일시적 504·429 응답은 재시도해 복구하고 404는 즉시 중단한다", async (t) => {
  const f = fixture(t);
  const targetCasFile = `${f.manifest.artifacts[0].sha256}.wasm`;
  const attemptsByAsset = new Map();
  const transientFetch = async (url, options) => {
    const casFileName = String(url).split("/").at(-1);
    const n = (attemptsByAsset.get(casFileName) ?? 0) + 1;
    attemptsByAsset.set(casFileName, n);
    if (casFileName === targetCasFile && n <= 2) {
      return new Response(null, { status: n === 1 ? 504 : 429 });
    }
    return f.fetchImpl(url, options);
  };
  const ok = await materializeStudioWasm({ root: f.root, fetchImpl: transientFetch, timeoutMs: 80 });
  assert.equal(ok.verified, STUDIO_WASM_ARTIFACTS.length);
  assert.equal(attemptsByAsset.get(targetCasFile), 3);

  const persistent = fixture(t);
  for (const artifact of persistent.manifest.artifacts.slice(1)) persistent.install(artifact);
  let sticky504Calls = 0;
  await assert.rejects(
    materializeStudioWasm({
      root: persistent.root,
      timeoutMs: 80,
      fetchImpl: async () => {
        sticky504Calls += 1;
        return new Response(null, { status: 504 });
      },
    }),
    /HTTP 504/u,
  );
  assert.equal(sticky504Calls, 4);

  const notFound = fixture(t);
  for (const artifact of notFound.manifest.artifacts.slice(1)) notFound.install(artifact);
  let calls404 = 0;
  await assert.rejects(
    materializeStudioWasm({
      root: notFound.root,
      timeoutMs: 80,
      fetchImpl: async () => {
        calls404 += 1;
        return new Response(null, { status: 404 });
      },
    }),
    /HTTP 404/u,
  );
  assert.equal(calls404, 1);
});

test("전송 연결 시간 초과와 연결 끊김은 재시도하되 인증서 오류는 즉시 중단한다", async (t) => {
  const f = fixture(t);
  const errors = [
    Object.assign(new Error("connect timed out"), { code: "UND_ERR_CONNECT_TIMEOUT" }),
    new AggregateError([Object.assign(new Error("connection reset"), { code: "ECONNRESET" })]),
  ];
  let attempts = 0;
  const result = await materializeStudioWasm({
    root: f.root,
    timeoutMs: 100,
    fetchImpl: async (url, options) => {
      const cause = errors[attempts++];
      if (cause) throw new TypeError("fetch failed", { cause });
      return f.fetchImpl(url, options);
    },
  });
  assert.equal(result.verified, STUDIO_WASM_ARTIFACTS.length);
  assert.equal(attempts, STUDIO_WASM_ARTIFACTS.length + errors.length);

  const invalid = fixture(t);
  for (const artifact of invalid.manifest.artifacts.slice(1)) invalid.install(artifact);
  let calls = 0;
  await assert.rejects(materializeStudioWasm({
    root: invalid.root,
    timeoutMs: 100,
    fetchImpl: async () => {
      calls += 1;
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error("bad certificate"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" }),
      });
    },
  }), /fetch failed/u);
  assert.equal(calls, 1);
});

test("다운로드는 최대 동시 실행 수 4로 제한되고 실패 시 진행 중인 형제 요청을 중단한다", async (t) => {
  const f = fixture(t);
  let active = 0;
  let maxActive = 0;
  const completed = [];
  const result = await materializeStudioWasm({
    root: f.root,
    fetchImpl: async (url, options) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 12));
      active -= 1;
      completed.push(new URL(url).pathname.split("/").at(-1));
      return f.fetchImpl(url, options);
    },
  });
  assert.equal(result.created, STUDIO_WASM_ARTIFACTS.length);
  assert.equal(maxActive, 4);
  assert.equal(completed.length, STUDIO_WASM_ARTIFACTS.length);

  const abortedFixture = fixture(t);
  const signals = [];
  await assert.rejects(
    materializeStudioWasm({
      root: abortedFixture.root,
      timeoutMs: 500,
      fetchImpl: async (url, options) => {
        signals.push(options.signal);
        if (signals.length === 1) {
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 10));
          return new Response(null, { status: 404 });
        }
        return new Promise((_, reject) => {
          options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
        });
      },
    }),
    /HTTP 404/u,
  );
  assert.equal(signals.length >= 2, true);
  assert.ok(signals.every((signal) => signal.aborted));
  assert.ok(absent(abortedFixture));
});

test("accept-encoding: br 응답의 압축 전송과 비정상 헤더·크기를 정확히 검증한다", async (t) => {
  const f = fixture(t);
  const artifact = f.manifest.artifacts[0];
  const raw = Buffer.concat([Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]), Buffer.alloc(4096, 0x41)]);
  artifact.sha256 = sha256(raw);
  artifact.byteLength = raw.byteLength;
  f.save();
  for (const other of f.manifest.artifacts.slice(1)) f.install(other);
  const compressed = brotliCompressSync(raw);
  assert.ok(compressed.byteLength < raw.byteLength);

  const server = createServer((req, res) => {
    assert.equal(req.headers["accept-encoding"], "br");
    res.writeHead(200, {
      "content-type": "application/wasm",
      "content-encoding": "br",
      "content-length": String(compressed.byteLength),
    });
    res.end(compressed);
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  (t.onTestFinished ?? t.after.bind(t))(() => server.close());
  const { port } = server.address();

  const result = await materializeStudioWasm({
    root: f.root,
    fetchImpl: (url, options) => globalThis.fetch(`http://127.0.0.1:${port}${new URL(url).pathname}`, options),
  });
  assert.equal(result.created, 1);
  assert.ok(readFileSync(join(f.root, artifact.path)).equals(raw));

  for (const headers of [
    { "content-encoding": "gzip", "content-length": String(raw.byteLength) },
    { "content-encoding": "br", "content-length": "999999999" },
    { "content-encoding": "br", "content-length": "0" },
  ]) {
    const bad = fixture(t);
    for (const other of bad.manifest.artifacts.slice(1)) bad.install(other);
    await assert.rejects(
      materializeStudioWasm({
        root: bad.root,
        fetchImpl: async () => new Response(bad.bytes.get(bad.manifest.artifacts[0].assetName), { headers }),
      }),
      /허용하지 않은 다운로드 인코딩|다운로드 크기가 고정값과 다릅니다/u,
    );
    assert.equal(existsSync(join(bad.root, bad.manifest.artifacts[0].path)), false);
  }
});
