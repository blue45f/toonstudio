import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { configDefaults, defineConfig } from "vitest/config";
import ts from "typescript";

import { engineeringTalkCiTargetCount } from "./apps/web/config/vite-engineering-talk-ci-target-count";
import { resolveVitestDatabaseTarget } from "./scripts/run-postgres-integration-tests.mjs";
import { SERIAL_TEST_FILES } from "./vitest.serial-test-files.mjs";
import { hasApiLegacyDecorators } from "./scripts/lib/vitest-api-legacy-decorator-detection.mjs";

const root = fileURLToPath(new URL("./", import.meta.url));
// 테스트가 실제로 존재하는 트리 목록(2026-08-21 기준 수집 루트 전부).
// Vitest 기본 include 는 "루트 아래 아무 데나" 라서, 트리 하나가 통째로 옮겨가거나 사라져도
// 남은 글롭이 조용히 더 적은 파일을 수집하고 스위트는 그대로 초록으로 통과한다. 수집 루트를
// 명시해두면 트리 이동(예: src/ -> apps/web)이 이 목록 수정을 강제하고, 빠뜨린 경우
// scripts/verify-toolchain-coverage.mjs 의 수집 파일 수 floor 가 게이트를 터뜨린다.
const TEST_ROOTS = ["apps", "deploy", "packages", "scripts", "tests"];
const WEB_TEST_INCLUDE = ["apps/web/**/*.{test,spec}.?(c|m)[jt]s?(x)"];
const NON_WEB_TEST_INCLUDE = [
  "apps/!(web)/**/*.{test,spec}.?(c|m)[jt]s?(x)",
  ...TEST_ROOTS.filter((dir) => dir !== "apps").map((dir) => `${dir}/**/*.{test,spec}.?(c|m)[jt]s?(x)`),
];

// Read .env.local only as a last candidate. resolveVitestDatabaseTarget accepts
// it only when it is loopback; a Neon/production URL is never inherited by the
// root test suite. DB-backed tests opt in with TEST_DATABASE_URL.
const hasExplicitTestTarget = Boolean(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);
const envPath = path.resolve(root, ".env.local");
let envFileDatabaseUrl: string | undefined;
if (!hasExplicitTestTarget && existsSync(envPath)) {
  try {
    const content = readFileSync(envPath, "utf-8");
    const match = content.match(/^DATABASE_URL=(.+)$/m);
    const dbUrl = match?.[1];
    if (dbUrl) {
      envFileDatabaseUrl = dbUrl.trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // Ignore
  }
}

const testDatabaseTarget = resolveVitestDatabaseTarget({
  environment: process.env,
  envFileDatabaseUrl,
});
process.env.DATABASE_URL = testDatabaseTarget.databaseUrl;

const workerThreadPools = new Set(["threads", "vmThreads"]);
const cliPoolIndex = process.argv.findIndex((arg) => arg === "--pool" || arg.startsWith("--pool="));
const cliPool = cliPoolIndex >= 0
  ? (process.argv[cliPoolIndex].startsWith("--pool=") ? process.argv[cliPoolIndex].slice("--pool=".length) : process.argv[cliPoolIndex + 1])
  : undefined;
const usesWorkerThreads = workerThreadPools.has(cliPool ?? process.env.VITEST_POOL ?? "");
const workerHeapMb = process.env.TOONSTUDIO_VITEST_WORKER_HEAP_MB || (process.env.CI ? "1792" : "1536");
// Vitest 4.1.12 ignores CLI --exclude when test.projects is configured; forward CLI excludes
// into root test.exclude (after SERIAL_TEST_FILES to preserve the shard-contract parser).
const cliExcludes: string[] = [];
for (let index = 2; index < process.argv.length; index += 1) {
  const arg = process.argv[index];
  if (arg === "--") break;
  if (arg === "--exclude" && index + 1 < process.argv.length) {
    cliExcludes.push(process.argv[index + 1]);
    index += 1;
  } else if (arg.startsWith("--exclude=")) {
    const value = arg.slice("--exclude=".length);
    if (value) cliExcludes.push(value);
  }
}

export default defineConfig({
  plugins: [
    engineeringTalkCiTargetCount(root),
    {
      name: "api-legacy-decorators",
      enforce: "pre",
      transform(code, id) {
        if (!id.includes("/apps/api/") || !id.endsWith(".ts") || !hasApiLegacyDecorators(code, id)) return null;
        const result = ts.transpileModule(code, {
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            experimentalDecorators: true,
            emitDecoratorMetadata: true,
            sourceMap: false,
          },
          fileName: id,
        });
        return { code: result.outputText, map: null };
      },
    },
  ],
  // Explicit test targets must not read operator dotenv files.
  envDir: hasExplicitTestTarget ? false : undefined,
  resolve: {
    alias: {
      "@": path.resolve(root, "apps/web/src"),
    },
  },
  test: {
    // 수집 루트를 이 설정 파일의 디렉터리에 고정한다(기본값은 process.cwd()라 어디서
    // 실행하느냐에 따라 수집 범위가 달라진다).
    root,
    // Vitest 4의 extends: true는 루트 include를 대체하지 않고 병합하므로,
    // 프로젝트별 include가 상호 배타적으로 동작하도록 루트 include는 비워 둔다.
    // (수집 루트 TEST_ROOTS는 verify-toolchain-coverage.mjs가 직접 읽으므로 상단에 유지한다.)
    include: [],
    environment: "node",
    // setupFiles는 아래 projects(web: i18n 포함 / non-web: DOM shim만)로 분리한다.
    projects: [
      {
        extends: true,
        test: {
          name: "web",
          include: WEB_TEST_INCLUDE,
          setupFiles: [path.resolve(root, "vitest.setup.ts")],
        },
      },
      {
        extends: true,
        test: {
          name: "non-web",
          include: NON_WEB_TEST_INCLUDE,
          setupFiles: [path.resolve(root, "vitest.setup.dom.ts")],
        },
      },
    ],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Cap worker count and child-process V8 heap ceiling without passing --max-old-space-size into worker_threads.
    ...(usesWorkerThreads ? {} : { execArgv: [`--max-old-space-size=${workerHeapMb}`] }),
    maxWorkers: Number(process.env.TOONSTUDIO_VITEST_MAX_WORKERS || 2),
    coverage: {
      provider: "v8",
      reportOnFailure: true,
      reporter: ["lcov", "text-summary"],
      include: ["apps/web/src/**/*.{ts,tsx}", "apps/api/src/**/*.ts"],
      exclude: ["**/*.{test,spec}.*", "**/*.d.ts", "**/generated/**", "**/fixtures/**"],
    },
    // .claude/worktrees/ 는 에이전트 워크플로가 격리 작업용으로 만드는 임시 git worktree(전역
    // gitignore 대상이라 커밋되진 않지만, vitest 기본 include 는 gitignore 를 안 따라가므로 이
    // 안에 있는 이 저장소의 사본까지 전부 다시 스캔해버린다) — 명시적으로 제외한다.
    // Cloudflare workerd integration은 `cloudflare:test` 가상 모듈과 전용 pool이 필요하므로
    // 루트 Node suite에 섞지 않고 `pnpm test:cloudflare-realtime`에서만 실행한다.
      exclude: [
        ...configDefaults.exclude,
        "**/.claude/worktrees/**",
        "**/.worktrees/**",
        "**/worktrees/**",
        "bundle/**",
        "crates/**/target/**",
        "openwiki/**",
        "third_party/**",
        "data/**",
        "test-results/**",
        "onnx-poc/**",
        "deploy/cloudflare-realtime/integration/**",
        // Playwright browser E2E (run via `pnpm exec playwright test`, not Vitest).
        "e2e/**",
        // node:test 는 Vitest 스위트를 찾지 못하고 파일 전체가 실패로 잡힌다.
        // 전용 `pnpm test:node-*` 스크립트가 이 파일들을 node --test 로 실행한다.
        "scripts/append-creator-bundle-local-ingest.test.mjs",
        "scripts/audit-itch-purchased-library.test.mjs",
        "scripts/check-circular-and-barrels.test.mjs",
        "scripts/deepmerge-security-compat.test.mjs",
        "scripts/lint-strict-warning-budget.test.mjs",
        "scripts/local-test-stack.test.mjs",
        "scripts/qs-security-compat.test.mjs",
        "scripts/review-delivery-acceptance-ci.test.mjs",
        "scripts/studio-autonomous-change-plan.test.mjs",
        "scripts/studio-campaign-patch-policy.test.mjs",
        "scripts/studio-competitor-watch.test.mjs",
        "scripts/studio-emerging-product-watch.test.mjs",
        "scripts/studio-merged-branch-cleanup.test.mjs",
        "scripts/studio-research-watch.test.mjs",
        "scripts/studio-seven-day-campaign.test.mjs",
        "scripts/two-cut-server-egress.test.mjs",
        "scripts/validate-studio-competitor-domain-family.test.mjs",
        "scripts/validate-studio-competitor-registry.test.mjs",
        "scripts/validate-studio-third-party-reuse.test.mjs",
        "scripts/vite-react-compiler-filter.test.mjs",
        "scripts/vitest-api-legacy-decorator-detection.test.mjs",
        "deploy/cloudflare-static/edge-api-lane-router.test.mjs",
        "deploy/cloudflare-static/edge-image-negotiator.test.mjs",
      // Timing budgets and exhaustive CPU references remain mandatory in the quiet pass
      // (vitest.perf.config.ts), without V8's hot-loop instrumentation overhead.
      ...SERIAL_TEST_FILES,
      ...cliExcludes,
    ],
  },
});
