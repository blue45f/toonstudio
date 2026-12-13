import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildCliCreditCascadeReport,
  buildGoogleAiProPerksReport,
  formatCliCreditCascadeReport,
  parseDotEnvKeyKinds,
  readLocalInfraEnvKeyKinds,
} from "./commands/ai-credits.mjs";
import { runCli } from "./index.mjs";

const tempDirs = [];

function createTempDir(prefix = "toonstudio-ai-credits-kinds-") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

const MOCK_CPU_GPU = () => ({
  detected: false,
  source: "mock",
  vendor: "cpu",
  name: "CPU",
  vramMb: null,
  gpuCores: null,
  unifiedMemoryGb: null,
  gpus: [],
});

async function execCli(argv, options = {}) {
  let stdout = "";
  let stderr = "";
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("ai-credits --local-env key-kind classification and Google Drive OAuth/crypto contract", () => {
  it("classifies .env key kinds into safe enum tokens only and never retains raw secret material", () => {
    const sentinels = {
      orgKey: ["sk-ant-usr", "local-org-sentinel-1101"].join("-"),
      tcliKey: ["tcli", "localclientsentinel1102"].join("_"),
      shortState: "too-short-state-1103",
      validToken: "sentinel-token-encryption-key-at-least-32-bytes-1104",
      unrelated: "sentinel-unrelated-secret-1105",
    };

    const raw = [
      `ANTHROPIC_API_KEY="${sentinels.orgKey}" # org key`,
      `export TRIPO_API_KEY='${sentinels.tcliKey}'`,
      `ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET=${sentinels.shortState}`,
      `PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY=${sentinels.validToken}`,
      `UNRELATED_SECRET=${sentinels.unrelated}`,
      "__proto__=blocked",
    ].join("\n");

    const kinds = parseDotEnvKeyKinds(raw);
    const serialized = JSON.stringify(kinds);

    expect(kinds).toEqual({
      ANTHROPIC_API_KEY: "anthropic-org-user",
      TRIPO_API_KEY: "client-id-tcli",
      ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET: "bytes-lt-32",
      PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: "bytes-ge-32",
    });
    for (const secret of Object.values(sentinels)) {
      expect(serialized).not.toContain(secret);
    }

    const dir = createTempDir();
    const tskKey = ["tsk", "localsecretsentinel1106"].join("_");
    writeFileSync(
      join(dir, ".env.infrastructure.local"),
      `ANTHROPIC_API_KEY=standard-sentinel-1107\nTRIPO_API_KEY=${tskKey}\n`,
      "utf8",
    );
    const fromDisk = readLocalInfraEnvKeyKinds(dir);
    expect(fromDisk).toEqual({
      ANTHROPIC_API_KEY: "anthropic-standard",
      TRIPO_API_KEY: "secret-key-tsk",
    });
    expect(JSON.stringify(fromDisk)).not.toContain(tskKey);
    expect(JSON.stringify(fromDisk)).not.toContain("standard-sentinel-1107");
  });

  it("flags sk-ant-usr-* loaded from --local-env without ANTHROPIC_WORKSPACE_ID and fails closed when key kinds are absent", async () => {
    const dir = createTempDir();
    const orgSecret = ["sk-ant-usr", "local-env-org-sentinel-2201"].join("-");
    writeFileSync(join(dir, ".env.infrastructure.local"), `ANTHROPIC_API_KEY=${orgSecret}\n`, "utf8");

    const res = await execCli(["ai-credits", "--offline", "--local-env", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: MOCK_CPU_GPU,
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).not.toContain(orgSecret);

    const payload = JSON.parse(res.stdout);
    expect(payload.tiers.tier1.keys.ANTHROPIC_API_KEY).toBe("<SET>");
    expect(payload.tiers.tier1.ready).toBe(false);
    expect(payload.tiers.tier1.status).toBe("needs-workspace-header");
    expect(payload.tiers.tier1.anthropicWorkspaceHeader).toMatchObject({
      orgUserScopedKeyDetected: true,
      keyKind: "anthropic-org-user",
      workspaceIdStatus: "<MISSING>",
      required: true,
      ready: false,
    });
    expect(payload.tiers.tier2.cascadeOrder[1]).toMatchObject({
      id: "anthropic-claude",
      configured: true,
      ready: false,
      workspaceHeaderReady: false,
    });

    // Adding ANTHROPIC_WORKSPACE_ID in .env.infrastructure.local unblocks readiness
    const wsSecret = "sentinel-workspace-id-2202";
    writeFileSync(
      join(dir, ".env.infrastructure.local"),
      `ANTHROPIC_API_KEY=${orgSecret}\nANTHROPIC_WORKSPACE_ID=${wsSecret}\n`,
      "utf8",
    );
    const okRes = await execCli(["ai-credits", "--offline", "--local-env", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: MOCK_CPU_GPU,
    });
    expect(okRes.exitCode).toBe(0);
    expect(okRes.stdout).not.toContain(orgSecret);
    expect(okRes.stdout).not.toContain(wsSecret);
    const okPayload = JSON.parse(okRes.stdout);
    expect(okPayload.tiers.tier1.ready).toBe(true);
    expect(okPayload.tiers.tier1.anthropicWorkspaceHeader.ready).toBe(true);

    // Direct programmatic call with localEnvPresence only (missing localEnvKeyKinds) fails closed
    const unverified = buildCliCreditCascadeReport({
      env: {},
      localEnvPresence: { ANTHROPIC_API_KEY: true },
      offline: true,
    });
    expect(unverified.tiers.tier1.anthropicWorkspaceHeader.keyKind).toBe("unverified");
    expect(unverified.tiers.tier1.anthropicWorkspaceHeader.ready).toBe(false);
    expect(unverified.tiers.tier1.ready).toBe(false);
  });

  it("flags TRIPO_API_KEY=tcli_* loaded from --local-env and fails closed when key kinds are absent", async () => {
    const dir = createTempDir();
    const tcliSecret = ["tcli", "localenvclientid2203"].join("_");
    writeFileSync(join(dir, ".env.infrastructure.local"), `TRIPO_API_KEY=${tcliSecret}\n`, "utf8");

    const res = await execCli(["ai-credits", "--offline", "--local-env", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: MOCK_CPU_GPU,
    });
    expect(res.exitCode).toBe(0);
    expect(res.stdout).not.toContain(tcliSecret);

    const payload = JSON.parse(res.stdout);
    expect(payload.tiers.tier2.workflows.tripoStudio).toMatchObject({
      status: "<SET>",
      ready: false,
      openApiWallet: {
        status: "<SET>",
        keyFormat: "client-id-tcli",
        clientIdDetected: true,
      },
    });
    expect(payload.tiers.tier2.workflows.tripoStudio.noteKo).toContain("tcli_*");
    expect(payload.tiers.tier2.workflows.tripoStudio.noteKo).toContain("tsk_*");

    // Switching to tsk_* in .env.infrastructure.local marks OpenAPI wallet ready
    const tskSecret = ["tsk", "localenvsecretkey2204"].join("_");
    writeFileSync(join(dir, ".env.infrastructure.local"), `TRIPO_API_KEY=${tskSecret}\n`, "utf8");
    const readyRes = await execCli(["ai-credits", "--offline", "--local-env", "--json"], {
      cwd: dir,
      env: {},
      cliProber: () => ({}),
      gpuDetector: MOCK_CPU_GPU,
    });
    expect(readyRes.exitCode).toBe(0);
    expect(readyRes.stdout).not.toContain(tskSecret);
    const readyPayload = JSON.parse(readyRes.stdout);
    expect(readyPayload.tiers.tier2.workflows.tripoStudio).toMatchObject({
      status: "<SET>",
      ready: true,
      openApiWallet: {
        status: "<SET>",
        keyFormat: "secret-key-tsk",
        clientIdDetected: false,
      },
    });

    // Direct programmatic call without localEnvKeyKinds fails closed
    const unverified = buildCliCreditCascadeReport({
      env: {},
      localEnvPresence: { TRIPO_API_KEY: true },
      offline: true,
    });
    expect(unverified.tiers.tier2.workflows.tripoStudio.ready).toBe(false);
    expect(unverified.tiers.tier2.workflows.tripoStudio.openApiWallet.keyFormat).toBe("unverified");
  });

  it("matches personalCloudProviderConfig('google-drive') OAuth and >=32-byte secret requirements and rejects legacy flag", () => {
    // 1. Legacy nonexistent ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED flag alone must stay unconfigured
    const legacyOnly = buildGoogleAiProPerksReport({
      env: { ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED: "true" },
      localEnvPresence: { ONPOD_API_ENV_PERSONAL_CLOUD_GOOGLE_DRIVE_ENABLED: true },
    });
    expect(legacyOnly.googleDriveBackup).toMatchObject({
      configured: false,
      ready: false,
      status: "<MISSING>",
      missing: ["client-id", "client-secret", "state-secret", "token-encryption-key"],
      reason: "missing-client-id+client-secret+state-secret+token-encryption-key",
    });

    // 2. Partial config with short <32-byte primary state secret must NOT fall through to valid AUTH_STATE_SECRET
    const shortPrimaryState = buildGoogleAiProPerksReport({
      env: {
        GOOGLE_OAUTH_CLIENT_ID: "sentinel-oauth-cid-3301",
        GOOGLE_OAUTH_CLIENT_SECRET: "sentinel-oauth-csec-3302",
        PERSONAL_CLOUD_OAUTH_STATE_SECRET: "short-state-secret",
        AUTH_STATE_SECRET: "sentinel-fallback-auth-state-secret-32-bytes-3303",
        PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: "sentinel-token-encryption-key-32-bytes-3304",
      },
    });
    expect(shortPrimaryState.googleDriveBackup).toMatchObject({
      configured: false,
      ready: false,
      status: "<MISSING>",
      missing: ["state-secret"],
      reason: "missing-state-secret",
    });

    // 3. Fallback Google OAuth client + AUTH_STATE_SECRET (>=32B) + token encryption key (>=32B) succeeds
    const validFallback = buildGoogleAiProPerksReport({
      env: {
        GOOGLE_OAUTH_CLIENT_ID: "sentinel-oauth-cid-3305",
        GOOGLE_OAUTH_CLIENT_SECRET: "sentinel-oauth-csec-3306",
        AUTH_STATE_SECRET: "sentinel-fallback-auth-state-secret-32-bytes-3307",
        PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: "sentinel-token-encryption-key-32-bytes-3308",
      },
    });
    expect(validFallback.googleDriveBackup).toMatchObject({
      configured: true,
      ready: true,
      status: "<SET>",
      missing: [],
      reason: null,
      requirements: {
        clientId: "<SET>",
        clientSecret: "<SET>",
        stateSecret: "<SET>",
        tokenEncryptionKey: "<SET>",
      },
    });
    const serialized = JSON.stringify(validFallback);
    expect(serialized).not.toContain("sentinel-oauth-cid-3305");
    expect(serialized).not.toContain("sentinel-fallback-auth-state-secret-32-bytes-3307");

    // 4. Local presence without length classification fails closed for 32-byte secrets
    const unverifiedLocal = buildGoogleAiProPerksReport({
      env: {},
      localEnvPresence: {
        GOOGLE_DRIVE_OAUTH_CLIENT_ID: true,
        GOOGLE_DRIVE_OAUTH_CLIENT_SECRET: true,
        PERSONAL_CLOUD_OAUTH_STATE_SECRET: true,
        PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY: true,
      },
    });
    expect(unverifiedLocal.googleDriveBackup).toMatchObject({
      configured: false,
      ready: false,
      missing: ["state-secret", "token-encryption-key"],
      reason: "missing-state-secret+token-encryption-key",
    });

    // 5. Formatted human report displays OAuth/32B status and missing reason cleanly
    const fullReport = buildCliCreditCascadeReport({ env: {}, offline: true });
    const formatted = formatCliCreditCascadeReport(fullReport);
    expect(formatted).toContain("Google Drive 개인 클라우드 백업 (OAuth · 32B 키): <MISSING>");
    expect(formatted).toContain("missing-client-id+client-secret+state-secret+token-encryption-key");
  });
});
