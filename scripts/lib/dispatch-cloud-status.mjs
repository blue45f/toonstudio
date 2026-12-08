import {
  GITHUB_DEPLOY_ENVIRONMENT,
  isPlaceholderCredentialValue,
} from "./deploy-auth-env.mjs";
import { formatDeployScopeLines } from "./deploy-change-scope.mjs";
import {
  buildCloudflareTokenConflictGuidance,
  buildCrossLlmDeployBriefing,
} from "./deploy-manifest-briefing.mjs";

export async function inspectLocalOAuthAndTokenConflict({
  rootDir,
  execEnv,
  inspectLocalCloudflareOAuthImpl,
  resolveLocalCloudflareAccountIdImpl,
  verifyCloudflareApiTokenImpl,
}) {
  let resolveAccountId = resolveLocalCloudflareAccountIdImpl;
  let inspectOAuth = inspectLocalCloudflareOAuthImpl;
  if (!resolveAccountId || !inspectOAuth) {
    const mod = await import("./cloudflare-local-oauth.mjs");
    resolveAccountId ??= mod.resolveLocalCloudflareAccountId;
    inspectOAuth ??= mod.inspectLocalCloudflareOAuth;
  }
  const accountId = resolveAccountId(rootDir, execEnv);
  const oauthResult = await inspectOAuth({ accountId, env: execEnv });
  const shellToken = (execEnv.CLOUDFLARE_API_TOKEN || "").trim();
  const shellApiTokenPresent = Boolean(shellToken);
  let shellApiTokenValid = null;
  if (shellApiTokenPresent && accountId) {
    if (isPlaceholderCredentialValue(shellToken)) {
      shellApiTokenValid = false;
    } else if (typeof verifyCloudflareApiTokenImpl !== "function") {
      shellApiTokenValid = null;
    } else {
      try {
        const checked = await verifyCloudflareApiTokenImpl(shellToken, accountId);
        shellApiTokenValid = Boolean(checked?.ok);
      } catch {
        shellApiTokenValid = false;
      }
    }
  }
  return {
    checked: true,
    auth: oauthResult.auth ?? "unavailable",
    accountIdConfigured: Boolean(accountId),
    workerStatus: oauthResult.workerStatus ?? null,
    r2Status: oauthResult.r2Status ?? null,
    shellApiTokenPresent,
    shellApiTokenValid,
  };
}

export async function printCloudStatus({
  rootDir,
  execEnv,
  targetSha = "",
  baseSha = "",
  localOAuth = false,
  json = false,
  log = console.log,
  resolveOriginMainShaImpl,
  inspectGitHubEnvironmentStatusImpl,
  inspectCommitRequiredGatesImpl,
  inspectDeployChangeScopeImpl,
  inspectLocalCloudflareOAuthImpl,
  resolveLocalCloudflareAccountIdImpl,
  verifyCloudflareApiTokenImpl,
}) {
  let originMainSha = null;
  let originMainError = null;
  try {
    originMainSha = resolveOriginMainShaImpl({ rootDir, execEnv });
  } catch (error) {
    if (!json) throw error;
    originMainError = error instanceof Error ? error.message : String(error);
  }
  const effectiveSha = targetSha || originMainSha || "";

  let ghEnv;
  try {
    ghEnv = inspectGitHubEnvironmentStatusImpl({ rootDir, execEnv });
  } catch {
    ghEnv = { ghReady: false, environmentExists: false, configuredVariables: [], configuredSecrets: [] };
  }

  let gateInfo = null;
  if (effectiveSha) {
    try {
      gateInfo = inspectCommitRequiredGatesImpl(effectiveSha, { rootDir, execEnv });
    } catch {
      gateInfo = null;
    }
  }

  let scopeInfo = { unknownScope: true, baseSha: "", baseShaSource: "unavailable", diffSource: "unavailable", scope: null };
  if (effectiveSha) {
    try {
      scopeInfo = inspectDeployChangeScopeImpl({ rootDir, targetSha: effectiveSha, baseSha, execEnv });
    } catch {
      scopeInfo = { unknownScope: true, baseSha: "", baseShaSource: "unavailable", diffSource: "unavailable", scope: null };
    }
  }

  let localOAuthInfo = null;
  if (localOAuth) {
    localOAuthInfo = await inspectLocalOAuthAndTokenConflict({
      rootDir,
      execEnv,
      inspectLocalCloudflareOAuthImpl,
      resolveLocalCloudflareAccountIdImpl,
      verifyCloudflareApiTokenImpl,
    });
  }

  if (json) {
    const briefing = buildCrossLlmDeployBriefing({
      rootDir,
      originMainSha,
      originMainError,
      targetSha,
      gateInfo,
      ghEnv,
      scopeInfo,
      localOAuthInfo,
    });
    log(JSON.stringify(briefing, null, 2));
    return briefing;
  }

  log(localOAuth ? "ToonStudio 운영 배포 진단" : "ToonStudio GitHub Actions 배포 상태");
  log(`• 원격 origin/main 최신 SHA: ${originMainSha}`);
  if (targetSha && targetSha !== originMainSha) {
    log(`• 지정한 SHA 일치 여부: 불일치 ❌ (지정=${targetSha})`);
  }
  if (gateInfo) {
    log(
      `• 필수 CI 체크(${effectiveSha.slice(0, 12)}, ci.yml main push #${gateInfo.runId ?? "없음"} 시도 ${gateInfo.runAttempt ?? "없음"}, ${gateInfo.runStatus}): core=${gateInfo.gates.core}, verify=${gateInfo.gates.verify} (${gateInfo.allGreen ? "배포 가능 ✅" : "대기/실패 ⚠️"})`,
    );
  } else {
    log("• 필수 CI 체크: 조회 실패 (`gh auth login` 상태를 확인하세요)");
  }
  for (const line of formatDeployScopeLines({ ...scopeInfo, targetSha: effectiveSha })) {
    log(line);
  }
  if (!ghEnv.ghReady) {
    log("• GitHub CLI 인증: 미로그인 ⚠️ (`GH_TOKEN` 주입 또는 `gh auth login` 필요)");
  } else if (!ghEnv.environmentExists) {
    log(`• GitHub Environment(\`${GITHUB_DEPLOY_ENVIRONMENT}\`): 미생성 ⚠️ (로컬 PC에서 \`pnpm run deploy:auth:sync\` 1회 실행)`);
  } else {
    const webReady =
      ghEnv.configuredVariables.includes("CLOUDFLARE_ACCOUNT_ID")
      && ghEnv.configuredSecrets.includes("CLOUDFLARE_API_TOKEN");
    const onpodReady = ghEnv.configuredSecrets.includes("ONPOD_DEPLOY_TOKEN");
    log(
      `• 클라우드 정적 웹 배포 준비(Cloudflare): ${webReady ? "준비됨 ✅" : "CLOUDFLARE_API_TOKEN 등록 필요 ⚠️"}`,
    );
    log(`• 클라우드 Core API 배포 준비(onpod): ${onpodReady ? "준비됨 ✅" : "ONPOD_DEPLOY_TOKEN 등록 필요 ⚠️"}`);
    log(`• 등록된 Environment Variables: ${ghEnv.configuredVariables.join(", ") || "없음"}`);
    log(`• 등록된 Environment Secrets: ${ghEnv.configuredSecrets.join(", ") || "없음"}`);
  }
  if (localOAuth && localOAuthInfo) {
    const { workerStatus, r2Status, shellApiTokenPresent, shellApiTokenValid, accountIdConfigured } = localOAuthInfo;
    log(`• 로컬 Wrangler OAuth 조회 — Worker 버전 ${workerStatus ?? "미확인"}, R2 객체 ${r2Status ?? "미확인"}`);
    const localReady = workerStatus === 200 && r2Status === 200;
    if (localReady) {
      log("  로컬 웹·R2 배포 명령: pnpm run deploy:web -- --wrangler-oauth");
    } else {
      log("  로컬 CLOUDFLARE_ACCOUNT_ID와 Wrangler 로그인, 운영 Worker·R2 조회 권한을 확인하세요.");
    }
    if (shellApiTokenPresent && (shellApiTokenValid === false || localReady)) {
      const guidance = buildCloudflareTokenConflictGuidance({
        hasShellToken: true,
        useLocalOAuth: false,
        localOAuthReady: localReady,
        accountIdConfigured,
      });
      for (const line of guidance.lines) {
        log(`  ${line}`);
      }
    }
  }
  return null;
}
