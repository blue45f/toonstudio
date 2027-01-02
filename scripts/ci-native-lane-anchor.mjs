#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const NATIVE_LANES = Object.freeze({
  vello: Object.freeze({ job: "Core Vello text and WASM provenance", step: "Vello Rust 형식·Clippy·텍스트 회귀" }),
  api: Object.freeze({ job: "Core preflight and application typecheck", step: "Core API Rust integration inventory and tests" }),
  wetMix: Object.freeze({ job: "Core preflight and application typecheck", step: "Wet-mix Rust unit tests" }),
});
const WORKFLOW_PATH = ".github/workflows/ci.yml";
const WORKFLOW_NAME = "CI";
const SHA = /^[a-f0-9]{40}$/u;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u;
const MAX_RUNS = 30;
const MAX_FIRST_PARENTS = 2001;
const MAX_JOBS = 100;
const API_DEADLINE_MS = 20_000;
const REQUEST_DEADLINE_MS = 4_000;
const positiveInt = (n) => Number.isSafeInteger(n) && n > 0;

function emptyAnchors(lanes) {
  return Object.fromEntries(lanes.map((name) => [name, null]));
}

function matchesRepo(repository, repo, repositoryId) {
  return repository?.id === repositoryId
    && typeof repository.full_name === "string"
    && repository.full_name.toLowerCase() === repo.toLowerCase();
}

function trustedRun(run, { repo, repositoryId, workflowId, ancestors }) {
  return positiveInt(run?.id) && positiveInt(run.run_attempt)
    && run.workflow_id === workflowId && run.name === WORKFLOW_NAME
    && [WORKFLOW_PATH, `${WORKFLOW_PATH}@main`, `${WORKFLOW_PATH}@refs/heads/main`].includes(run.path)
    && run.event === "push" && run.head_branch === "main"
    && run.status === "completed" && run.conclusion === "success"
    && matchesRepo(run.repository, repo, repositoryId)
    && matchesRepo(run.head_repository, repo, repositoryId)
    && SHA.test(run.head_sha) && ancestors.has(run.head_sha);
}

function executedLane(jobs, lane, run) {
  // 중복된 동일 이름의 작업이나 단계는 실행 증거로 해석하지 않는다.
  const matchingJobs = jobs.filter((job) => job?.name === lane.job);
  if (matchingJobs.length !== 1) return false;
  const job = matchingJobs[0];
  if (!positiveInt(job.id) || job.run_id !== run.id || job.run_attempt !== run.run_attempt
    || job.head_sha !== run.head_sha || job.head_branch !== "main" || job.workflow_name !== WORKFLOW_NAME
    || job.status !== "completed" || job.conclusion !== "success" || !Array.isArray(job.steps)) return false;
  const matchingSteps = job.steps.filter((step) => step?.name === lane.step);
  return matchingSteps.length === 1 && positiveInt(matchingSteps[0].number)
    && matchingSteps[0].status === "completed" && matchingSteps[0].conclusion === "success";
}

/** 검증된 현재 main 첫 부모 경로에 있는 실제 성공 단계만 기준으로 삼는다. 조회 실패는 전체 검증으로 되돌린다. */
export async function selectNativeLaneAnchors({
  repo, repositoryId, headSha, firstParents, request, lanes = Object.keys(NATIVE_LANES),
}) {
  const fallback = emptyAnchors(lanes);
  try {
    if (!REPO.test(repo) || !positiveInt(repositoryId) || !SHA.test(headSha)
      || !Array.isArray(firstParents) || firstParents.length > MAX_FIRST_PARENTS
      || firstParents[0] !== headSha || firstParents.some((sha) => !SHA.test(sha))
      || new Set(firstParents).size !== firstParents.length || typeof request !== "function"
      || !lanes.length || new Set(lanes).size !== lanes.length
      || lanes.some((lane) => !Object.hasOwn(NATIVE_LANES, lane))) return fallback;
    // HEAD 자체를 과거 영수증으로 사용하지 않는다. 첫 부모 경로를 벗어난 PR 커밋도 제외한다.
    const ancestors = new Map(firstParents.slice(1).map((sha, index) => [sha, index]));
    if (!ancestors.size) return fallback;
    const workflow = await request("/actions/workflows/ci.yml");
    if (!positiveInt(workflow?.id) || workflow.path !== WORKFLOW_PATH
      || workflow.name !== WORKFLOW_NAME || workflow.state !== "active") return fallback;
    const context = { repo, repositoryId, workflowId: workflow.id, ancestors };
    const listing = await request(`/actions/workflows/${workflow.id}/runs?branch=main&event=push&status=success&per_page=${MAX_RUNS}`);
    if (!Array.isArray(listing?.workflow_runs) || listing.workflow_runs.length > MAX_RUNS
      || !Number.isSafeInteger(listing.total_count) || listing.total_count < listing.workflow_runs.length
      || new Set(listing.workflow_runs.map((run) => run?.id)).size !== listing.workflow_runs.length) return fallback;
    const runs = listing.workflow_runs.filter((run) => trustedRun(run, context))
      .sort((a, b) => ancestors.get(a.head_sha) - ancestors.get(b.head_sha) || b.id - a.id);
    const anchors = { ...fallback };
    for (const run of runs) {
      if (lanes.every((name) => anchors[name] !== null)) break;
      const jobs = await request(`/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=${MAX_JOBS}`);
      if (!Array.isArray(jobs?.jobs) || !Number.isSafeInteger(jobs.total_count)
        || jobs.total_count !== jobs.jobs.length || jobs.jobs.length > MAX_JOBS) return fallback;
      const passed = lanes.filter((name) => anchors[name] === null && executedLane(jobs.jobs, NATIVE_LANES[name], run));
      if (!passed.length) continue;
      // 목록 조회 이후 재실행이 시작되거나 최신 시도가 바뀐 경우 구 시도 성공을 사용하지 않는다.
      const latest = await request(`/actions/runs/${run.id}`);
      if (!trustedRun(latest, context) || latest.id !== run.id
        || latest.head_sha !== run.head_sha || latest.run_attempt !== run.run_attempt) continue;
      for (const name of passed) {
        anchors[name] = { sha: run.head_sha, runId: run.id, attempt: run.run_attempt };
      }
    }
    return anchors;
  } catch {
    return fallback;
  }
}

function gitFirstParents(headSha, cwd) {
  if (!SHA.test(headSha)) return null;
  const result = spawnSync("git", ["rev-list", "--first-parent", `--max-count=${MAX_FIRST_PARENTS}`, "HEAD"], {
    cwd, encoding: "utf8", timeout: 5_000, maxBuffer: 128 * 1024,
  });
  if (result.status !== 0 || result.error) return null;
  const shas = result.stdout.trim().split("\n");
  return shas[0] === headSha ? shas : null;
}

export async function resolveNativeLaneAnchors({ env = process.env, cwd = process.cwd(), fetchImpl = fetch,
  lanes = Object.keys(NATIVE_LANES) } = {}) {
  const fallback = emptyAnchors(lanes);
  if (env.GITHUB_EVENT_NAME !== "push" || env.GITHUB_REF !== "refs/heads/main"
    || !REPO.test(env.GITHUB_REPOSITORY) || !SHA.test(env.GITHUB_SHA)
    || !positiveInt(Number(env.GITHUB_REPOSITORY_ID)) || !env.GITHUB_TOKEN
    || (env.GITHUB_API_URL && env.GITHUB_API_URL !== "https://api.github.com")) return fallback;
  const firstParents = gitFirstParents(env.GITHUB_SHA, cwd);
  if (!firstParents) return fallback;
  const allRequests = AbortSignal.timeout(API_DEADLINE_MS);
  const request = async (path) => {
    const response = await fetchImpl(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}${path}`, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        "x-github-api-version": "2022-11-28",
      },
      redirect: "error",
      signal: AbortSignal.any([allRequests, AbortSignal.timeout(REQUEST_DEADLINE_MS)]),
    });
    if (!response.ok) throw new Error("Actions read failed");
    return response.json();
  };
  return selectNativeLaneAnchors({
    repo: env.GITHUB_REPOSITORY, repositoryId: Number(env.GITHUB_REPOSITORY_ID), headSha: env.GITHUB_SHA,
    firstParents, request, lanes,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const lanes = args.length ? args : Object.keys(NATIVE_LANES);
  if (new Set(lanes).size !== lanes.length || lanes.some((name) => !Object.hasOwn(NATIVE_LANES, name))) {
    console.error("Invalid native lane selection; run full lanes");
    process.exit(1);
  }
  const anchors = await resolveNativeLaneAnchors({ lanes });
  // 소비자는 빈 기준 SHA를 항상 전체 네이티브 검증으로 처리해야 한다.
  for (const lane of lanes) console.log(`${lane}=${anchors[lane]?.sha ?? ""}`);
  for (const lane of lanes) {
    const receipt = anchors[lane];
    if (receipt) console.error(`${lane}: trusted native gate run ${receipt.runId} attempt ${receipt.attempt}`);
    else console.error(`${lane}: no trusted native gate; run full lane`);
  }
}
