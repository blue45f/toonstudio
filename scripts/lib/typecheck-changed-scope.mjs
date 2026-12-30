/**
 * 로컬 `--changed-only` 고속 타입체크 대상 수집 및 스코프 tsconfig 빌더.
 * CI에서는 호출하지 않고 로컬 개발/하네스 검증에서만 변경 파일과 그 전이 의존성만 검사한다.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";

import { resolveFullWebNativeCommand } from "./typecheck-native-command.mjs";
import { runTsgoTypecheck } from "./typecheck-tsgo-engine.mjs";

const GLOBAL_CONFIG_PATTERN = /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig[^/]*\.json)$/u;
const PACKAGE_JSON_PATTERN = /(?:^|\/)package\.json$/u;
const NON_TYPE_PACKAGE_JSON_KEYS = Object.freeze(new Set([
  "scripts",
  "description",
  "keywords",
  "homepage",
  "repository",
  "bugs",
  "author",
  "contributors",
  "license",
  "funding",
]));
const EXCLUDED_SCOPED_PREFIXES = Object.freeze([
  ".github/",
  "apps/api/",
  "apps/admin-web/",
  "apps/brush-lab/",
  "apps/mobile/",
  "apps/desktop-sync/",
  "deploy/",
  "artifacts/",
  "dist/",
  "worktrees/",
  ".worktrees/",
  ".claude/worktrees/",
]);
const SCOPED_SOURCE_EXTENSIONS = Object.freeze(new Set([".ts", ".tsx", ".mts", ".cts"]));
const ROOT_JS_PROGRAM_FILES = Object.freeze(new Set(["eslint.config.mjs", "postcss.config.mjs"]));
/**
 * 웹 설정 대신 자기 설정으로 검사하는 패키지.
 * 웹 설정은 canvaskit-wasm을 좁은 대역 타입으로 바꿔 읽어, 실제 엔진 타입으로 짠 이 패키지는 고치지 않은 파일도 실패한다.
 * 웹 대상에서 빼는 일과 자기 설정으로 검사하는 일이 어긋나면 아무도 보지 않는 파일이 생기므로 이 목록 하나로 둘 다 정한다.
 */
const OWN_PROJECT_PACKAGES = Object.freeze(["packages/studio-engine-skia"]);
const ownProjectPackageOf = (repoPath) => OWN_PROJECT_PACKAGES.find((dir) => repoPath.startsWith(`${dir}/`));
/**
 * 서버 코드와 웹 코드를 함께 부르는 시험. 서버는 매개변수 장식자와 BigInt를 쓰므로, 웹 설정으로 읽으면 고치지 않은 서버 파일까지 실패한다.
 * 전체 검사와 서버 검사는 이 시험을 보지 않는다. 그래서 웹 대상에서 빼는 만큼 서버에 맞춘 설정으로 여기서 따로 검사한다.
 */
const API_WEB_TEST_PREFIX = "tests/integration/api-web/";
const API_WEB_COMPILER_OPTIONS = Object.freeze({ target: "ES2022", experimentalDecorators: true, verbatimModuleSyntax: false });
const isTypeScriptSource = (repoPath) => SCOPED_SOURCE_EXTENSIONS.has(extname(repoPath).toLowerCase()) && !repoPath.endsWith(".d.ts");

function normalizeRepoPath(filePath, cwd) {
  const rel = isAbsolute(filePath) ? relative(cwd, filePath) : filePath;
  return rel.split(sep).join("/").replace(/^\.\//u, "");
}

function readGitNullLines(args, cwd, run) {
  try {
    const out = String(run("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    }));
    return out.split("\0").filter(Boolean);
  } catch {
    return [];
  }
}

function canonicalizeJsonValue(value) {
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => left.localeCompare(right, "en"))
        .map((key) => [key, canonicalizeJsonValue(value[key])]),
    );
  }
  return value;
}

function stripNonTypePackageFields(rawText) {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const filtered = {};
  for (const key of Object.keys(parsed)) {
    if (!NON_TYPE_PACKAGE_JSON_KEYS.has(key)) {
      filtered[key] = parsed[key];
    }
  }
  return JSON.stringify(canonicalizeJsonValue(filtered));
}

function isNonTypePackageJsonOnlyChange(file, { cwd, base, staged, run }) {
  if (!PACKAGE_JSON_PATTERN.test(file)) return false;
  try {
    const baseSpec = `${staged ? "HEAD" : base}:${file}`;
    const baseText = String(run("git", ["show", baseSpec], {
      cwd,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    }));
    const currentText = staged
      ? String(run("git", ["show", `:${file}`], {
          cwd,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
          stdio: ["ignore", "pipe", "ignore"],
        }))
      : readFileSync(resolve(cwd, file), "utf8");
    const baseCanonical = stripNonTypePackageFields(baseText);
    const currentCanonical = stripNonTypePackageFields(currentText);
    return baseCanonical !== null && baseCanonical === currentCanonical;
  } catch {
    return false;
  }
}

export function isScopedWebTypecheckPath(repoPath) {
  if (!repoPath || repoPath.startsWith("../")) return false;
  if (EXCLUDED_SCOPED_PREFIXES.some((prefix) => repoPath.startsWith(prefix))) return false;
  if (ownProjectPackageOf(repoPath) || repoPath.startsWith(API_WEB_TEST_PREFIX)) return false;
  if (repoPath.startsWith("e2e/") && !repoPath.endsWith(".mts")) return false;
  if (ROOT_JS_PROGRAM_FILES.has(repoPath)) return true;
  return isTypeScriptSource(repoPath);
}

/**
 * 로컬 `--changed-only` 대상 파일 목록을 수집한다.
 * 전역 설정·lockfile·선언 파일(.d.ts)이 바뀌면 안전하게 전체 샤드 검사(`fallback-full`)로 승격한다.
 * `ownProjects`는 어느 mode에서든 `runOwnProjectTypechecks`로, `apiWebFiles`는 `runApiWebTestTypecheck`로 따로 검사해야 한다.
 */
export function collectChangedTypecheckTargets({
  cwd,
  base = "origin/main",
  staged = false,
  explicitFiles = null,
  run = execFileSync,
}) {
  let candidates;
  if (Array.isArray(explicitFiles) && explicitFiles.length > 0) {
    candidates = explicitFiles.map((file) => normalizeRepoPath(file, cwd));
  } else if (staged) {
    candidates = readGitNullLines(["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", "--"], cwd, run);
  } else {
    const collected = new Set();
    const baseCandidates = readGitNullLines(["diff", "--name-only", "--diff-filter=ACMR", "-z", `${base}...HEAD`, "--"], cwd, run);
    for (const file of baseCandidates) collected.add(file);
    for (const file of readGitNullLines(["diff", "--name-only", "--diff-filter=ACMR", "-z", "HEAD", "--"], cwd, run)) {
      collected.add(file);
    }
    for (const file of readGitNullLines(["ls-files", "--others", "--exclude-standard", "-z"], cwd, run)) {
      collected.add(file);
    }
    candidates = [...collected];
  }

  const normalized = [...new Set(candidates.map((file) => normalizeRepoPath(file, cwd)))].sort((a, b) => a.localeCompare(b, "en"));
  const ownProjects = [...new Set(normalized.map(ownProjectPackageOf).filter(Boolean))];
  const present = (paths) => paths.map((file) => resolve(cwd, file)).filter((absPath) => existsSync(absPath));
  const apiWebFiles = present(normalized.filter((file) => file.startsWith(API_WEB_TEST_PREFIX) && isTypeScriptSource(file)));
  for (const file of normalized) {
    const isExcluded = EXCLUDED_SCOPED_PREFIXES.some((prefix) => file.startsWith(prefix));
    if (GLOBAL_CONFIG_PATTERN.test(file)) {
      if (isExcluded || isNonTypePackageJsonOnlyChange(file, { cwd, base, staged, run })) {
        continue;
      }
      return {
        mode: "fallback-full",
        reason: `전역 설정 파일(${file}) 변경으로 전체 샤드 타입 검사를 실행합니다.`,
        files: [],
        ownProjects,
        apiWebFiles,
      };
    }
    if (file.endsWith(".d.ts") && !isExcluded) {
      return {
        mode: "fallback-full",
        reason: `전역 선언 파일(${file}) 변경으로 전체 샤드 타입 검사를 실행합니다.`,
        files: [],
        ownProjects,
        apiWebFiles,
      };
    }
  }

  const absFiles = present(normalized.filter((file) => isScopedWebTypecheckPath(file)));

  if (absFiles.length === 0) {
    return {
      mode: "empty",
      reason: "변경된 웹·루트 TypeScript 소스 파일이 없어 로컬 변경 범위 검사를 건너뜁니다.",
      files: [],
      ownProjects,
      apiWebFiles,
    };
  }
  return { mode: "scoped", reason: null, files: absFiles, ownProjects, apiWebFiles };
}

/** `apiWebFiles`를 서버에 맞춘 설정으로 검사한다. 전이 import를 포함해 진단이 하나라도 있으면 실패한다. */
export function runApiWebTestTypecheck(apiWebFiles, { project, scratchDir }) {
  if (apiWebFiles.length === 0) return 0;
  const scoped = buildScopedTsconfig({ project, files: apiWebFiles, scratchDir, name: "tsconfig.api-web.json", overrides: API_WEB_COMPILER_OPTIONS });
  const report = runTsgoTypecheck(
    { project: scoped, scope: "changed-only" },
    { ...resolveFullWebNativeCommand({ scope: "changed-only", project: scoped }), cwd: dirname(project) },
  );
  const { diagnostics } = report;
  for (const { file = "(전역)", line = 0, column = 0, code, message } of diagnostics) process.stdout.write(`${file}(${line},${column}) TS${code}: ${message}\n`);
  if (diagnostics.length > 0) return 1;
  process.stdout.write(`[typecheck-shards] 서버와 웹을 함께 부르는 시험 ${apiWebFiles.length}개: 서버에 맞춘 설정으로 타입 검사 통과\n`);
  return 0;
}

/** `ownProjects`를 자기 tsconfig와 그 참조로 검사한다. 하나라도 실패하면 그 종료 코드를 돌려준다. */
export function runOwnProjectTypechecks(ownProjects, cwd) {
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  for (const dir of ownProjects) {
    const { status } = spawnSync(process.execPath, [tsc, "-b", dir], { cwd, stdio: "inherit" });
    if (status !== 0) return status ?? 1;
    process.stdout.write(`[typecheck-shards] ${dir}: 패키지 자기 설정으로 타입 검사 통과\n`);
  }
  return 0;
}

function readBaseTsconfig(projectPath) {
  try {
    return JSON.parse(readFileSync(projectPath, "utf8"));
  } catch {
    return {};
  }
}

/**
 * 원본 tsconfig를 extends하면서 변경 파일 + 프로젝트의 ambient .d.ts 선언만 루트로 삼는 임시 tsconfig를 생성한다.
 * TypeScript가 변경 파일의 모든 import를 전이적으로 로드하므로, `overrides`를 주지 않으면 타입 엄격도는 100% 동일하다.
 */
export function buildScopedTsconfig({ project, files, scratchDir, name = "tsconfig.changed-only.json", overrides = {} }) {
  const projectDir = dirname(project);
  const baseConfig = readBaseTsconfig(project);
  const ambientFiles = Array.isArray(baseConfig.files)
    ? baseConfig.files
        .filter((entry) => typeof entry === "string" && entry.endsWith(".d.ts"))
        .map((entry) => resolve(projectDir, entry))
    : [];
  const dtsIncludes = [];
  if (Array.isArray(baseConfig.include)) {
    for (const pattern of baseConfig.include) {
      if (typeof pattern !== "string") continue;
      if (pattern.endsWith("/*.ts") || pattern.endsWith("/**/*.ts")) {
        dtsIncludes.push(resolve(projectDir, pattern.replace(/\.ts$/u, ".d.ts")));
      } else if (pattern.endsWith(".d.ts")) {
        dtsIncludes.push(resolve(projectDir, pattern));
      }
    }
  }
  const uniqueFiles = [...new Set([...files.map((file) => resolve(file)), ...ambientFiles])];
  const baseTypeRoots = Array.isArray(baseConfig.compilerOptions?.typeRoots)
    ? baseConfig.compilerOptions.typeRoots.map((entry) => resolve(projectDir, entry))
    : existsSync(resolve(projectDir, "node_modules/@types"))
      ? [resolve(projectDir, "node_modules/@types")]
      : null;
  // tsgo는 types를 적지 않으면 @types를 자동으로 읽지 않는다. 전체 검사에서는 다른 파일이 node 타입을
  // 끌어오지만 변경 파일 몇 개만 볼 때는 빠지므로, 원본이 types를 정하지 않았다면 여기서 넣는다.
  const needsNodeTypes = !Array.isArray(baseConfig.compilerOptions?.types)
    && Boolean(baseTypeRoots?.some((root) => existsSync(resolve(root, "node"))));
  // API↔웹 통합 테스트는 Nest의 parameter decorator가 있는 API 코드를 직접 가져온다.
  // 웹 설정만 상속하면 이 테스트에 한해 정상 코드가 TS1206으로 거절된다. 검사 범위는 그대로 두고
  // API tsconfig와 동일한 데코레이터 규약을 이 변경 범위 프로그램에만 적용한다.
  const hasApiWebIntegration = uniqueFiles.some((file) => normalizeRepoPath(file, projectDir).startsWith("tests/integration/api-web/"));
  const compilerOptions = {
    ...(hasApiWebIntegration ? { experimentalDecorators: true } : {}),
    ...(baseTypeRoots ? { typeRoots: baseTypeRoots } : {}),
    ...(needsNodeTypes ? { types: ["node"] } : {}),
    ...overrides,
  };
  const scopedConfig = {
    extends: project,
    ...(Object.keys(compilerOptions).length > 0 ? { compilerOptions } : {}),
    files: uniqueFiles,
    include: [...new Set(dtsIncludes)],
    ...(Array.isArray(baseConfig.exclude)
      ? { exclude: baseConfig.exclude.map((entry) => (typeof entry === "string" ? resolve(projectDir, entry) : entry)) }
      : {}),
  };
  const scopedPath = resolve(scratchDir, name);
  writeFileSync(scopedPath, `${JSON.stringify(scopedConfig, null, 2)}\n`);
  return scopedPath;
}
