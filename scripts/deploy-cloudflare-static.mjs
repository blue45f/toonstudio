#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  inspectLocalCloudflareOAuth,
  isCloudflareAccountId,
  isLocalWranglerOAuthAllowed,
  localWranglerOAuthEnvironment,
  resolveLocalCloudflareAccountId,
} from "./lib/cloudflare-local-oauth.mjs";
import {
  assertNoDuplicateDeploy,
  recordCompletedDeploy,
  resolveLocalDeployLedgerPath,
} from "./lib/local-deploy-ledger.mjs";

import {
  GITHUB_REPO_SLUG,
  isPlaceholderCredentialValue,
  loadLocalEnvMaps,
  redactSensitiveText,
} from "./lib/deploy-auth-env.mjs";
import {
  assertSafeDeployArguments,
  buildCloudflareTokenConflictGuidance,
  buildSelfHealingExecPath,
} from "./lib/deploy-manifest-briefing.mjs";
import { buildOptionalAssetLaneWranglerVars } from "./cloud-deploy-cloudflare.mjs";
import { inspectReleaseCi, readGitHubMainTipSha } from "./release-required-ci.mjs";
import { verifyCloudflareApiToken } from "./setup-deploy-auth.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));

const STANDING_APPROVAL_PATH = "deploy/cloudflare-static/STANDING_APPROVAL.json";
const ENVIRONMENT_CONTRACT_PATH = "config/deployment/environment-contract.json";
const BUILD_META_PATH = "dist/.vite/build-meta.json";
const REQUIRED_VERIFIED_DIST_FILES = [
  "dist/index.html",
  "dist/.assetsignore",
  "dist/sw.js",
  "dist/.vite/manifest.json",
  BUILD_META_PATH,
  "dist/legal/THIRD_PARTY_NOTICES.generated.md",
];

const OPTIONAL_SINGLE_ORIGINS = [
  ["CLOUDFLARE_SOCIAL_API_ORIGIN", "SOCIAL_API_ORIGIN"],
  ["CLOUDFLARE_PLAYGROUND_API_ORIGIN", "PLAYGROUND_API_ORIGIN"],
  ["CLOUDFLARE_ADMIN_API_ORIGIN", "ADMIN_API_ORIGIN"],
  ["CLOUDFLARE_REALTIME_API_ORIGIN", "REALTIME_API_ORIGIN"],
  ["CLOUDFLARE_LARGE_ASSET_ORIGIN", "LARGE_ASSET_ORIGIN"],
];
const MAX_PUBLIC_READ_ORIGINS = 8;

function fail(message) {
  console.error(message);
  process.exit(1);
}

/**
 * 로컬 비-CI production 배포 시 Cloudflare 인증을 자동 자가치유한다.
 * 1) 셸 CLOUDFLARE_API_TOKEN 검증 성공 시 그대로 사용
 * 2) 실패/부재 시 .env.infrastructure.local의 CLOUDFLARE_API_TOKEN 검증 성공 시 자동 적용
 * 3) 그래도 유효 토큰이 없으면 로컬 Wrangler OAuth(Worker·R2 200)로 자동 격리 폴백
 * 토큰 원문은 절대 로그나 오류 메시지에 출력하지 않는다.
 */
export function resolveWranglerPreloadDefineArgs(cwd = process.cwd()) {
  const configPath = resolve(cwd, "dist/.vite/edge-preload-links.json");
  if (!existsSync(configPath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8"));
    if (!Array.isArray(parsed)) return [];
    const links = parsed
      .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
      .filter((entry) => entry.length > 0);
    if (links.length === 0) return [];
    return ["--define", `__TOONSTUDIO_ROOT_PRELOAD_LINKS__:${JSON.stringify(links)}`];
  } catch {
    return [];
  }
}

export async function resolveProductionCloudflareAuth({
  mode,
  useLocalOAuth = false,
  cwd = process.cwd(),
  env = process.env,
  baseChildEnvironment,
  log = console.log,
  resolveAccountIdImpl = resolveLocalCloudflareAccountId,
  loadLocalEnvMapsImpl = loadLocalEnvMaps,
  verifyCloudflareApiTokenImpl = verifyCloudflareApiToken,
  inspectLocalCloudflareOAuthImpl = inspectLocalCloudflareOAuth,
} = {}) {
  const childEnv = baseChildEnvironment ?? env;
  const ambientCloudflareToken = (env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const hasAmbientShellToken = ambientCloudflareToken.length > 0;
  const isPlaceholderShellToken = hasAmbientShellToken && isPlaceholderCredentialValue(ambientCloudflareToken);

  if (useLocalOAuth) {
    if (!isLocalWranglerOAuthAllowed(env)) {
      return { ok: false, errorMessage: "--wrangler-oauth는 로컬 배포에서만 사용할 수 있습니다." };
    }
    const localAccountId = resolveAccountIdImpl(cwd, childEnv);
    if (hasAmbientShellToken) {
      log(
        "[deploy-cloudflare-static] 셸의 CLOUDFLARE_API_TOKEN 충돌을 피하기 위해 로컬 Wrangler OAuth 세션으로 격리 실행합니다.",
      );
    }
    if (mode === "production" && !isCloudflareAccountId(localAccountId)) {
      return {
        ok: false,
        errorMessage: "--wrangler-oauth로 배포할 계정의 CLOUDFLARE_ACCOUNT_ID를 확인해 주세요.",
      };
    }
    return {
      ok: true,
      strategy: "explicit-local-oauth",
      effectiveUseLocalOAuth: true,
      localAccountId,
      publishEnvironment: localWranglerOAuthEnvironment({
        ...childEnv,
        ...(localAccountId ? { CLOUDFLARE_ACCOUNT_ID: localAccountId } : {}),
      }),
      hasStaticApiToken: false,
    };
  }

  // dry-run 및 CI 환경에서는 불필요한 네트워크 호출 없이 즉시 통과한다.
  if (mode !== "production" || !isLocalWranglerOAuthAllowed(env)) {
    return {
      ok: true,
      strategy: mode === "production" ? "ci-env" : "dry-run",
      effectiveUseLocalOAuth: false,
      localAccountId: undefined,
      publishEnvironment: undefined,
      hasStaticApiToken: hasAmbientShellToken,
    };
  }

  const candidateAccountId = resolveAccountIdImpl(cwd, childEnv);
  if (!isCloudflareAccountId(candidateAccountId)) {
    if (isPlaceholderShellToken) {
      const guidance = buildCloudflareTokenConflictGuidance({
        hasShellToken: true,
        useLocalOAuth: false,
        localOAuthReady: false,
        accountIdConfigured: false,
      });
      return { ok: false, errorMessage: guidance.lines.join("\n") };
    }
    return {
      ok: true,
      strategy: "passthrough-no-account-id",
      effectiveUseLocalOAuth: false,
      localAccountId: undefined,
      publishEnvironment: undefined,
      hasStaticApiToken: hasAmbientShellToken,
    };
  }

  let shellFailureReason = "";
  if (hasAmbientShellToken && !isPlaceholderShellToken) {
    const shellCheck = await verifyCloudflareApiTokenImpl(ambientCloudflareToken, candidateAccountId);
    if (shellCheck?.ok) {
      return {
        ok: true,
        strategy: "shell-api-token",
        effectiveUseLocalOAuth: false,
        localAccountId: candidateAccountId,
        publishEnvironment: { ...childEnv, CLOUDFLARE_ACCOUNT_ID: candidateAccountId },
        hasStaticApiToken: true,
      };
    }
    shellFailureReason = shellCheck?.reason || "권한 검증 실패";
  }

  const loadedEnv = loadLocalEnvMapsImpl(cwd);
  const infraToken = (loadedEnv?.infra?.values?.CLOUDFLARE_API_TOKEN ?? "").trim();
  if (infraToken && !isPlaceholderCredentialValue(infraToken) && infraToken !== ambientCloudflareToken) {
    const infraCheck = await verifyCloudflareApiTokenImpl(infraToken, candidateAccountId);
    if (infraCheck?.ok) {
      const publishEnv = {
        ...childEnv,
        CLOUDFLARE_API_TOKEN: infraToken,
        CLOUDFLARE_ACCOUNT_ID: candidateAccountId,
      };
      delete publishEnv.CLOUDFLARE_API_KEY;
      delete publishEnv.CLOUDFLARE_EMAIL;
      delete publishEnv.CF_API_KEY;
      delete publishEnv.CF_API_TOKEN;
      log(
        "[deploy-cloudflare-static] .env.infrastructure.local의 유효한 CLOUDFLARE_API_TOKEN을 확인해 배포 환경에 자동 적용합니다.",
      );
      return {
        ok: true,
        strategy: "local-env-api-token",
        effectiveUseLocalOAuth: false,
        localAccountId: candidateAccountId,
        publishEnvironment: publishEnv,
        hasStaticApiToken: true,
      };
    }
  }

  if (isPlaceholderShellToken) {
    log(
      "[deploy-cloudflare-static] 셸의 CLOUDFLARE_API_TOKEN이 자리표시자 값으로 감지되어 로컬 Wrangler OAuth로 자동 격리 폴백합니다.",
    );
    return {
      ok: true,
      strategy: "local-oauth-placeholder-fallback",
      effectiveUseLocalOAuth: true,
      localAccountId: candidateAccountId,
      publishEnvironment: localWranglerOAuthEnvironment({
        ...childEnv,
        CLOUDFLARE_ACCOUNT_ID: candidateAccountId,
      }),
      hasStaticApiToken: false,
    };
  }

  const oauthStatus = await inspectLocalCloudflareOAuthImpl({
    accountId: candidateAccountId,
    env: childEnv,
  });
  if (oauthStatus?.workerStatus === 200 && oauthStatus?.r2Status === 200) {
    log(
      hasAmbientShellToken
        ? `[deploy-cloudflare-static] 셸 CLOUDFLARE_API_TOKEN 검증 실패(${shellFailureReason})로 로컬 Wrangler OAuth(Worker·R2 200)로 자동 격리 폴백합니다.`
        : "[deploy-cloudflare-static] 셸 CLOUDFLARE_API_TOKEN이 없어 로컬 Wrangler OAuth(Worker·R2 200)로 자동 격리 폴백합니다.",
    );
    return {
      ok: true,
      strategy: "local-oauth-auto-fallback",
      effectiveUseLocalOAuth: true,
      localAccountId: candidateAccountId,
      publishEnvironment: localWranglerOAuthEnvironment({
        ...childEnv,
        CLOUDFLARE_ACCOUNT_ID: candidateAccountId,
      }),
      hasStaticApiToken: false,
    };
  }

  return {
    ok: true,
    strategy: "unresolved-passthrough",
    effectiveUseLocalOAuth: false,
    localAccountId: candidateAccountId,
    publishEnvironment: undefined,
    hasStaticApiToken: hasAmbientShellToken,
  };
}

/**
 * 깨끗한 main worktree에서 이미 현재 승인 SHA와 일치하는 dist/가 완전히 준비되어 있는지 검사한다.
 * 누락·손상·SHA 불일치·카탈로그 소스 불일치가 하나라도 있으면 fail-closed로 재빌드한다.
 */
function inspectVerifiedProductionDist(cwd, expectedSha, requestedCatalogSource) {
  if (!/^[0-9a-f]{40}$/u.test(expectedSha ?? "")) {
    return { reusable: false, reason: "invalid-sha" };
  }
  for (const relativePath of REQUIRED_VERIFIED_DIST_FILES) {
    if (!existsSync(resolve(cwd, relativePath))) {
      return { reusable: false, reason: `missing:${relativePath}` };
    }
  }
  let buildMeta;
  try {
    buildMeta = JSON.parse(readFileSync(resolve(cwd, BUILD_META_PATH), "utf8"));
  } catch {
    return { reusable: false, reason: "invalid-build-meta-json" };
  }
  if (buildMeta?.gitSha !== expectedSha) {
    return { reusable: false, reason: "git-sha-mismatch" };
  }
  if (typeof buildMeta?.buildId !== "string" || !/^[0-9a-f]{8,}$/u.test(buildMeta.buildId)) {
    return { reusable: false, reason: "invalid-build-id" };
  }
  if (typeof buildMeta?.catalogSource === "string") {
    if (buildMeta.catalogSource !== requestedCatalogSource) {
      return { reusable: false, reason: "catalog-source-mismatch" };
    }
  } else if (requestedCatalogSource !== "static") {
    return { reusable: false, reason: "unverified-non-default-catalog-source" };
  }
  return { reusable: true, buildId: buildMeta.buildId };
}

function readProfileCoreOrigin(profileName) {
  if (!profileName) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(resolve(process.cwd(), ENVIRONMENT_CONTRACT_PATH), "utf8"));
  } catch {
    fail(`Failed to read ${ENVIRONMENT_CONTRACT_PATH} for --profile=${profileName}`);
  }
  const profile = parsed?.profiles?.[profileName];
  if (!profile) {
    fail(`Unknown deployment profile: ${profileName}`);
  }
  const origin = profile?.settings?.CORE_API_ORIGIN;
  if (typeof origin !== "string" || origin.trim() === "") {
    fail(`Deployment profile ${profileName} does not define CORE_API_ORIGIN`);
  }
  return origin.trim();
}

function parseOrigin(raw, environmentName) {
  let origin;
  try {
    origin = new URL(raw);
  } catch {
    fail(`${environmentName} must be an absolute HTTPS origin`);
  }
  if (
    origin.protocol !== "https:"
    || origin.username !== ""
    || origin.password !== ""
    || origin.pathname !== "/"
    || origin.search !== ""
    || origin.hash !== ""
  ) {
    fail(`${environmentName} must be an HTTPS origin without credentials or a path`);
  }
  try {
    assertSafeDeployArguments([], { context: "deploy:web", rawOrigin: origin.origin });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  return origin.origin;
}

function optionalOriginVariable(environmentName, workerName) {
  const raw = process.env[environmentName]?.trim();
  if (!raw) return [];
  return ["--var", `${workerName}:${parseOrigin(raw, environmentName)}`];
}

function publicReadOriginVariable() {
  const environmentName = "CLOUDFLARE_PUBLIC_READ_API_ORIGINS";
  const raw = process.env[environmentName]?.trim();
  if (!raw) return [];
  const values = raw.split(",").map((value) => value.trim());
  if (
    values.length === 0
    || values.length > MAX_PUBLIC_READ_ORIGINS
    || values.some((value) => value === "")
  ) {
    fail(`${environmentName} must contain 1-${MAX_PUBLIC_READ_ORIGINS} comma-separated HTTPS origins`);
  }
  const origins = values.map((value) => parseOrigin(value, environmentName));
  if (new Set(origins).size !== origins.length) {
    fail(`${environmentName} must not contain duplicate origins`);
  }
  return ["--var", `PUBLIC_READ_API_ORIGINS:${origins.join(",")}`];
}

function readStandingApproval() {
  let raw;
  try {
    raw = readFileSync(resolve(process.cwd(), STANDING_APPROVAL_PATH), "utf8");
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail(`${STANDING_APPROVAL_PATH} is not valid JSON; delete it or fix it to restore deploys`);
  }
  if (parsed?.scope !== "cloudflare-static-production") {
    fail(`${STANDING_APPROVAL_PATH} has an unexpected scope; delete it or fix it to restore deploys`);
  }
  return parsed;
}

function requireCurrentRelease(sha) {
  const options = { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 45_000 };
  try {
    const origin = execFileSync("git", ["ls-remote", "--exit-code", "origin", "refs/heads/main"], options).trim();
    if (origin !== `${sha}\trefs/heads/main`) fail("원격 origin/main이 검증한 HEAD와 다릅니다.");
    const ci = inspectReleaseCi(sha, { repoSlug: GITHUB_REPO_SLUG });
    if (!ci.allGreen) fail(`현재 main push CI를 확인하세요 (core=${ci.gates.core}, verify=${ci.gates.verify}, ${ci.runStatus}).`);
    const tip = readGitHubMainTipSha(GITHUB_REPO_SLUG, { timeout: 45_000, execFileImpl: execFileSync });
    if (tip !== sha) fail("정식 GitHub 저장소의 main이 검증한 HEAD와 다릅니다.");
  } catch {
    fail("원격 main 또는 GitHub 필수 CI 상태를 확인할 수 없어 배포를 중지했습니다.");
  }
}

async function main() {
  const mode = process.argv.includes("--production") ? "production" : "dry-run";
  const skipBuild = process.argv.includes("--skip-build");
  const forceBuild = process.argv.includes("--force-build");
  const skipR2Sync = process.argv.includes("--skip-r2-sync");
  const useLocalOAuth = process.argv.includes("--wrangler-oauth");
  const useStandingProfile = process.argv.includes("--standing-profile");
  const coreOriginArg = process.argv
    .find((argument) => argument.startsWith("--core-origin="))
    ?.slice("--core-origin=".length);
  const profileArg = process.argv
    .find((argument) => argument.startsWith("--profile="))
    ?.slice("--profile=".length)
    ?? (useStandingProfile ? "onpod-current" : undefined);
  const approval = process.env.TOONSPECTRUM_MANUAL_DEPLOY_APPROVAL;

  try {
    assertSafeDeployArguments(process.argv.slice(2), {
      context: "deploy:web",
      rawOrigin: process.env.CLOUDFLARE_CORE_API_ORIGIN ?? "",
    });
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  if (skipBuild && forceBuild) {
    fail("--skip-build and --force-build cannot be used together");
  }

  const rawOrigin = coreOriginArg
    ?? readProfileCoreOrigin(profileArg)
    ?? process.env.CLOUDFLARE_CORE_API_ORIGIN
    ?? (mode === "dry-run" ? "https://core.invalid" : "");

  const coreOrigin = parseOrigin(rawOrigin, "CLOUDFLARE_CORE_API_ORIGIN");
  let optionalAssetLaneVariables = [];
  try {
    optionalAssetLaneVariables = buildOptionalAssetLaneWranglerVars(process.env);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const routeVariables = [
    "--var",
    `CORE_API_ORIGIN:${coreOrigin}`,
    ...publicReadOriginVariable(),
    ...OPTIONAL_SINGLE_ORIGINS.flatMap(([environmentName, workerName]) =>
      optionalOriginVariable(environmentName, workerName)),
    ...optionalAssetLaneVariables,
  ];

  let productionHead = null;
  let productionApprovalMode = null;
  let productionLedgerPath = null;

  if (mode === "production") {
    // 상시 승인 모드(2026-10-13 저장소 소유자 결정): 명시적 승인 env가 없으면
    // 저장소에 기록된 상시 승인 파일을 대신 인정하고 HEAD를 승인 SHA로 간주한다.
    // main·clean worktree·검증 게이트는 그대로 유지되며, 파일이 없거나 깨지면
    // 기존 명시 승인 방식으로 fail-closed 복귀한다.
    let approvedSha = null;
    let standing = null;
    if (approval === "cloudflare-static-production") {
      const configured = process.env.TOONSPECTRUM_APPROVED_MAIN_SHA;
      if (configured?.length !== 40 || !/^[0-9a-f]{40}$/u.test(configured)) {
        fail("production deploy requires TOONSPECTRUM_APPROVED_MAIN_SHA as a lowercase 40-hex SHA");
      }
      approvedSha = configured;
    } else if (approval === undefined || approval === "") {
      const found = readStandingApproval();
      if (!found) {
        fail("production deploy requires TOONSPECTRUM_MANUAL_DEPLOY_APPROVAL=cloudflare-static-production or a valid deploy/cloudflare-static/STANDING_APPROVAL.json");
      }
      standing = found;
    } else {
      fail("production deploy requires TOONSPECTRUM_MANUAL_DEPLOY_APPROVAL=cloudflare-static-production");
    }
    const branch = execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim();
    if (branch !== "main") fail(`production deploy requires main (current: ${branch || "detached"})`);
    const status = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim();
    if (status !== "") fail("production deploy requires a clean worktree");
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    if (!/^[0-9a-f]{40}$/u.test(head)) {
      fail("production deploy requires HEAD to resolve to a lowercase 40-hex SHA");
    }
    if (approvedSha) {
      if (head !== approvedSha) fail("production deploy requires HEAD to equal TOONSPECTRUM_APPROVED_MAIN_SHA");
      productionApprovalMode = "manual";
    } else {
      console.log(`standing deploy approval (${standing.grantedAt ?? "undated"}) applies — deploying HEAD ${head} without per-release approval`);
      productionApprovalMode = "standing";
    }
    productionHead = head;
    productionLedgerPath = resolveLocalDeployLedgerPath({
      cwd: process.cwd(),
      env: process.env,
      unit: "cloudflare-static",
      sha: head,
    });
    try {
      assertNoDuplicateDeploy(productionLedgerPath, "cloudflare-static", head);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    requireCurrentRelease(head);
    routeVariables.push("--var", `RELEASE_SHA:${head}`);
  }

  const staticCatalogSource = process.env.VITE_CATALOG_SOURCE?.trim() || "static";
  if (staticCatalogSource !== "static" && staticCatalogSource !== "api") {
    fail("VITE_CATALOG_SOURCE must be static or api");
  }

  if (skipBuild) {
    if (
      !existsSync(resolve(process.cwd(), "dist/index.html"))
      || !existsSync(resolve(process.cwd(), "dist/.assetsignore"))
    ) {
      fail("--skip-build requires prebuilt dist/index.html and dist/.assetsignore");
    }
    if (mode === "production") {
      const buildMetaPath = resolve(process.cwd(), BUILD_META_PATH);
      if (!existsSync(buildMetaPath)) {
        fail(`--skip-build in production requires ${BUILD_META_PATH} proving the prebuilt dist SHA`);
      }
      let buildMeta;
      try {
        buildMeta = JSON.parse(readFileSync(buildMetaPath, "utf8"));
      } catch {
        fail(`${BUILD_META_PATH} is not valid JSON; rebuild dist before production deploy`);
      }
      if (buildMeta?.gitSha !== productionHead) {
        fail(
          `--skip-build requires ${BUILD_META_PATH} gitSha (${String(buildMeta?.gitSha ?? "missing")}) to equal HEAD ${productionHead}`,
        );
      }
    }
  }

  let autoReusedDist = { reusable: false, reason: "not-evaluated" };
  if (!skipBuild && !forceBuild && mode === "production" && productionHead) {
    autoReusedDist = inspectVerifiedProductionDist(process.cwd(), productionHead, staticCatalogSource);
    if (autoReusedDist.reusable) {
      console.log(
        `verified dist/ matches clean HEAD ${productionHead} (buildId=${autoReusedDist.buildId}) — reusing prebuilt dist (pass --force-build to rebuild)`,
      );
    }
  }
  const effectiveSkipBuild = skipBuild || autoReusedDist.reusable;

  const healedExec = buildSelfHealingExecPath({
    execPath: process.execPath,
    env: process.env,
  });
  const baseChildEnvironment = {
    ...process.env,
    PATH: healedExec.path,
    ...(healedExec.home ? { HOME: healedExec.home } : {}),
  };

  const hasAmbientShellToken = (process.env.CLOUDFLARE_API_TOKEN ?? "").trim().length > 0;
  const authResolution = await resolveProductionCloudflareAuth({
    mode,
    useLocalOAuth,
    cwd: process.cwd(),
    env: process.env,
    baseChildEnvironment,
  });
  if (!authResolution.ok) {
    fail(authResolution.errorMessage);
  }
  const { effectiveUseLocalOAuth, publishEnvironment, hasStaticApiToken } = authResolution;
  const oldWorkerIsolation = skipR2Sync && !hasStaticApiToken;

  const pipelineCommands = [
    {
      label: "static-rules-check",
      executable: "pnpm",
      args: ["run", "generate:cloudflare-static-rules", "--", "--check"],
    },
    ...(effectiveSkipBuild
      ? [
          {
            label: "verify-static-csp",
            executable: "pnpm",
            args: ["exec", "node", "scripts/verify-static-illustration.mjs", "dist/index.html"],
          },
          {
            label: "verify-static-headers",
            executable: "pnpm",
            args: ["exec", "tsx", "scripts/prepare-cloudflare-static-assets.mts", "--check-headers"],
          },
        ]
      : [
          {
            label: "build",
            executable: "pnpm",
            args: ["run", "build"],
            environment: {
              ...baseChildEnvironment,
              VITE_CATALOG_SOURCE: staticCatalogSource,
            },
          },
          {
            label: "prepare-static-assets",
            executable: "pnpm",
            args: ["run", "prepare:cloudflare-static-assets"],
          },
        ]),
    {
      // sw.js가 빠진 dist는 /sw.js를 SPA HTML로 응답해 PWA 업데이트 안내를 멈추게 한다.
      label: "verify-service-worker",
      executable: "pnpm",
      args: ["exec", "node", "scripts/verify-static-service-worker.mjs"],
    },
    ...(mode === "production" ? [{
      label: "capture-web-release",
      executable: "pnpm",
      args: ["exec", "node", "scripts/verify-web-release-transition.mjs", "capture", "--dist", resolve(process.cwd(), "dist"),
        "--sha", productionHead, "--snapshot", resolve(process.cwd(), "artifacts/cloud-deploy/web-before.json"),
        "--report", resolve(process.cwd(), "artifacts/cloud-deploy/web-capture.json")],
    }] : []),
    {
      label: mode === "production" && !skipR2Sync ? "sync-r2-production" : "sync-r2-dry-run",
      publishes: mode === "production" && !skipR2Sync,
      executable: "pnpm",
      args: [
        "run",
        mode === "production" && !skipR2Sync
          ? "sync:cloudflare-r2-assets"
          : "sync:cloudflare-r2-assets:dry-run",
        ...(effectiveUseLocalOAuth && mode === "production" && !skipR2Sync ? ["--wrangler-oauth"] : []),
      ],
      environment: publishEnvironment,
    },
    {
      label: mode === "production" ? "wrangler-deploy" : "wrangler-dry-run",
      publishes: mode === "production",
      executable: "pnpm",
      resolveArgs: () => [
        "exec",
        "wrangler",
        "deploy",
        ...(mode === "dry-run" ? ["--dry-run"] : []),
        ...(effectiveUseLocalOAuth || oldWorkerIsolation ? ["--env-file", "/dev/null"] : []),
        "--config",
        "deploy/cloudflare-static/wrangler.jsonc",
        ...routeVariables,
        ...resolveWranglerPreloadDefineArgs(process.cwd()),
      ],
      environment: publishEnvironment ?? (oldWorkerIsolation
        ? { ...baseChildEnvironment, WRANGLER_WRITE_LOGS: "false" }
        : baseChildEnvironment),
    },
    ...(mode === "production" ? [{
      label: "verify-web-release-transition",
      executable: "pnpm",
      args: ["exec", "node", "scripts/verify-web-release-transition.mjs", "verify", "--dist", resolve(process.cwd(), "dist"),
        "--sha", productionHead, "--snapshot", resolve(process.cwd(), "artifacts/cloud-deploy/web-before.json"),
        "--report", resolve(process.cwd(), "artifacts/cloud-deploy/web-transition.json")],
    }] : []),
  ];

  const pipelineStartedAt = Date.now();
  const stageTimings = [];
  for (const command of pipelineCommands) {
    if (command.publishes) requireCurrentRelease(productionHead);
    const stageStartedAt = Date.now();
    const commandArgs = typeof command.resolveArgs === "function" ? command.resolveArgs() : command.args;
    const result = spawnSync(command.executable, commandArgs, {
      stdio: "inherit",
      env: command.environment ?? baseChildEnvironment,
    });
    if (result.status !== 0) {
      if (
        command.publishes
        && !effectiveUseLocalOAuth
        && hasAmbientShellToken
        && isLocalWranglerOAuthAllowed(process.env)
      ) {
        const guidance = buildCloudflareTokenConflictGuidance({
          hasShellToken: true,
          useLocalOAuth: false,
          accountIdConfigured: isCloudflareAccountId(
            resolveLocalCloudflareAccountId(process.cwd(), baseChildEnvironment),
          ),
        });
        console.error(guidance.lines.join("\n"));
      }
      process.exit(result.status ?? 1);
    }
    stageTimings.push(`${command.label}=${((Date.now() - stageStartedAt) / 1000).toFixed(1)}s`);
  }

  if (mode === "production" && productionHead) {
    recordCompletedDeploy(productionLedgerPath, {
      unit: "cloudflare-static",
      sha: productionHead,
      approvalMode: productionApprovalMode,
      coreOrigin,
    });
  }

  const buildStrategy = skipBuild
    ? "skip-build"
    : autoReusedDist.reusable
      ? "reused-verified-dist"
      : "full-build";
  console.log(
    `[deploy-cloudflare-static] completed (${mode}, ${buildStrategy}, ${((Date.now() - pipelineStartedAt) / 1000).toFixed(1)}s): ${stageTimings.join(", ")}`,
  );
}

if (process.argv[1] && realpathSync(process.argv[1]) === MODULE_PATH) {
  main().catch((error) => {
    console.error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  });
}
