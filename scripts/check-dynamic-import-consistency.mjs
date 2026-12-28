#!/usr/bin/env node
/**
 * 동적 import 일관성 · lazyRetry 전환 · 정적+동적 분할 회귀 차단 게이트.
 *
 * 사용법:
 *   node scripts/check-dynamic-import-consistency.mjs
 *   node scripts/check-dynamic-import-consistency.mjs --json
 *   node scripts/check-dynamic-import-consistency.mjs --write-baseline
 *   node scripts/check-dynamic-import-consistency.mjs --root <dir>
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { buildEagerGraph, resolveStudioEntries } from "./lib/studio-eager-graph.mjs";
import { createRepoIndex } from "./lib/repo-index.mjs";
import { scriptKindFor } from "./lib/studio-eager-graph-scan.mjs";

export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_BASELINE_REL = "config/dynamic-import-ratchet.json";
const SOURCE_EXT_RE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
const TEST_FILE_RE = /(?:^|\/)(?:__tests__|__fixtures__|test-fixtures)\/|(?:\.(?:test|spec|test\.helper)|[.-]test-(?:helpers?|fixtures?|support|utils)|-browser-fixture)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
const LAZY_RETRY_HELPER = "apps/web/src/shared/lib/lazy-retry.ts";
const SPLIT_HEADROOM_WARNING = 5;
const SPLIT_DIAGNOSTIC_LIMIT = 8;
const SPLIT_IMPORT_SITE_LIMIT = 3;
const comparePath = (a, b) => a === b ? 0 : a < b ? -1 : 1;

function recordImportSite(targets, target, importer, specifier) {
  let sites = targets.get(target);
  if (!sites) targets.set(target, sites = []);
  sites.push({ importer, specifier });
}

function sortImportSites(sites) {
  return sites.slice().sort((a, b) => comparePath(a.importer, b.importer) || comparePath(a.specifier, b.specifier));
}

function countLazyCallsAst(text, fileName) {
  if (!text.includes("lazy")) return { rawLazyCalls: 0, lazyRetryCalls: 0 };
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, scriptKindFor(fileName));
  let rawLazyCalls = 0;
  let lazyRetryCalls = 0;
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const isBareLazy = ts.isIdentifier(expr) && expr.text === "lazy";
      const isReactLazy = ts.isPropertyAccessExpression(expr)
        && ts.isIdentifier(expr.expression) && expr.expression.text === "React" && expr.name.text === "lazy";
      if (isBareLazy || isReactLazy) rawLazyCalls += 1;
      if (ts.isIdentifier(expr) && expr.text === "lazyRetry") lazyRetryCalls += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { rawLazyCalls, lazyRetryCalls };
}

function hasTsConfig(root) {
  return existsSync(path.join(root, "tsconfig.json"));
}

export function checkDynamicImportConsistency({ root = DEFAULT_ROOT, baselinePath = DEFAULT_BASELINE_REL, baseline: inlineBaseline = null } = {}) {
  const startedAt = performance.now();
  const resolvedRoot = path.resolve(root);
  const absBaseline = path.join(resolvedRoot, baselinePath);
  const baseline = inlineBaseline ?? JSON.parse(readFileSync(absBaseline, "utf8"));
  const index = createRepoIndex(resolvedRoot);
  const files = index.files.filter((f) => f.startsWith("apps/web/src/") && SOURCE_EXT_RE.test(f) && !TEST_FILE_RE.test(f));
  const resolver = hasTsConfig(resolvedRoot) ? index : null;

  let rawLazyCalls = 0;
  let rawLazyFiles = 0;
  let lazyRetryCalls = 0;
  const byFileCounts = new Map();
  const staticTargets = new Map();
  const dynamicTargets = new Map();

  for (const rel of files) {
    const text = index.buffer(rel).toString("utf8");
    const counts = countLazyCallsAst(text, rel);
    byFileCounts.set(rel, counts);
    lazyRetryCalls += counts.lazyRetryCalls;
    if (rel !== LAZY_RETRY_HELPER && counts.rawLazyCalls > 0) {
      rawLazyCalls += counts.rawLazyCalls;
      rawLazyFiles += 1;
    }
    if (resolver) {
      const edges = index.edges(rel);
      for (const spec of edges.static) {
        const res = resolver.resolve(spec, rel);
        if (res.kind === "module") recordImportSite(staticTargets, res.file, rel, spec);
      }
      for (const spec of edges.dynamic) {
        const res = resolver.resolve(spec, rel);
        if (res.kind === "module") recordImportSite(dynamicTargets, res.file, rel, spec);
      }
    }
  }

  const staticDynamicSplits = [...dynamicTargets.keys()].filter((file) => staticTargets.has(file)).sort();
  const splitDetails = staticDynamicSplits.map(module => ({
    module,
    staticImports: sortImportSites(staticTargets.get(module)),
    dynamicImports: sortImportSites(dynamicTargets.get(module)),
  }));
  const violations = [];

  for (const requiredFile of baseline.requiredLazyRetryFiles ?? []) {
    const counts = byFileCounts.get(requiredFile);
    if (!counts) violations.push(`필수 lazyRetry 대상 파일이 없습니다: ${requiredFile}`);
    else if (counts.rawLazyCalls > 0) violations.push(`필수 파일에 원시 lazy()가 남아 있습니다: ${requiredFile} (${counts.rawLazyCalls}건)`);
    else if (counts.lazyRetryCalls < 1) violations.push(`필수 파일에 lazyRetry() 사용이 확인되지 않습니다: ${requiredFile}`);
  }

  if (resolver && existsSync(path.join(resolvedRoot, "apps/web/index.html"))) {
    const entries = resolveStudioEntries(resolvedRoot);
    if (entries.length > 0 && entries.every((entry) => existsSync(path.join(resolvedRoot, entry)))) {
      const eager = buildEagerGraph({ root: resolvedRoot, entries, resolver, index });
      for (const boundary of baseline.criticalLazyBoundaries ?? []) {
        if (eager.modules.has(boundary)) {
          violations.push(`핵심 지연 경계가 초기 진입 그래프에 정적으로 포함되었습니다: ${boundary}`);
        }
      }
    }
  }

  if (rawLazyCalls > baseline.maxRawLazyCalls) {
    violations.push(`원시 React.lazy()/lazy() 호출 수 상한 초과: 현재 ${rawLazyCalls}건 > 기준선 ${baseline.maxRawLazyCalls}건`);
  }
  if (rawLazyFiles > baseline.maxRawLazyFiles) {
    violations.push(`원시 lazy() 보유 파일 수 상한 초과: 현재 ${rawLazyFiles}개 > 기준선 ${baseline.maxRawLazyFiles}개`);
  }
  if (staticDynamicSplits.length > baseline.maxStaticDynamicSplits) {
    violations.push(`정적+동적 동시 import 분할 모듈 상한 초과: 현재 ${staticDynamicSplits.length}개 > 기준선 ${baseline.maxStaticDynamicSplits}개`);
  }

  return {
    ok: violations.length === 0,
    durationMs: Math.round(performance.now() - startedAt),
    scannedFiles: files.length,
    splitModules: staticDynamicSplits,
    splitDetails,
    metrics: {
      rawLazyCalls,
      rawLazyFiles,
      lazyRetryCalls,
      staticDynamicSplits: staticDynamicSplits.length,
      staticDynamicSplitHeadroom: baseline.maxStaticDynamicSplits - staticDynamicSplits.length,
    },
    baseline: {
      maxRawLazyCalls: baseline.maxRawLazyCalls,
      maxRawLazyFiles: baseline.maxRawLazyFiles,
      maxStaticDynamicSplits: baseline.maxStaticDynamicSplits,
    },
    violations,
  };
}

function formatSplitDiagnostics(report) {
  const details = report.splitDetails ?? [];
  const headroom = report.metrics.staticDynamicSplitHeadroom ?? report.baseline.maxStaticDynamicSplits - report.metrics.staticDynamicSplits;
  if (headroom > SPLIT_HEADROOM_WARNING || details.length === 0) return [];
  const candidates = details.slice().sort((a, b) =>
    b.staticImports.length - a.staticImports.length || b.dynamicImports.length - a.dynamicImports.length || comparePath(a.module, b.module));
  const lines = ["", `정적+동적 분할 후보 ${Math.min(SPLIT_DIAGNOSTIC_LIMIT, candidates.length)}/${candidates.length}개 (정적 import 경로 수 순, 실제 로딩 시간·크기가 아님):`];
  for (const item of candidates.slice(0, SPLIT_DIAGNOSTIC_LIMIT)) {
    lines.push(`  - ${item.module}`);
    for (const [label, sites] of [["정적", item.staticImports], ["동적", item.dynamicImports]]) {
      lines.push(`    ${label} ${sites.length}개: ${sites.slice(0, SPLIT_IMPORT_SITE_LIMIT).map(({ importer, specifier }) =>
        `${importer} → ${JSON.stringify(specifier)}`).join(", ")}${sites.length > SPLIT_IMPORT_SITE_LIMIT ? ` 외 ${sites.length - SPLIT_IMPORT_SITE_LIMIT}개` : ""}`);
    }
  }
  lines.push("  전체 양쪽 import 경로는 --json의 splitDetails에서 확인할 수 있습니다.");
  return lines;
}

export function formatReport(report) {
  const headroom = report.metrics.staticDynamicSplitHeadroom ?? report.baseline.maxStaticDynamicSplits - report.metrics.staticDynamicSplits;
  const lines = [
    `[dynamic-import-gate] 동적 import 일관성 검사 ${report.ok ? "통과" : "실패"} (${report.durationMs}ms)`,
    `- 검사 파일: ${report.scannedFiles}개`,
    `- 원시 lazy() 호출: ${report.metrics.rawLazyCalls}건 (${report.metrics.rawLazyFiles}개 파일) / 기준선 <= ${report.baseline.maxRawLazyCalls}건 (${report.baseline.maxRawLazyFiles}개 파일)`,
    `- lazyRetry() 표준 적용: ${report.metrics.lazyRetryCalls}건`,
    `- 정적+동적 분할 모듈: ${report.metrics.staticDynamicSplits}개 / 기준선 <= ${report.baseline.maxStaticDynamicSplits}개`,
    `- 정적+동적 분할 모듈 여유: ${headroom >= 0 ? `${headroom}개` : `상한 초과 ${-headroom}개`}`,
  ];
  if (report.violations.length > 0) {
    lines.push("", `위반 ${report.violations.length}건:`);
    for (const v of report.violations) lines.push(`  - ${v}`);
  }
  lines.push(...formatSplitDiagnostics(report));
  return lines.join("\n");
}

export function parseCliArgs(argv) {
  const options = { root: DEFAULT_ROOT, json: false, help: false, writeBaseline: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--write-baseline") options.writeBaseline = true;
    else if (arg === "--root") options.root = path.resolve(argv[++i] ?? "");
    else if (arg.startsWith("--root=")) options.root = path.resolve(arg.slice("--root=".length));
    else throw new Error(`알 수 없는 옵션: ${arg}`);
  }
  return options;
}

function main() {
  const options = parseCliArgs(process.argv.slice(2));
  if (options.help) {
    console.log("사용법: node scripts/check-dynamic-import-consistency.mjs [--root <dir>] [--json] [--write-baseline]");
    return;
  }
  const report = checkDynamicImportConsistency({ root: options.root });
  if (options.writeBaseline && report.violations.every((v) => !v.includes("필수") && !v.includes("핵심 지연 경계"))) {
    const baselineAbs = path.join(options.root, DEFAULT_BASELINE_REL);
    const current = JSON.parse(readFileSync(baselineAbs, "utf8"));
    current.maxRawLazyCalls = Math.min(current.maxRawLazyCalls, report.metrics.rawLazyCalls);
    current.maxRawLazyFiles = Math.min(current.maxRawLazyFiles, report.metrics.rawLazyFiles);
    current.maxStaticDynamicSplits = Math.min(current.maxStaticDynamicSplits, report.metrics.staticDynamicSplits);
    writeFileSync(baselineAbs, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  }
  console.log(options.json ? JSON.stringify(report, null, 2) : formatReport(report));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]))) {
  main();
}
