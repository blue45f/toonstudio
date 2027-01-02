import { describe, expect, it } from "vitest";

import {
  cleanupSupersededActionsRuns,
  isProtectedActionsRun,
  selectSupersededActionsRuns,
} from "./cleanup-superseded-actions-runs.mjs";

function run({
  id,
  workflow = 1,
  event = "pull_request",
  branch = "feature/a",
  createdAt,
  pr = 10,
  attempt = 1,
  status = "queued",
  path = null,
}) {
  return {
    id,
    workflow_id: workflow,
    event,
    head_branch: branch,
    head_sha: `sha-${id}`,
    created_at: createdAt,
    run_attempt: attempt,
    status,
    path,
    pull_requests: event === "pull_request" && pr !== null ? [{ number: pr }] : [],
    name: `workflow-${workflow}`,
  };
}

function jsonResponse(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createCleanupFetch(forceCancelStatus) {
  const calls = [];
  const staleRun = run({
    id: 50,
    branch: "feature/closed",
    createdAt: "2026-09-17T00:00:00Z",
    pr: null,
  });

  return {
    calls,
    async fetchImpl(url, init = {}) {
      const request = new URL(url);
      calls.push(`${init.method ?? "GET"} ${request.pathname}${request.search}`);
      if (request.searchParams.get("status") === "queued") {
        return jsonResponse({ workflow_runs: [staleRun] });
      }
      if (["pending", "in_progress"].includes(request.searchParams.get("status"))) {
        return jsonResponse({ workflow_runs: [] });
      }
      if (request.pathname.endsWith("/pulls")) return jsonResponse([]);
      if (request.pathname.endsWith("/50/cancel")) {
        return jsonResponse({ message: "not queued yet" }, 409);
      }
      if (request.pathname.endsWith("/50/force-cancel")) {
        return jsonResponse(
          forceCancelStatus === 204 ? null : { message: "not queued yet" },
          forceCancelStatus,
        );
      }
      throw new Error(`Unexpected request: ${request}`);
    },
  };
}

describe("selectSupersededActionsRuns", () => {
  it("상태 조회에 중복된 최신 실행을 자기 자신의 후속 실행으로 취급하지 않는다", () => {
    const newest = run({
      id: 2,
      event: "push",
      branch: "main",
      createdAt: "2026-11-06T02:00:00Z",
    });
    const selected = selectSupersededActionsRuns([
      { ...newest, status: "queued" },
      { ...newest, status: "in_progress" },
    ]);
    expect(selected).toEqual([]);
  });

  it("최신 실행이 여러 상태에 중복돼도 서로 다른 이전 실행만 취소 대상으로 고른다", () => {
    const newest = run({
      id: 2,
      event: "push",
      branch: "main",
      createdAt: "2026-11-06T02:00:00Z",
    });
    const selected = selectSupersededActionsRuns([
      run({ id: 1, event: "push", branch: "main", createdAt: "2026-11-06T01:50:00Z" }),
      { ...newest, status: "queued" },
      { ...newest, status: "in_progress" },
    ]);
    expect(selected).toMatchObject([{ run: { id: 1 }, reason: "superseded" }]);
    expect(selected).toHaveLength(1);
  });

  it("keeps only the newest run for the same workflow, event and branch", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 1, createdAt: "2026-09-10T00:00:00Z" }),
        run({ id: 2, createdAt: "2026-09-10T00:01:00Z" }),
        run({ id: 3, createdAt: "2026-09-10T00:02:00Z" }),
      ],
      { pullRequestStates: new Map([[10, "open"]]) },
    );
    expect(selected.map((item) => item.run.id).sort()).toEqual([1, 2]);
    expect(selected.every((item) => item.reason === "superseded")).toBe(true);
  });

  it("does not mix different workflows or branches", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 1, workflow: 1, branch: "feature/a", createdAt: "2026-09-10T00:00:00Z" }),
        run({ id: 2, workflow: 2, branch: "feature/a", createdAt: "2026-09-10T00:01:00Z" }),
        run({ id: 3, workflow: 1, branch: "feature/b", createdAt: "2026-09-10T00:02:00Z" }),
      ],
      { pullRequestStates: new Map([[10, "open"]]) },
    );
    expect(selected).toEqual([]);
  });

  it("cancels a closed PR run even when it is the newest run", () => {
    const selected = selectSupersededActionsRuns(
      [run({ id: 9, createdAt: "2026-09-10T00:02:00Z", pr: 77 })],
      { pullRequestStates: new Map([[77, "closed"]]) },
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ reason: "pull-request-closed" });
  });

  it("preserves an explicitly requested rerun after its PR closes", () => {
    const selected = selectSupersededActionsRuns(
      [run({ id: 10, createdAt: "2026-09-10T00:03:00Z", pr: 77, attempt: 2 })],
      { pullRequestStates: new Map([[77, "closed"]]) },
    );
    expect(selected).toEqual([]);
  });

  it("preserves an explicitly requested unlinked rerun after branch cleanup", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({
          id: 11,
          branch: "feature/merged-and-deleted",
          createdAt: "2026-09-10T00:03:00Z",
          pr: null,
          attempt: 2,
        }),
      ],
      { openPullHeadBranches: new Set() },
    );
    expect(selected).toEqual([]);
  });

  it("cancels an unlinked PR run when its head is no longer open", () => {
    const selected = selectSupersededActionsRuns(
      [run({ id: 12, branch: "feature/closed", createdAt: "2026-09-10T00:02:00Z", pr: null })],
      { openPullHeadBranches: new Set(["feature/open"]) },
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ reason: "pull-request-no-longer-open" });
  });

  it("keeps an unlinked run when its head still belongs to an open PR", () => {
    const selected = selectSupersededActionsRuns(
      [run({ id: 13, branch: "feature/open", createdAt: "2026-09-10T00:02:00Z", pr: null })],
      { openPullHeadBranches: new Set(["feature/open"]) },
    );
    expect(selected).toEqual([]);
  });

  it("main CI push는 가장 최신 1건과 in_progress만 보호하고 구버전 queued/pending은 취소한다", () => {
    const ciPush = (id, createdAt, status, branch = "main") => ({
      ...run({
        id,
        workflow: 9,
        event: "push",
        branch,
        pr: null,
        createdAt,
        status,
        path: ".github/workflows/ci.yml",
      }),
      name: "CI",
    });

    expect(isProtectedActionsRun(ciPush(1, "2027-01-02T00:00:00Z", "in_progress"))).toBe(true);
    expect(isProtectedActionsRun(ciPush(2, "2027-01-02T00:00:00Z", "queued"))).toBe(false);
    expect(isProtectedActionsRun(ciPush(3, "2027-01-02T00:00:00Z", "pending"))).toBe(false);

    const selected = selectSupersededActionsRuns(
      [
        ciPush(10, "2027-01-02T00:01:00Z", "queued"),
        ciPush(11, "2027-01-02T00:02:00Z", "in_progress"),
        ciPush(12, "2027-01-02T00:03:00Z", "pending"),
        ciPush(13, "2027-01-02T00:04:00Z", "queued", "refs/heads/main"),
      ],
      { now: Date.parse("2027-01-03T00:00:00Z") },
    );
    expect(selected.map(({ run: item, reason }) => [item.id, reason])).toEqual([
      [12, "superseded"],
      [10, "superseded"],
    ]);

    expect(
      selectSupersededActionsRuns(
        [
          ciPush(20, "2027-01-02T00:01:00Z", "in_progress"),
          ciPush(21, "2027-01-02T00:02:00Z", "in_progress"),
        ],
        { now: Date.parse("2027-01-03T00:00:00Z") },
      ),
    ).toEqual([]);

    expect(
      selectSupersededActionsRuns(
        [ciPush(30, "2027-01-02T00:01:00Z", "queued")],
        { now: Date.parse("2027-01-03T00:00:00Z") },
      ),
    ).toEqual([]);
  });

  it("main CI push의 created_at이 같으면 더 큰 id를 최신 1건으로 보호한다", () => {
    const ciPush = (id, status) => ({
      ...run({
        id,
        workflow: 9,
        event: "push",
        branch: "main",
        pr: null,
        createdAt: "2027-01-02T00:01:00Z",
        status,
        path: ".github/workflows/ci.yml",
      }),
      name: "CI",
    });
    const selected = selectSupersededActionsRuns([
      ciPush(101, "queued"),
      ciPush(102, "queued"),
    ]);
    expect(selected.map(({ run: item, reason }) => [item.id, reason])).toEqual([
      [101, "superseded"],
    ]);
  });

  it("preserves GitHub CodeQL default-setup runs even when superseded or stale", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({
          id: 20,
          event: "dynamic",
          branch: "refs/pull/1578/head",
          pr: null,
          createdAt: "2026-09-17T00:00:00Z",
          path: "dynamic/github-code-scanning/codeql",
        }),
        run({
          id: 21,
          event: "dynamic",
          branch: "refs/pull/1578/head",
          pr: null,
          createdAt: "2026-09-17T00:01:00Z",
          path: "dynamic/github-code-scanning/codeql",
        }),
      ],
      {
        now: Date.parse("2026-09-17T12:00:00Z"),
      },
    );
    expect(selected).toEqual([]);
  });

  it("preserves codeql.yml main push runs even when superseded or stale", () => {
    const codeqlPush = (id, createdAt, status) => ({
      ...run({
        id,
        workflow: 7,
        event: "push",
        branch: "main",
        pr: null,
        createdAt,
        status,
        path: ".github/workflows/codeql.yml",
      }),
      name: "CodeQL",
    });
    const selected = selectSupersededActionsRuns(
      [
        codeqlPush(30, "2026-10-22T17:54:10Z", "in_progress"),
        codeqlPush(31, "2026-10-22T17:59:26Z", "queued"),
      ],
      { now: Date.parse("2026-10-23T12:00:00Z") },
    );
    expect(selected).toEqual([]);
  });

  it("still supersedes codeql.yml pull request runs and non-main push runs", () => {
    const codeql = (id, createdAt, overrides) => ({
      ...run({ workflow: 7, pr: 10, createdAt, path: ".github/workflows/codeql.yml", id, ...overrides }),
      name: "CodeQL",
    });
    const pullRequest = selectSupersededActionsRuns(
      [codeql(32, "2026-10-22T17:00:00Z"), codeql(33, "2026-10-22T17:05:00Z")],
      { pullRequestStates: new Map([[10, "open"]]) },
    );
    expect(pullRequest.map(({ run: selectedRun }) => selectedRun.id)).toEqual([32]);

    const featurePush = selectSupersededActionsRuns([
      codeql(34, "2026-10-22T17:00:00Z", { event: "push", branch: "feature/a", pr: null }),
      codeql(35, "2026-10-22T17:05:00Z", { event: "push", branch: "feature/a", pr: null }),
    ]);
    expect(featurePush.map(({ run: selectedRun }) => selectedRun.id)).toEqual([34]);
  });

  it("still cancels superseded non-CodeQL dynamic runs", () => {
    const selected = selectSupersededActionsRuns([
      run({
        id: 22,
        event: "dynamic",
        branch: "refs/pull/1578/head",
        pr: null,
        createdAt: "2026-09-17T00:00:00Z",
        path: "dynamic/other",
      }),
      run({
        id: 23,
        event: "dynamic",
        branch: "refs/pull/1578/head",
        pr: null,
        createdAt: "2026-09-17T00:01:00Z",
        path: "dynamic/other",
      }),
    ]);
    expect(selected).toHaveLength(1);
    expect(selected[0]).toMatchObject({ reason: "superseded", run: { id: 22 } });
  });

  it.each(["pending", "queued"])(
    "cancels a non-PR %s run that has remained unscheduled for six hours",
    (status) => {
      const selected = selectSupersededActionsRuns(
        [run({ id: 30, event: "push", pr: null, createdAt: "2026-09-17T00:00:00Z", status })],
        {
          now: Date.parse("2026-09-17T06:00:00Z"),
          pullRequestStates: new Map([[10, "open"]]),
        },
      );
      expect(selected).toHaveLength(1);
      expect(selected[0]).toMatchObject({ reason: "stale-queued", run: { id: 30 } });
    },
  );

  it.each(["pending", "queued"])("keeps the latest open PR run and explicit rerun even if the original run is old (%s)", (status) => {
    const createdAt = "2027-01-01T01:23:53Z";
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 40, createdAt, status, pr: 4845 }),
        run({ id: 41, createdAt, status, pr: 4845, attempt: 2, workflow: 2 }),
        run({ id: 42, createdAt, status, pr: null, branch: "feature/open" }),
        run({ id: 43, createdAt, status, pr: 77, attempt: 2, branch: "feature/closed" }),
        run({ id: 44, createdAt, status, pr: null, attempt: 2, branch: "feature/deleted" }),
      ],
      {
        now: Date.parse("2027-01-01T08:18:33Z"),
        pullRequestStates: new Map([[4845, "open"], [77, "closed"]]),
        openPullHeadBranches: new Set(["feature/a", "feature/open"]),
      },
    );
    expect(selected).toEqual([]);
  });

  it("still cancels superseded runs, closed PRs and unlinked stale heads", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 45, createdAt: "2027-01-01T01:00:00Z", pr: 4845, attempt: 2 }),
        run({ id: 46, createdAt: "2027-01-01T01:01:00Z", pr: 4845 }),
        run({ id: 47, createdAt: "2027-01-01T01:00:00Z", pr: 77, branch: "feature/closed" }),
        run({ id: 48, createdAt: "2027-01-01T01:00:00Z", pr: null, branch: "feature/deleted" }),
      ],
      {
        now: Date.parse("2027-01-01T08:18:33Z"),
        pullRequestStates: new Map([[4845, "open"], [77, "closed"]]),
        openPullHeadBranches: new Set(["feature/a"]),
      },
    );
    expect(selected.map(({ run: item, reason }) => [item.id, reason])).toEqual([
      [45, "superseded"],
      [47, "pull-request-closed"],
      [48, "pull-request-no-longer-open"],
    ]);
  });

  it("keeps recent queued runs and never age-cancels in-progress work", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 31, createdAt: "2026-09-17T05:30:00Z", status: "queued" }),
        run({
          id: 32,
          workflow: 2,
          createdAt: "2026-09-16T00:00:00Z",
          status: "in_progress",
        }),
      ],
      {
        now: Date.parse("2026-09-17T06:00:00Z"),
        pullRequestStates: new Map([[10, "open"]]),
      },
    );
    expect(selected).toEqual([]);
  });

  it("protects the cleanup workflow's current run", () => {
    const selected = selectSupersededActionsRuns(
      [
        run({ id: 100, event: "push", branch: "main", pr: null, createdAt: "2026-09-10T00:00:00Z" }),
        run({ id: 101, event: "push", branch: "main", pr: null, createdAt: "2026-09-10T00:01:00Z" }),
      ],
      { currentRunId: 100 },
    );
    expect(selected).toEqual([]);
  });

  it("ignores schedule and manual runs", () => {
    const selected = selectSupersededActionsRuns([
      run({ id: 1, event: "schedule", pr: null, createdAt: "2026-09-10T00:00:00Z" }),
      run({ id: 2, event: "schedule", pr: null, createdAt: "2026-09-10T00:01:00Z" }),
      run({ id: 3, event: "workflow_dispatch", pr: null, createdAt: "2026-09-10T00:02:00Z" }),
    ]);
    expect(selected).toEqual([]);
  });
});

describe("cleanupSupersededActionsRuns", () => {
  it("세 상태 API가 같은 실행을 반환해도 최신 실행의 취소 API를 호출하지 않는다", async () => {
    const calls = [];
    const newest = run({
      id: 2,
      event: "push",
      branch: "main",
      createdAt: "2026-11-06T02:00:00Z",
    });
    const report = await cleanupSupersededActionsRuns({
      token: "test-token",
      repository: "owner/repository",
      currentRunId: 999,
      apply: true,
      now: Date.parse("2026-11-06T02:10:00Z"),
      fetchImpl: async (url, init = {}) => {
        const request = new URL(url);
        calls.push({ method: init.method ?? "GET", path: request.pathname, status: request.searchParams.get("status") });
        const status = request.searchParams.get("status");
        if (["pending", "queued", "in_progress"].includes(status)) {
          return jsonResponse({ workflow_runs: [{ ...newest, status }] });
        }
        if (request.pathname.endsWith("/pulls")) return jsonResponse([]);
        if (init.method === "POST") return jsonResponse(null, 204);
        throw new Error(`예상하지 못한 모의 요청: ${request}`);
      },
    });

    expect(calls.filter(({ status }) => status).map(({ status }) => status).sort()).toEqual(["in_progress", "pending", "queued"]);
    expect(report.planned).toEqual([]);
    expect(report.cancelled).toEqual([]);
    expect(calls.filter(({ method }) => method === "POST")).toEqual([]);
  });

  it.each([
    {
      name: "falls back to force-cancel after GitHub rejects ordinary cancel",
      forceCancelStatus: 204,
      cancelled: 1,
      skipped: 0,
      operation: "force-cancel",
    },
    {
      name: "reports an uncancellable ghost when both cancellation APIs reject it",
      forceCancelStatus: 409,
      cancelled: 0,
      skipped: 1,
      operation: undefined,
    },
  ])("$name", async ({ forceCancelStatus, cancelled, skipped, operation }) => {
    const { calls, fetchImpl } = createCleanupFetch(forceCancelStatus);
    const report = await cleanupSupersededActionsRuns({
      token: "test-token",
      repository: "owner/repository",
      currentRunId: 999,
      apply: true,
      fetchImpl,
      now: Date.parse("2026-09-17T01:00:00Z"),
    });

    expect(report.planned).toHaveLength(1);
    expect(report.planned[0]).toMatchObject({ id: 50, reason: "pull-request-no-longer-open" });
    expect(report.cancelled).toHaveLength(cancelled);
    expect(report.skipped).toHaveLength(skipped);
    if (operation) expect(report.cancelled[0]).toMatchObject({ operation });
    if (skipped > 0) {
      expect(report.skipped[0]).toMatchObject({
        failure: "cancel-and-force-cancel-rejected",
      });
    }
    expect(calls).toContain("POST /repos/owner/repository/actions/runs/50/cancel");
    expect(calls).toContain("POST /repos/owner/repository/actions/runs/50/force-cancel");
  });

  it.each([
    {
      name: "취소 직전 in_progress로 전환된 main CI push 실행은 건너뛴다",
      liveStatus: "in_progress",
      expectedFailure: "main-ci-already-started",
      shouldCancel: false,
    },
    {
      name: "취소 직전 completed로 전환된 main CI push 실행은 건너뛴다",
      liveStatus: "completed",
      expectedFailure: "run-no-longer-waiting",
      shouldCancel: false,
    },
    {
      name: "재조회 후에도 queued인 main CI push 실행은 취소한다",
      liveStatus: "queued",
      expectedFailure: undefined,
      shouldCancel: true,
    },
  ])("$name", async ({ liveStatus, expectedFailure, shouldCancel }) => {
    const calls = [];
    const olderMainCi = {
      ...run({
        id: 60,
        workflow: 9,
        event: "push",
        branch: "main",
        pr: null,
        createdAt: "2027-01-02T00:01:00Z",
        status: "queued",
        path: ".github/workflows/ci.yml",
      }),
      name: "CI",
    };
    const newerMainCi = {
      ...run({
        id: 61,
        workflow: 9,
        event: "push",
        branch: "main",
        pr: null,
        createdAt: "2027-01-02T00:02:00Z",
        status: "queued",
        path: ".github/workflows/ci.yml",
      }),
      name: "CI",
    };

    const report = await cleanupSupersededActionsRuns({
      token: "test-token",
      repository: "owner/repository",
      currentRunId: 999,
      apply: true,
      now: Date.parse("2027-01-02T00:10:00Z"),
      fetchImpl: async (url, init = {}) => {
        const request = new URL(url);
        const method = init.method ?? "GET";
        calls.push(`${method} ${request.pathname}${request.search}`);
        if (request.searchParams.get("status") === "queued") {
          return jsonResponse({ workflow_runs: [olderMainCi, newerMainCi] });
        }
        if (["pending", "in_progress"].includes(request.searchParams.get("status"))) {
          return jsonResponse({ workflow_runs: [] });
        }
        if (request.pathname.endsWith("/pulls")) return jsonResponse([]);
        if (method === "GET" && request.pathname === "/repos/owner/repository/actions/runs/60") {
          return jsonResponse({ ...olderMainCi, status: liveStatus });
        }
        if (method === "POST" && request.pathname === "/repos/owner/repository/actions/runs/60/cancel") {
          return jsonResponse(null, 204);
        }
        throw new Error(`Unexpected request: ${method} ${request}`);
      },
    });

    expect(calls).toContain("GET /repos/owner/repository/actions/runs/60");
    expect(report.planned).toMatchObject([{ id: 60, reason: "superseded" }]);
    if (shouldCancel) {
      expect(report.cancelled).toMatchObject([{ id: 60, operation: "cancel" }]);
      expect(report.skipped).toEqual([]);
      expect(calls).toContain("POST /repos/owner/repository/actions/runs/60/cancel");
    } else {
      expect(report.cancelled).toEqual([]);
      expect(report.skipped).toMatchObject([{ id: 60, failure: expectedFailure }]);
      expect(calls.filter((call) => call.startsWith("POST "))).toEqual([]);
    }
  });
});
