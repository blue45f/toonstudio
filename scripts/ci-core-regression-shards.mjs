#!/usr/bin/env node
import { globSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import {
  SHARD_COMMANDS,
  SHARD_NAMES,
  assertShardManifest,
  executionTargetsByShard,
  targetsByShard,
  targetIsCovered,
} from "./ci-core-regression-shards-impl.mjs";
import {
  buildShardVitestCommands,
  buildStudioFoundationCommands,
} from "./lib/studio-foundation-runner.mjs";

export * from "./ci-core-regression-shards-impl.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GLOB_PATTERN = /[*?[\]]/u;

/** These mandatory suites belong to the real PostgreSQL lane, never to a DB-less shard. */
export const CORE_DATABASE_VITEST_TARGETS = Object.freeze([
  "apps/api/src/modules/admin-nestjs-quality/admin-nestjs-quality.integration.test.ts",
  "apps/api/src/modules/admin-production-changes/admin-production-changes.integration.test.ts",
  "apps/api/src/modules/admin-workspace/admin-workspace.integration.test.ts",
  "apps/api/src/modules/admin/admin-cloud-workboard.integration.test.ts",
  "apps/api/src/modules/business-plan/business-plan.integration.test.ts",
  "apps/api/src/modules/community-participation/community-participation.repository.integration.test.ts",
  "apps/api/src/modules/community/community-attachment.integration.test.ts",
  "apps/api/src/modules/education/education-conversation.integration.test.ts",
  "apps/api/src/modules/admin/ai-operations/ai-operations.repository.integration.test.ts",
  "apps/api/src/modules/creator/studio-bg3d-bundle.repository.integration.test.ts",
  "apps/api/src/modules/creator/studio-scoped-producer-http.integration.test.ts",
  "apps/api/src/modules/creator/studio-scoped-write-rest.integration.test.ts",
  "apps/api/src/modules/customer-support/customer-support.repository.integration.test.ts",
  "apps/api/src/modules/submission-review/final-submission.integration.test.ts",
  "apps/api/src/modules/production-collaboration/production-auth-http.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-project-graph-conflict.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-project-graph-review-race.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-recording-booth-asset.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-review-capture-source-revision.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-review-pen-comment.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-review-preview-producer.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-review-existing-graph-runtime.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-review-voice-note.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-space-poll.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-world-publication.integration.test.ts",
  "apps/api/src/modules/studio-project-graph/studio-work-session.integration.test.ts",
]);

export function buildShardVitestArgs(targets) {
  const databaseOwned = CORE_DATABASE_VITEST_TARGETS.filter((target) => targetIsCovered(target, targets));
  return ["pnpm", "exec", "vitest", "run", ...targets,
    ...databaseOwned.flatMap((target) => ["--exclude", target]), "--pool=forks", "--maxWorkers=4"];
}

export function expandGlobTargets(
  targets,
  { cwd = ROOT, glob = globSync } = {},
) {
  const expanded = [];
  for (const target of targets) {
    if (!GLOB_PATTERN.test(target)) {
      expanded.push(target);
      continue;
    }

    const matches = glob(target, { cwd }).sort();
    if (matches.length === 0) {
      throw new Error(`CI regression glob did not match any files: ${target}`);
    }
    expanded.push(...matches);
  }
  return [...new Set(expanded)].sort();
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

export function buildShardCommands(
  name,
  targets = expandGlobTargets(executionTargetsByShard()[name]),
  options = {},
) {
  return buildShardVitestCommands(name, targets, {
    excludeTargets: CORE_DATABASE_VITEST_TARGETS,
    ...options,
  });
}

export function buildShardRunPlan(name, part = process.env.CORE_FOUNDATION_PART || undefined) {
  if (!SHARD_NAMES.includes(name)) {
    throw new Error(`Unknown CI regression shard: ${name || "<empty>"}`);
  }
  if (part !== undefined && (name !== "studio-foundation" || !["1", "2"].includes(part))) {
    throw new Error(`Invalid CI regression shard part: ${name}/${part}`);
  }
  assertShardManifest();

  // foundation의 의존성 없는 계약은 첫 실행에만 두고, 나머지 shard는 변경하지 않는다.
  const contracts = part === "2" ? [] : SHARD_COMMANDS[name];
  const targets = expandGlobTargets(executionTargetsByShard()[name]);
  const commands = name === "studio-foundation"
    ? buildStudioFoundationCommands(targets, {
        excludeTargets: CORE_DATABASE_VITEST_TARGETS,
        foundationPart: part === undefined ? undefined : Number(part),
      })
    : buildShardCommands(name, targets);
  return [...contracts, ...commands];
}

export function runShard(name, part) {
  for (const command of buildShardRunPlan(name, part)) runCommand(command);
}

function listManifest() {
  assertShardManifest();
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
