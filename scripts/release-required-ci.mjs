import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workflowPath = ".github/workflows/ci.yml";
const requiredJobs = ["core", "verify"];
const GITHUB_API_ORIGIN = "https://api.github.com";
const TLS_CA_ERROR_PATTERN = /x509:|unknown authority|certificate/iu;
const MAX_PAGINATED_PAGES = 25;

function hasCustomCaBundle(env) {
  return Boolean((env?.SSL_CERT_FILE ?? "").trim() || (env?.CURL_CA_BUNDLE ?? "").trim());
}

function isTlsCertificateError(error) {
  const detail = [
    error instanceof Error ? error.message : String(error ?? ""),
    typeof error?.stderr === "string" ? error.stderr : Buffer.isBuffer(error?.stderr) ? error.stderr.toString("utf8") : "",
  ].join("\n");
  return TLS_CA_ERROR_PATTERN.test(detail);
}

function parseCurlHeaderAndBody(rawResponse) {
  let remaining = rawResponse;
  let lastHeaders = "";
  for (let block = 0; block < 5; block += 1) {
    if (!/^HTTP\/\d(?:\.\d)?\s+\d{3}\b/u.test(remaining)) break;
    const separator = remaining.indexOf("\r\n\r\n");
    const lfSeparator = remaining.indexOf("\n\n");
    const splitAt = separator >= 0 && (lfSeparator < 0 || separator < lfSeparator) ? separator : lfSeparator;
    const step = splitAt === separator ? 4 : 2;
    if (splitAt < 0) break;
    lastHeaders = remaining.slice(0, splitAt);
    remaining = remaining.slice(splitAt + step);
  }
  return { headers: lastHeaders, body: remaining };
}

function parseNextGitHubApiUrl(headers) {
  const linkLine = headers
    .split(/\r?\n/u)
    .find((line) => /^link:/iu.test(line));
  if (!linkLine) return null;
  const match = linkLine.match(/<([^>]+)>;\s*rel="next"/iu);
  if (!match) return null;
  let parsed;
  try {
    parsed = new URL(match[1]);
  } catch {
    throw new Error("GitHub API 페이지네이션 URL이 올바르지 않습니다.");
  }
  if (parsed.origin !== GITHUB_API_ORIGIN) {
    throw new Error("GitHub API 외부 호스트로의 페이지네이션 이동을 차단했습니다.");
  }
  return parsed.toString();
}

function resolveGitHubToken({ rootDir, execEnv, execFileImpl }) {
  const fromEnv = (execEnv?.GH_TOKEN ?? execEnv?.GITHUB_TOKEN ?? "").trim();
  if (fromEnv) return fromEnv;
  const raw = execFileImpl("gh", ["auth", "token"], {
    cwd: rootDir,
    env: execEnv,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  if (!raw) throw new Error("GitHub 인증 토큰을 확인할 수 없습니다.");
  return raw;
}

function readGitHubApiViaVerifiedCurl(endpoint, { rootDir, execEnv, paginate, execFileImpl }) {
  const token = resolveGitHubToken({ rootDir, execEnv, execFileImpl });
  if (/[\r\n"]/u.test(token)) {
    throw new Error("GitHub 인증 토큰 형식이 올바르지 않습니다.");
  }
  const normalizedPath = endpoint.replace(/^\/+/u, "");
  let nextUrl = `${GITHUB_API_ORIGIN}/${normalizedPath}`;
  const curlConfig = [
    'header = "Accept: application/vnd.github+json"',
    'header = "X-GitHub-Api-Version: 2022-11-28"',
    `header = "Authorization: Bearer ${token}"`,
    "",
  ].join("\n");
  const pages = [];
  for (let pageIndex = 0; pageIndex < MAX_PAGINATED_PAGES && nextUrl; pageIndex += 1) {
    const raw = execFileImpl(
      "curl",
      ["--fail", "--silent", "--show-error", "--dump-header", "-", "--config", "-", nextUrl],
      {
        cwd: rootDir,
        env: execEnv,
        input: curlConfig,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const { headers, body } = parseCurlHeaderAndBody(raw);
    const parsed = JSON.parse(body);
    if (!paginate) return parsed;
    pages.push(parsed);
    nextUrl = parseNextGitHubApiUrl(headers);
  }
  return pages;
}

/**
 * GitHub REST API를 gh CLI로 우선 조회하고, macOS 프록시 CA 환경(SSL_CERT_FILE/CURL_CA_BUNDLE)에서
 * Go gh 바이너리가 x509 CA 검증 오류를 낼 때만 검증된 TLS curl로 폴백한다.
 */
export function readGitHubApiJson(endpoint, { rootDir, execEnv = process.env, paginate = false, execFileImpl = execFileSync } = {}) {
  const args = paginate ? ["api", endpoint, "--paginate", "--slurp"] : ["api", endpoint];
  try {
    const raw = execFileImpl("gh", args, {
      cwd: rootDir,
      env: execEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    });
    return JSON.parse(raw);
  } catch (error) {
    if (!hasCustomCaBundle(execEnv) || !isTlsCertificateError(error)) {
      throw error;
    }
    return readGitHubApiViaVerifiedCurl(endpoint, { rootDir, execEnv, paginate, execFileImpl });
  }
}

/** 정식 GitHub 저장소의 main 브랜치 끝 40자리 SHA를 조회한다. */
export function readGitHubMainTipSha(repoSlug, { rootDir, execEnv = process.env, timeout = 45_000, execFileImpl = execFileSync } = {}) {
  const endpoint = `repos/${repoSlug}/git/ref/heads/main`;
  try {
    return execFileImpl("gh", ["api", endpoint, "--jq", ".object.sha"], {
      cwd: rootDir,
      env: execEnv,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout,
    }).trim();
  } catch (error) {
    if (!hasCustomCaBundle(execEnv) || !isTlsCertificateError(error)) {
      throw error;
    }
    const payload = readGitHubApiViaVerifiedCurl(endpoint, {
      rootDir,
      execEnv,
      paginate: false,
      execFileImpl,
    });
    const sha = typeof payload?.object?.sha === "string" ? payload.object.sha.trim() : "";
    if (!/^[a-f0-9]{40}$/u.test(sha)) {
      throw new Error("정식 GitHub 저장소 main SHA 형식이 올바르지 않습니다.", { cause: error });
    }
    return sha;
  }
}

/** 로컬 상태 조회와 수동 배포가 같은 main push의 최신 시도만 승인한다. */
export function inspectReleaseCi(sha, { repoSlug, rootDir, execEnv, execFileImpl = execFileSync }) {
  if (!/^[a-f0-9]{40}$/u.test(sha) || !/^[\w.-]+\/[\w.-]+$/u.test(repoSlug)) {
    throw new Error("CI 조회에 필요한 저장소 또는 배포 SHA가 올바르지 않습니다.");
  }
  const api = (path, field) => {
    let pages;
    try {
      pages = readGitHubApiJson(`repos/${repoSlug}/${path}`, {
        rootDir,
        execEnv: execEnv ?? process.env,
        paginate: true,
        execFileImpl,
      });
    } catch (error) {
      throw new Error("GitHub Actions에서 필수 CI 실행 정보를 읽지 못했습니다.", { cause: error });
    }
    if (!Array.isArray(pages) || !pages.every((page) => Array.isArray(page?.[field]))) {
      throw new Error("GitHub Actions의 실행 목록을 확인하지 못했습니다.");
    }
    return pages.flatMap((page) => page[field]);
  };

  const latestRun = () => api(`actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=100`, "workflow_runs")
    .filter((run) => run.path === workflowPath && run.event === "push" && run.head_branch === "main" && run.head_sha === sha)
    .sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt)[0];

  const run = latestRun();
  const gates = { core: "missing", verify: "missing" };
  const result = { sha, gates, allGreen: false, runId: run?.id, runAttempt: run?.run_attempt, runStatus: run?.conclusion ?? run?.status ?? "missing" };
  if (!run) return result;
  if (![run.id, run.run_number, run.run_attempt].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error("필수 CI 실행 번호 또는 시도를 확인하지 못했습니다.");
  }

  const jobs = api(`actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`, "jobs")
    .filter((job) => job.run_id === run.id && job.run_attempt === run.run_attempt && job.head_sha === sha);
  for (const name of requiredJobs) {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length === 1) {
      const [job] = matches;
      gates[name] = job.status === "completed" ? (job.conclusion ?? "missing") : (job.status ?? "missing");
    } else if (matches.length > 1) {
      gates[name] = "ambiguous";
    }
  }
  if (run.status === "completed" && run.conclusion === "success" && requiredJobs.every((name) => gates[name] === "success")) {
    // job 페이지를 읽는 동안 새 push 실행 또는 재시도가 시작됐는지 한 번 더 확인한다.
    const current = latestRun();
    result.allGreen = current?.id === run.id && current.run_attempt === run.run_attempt
      && current.status === "completed" && current.conclusion === "success";
    if (!result.allGreen) result.runStatus = "changed";
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [repoSlug, sha, live] = process.argv.slice(2);
    if (live !== "true" && live !== "false") throw new Error("운영 반영 여부를 지정하세요.");
    const result = inspectReleaseCi(sha, { repoSlug });
    console.log(`CI main push · 실행 ${result.runId ?? "없음"} · 시도 ${result.runAttempt ?? "없음"} · ${result.runStatus} · core=${result.gates.core}, verify=${result.gates.verify}`);
    if (live === "true" && !result.allGreen) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
