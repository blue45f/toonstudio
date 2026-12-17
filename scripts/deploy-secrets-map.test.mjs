import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ALLOWED_REISSUE_CONSOLE_HOSTS,
  DESTINATION_RE,
  MANDATORY_NEVER_UPLOAD_GITHUB,
  NEVER_UPLOAD_RULE_RE,
  PLAINTEXT_SECRET_PATTERNS,
  computeSaltedFingerprint,
  containsForbiddenOnpodCommand,
  containsHighEntropySecretToken,
  findRetiredOrForbiddenIssue,
} from "./lib/deploy-secrets-policy.mjs";
import {
  DEPLOY_MANIFEST_PATH,
  ENVIRONMENT_CONTRACT_PATH,
  REGISTRY_PATH,
  ROOT,
  assertNoRawSecretsInOutput,
  buildSecretsMapReport,
  containsPlaintextSecretPattern,
  formatHumanSecretsMap,
  inspectGitHubDeployTargets,
  isValidReissueConsoleUrl,
  runCli,
  validateSecretLineageRegistry,
} from "./deploy-secrets-map.mjs";

const { describe, test } = process.env.VITEST ? await import("vitest") : await import("node:test");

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

const tok = (parts) => parts.join("");

function makeSampleSecrets() {
  const cfToken = tok(["cf", "at_", "SyntheticFixtureTokenValue0123456789ABCDEFGH"]);
  const onpodOwner = tok(["op_", "u_", "OwnerRootFixtureSecret9876543210XYZ"]);
  const onpodScoped = tok(["op_", "k_", "ScopedAppOnlyFixture11223344556677"]);
  const edgeOrigin = tok(["edge_origin_shared_32b_", "alpha0123456789abcdef"]);
  const sessionSec = tok(["session_hmac_secret_32b_", "beta0123456789abcdef"]);
  const stateSec = tok(["oauth_state_secret_32b_", "gamma0123456789abcdef"]);
  const rtTicket = tok(["realtime_ticket_sec_32b_", "delta0123456789abcdef"]);
  const rtControl = tok(["realtime_ctrl_sec_32b_", "epsilon0123456789abcd"]);
  const d1Token = tok(["analytics_d1_token_32b_", "zeta0123456789abcdef"]);
  const dbPass = tok(["UltraSecret", "DbPass998877"]);
  const dbDsn = `postgresql://${["fixture_user", dbPass].join(":")}@toonstudio-db.db.onpod.local:5432/toonstudio`;
  const meshyKey = tok(["msy", "_", "SyntheticMeshyFixtureKey9988776655"]);
  const anthropicKey = tok(["sk-", "ant-", "api03-SyntheticAnthropicFixtureKey123456"]);

  return {
    cfToken, onpodOwner, onpodScoped, edgeOrigin, sessionSec, stateSec,
    rtTicket, rtControl, d1Token, dbPass, dbDsn, meshyKey, anthropicKey,
    allRawSecrets: [
      cfToken, onpodOwner, onpodScoped, edgeOrigin, sessionSec,
      stateSec, rtTicket, rtControl, d1Token, dbPass, dbDsn, meshyKey, anthropicKey,
    ],
  };
}

function writeFixtureEnv(dir, extraLines = [], fileName = ".env.infrastructure.local") {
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
    `CORE_ORIGIN_SECRET=${s.edgeOrigin}   `,
    `REALTIME_TICKET_SECRET=${s.rtTicket}`,
    `REALTIME_CONTROL_SECRET=${s.rtControl}`,
    `ANALYTICS_RPC_TOKEN=${s.d1Token}`,
    `MESHY_API_KEY=${s.meshyKey}`,
    `ANTHROPIC_API_KEY=${s.anthropicKey}`,
    ...extraLines,
  ];
  const envPath = join(dir, fileName);
  writeFileSync(envPath, `${lines.join("\n")}\n`, { mode: 0o600 });
  return { envPath, fileName, secrets: s };
}

describe("deploy-secrets-map 하드닝 보안·계약·격리 검증", () => {
  test("실제 저장소의 정본 레지스트리가 교차 계약 검증과 --check-contract를 통과한다", () => {
    const registry = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const deployManifest = JSON.parse(readFileSync(join(ROOT, DEPLOY_MANIFEST_PATH), "utf8"));
    const environmentContract = JSON.parse(readFileSync(join(ROOT, ENVIRONMENT_CONTRACT_PATH), "utf8"));

    const result = validateSecretLineageRegistry({ registry, deployManifest, environmentContract });
    assert.equal(result.ok, true, `계약 오류: ${result.errors.join("; ")}`);
    assert.equal(result.fatalSecurityViolation, false);

    let out = "";
    let err = "";
    const code = runCli(["--check-contract", "--root", ROOT], { stdout: (s) => { out += s; }, stderr: (s) => { err += s; } });
    assert.equal(code, 0);
    assert.equal(err, "");
    assert.match(out, /계약 검증 통과/u);
  });

  test("임시 .env 실행 시 stdout/JSON 원문 비밀값 0바이트 및 HMAC 12자리 지문·공백 정규화가 동작한다", () => {
    withTempWorkspace((dir) => {
      const { fileName, secrets } = writeFixtureEnv(dir);

      let jsonOut = "";
      let humanOut = "";
      assert.equal(runCli(["--root", dir, "--env-file", fileName, "--json"], { stdout: (s) => { jsonOut += s; }, stderr: () => {} }), 0);
      assert.equal(runCli(["--root", dir, "--env-file", fileName], { stdout: (s) => { humanOut += s; }, stderr: () => {} }), 0);

      for (const rawSecret of secrets.allRawSecrets) {
        assert.equal(jsonOut.includes(rawSecret), false, "JSON 출력에 원문 비밀값 누출");
        assert.equal(humanOut.includes(rawSecret), false, "사람용 표 출력에 원문 비밀값 누출");
      }

      const parsed = JSON.parse(jsonOut);
      assert.equal(parsed.mode, "local-vault-linked");
      assert.equal(parsed.summary.cloudReadinessPercent, 100);
      assert.equal(parsed.driftWarnings.length, 0);

      // P2-22: 12자리 HMAC 지문 & 공백 정규화(CORE_ORIGIN_SECRET의 뒤 공백이 짝 불일치를 일으키지 않음)
      const cfEntry = parsed.entries.find((e) => e.envName === "CLOUDFLARE_API_TOKEN");
      assert.match(cfEntry.fingerprint, /^fp:[0-9a-f]{12}$/u);
      const originWorker = parsed.entries.find((e) => e.envName === "CORE_ORIGIN_SECRET");
      const originApi = parsed.entries.find((e) => e.envName === "CLOUDFLARE_EDGE_ORIGIN_SECRET");
      assert.equal(originWorker.fingerprint, originApi.fingerprint);
      assert.equal(computeSaltedFingerprint("  abc123  ", "salt-1"), computeSaltedFingerprint("abc123", "salt-1"));
    });
  });

  test("P0-2·P0-3: 레지스트리 평문 혼입 즉시 정적 차단 및 파손 JSON 스니펫 미노출", () => {
    withTempWorkspace((dir) => {
      const poisonedSecret = tok(["ghp", "_", "NeverEchoInStderrOrJson998877"]);
      const poisoned = JSON.parse(readFileSync(join(dir, REGISTRY_PATH), "utf8"));
      // envName에 직접 시크릿을 넣어도 stderr/validationErrors에 단 1글자도 에코되지 않아야 함
      poisoned.entries[0].envName = poisonedSecret;
      writeFileSync(join(dir, REGISTRY_PATH), JSON.stringify(poisoned, null, 2));

      let errOut = "";
      assert.equal(runCli(["--check-contract", "--root", dir], { stdout: () => {}, stderr: (s) => { errOut += s; } }), 2);
      assert.match(errOut, /치명적 보안 위반/u);
      assert.equal(errOut.includes(poisonedSecret), false, "stderr에 평문 시크릿이 에코됨");

      // P0-3: 파손된 JSON 안에 비밀값이 있어도 JSON.parse SyntaxError 스니펫을 절대 전달하지 않음
      const brokenSecret = tok(["sk-", "ant-", "BrokenJsonSnippetLeak998877"]);
      writeFileSync(join(dir, REGISTRY_PATH), `{"broken": "${brokenSecret}",,,}`);
      let parseErr = "";
      assert.equal(runCli(["--check-contract", "--root", dir], { stdout: () => {}, stderr: (s) => { parseErr += s; } }), 2);
      assert.match(parseErr, /JSON 파싱 실패/u);
      assert.equal(parseErr.includes(brokenSecret), false, "JSON.parse 스니펫이 stderr에 누출됨");
    });
  });

  test("P1-4·P1-5·P1-6·P1-13: localSourceKeys 우회, githubKind 위반, 공백·대소문자 우회, URL 호스트 위반을 차단한다", () => {
    const base = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const manifest = JSON.parse(readFileSync(join(ROOT, DEPLOY_MANIFEST_PATH), "utf8"));
    const contract = JSON.parse(readFileSync(join(ROOT, ENVIRONMENT_CONTRACT_PATH), "utf8"));

    // P1-4: localSourceKeys로 ONPOD_TOKEN 별칭 우회
    const aliasAttack = structuredClone(base);
    aliasAttack.entries.push({
      id: "x-deploy-alias",
      envName: "X_DEPLOY_ALIAS",
      tier: "required-cloud-deploy",
      githubKind: "secret",
      localSourceKeys: ["ONPOD_TOKEN"],
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy"],
      neverUploadTo: ["git"],
      cloudDeployNeeded: true,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "별칭 우회 시도",
    });
    const aliasRes = validateSecretLineageRegistry({ registry: aliasAttack, deployManifest: manifest, environmentContract: contract });
    assert.equal(aliasRes.ok, false);
    assert.ok(aliasRes.errors.some((m) => m.includes("최소권한 격리 위반")));

    // P1-5: 마스킹 키를 githubKind: "variable"로 지정 차단
    const badVar = structuredClone(base);
    badVar.entries.find((e) => e.envName === "CLOUDFLARE_API_TOKEN").githubKind = "variable";
    const varRes = validateSecretLineageRegistry({ registry: badVar, deployManifest: manifest, environmentContract: contract });
    assert.equal(varRes.ok, false);
    assert.ok(varRes.errors.some((m) => m.includes("githubKind='variable'")));

    // P1-6: 선행 공백·대소문자 destination / neverUploadTo 우회 차단
    const badFormat = structuredClone(base);
    badFormat.entries[0].syncedDestinations = [" github-env:production-deploy"];
    badFormat.entries[0].neverUploadTo = ["GitHub-Actions"];
    const fmtRes = validateSecretLineageRegistry({ registry: badFormat, deployManifest: manifest, environmentContract: contract });
    assert.equal(fmtRes.ok, false);
    assert.ok(fmtRes.errors.some((m) => m.includes("허용 대상 패턴")));
    assert.ok(fmtRes.errors.some((m) => m.includes("허용 금지 규칙 패턴")));

    // P1-13: 비허용 호스트 / javascript: URL 차단
    assert.equal(isValidReissueConsoleUrl("https://dash.cloudflare.com/profile/api-tokens"), true);
    assert.equal(isValidReissueConsoleUrl("https://evil.example.com/phish"), false);
    assert.equal(isValidReissueConsoleUrl("javascript:alert(1)"), false);
    assert.equal(isValidReissueConsoleUrl(tok(["https://", "user", ":", "pass", "@dash.cloudflare.com/"])), false);
  });

  test("P1-7·P1-8: 확장 시크릿 패턴, 고엔트로피 탐지, JSON 이스케이프·DSN 비밀번호 출력 가드를 검증한다", () => {
    const samples = [
      tok(["live_sk", "_", "TossLiveSecretKey99887766"]),
      tok(["test_sk", "_", "TossTestSecretKey11223344"]),
      tok(["live_gsk", "_", "TossGlobalSecretKey123456"]),
      tok(["github_pat", "_", "11AAAAAA0123456789ABCDEF"]),
      tok(["AKIA", "0123456789ABCDEF"]),
      tok(["xoxb", "-1234567890-abcdefghijkl"]),
      tok(["redis://", ":", "RedisPass", "998877", "@cache.internal:6379/0"]),
      tok(["KEY_", "ghp_", "UnderscoreBoundaryToken9988"]),
    ];
    for (const s of samples) {
      assert.equal(containsPlaintextSecretPattern(s), true, `미탐지 패턴: len=${s.length}`);
    }
    assert.equal(containsHighEntropySecretToken(`설명 ${tok(["0123456789abcdef", "fedcba9876543210"])}`), true);
    assert.equal(containsHighEntropySecretToken("STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET 설명"), false);

    // P1-8: JSON-escaped 값, 6자 시크릿, DSN 비밀번호, derivedValue 불일치 키 모두 차단
    const escapedSecret = tok(['sec"quote\\', "998877"]);
    const jsonEscaped = JSON.stringify({ note: escapedSecret });
    assert.throws(() => assertNoRawSecretsInOutput(jsonEscaped, { CUSTOM_KEY: escapedSecret }, null), /보안 가드 위반/u);
    assert.throws(() => assertNoRawSecretsInOutput("short=ab12cd", { SHORT_KEY: "ab12cd" }, null), /보안 가드 위반/u);
    const dsnSecret = tok(["DbPw", "Leak77"]);
    assert.throws(
      () => assertNoRawSecretsInOutput(`err=${dsnSecret}`, { DB: tok(["redis://", "user", ":", dsnSecret, "@h:6379"]) }, null),
      /보안 가드 위반/u,
    );
    const derivedOverride = tok(["real_secret_", "in_derived_name"]);
    assert.throws(
      () =>
        assertNoRawSecretsInOutput(`x=${derivedOverride}`, { CORE_API_ORIGIN: derivedOverride }, {
          CORE_API_ORIGIN: { derivedValue: "https://toonstudio-api.onpod.ai" },
        }),
      /보안 가드 위반/u,
    );
  });

  test("P1-9: --env-file 경로 탈출, 심볼릭 링크, 미존재 명시 파일, 1MiB 초과 파일을 차단한다", () => {
    withTempWorkspace((dir) => {
      const outside = mkdtempSync(join(tmpdir(), "toonstudio-outside-"));
      try {
        const outsideFile = join(outside, "leak.env");
        writeFileSync(outsideFile, "CLOUDFLARE_ACCOUNT_ID=cdead3a32be7e086fef1e1dac7c590fd\n");

        // 1. ../ 탈출 및 외부 절대 경로 차단
        let err1 = "";
        assert.equal(runCli(["--root", dir, "--env-file", outsideFile], { stdout: () => {}, stderr: (s) => { err1 += s; } }), 2);
        assert.match(err1, /내부여야 합니다/u);

        // 2. 심볼릭 링크 --env-file 차단
        const symEnv = join(dir, ".env.symlink");
        symlinkSync(outsideFile, symEnv);
        let err2 = "";
        assert.equal(runCli(["--root", dir, "--env-file", ".env.symlink"], { stdout: () => {}, stderr: (s) => { err2 += s; } }), 2);
        assert.match(err2, /심볼릭 링크/u);

        // 3. 명시적 --env-file 미존재 시 조용한 폴백 금지(hard error exit 2)
        let err3 = "";
        assert.equal(runCli(["--root", dir, "--env-file", ".env.typo"], { stdout: () => {}, stderr: (s) => { err3 += s; } }), 2);
        assert.match(err3, /찾을 수 없습니다/u);

        // 4. 1 MiB 초과 파일 차단
        writeFileSync(join(dir, ".env.huge"), "A=".padEnd(1024 * 1024 + 32, "x"));
        let err4 = "";
        assert.equal(runCli(["--root", dir, "--env-file", ".env.huge"], { stdout: () => {}, stderr: (s) => { err4 += s; } }), 2);
        assert.match(err4, /허용 상한/u);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    });
  });

  test("P1-10·P1-11: --check-github는 --json name만 조회하고 404와 403/목록 실패를 정확히 구분한다", () => {
    const calls = [];
    const online = (_bin, args, opts) => {
      calls.push({ args, cwd: opts.cwd });
      if (args[0] === "auth") return "";
      if (args[0] === "api") return "{}";
      if (args[0] === "secret") return "CLOUDFLARE_API_TOKEN\nONPOD_DEPLOY_TOKEN\nCORE_ORIGIN_SECRET\n";
      if (args[0] === "variable") return "CLOUDFLARE_ACCOUNT_ID\n";
      return "";
    };
    const res = inspectGitHubDeployTargets({ execFileImpl: online });
    assert.equal(res.available, true);
    assert.equal(res.environmentExists, true);
    assert.deepEqual(res.configuredVariables, ["CLOUDFLARE_ACCOUNT_ID"]);
    const varCall = calls.find((c) => c.args[0] === "variable");
    assert.ok(varCall.args.includes("--json") && varCall.args.includes("name"));
    assert.equal(varCall.cwd, ROOT);

    // 404 -> environmentExists: false, available: true
    const notFound = inspectGitHubDeployTargets({
      execFileImpl: (_bin, args) => {
        if (args[0] === "api") throw Object.assign(new Error("HTTP 404"), { stderr: "HTTP 404 Not Found" });
        return "";
      },
    });
    assert.equal(notFound.available, true);
    assert.equal(notFound.environmentExists, false);

    // 403 -> available: false (unchecked 폴백, 미생성으로 오보고 금지)
    const forbidden = inspectGitHubDeployTargets({
      execFileImpl: (_bin, args) => {
        if (args[0] === "api") throw Object.assign(new Error("HTTP 403"), { stderr: "HTTP 403 Forbidden" });
        return "";
      },
    });
    assert.equal(forbidden.available, false);

    // secret list 실패 -> available: false (unchecked 폴백)
    const listFail = inspectGitHubDeployTargets({
      execFileImpl: (_bin, args) => {
        if (args[0] === "secret") throw new Error("timeout");
        return "";
      },
    });
    assert.equal(listFail.available, false);
  });

  test("P2-19·P2-20·P2-21: 우회 토큰화 퇴역/금지 명령, fail-open 경계, 복합 추가 키 placeholder를 검증한다", () => {
    assert.ok(findRetiredOrForbiddenIssue("MY_VERCEL_TOKEN"));
    assert.ok(findRetiredOrForbiddenIssue("VITE_VERCEL_URL"));
    assert.ok(findRetiredOrForbiddenIssue("NEXT_PUBLIC_NEON_URL"));
    assert.equal(findRetiredOrForbiddenIssue("3D render pipeline for studio"), null);
    assert.equal(containsForbiddenOnpodCommand("onpod   app   deploy   toonstudio-api   --attach-db"), true);
    assert.equal(containsForbiddenOnpodCommand("onpod app update toonstudio-api --image ghcr.io/x:sha"), false);

    const base = JSON.parse(readFileSync(join(ROOT, REGISTRY_PATH), "utf8"));
    const manifest = JSON.parse(readFileSync(join(ROOT, DEPLOY_MANIFEST_PATH), "utf8"));

    // P2-20: 잘못된 날짜·rotationDays·비대칭 pairedWith·빈 activeInfra 거부
    const badMeta = structuredClone(base);
    badMeta.updatedAt = "2026-02-30";
    badMeta.entries[0].rotationDays = -5;
    badMeta.entries.find((e) => e.envName === "CORE_ORIGIN_SECRET").pairedWith = "ONPOD_TOKEN";
    const badRes = validateSecretLineageRegistry({ registry: badMeta, deployManifest: { ...manifest, activeInfra: {} }, environmentContract: { pairs: [] } });
    assert.equal(badRes.ok, false);
    assert.ok(badRes.errors.some((m) => m.includes("유효한 달력 날짜")));
    assert.ok(badRes.errors.some((m) => m.includes("rotationDays")));
    assert.ok(badRes.errors.some((m) => m.includes("대칭 불일치")));
    assert.ok(badRes.errors.some((m) => m.includes("필수 필드 누락")));
    assert.ok(badRes.errors.some((m) => m.includes("pairs 배열")));

    // P2-21: ONPOD_API_ENV_* 추가 키에 placeholder가 있으면 번들 상태는 placeholder
    withTempWorkspace((dir) => {
      const { fileName } = writeFixtureEnv(dir, ["ONPOD_API_ENV_EXTRA_FLAG=<your-placeholder>"]);
      const report = buildSecretsMapReport({ rootDir: dir, envFile: fileName });
      const bundle = report.entries.find((e) => e.envName === "ONPOD_API_ENV_JSON");
      assert.equal(bundle.localStatus, "placeholder");
      assert.equal(bundle.fingerprint, null);
    });
  });

  test("심링크 직접 실행 및 CLI↔UI 정책·패턴·호스트 화이트리스트 100% 정합성을 검증한다", () => {
    withTempWorkspace((dir) => {
      const linkPath = join(dir, "deploy-secrets-map-link.mjs");
      symlinkSync(join(ROOT, "scripts", "deploy-secrets-map.mjs"), linkPath);
      const stdout = execFileSync(process.execPath, [linkPath, "--check-contract", "--root", ROOT], { encoding: "utf8" });
      assert.match(stdout, /계약 검증 통과/u);
    });

    const modelSrc = readFileSync(
      join(ROOT, "apps/web/src/domains/creator/studio-deploy-secret-map-board/deploy-secret-map-model.ts"),
      "utf8",
    );
    const uiSrc = readFileSync(
      join(ROOT, "apps/web/src/domains/creator/studio-deploy-secret-map-board/StudioDeploySecretMapBoard.tsx"),
      "utf8",
    );

    for (const pattern of PLAINTEXT_SECRET_PATTERNS) {
      assert.ok(modelSrc.includes(pattern.source), `UI 모델에 CLI 시크릿 패턴 누락: ${pattern.source}`);
    }
    for (const host of ALLOWED_REISSUE_CONSOLE_HOSTS) {
      assert.ok(modelSrc.includes(`"${host}"`), `UI 모델에 허용 호스트 누락: ${host}`);
    }
    for (const key of MANDATORY_NEVER_UPLOAD_GITHUB) {
      assert.ok(modelSrc.includes(`"${key}"`), `UI 모델에 필수 격리 키 누락: ${key}`);
    }
    assert.ok(modelSrc.includes(DESTINATION_RE.source));
    assert.ok(modelSrc.includes(NEVER_UPLOAD_RULE_RE.source));

    assert.equal(/\bSparkles\b/u.test(uiSrc), false);
    assert.equal(uiSrc.includes("transition-all"), false);
    assert.equal(/\b(?:localStorage|sessionStorage)\b/u.test(uiSrc), false);
    assert.equal(/#[0-9a-fA-F]{3,8}\b/u.test(uiSrc), false);
    const rootReport = buildSecretsMapReport({ rootDir: ROOT });
    assert.equal("_guardContext" in rootReport, false);
    const rootHuman = formatHumanSecretsMap(rootReport);
    assert.equal(rootHuman.includes("ToonStudio 최소 환경변수 · 시크릿 지도"), true);
    assert.equal(
      rootHuman.includes(rootReport.mode === "local-vault-linked" ? "로컬 저장소 연동" : "클라우드 제로-ENV 모드"),
      true,
    );
    withTempWorkspace((dir) => {
      const zeroEnvReport = buildSecretsMapReport({ rootDir: dir });
      assert.equal(formatHumanSecretsMap(zeroEnvReport).includes("클라우드 제로-ENV 모드"), true);
    });
  });
});
