import assert from "node:assert/strict";

import {
  buildRollbackCommand,
  checkEndpoint,
  evaluateSmokeCheck,
  parseArgs,
  runSmokeCheck,
} from "../deploy-smoke-check.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("parseArgs: 기본값과 옵션을 읽는다", () => {
  assert.deepEqual(parseArgs([]), {
    baseUrl: "",
    previousApiImage: "",
    attempts: 3,
    delayMs: 5000,
  });
  const parsed = parseArgs([
    "--base-url",
    "https://api.example.com/",
    "--previous-api-image",
    "ghcr.io/blue45f/toonspectrum-core-api:abc",
    "--attempts",
    "2",
  ]);
  assert.equal(parsed.baseUrl, "https://api.example.com/");
  assert.equal(parsed.previousApiImage, "ghcr.io/blue45f/toonspectrum-core-api:abc");
  assert.equal(parsed.attempts, 2);
});

test("buildRollbackCommand: 이전 이미지가 없으면 템플릿을 만든다", () => {
  assert.equal(
    buildRollbackCommand(""),
    "onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:<이전-이미지-SHA>",
  );
  assert.equal(
    buildRollbackCommand("ghcr.io/blue45f/toonspectrum-core-api:deadbeef"),
    "onpod app update toonstudio-api --image ghcr.io/blue45f/toonspectrum-core-api:deadbeef",
  );
});

test("evaluateSmokeCheck: 실패가 없으면 통과", () => {
  assert.deepEqual(
    evaluateSmokeCheck([
      { name: "live", ok: true },
      { name: "ready", ok: true },
    ]),
    { passed: true, failures: [] },
  );
  const failed = evaluateSmokeCheck([
    { name: "live", ok: true },
    { name: "ready", ok: false, reason: "x" },
  ]);
  assert.equal(failed.passed, false);
  assert.equal(failed.failures.length, 1);
});

test("checkEndpoint: live 응답을 판정한다", async () => {
  const fetchImpl = async () => ({
    status: 200,
    json: async () => ({ status: "ok" }),
  });
  const result = await checkEndpoint(fetchImpl, "https://api.example.com", {
    name: "live",
    path: "/health/live",
    expect: (probe) => probe.status === 200 && probe.body?.status === "ok",
    describe: "프로세스 생존",
  });
  assert.equal(result.ok, true);
});

test("checkEndpoint: 네트워크 실패는 실패로 기록한다", async () => {
  const fetchImpl = async () => {
    throw new Error("network down");
  };
  const result = await checkEndpoint(fetchImpl, "https://api.example.com", {
    name: "ready",
    path: "/health/ready",
    expect: () => true,
    describe: "준비",
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /network down/);
});

test("runSmokeCheck: 첫 시도에 통과하면 재시도하지 않는다", async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (url.endsWith("/health/live")) return { status: 200, json: async () => ({ status: "ok" }) };
    if (url.endsWith("/health/ready")) return { status: 200, json: async () => ({ status: "ready" }) };
    return { status: 200, json: async () => ({ status: "available" }) };
  };
  const outcome = await runSmokeCheck({
    fetchImpl,
    baseUrl: "https://api.example.com",
    attempts: 3,
    delayMs: 0,
    sleep: async () => {},
  });
  assert.equal(outcome.passed, true);
  assert.equal(outcome.attemptsUsed, 1);
  assert.equal(calls, 3);
});

test("runSmokeCheck: 계속 실패하면 attempts만큼 시도하고 실패한다", async () => {
  const fetchImpl = async () => ({ status: 503, json: async () => ({ status: "not_ready" }) });
  const outcome = await runSmokeCheck({
    fetchImpl,
    baseUrl: "https://api.example.com",
    attempts: 2,
    delayMs: 0,
    sleep: async () => {},
  });
  assert.equal(outcome.passed, false);
  assert.equal(outcome.attemptsUsed, 2);
  assert.equal(outcome.results.length, 3);
});
