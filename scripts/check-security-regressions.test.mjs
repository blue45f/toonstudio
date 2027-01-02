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
    ["js-decompression-stream-unbounded", "packages/fmt/src/bad-zip.ts", 'const MAX_RETRY = 3;\nconst ds = new DecompressionStream("deflate-raw");\n', "packages/fmt/src/ok-zip.ts", 'const maxEntryUncompressedBytes = 1024;\nconst ds = new DecompressionStream("deflate-raw");\n'],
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
  );

  const scan = scanFiles(root, files);
  for (const [ruleId, badPath, , okPath] of cases) {
    assert.ok((scan[ruleId].files[badPath] ?? 0) > 0, `${ruleId} 양성 누락: ${badPath}`);
    assert.equal(scan[ruleId].files[okPath] ?? 0, 0, `${ruleId} 음성 오탐: ${okPath}`);
  }
  assert.equal(scan["js-dom-xss-sink"].files["apps/web/src/bad-xss.ts"], 5);
  assert.equal(scan["js-shell-injection"].files["scripts/bad-sh.mjs"], 3);
  assert.equal(scan["rust-hardcoded-crypto-literal"].files["crates/toonstudio-core-api/src/after_cfg.rs"], 1);
  assert.equal(scan["rust-cleartext-logging"].files["crates/sample/src/after_char_brace.rs"], 1);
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
