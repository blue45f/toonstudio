import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { REQUIRED_CORE_GATES } from "./ci-core-gate.mjs";
import { fixtureGitEnvironment, sparsePatterns } from "./ci-checkout-test-helpers.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const workflow = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");

function job(name) {
  const body = workflow.match(new RegExp(`^ {2}${name}:\\n([\\s\\S]*?)(?=^ {2}[a-z][a-z0-9-]*:|$(?![\\s\\S]))`, "mu"))?.[1];
  assert.ok(body, `필수 CI 작업이 없습니다: ${name}`);
  return body;
}

function step(name) {
  const body = job("vello").split(/(?=^ {6}- )/mu).find((entry) => entry.startsWith(`      - name: ${name}\n`));
  assert.ok(body, `Vello 검증 단계가 없습니다: ${name}`);
  return body;
}

function command(name) {
  const lines = step(name).split("\n");
  const at = lines.indexOf("        run: |");
  assert.ok(at >= 0, `실제 shell 명령이 없습니다: ${name}`);
  return lines.slice(at + 1).filter((line) => line.startsWith("          ")).map((line) => line.slice(10)).join("\n");
}

function withRepository(run) {
  const directory = mkdtempSync(join(tmpdir(), "ci-vello-gate-"));
  const repository = join(directory, "repository"), runner = join(directory, "runner");
  mkdirSync(repository);
  mkdirSync(runner);
  const env = fixtureGitEnvironment(directory);
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: repository, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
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
  try { return run({ repository, runner, env, git, commit, write, base }); }
  finally { rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

function detect(fixture, { event = "pull_request", base = fixture.base } = {}) {
  const output = join(fixture.runner, "outputs");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-c", command("Vello 변경 범위 확인")], {
    cwd: fixture.repository,
    env: {
      ...fixture.env, GITHUB_EVENT_NAME: event, RUNNER_TEMP: fixture.runner, GITHUB_OUTPUT: output,
      VELLO_PR_BASE_SHA: event === "pull_request" ? base : "",
      VELLO_PUSH_BASE_SHA: event === "push" ? base : "",
      VELLO_MERGE_BASE_SHA: event === "merge_group" ? base : "",
    },
    encoding: "utf8", timeout: 10_000,
  });
  return { ...result, output: readFileSync(output, "utf8") };
}

test("Vello 실패는 기존 core를 차단하고 읽기 권한과 40분 예산을 유지한다", () => {
  assert.ok(REQUIRED_CORE_GATES.includes("vello"));
  assert.ok(job("core").includes(`needs: [${REQUIRED_CORE_GATES.join(", ")}]`));
  assert.ok(job("core").includes(`const required = [${REQUIRED_CORE_GATES.map((gate) => JSON.stringify(gate)).join(", ")}];`));
  const lane = job("vello");
  assert.match(lane, /^ {4}timeout-minutes: 40$/mu);
  assert.match(lane, /^ {4}runs-on: ubuntu-24\.04$/mu);
  assert.doesNotMatch(lane, /^ {4}needs:/mu);
  assert.match(lane, /persist-credentials: false/u);
  assert.match(lane, /fetch-depth: 0\n/u);
  assert.match(lane, /filter: blob:none/u);
  assert.doesNotMatch(lane, /continue-on-error|set \+e|\|\| true|pnpm install/u);
  assert.match(lane, /permissions:\n {6}contents: read\n {6}pull-requests: read\n {6}actions: read/u);
  assert.doesNotMatch(lane, /:\s*write(?:\s|$)/u);
  assert.match(workflow, /permissions:\n {2}contents: read\n {2}pull-requests: read/u);
  assert.ok(job("typecheck").includes("scripts/ci-vello-gate.test.mjs"));
});

test("출처 확인은 항상 실행하고 Rust 설치·회귀는 관련 변경일 때만 수행한다", () => {
  const provenance = step("Vello 빌드 출처와 검증기 회귀 확인");
  assert.doesNotMatch(provenance, /^ {8}if:/mu);
  assert.match(command("Vello 빌드 출처와 검증기 회귀 확인"), /^node scripts\/prepare-vello-text-font\.mjs --check$/mu);
  assert.match(command("Vello 빌드 출처와 검증기 회귀 확인"), /^node --test scripts\/build-vello-artifacts\.test\.mjs scripts\/vello-text-compatibility\.test\.mjs$/mu);
  assert.match(command("Vello 빌드 출처와 검증기 회귀 확인"), /^node scripts\/build-vello-artifacts\.mjs --check$/mu);
  for (const title of ["Vello Rust 검증 환경 준비", "Vello Rust 형식·Clippy·텍스트 회귀"]) {
    assert.match(step(title), /^ {8}if: steps\.vello-changes\.outputs\.required == 'true'$/mu);
  }
  assert.match(command("Vello Rust 검증 환경 준비"), /^rustup toolchain install 1\.97\.0 --profile minimal --component rustfmt --component clippy$/mu);
  const rustChecks = command("Vello Rust 형식·Clippy·텍스트 회귀");
  assert.match(rustChecks, /^cargo \+1\.97\.0 fmt --manifest-path crates\/studio-engine-vello\/Cargo\.toml --check$/mu);
  assert.match(rustChecks, /^cargo \+1\.97\.0 clippy --locked --manifest-path crates\/studio-engine-vello\/Cargo\.toml --lib --tests --examples -- -D warnings$/mu);
  assert.match(rustChecks, /^cargo \+1\.97\.0 test --locked --manifest-path crates\/studio-engine-vello\/Cargo\.toml --lib --test text$/mu);
  assert.doesNotMatch(command("Vello 변경 범위 확인"), /git fetch|curl|gh api/u);
  const patterns = sparsePatterns(job("vello"));
  for (const path of [
    "/.gitattributes", "/.github/workflows/desktop-installer.yml",
    "/.cargo/", "/Cargo.toml", "/Cargo.lock", "/rust-toolchain", "/rust-toolchain.toml",
    "/crates/studio-engine-vello/", "/tests/corpus/text/",
    "/crates/vendor/wgpu-toon/", "/crates/vendor/vello-hybrid/", "/crates/vendor/velato/", "/crates/vendor/vello-svg/",
    "/scripts/build-wasm64-scene3d-kernels.mjs", "/scripts/build-wasm64-scene3d-kernels.test.mjs", "/scripts/lib/wasm64-scene3d-kernels-smoke.mjs",
    "/scripts/build-vello-artifacts.mjs", "/scripts/build-vello-artifacts.test.mjs", "/scripts/vello-artifact-contract.mjs",
    "/scripts/ci-native-lane-anchor.mjs",
    "/scripts/prepare-vello-text-font.mjs", "/scripts/compare-vello-text-output.mjs", "/scripts/vello-text-compatibility.test.mjs",
  ]) assert.ok(patterns.includes(path), `Rust/출처 검증의 checkout 입력이 빠졌습니다: ${path}`);
});

test("실제 Git 변경으로 의존성·소스·vendor·폰트·산출물·검증기 수정을 모두 감지한다", () => {
  withRepository((fixture) => {
    const paths = [
      "crates/studio-engine-vello/Cargo.toml", "crates/studio-engine-vello/Cargo.lock",
      "crates/studio-engine-vello/src/text.rs", "crates/studio-engine-vello/tests/text.rs",
      "crates/studio-engine-vello/BUILD_PROVENANCE.json", "crates/studio-engine-vello/pkg/studio_engine_vello_bg.wasm",
      "crates/studio-engine-vello/pkg-gpu/studio_engine_vello.js", "crates/studio-engine-vello/build.rs",
      "crates/vendor/wgpu-toon/src/lib.rs", "crates/vendor/vello-hybrid/Cargo.toml",
      "crates/vendor/velato/Cargo.toml", "crates/vendor/vello-svg/Cargo.toml",
      "tests/corpus/text/fonts/NotoSansKR-Regular.otf", "packages/studio-engine-vello/src/text.ts",
      "scripts/build-vello-artifacts.mjs", "scripts/build-vello-artifacts.test.mjs",
      "scripts/vello-artifact-contract.mjs", "scripts/prepare-vello-text-font.mjs",
      "scripts/compare-vello-text-output.mjs", "scripts/vello-text-compatibility.test.mjs",
      "scripts/ci-vello-gate.test.mjs", "scripts/ci-native-lane-anchor.mjs", "scripts/ci-native-lane-anchor.test.mjs", ".github/workflows/ci.yml",
      ".cargo/config.toml", "Cargo.toml", "Cargo.lock", "rust-toolchain", "rust-toolchain.toml",
    ];
    for (const path of paths) {
      const base = fixture.git("rev-parse", "HEAD");
      fixture.write(path);
      fixture.commit();
      const result = detect(fixture, { base });
      assert.equal(result.status, 0, `${path}: ${result.stderr}`);
      assert.equal(result.output, "required=true\n", path);
    }
  });
});

test("변경 없음과 무관한 PR만 Rust를 생략하고 삭제·영역 밖 이름 변경은 감지한다", () => {
  withRepository((fixture) => {
    const unchanged = detect(fixture);
    assert.equal(unchanged.status, 0, unchanged.stderr);
    assert.equal(unchanged.output, "required=false\n");
    fixture.write("docs/unrelated.md");
    fixture.commit();
    const unrelated = detect(fixture);
    assert.equal(unrelated.status, 0, unrelated.stderr);
    assert.equal(unrelated.output, "required=false\n");
    const path = "crates/studio-engine-vello/src/removed.rs";
    fixture.write(path);
    const beforeDelete = fixture.commit();
    rmSync(join(fixture.repository, path));
    fixture.commit();
    const deleted = detect(fixture, { base: beforeDelete });
    assert.equal(deleted.status, 0, deleted.stderr);
    assert.equal(deleted.output, "required=true\n");
    fixture.write(path);
    const beforeRename = fixture.commit();
    renameSync(join(fixture.repository, path), join(fixture.repository, "docs/moved.rs"));
    fixture.commit();
    const renamed = detect(fixture, { base: beforeRename });
    assert.equal(renamed.status, 0, renamed.stderr);
    assert.equal(renamed.output, "required=true\n");
  });
});

test("main·merge-group·수동 실행을 지원하고 잘못된 기준을 변경 없음으로 숨기지 않는다", () => {
  withRepository((fixture) => {
    fixture.write("crates/studio-engine-vello/Cargo.lock");
    fixture.commit();
    for (const event of ["push", "merge_group", "workflow_dispatch"]) {
      const result = detect(fixture, { event });
      assert.equal(result.status, 0, `${event}: ${result.stderr}`);
      assert.equal(result.output, "required=true\n", event);
    }
    assert.equal(detect(fixture, { event: "push", base: "0".repeat(40) }).output, "required=true\n");
    for (const options of [
      { base: "" }, { base: "unknown" }, { base: "a".repeat(40) },
      { base: "0".repeat(40) }, { event: "pull_request_target" },
    ]) {
      const result = detect(fixture, options);
      assert.notEqual(result.status, 0, JSON.stringify(options));
      assert.equal(result.output, "", "탐지 실패를 성공한 no-op으로 보고하면 안 됩니다.");
    }
  });
});

test("Rust 형식·Clippy·잠긴 회귀를 순서대로 실행하고 어느 단계의 실패도 보존한다", () => {
  withRepository((fixture) => {
    const executable = join(fixture.runner, "cargo"), argumentsFile = join(fixture.runner, "cargo-args");
    writeFileSync(executable, '#!/bin/sh\nprintf "%s\\n" "$@" "--command-end--" >> "$FIXTURE_ARGUMENTS"\nif [ "$2" = "$FIXTURE_FAIL_AT" ]; then exit 7; fi\n', { mode: 0o755 });
    const expectedCommands = [
      ["+1.97.0", "fmt", "--manifest-path", "crates/studio-engine-vello/Cargo.toml", "--check"],
      ["+1.97.0", "clippy", "--locked", "--manifest-path", "crates/studio-engine-vello/Cargo.toml", "--lib", "--tests", "--examples", "--", "-D", "warnings"],
      ["+1.97.0", "test", "--locked", "--manifest-path", "crates/studio-engine-vello/Cargo.toml", "--lib", "--test", "text"],
    ];
    for (const [failAt, commandCount, code] of [["", 3, 0], ["fmt", 1, 7], ["clippy", 2, 7], ["test", 3, 7]]) {
      writeFileSync(argumentsFile, "");
      const result = spawnSync("bash", ["-c", command("Vello Rust 형식·Clippy·텍스트 회귀")], {
        cwd: fixture.repository,
        env: { ...fixture.env, PATH: `${fixture.runner}:${process.env.PATH}`, FIXTURE_ARGUMENTS: argumentsFile, FIXTURE_FAIL_AT: failAt },
        encoding: "utf8", timeout: 10_000,
      });
      assert.equal(result.status, code, `${failAt || "success"}: ${result.stderr}`);
      assert.deepEqual(
        readFileSync(argumentsFile, "utf8").trim().split("\n"),
        expectedCommands.slice(0, commandCount).flatMap((args) => [...args, "--command-end--"]),
        `${failAt || "success"}: 실패한 뒤 다음 Rust 검사를 실행하면 안 됩니다.`,
      );
    }
  });
});


test("main push uses the trusted older ancestor and falls back on unknown evidence", () => {
  assert.match(step("Resolve successful Vello main anchor"), /if: github\.event_name == 'push'/u);
  assert.match(step("Resolve successful Vello main anchor"), /node scripts\/ci-native-lane-anchor\.mjs vello/u);
  assert.match(workflow, /VELLO_PUSH_BASE_SHA: \$\{\{ steps\.vello-anchor\.outputs\.vello \}\}/u);
  withRepository((fixture) => {
    fixture.write("crates/studio-engine-vello/src/text.rs");
    const relevant = fixture.commit();
    fixture.write("apps/web/src/fixture.css");
    const current = fixture.commit();
    assert.equal(detect(fixture, { event: "push", base: fixture.base }).output, "required=true\n");
    assert.equal(detect(fixture, { event: "push", base: relevant }).output, "required=false\n");
    for (const base of ["", "bad", "a".repeat(40), current]) {
      assert.equal(detect(fixture, { event: "push", base }).output, "required=true\n");
    }
  });
});
