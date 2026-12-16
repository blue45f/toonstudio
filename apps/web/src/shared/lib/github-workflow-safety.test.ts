import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { suiteSources } from "../../../../../scripts/lib/ci-suite-source.mjs";

type UnknownRecord = Record<string, unknown>;
type ParsedWorkflow = { name: string; parsed: UnknownRecord };

const repositoryRoot = process.cwd();
const workflowDirectory = join(repositoryRoot, ".github", "workflows");
const branchTargetKeys = new Set(["ref", "BRANCH_NAME", "HEAD"]);
const protectedCoreName = "core";
const pullRequestTriggers = new Set(["pull_request", "pull_request_target"]);
const protectedBranchNames = new Set([
  "main",
  "master",
  "develop",
  "development",
  "staging",
  "production",
  "release",
]);
const productBranchPrefixPattern = /^(?:ci|chore|feat|feature|fix|hotfix|release)\//u;

function isRecord(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseWorkflow(name: string, source: string): UnknownRecord {
  try {
    const parsed: unknown = parse(source);
    if (!isRecord(parsed)) {
      throw new TypeError("workflow root must be a YAML mapping");
    }
    return parsed;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${name}: ${message}`, { cause: error });
  }
}

const workflows: ParsedWorkflow[] = readdirSync(workflowDirectory)
  .filter((name) => /\.ya?ml$/u.test(name))
  .sort()
  .map((name) => {
    const source = readFileSync(join(workflowDirectory, name), "utf8");
    return { name, parsed: parseWorkflow(name, source) };
  });
// 통합 이후 예전 개별 워크플로 이름은 `.github/ci/*.suites.json`의 스위트다. 이름별 정책 조회는 각 스위트의
// 실제 이벤트 필터·권한·잡을 합성한 뷰(`scripts/lib/ci-suite-source.mjs`)를 읽고, 전역 검사는 실제 파일 전체를 읽는다.
const suiteWorkflows: ParsedWorkflow[] = Object.entries(suiteSources()).map(([name, source]) => ({
  name,
  parsed: parseWorkflow(name, source),
}));
const workflowByName = new Map<string, ParsedWorkflow>(
  [...workflows, ...suiteWorkflows].map((workflow) => [workflow.name, workflow]),
);

const retiredArtifacts = [
  ".github/code-scanning-open-alerts.json",
  ".github/code-scanning-open-alerts.md",
  ".github/workflows/apply-learn-landmark-fix.yml",
  ".github/workflows/apply-studio-effects-workspace.yml",
  ".github/workflows/character-3d-ux-patch-20260909.yml",
  ".github/workflows/character-modeler-assets-20260909.yml",
  ".github/workflows/code-scanning-audit-temp.yml",
  ".github/workflows/fix-mannequin-terminal-scale-once.yml",
  ".github/workflows/fix-pr1057-ci.yml",
  ".github/workflows/patch-mannequin-foot-scaling.yml",
  ".github/workflows/restore-ci-after-bulk-integration.yml",
  ".github/workflows/studio-ai-comic-composer-quality.yml",
  ".github/workflows/temporary-main-only-core-skip.yml",
] as const;

function hasOwn(record: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function hasPullRequestTrigger(trigger: unknown): boolean {
  if (typeof trigger === "string") return pullRequestTriggers.has(trigger);
  if (Array.isArray(trigger)) {
    return trigger.some((event) =>
      typeof event === "string" && pullRequestTriggers.has(event),
    );
  }
  return (
    isRecord(trigger)
    && [...pullRequestTriggers].some((event) => hasOwn(trigger, event))
  );
}

function grantsContentsWrite(permissions: unknown): boolean {
  if (permissions === "write-all") return true;
  return isRecord(permissions) && permissions.contents === "write";
}

function jobGrantsContentsWrite(
  workflow: UnknownRecord,
  job: UnknownRecord,
): boolean {
  if (hasOwn(job, "permissions")) return grantsContentsWrite(job.permissions);
  return grantsContentsWrite(workflow.permissions);
}

function findProtectedCoreJobs(workflow: UnknownRecord): string[] {
  if (!isRecord(workflow.jobs)) return [];

  const matches: string[] = [];
  for (const [jobId, rawJob] of Object.entries(workflow.jobs)) {
    const resolvedName = isRecord(rawJob) && typeof rawJob.name === "string"
      ? rawJob.name.trim()
      : null;
    if (jobId === protectedCoreName || resolvedName === protectedCoreName) {
      matches.push(jobId);
    }
  }
  return matches;
}

function isDynamicBranchTarget(value: string): boolean {
  return value.includes("${{") || /^\$(?:\{?[A-Za-z_][A-Za-z0-9_]*\}?)/u.test(value);
}

function isHardCodedBranchTarget(key: string, value: unknown): value is string {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized || isDynamicBranchTarget(normalized)) return false;
  if (key !== "ref") return true;

  const normalizedRef = normalized.replace(/^(?:refs\/heads\/|origin\/)/u, "");
  return (
    protectedBranchNames.has(normalizedRef)
    || productBranchPrefixPattern.test(normalizedRef)
  );
}

function collectHardCodedBranchTargets(value: unknown, path: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectHardCodedBranchTargets(item, `${path}[${index}]`),
    );
  }
  if (!isRecord(value)) return [];

  const findings: string[] = [];
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key;
    if (branchTargetKeys.has(key) && isHardCodedBranchTarget(key, child)) {
      findings.push(`${childPath}=${JSON.stringify(child)}`);
    }
    findings.push(...collectHardCodedBranchTargets(child, childPath));
  }
  return findings;
}

function findUnsafePullRequestBranchTargets(workflow: UnknownRecord): string[] {
  if (!hasPullRequestTrigger(workflow.on) || !isRecord(workflow.jobs)) return [];

  const findings = new Set<string>();
  for (const [jobId, rawJob] of Object.entries(workflow.jobs)) {
    if (!isRecord(rawJob) || !jobGrantsContentsWrite(workflow, rawJob)) continue;

    for (const finding of collectHardCodedBranchTargets(workflow.env, "env")) {
      findings.add(finding);
    }
    for (const finding of collectHardCodedBranchTargets(rawJob, `jobs.${jobId}`)) {
      findings.add(finding);
    }
  }
  return [...findings].sort();
}

function requireWorkflow(name: string): ParsedWorkflow {
  const workflow = workflowByName.get(name);
  if (!workflow) throw new Error(`missing workflow: ${name}`);
  return workflow;
}

function pullRequestPaths(workflow: UnknownRecord): string[] {
  if (!isRecord(workflow.on)) return [];
  const pullRequest = workflow.on.pull_request;
  if (!isRecord(pullRequest) || !Array.isArray(pullRequest.paths)) return [];
  return pullRequest.paths.filter((path): path is string => typeof path === "string");
}

function findEagerCommands(
  workflow: UnknownRecord,
  commands: readonly string[],
): string[] {
  if (!isRecord(workflow.jobs)) return [];

  const findings: string[] = [];
  for (const [jobId, rawJob] of Object.entries(workflow.jobs)) {
    if (!isRecord(rawJob) || !Array.isArray(rawJob.steps)) continue;
    rawJob.steps.forEach((rawStep, index) => {
      if (!isRecord(rawStep) || typeof rawStep.run !== "string") return;
      const condition = typeof rawStep.if === "string" ? rawStep.if : "";
      if (condition.includes("workflow_dispatch")) return;

      const lines = rawStep.run
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      for (const command of commands) {
        if (lines.some((line) => line === command || line.startsWith(`${command} `))) {
          const stepName = typeof rawStep.name === "string"
            ? rawStep.name
            : `step-${index + 1}`;
          findings.push(`${jobId}/${stepName}: ${command}`);
        }
      }
    });
  }
  return findings;
}

describe("GitHub workflow safety", () => {
  it("reserves the protected core check name for the canonical CI workflow", () => {
    for (const workflow of workflows) {
      if (workflow.name === "ci.yml") continue;
      expect(
        findProtectedCoreJobs(workflow.parsed),
        `${workflow.name} must not define the protected core check`,
      ).toEqual([]);
    }
  });

  it("rejects pull-request workflows that can write a hard-coded product branch", () => {
    for (const workflow of workflows) {
      expect(
        findUnsafePullRequestBranchTargets(workflow.parsed),
        `${workflow.name} must not write a hard-coded branch from a pull request`,
      ).toEqual([]);
    }
  });

  it("covers YAML forms that raw-text checks can miss", () => {
    const commentedCoreName = parseWorkflow(
      "commented-core.yml",
      `\non: push\njobs:\n  aggregate:\n    name: core # protected\n    runs-on: ubuntu-latest\n    steps: []\n`,
    );
    expect(findProtectedCoreJobs(commentedCoreName)).toEqual(["aggregate"]);

    const flowWriteAll = parseWorkflow(
      "flow-write-all.yml",
      `\non: [pull_request]\npermissions: write-all\njobs:\n  patch:\n    runs-on: ubuntu-latest\n    env: { BRANCH_NAME: main }\n    steps: []\n`,
    );
    expect(findUnsafePullRequestBranchTargets(flowWriteAll)).toContain(
      'jobs.patch.env.BRANCH_NAME="main"',
    );

    const flowMappings = parseWorkflow(
      "flow-mappings.yml",
      `\non: { pull_request: {} }\njobs:\n  patch:\n    permissions: { contents: write }\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v6\n        with: { ref: feat/hard-coded }\n`,
    );
    expect(findUnsafePullRequestBranchTargets(flowMappings)).toContain(
      'jobs.patch.steps[0].with.ref="feat/hard-coded"',
    );

    const dynamicTarget = parseWorkflow(
      "dynamic-target.yml",
      `\non: [pull_request]\npermissions: write-all\njobs:\n  patch:\n    runs-on: ubuntu-latest\n    env: { BRANCH_NAME: "\${{ github.head_ref }}" }\n    steps:\n      - uses: actions/checkout@v6\n        with: { ref: "\${{ github.event.pull_request.head.sha }}" }\n`,
    );
    expect(findUnsafePullRequestBranchTargets(dynamicTarget)).toEqual([]);
  });

  it("keeps feature workflows scoped to the Studio routes they verify", () => {
    const disallowedPaths = new Map<string, readonly string[]>([
      [
        "character-sculpt-discovery-quality.yml",
        [
          "apps/web/src/domains/creator/studio-router/**",
          "apps/web/src/domains/creator/production-workflow/**",
        ],
      ],
      [
        "character-merge-validation.yml",
        ["apps/web/src/domains/creator/studio-router/**"],
      ],
      [
        "studio-ai-comic-director-complete.yml",
        ["apps/web/src/domains/creator/studio-router/**"],
      ],
      [
        "studio-production-integrity.yml",
        ["apps/web/src/domains/creator/studio-router/**"],
      ],
    ]);

    for (const [name, disallowed] of disallowedPaths) {
      const workflow = requireWorkflow(name);
      const paths = pullRequestPaths(workflow.parsed);
      for (const path of disallowed) {
        expect(paths, `${name} must not claim ${path}`).not.toContain(path);
      }
    }
  });

  it("runs repository-wide gates once in CI/core instead of every feature workflow", () => {
    const policies = new Map<string, readonly string[]>([
      [
        "studio-ai-comic-director-complete.yml",
        ["pnpm run typecheck", "pnpm run validate:architecture", "pnpm run build"],
      ],
      [
        "character-sculpt-discovery-quality.yml",
        ["pnpm exec tsc -p tsconfig.json"],
      ],
      [
        "character-merge-validation.yml",
        ["pnpm run typecheck", "pnpm run build"],
      ],
      [
        "studio-production-integrity.yml",
        ["pnpm run build"],
      ],
      [
        "learning-quality.yml",
        ["pnpm run test:perf"],
      ],
      [
        "studio-collaboration-sync.yml",
        ["pnpm run build"],
      ],
    ]);

    for (const [name, commands] of policies) {
      const workflow = requireWorkflow(name);
      expect(
        findEagerCommands(workflow.parsed, commands),
        `${name} repeats required CI/core work`,
      ).toEqual([]);
    }
  });

  it("Learning 워크플로가 이동한 음영 회귀 테스트를 실행하고 변경을 감지한다", () => {
    const workflow = requireWorkflow("learning-quality.yml").parsed;
    const shadingTest = "apps/web/src/domains/creator/scene-3d/core-runtime/studio-impasto-relief-shading.light-constants.test.ts";
    expect(existsSync(join(repositoryRoot, shadingTest)), shadingTest).toBe(true);

    if (!isRecord(workflow.on)) throw new Error("Learning 트리거가 없습니다");
    for (const event of ["pull_request", "push"]) {
      const trigger = workflow.on[event];
      if (!isRecord(trigger)) throw new Error(`Learning ${event} 트리거가 없습니다`);
      expect(trigger.paths, `${event}가 이동한 음영 테스트 변경을 감지해야 합니다`).toContain(shadingTest);
    }

    if (!isRecord(workflow.jobs)) throw new Error("Learning 작업이 없습니다");
    const job = workflow.jobs["learning-quality"];
    if (!isRecord(job) || !Array.isArray(job.steps)) {
      throw new Error("Learning 검증 단계가 없습니다");
    }
    const commands = job.steps
      .filter(isRecord)
      .map((step) => step.run)
      .filter((run): run is string => typeof run === "string");
    for (const prefix of ["pnpm exec eslint ", "pnpm exec vitest run "]) {
      const command = commands.find((run) => run.startsWith(prefix));
      expect(command?.split(/\s+/u), prefix).toContain(shadingTest);
    }
  });

  it("keeps retired one-shot writers and alert snapshots out of the repository", () => {
    for (const relativePath of retiredArtifacts) {
      expect(
        existsSync(join(repositoryRoot, relativePath)),
        relativePath,
      ).toBe(false);
    }
  });
});
