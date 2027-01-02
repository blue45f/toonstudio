import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { NATIVE_LANES, resolveNativeLaneAnchors, selectNativeLaneAnchors } from "./ci-native-lane-anchor.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const repo = "owner/project", repositoryId = 1234, workflowId = 12345;
const repository = { id: repositoryId, full_name: repo };
const workflow = { id: workflowId, path: ".github/workflows/ci.yml", name: "CI", state: "active" };
const sha = (value) => value.repeat(40);
const headSha = sha("c"), recent = sha("b"), older = sha("a");
const noAnchors = { vello: null, api: null, wetMix: null };

function run(id, head, patch = {}) {
  return { id, head_sha: head, head_branch: "main", event: "push", workflow_id: workflowId,
    name: "CI", path: workflow.path, status: "completed", conclusion: "success", run_attempt: 1,
    repository, head_repository: repository, ...patch };
}
function jobs(r, results = {}, modify = (x) => x) {
  const rows = [];
  for (const [name, lane] of Object.entries(NATIVE_LANES)) {
    let job = rows.find((item) => item.name === lane.job);
    if (!job) {
      job = { id: rows.length + 100, name: lane.job, run_id: r.id, run_attempt: r.run_attempt,
        head_sha: r.head_sha, head_branch: "main", workflow_name: "CI", status: "completed", conclusion: "success", steps: [] };
      rows.push(job);
    }
    job.steps.push({ name: lane.step, number: job.steps.length + 1, status: "completed", conclusion: results[name] ?? "success" });
  }
  return modify({ total_count: rows.length, jobs: rows });
}
function mockRequest(runs, { responses = new Map(), latest = new Map(), workflowResponse = workflow } = {}) {
  const calls = [];
  const request = async (path) => {
    calls.push(path);
    if (path === "/actions/workflows/ci.yml") return workflowResponse;
    if (path === `/actions/workflows/${workflowId}/runs?branch=main&event=push&status=success&per_page=30`) return { total_count: runs.length, workflow_runs: runs };
    const attempt = path.match(/^\/actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs\?per_page=100$/u);
    if (attempt) {
      const row = runs.find((item) => item.id === Number(attempt[1]) && item.run_attempt === Number(attempt[2]));
      assert.ok(row, path);
      const response = responses.get(row.id);
      if (response instanceof Error) throw response;
      return response ?? jobs(row);
    }
    const detail = path.match(/^\/actions\/runs\/(\d+)$/u);
    if (detail) return latest.get(Number(detail[1])) ?? runs.find((item) => item.id === Number(detail[1]));
    throw new Error("Unexpected fixture endpoint");
  };
  return { request, calls };
}
function select(request, options = {}) {
  return selectNativeLaneAnchors({ repo, repositoryId, headSha, firstParents: [headSha, recent, older], request, ...options });
}

test("각 네이티브 레인은 가장 가까운 실제 성공 첫 부모 단계만 독립 기준으로 삼는다", async () => {
  const a = run(100, older), b = run(200, recent, { run_attempt: 2 });
  const { request, calls } = mockRequest([a, b], { responses: new Map([[200, jobs(b, { api: "skipped", wetMix: "skipped" })]]) });
  const result = await select(request);
  assert.deepEqual(result, {
    vello: { sha: recent, runId: 200, attempt: 2 }, api: { sha: older, runId: 100, attempt: 1 }, wetMix: { sha: older, runId: 100, attempt: 1 },
  });
  assert.ok(calls.indexOf("/actions/runs/200/attempts/2/jobs?per_page=100") < calls.indexOf("/actions/runs/100/attempts/1/jobs?per_page=100"));
  assert.ok(calls.includes("/actions/runs/200"));
});

test("신뢰되지 않은 실행, 동일 HEAD, 비선조, PR·수동·실패·취소·대기는 기준이 될 수 없다", async () => {
  const cases = [
    run(1, headSha), run(2, sha("f")), run(3, recent, { event: "pull_request" }),
    run(4, recent, { event: "workflow_dispatch" }), run(5, recent, { head_branch: "other" }),
    run(6, recent, { workflow_id: workflowId + 1 }), run(7, recent, { path: ".github/workflows/fake.yml" }),
    run(8, recent, { repository: { ...repository, id: 9 } }), run(9, recent, { head_repository: { ...repository, full_name: "other/repo" } }),
    run(10, recent, { conclusion: "failure" }), run(11, recent, { conclusion: "cancelled" }),
    run(12, recent, { status: "queued" }), run(13, recent, { run_attempt: 0 }),
  ];
  const { request, calls } = mockRequest(cases);
  assert.deepEqual(await select(request), noAnchors);
  assert.equal(calls.length, 2);
});

test("성공 실행의 생략·중복·실패 단계 및 다른 시도 작업은 증거가 아니다", async () => {
  const r = run(12, recent);
  const invalid = [
    jobs(r, { vello: "skipped", api: "skipped", wetMix: "skipped" }),
    jobs(r, { vello: "failure", api: "cancelled", wetMix: "neutral" }),
    jobs(r, {}, (j) => { for (const row of j.jobs) row.run_attempt = 0; return j; }),
    jobs(r, {}, (j) => { for (const row of j.jobs) row.head_sha = older; return j; }),
    jobs(r, {}, (j) => { for (const row of j.jobs) row.head_branch = "other"; return j; }),
    jobs(r, {}, (j) => { for (const row of j.jobs) row.steps = row.steps.flatMap((step) => [step, step]); return j; }),
    jobs(r, {}, (j) => ({ total_count: j.jobs.length * 2, jobs: j.jobs.flatMap((job) => [job, job]) })),
    jobs(r, {}, (j) => ({ ...j, total_count: j.total_count + 1 })),
  ];
  for (const response of invalid) {
    const { request } = mockRequest([r], { responses: new Map([[12, response]]) });
    assert.deepEqual(await select(request), noAnchors);
  }
});

test("최신 시도가 바뀌거나 API 오류·불완전 응답·워크플로 식별 불일치면 전체 검증한다", async () => {
  const r = run(12, recent);
  for (const latest of [run(12, recent, { run_attempt: 2, status: "in_progress" }), run(12, older), run(12, recent, { conclusion: "failure" })]) {
    const { request } = mockRequest([r], { latest: new Map([[12, latest]]) });
    assert.deepEqual(await select(request), noAnchors);
  }
  const { request } = mockRequest([r], { responses: new Map([[12, Error("timeout")]]) });
  assert.deepEqual(await select(request), noAnchors);
  for (const workflowResponse of [null, { ...workflow, name: "Other" }, { ...workflow, state: "disabled_manually" }]) {
    assert.deepEqual(await select(mockRequest([r], { workflowResponse }).request), noAnchors);
  }
  const partial = mockRequest([run(1, older), r], { responses: new Map([[12, jobs(r, { api: "skipped", wetMix: "skipped" })], [1, Error("403")]]) });
  assert.deepEqual(await select(partial.request), noAnchors);
});

function withGraph(callback) {
  const cwd = mkdtempSync(join(tmpdir(), "ci-native-anchor-"));
  const fixtureEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) delete fixtureEnv[key];
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd, env: fixtureEnv, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const write = (path, contents) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), contents); };
  const commit = () => {
    git("add", "--all"); git("-c", "user.name=CI Fixture", "-c", "user.email=ci@example.invalid", "commit", "--quiet", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet");
  try { return Promise.resolve(callback({ cwd, git, write, commit, fixtureEnv })).finally(() => rmSync(cwd, { recursive: true, force: true })); }
  catch (error) { rmSync(cwd, { recursive: true, force: true }); throw error; }
}

test("실제 Git 그래프: Rust/Vello 변경 실행이 취소되고 후속 UI push만 남아도 이전 검증 변경을 놓치지 않는다", () => withGraph(async ({ cwd, git, write, commit, fixtureEnv }) => {
  const paths = ["crates/toonstudio-core-api/src/lib.rs", "crates/studio-engine-vello/src/text.rs", "crates/studio-wasm64-wet-mix/src/dab.rs"];
  for (const path of paths) write(path, "original\n");
  const s = commit();
  for (const path of paths) write(path, "changed\n");
  const a = commit();
  write("apps/web/src/app.css", "body {}\n"); const b = commit();
  const current = run(3, b, { status: "queued" }), cancelled = run(2, a, { conclusion: "cancelled" }), passed = run(1, s);
  const { request } = mockRequest([current, cancelled, passed]);
  const anchors = await select(request, { headSha: b, firstParents: git("rev-list", "--first-parent", "HEAD").split("\n") });
  for (const [i, name] of ["api", "vello", "wetMix"].entries()) {
    assert.equal(anchors[name].sha, s);
    assert.equal(git("diff", "--name-only", "--no-renames", a, b, "--", paths[i]), "");
    assert.equal(git("diff", "--name-only", "--no-renames", anchors[name].sha, b, "--", paths[i]), paths[i]);
  }
  // 동일 입력의 실제 성공 실행이 존재하면 그 뒤 UI 전용 변경은 다시 실행할 필요가 없다.
  const workflowSource = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  const command = (id) => {
    const block = workflowSource.split(/(?=^ {6}- )/mu).find((entry) => entry.includes(`        id: ${id}\n`));
    assert.ok(block, id);
    const lines = block.split("\n");
    const at = lines.indexOf("        run: |"); assert.ok(at >= 0);
    return lines.slice(at + 1).filter((line) => line.startsWith("          ")).map((line) => line.slice(10)).join("\n");
  };
  const runDetector = (id, env) => {
    const output = join(cwd, `${id}-out`); writeFileSync(output, "");
    const result = spawnSync("bash", ["-c", command(id)], { cwd, encoding: "utf8", timeout: 10_000,
      env: { ...fixtureEnv, GITHUB_EVENT_NAME: "push", GITHUB_OUTPUT: output, RUNNER_TEMP: cwd, ...env } });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8");
  };
  assert.equal(runDetector("vello-changes", { VELLO_PUSH_BASE_SHA: anchors.vello.sha }), "required=true\n");
  assert.equal(runDetector("core-api-rust-changes", { API_PUSH_BASE_SHA: anchors.api.sha, WET_MIX_PUSH_BASE_SHA: anchors.wetMix.sha }), "required=true\nwet_mix_required=true\n");
  const settled = run(4, a);
  const latest = await select(mockRequest([settled]).request, { headSha: b, firstParents: git("rev-list", "--first-parent", "HEAD").split("\n") });
  assert.equal(latest.api.sha, a);
  assert.equal(git("diff", "--name-only", latest.api.sha, b, "--", paths[0]), "");
  assert.equal(runDetector("vello-changes", { VELLO_PUSH_BASE_SHA: latest.vello.sha }), "required=false\n");
  assert.equal(runDetector("core-api-rust-changes", { API_PUSH_BASE_SHA: latest.api.sha, WET_MIX_PUSH_BASE_SHA: latest.wetMix.sha }), "required=false\nwet_mix_required=false\n");
}));

test("런너 경계: push-main만 GitHub 읽기, 정확한 체크아웃·repo·workflow·최신 attempt 확인, HTTP 실패는 전체 실행", () => withGraph(async ({ cwd, write, commit }) => {
  write("first", "1"); const s = commit(); write("second", "2"); const b = commit();
  const r = run(1, s);
  const { request, calls } = mockRequest([r]);
  const env = { GITHUB_EVENT_NAME: "push", GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: repo,
    GITHUB_REPOSITORY_ID: String(repositoryId), GITHUB_SHA: b, GITHUB_TOKEN: "fixture-token" };
  const fetchImpl = async (url, init) => {
    assert.ok(url.startsWith(`https://api.github.com/repos/${repo}/`));
    assert.equal(init.redirect, "error"); assert.ok(init.signal instanceof AbortSignal);
    return { ok: true, json: () => request(url.slice(`https://api.github.com/repos/${repo}`.length)) };
  };
  const anchors = await resolveNativeLaneAnchors({ env, cwd, fetchImpl, lanes: ["api"] });
  assert.deepEqual(anchors, { api: { sha: s, runId: 1, attempt: 1 } });
  assert.equal(calls.length, 4);
  for (const patch of [{ GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }, { GITHUB_REF: "refs/heads/other" }, { GITHUB_SHA: s }, { GITHUB_TOKEN: "" }, { GITHUB_API_URL: "https://invalid.example" }]) {
    assert.deepEqual(await resolveNativeLaneAnchors({ env: { ...env, ...patch }, cwd, fetchImpl }), noAnchors);
    assert.equal(calls.length, 4);
  }
  assert.deepEqual(await resolveNativeLaneAnchors({ env, cwd, fetchImpl: async () => ({ ok: false }) }), noAnchors);
}));
