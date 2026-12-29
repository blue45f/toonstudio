#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { buildShardVitestCommands } from "./lib/studio-foundation-runner.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TARGETS_FILE = new URL("./ci-required-vitest-targets.txt", import.meta.url);
const GLOB_PATTERN = /[*?[\]]/u;
const CROSS_SOURCE_AI_CONTRACT = "tests/generative-ai-request-coverage.test.ts";
const SAFE_TARGET = /^(?:apps|deploy|packages|scripts|tests\/integration|tests\/unit\/contracts)\/[A-Za-z0-9_./*?\[\]-]+$/u;

export const SHARD_NAMES = Object.freeze([
  "product",
  "studio-foundation",
  "studio-editing",
  "studio-3d",
  "studio-character",
]);

export const SHARD_COMMANDS = Object.freeze({
  product: Object.freeze([
    Object.freeze({
      label: "API follow-up and repository contracts",
      argv: Object.freeze([
        "bash",
        "-lc",
        [
          "node --experimental-strip-types --test --test-concurrency=1",
          "scripts/api-followup-unit.test.mjs",
          "scripts/api-followup-ci-policy.test.mjs",
          "scripts/qs-security-compat.test.mjs",
          "scripts/deepmerge-security-compat.test.mjs",
          "scripts/plist-security-compat.test.mjs",
          "scripts/domutils-security-compat.test.mjs",
          "scripts/verify-product-tour-live.test.mjs",
          "&& pnpm run validate:architecture",
          "&& pnpm run verify:csp",
          "&& pnpm run verify:toolchain-coverage",
        ].join(" "),
      ]),
    }),
  ]),
  "studio-foundation": Object.freeze([
    Object.freeze({
      label: "Studio dependency-free contracts",
      argv: Object.freeze([
        "node",
        "--test",
        "scripts/verify-studio-p2p-huddle.test.mjs",
        "scripts/studio-offline-resilience.test.mjs",
        "scripts/verify-studio-menus-ci.test.mjs",
        "scripts/creator-bundle-native-proof.test.mjs",
      ]),
    }),
  ]),
  "studio-editing": Object.freeze([
    Object.freeze({
      label: "Material brush and portfolio contracts",
      argv: Object.freeze([
        "bash",
        "-lc",
        "pnpm run test:studio-material-brush && pnpm exec tsx scripts/audit-studio-brush-quality-portfolio.mts",
      ]),
    }),
  ]),
  "studio-3d": Object.freeze([
    Object.freeze({
      label: "배경 저작 회귀 등록과 보조 화면 판정 계약",
      argv: Object.freeze([
        "node", "--test", "--test-concurrency=1",
        "scripts/ci-background-authoring.test.mjs",
        "e2e/helpers/studio-bg3d-component-ui-contract.test.mjs",
      ]),
    }),
  ]),
  "studio-character": Object.freeze([]),
});

export function parseRequiredTargets(source) {
  return source
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

export const REQUIRED_VITEST_TARGETS = Object.freeze(
  parseRequiredTargets(readFileSync(TARGETS_FILE, "utf8")),
);

function isDirectoryTarget(target) {
  return !GLOB_PATTERN.test(target) && extname(target) === "";
}

export function shardForTarget(target) {
  if (
    target.startsWith("apps/api/")
    // 생성형 요청 정책은 서버 라우트·브라우저 CSP·모델 목록을 같이 검증한다.
    || target === CROSS_SOURCE_AI_CONTRACT
    || target.startsWith("apps/admin-web/")
    || target === "packages/contracts/src/admin-cloud-workboard.test.ts"
    || target === "packages/contracts/src/admin-nestjs-quality.test.ts"
    || target === "packages/contracts/src/admin-production-change.test.ts"
    || target === "packages/contracts/src/admin-workspace"
    || target.startsWith("packages/contracts/src/admin-workspace/")
    || target === "scripts/admin-workspace-database-contract.test.mjs"
    || target === "scripts/admin-nestjs-quality-database-contract.test.mjs"
    || target === "scripts/admin-production-changes-database-contract.test.mjs"
    || target === "scripts/admin-database-contract.test.mjs"
    || target === "scripts/admin-database-feature-contracts.test.mjs"
    || target === "scripts/run-postgres-integration-tests.test.mjs"
    || target === "apps/web/config/vite-admin-quality-entry.test.ts"
    || target === "apps/web/src/domains/admin/router/AdminRouter.test.tsx"
    || target === "apps/web/src/domains/creator/production-hub"
    || target.startsWith("apps/web/src/domains/creator/production-hub/")
    || target === "packages/contracts/src/production-workflow.test.ts"
    || target.startsWith("deploy/cloudflare-analytics/")
    || target === "scripts/deploy-canonical-guide.test.mjs"
    || target === "scripts/deploy-cloudflare-analytics.test.mjs"
    || target === "scripts/deploy-docs-contract.test.mjs"
    || target === "scripts/multi-env-dynamic-deploy.test.mjs"
    || target === "scripts/free-database-federation.test.mjs"
    || target === "scripts/prepare-managed-database-bootstrap.test.mjs"
    || target === "scripts/provision-cloudflare-free-data-plane.test.mjs"
    || target === "scripts/provision-gcp-free-data-plane.test.mjs"
    || target.startsWith("packages/contracts/")
    // 기능 문서를 디스크에서 읽어 코드와 대조하는 시험은 문서를 내려받는 product 샤드에서만 돈다.
    || target === "apps/web/src/domains/creator/assistant/webtoon-tension-map-docs.test.ts"
    || target === "apps/web/src/domains/creator/charm/studio-charm-bar-host-contract.test.ts"
    || target === "apps/web/src/domains/learn/accessible-webtoon-guide-docs.test.ts"
    || target === "apps/web/src/domains/legal/technology/engineering-architecture-guide-runtime.facts.test.ts"
    || target === "apps/web/src/domains/legal/technology/engineering-talk-deck-content.test.ts"
    || target === "apps/web/src/domains/legal/technology/engineering-library-guide-areas-b.test.ts"
    || target === "tests/integration/web-api/domains/creator/virtual-space/studio-virtual-space-design-closure.test.ts"
    || target === "apps/web/src/domains/creator/ecosystem/reader-feedback-docs.test.ts"
    || target === "apps/web/src/domains/creator/branching-cuttoon/branching-cuttoon-docs.test.ts"
    || target === "apps/web/src/domains/creator/branching-cuttoon/model/branching-cuttoon-docs.test.ts"
    || target.startsWith("apps/web/src/domains/fortune/")
    || target.startsWith("apps/web/src/shared/catalog/")
    || target === "apps/web/src/shared/lib/__tests__/search.test.ts"
    || target === "apps/web/src/platform/search-client.test.ts"
    || target === "apps/web/src/platform/use-paginated-search.test.tsx"
  ) {
    return "product";
  }

  if (
    target.includes("/vrm/")
    || target.includes("/character-shaper/")
    || target.includes("/character-platform/")
    || target === "scripts/lib/character-psd-reference-compositor.test.mjs"
    || target === "apps/web/src/domains/creator/virtual-space"
    || target.startsWith("apps/web/src/domains/creator/virtual-space/")
    || target === "scripts/verify-virtual-studio-art-manifest.test.mjs"
    || target === "apps/web/src/domains/creator/workspace/webtoon-object-creator.gating.test.ts"
    || target === "apps/web/tools/browser-harnesses/studio-vrm-harness-preset.test.ts"
  ) {
    return "studio-character";
  }

  if (
    target.includes("/bg3d/")
    || target === "apps/web/src/app/studio-cross-origin-isolation.test.ts"
    || target === "scripts/verify-studio-3d-console.test.ts"
    || target === "scripts/lib/studio-3d-production-audit-policy.test.mjs"
    || target === "apps/web/src/domains/creator/workspace"
    || target.startsWith("apps/web/src/domains/creator/workspace/")
  ) {
    return "studio-3d";
  }

  if (
    target.includes("/brush/")
    || target.includes("/brush-lab/")
    || target.includes("/canvas/")
    || target.includes("/color/")
    || target === "apps/web/src/domains/creator/export"
    || target.includes("/creator/export/")
    || target.includes("/layer")
    || target.includes("/vector/")
    || target.includes("StudioColor")
    || target.includes("StudioInspector")
    || target.includes("StudioSelection")
    || target.includes("useStudioAdjustmentLayerCommands")
    || target.includes("/studio-color-range")
    || target.includes("/studio-group-resize")
    || target.includes("/studio-large-epics")
    || target.includes("/studio-live-adjustment")
    || target.includes("/studio-live-transform")
    || target.includes("/studio-menubar")
    || target.includes("/studio-page-lazy-ui")
    || target.includes("/studio-palette")
    || target.includes("/studio-selection")
    || target.includes("/studio-smart-filter")
    || target.includes("/ai/studio-stroke-proposal")
  ) {
    return "studio-editing";
  }

  return "studio-foundation";
}

export function targetsByShard(targets = REQUIRED_VITEST_TARGETS) {
  const result = Object.fromEntries(SHARD_NAMES.map((name) => [name, []]));
  for (const target of targets) {
    result[shardForTarget(target)].push(target);
  }
  return result;
}

export function compactTargets(targets) {
  const unique = [...new Set(targets)].sort();
  const directories = unique.filter(isDirectoryTarget);
  return unique.filter((target) => (
    !directories.some((directory) => target !== directory && target.startsWith(`${directory}/`))
  ));
}

export function targetIsCovered(target, executionTargets) {
  return executionTargets.some((candidate) => (
    candidate === target
    || (isDirectoryTarget(candidate) && target.startsWith(`${candidate}/`))
  ));
}

export function executionTargetsByShard(targets = REQUIRED_VITEST_TARGETS) {
  const required = targetsByShard(targets);
  return Object.fromEntries(
    SHARD_NAMES.map((name) => [name, compactTargets(required[name])]),
  );
}

export function assertShardManifest(targets = REQUIRED_VITEST_TARGETS) {
  const sorted = [...targets].sort();
  if (targets.length === 0) throw new Error("CI regression target manifest is empty");
  if (new Set(targets).size !== targets.length) {
    throw new Error("CI regression target manifest contains duplicate arguments");
  }
  if (targets.some((target, index) => target !== sorted[index])) {
    throw new Error("CI regression target manifest must stay sorted");
  }
  for (const target of targets) {
    if ((target !== CROSS_SOURCE_AI_CONTRACT && !SAFE_TARGET.test(target)) || target.includes("..")) {
      throw new Error(`Unsafe CI regression target: ${target}`);
    }
  }

  const required = targetsByShard(targets);
  const execution = executionTargetsByShard(targets);
  for (const name of SHARD_NAMES) {
    if (required[name].length === 0) throw new Error(`CI regression shard is empty: ${name}`);
    for (const target of required[name]) {
      if (!targetIsCovered(target, execution[name])) {
        throw new Error(`CI regression target is not executed by ${name}: ${target}`);
      }
    }
  }
}

function runCommand({ label, argv }) {
  console.log(`\n[core-regressions] ${label}`);
  const result = spawnSync(argv[0], argv.slice(1), {
    cwd: ROOT,
    env: process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}`);
  }
}

export function runShard(name) {
  if (!SHARD_NAMES.includes(name)) {
    throw new Error(`Unknown CI regression shard: ${name || "<empty>"}`);
  }
  assertShardManifest();

  for (const command of SHARD_COMMANDS[name]) runCommand(command);

  const targets = executionTargetsByShard()[name];
  for (const command of buildShardVitestCommands(name, targets)) runCommand(command);
}

function listManifest() {
  const required = targetsByShard();
  const execution = executionTargetsByShard();
  console.log(JSON.stringify({
    shards: SHARD_NAMES.map((name) => ({
      name,
      requiredTargets: required[name].length,
      executionTargets: execution[name],
      commands: SHARD_COMMANDS[name].map(({ label, argv }) => ({ label, argv })),
    })),
  }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === "--list") listManifest();
    else runShard(process.argv[2]);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "CI regression shard failed");
    process.exitCode = 1;
  }
}
