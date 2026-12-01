#!/usr/bin/env node
/**
 * deploy-smoke-check.mjs — 배포 뒤 자동 점검.
 *
 * 사용법:
 *   node scripts/deploy-smoke-check.mjs --base-url https://toonstudio-api.onpod.ai \
 *     [--previous-api-image ghcr.io/blue45f/toonspectrum-core-api:<40자리-sha>] \
 *     [--attempts 3] [--delay-ms 5000]
 *
 * /health/live, /health/ready, /health/capabilities를 확인한다.
 * 실패하면 "ROLLBACK REQUIRED"와 되돌리기 명령을 출력하고 exit 1로 끝낸다.
 * 자동으로 되돌리지 않는다. 되돌리기는 이 스크립트가 출력한 명령을
 * 사람이 확인한 뒤 직접 실행한다.
 */

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_DELAY_MS = 5_000;
const DEFAULT_TIMEOUT_MS = 10_000;

const CHECKS = [
  {
    name: "live",
    path: "/health/live",
    expect: (result) => result.status === 200 && result.body?.status === "ok",
    describe: "프로세스 생존",
  },
  {
    name: "ready",
    path: "/health/ready",
    expect: (result) => result.status === 200 && result.body?.status === "ready",
    describe: "DB·스키마·실시간·스토리지 준비",
  },
  {
    name: "capabilities",
    path: "/health/capabilities",
    expect: (result) =>
      result.status === 200 && result.body?.status === "available",
    describe: "기능별 가용 상태",
  },
];

export function parseArgs(argv) {
  const args = { baseUrl: "", previousApiImage: "", attempts: DEFAULT_ATTEMPTS, delayMs: DEFAULT_DELAY_MS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base-url") args.baseUrl = argv[i + 1] ?? "";
    if (arg === "--previous-api-image") args.previousApiImage = argv[i + 1] ?? "";
    if (arg === "--attempts") args.attempts = Number.parseInt(argv[i + 1] ?? "", 10) || DEFAULT_ATTEMPTS;
    if (arg === "--delay-ms") args.delayMs = Number.parseInt(argv[i + 1] ?? "", 10) || DEFAULT_DELAY_MS;
  }
  return args;
}

export function buildRollbackCommand(previousApiImage) {
  const image =
    previousApiImage
    || "ghcr.io/blue45f/toonspectrum-core-api:<이전-이미지-SHA>";
  return `onpod app update toonstudio-api --image ${image}`;
}

export async function checkEndpoint(fetchImpl, baseUrl, check, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const url = `${baseUrl.replace(/\/$/u, "")}${check.path}`;
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const probe = { status: response.status, body };
    const ok = check.expect(probe);
    return {
      name: check.name,
      ok,
      status: response.status,
      reason: ok ? "" : `${check.describe} 확인 실패 (HTTP ${response.status})`,
    };
  } catch (error) {
    return {
      name: check.name,
      ok: false,
      status: null,
      reason: `${check.describe} 요청 실패 (${error?.message ?? "unknown"})`,
    };
  }
}

export function evaluateSmokeCheck(results) {
  const failures = results.filter((result) => !result.ok);
  return { passed: failures.length === 0, failures };
}

export async function runSmokeCheck({ fetchImpl = fetch, baseUrl, attempts, delayMs, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let lastResults = [];
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    lastResults = [];
    for (const check of CHECKS) {
      lastResults.push(await checkEndpoint(fetchImpl, baseUrl, check));
    }
    const evaluation = evaluateSmokeCheck(lastResults);
    if (evaluation.passed) return { passed: true, attemptsUsed: attempt, results: lastResults };
    if (attempt < attempts) await sleep(delayMs);
  }
  return { passed: false, attemptsUsed: attempts, results: lastResults };
}

function printResults(results) {
  for (const result of results) {
    const mark = result.ok ? "통과" : "실패";
    const detail = result.reason ? ` — ${result.reason}` : "";
    console.log(`  [${mark}] ${result.name}${detail}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.baseUrl) {
    console.error("사용법: node scripts/deploy-smoke-check.mjs --base-url <API 기본 주소> [--previous-api-image <이전 이미지>]");
    process.exitCode = 2;
    return;
  }
  const outcome = await runSmokeCheck({
    baseUrl: args.baseUrl,
    attempts: args.attempts,
    delayMs: args.delayMs,
  });
  console.log(`배포 점검: ${args.baseUrl} (${outcome.attemptsUsed}회 시도)`);
  printResults(outcome.results);
  if (outcome.passed) {
    console.log("결과: 통과 — 배포 뒤 점검이 정상이에요.");
    return;
  }
  console.log("결과: ROLLBACK REQUIRED — 배포 뒤 점검에 실패했어요.");
  console.log("자동으로 되돌리지 않았어요. 아래 명령으로 이전 이미지로 되돌리세요.");
  console.log(`  ${buildRollbackCommand(args.previousApiImage)}`);
  process.exitCode = 1;
}

const isMain = process.argv[1]?.endsWith("deploy-smoke-check.mjs");
if (isMain) {
  main().catch((error) => {
    console.error(`배포 점검 실행 실패: ${error?.message ?? "unknown"}`);
    process.exitCode = 2;
  });
}
