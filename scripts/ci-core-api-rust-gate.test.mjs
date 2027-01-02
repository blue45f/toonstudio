import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fixtureGitEnvironment } from "./ci-checkout-test-helpers.mjs";
import { verifyIntegrationInventory } from "./verify-core-api-integration-inventory.mjs";
import { coreApiRustTestPackages } from "./core-api-rust-test-packages.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const lane = workflow.match(/^ {2}typecheck:\n([\s\S]*?)(?=^ {2}[a-z][a-z0-9-]*:|$(?![\s\S]))/mu)?.[1];
assert.ok(lane);
function step(name) {
  const body = lane.split(/(?=^ {6}- )/mu).find((entry) => entry.startsWith(`      - name: ${name}\n`));
  assert.ok(body, `Missing Core API CI step: ${name}`);
  return body;
}
function command(name) {
  const lines = step(name).split("\n"), index = lines.indexOf("        run: |");
  assert.ok(index >= 0);
  return lines.slice(index + 1).filter((line) => line.startsWith("          ")).map((line) => line.slice(10)).join("\n");
}

function withRepository(run) {
  const directory = mkdtempSync(join(tmpdir(), "ci-core-api-rust-"));
  const repository = join(directory, "repo"), runner = join(directory, "runner");
  mkdirSync(repository); mkdirSync(runner);
  const env = fixtureGitEnvironment(directory);
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: repository, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const commit = () => {
    git("add", "--all");
    git("-c", "user.name=CI Fixture", "-c", "user.email=ci-fixture@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  const write = (path, contents = "fixture\n") => {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  };
  git("init", "--quiet");
  const base = commit();
  try { return run({ directory, repository, runner, env, git, commit, write, base }); }
  finally { rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

function detect(fixture, event = "pull_request", base = fixture.base, wetMixBase = base) {
  const output = join(fixture.runner, "output");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-c", command("Detect Core API Rust changes")], {
    cwd: fixture.repository, env: {
      ...fixture.env, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output, RUNNER_TEMP: fixture.runner,
      API_PR_BASE_SHA: event === "pull_request" ? base : "",
      API_PUSH_BASE_SHA: event === "push" ? base : "",
      WET_MIX_PUSH_BASE_SHA: event === "push" ? wetMixBase : "",
      API_MERGE_BASE_SHA: event === "merge_group" ? base : "",
    }, encoding: "utf8", timeout: 10000,
  });
  const actual = readFileSync(output, "utf8");
  const outputLines = actual.split("\n").filter(Boolean);
  if (result.status === 0) assert.match(actual, /^required=(true|false)\nwet_mix_required=(true|false)\n$/u);
  return { ...result, output: outputLines[0] ? `${outputLines[0]}\n` : "", wetMixRequired: outputLines[1] };
}

test("Core API Rust runs once in the existing protected typecheck job, after the existing Node install", () => {
  assert.match(lane, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.match(lane, /^ {4}timeout-minutes: 45$/mu);
  assert.match(lane, /fetch-depth: 0/u);
  assert.match(lane, /id: application-typecheck\n {8}timeout-minutes: 30/u);
  assert.ok(lane.indexOf("pnpm install --frozen-lockfile") < lane.indexOf("Core API Rust integration inventory and tests"));
  assert.ok(lane.includes("scripts/ci-core-api-rust-gate.test.mjs"));
  assert.match(step("Core API Rust toolchain"), /^ {8}if: steps\.core-api-rust-changes\.outputs\.required == 'true' \|\| steps\.core-api-rust-changes\.outputs\.wet_mix_required == 'true'$/mu);
  const stepTitles = ["Restore Core API Cargo cache", "Core API Rust integration inventory and tests"];
  for (const title of stepTitles) assert.match(step(title), /^ {8}if: steps\.core-api-rust-changes\.outputs\.required == 'true'$/mu);
  assert.match(step("Core API Rust integration inventory and tests"), /timeout-minutes: 15/u);
  assert.match(step("Core API Rust integration inventory and tests"), /CARGO_BUILD_JOBS: '2'/u);
  assert.match(step("Restore Core API Cargo cache"), /key: core-api-rust-v1-1\.97-/u);
  assert.match(step("Save Core API Cargo cache on main"), /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/u);
  assert.doesNotMatch(step("Core API Rust integration inventory and tests"), /continue-on-error|\|\| true|set \+e|secrets\./u);
  assert.match(workflow, /name: Core Vello text and WASM provenance/u);
});

test("scoped selector runs for source, transitive crates, contracts and test policy; unrelated changes skip", () => {
  withRepository((f) => {
    for (const path of [
      "crates/toonstudio-core-api/tests/integration/main.rs", "crates/toonstudio-core-api/src/lib.rs",
      "crates/toonstudio-crypto-tls/src/lib.rs", "crates/toonstudio-db-ops/src/lib.rs", "crates/toonstudio-media-codecs/src/lib.rs", "crates/toonstudio-outbound-http/src/lib.rs", "crates/toonstudio-rust-db/src/lib.rs", "crates/toonstudio-yjs-wire/src/lib.rs", "crates/studio-ai-stream-gateway/src/lib.rs",
      "crates/studio-crdt-sync-kernel/src/lib.rs", "crates/studio-llm-hybrid-store/src/lib.rs",
      "crates/studio-realtime-data-plane/src/lib.rs", "crates/studio-unified-fabric/src/lib.rs",
      "crates/studio-glb-envelope/src/lib.rs", "crates/Cargo.lock", "crates/.cargo/config.toml",
      "apps/api/src/modules/production-collaboration/fixture.ts", "packages/contracts/src/fixture.ts",
      "deploy/core-api/entrypoint.sh", "deploy/trust/supabase-prod-ca-2021.crt",
      "apps/api/src/platform/database/migrations/fixture.sql", "scripts/replay-api-contract-diff.mjs", "pnpm-lock.yaml",
      "scripts/verify-core-api-integration-inventory.mjs", "scripts/core-api-rust-test-packages.mjs",
      "scripts/ci-native-lane-anchor.mjs", "scripts/ci-native-lane-anchor.test.mjs", ".github/workflows/ci.yml",
    ]) {
      const base = f.git("rev-parse", "HEAD");
      f.write(path); f.commit();
      const hit = detect(f, "pull_request", base);
      assert.equal(hit.status, 0, hit.stderr); assert.equal(hit.output, "required=true\n", path);
    }
    for (const path of ["docs/unrelated.md", "apps/web/src/fixture.ts", "crates/studio-engine-vello/src/text.rs"]) {
      const base = f.git("rev-parse", "HEAD");
      f.write(path); f.commit();
      assert.equal(detect(f, "pull_request", base).output, "required=false\n", path);
    }
    const path = "crates/toonstudio-core-api/src/moved.rs";
    f.write(path); const beforeRename = f.commit();
    renameSync(join(f.repository, path), join(f.repository, "docs/moved.rs")); f.commit();
    assert.equal(detect(f, "pull_request", beforeRename).output, "required=true\n");
    f.write(path); const beforeDelete = f.commit();
    rmSync(join(f.repository, path)); f.commit();
    assert.equal(detect(f, "pull_request", beforeDelete).output, "required=true\n");
    assert.equal(detect(f, "pull_request", f.git("rev-parse", "HEAD")).output, "required=false\n");
    for (const event of ["push", "merge_group", "workflow_dispatch"]) assert.equal(detect(f, event).output, "required=true\n");
    assert.equal(detect(f, "push", "0".repeat(40)).output, "required=true\n");
    for (const base of ["", "unknown", "a".repeat(40)]) {
      const result = detect(f, "pull_request", base);
      assert.notEqual(result.status, 0);
      assert.equal(result.output, "");
    }
  });
});

test("wet-mix library runs in the existing lane only on relevant Rust inputs", () => {
  const wetMix = step("Wet-mix Rust unit tests");
  assert.match(wetMix, /^ {8}if: steps\.core-api-rust-changes\.outputs\.wet_mix_required == 'true'$/mu);
  assert.match(wetMix, /^ {8}run: cargo \+1\.97\.0 test --locked --manifest-path crates\/Cargo\.toml -p studio-wasm64-wet-mix --lib$/mu);
  assert.doesNotMatch(wetMix, /continue-on-error|\|\| true|set \+e/u);
  withRepository((f) => {
    for (const path of ["crates/studio-wasm64-wet-mix/src/dab.rs", "crates/studio-wasm-ffi-core/src/lib.rs"]) {
      const base = f.git("rev-parse", "HEAD");
      f.write(path); f.commit();
      const hit = detect(f, "pull_request", base);
      assert.equal(hit.status, 0, hit.stderr);
      assert.equal(hit.output, "required=false\n");
      assert.equal(hit.wetMixRequired, "wet_mix_required=true");
    }
    for (const path of ["crates/Cargo.lock", "scripts/ci-core-api-rust-gate.test.mjs", "scripts/ci-native-lane-anchor.mjs", "scripts/ci-native-lane-anchor.test.mjs", ".github/workflows/ci.yml"]) {
      const base = f.git("rev-parse", "HEAD");
      f.write(path); f.commit();
      assert.equal(detect(f, "pull_request", base).wetMixRequired, "wet_mix_required=true");
    }
    for (const path of ["crates/toonstudio-core-api/src/lib.rs", "apps/web/src/fixture.ts"]) {
      const base = f.git("rev-parse", "HEAD");
      f.write(path); f.commit();
      assert.equal(detect(f, "pull_request", base).wetMixRequired, "wet_mix_required=false");
    }
    const path = "crates/studio-wasm64-wet-mix/src/moved.rs";
    f.write(path); const beforeMove = f.commit();
    mkdirSync(join(f.repository, "docs"), { recursive: true });
    renameSync(join(f.repository, path), join(f.repository, "docs/wet-mix-moved.rs")); f.commit();
    for (const event of ["pull_request", "push", "merge_group"]) {
      const hit = detect(f, event, beforeMove);
      assert.equal(hit.status, 0, hit.stderr);
      assert.equal(hit.output, "required=false\n");
      assert.equal(hit.wetMixRequired, "wet_mix_required=true");
    }
    f.write(path); const beforeDelete = f.commit();
    rmSync(join(f.repository, path)); f.commit();
    assert.equal(detect(f, "pull_request", beforeDelete).wetMixRequired, "wet_mix_required=true");
    assert.equal(detect(f, "workflow_dispatch").wetMixRequired, "wet_mix_required=true");
    assert.equal(detect(f, "push", "0".repeat(40)).wetMixRequired, "wet_mix_required=true");
    assert.equal(detect(f, "pull_request", f.git("rev-parse", "HEAD")).wetMixRequired, "wet_mix_required=false");
  });
});

test("main API and wet-mix use independent verified anchors; missing or same-head receipts run full", () => {
  assert.match(step("Resolve successful API and wet-mix main anchors"), /if: github\.event_name == 'push'/u);
  assert.match(step("Resolve successful API and wet-mix main anchors"), /node scripts\/ci-native-lane-anchor\.mjs api wetMix/u);
  assert.match(step("Detect Core API Rust changes"), /API_PUSH_BASE_SHA: \$\{\{ steps\.api-native-anchors\.outputs\.api \}\}/u);
  assert.match(step("Detect Core API Rust changes"), /WET_MIX_PUSH_BASE_SHA: \$\{\{ steps\.api-native-anchors\.outputs\.wetMix \}\}/u);
  assert.match(lane, /permissions:\n {6}contents: read\n {6}pull-requests: read\n {6}actions: read/u);
  withRepository((f) => {
    f.write("crates/toonstudio-core-api/src/lib.rs"); f.write("crates/studio-wasm64-wet-mix/src/dab.rs");
    const relevant = f.commit();
    f.write("apps/web/src/fixture.css"); const current = f.commit();
    const expected = (api, wet, a, w) => {
      const hit = detect(f, "push", a, w);
      assert.equal(hit.status, 0, hit.stderr);
      assert.equal(hit.output, `required=${api}\n`);
      assert.equal(hit.wetMixRequired, `wet_mix_required=${wet}`);
    };
    expected(true, true, f.base, f.base);
    expected(false, true, relevant, f.base);
    expected(true, false, f.base, relevant);
    expected(false, false, relevant, relevant);
    expected(true, false, "", relevant);
    expected(false, true, relevant, "bad");
    expected(true, true, current, current);
  });
});

test("compiled listing verifies qualified module names, duplicate leaves, includes and explicit conditional tests", () => {
  withRepository((f) => {
    const root = f.repository;
    f.write("alpha.rs", "#[test]\nfn same() {}\ninclude!(\"alpha/extra.rs\");\n");
    f.write("beta.rs", "#[test]\nfn same() {}\n#[cfg(target_os = \"windows\")]\n#[test]\nfn platform_only() {}\n#[test]\n#[ignore]\nfn intentionally_ignored() {}\n");
    f.write("alpha/extra.rs", "#[test]\nfn included() {}\n");
    f.write("main.rs", "#[cfg(target_os = \"windows\")]\nmod platform;\n");
    f.write("platform.rs", "#[test]\nfn platform_module() {}\n");
    f.write("inline.rs", "mod inner {\n    #[test]\n    fn nested() {}\n}\n");
    const listed = "alpha::same: test\nbeta::same: test\nalpha::included: test\nbeta::intentionally_ignored: test\ninline::inner::nested: test\nexternal::extra: test\n";
    const result = verifyIntegrationInventory(root, listed);
    assert.equal(result.sourceCount, 7); assert.equal(result.compiledCount, 6);
    assert.deepEqual(result.extra, ["external::extra"]);
    assert.ok(result.notes.some((note) => note.includes("conditional beta::platform_only: not listed")));
    assert.ok(result.notes.some((note) => note.includes("conditional platform::platform_module: not listed")));
    assert.ok(result.notes.some((note) => note.includes("explicitly ignored beta::intentionally_ignored: listed")));
    assert.throws(() => verifyIntegrationInventory(root, listed.replace("beta::same: test\n", "")), /beta::same/u);
    assert.throws(() => verifyIntegrationInventory(root, listed.replace("beta::same", "alpha::same")), /Duplicate compiled/u);
    assert.throws(() => verifyIntegrationInventory(root, ""), /No compiled/u);
  });
});

test("local test packages follow direct and transitive Cargo path dependencies automatically", () => {
  const pkg = (name, deps = []) => ({ name, manifest_path: `/repo/crates/${name}/Cargo.toml`, dependencies: deps.map((dep) => ({ name: dep, path: `/repo/crates/${dep}` })) });
  const root = pkg("toonstudio-core-api", ["toonstudio-outbound-http", "existing-leaf"]);
  const outbound = pkg("toonstudio-outbound-http", ["existing-leaf", "future-leaf"]);
  const existing = pkg("existing-leaf");
  existing.dependencies.push({ name: "registry-dep", path: null });
  const future = pkg("future-leaf");
  const unrelated = pkg("unrelated-wasm");
  const metadata = { packages: [root, outbound, existing, future, unrelated] };
  assert.deepEqual(coreApiRustTestPackages(metadata), ["existing-leaf", "future-leaf", "toonstudio-core-api", "toonstudio-outbound-http"]);
  assert.throws(() => coreApiRustTestPackages({ packages: [root, outbound, existing] }), /Missing local Cargo dependency: future-leaf/u);
  assert.throws(() => coreApiRustTestPackages({ packages: [existing] }), /Core API package is missing/u);
});

test("actual execution lists integration and runs every discovered library once, with honest failures", () => {
  withRepository((f) => {
    const args = join(f.runner, "args"), cargo = join(f.runner, "cargo"), node = join(f.runner, "node");
    writeFileSync(cargo, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$FIXTURE_ARGS"\ncase "$*" in *"--list") printf "alpha::same: test\\n"; [ "$FIXTURE_FAIL" != "list" ];; *" metadata "*) printf "{}"; [ "$FIXTURE_FAIL" != "metadata" ];; *) [ "$FIXTURE_FAIL" != "run" ];; esac\n', { mode: 0o755 });
    writeFileSync(node, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$FIXTURE_ARGS"\ncase "$*" in *"core-api-rust-test-packages.mjs"*) printf "future-leaf\\ntoonstudio-core-api\\ntoonstudio-outbound-http\\n"; [ "$FIXTURE_FAIL" != "packages" ];; *) [ "$FIXTURE_FAIL" != "verify" ];; esac\n', { mode: 0o755 });
    for (const [fail, count, success] of [["", 5, true], ["list", 1, false], ["verify", 2, false], ["metadata", 3, false], ["packages", 4, false], ["run", 5, false]]) {
      writeFileSync(args, "");
      const r = spawnSync("bash", ["-c", command("Core API Rust integration inventory and tests")], {
        cwd: f.repository, env: { ...f.env, RUNNER_TEMP: f.runner, PATH: f.runner + ":" + process.env.PATH, FIXTURE_ARGS: args, FIXTURE_FAIL: fail },
        encoding: "utf8", timeout: 10000,
      });
      assert.equal(r.status === 0, success, r.stderr);
      const calls = readFileSync(args, "utf8").trim().split("\n");
      assert.equal(calls.length, count, fail);
      assert.match(calls[0], /--test integration -- --list$/u);
      if (count >= 2) assert.match(calls[1], /verify-core-api-integration-inventory\.mjs/u);
      if (count >= 3) assert.match(calls[2], /metadata --locked .*--no-deps --format-version 1$/u);
      if (count >= 4) assert.match(calls[3], /core-api-rust-test-packages\.mjs/u);
      if (count === 5) assert.match(calls[4], /-p future-leaf -p toonstudio-core-api -p toonstudio-outbound-http --lib --test integration$/u);
    }
  });
});

// Furniture PNG re-encoding calls an installed executable on each native runtime target.
// A CI runner having ffmpeg is not proof that the runtime image does.
test("Core API runtime images include the furniture image codec executable", () => {
  const docker = readFileSync(new URL("../deploy/core-api/Dockerfile", import.meta.url), "utf8");
  for (const name of ["rust-standalone-runtime", "rust-pg17-runtime", "runtime"]) {
    const section = docker.split(/^FROM /mu).find(part => part.split("\n", 1)[0].endsWith(` AS ${name}`));
    assert.ok(section, `Missing runtime stage: ${name}`);
    assert.match(section, /apt-get install -y --no-install-recommends[^\n]*\bffmpeg\b/u);
    assert.match(section, /&& ffmpeg -version >\/dev\/null/u);
  }
});
