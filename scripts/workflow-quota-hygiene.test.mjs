import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { parse as parseYaml } from "yaml";

const { describe, test } = process.env.VITEST
  ? await import("vitest")
  : await import("node:test");

const WORKFLOWS_DIR = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
const WORKFLOW_FILES = readdirSync(WORKFLOWS_DIR)
  .filter((name) => /\.ya?ml$/u.test(name))
  .sort();

/** 릴리스 롤백 증적·서명 배포본으로 7일 초과 보관을 명시적으로 허용하는 워크플로와 최대 보관일 */
const RELEASE_RETENTION_ALLOWLIST = new Map([
  ["cloud-production-deploy.yml", 14],
  ["desktop-sync-release.yml", 30],
  // build 잡은 desktop-v* 태그·수동 실행에서만 돌아 서명·공증한 설치 프로그램만 올린다.
  ["desktop-installer.yml", 30],
]);

/** 배포·마이그레이션·자산 업로드처럼 중간 취소를 금지해야 하는 워크플로 */
const NON_CANCELLING_WORKFLOWS = [
  "cloud-production-deploy.yml",
  "api-container-release.yml",
  "production-database-migrations.yml",
  "studio-asset-upload.yml",
  "studio-gpu-soak-repro.yml",
];

function loadWorkflow(name) {
  const source = readFileSync(`${WORKFLOWS_DIR}/${name}`, "utf8");
  return { name, source, parsed: parseYaml(source) };
}

function collectUploadArtifactSteps(parsed) {
  const uploads = [];
  for (const [jobId, job] of Object.entries(parsed?.jobs ?? {})) {
    for (const step of job?.steps ?? []) {
      if (typeof step?.uses === "string" && step.uses.startsWith("actions/upload-artifact@")) {
        uploads.push({
          jobId,
          stepName: step.name ?? "(unnamed)",
          with: step.with ?? {},
        });
      }
    }
  }
  return uploads;
}

describe("GitHub Actions 스토리지 쿼터·동시 실행 위생 정책", () => {
  test("모든 워크플로는 유효한 YAML이며 최상위 concurrency 그룹을 선언한다", () => {
    const missing = [];
    for (const name of WORKFLOW_FILES) {
      const { parsed } = loadWorkflow(name);
      const group = parsed?.concurrency?.group;
      if (typeof group !== "string" || group.trim() === "") {
        missing.push(name);
      }
    }
    assert.deepEqual(
      missing,
      [],
      `concurrency 누락 워크플로가 있습니다: ${missing.join(", ")}`,
    );
  });

  test("배포·마이그레이션·업로드·소크 보존 워크플로는 cancel-in-progress: false를 유지한다", () => {
    for (const name of NON_CANCELLING_WORKFLOWS) {
      if (!WORKFLOW_FILES.includes(name)) continue;
      const { parsed } = loadWorkflow(name);
      assert.equal(
        parsed?.concurrency?.["cancel-in-progress"],
        false,
        `${name}은 실행 중 취소를 막기 위해 cancel-in-progress: false여야 합니다`,
      );
    }
  });

  test("모든 actions/upload-artifact 단계는 기본 90일 누수를 막기 위해 retention-days를 명시한다", () => {
    const missing = [];
    for (const name of WORKFLOW_FILES) {
      const { parsed } = loadWorkflow(name);
      for (const upload of collectUploadArtifactSteps(parsed)) {
        const retention = Number(upload.with["retention-days"]);
        if (!Number.isInteger(retention) || retention < 1) {
          missing.push(`${name} (${upload.jobId} / ${upload.with.name ?? upload.stepName})`);
        }
      }
    }
    assert.deepEqual(
      missing,
      [],
      `retention-days 누락 아티팩트 업로드(기본 90일 보관 위험): ${missing.join(", ")}`,
    );
  });

  test("비릴리스 진단 아티팩트는 7일 이하, job 간 전달용 dist 번들은 1일로 제한한다", () => {
    const violations = [];
    for (const name of WORKFLOW_FILES) {
      const { parsed } = loadWorkflow(name);
      const maxAllowed = RELEASE_RETENTION_ALLOWLIST.get(name) ?? 7;
      for (const upload of collectUploadArtifactSteps(parsed)) {
        const retention = Number(upload.with["retention-days"]);
        const artifactName = String(upload.with.name ?? "");
        const artifactPath = String(upload.with.path ?? "").trim();
        if (retention > maxAllowed) {
          violations.push(
            `${name} (${artifactName}): retention-days=${retention} > ${maxAllowed}`,
          );
        }
        const isDistBundle = /^dist\/?$/u.test(artifactPath) || /-dist(?:-|$)/u.test(artifactName);
        if (isDistBundle && retention > 1) {
          violations.push(
            `${name} (${artifactName}): 전달용 dist 아티팩트는 1일 보관이어야 합니다 (현재 ${retention}일)`,
          );
        }
      }
    }
    assert.deepEqual(
      violations,
      [],
      `아티팩트 보관 기간 상한 초과:\n${violations.join("\n")}`,
    );
  });

  test("cloud-production-deploy.yml의 웹 빌드는 verify-release-gate 이후 typecheck 중복 없이 build:bundle을 실행한다", () => {
    const { parsed } = loadWorkflow("cloud-production-deploy.yml");
    const webJob = parsed?.jobs?.["cloudflare-web"];
    const needs = Array.isArray(webJob?.needs) ? webJob.needs : [webJob?.needs];
    assert.ok(needs.includes("verify-release-gate"), "cloudflare-web은 verify-release-gate에 의존해야 합니다");

    const steps = webJob?.steps ?? [];
    const buildStep = steps.find(
      (step) => typeof step?.run === "string" && /(?:^|\n)\s*pnpm run build:bundle(?:\s|$)/u.test(step.run),
    );
    assert.ok(buildStep, "cloudflare-web은 pnpm run build:bundle 단계를 실행해야 합니다");

    const redundantTypecheckStep = steps.find(
      (step) =>
        step.id === "typecheck-shards-key"
        || step?.with?.path === "node_modules/.cache/typecheck-shards/report.json"
        || (typeof step?.run === "string"
          && (/(?:^|\n)\s*pnpm run build(?:\s|$)/u.test(step.run) || /typecheck(?::web|-shards)/u.test(step.run))),
    );
    assert.equal(
      redundantTypecheckStep,
      undefined,
      "cloudflare-web은 이미 verify-release-gate에서 검증된 typecheck를 중복 실행하거나 캐시하지 않아야 합니다",
    );
  });

  test("모든 워크플로의 외부 GitHub Action 참조는 불변 40자리 커밋 SHA로 고정한다", () => {
    const unpinned = [];
    for (const name of WORKFLOW_FILES) {
      const { parsed } = loadWorkflow(name);
      for (const [jobId, job] of Object.entries(parsed?.jobs ?? {})) {
        if (typeof job?.uses === "string" && !job.uses.startsWith("./") && !/@[0-9a-f]{40}$/u.test(job.uses)) {
          unpinned.push(`${name} (${jobId}): ${job.uses}`);
        }
        for (const step of job?.steps ?? []) {
          if (typeof step?.uses === "string" && !step.uses.startsWith("./") && !/@[0-9a-f]{40}$/u.test(step.uses)) {
            unpinned.push(`${name} (${jobId} / ${step.name ?? "(unnamed)"}): ${step.uses}`);
          }
        }
      }
    }
    assert.deepEqual(
      unpinned,
      [],
      `40자리 커밋 SHA로 고정되지 않은 외부 액션 참조가 있습니다:\n${unpinned.join("\n")}`,
    );
  });
});
