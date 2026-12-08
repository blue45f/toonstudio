/**
 * scripts/verify-toolchain-coverage.mjs
 *
 * Proves that the test runner and the type checker are still LOOKING AT the code.
 *
 * `vitest.config.ts` pins an explicit `TEST_ROOTS` list precisely so that moving a tree
 * (`apps/web/src/` -> `apps/web/`, say) forces someone to edit that list. Its own comment then promises
 * that "scripts/verify-toolchain-coverage.mjs 의 수집 파일 수 floor 가 게이트를 터뜨린다" if the
 * edit is forgotten. That script did not exist. The comment described a guard nobody had built,
 * which is worse than no comment at all: every reader since has believed they were covered.
 *
 * Why a PER-ROOT floor rather than one global total. A single total cannot detect the failure it
 * needs to detect. Once the frontend lives under `apps/`, the `apps` glob absorbs the ~2,200 tests
 * that used to be counted under `src`, so the total is unchanged while `src` silently collects
 * nothing. Only a per-root floor notices that a tree stopped contributing.
 *
 * The same argument applies to `tsc`. `tsconfig.json` matches files by glob; if a tree moves out
 * from under those globs, the remaining matches keep the project non-empty, so **TS18003 never
 * fires and `tsc` exits 0 having checked almost nothing.** A green typecheck is not evidence that
 * anything was typechecked. This gate counts the actual input list.
 *
 * Usage:
 *   node scripts/verify-toolchain-coverage.mjs           # verify against the recorded floors
 *   node scripts/verify-toolchain-coverage.mjs --update  # re-record floors (review the diff!)
 *
 * Floors are a RATCHET: they only ever move up. Deleting tests is legitimate, but it has to be a
 * deliberate `--update` with the drop visible in the commit, never a silent slide.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import ts from "typescript";

import { REPO_ROOT } from "./lib/repo-paths.mjs";

const BASELINE_PATH = join(REPO_ROOT, "scripts", "toolchain-coverage-baseline.json");
const VITEST_CONFIG_PATH = join(REPO_ROOT, "vitest.config.ts");

/**
 * Tolerance below the recorded floor. Zero on purpose: a single test file quietly leaving the
 * collection set is exactly the event this gate exists to catch, and unlike a byte-size ratchet
 * there is no measurement noise to absorb here.
 */
const ALLOWED_SHORTFALL = 0;

/**
 * Reads `TEST_ROOTS` out of vitest.config.ts rather than duplicating it. A second copy of the list
 * would drift, and a gate that checks a stale copy of the thing it guards is theatre.
 */
function readTestRoots() {
  const source = readFileSync(VITEST_CONFIG_PATH, "utf8");
  const match = source.match(/const\s+TEST_ROOTS\s*=\s*\[([^\]]*)\]/);
  if (!match) {
    throw new Error(
      "Could not find TEST_ROOTS in vitest.config.ts. If the collection roots moved or were "
      + "renamed, update this parser deliberately — do not delete the check.",
    );
  }
  const roots = [...match[1].matchAll(/["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  if (roots.length === 0) {
    throw new Error("TEST_ROOTS parsed as empty. Refusing to certify zero coverage.");
  }
  return roots;
}

/**
 * Counts test files per root the way Vitest would, using git so that ignored and untracked
 * scratch files cannot inflate the number. `--cached --others --exclude-standard` matches what is
 * actually committed or stageable, which is the population a CI run would see.
 */
function collectTestFilesFromFs(roots) {
  const skipDirs = new Set([
    "node_modules",
    ".git",
    "dist",
    "artifacts",
    "coverage",
    "worktrees",
    ".worktrees",
    ".claude",
    ".next",
  ]);
  const testFile = /\.(test|spec)\.[cm]?[jt]sx?$/;
  const counts = Object.fromEntries(roots.map((root) => [root, 0]));
  for (const root of roots) {
    const startDir = join(REPO_ROOT, root);
    if (!existsSync(startDir)) continue;
    const stack = [startDir];
    while (stack.length > 0) {
      const dir = stack.pop();
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (skipDirs.has(entry.name) || entry.name.startsWith("__diag")) continue;
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
        } else if (entry.isFile() && testFile.test(entry.name)) {
          counts[root] += 1;
        }
      }
    }
  }
  return counts;
}

function countTestFilesByRoot(roots) {
  let stdout;
  try {
    stdout = execFileSync(
      "git",
      ["ls-files", "--cached", "--others", "--exclude-standard"],
      { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch {
    // 격리 worktree 샌드박스 등 상위 .git 경로 접근이 제한된 환경에서만 로컬 트리 스캔으로 폴백한다.
    return collectTestFilesFromFs(roots);
  }
  const testFile = /\.(test|spec)\.[cm]?[jt]sx?$/;
  const counts = Object.fromEntries(roots.map((root) => [root, 0]));
  for (const line of stdout.split("\n")) {
    const file = line.trim();
    if (!file || !testFile.test(file)) continue;
    for (const root of roots) {
      if (file === root || file.startsWith(`${root}/`)) {
        counts[root] += 1;
        break;
      }
    }
  }
  return counts;
}

function addRepoSourceFile(files, candidate) {
  if (!candidate || candidate.endsWith(".d.ts") || candidate.endsWith(".d.mts") || candidate.endsWith(".d.cts")) {
    return false;
  }
  const file = isAbsolute(candidate) ? candidate : resolve(REPO_ROOT, candidate);
  if (!existsSync(file) || !statSync(file).isFile()) return false;
  const repoRelative = relative(REPO_ROOT, file);
  if (
    repoRelative === ".."
    || repoRelative.startsWith(`..${sep}`)
    || isAbsolute(repoRelative)
    || repoRelative.split(sep).includes("node_modules")
  ) {
    return false;
  }
  files.add(repoRelative);
  return true;
}

function collectRecursiveIncludeDirs(rawConfig, baseDir) {
  const dirs = [];
  for (const pattern of rawConfig?.include ?? []) {
    if (typeof pattern !== "string") continue;
    const marker = pattern.indexOf("/**/");
    if (marker < 0) continue;
    dirs.push(resolve(baseDir, pattern.slice(0, marker)));
  }
  return dirs;
}

function isUnderRecursiveInclude(candidateDir, recursiveIncludeDirs) {
  return recursiveIncludeDirs.some(
    (incDir) => candidateDir === incDir || candidateDir.startsWith(`${incDir}${sep}`),
  );
}

function collectPathMappedWorkspaceFiles(files, options, baseDir, recursiveIncludeDirs) {
  const paths = options?.paths;
  if (!paths) return;
  const sourceFileExt = /\.[cm]?[jt]sx?$/i;
  const skipDirs = new Set(["node_modules", ".git", "dist", "artifacts", "coverage"]);
  for (const targets of Object.values(paths)) {
    if (!Array.isArray(targets)) continue;
    for (const rawTarget of targets) {
      const wildcardIndex = rawTarget.indexOf("*");
      const baseTarget = wildcardIndex >= 0 ? rawTarget.slice(0, wildcardIndex) : rawTarget;
      const resolved = resolve(options.pathsBasePath ?? baseDir, baseTarget);
      if (!existsSync(resolved)) continue;
      if (statSync(resolved).isFile()) {
        addRepoSourceFile(files, resolved);
      } else if (wildcardIndex >= 0 && statSync(resolved).isDirectory()) {
        if (isUnderRecursiveInclude(resolved, recursiveIncludeDirs)) continue;
        const stack = [resolved];
        while (stack.length > 0) {
          const dir = stack.pop();
          let entries;
          try {
            entries = readdirSync(dir, { withFileTypes: true });
          } catch {
            continue;
          }
          for (const entry of entries) {
            if (skipDirs.has(entry.name)) continue;
            const fullPath = join(dir, entry.name);
            if (entry.isDirectory()) {
              stack.push(fullPath);
            } else if (entry.isFile() && sourceFileExt.test(entry.name)) {
              addRepoSourceFile(files, fullPath);
            }
          }
        }
      }
    }
  }
}

/**
 * Resolves the tsconfig input set using TypeScript's config parser (`ts.readConfigFile` +
 * `ts.parseJsonConfigFileContent`) across the project, any `projectReferences`, and local
 * non-`.d.ts` `paths` workspace targets. Avoids spawning `tsc --listFilesOnly`, which builds a
 * full 24k-file AST/Program and blows past the 8 GiB heap ceiling on CI runners.
 */
function countTypecheckedFiles(project) {
  const entryConfigPath = resolve(REPO_ROOT, project);
  if (!existsSync(entryConfigPath)) return null;

  const files = new Set();
  const visitedConfigs = new Set();
  const configQueue = [entryConfigPath];

  while (configQueue.length > 0) {
    const configPath = configQueue.pop();
    if (!configPath || visitedConfigs.has(configPath) || !existsSync(configPath)) continue;
    visitedConfigs.add(configPath);

    const read = ts.readConfigFile(configPath, ts.sys.readFile);
    if (read.error || !read.config) continue;

    const baseDir = dirname(configPath);
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, baseDir, undefined, configPath);

    for (const candidate of parsed.fileNames) {
      addRepoSourceFile(files, candidate);
    }
    collectPathMappedWorkspaceFiles(
      files,
      parsed.options,
      baseDir,
      collectRecursiveIncludeDirs(read.config, baseDir),
    );

    for (const ref of parsed.projectReferences ?? []) {
      const candidateRef = resolve(baseDir, ref.path);
      const refConfigPath = existsSync(candidateRef) && statSync(candidateRef).isDirectory()
        ? join(candidateRef, "tsconfig.json")
        : candidateRef;
      if (!visitedConfigs.has(refConfigPath)) {
        configQueue.push(refConfigPath);
      }
    }
  }

  return files.size;
}

function loadBaseline() {
  if (!existsSync(BASELINE_PATH)) return null;
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
}

function main() { // NOSONAR javascript:S3776
  const update = process.argv.includes("--update");
  const roots = readTestRoots();
  const testCounts = countTestFilesByRoot(roots);
  const typecheckedFiles = countTypecheckedFiles("tsconfig.json");

  const measured = {
    testFilesByRoot: testCounts,
    testFilesTotal: Object.values(testCounts).reduce((a, b) => a + b, 0),
    typecheckedFiles,
  };

  if (update) {
    const next = {
      $comment:
        "Per-root floors for scripts/verify-toolchain-coverage.mjs. Ratchet only — regenerate with "
        + "`node scripts/verify-toolchain-coverage.mjs --update` and review the diff in the commit.",
      recordedAt: new Date().toISOString().slice(0, 10),
      ...measured,
    };
    writeFileSync(BASELINE_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`recorded floors -> ${relative(REPO_ROOT, BASELINE_PATH)}`);
    for (const root of roots) console.log(`  ${root}: ${testCounts[root]} test files`);
    console.log(`  typechecked files: ${typecheckedFiles ?? "(unavailable)"}`);
    return;
  }

  const baseline = loadBaseline();
  if (!baseline) {
    console.error(
      `Missing ${relative(REPO_ROOT, BASELINE_PATH)}.\n`
      + "Record it once with: node scripts/verify-toolchain-coverage.mjs --update",
    );
    process.exit(1);
  }

  const failures = [];
  const notes = [];

  for (const root of roots) {
    const floor = baseline.testFilesByRoot?.[root];
    const actual = testCounts[root];
    if (floor === undefined) {
      notes.push(`new collection root "${root}" (${actual} files) — not yet in the baseline`);
      continue;
    }
    if (actual < floor - ALLOWED_SHORTFALL) {
      failures.push(
        `collection root "${root}" dropped from ${floor} to ${actual} test files. `
        + "If the tree moved, add its new location to TEST_ROOTS in vitest.config.ts; if tests were "
        + "deliberately removed, re-record with --update so the drop is visible in the commit.",
      );
    } else if (actual > floor) {
      notes.push(`${root}: ${floor} -> ${actual} (+${actual - floor})`);
    }
  }

  for (const root of Object.keys(baseline.testFilesByRoot ?? {})) {
    if (!roots.includes(root)) {
      failures.push(
        `collection root "${root}" disappeared from TEST_ROOTS in vitest.config.ts. Its `
        + `${baseline.testFilesByRoot[root]} test files are no longer collected by anything.`,
      );
    }
  }

  if (typeof baseline.typecheckedFiles === "number" && typeof typecheckedFiles === "number") {
    if (typecheckedFiles < baseline.typecheckedFiles - ALLOWED_SHORTFALL) {
      failures.push(
        `tsc input set shrank from ${baseline.typecheckedFiles} to ${typecheckedFiles} files. `
        + "A green typecheck over a shrinking input set is not evidence of anything — check whether "
        + "a tree moved out from under the tsconfig globs.",
      );
    } else if (typecheckedFiles > baseline.typecheckedFiles) {
      notes.push(`typechecked files: ${baseline.typecheckedFiles} -> ${typecheckedFiles}`);
    }
  }

  for (const note of notes) console.log(`note: ${note}`);

  if (failures.length > 0) {
    console.error("\ntoolchain coverage regressed:");
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log(
    `toolchain coverage OK — ${measured.testFilesTotal} test files across ${roots.length} roots, `
    + `${typecheckedFiles ?? "?"} files typechecked.`,
  );
}

main();
