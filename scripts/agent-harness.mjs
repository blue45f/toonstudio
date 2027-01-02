#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { totalmem } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const REQUIRED_FILES = [
  "AGENTS.md",
  "apps/web/AGENTS.md",
  "apps/api/AGENTS.md",
  "apps/admin-web/AGENTS.md",
  "apps/brush-lab/AGENTS.md",
  "apps/mobile/AGENTS.md",
  "docs/AGENTS.md",
  "scripts/AGENTS.md",
  "crates/AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".github/copilot-instructions.md",
  ".cursor/rules/toonstudio.mdc",
  ".opencode/agent/toonstudio.md",
  ".gitmessage.ko",
  ".husky/prepare-commit-msg",
  ".husky/pre-push",
  "scripts/verify-pre-push.sh",
  "scripts/check-naming-hygiene.mjs",
  "scripts/lib/naming-hygiene-rules.mjs",
  "config/naming-hygiene-ratchet.json",
  "scripts/check-security-regressions.mjs",
  "config/security-regression-ratchet.json",
  ".github/pull_request_template.md",
  "docs/operations/agent-harness.md",
  "deploy/DEPLOY_MANIFEST.json",
];

const ADAPTER_FILES = [
  "CLAUDE.md",
  "GEMINI.md",
  ".github/copilot-instructions.md",
  ".cursor/rules/toonstudio.mdc",
  ".opencode/agent/toonstudio.md",
];

const REQUIRED_PACKAGE_SCRIPTS = {
  "harness:doctor": "node scripts/agent-harness.mjs doctor",
  "harness:check": "node scripts/agent-harness.mjs check",
  "harness:verify": "node scripts/agent-harness.mjs verify",
  "test:agent-harness": "node --test scripts/agent-harness.test.mjs",
  "check:security-regressions": "node scripts/check-security-regressions.mjs --all",
};

function read(root, path) {
  return readFileSync(join(root, path), "utf8");
}

function run(command, args, { capture = false, allowFailure = false, env = process.env } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: capture ? "utf8" : undefined,
    stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env,
  });
  if (result.error) {
    if (allowFailure) return result;
    throw result.error;
  }
  if ((result.status ?? 1) !== 0 && !allowFailure) {
    process.exit(result.status ?? 1);
  }
  return result;
}

function gitLines(args, { allowFailure = false } = {}) {
  const result = run("git", args, { capture: true, allowFailure });
  if ((result.status ?? 1) !== 0) return [];
  return result.stdout.split("\0").filter(Boolean);
}

function hasAnyPrefix(path, prefixes) {
  return prefixes.some((prefix) => path.startsWith(prefix));
}

const ISOLATED_TYPECHECK_TARGETS = Object.freeze([
  ["apps/api/", ["pnpm", ["--filter", "@webtoon-nest/api", "run", "typecheck"]]],
  ["apps/admin-web/", ["pnpm", ["run", "typecheck:admin"]]],
  ["apps/brush-lab/", ["pnpm", ["run", "typecheck:brush-lab"]]],
  ["deploy/cloudflare-realtime/", ["pnpm", ["run", "typecheck:cloudflare-realtime"]]],
  ["deploy/cloudflare-static/", ["pnpm", ["run", "typecheck:cloudflare-static"]]],
  ["deploy/cloudflare-analytics/", ["pnpm", ["run", "typecheck:cloudflare-analytics"]]],
  ["deploy/cloudflare-apex-redirect/", ["pnpm", ["run", "typecheck:cloudflare-apex-redirect"]]],
]);
const BENCHMARK_HARNESS_TYPECHECK_FILES = new Set([
  "tests/benchmarks/harness/main.ts",
  "tests/benchmarks/harness/text-vertical-quality.ts",
  "tests/benchmarks/harness/text-vertical-quality-browser.ts",
  "tests/benchmarks/harness/tsconfig.json",
]);

/**
 * 변경된 파일 집합에 필요한 최소·완전 typecheck 실행 계획을 결정한다.
 * - apps/api 단독 변경이면 전체 웹 typecheck 대신 @webtoon-nest/api만 수 초 안에 검사한다.
 * - 로컬 harness:verify(`changedOnly: true`, CI/full 제외)에서 웹·스크립트 TS만 바뀐 경우
 *   `typecheck-shards.mjs --changed-only`로 가용 메모리에 맞춰 빠르게 검사한다.
 * - CI, --full, manifest·tsconfig·전역 .d.ts 변경은 전체 `pnpm run typecheck`를 유지한다.
 */
export function resolveTypecheckCommands(
  files,
  { changedOnly = false, staged = false, base = "origin/main" } = {},
) {
  // 웹 tsconfig의 경량 CanvasKit shim 대신 실제 엔진 타입을 쓰는 독립 진입점만 분리한다.
  // 나머지 웹·공유 소스와 전역 설정은 기존 검사 계획을 그대로 유지한다.
  if (files.some((file) => BENCHMARK_HARNESS_TYPECHECK_FILES.has(file))) {
    const remainingFiles = files.filter((file) => !BENCHMARK_HARNESS_TYPECHECK_FILES.has(file));
    const remainingCommands = resolveTypecheckCommands(remainingFiles, { changedOnly, staged, base });
    return [
      ...remainingCommands.map(([command, args]) => [
        command,
        args.includes("scripts/typecheck-shards.mjs") && args.includes("--changed-only")
          ? [...args, `--changed-files=${remainingFiles.join(",")}`]
          : args,
      ]),
      ["pnpm", ["exec", "tsc", "-p", "tests/benchmarks/harness/tsconfig.json"]],
    ];
  }
  const tsExtensions = new Set([".ts", ".tsx", ".mts", ".cts"]);
  const manifest = files.some((file) =>
    /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[^/]*\.json)$/u.test(file),
  );
  if (manifest) return [["pnpm", ["run", "typecheck"]]];

  const tsFiles = files.filter((file) => tsExtensions.has(extname(file).toLowerCase()));
  if (tsFiles.length === 0) return [];

  const matched = new Map();
  let needsRootWeb = false;
  for (const file of tsFiles) {
    const isolated = ISOLATED_TYPECHECK_TARGETS.find(([prefix]) => file.startsWith(prefix));
    if (isolated) {
      matched.set(isolated[0], isolated[1]);
      continue;
    }
    if (file.endsWith(".d.ts")) return [["pnpm", ["run", "typecheck"]]];
    needsRootWeb = true;
  }
  if (!needsRootWeb) return [...matched.values()];
  if (!changedOnly) return [["pnpm", ["run", "typecheck"]]];
  const scopeArg = staged ? "--staged" : `--base=${base}`;
  return [
    [process.execPath, ["scripts/typecheck-shards.mjs", "--changed-only", scopeArg]],
    ...matched.values(),
  ];
}

export const OXLINT_CORRECTNESS_RULES = Object.freeze([
  "no-dupe-keys",
  "no-unreachable",
  "no-setter-return",
  "const-comparisons",
  "no-await-in-promise-methods",
]);

const OXLINT_TARGETS = Object.freeze(["apps", "packages", "scripts", "deploy"]);
const OXLINT_FULL_TRIGGER_FILES = new Set([
  ".oxlintrc.json",
  "eslint.config.mjs",
  "eslint.legacy-exceptions.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
]);
const OXLINT_LINTABLE_EXT = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/u;
const OXLINT_SCOPED_MAX_FILES = 100;

function readOxlintIgnoreMatchers() {
  try {
    const config = JSON.parse(readFileSync(join(ROOT, ".oxlintrc.json"), "utf8"));
    const patterns = Array.isArray(config?.ignorePatterns) ? config.ignorePatterns : [];
    return patterns
      .filter((pattern) => typeof pattern === "string" && !pattern.startsWith("!"))
      .map((pattern) => {
        let escaped = "";
        for (let i = 0; i < pattern.length; i += 1) {
          const ch = pattern[i];
          if (ch === "*" && pattern[i + 1] === "*") {
            if (pattern[i + 2] === "/") { escaped += "(?:.*/)?"; i += 2; }
            else { escaped += ".*"; i += 1; }
          } else if (ch === "*") escaped += "[^/]*";
          else if (ch === "?") escaped += "[^/]";
          else if (ch === "{") escaped += "(?:";
          else if (ch === "}") escaped += ")";
          else if (ch === ",") escaped += "|";
          else if (".+^$()[]|\\".includes(ch)) escaped += `\\${ch}`;
          else escaped += ch;
        }
        return new RegExp(`^${escaped}$`, "u");
      });
  } catch {
    return [];
  }
}

function resolveOxlintTargets(files, { changedOnly = false, exists = existsSync } = {}) {
  if (!changedOnly) return null;
  const needsFullScan = files.some((file) =>
    OXLINT_FULL_TRIGGER_FILES.has(file)
    || /(?:^|\/)(?:package\.json|tsconfig[^/]*\.json)$/u.test(file),
  );
  if (needsFullScan) return null;
  const ignoreMatchers = readOxlintIgnoreMatchers();
  const scoped = files.filter((file) =>
    OXLINT_LINTABLE_EXT.test(file)
    && OXLINT_TARGETS.some((dir) => file.startsWith(`${dir}/`))
    && !ignoreMatchers.some((matcher) => matcher.test(file))
    && exists(join(ROOT, file)),
  );
  if (scoped.length > OXLINT_SCOPED_MAX_FILES) return null;
  return scoped;
}

export function resolveQualityGateCommands(classification) {
  if (classification.docsOnly) return [];
  const commands = [];
  if (classification.needsArchitecture || classification.source || classification.ui) {
    commands.push(["pnpm", ["run", "check:orphan-surfaces:gate"]]);
  }
  if (classification.needsArchitecture || classification.source) {
    commands.push(["pnpm", ["run", "check:circular-and-barrels"]]);
  }
  const hasScopedTargets = Array.isArray(classification.oxlintTargets);
  if (hasScopedTargets && classification.oxlintTargets.length === 0) {
    return commands;
  }
  const oxlintTargets = hasScopedTargets ? classification.oxlintTargets : OXLINT_TARGETS;
  commands.push([
    "pnpm",
    [
      "exec",
      "oxlint",
      "--quiet",
      "-c",
      ".oxlintrc.json",
      ...OXLINT_CORRECTNESS_RULES.flatMap((rule) => ["--deny", rule]),
      "--",
      ...oxlintTargets,
    ],
  ]);
  return commands;
}

export function classifyChangedFiles(files, options = {}) {
  const manifest = files.some((file) =>
    /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[^/]*\.json)$/u.test(file),
  );
  const source = files.some((file) =>
    [".js", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".rs"].includes(extname(file)),
  );
  const docsOnly = files.length > 0 && files.every((file) =>
    file.endsWith(".md")
    || file.endsWith(".mdc")
    || file === ".gitmessage.ko"
    || (file.startsWith("docs/") && !file.endsWith(".mts")),
  );
  const needsArchitecture = manifest || files.some((file) =>
    hasAnyPrefix(file, ["apps/", "packages/", "crates/", "config/architecture-"])
    || file.startsWith("scripts/validate-")
    || file === "ARCHITECTURE.md",
  );
  const typecheckCommands = resolveTypecheckCommands(files, options);
  const needsTypecheck = typecheckCommands.length > 0;
  const needsDependencyAudit = files.some((file) =>
    file === "package.json" || file === "pnpm-lock.yaml" || file.endsWith("/package.json"),
  );
  const ui = files.some((file) =>
    file.startsWith("apps/web/") && [".tsx", ".css", ".scss"].includes(extname(file)),
  );
  const api = files.some((file) => file.startsWith("apps/api/"));
  const oxlintTargets = resolveOxlintTargets(files, options);
  return {
    api,
    docsOnly,
    needsArchitecture,
    needsDependencyAudit,
    needsTypecheck,
    oxlintTargets,
    source,
    typecheckCommands,
    ui,
  };
}

export function inspectHarness(root = ROOT) {
  const problems = [];
  for (const path of REQUIRED_FILES) {
    if (!existsSync(join(root, path))) problems.push(`필수 하네스 파일 누락: ${path}`);
  }

  const packagePath = join(root, "package.json");
  if (existsSync(packagePath)) {
    const packageJson = JSON.parse(readFileSync(packagePath, "utf8"));
    for (const [name, expected] of Object.entries(REQUIRED_PACKAGE_SCRIPTS)) {
      if (packageJson.scripts?.[name] !== expected) {
        problems.push(`package.json script 불일치: ${name}`);
      }
    }
  }

  const agentsPath = join(root, "AGENTS.md");
  if (existsSync(agentsPath)) {
    const agents = read(root, "AGENTS.md");
    for (const marker of [
      "<!-- agent-harness:canonical -->",
      "## 2. 언어 및 기록 정책",
      "pnpm harness:verify",
      'provider_id: "ghidra"',
      "REA_ANALYSIS_PROVIDER=ghidra",
      "### 기능 중심 네이밍 및 다중 AI 규율 강제",
      "scripts/check-naming-hygiene.mjs",
      "## 8. 운영 및 배포 정책",
      "### LLM 공통 배포 요약 카드",
      "deploy/DEPLOY_MANIFEST.json",
      "pnpm run deploy:doctor -- --json",
      "gh workflow run cloud-production-deploy.yml -f mode=smart-release",
      "## 9. 로컬 시크릿·토큰 저장 정책",
      ".env.infrastructure.local",
      "환경변수 이름 또는 마스킹된 상태만 사용한다",
    ]) {
      if (!agents.includes(marker)) problems.push(`AGENTS.md 기준 누락: ${marker}`);
    }
  }

  for (const path of ADAPTER_FILES) {
    if (existsSync(join(root, path)) && !read(root, path).includes("AGENTS.md")) {
      problems.push(`도구 어댑터가 AGENTS.md를 참조하지 않음: ${path}`);
    }
  }

  const gitignorePath = join(root, ".gitignore");
  if (existsSync(gitignorePath)) {
    const gitignore = read(root, ".gitignore");
    for (const marker of [
      "!/CLAUDE.md",
      "!/**/AGENTS.md",
      "!/.github/copilot-instructions.md",
      "!/.cursor/rules/toonstudio.mdc",
    ]) {
      if (!gitignore.includes(marker)) problems.push(`하네스 추적 예외 누락: ${marker}`);
    }
  } else {
    problems.push(".gitignore 파일 누락");
  }

  const commitlintPath = join(root, "commitlint.config.cjs");
  if (!existsSync(commitlintPath) || !read(root, "commitlint.config.cjs").includes("subject-korean")) {
    problems.push("commitlint 한글 제목 규칙이 연결되지 않음");
  }

  for (const executableHook of [".husky/prepare-commit-msg", ".husky/pre-commit", ".husky/pre-push"]) {
    const hookPath = join(root, executableHook);
    if (existsSync(hookPath) && process.platform !== "win32" && !(statSync(hookPath).mode & 0o111)) {
      problems.push(`${executableHook} 실행 권한 누락`);
    }
  }

  const ciPath = join(root, ".github/workflows/ci.yml");
  if (!existsSync(ciPath) || !read(root, ".github/workflows/ci.yml").includes("scripts/agent-harness.test.mjs")) {
    problems.push("CI 사전 검증에 agent-harness 테스트가 연결되지 않음");
  }

  const preCommitPath = join(root, ".husky/pre-commit");
  const preCommitContent = existsSync(preCommitPath) ? read(root, ".husky/pre-commit") : "";
  if (!/^\s*node scripts\/agent-harness\.mjs check\s*$/mu.test(preCommitContent)) {
    problems.push("pre-commit에 하네스 무결성 검사가 연결되지 않음");
  }
  if (!/^\s*node scripts\/check-naming-hygiene\.mjs --staged\s*$/mu.test(preCommitContent)) {
    problems.push("pre-commit에 기능 중심 네이밍 위생 검사가 연결되지 않음");
  }
  if (!/^\s*node scripts\/check-security-regressions\.mjs --staged\s*$/mu.test(preCommitContent)) {
    problems.push("pre-commit에 보안 회귀 래칫 검사가 연결되지 않음");
  }

  return problems;
}

export function parseCli(argv) {
  const command = argv[0] ?? "doctor";
  if (!["doctor", "check", "verify"].includes(command)) {
    throw new Error(`알 수 없는 하네스 명령: ${command}`);
  }
  const staged = argv.includes("--staged");
  const full = argv.includes("--full");
  const prePush = argv.includes("--pre-push");
  const baseOption = argv.find((argument) => argument.startsWith("--base="));
  if (prePush && (command !== "verify" || staged || full || baseOption)) {
    throw new Error("--pre-push는 verify 전용입니다. --staged, --base, --full과 함께 사용할 수 없습니다.");
  }
  if (staged && baseOption) throw new Error("--staged와 --base는 함께 사용할 수 없습니다.");
  return {
    command,
    staged,
    full,
    prePush,
    base: baseOption?.slice("--base=".length) || process.env.HARNESS_BASE || "origin/main",
  };
}

function printProblems(problems) {
  if (problems.length === 0) {
    console.log("에이전트 하네스 무결성 검사 통과");
    return;
  }
  console.error("에이전트 하네스 무결성 검사 실패:");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
}

function check() {
  const problems = inspectHarness();
  printProblems(problems);
  return problems.length === 0;
}

function doctor() {
  const problems = inspectHarness();
  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0], 10);
  if (nodeMajor < 24) problems.push(`Node 24 이상이 필요합니다: 현재 ${process.version}`);

  const pnpm = run("pnpm", ["--version"], { capture: true, allowFailure: true });
  if ((pnpm.status ?? 1) !== 0) {
    problems.push("pnpm을 찾지 못했습니다. corepack enable 후 다시 실행하세요.");
  } else {
    const pnpmMajor = Number.parseInt(pnpm.stdout.trim().split(".")[0], 10);
    if (pnpmMajor < 11) problems.push(`pnpm 11 이상이 필요합니다: 현재 ${pnpm.stdout.trim()}`);
  }

  const branch = run("git", ["branch", "--show-current"], { capture: true, allowFailure: true });
  const hooks = run("git", ["config", "--get", "core.hooksPath"], {
    capture: true,
    allowFailure: true,
  });
  const status = gitLines(["status", "--porcelain=v1", "-z"]);

  console.log(`Node: ${process.version}`);
  console.log(`pnpm: ${pnpm.stdout?.trim() || "없음"}`);
  console.log(`브랜치: ${branch.stdout?.trim() || "확인 실패"}`);
  console.log(`작업 트리 변경: ${status.length}개`);
  console.log(`Git hooks: ${hooks.stdout?.trim() || "미설정"}`);
  if (hooks.stdout?.trim() !== ".husky") {
    console.warn("경고: core.hooksPath가 .husky가 아닙니다. pnpm install 또는 pnpm prepare를 실행하세요.");
  }
  printProblems(problems);
}

function collectChangedFiles({ base, staged }) {
  const files = new Set();
  if (staged) {
    for (const file of gitLines(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--"])) {
      files.add(file);
    }
    return [...files].sort((left, right) => left.localeCompare(right, "en"));
  }

  for (const file of gitLines(["diff", "--name-only", "--diff-filter=ACMR", "-z", `${base}...HEAD`, "--"])) {
    files.add(file);
  }
  for (const file of gitLines(["diff", "--name-only", "--diff-filter=ACMR", "-z", "HEAD", "--"])) {
    files.add(file);
  }
  for (const file of gitLines(["ls-files", "--others", "--exclude-standard", "-z"])) {
    files.add(file);
  }
  return [...files].sort((left, right) => left.localeCompare(right, "en"));
}

function buildNamingVerifyArgs(options) {
  const args = ["scripts/check-naming-hygiene.mjs", "--all"];
  if (options.staged) return args;
  const baseRef = options.prePush
    ? (process.env.PRE_PUSH_BASE || process.env.HARNESS_BASE || "origin/main")
    : options.base;
  if (baseRef) {
    const baseExists = run("git", ["rev-parse", "--verify", "--quiet", baseRef], {
      capture: true,
      allowFailure: true,
    });
    if ((baseExists.status ?? 1) === 0 && (baseExists.stdout ?? "").trim().length > 0) {
      args.push(`--base=${baseRef}`);
    }
  }
  return args;
}

export function inspectVerifyBase(options, git = (args) => run("git", args, { capture: true, allowFailure: true })) {
  if (options.staged || options.prePush) return null;
  const ref = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${options.base}^{commit}`]);
  if (ref.status !== 0) {
    return "변경 범위 검증의 기준 커밋을 찾지 못했습니다. git fetch origin main 또는 --base=<확인한 커밋 SHA>로 다시 실행하세요.";
  }
  const sha = ref.stdout.trim();
  if (git(["merge-base", sha, "HEAD"]).status !== 0) {
    return "기준 커밋과 HEAD의 공통 커밋을 찾지 못했습니다. 얕은 체크아웃이면 이력을 더 가져오고, 아니면 --base=<확인한 커밋 SHA>를 지정하세요.";
  }
  return null;
}

function verify(options) {
  if (!check()) return;
  const baseProblem = inspectVerifyBase(options);
  if (baseProblem) { printProblems([baseProblem]); return; }
  run(process.execPath, buildNamingVerifyArgs(options));
  run(process.execPath, ["scripts/check-security-regressions.mjs", "--all"]);
  if (options.prePush) {
    run("sh", ["scripts/verify-pre-push.sh"]);
    return;
  }
  run(process.execPath, ["--test", "scripts/agent-harness.test.mjs"]);
  run(process.execPath, ["scripts/verify-pnpm-lockfile.mjs"]);

  const files = collectChangedFiles(options);
  if (files.length === 0) {
    console.log("검사할 변경 파일이 없습니다.");
    return;
  }

  console.log(`변경 파일 ${files.length}개를 기준으로 검증합니다.`);
  const sourceArgument = options.staged ? "--staged" : `--base=${options.base}`;
  run(process.execPath, ["scripts/lint-changed.mjs", sourceArgument]);
  run(process.execPath, ["scripts/secretlint-files.mjs", sourceArgument]);

  const isCi = Boolean(process.env.CI || process.env.GITHUB_ACTIONS);
  const classification = classifyChangedFiles(files, {
    changedOnly: !isCi && !options.full && !options.prePush,
    staged: options.staged,
    base: options.base,
  });
  if (classification.needsArchitecture) run("pnpm", ["run", "validate:architecture"]);
  for (const [command, commandArgs] of resolveQualityGateCommands(classification)) {
    run(command, commandArgs);
  }
  const fullTypecheckEnv = !isCi && totalmem() >= 28 * 1024 ** 3
    ? {
        ...process.env,
        TOONSTUDIO_TYPECHECK_AUTO_TUNE: process.env.TOONSTUDIO_TYPECHECK_AUTO_TUNE ?? "1",
        TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES: process.env.TOONSTUDIO_TYPECHECK_MAX_SOURCE_BYTES ?? "3145728",
        NODE_OPTIONS: [process.env.NODE_OPTIONS, "--max-old-space-size=12288"].filter(Boolean).join(" "),
      }
    : process.env;
  for (const [command, commandArgs] of classification.typecheckCommands) {
    const useHighHeapEnv = command === "pnpm" && commandArgs[0] === "run" && commandArgs[1] === "typecheck";
    run(command, commandArgs, useHighHeapEnv ? { env: fullTypecheckEnv } : undefined);
  }
  if (classification.source) run(process.execPath, ["scripts/run-changed-unit-tests.mjs", sourceArgument]);

  if (options.full) {
    if (classification.source) run("pnpm", ["run", "test:root"]);
    if (classification.needsDependencyAudit) {
      run("pnpm", ["run", "audit:security"]);
      run("pnpm", ["run", "audit:licenses"]);
    }
  }

  if (classification.ui) {
    console.log("추가 확인 필요: UI 변경에 맞는 브라우저·접근성·반응형 검증을 실행하세요.");
  }
  if (classification.api) {
    console.log("추가 확인 필요: API 변경에 맞는 인증·권한·DB 통합 테스트를 실행하세요.");
  }
  if (classification.docsOnly) console.log("문서 전용 변경으로 코드 typecheck를 생략했습니다.");
  console.log("변경 범위 기반 하네스 검증 통과");
}

function main() {
  let options;
  try {
    options = parseCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    return;
  }
  if (options.command === "doctor") doctor();
  if (options.command === "check") check();
  if (options.command === "verify") verify(options);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isMainModule()) main();
