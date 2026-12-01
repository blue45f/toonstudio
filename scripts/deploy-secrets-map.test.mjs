import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { secretFingerprint } from "./lib/deploy-auth-env.mjs";
import {
  DEPLOY_MANIFEST_PATH,
  ENVIRONMENT_CONTRACT_PATH,
  REGISTRY_PATH,
  ROOT,
  assertNoRawSecretsInOutput,
  buildSecretsMapReport,
  containsPlaintextSecretPattern,
  formatHumanSecretsMap,
  runCli,
  validateSecretLineageRegistry,
} from "./deploy-secrets-map.mjs";

function withTempWorkspace(fn) {
  const dir = mkdtempSync(join(tmpdir(), "toonstudio-secrets-map-"));
  try {
    mkdirSync(join(dir, "config", "deployment"), { recursive: true });
    mkdirSync(join(dir, "deploy"), { recursive: true });
    cpSync(join(ROOT, REGISTRY_PATH), join(dir, REGISTRY_PATH));
    cpSync(join(ROOT, DEPLOY_MANIFEST_PATH), join(dir, DEPLOY_MANIFEST_PATH));
    cpSync(join(ROOT, ENVIRONMENT_CONTRACT_PATH), join(dir, ENVIRONMENT_CONTRACT_PATH));
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeSyntheticSecret(parts) {
  return parts.join("");
}

function makeSampleSecrets() {
  const cfToken = makeSyntheticSecret(["cf", "at_", "SyntheticFixtureTokenValue0123456789ABCDEFGH"]);
  const onpodOwner = makeSyntheticSecret(["op_", "u_", "OwnerRootFixtureSecret9876543210XYZ"]);
  const onpodScoped = makeSyntheticSecret(["op_", "k_", "ScopedAppOnlyFixture11223344556677"]);
  const edgeOrigin = makeSyntheticSecret(["edge_origin_shared_32b_", "alpha0123456789abcdef"]);
  const sessionSec = makeSyntheticSecret(["session_hmac_secret_32b_", "beta0123456789abcdef"]);
  const stateSec = makeSyntheticSecret(["oauth_state_secret_32b_", "gamma0123456789abcdef"]);
  const rtTicket = makeSyntheticSecret(["realtime_ticket_sec_32b_", "delta0123456789abcdef"]);
  const rtControl = makeSyntheticSecret(["realtime_ctrl_sec_32b_", "epsilon0123456789abcd"]);
  const d1Token = makeSyntheticSecret(["analytics_d1_token_32b_", "zeta0123456789abcdef"]);
  const dbDsn = `postgresql://${["fixture_user", "UltraSecretDbPass998877"].join(":")}@toonstudio-db.db.onpod.local:5432/toonstudio`;
  const meshyKey = makeSyntheticSecret(["msy", "_", "SyntheticMeshyFixtureKey9988776655"]);
  const anthropicKey = makeSyntheticSecret(["sk-", "ant-", "api03-SyntheticAnthropicFixtureKey123456"]);

  return {
    cfToken,
    onpodOwner,
    onpodScoped,
    edgeOrigin,
    sessionSec,
    stateSec,
    rtTicket,
    rtControl,
    d1Token,
    dbDsn,
    meshyKey,
    anthropicKey,
    allRawSecrets: [
      cfToken, onpodOwner, onpodScoped, edgeOrigin, sessionSec,
      stateSec, rtTicket, rtControl, d1Token, dbDsn, meshyKey, anthropicKey,
    ],
  };
}

function writeFixtureEnv(dir, extraLines = []) {
  const s = makeSampleSecrets();
  const lines = [
    "CLOUDFLARE_ACCOUNT_ID=cdead3a32be7e086fef1e1dac7c590fd",
    `CLOUDFLARE_API_TOKEN=${s.cfToken}`,
    `ONPOD_TOKEN=${s.onpodOwner}`,
    `ONPOD_DEPLOY_TOKEN=${s.onpodScoped}`,
    `ONPOD_DATABASE_URL=${s.dbDsn}`,
    `ONPOD_API_ENV_AUTH_SESSION_SECRET=${s.sessionSec}`,
    `ONPOD_API_ENV_AUTH_STATE_SECRET=${s.stateSec}`,
    `ONPOD_API_ENV_CLOUDFLARE_EDGE_ORIGIN_SECRET=${s.edgeOrigin}`,
    `ONPOD_API_ENV_STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET=${s.rtTicket}`,
    `ONPOD_API_ENV_STUDIO_REALTIME_CLOUDFLARE_CONTROL_SECRET=${s.rtControl}`,
    `ONPOD_API_ENV_TRAFFIC_ANALYTICS_D1_RPC_TOKEN=${s.d1Token}`,
    `CORE_ORIGIN_SECRET=${s.edgeOrigin}`,
    `REALTIME_TICKET_SECRET=${s.rtTicket}`,
    `REALTIME_CONTROL_SECRET=${s.rtControl}`,
    `ANALYTICS_RPC_TOKEN=${s.d1Token}`,
    `MESHY_API_KEY=${s.meshyKey}`,
    `ANTHROPIC_API_KEY=${s.anthropicKey}`,
    ...extraLines,
  ];
  const envPath = join(dir, ".env.infrastructure.local");
  writeFileSync(envPath, `${lines.join("\n")}\n`, { mode: 0o600 });
  return { envPath, secrets: s };
}

describe("deploy-secrets-map 정본 계약 및 보안 검증", () => {
  test("실제 저장소의 secret-lineage-registry.json이 교차 계약 검증과 --check-contract를 통과한다", () => {
    const registry = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const deployManifest = JSON.parse(readFileSync(join(ROOT, DEPLOY_MANIFEST_PATH), "utf8"));
    const environmentContract = JSON.parse(readFileSync(join(ROOT, ENVIRONMENT_CONTRACT_PATH), "utf8"));

    const result = validateSecretLineageRegistry({ registry, deployManifest, environmentContract });
    assert.equal(result.ok, true, `계약 오류: ${result.errors.join("; ")}`);
    assert.equal(result.fatalSecurityViolation, false);

    let out = "";
    let err = "";
    const code = runCli(["--check-contract", "--root", ROOT], {
      stdout: (s) => { out += s; },
      stderr: (s) => { err += s; },
    });
    assert.equal(code, 0);
    assert.equal(err, "");
    assert.match(out, /계약 검증 통과/u);
    assert.match(out, /평문 비밀값 0바이트/u);
  });

  test("임시 .env 픽스처 실행 시 stdout 표와 --json 출력에 비밀값 원문이 단 1글자도 누출되지 않는다", () => {
    withTempWorkspace((dir) => {
      const { envPath, secrets } = writeFixtureEnv(dir);

      let jsonOut = "";
      const jsonCode = runCli(["--root", dir, "--env-file", envPath, "--json"], {
        stdout: (s) => { jsonOut += s; },
        stderr: () => {},
      });
      assert.equal(jsonCode, 0);

      let humanOut = "";
      const humanCode = runCli(["--root", dir, "--env-file", envPath], {
        stdout: (s) => { humanOut += s; },
        stderr: () => {},
      });
      assert.equal(humanCode, 0);

      for (const rawSecret of secrets.allRawSecrets) {
        assert.equal(jsonOut.includes(rawSecret), false, "JSON 출력에 원문 비밀값이 누출됨");
        assert.equal(humanOut.includes(rawSecret), false, "사람용 표 출력에 원문 비밀값이 누출됨");
      }

      const parsed = JSON.parse(jsonOut);
      assert.equal(parsed.zeroPlaintextGuarantee, true);
      assert.equal(parsed.mode, "local-vault-linked");
      assert.equal(parsed.summary.cloudReadinessPercent, 100);
      assert.equal(parsed.driftWarnings.length, 0);

      const cfEntry = parsed.entries.find((e) => e.envName === "CLOUDFLARE_API_TOKEN");
      assert.equal(cfEntry.localStatus, "present");
      assert.equal(cfEntry.fingerprint, `fp:${secretFingerprint(secrets.cfToken)}`);

      const onpodOwnerEntry = parsed.entries.find((e) => e.envName === "ONPOD_TOKEN");
      assert.deepEqual(onpodOwnerEntry.neverUploadTo.includes("github-actions"), true);
      assert.equal(onpodOwnerEntry.cloudDeployNeeded, false);

      const bundleEntry = parsed.entries.find((e) => e.envName === "ONPOD_API_ENV_JSON");
      assert.equal(bundleEntry.localStatus, "present");
      assert.match(bundleEntry.fingerprint, /^fp:[0-9a-f]{8}$/u);
    });
  });

  test("플레이스홀더, 퇴역 env(VERCEL_/RENDER_/NEON_), 매니페스트 중복 env, 짝 시크릿 드리프트를 정확히 탐지한다", () => {
    withTempWorkspace((dir) => {
      const sample = makeSampleSecrets();
      const mismatchedOrigin = makeSyntheticSecret(["different_origin_32bytes_", "00112233445566778899"]);
      const { envPath, secrets } = writeFixtureEnv(dir, [
        "GOOGLE_OAUTH_CLIENT_ID=<your-google-client-id>",
        "VERCEL_TOKEN=legacy_placeholder_value_for_warning",
        "RENDER_SERVICE_ID=srv-retired-0001",
        "NEON_DATABASE_URL=change-me",
        "SUPABASE_ANON_KEY=dormant-legacy",
        "CORE_API_ORIGIN=https://toonstudio-api.onpod.ai",
        "CLOUDFLARE_R2_BUCKET=toonspectrum-public-assets",
        `CORE_ORIGIN_SECRET=${mismatchedOrigin}`,
        `ONPOD_DEPLOY_TOKEN=${sample.onpodOwner}`,
      ]);

      const report = buildSecretsMapReport({ rootDir: dir, envFile: envPath });
      const googleEntry = report.entries.find((e) => e.envName === "GOOGLE_OAUTH_CLIENT_ID");
      assert.equal(googleEntry.localStatus, "placeholder");
      assert.equal(googleEntry.fingerprint, null);

      const redundantByKey = new Map(report.redundantEnvWarnings.map((w) => [w.key, w]));
      assert.equal(redundantByKey.get("VERCEL_TOKEN")?.category, "retired-provider");
      assert.equal(redundantByKey.get("RENDER_SERVICE_ID")?.category, "retired-provider");
      assert.equal(redundantByKey.get("NEON_DATABASE_URL")?.category, "retired-provider");
      assert.equal(redundantByKey.get("SUPABASE_ANON_KEY")?.category, "legacy-dormant");
      assert.equal(redundantByKey.get("CORE_API_ORIGIN")?.category, "derived-constant-duplicate");
      assert.equal(redundantByKey.get("CLOUDFLARE_R2_BUCKET")?.category, "derived-constant-duplicate");

      assert.ok(report.driftWarnings.some((w) => w.code === "pair-fingerprint-mismatch"));
      assert.ok(report.driftWarnings.some((w) => w.code === "scoped-token-equals-owner-token"));

      const text = formatHumanSecretsMap(report);
      assert.equal(text.includes(mismatchedOrigin), false);
      assert.equal(text.includes(secrets.onpodOwner), false);
    });
  });

  test("로컬 .env가 전혀 없는 클라우드 제로-ENV 모드에서 오류 없이 정상 동작한다", () => {
    withTempWorkspace((dir) => {
      let out = "";
      const code = runCli(["--root", dir, "--json"], {
        stdout: (s) => { out += s; },
        stderr: () => {},
      });
      assert.equal(code, 0);
      const parsed = JSON.parse(out);
      assert.equal(parsed.mode, "cloud-zero-env");
      assert.equal(parsed.envFileExists, false);
      assert.equal(parsed.summary.localCloudReadyCount, 0);
      assert.equal(parsed.nextExactAction, "node scripts/deploy-secrets-map.mjs --check-github");
    });
  });

  test("--check-github는 목 gh 응답으로 클라우드 준비율(%)과 드리프트를 계산하고 오프라인 시 폴백한다", () => {
    withTempWorkspace((dir) => {
      const mockOnline = (_bin, args) => {
        if (args[0] === "auth") return "";
        if (args[0] === "api") return "{}";
        if (args[0] === "secret") return "NAME\tUPDATED\nCLOUDFLARE_API_TOKEN\t2026-11-20\nONPOD_DEPLOY_TOKEN\t2026-11-20\nCORE_ORIGIN_SECRET\t2026-11-20\n";
        if (args[0] === "variable") return "NAME\tVALUE\nCLOUDFLARE_ACCOUNT_ID\tcdead\n";
        return "";
      };

      const onlineReport = buildSecretsMapReport({
        rootDir: dir,
        checkGithub: true,
        execFileImpl: mockOnline,
      });
      assert.equal(onlineReport.github.available, true);
      assert.equal(onlineReport.summary.githubCloudReadyCount, 4);
      assert.equal(onlineReport.summary.cloudReadinessPercent, 80);
      assert.ok(onlineReport.driftWarnings.some((w) => w.code === "github-secret-missing" && w.envNames.includes("ONPOD_API_ENV_JSON")));
      assert.equal(onlineReport.nextExactAction, "pnpm run deploy:auth:sync");

      const offlineReport = buildSecretsMapReport({
        rootDir: dir,
        checkGithub: true,
        execFileImpl: () => { throw new Error("gh not installed"); },
      });
      assert.equal(offlineReport.github.checked, true);
      assert.equal(offlineReport.github.available, false);
      assert.match(offlineReport.github.reasonKo, /폴백/u);
    });
  });

  test("fail-closed 계약 검증: neverUploadTo 위반, 중복 envName, 퇴역 인프라 언급, 평문 비밀값 혼입 시 exit 2로 차단한다", () => {
    const baseRegistry = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const manifest = JSON.parse(readFileSync(join(ROOT, DEPLOY_MANIFEST_PATH), "utf8"));
    const contract = JSON.parse(readFileSync(join(ROOT, ENVIRONMENT_CONTRACT_PATH), "utf8"));

    // 1. neverUploadTo 위반 (ONPOD_TOKEN을 github-env:production-deploy에 동기화 시도)
    const badNever = structuredClone(baseRegistry);
    const onpodToken = badNever.entries.find((e) => e.envName === "ONPOD_TOKEN");
    onpodToken.syncedDestinations.push("github-env:production-deploy");
    const neverRes = validateSecretLineageRegistry({ registry: badNever, deployManifest: manifest, environmentContract: contract });
    assert.equal(neverRes.ok, false);
    assert.ok(neverRes.errors.some((m) => m.includes("neverUploadTo 위반")));

    // 2. 중복 envName
    const dupEnv = structuredClone(baseRegistry);
    dupEnv.entries.push({ ...dupEnv.entries[0], id: "duplicate-id" });
    const dupRes = validateSecretLineageRegistry({ registry: dupEnv, deployManifest: manifest, environmentContract: contract });
    assert.equal(dupRes.ok, false);
    assert.ok(dupRes.errors.some((m) => m.includes("중복된 envName")));

    // 3. 퇴역 인프라/금지 명령 혼입
    const retiredRef = structuredClone(baseRegistry);
    retiredRef.entries[0].purposeKo = "임시 vercel 배포 + onpod app deploy --attach-db";
    const retiredRes = validateSecretLineageRegistry({ registry: retiredRef, deployManifest: manifest, environmentContract: contract });
    assert.equal(retiredRes.ok, false);
    assert.ok(retiredRes.errors.some((m) => m.includes("퇴역 인프라")));

    // 4. 평문 비밀값 패턴 혼입 -> CLI --check-contract exit 2 fail-closed
    withTempWorkspace((dir) => {
      const poisoned = structuredClone(baseRegistry);
      poisoned.entries[0].purposeKo = `잘못 혼입된 키 ${makeSyntheticSecret(["ghp", "_", "LeakTokenFixture1234567890"])}`;
      writeFileSync(join(dir, REGISTRY_PATH), JSON.stringify(poisoned, null, 2));

      let errOut = "";
      const code = runCli(["--check-contract", "--root", dir], {
        stdout: () => {},
        stderr: (s) => { errOut += s; },
      });
      assert.equal(code, 2);
      assert.match(errOut, /치명적 보안 위반/u);
    });

    assert.equal(containsPlaintextSecretPattern(makeSyntheticSecret(["msy", "_", "AbCdEfGhIjKlMnOp"])), true);
    assert.equal(containsPlaintextSecretPattern(makeSyntheticSecret(["eyJ", "hbGciOiJIUzI1NiJ9.", "eyJzdWIiOiIxMjM0NTY3ODkwIn0"])), true);
    assert.equal(containsPlaintextSecretPattern("fp:a1b2c3d4"), false);
  });

  test("assertNoRawSecretsInOutput 출력 가드와 심링크 직접 실행이 정상 동작한다", () => {
    const rawVal = makeSyntheticSecret(["ultra_secret_", "fixture_value_99999"]);
    assert.throws(
      () => assertNoRawSecretsInOutput(`leaked=${rawVal}`, { CUSTOM_SECRET: rawVal }, new Set()),
      /보안 가드 위반/u,
    );

    withTempWorkspace((dir) => {
      const linkPath = join(dir, "deploy-secrets-map-link.mjs");
      symlinkSync(join(ROOT, "scripts", "deploy-secrets-map.mjs"), linkPath);
      const stdout = execFileSync(process.execPath, [linkPath, "--check-contract", "--root", ROOT], {
        encoding: "utf8",
      });
      assert.match(stdout, /계약 검증 통과/u);
    });
  });

  test("프로토타입 키(__proto__, constructor) 오염과 디렉터리 --env-file 입력을 안전하게 방어한다", () => {
    withTempWorkspace((dir) => {
      const weirdEnv = join(dir, ".env.weird");
      writeFileSync(weirdEnv, "__proto__=polluted\nconstructor=polluted\nCLOUDFLARE_ACCOUNT_ID=cdead3a32be7e086fef1e1dac7c590fd\n");
      const report = buildSecretsMapReport({ rootDir: dir, envFile: weirdEnv });
      assert.equal(({}).polluted, undefined);
      assert.equal(report.mode, "local-vault-linked");

      let err = "";
      const dirCode = runCli(["--root", dir, "--env-file", dir], {
        stdout: () => {},
        stderr: (s) => { err += s; },
      });
      assert.equal(dirCode, 2);
      assert.match(err, /일반 파일이 아닙니다/u);
    });
  });

  test("UI 운영 보드 모델·컴포넌트가 정본 레지스트리의 클라우드 필수 키 5종과 디자인·보안 위생 규약을 유지한다", () => {
    const registry = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const modelSrc = readFileSync(
      join(ROOT, "apps/web/src/domains/creator/studio-deploy-secret-map-board/deploy-secret-map-model.ts"),
      "utf8",
    );
    const uiSrc = readFileSync(
      join(ROOT, "apps/web/src/domains/creator/studio-deploy-secret-map-board/StudioDeploySecretMapBoard.tsx"),
      "utf8",
    );

    const requiredCloudKeys = registry.entries
      .filter((entry) => entry.tier === "required-cloud-deploy")
      .map((entry) => entry.envName);
    for (const envName of requiredCloudKeys) {
      assert.ok(modelSrc.includes(envName), `UI 기본 스냅샷에 클라우드 필수 키 ${envName} 누락`);
    }

    assert.equal(/\bSparkles\b/u.test(uiSrc), false);
    assert.equal(uiSrc.includes("transition-all"), false);
    assert.equal(/\b(?:localStorage|sessionStorage)\b/u.test(uiSrc), false);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/u.test(uiSrc), false);
  });
});
