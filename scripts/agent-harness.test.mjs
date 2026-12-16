import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import {
  OXLINT_CORRECTNESS_RULES,
  ROOT,
  classifyChangedFiles,
  inspectHarness,
  parseCli,
  resolveQualityGateCommands,
  resolveTypecheckCommands,
} from "./agent-harness.mjs";

test("저장소 하네스 필수 파일과 연결이 완전하다", () => {
  assert.deepEqual(inspectHarness(ROOT), []);
});

test("루트 AGENTS.md는 REA 역공학 기본 엔진으로 Ghidra 강제 정책을 명시한다", () => {
  const agents = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  assert.match(agents, /provider_id:\s*"ghidra"/u);
  assert.match(agents, /REA_ANALYSIS_PROVIDER=ghidra/u);
});

test("루트 AGENTS.md와 훅은 기능 중심 네이밍 래칫 및 4단계 수명주기 규율을 강제한다", () => {
  const agents = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  assert.match(agents, /### 기능 중심 네이밍 및 다중 AI 규율 강제/u);
  assert.match(agents, /scripts\/check-naming-hygiene\.mjs/u);
  assert.match(agents, /pnpm run deploy:doctor -- --json/u);
  assert.match(agents, /node scripts\/deploy-secrets-map\.mjs --json/u);
  for (const stage of ["active-core", "optional-offload-lane", "on-demand-burst-only", "retired-forbidden"]) {
    assert.ok(agents.includes(stage), `AGENTS.md 4단계 수명주기 누락: ${stage}`);
  }

  const preCommit = readFileSync(join(ROOT, ".husky/pre-commit"), "utf8");
  const checkIndex = preCommit.indexOf("node scripts/agent-harness.mjs check");
  const namingIndex = preCommit.indexOf("node scripts/check-naming-hygiene.mjs --staged");
  assert.ok(checkIndex >= 0 && namingIndex > checkIndex, "pre-commit에서 harness check 직후 네이밍 검사를 실행해야 한다");

  const harnessSource = readFileSync(join(ROOT, "scripts/agent-harness.mjs"), "utf8");
  assert.match(harnessSource, /check-naming-hygiene\.mjs",\s*"--all"/u);
  assert.match(harnessSource, /--base=\$\{baseRef\}/u);
  assert.match(harnessSource, /realpathSync/u);
});

test("inspectHarness는 주석·우회(|| true)된 pre-commit 훅과 실행 권한 누락을 탐지한다", (t) => {
  const tempRoot = mkdtempSync(join(tmpdir(), "toonstudio-harness-hook-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(tempRoot, { force: true, recursive: true }));
  for (const rel of [
    "AGENTS.md", "package.json", ".gitignore", "commitlint.config.cjs",
    ".github/workflows/ci.yml", ".husky/pre-commit", ".husky/prepare-commit-msg", ".husky/pre-push",
  ]) {
    cpSync(join(ROOT, rel), join(tempRoot, rel));
  }

  // 주석 처리 및 || true 우회 차단
  const hookPath = join(tempRoot, ".husky/pre-commit");
  writeFileSync(hookPath, "#!/usr/bin/env sh\nnode scripts/agent-harness.mjs check\n# node scripts/check-naming-hygiene.mjs --staged\n", "utf8");
  assert.ok(inspectHarness(tempRoot).some((p) => p.includes("기능 중심 네이밍 위생 검사")));

  writeFileSync(hookPath, "#!/usr/bin/env sh\nnode scripts/agent-harness.mjs check\nnode scripts/check-naming-hygiene.mjs --staged || true\n", "utf8");
  assert.ok(inspectHarness(tempRoot).some((p) => p.includes("기능 중심 네이밍 위생 검사")));

  // 실행 권한(0o111) 누락 차단
  writeFileSync(hookPath, "#!/usr/bin/env sh\nnode scripts/agent-harness.mjs check\nnode scripts/check-naming-hygiene.mjs --staged\n", "utf8");
  if (process.platform !== "win32") {
    chmodSync(hookPath, 0o644);
    assert.ok(inspectHarness(tempRoot).some((p) => p.includes(".husky/pre-commit 실행 권한 누락")));
    chmodSync(hookPath, 0o755);
  }
});

test("문서 전용 변경은 무거운 코드 검증 대상으로 분류하지 않는다", () => {
  const result = classifyChangedFiles(["AGENTS.md", "docs/operations/agent-harness.md"]);
  assert.equal(result.docsOnly, true);
  assert.equal(result.needsTypecheck, false);
  assert.deepEqual(result.typecheckCommands, []);
  assert.deepEqual(resolveQualityGateCommands(result), []);
  assert.equal(result.ui, false);
});

test("코드 변경 시 harness:verify는 고아 UI 서피스·순환 참조 게이트와 oxlint 핵심 정확성 규칙을 실행한다", () => {
  const sourceChange = classifyChangedFiles(["apps/web/src/domains/home/HomePage.tsx"]);
  const commands = resolveQualityGateCommands(sourceChange);
  assert.deepEqual(commands[0], ["pnpm", ["run", "check:orphan-surfaces:gate"]]);
  assert.deepEqual(commands[1], ["pnpm", ["run", "check:circular-and-barrels"]]);
  assert.equal(commands[2]?.[0], "pnpm");
  assert.ok(commands[2]?.[1].includes("oxlint"));
  for (const rule of [
    "no-dupe-keys",
    "no-unreachable",
    "no-setter-return",
    "const-comparisons",
    "no-await-in-promise-methods",
  ]) {
    assert.ok(OXLINT_CORRECTNESS_RULES.includes(rule), `규칙 누락: ${rule}`);
    const idx = commands[2]?.[1].indexOf(rule) ?? -1;
    assert.ok(idx > 0 && commands[2]?.[1][idx - 1] === "--deny", `--deny ${rule} 누락`);
  }
  const harnessSource = readFileSync(join(ROOT, "scripts/agent-harness.mjs"), "utf8");
  assert.match(harnessSource, /check:orphan-surfaces:gate/u);
  assert.match(harnessSource, /check:circular-and-barrels/u);
  assert.match(harnessSource, /resolveQualityGateCommands\(classification\)/u);
});

test("독립 서브프로젝트(API·Admin·Cloudflare Worker) 단독 TS 변경은 해당 워크스페이스 typecheck만 실행한다", () => {
  assert.deepEqual(resolveTypecheckCommands(["apps/api/src/main.ts"]), [
    ["pnpm", ["--filter", "@webtoon-nest/api", "run", "typecheck"]],
  ]);
  assert.deepEqual(resolveTypecheckCommands(["apps/admin-web/src/App.tsx"]), [
    ["pnpm", ["run", "typecheck:admin"]],
  ]);
  assert.deepEqual(resolveTypecheckCommands(["deploy/cloudflare-static/src/index.ts"]), [
    ["pnpm", ["run", "typecheck:cloudflare-static"]],
  ]);
  // 웹·공유 패키지·manifest·docs 내 .mts 변경은 기본(CI/full)에서 전체 typecheck를 유지한다.
  assert.deepEqual(resolveTypecheckCommands(["apps/web/src/app/main.tsx"]), [["pnpm", ["run", "typecheck"]]]);
  assert.deepEqual(resolveTypecheckCommands(["packages/contracts/src/index.ts"]), [["pnpm", ["run", "typecheck"]]]);
  assert.deepEqual(resolveTypecheckCommands(["docs/example.mts"]), [["pnpm", ["run", "typecheck"]]]);
  assert.equal(classifyChangedFiles(["docs/example.mts"]).docsOnly, false);

  // 로컬 changedOnly 모드에서는 웹 TS 단독 변경 시 가용 메모리 적응형 --changed-only로 실행한다.
  assert.deepEqual(
    resolveTypecheckCommands(["apps/web/src/app/main.tsx"], { changedOnly: true, base: "origin/main" }),
    [[process.execPath, ["scripts/typecheck-shards.mjs", "--changed-only", "--base=origin/main"]]],
  );
  assert.deepEqual(
    resolveTypecheckCommands(["apps/web/src/app/main.tsx", "apps/api/src/main.ts"], { changedOnly: true, staged: true }),
    [
      [process.execPath, ["scripts/typecheck-shards.mjs", "--changed-only", "--staged"]],
      ["pnpm", ["--filter", "@webtoon-nest/api", "run", "typecheck"]],
    ],
  );
  // 로컬 changedOnly라도 전역 선언(.d.ts) 또는 tsconfig/package.json 변경은 전체 typecheck로 승격한다.
  assert.deepEqual(
    resolveTypecheckCommands(["apps/web/src/shared/types/global.d.ts"], { changedOnly: true }),
    [["pnpm", ["run", "typecheck"]]],
  );
  assert.deepEqual(
    resolveTypecheckCommands(["tsconfig.json", "apps/web/src/app/main.tsx"], { changedOnly: true }),
    [["pnpm", ["run", "typecheck"]]],
  );
});

test("웹 TypeScript 변경은 typecheck와 UI 후속 검증 대상으로 분류한다", () => {
  const result = classifyChangedFiles(["apps/web/src/domains/home/HomePage.tsx"]);
  assert.equal(result.needsArchitecture, true);
  assert.equal(result.needsTypecheck, true);
  assert.equal(result.ui, true);
});

test("텍스트 품질 측정은 실제 엔진 타입으로 검사하고 웹·전역 설정 검사를 유지한다", () => {
  const benchmarkCommand = ["pnpm", ["exec", "tsc", "-p", "tests/benchmarks/harness/tsconfig.json"]];
  const files = ["main.ts", "text-vertical-quality.ts", "text-vertical-quality-browser.ts"];
  const config = JSON.parse(readFileSync(join(ROOT, "tests/benchmarks/harness/tsconfig.json"), "utf8"));
  for (const file of files) {
    assert.ok(config.include.includes(file), `${file}가 실제 검사 프로그램에서 빠졌습니다.`);
    assert.deepEqual(resolveTypecheckCommands([`tests/benchmarks/harness/${file}`]), [benchmarkCommand]);
  }
  assert.deepEqual(resolveTypecheckCommands(["tests/benchmarks/harness/tsconfig.json"]), [benchmarkCommand]);
  for (const globalFile of ["package.json", "tsconfig.json", "apps/web/src/shared/types/global.d.ts"]) {
    assert.deepEqual(resolveTypecheckCommands([globalFile, "tests/benchmarks/harness/text-vertical-quality.ts"]), [
      ["pnpm", ["run", "typecheck"]], benchmarkCommand,
    ]);
  }
  assert.deepEqual(resolveTypecheckCommands([
    "apps/web/src/app/main.tsx", "tests/benchmarks/harness/text-vertical-quality.ts",
  ], { changedOnly: true, staged: true }), [
    [process.execPath, ["scripts/typecheck-shards.mjs", "--changed-only", "--staged", "--changed-files=apps/web/src/app/main.tsx"]],
    benchmarkCommand,
  ]);
  // 지정하지 않은 측정 파일을 검사 없이 같은 프로젝트에 포함됐다고 취급하지 않는다.
  assert.deepEqual(resolveTypecheckCommands(["tests/benchmarks/harness/unregistered.ts"]), [["pnpm", ["run", "typecheck"]]]);
});

test("의존성 변경은 architecture, typecheck, audit 대상으로 분류한다", () => {
  const result = classifyChangedFiles(["package.json", "pnpm-lock.yaml"]);
  assert.equal(result.needsArchitecture, true);
  assert.equal(result.needsTypecheck, true);
  assert.equal(result.needsDependencyAudit, true);
});

test("CLI 기본값과 상호 배타 옵션을 검증한다", () => {
  assert.deepEqual(parseCli(["verify"]), {
    command: "verify",
    staged: false,
    full: false,
    prePush: false,
    base: process.env.HARNESS_BASE || "origin/main",
  });
  assert.throws(
    () => parseCli(["verify", "--staged", "--base=origin/main"]),
    /함께 사용할 수 없습니다/u,
  );
});

test("푸시 전용 검증은 변경 범위를 줄이는 옵션과 섞이지 않는다", () => {
  assert.equal(parseCli(["verify", "--pre-push"]).prePush, true);
  for (const args of [
    ["check", "--pre-push"], ["doctor", "--pre-push"],
    ["verify", "--pre-push", "--staged"], ["verify", "--pre-push", "--full"],
    ["verify", "--pre-push", "--base=HEAD"],
  ]) {
    assert.throws(() => parseCli(args), /--pre-push/u);
  }
});

test("이력 검토 자료를 개발 입력에서 분리하고 수집·비교 대상과 섞지 않는다", () => {
  const rules = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
  assert.ok(rules.includes("docs/engineering/independent-development.md"));
  const relative = "docs/engineering/independent-development.md";
  const fullPath = join(ROOT, relative);
  // CI에서 문서를 제외한 부분 체크아웃일 때만 같은 Git 인덱스의 문서를 검사한다.
  const readPolicy = () => {
    if (existsSync(fullPath)) return readFileSync(fullPath, "utf8");
    const options = { cwd: ROOT, encoding: "utf8" };
    const tracked = execFileSync("git", ["ls-files", "-t", "--", relative], options);
    assert.equal(tracked.trim(), `S ${relative}`, "독립 개발 기준 문서가 없습니다.");
    return execFileSync("git", ["show", `:${relative}`], options);
  };
  const policy = readPolicy();
  const list = policy.split("<!-- evidence:start -->")[1]?.split("<!-- evidence:end -->")[0] ?? "";
  const paths = [...list.matchAll(/^- `(docs\/[^\x60\r\n]+)`$/gmu)].map((match) => match[1]);
  assert.ok(paths.includes("docs/engineering/story-production-rea-receipt.json"));
  assert.ok(paths.includes("docs/engineering/story-production-rea-audit.md"));
  assert.equal(new Set(paths).size, paths.length);
  for (const file of [".openwikiignore", ".cursorignore", ".geminiignore"]) {
    const ignored = new Set(readFileSync(join(ROOT, file), "utf8").split(/\r?\n/u));
    for (const path of paths) assert.ok(ignored.has(path), `${file} 제외 목록 누락 · ${path}`);
  }
});
