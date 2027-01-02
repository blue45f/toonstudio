import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import {
  buildBaselineFromScan,
  evaluateScanAgainstBaseline,
  main,
  scanFiles,
  validateBaseline,
} from "./check-security-regressions.mjs";
import { isKnownNonSecretConfigLiteral } from "./security-regression-local-guards.mjs";

function makeTempRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-sec-ratchet-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  return dir;
}

function writeRel(root, rel, content) {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
  return rel;
}

function runMain(args) {
  const logs = [];
  const errors = [];
  const code = main(args, { log: (s) => logs.push(s), error: (s) => errors.push(s) });
  return { code, stdout: logs.join("\n"), stderr: errors.join("\n") };
}

test("10개 규칙 양성(차단) 및 음성(정상 통과) 픽스처를 정확히 판정한다", (t) => {
  const root = makeTempRepo(t);
  const cases = [
    ["js-dom-xss-sink", "apps/web/src/bad-xss.ts", 'el.innerHTML = userInput;\nel.outerHTML += x;\ndocument.write(x);\nconst fn = new Function("return 1");\neval(code);\n', "apps/web/src/ok-xss.ts", '// el.innerHTML = x\nconst msg = "eval() 금지";\nclass Curve { eval(p: number): number { return p; } }\n'],
    ["js-shell-injection", "scripts/bad-sh.mjs", 'execSync(`ls ${dir}`);\nexecSync("cmd " + x);\nspawn("ls", [], { shell: true });\n', "scripts/ok-sh.mjs", 'execFileSync("ls", [dir]);\nexec("gh", ["api", `-H`, `X-Ver: ${v}`]);\n'],
    ["js-postmessage-wildcard", "apps/web/src/bad-pm.ts", 'window.parent.postMessage(payload, "*");\n', "apps/web/src/ok-pm.ts", 'window.parent.postMessage(payload, targetOrigin);\n'],
    ["js-wasm-free-before-zero", "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-wasm.ts", "wasm_free(ptr);\nconst next = wasm_alloc(16);\n", "apps/web/src/domains/creator/wasm64/runtime-bridge/ok-wasm.ts", "wasm_free(ptr);\nptr = 0;\nconst next = wasm_alloc(16);\n"],
    ["js-decompression-stream-unbounded", "packages/fmt/src/bad-zip.ts", 'const MAX_RETRY = 3;\nconst ds = new DecompressionStream("deflate-raw");\n', "packages/fmt/src/ok-zip.ts", 'const maxEntryUncompressedBytes = 1024;\nconst ds = new DecompressionStream("deflate-raw");\nconst reader = ds.readable.getReader();\nlet total = 0;\nwhile (true) { const item = await reader.read(); if (item.done) break; total += item.value.byteLength; if (total > maxEntryUncompressedBytes) throw new Error("limit"); }\n'],
    ["rust-cleartext-logging", "crates/sample/src/bad_log.rs", 'fn f(password: &str) { tracing::info!(password = %password); }\n', "crates/sample/src/ok_log.rs", 'fn f() { tracing::info!("ok"); }\n#[cfg(test)]\nmod tests { fn t(token: &str) { println!("{token}"); } }\n'],
    ["rust-hardcoded-crypto-literal", "crates/sample/src/bad_key.rs", 'const API_SECRET: &str = "0123456789abcdef0123456789abcdef";\n', "crates/sample/src/ok_key.rs", 'const SHORT_IV: [u8; 4] = [1, 2, 3, 4];\n#[cfg(test)]\nmod t;\n#[cfg(test)]\nconst TEST_KEY: &str = "0123456789abcdef0123456789abcdef";\n'],
    ["rust-cookie-plaintext-fallback", "crates/toonstudio-core-api/src/bad_cookie.rs", "let w = encrypt_session_cookie_token(&jwt, &sec).unwrap_or(jwt);\n", "crates/toonstudio-core-api/src/ok_cookie.rs", "let w = encrypt_session_cookie_token(&jwt, &sec)?;\n"],
    ["workflow-unpinned-action", ".github/workflows/bad.yml", "steps:\n  - uses: actions/checkout@v4\n", ".github/workflows/ok.yml", "steps:\n  - uses: ./.github/actions/local\n  - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v4\n"],
  ];

  const files = [];
  for (const [, badPath, badCode, okPath, okCode] of cases) {
    files.push(writeRel(root, badPath, badCode), writeRel(root, okPath, okCode));
  }
  // #[cfg(test)] 단일 선언 및 문자 리터럴('{')·raw string 이후의 프로덕션 코드는 반드시 검출해야 한다.
  files.push(
    writeRel(root, "crates/toonstudio-core-api/src/after_cfg.rs", '#[cfg(test)]\nmod t;\nconst LEAK_SECRET: &str = "0123456789abcdef0123456789abcdef";\n'),
    writeRel(root, "crates/sample/src/after_char_brace.rs", '#[cfg(test)]\nmod t { fn f() { let _c = \'{\'; let _r = r#"{"#; } }\npub fn leak(password: &str) { println!("{password}"); }\n'),
  );
  // rust-server-unsafe-forbid 양성(unsafe impl + 주석/타 섹션 우회)/음성
  files.push(
    writeRel(root, "crates/toonstudio-bad/Cargo.toml", '[package]\nname = "toonstudio-bad"\n[lints.rust]\n# unsafe_code = "forbid"\n[lints.clippy]\nunsafe_code = "forbid"\n'),
    writeRel(root, "crates/toonstudio-bad/src/lib.rs", "pub struct Foo;\nunsafe impl Send for Foo {}\n"),
    writeRel(root, "crates/toonstudio-good/src/lib.rs", "#![forbid(unsafe_code)]\npub fn x() {}\n"),
    writeRel(root, "crates/toonstudio-cargo/Cargo.toml", '[package]\nname = "toonstudio-cargo"\n[lints.rust]\nunsafe_code = "forbid"\n'),
    writeRel(root, "crates/toonstudio-cargo/src/lib.rs", "pub fn ok() {}\n"),
    // Track 10-3 정밀화 회귀: wasm 선초기화·환경변수/설정 키 이름·maxRawBytes/expectedBytes
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/ok-prezero.ts", "const prev = slot.ptr;\nslot.ptr = 0;\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-let-other.ts", "let other = 0;\nwasm_free(ptr);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-assign-other.ts", "other = 0;\nwasm_free(ptr);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-wrong-owner.ts", "other.ptr = 0;\nwasm_free(slot.ptr);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "crates/sample/src/ok_env_setting.rs", 'const ENV_SECRET_ACCESS_KEY: &str = "TOONSTUDIO_RUST_DB_R2_SECRET_ACCESS_KEY";\nconst PAID_OPERATIONS_SETTING_KEY: &str = "paid_operations_enabled";\n'),
    writeRel(root, "crates/sample/src/bad_env_secret.rs", 'const ENV_SECRET: &str = "0123456789abcdef0123456789abcdef";\n'),
    writeRel(root, "crates/sample/src/bad_setting_secret.rs", 'const ENCRYPTION_SETTING_KEY: &str = "0123456789abcdef0123456789abcdef";\n'),
    writeRel(root, "apps/web/src/ok-decomp-raw.ts", 'const maxRawBytes = 1024;\nconst ds = new DecompressionStream("deflate");\nconst reader = ds.readable.getReader();\nlet total = 0;\nwhile (true) { const item = await reader.read(); if (item.done) break; total += item.value.byteLength; if (total > maxRawBytes) throw new Error("limit"); }\n'),
    writeRel(root, "apps/web/src/ok-decomp-expected.ts", 'const expectedBytes = 2048;\nconst ds = new DecompressionStream("deflate");\nconst reader = ds.readable.getReader();\nlet written = 0;\nwhile (true) { const { done, value } = await reader.read(); if (done) break; if (written + value.byteLength > expectedBytes) throw new Error("limit"); written += value.byteLength; }\n'),
    writeRel(root, "apps/web/src/bad-decomp-response.ts", 'const ds = new DecompressionStream("deflate");\nconst buf = new Response(ds.readable).arrayBuffer();\n'),
  );

  files.push(
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-delete-unrelated.ts", "const prev = slot.ptr;\nother.delete(key);\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-capacity-only.ts", "const prev = slot.ptr;\nslot.capacity = 0;\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-index-unrelated.ts", "const prev = slot.ptr;\nother[key] = 0;\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-prefix-zero.ts", "const prev = slot.ptr;\nslot.ptr = 0x10;\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-conditional-clear.ts", "const prev = slot.ptr;\nif (condition) {\nslot.ptr = 0;\n}\nwasm_free(prev);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-post-capacity.ts", "wasm_free(slot.ptr);\nslot.capacity = 0;\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/ok-map-clear.ts", "const slot = slots.get(key);\nslots.delete(key);\nwasm_free(slot.ptr);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/bad-map-other-key.ts", "const slot = slots.get(key);\nslots.delete(otherKey);\nwasm_free(slot.ptr);\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "apps/web/src/domains/creator/wasm64/runtime-bridge/ok-index-clear.ts", "let slot = state.slots[index];\nconst prev = slot?.ptr ?? 0;\nstate.slots[index] = { ptr: 0, capacity: 0 };\nwasm_free(ptrArgOf(state, prev));\nconst next = wasm_alloc(16);\n"),
    writeRel(root, "crates/sample/src/bad_uppercase_env_hex.rs", 'const ENV_SECRET_KEY: &str = "ABCDEF0123456789ABCDEF0123456789";\n'),
    writeRel(root, "crates/sample/src/bad_lowercase_setting_hex.rs", 'const ENCRYPTION_SETTING_KEY: &str = "abcdef0123456789abcdef0123456789";\n'),
    writeRel(root, "apps/web/src/bad-decomp-unused-bound.ts", 'const expectedBytes = 64;\nconst ds = new DecompressionStream("deflate");\nconst raw = await new Response(ds.readable).arrayBuffer();\n'),
    writeRel(root, "apps/web/src/bad-decomp-other-stream.ts", 'const maxRawBytes = 64;\nconst a = new DecompressionStream("deflate");\nconst reader = a.readable.getReader();\nlet total = 0;\nwhile (true) { const item = await reader.read(); if (item.done) break; total += item.value.byteLength; if (total > maxRawBytes) throw new Error("limit"); }\nconst b = new DecompressionStream("deflate");\nconst raw = await new Response(b.readable).arrayBuffer();\n'),
  );

  const scan = scanFiles(root, files);
  for (const [ruleId, badPath, , okPath] of cases) {
    assert.ok((scan[ruleId].files[badPath] ?? 0) > 0, `${ruleId} 양성 누락: ${badPath}`);
    assert.equal(scan[ruleId].files[okPath] ?? 0, 0, `${ruleId} 음성 오탐: ${okPath}`);
  }
  assert.equal(scan["js-dom-xss-sink"].files["apps/web/src/bad-xss.ts"], 5);
  assert.equal(scan["js-shell-injection"].files["scripts/bad-sh.mjs"], 3);
  assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/toonstudio-core-api/src/after_cfg.rs"], 1);
  assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/sample/src/ok_env_setting.rs"] ?? 0, 0);
  assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/sample/src/bad_env_secret.rs"], 1);
  assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/sample/src/bad_setting_secret.rs"], 1);
  assert.equal(scan["rust-cleartext-logging"].files["crates/sample/src/after_char_brace.rs"], 1);
  assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/ok-prezero.ts"] ?? 0, 0);
  assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/bad-let-other.ts"], 1);
  assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/bad-assign-other.ts"], 1);
  assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/bad-wrong-owner.ts"], 1);
  assert.equal(scan["js-decompression-stream-unbounded"].files["apps/web/src/ok-decomp-raw.ts"] ?? 0, 0);
  assert.equal(scan["js-decompression-stream-unbounded"].files["apps/web/src/ok-decomp-expected.ts"] ?? 0, 0);
  assert.equal(scan["js-decompression-stream-unbounded"].files["apps/web/src/bad-decomp-response.ts"], 1);
  for (const name of ["bad-delete-unrelated", "bad-capacity-only", "bad-index-unrelated", "bad-prefix-zero", "bad-post-capacity", "bad-map-other-key", "bad-conditional-clear"]) {
    assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/" + name + ".ts"], 1, name);
  }
  for (const name of ["ok-map-clear", "ok-index-clear"]) {
    assert.equal(scan["js-wasm-free-before-zero"].files["apps/web/src/domains/creator/wasm64/runtime-bridge/" + name + ".ts"] ?? 0, 0, name);
  }
  for (const name of ["bad_uppercase_env_hex", "bad_lowercase_setting_hex"]) {
    assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/sample/src/" + name + ".rs"], 1, name);
  }
  assert.equal(isKnownNonSecretConfigLiteral("PAID_OPERATIONS_SETTING_KEY", "paid_operations_enabled"), true);
  assert.equal(isKnownNonSecretConfigLiteral("PAID_OPERATIONS_SETTING_KEY", "abcdef0123456789"), false);
  assert.equal(isKnownNonSecretConfigLiteral("ENCRYPTION_SETTING_KEY", "deadbeef01234567"), false);
  for (const name of ["bad-decomp-unused-bound", "bad-decomp-other-stream"]) {
    assert.equal(scan["js-decompression-stream-unbounded"].files["apps/web/src/" + name + ".ts"], 1, name);
  }
  assert.equal(scan["rust-server-unsafe-forbid"].files["crates/toonstudio-bad/src/lib.rs"], 2);
  assert.equal(scan["rust-server-unsafe-forbid"].files["crates/toonstudio-good/src/lib.rs"] ?? 0, 0);
  assert.equal(scan["rust-server-unsafe-forbid"].files["crates/toonstudio-cargo/src/lib.rs"] ?? 0, 0);
});

test("단방향 래칫: 증가 차단, 미등록 파일 차단, --tighten 하향, 재초기화·변조 거부", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "apps/web/src/sink.ts", "a.innerHTML = x;\nb.innerHTML = y;\n");
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["commit", "-qm", "init"], { cwd: root });

  // 최초 기준선 생성 성공
  const created = runMain(["--write-baseline", "--root", root]);
  assert.equal(created.code, 0, created.stderr);
  const baselinePath = join(root, "config/security-regression-ratchet.json");
  const initial = JSON.parse(readFileSync(baselinePath, "utf8"));
  assert.equal(initial.rules["js-dom-xss-sink"].files[rel], 2);

  // 기준선 파일 커밋 후 재초기화 거부
  execFileSync("git", ["add", "config/security-regression-ratchet.json"], { cwd: root });
  execFileSync("git", ["commit", "-qm", "baseline"], { cwd: root });
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 1);

  // 기존 파일 위반 증가 차단
  writeRel(root, rel, "a.innerHTML = x;\nb.innerHTML = y;\nc.innerHTML = z;\n");
  assert.equal(runMain(["--all", "--root", root]).code, 1);

  // 미등록 신규 파일 위반 차단
  writeRel(root, rel, "a.innerHTML = x;\n");
  const added = writeRel(root, "apps/web/src/new-sink.ts", "d.innerHTML = z;\n");
  assert.equal(runMain(["--all", "--root", root]).code, 1);
  rmSync(join(root, added));

  // --tighten 으로 하향 잠금
  const tightened = runMain(["--tighten", "--root", root]);
  assert.equal(tightened.code, 0, tightened.stderr);
  const after = JSON.parse(readFileSync(baselinePath, "utf8"));
  assert.equal(after.rules["js-dom-xss-sink"].files[rel], 1);

  // 수동 증가 변조 차단
  after.rules["js-dom-xss-sink"].files[rel] = 5;
  after.rules["js-dom-xss-sink"].total = 5;
  writeFileSync(baselinePath, JSON.stringify(after, null, 2), "utf8");
  const tampered = runMain(["--all", "--root", root]);
  assert.equal(tampered.code, 1);
  assert.match(tampered.stderr, /변조 감지/u);
});

test("rust-server-unsafe-forbid는 하드 상한 0으로 기준선 예외가 불가능하다", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "crates/toonstudio-api/src/lib.rs", "pub fn boom() { unsafe { } }\n");
  const scan = scanFiles(root, [rel]);
  const emptyBaseline = buildBaselineFromScan(scan);
  assert.equal(emptyBaseline.rules["rust-server-unsafe-forbid"].total, 0);
  const result = evaluateScanAgainstBaseline(scan, emptyBaseline);
  assert.ok(result.violations.some((v) => v.rule === "rust-server-unsafe-forbid" && v.hardZero));

  const forged = structuredClone(emptyBaseline);
  forged.rules["rust-server-unsafe-forbid"].files[rel] = 2;
  assert.throws(() => validateBaseline(forged), /하드 상한 0/u);
});

test("스테이징 검사는 작업트리 대신 인덱스 스냅샷을 검사한다", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "apps/web/src/synthetic.ts", "const safe = 1;\n");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("add", "--", rel); git("commit", "-qm", "init");
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 0);
  const baselineRel = "config/security-regression-ratchet.json";
  git("add", "--", baselineRel);
  assert.equal(runMain(["--staged", "--root", root]).code, 0, "최초 기준선 스테이징은 허용한다");
  git("commit", "-qm", "baseline");

  writeRel(root, rel, "el.innerHTML = syntheticInput;\n");
  git("add", "--", rel);
  writeRel(root, rel, "const safe = 1;\n");
  const state = git("status", "--porcelain");
  assert.equal(runMain(["--staged", "--root", root]).code, 1, "스테이징 위반을 차단해야 한다");
  assert.equal(git("status", "--porcelain"), state, "작업트리와 인덱스가 바뀌지 않아야 한다");
  rmSync(join(root, rel));
  assert.equal(runMain(["--staged", "--root", root]).code, 1, "작업트리 파일 삭제로 인덱스 위반을 숨길 수 없다");

  writeRel(root, rel, "const safe = 2;\n"); git("add", "--", rel);
  writeRel(root, rel, "el.innerHTML = syntheticInput;\n");
  assert.equal(runMain(["--staged", "--root", root]).code, 0, "스테이징 정상 변경을 오탐하면 안 된다");
  assert.equal(runMain(["--all", "--root", root]).code, 1, "전체 검사는 기존 작업트리 동작을 유지한다");
});

test("스테이징 기준선 증가와 삭제를 작업트리 상태와 무관하게 거부한다", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "apps/web/src/sink.ts", "const safe = 1;\n");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("add", "--", rel); git("commit", "-qm", "init");
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 0);
  const baselineRel = "config/security-regression-ratchet.json";
  git("add", "--", baselineRel); git("commit", "-qm", "baseline");
  const original = readFileSync(join(root, baselineRel), "utf8");
  const inflated = JSON.parse(original);
  inflated.rules["js-dom-xss-sink"].files[rel] = 1;
  inflated.rules["js-dom-xss-sink"].total = 1;
  writeRel(root, baselineRel, JSON.stringify(inflated)); git("add", "--", baselineRel);
  writeRel(root, baselineRel, original);
  writeRel(root, rel, "el.innerHTML = syntheticInput;\n"); git("add", "--", rel);
  writeRel(root, rel, "const safe = 1;\n");
  const result = runMain(["--staged", "--root", root]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /변조 감지/u);
  git("restore", "--staged", "--", baselineRel, rel);
  git("rm", "--cached", "--", baselineRel);
  assert.equal(runMain(["--staged", "--root", root]).code, 2, "인덱스 기준선 삭제는 실패해야 한다");
});

test("Rust 인덱스 동반 lib/Cargo 정책과 변경·삭제·이름 이동을 검사한다", (t) => {
  const root = makeTempRepo(t);
  const cargo = writeRel(root, "crates/toonstudio-synthetic/Cargo.toml", '[package]\nname = "toonstudio-synthetic"\n[lints.rust]\nunsafe_code = "forbid"\n');
  const lib = writeRel(root, "crates/toonstudio-synthetic/src/lib.rs", "pub fn safe() {}\n");
  const old = writeRel(root, "apps/web/src/old.ts", "const safe = 1;\n");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("add", "--", cargo, lib, old); git("commit", "-qm", "init");
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 0);
  const baselineRel = "config/security-regression-ratchet.json";
  git("add", "--", baselineRel); git("commit", "-qm", "baseline");

  // 정상 lib 변경과 작업트리의만 Cargo 손상은 스테이징 오탐이 되면 안 된다.
  writeRel(root, lib, "pub fn safe2() {}\n"); git("add", "--", lib);
  const cargoText = readFileSync(join(root, cargo), "utf8");
  writeRel(root, cargo, '[package]\nname = "toonstudio-synthetic"\n');
  assert.equal(runMain(["--staged", "--root", root]).code, 0);
  // Cargo 정책의 스테이징 삭제는 작업트리 복원으로 숨길 수 없다.
  git("rm", "-f", "--", cargo); writeRel(root, cargo, cargoText);
  assert.equal(runMain(["--staged", "--root", root]).code, 1);
  git("restore", "--staged", "--worktree", "--", cargo, lib);

  git("mv", "--", old, "apps/web/src/renamed.ts");
  writeRel(root, "apps/web/src/renamed.ts", "el.innerHTML = syntheticInput;\n");
  git("add", "--", "apps/web/src/renamed.ts");
  writeRel(root, "apps/web/src/renamed.ts", "const safe = 1;\n");
  assert.equal(runMain(["--staged", "--root", root]).code, 1);
  git("restore", "--staged", "--worktree", "--", old, "apps/web/src/renamed.ts");
  git("rm", "--", old);
  assert.equal(runMain(["--staged", "--root", root]).code, 0, "일반 파일 삭제는 허용한다");
});

test("충돌 상태 인덱스는 정상 스테이징으로 처리하지 않는다", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "apps/web/src/synthetic.ts", "const safe = 1;\n");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("add", "--", rel); git("commit", "-qm", "init");
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 0);
  git("add", "--", "config/security-regression-ratchet.json"); git("commit", "-qm", "baseline");
  const branch = git("branch", "--show-current").trim();
  git("switch", "-qc", "synthetic-side");
  writeRel(root, rel, "const safe = 2;\n"); git("add", "--", rel); git("commit", "-qm", "side");
  git("switch", "-q", branch);
  writeRel(root, rel, "const safe = 3;\n"); git("add", "--", rel); git("commit", "-qm", "main");
  assert.throws(() => git("merge", "--no-edit", "synthetic-side"));
  assert.equal(runMain(["--staged", "--root", root]).code, 2);
});


test("스테이징 블롭을 읽을 수 없는 경우 작업트리로 폴백하지 않는다", (t) => {
  const root = makeTempRepo(t);
  const rel = writeRel(root, "apps/web/src/synthetic.ts", "const safe = 1;\n");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("add", "--", rel); git("commit", "-qm", "init");
  assert.equal(runMain(["--write-baseline", "--root", root]).code, 0);
  git("add", "--", "config/security-regression-ratchet.json"); git("commit", "-qm", "baseline");
  const absentOid = "1".repeat(40);
  git("update-index", "--add", "--cacheinfo", `100644,${absentOid},${rel}`);
  assert.equal(runMain(["--staged", "--root", root]).code, 2);
});
