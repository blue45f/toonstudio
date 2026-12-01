#!/usr/bin/env node
/**
 * ToonStudio 사람·다중 AI 공용 최소 환경변수·제로 콘피그 배포 시크릿 지도 및 드리프트 프리플라이트.
 *
 * 절대 보안 불변식(AGENTS.md §9):
 * - 실제 비밀값 원문은 stdout/stderr/JSON/오류 메시지 어디에도 절대 출력하지 않는다.
 * - HMAC-SHA256 12자리 지문(`fp:<12hex>`)과 상태(`present` | `missing` | `placeholder`)만 다룬다.
 * - 기본 실행은 완전 오프라인이며, `--check-github` 명시 시에만 `gh --json name`으로 이름 목록만 조회한다.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GITHUB_DEPLOY_ENVIRONMENT,
  GITHUB_REPO_SLUG,
  isPlaceholderCredentialValue,
  parseDotenvContent,
} from "./lib/deploy-auth-env.mjs";
import { buildSelfHealingExecPath } from "./lib/deploy-manifest-briefing.mjs";
import {
  ALLOWED_REISSUE_CONSOLE_HOSTS,
  NONSECRET_OUTPUT_LITERALS,
  REGISTRY_SCHEMA_VERSION,
  RETIRED_ENV_TOKEN_RE,
  SAFE_ENV_NAME_RE,
  SAFE_GITHUB_ENV_RE,
  SAFE_GITHUB_REPO_RE,
  computeSaltedFingerprint,
  containsHighEntropySecretToken,
  containsPlaintextSecretPattern,
  extractDsnPasswords,
  isValidReissueConsoleUrl,
  validateSecretLineageRegistry,
} from "./lib/deploy-secrets-policy.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const ROOT = resolve(dirname(MODULE_PATH), "..");

export const REGISTRY_PATH = "config/deployment/secret-lineage-registry.json";
export const DEPLOY_MANIFEST_PATH = "deploy/DEPLOY_MANIFEST.json";
export const ENVIRONMENT_CONTRACT_PATH = "config/deployment/environment-contract.json";
export const REPORT_SCHEMA_VERSION = "toonstudio.deploy-secrets-map-report.v1";

export {
  REGISTRY_SCHEMA_VERSION,
  computeSaltedFingerprint,
  containsHighEntropySecretToken,
  containsPlaintextSecretPattern,
  isValidReissueConsoleUrl,
  validateSecretLineageRegistry,
};

const MAX_CONFIG_FILE_BYTES = 1024 * 1024;
const REDACTED_SECURITY_FALLBACK_ERROR =
  "[deploy:secrets-map] 보안 가드: 오류 텍스트에 민감 패턴이 감지되어 상세 내용을 차단했습니다.";
const REPORT_GUARD_CONTEXT = new WeakMap();

const USAGE = [
  "사용법: node scripts/deploy-secrets-map.mjs [옵션]",
  "  --json              AI 공용 표준 JSON 브리핑 출력(비밀값 0바이트)",
  "  --check-contract    레지스트리·DEPLOY_MANIFEST·environment-contract 교차 무결성 게이트(실패 시 exit 2)",
  "  --check-github      GitHub `production-deploy` 시크릿·변수 이름 조회로 클라우드 준비율·드리프트 진단",
  "  --root <dir>        검사 기준 저장소 루트 디렉터리 지정",
  "  --env-file <path>   특정 로컬 env 파일 경로 지정(기본: .env.infrastructure.local, --root 내부 일반 파일만 허용)",
  "  --help, -h          도움말 출력",
].join("\n");

const createEmptyDict = () => Object.create(null);

function resolveContainedRealRoot(rootDir) {
  let stat;
  try {
    stat = lstatSync(rootDir);
  } catch {
    throw new Error("[deploy:secrets-map] 지정한 --root 디렉터리를 찾을 수 없습니다.");
  }
  if (!stat.isDirectory()) throw new Error("[deploy:secrets-map] --root 대상은 디렉터리여야 합니다.");
  return realpathSync(rootDir);
}

function readContainedFileNoFollow(realRoot, targetPath, label, { requireExists = true } = {}) {
  let lstat;
  try {
    lstat = lstatSync(targetPath);
  } catch (error) {
    if (!requireExists && error && typeof error === "object" && error.code === "ENOENT") {
      return { exists: false, content: "" };
    }
    throw new Error(`[deploy:secrets-map] ${label} 파일을 찾을 수 없습니다.`, { cause: error });
  }
  if (lstat.isSymbolicLink()) {
    throw new Error(`[deploy:secrets-map] 보안 가드: 심볼릭 링크(${label})는 읽을 수 없습니다.`);
  }
  if (!lstat.isFile()) {
    throw new Error(`[deploy:secrets-map] ${label} 대상이 일반 파일이 아닙니다.`);
  }
  const realFile = realpathSync(targetPath);
  const rel = relative(realRoot, realFile);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`[deploy:secrets-map] 보안 가드: ${label} 경로는 --root 디렉터리 내부여야 합니다.`);
  }

  const openFlags = constants.O_RDONLY | (typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0);
  let fd;
  try {
    fd = openSync(realFile, openFlags);
    const fdStat = fstatSync(fd);
    if (!fdStat.isFile()) throw new Error(`[deploy:secrets-map] ${label} 대상이 일반 파일이 아닙니다.`);
    if (fdStat.size > MAX_CONFIG_FILE_BYTES) {
      throw new Error(`[deploy:secrets-map] ${label} 파일 크기가 허용 상한(1 MiB)을 초과했습니다.`);
    }
    return { exists: true, content: readFileSync(fd, "utf8") };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("[deploy:secrets-map]")) throw error;
    throw new Error(`[deploy:secrets-map] ${label} 파일을 안전하게 열지 못했습니다.`, { cause: error });
  } finally {
    if (typeof fd === "number") closeSync(fd);
  }
}

function readJsonSafe(realRoot, relativePath, label) {
  let fileResult;
  try {
    fileResult = readContainedFileNoFollow(realRoot, resolve(realRoot, relativePath), label, { requireExists: true });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : `${label} 파일을 읽지 못했습니다.` };
  }
  try {
    return { ok: true, value: JSON.parse(fileResult.content) };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : "";
    const posMatch = /position\s+(\d+)/u.exec(rawMsg);
    const posSuffix = posMatch ? `(위치 ${posMatch[1]})` : "";
    return { ok: false, error: `${label} JSON 파싱 실패${posSuffix}` };
  }
}

export function parseCliArgs(argv) {
  const options = { help: false, json: false, checkContract: false, checkGithub: false, rootDir: ROOT, envFile: "" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--check-contract") options.checkContract = true;
    else if (arg === "--check-github") options.checkGithub = true;
    else if (arg === "--root" || arg.startsWith("--root=")) {
      const val = arg === "--root" ? argv[++i] : arg.slice("--root=".length).trim();
      if (!val || val.startsWith("--")) throw new Error("[deploy:secrets-map] --root 옵션에 디렉터리 경로가 필요합니다.");
      options.rootDir = resolve(val);
    } else if (arg === "--env-file" || arg.startsWith("--env-file=")) {
      const val = arg === "--env-file" ? argv[++i] : arg.slice("--env-file=".length).trim();
      if (!val || val.startsWith("--")) throw new Error("[deploy:secrets-map] --env-file 옵션에 파일 경로가 필요합니다.");
      options.envFile = val;
    } else {
      throw new Error("[deploy:secrets-map] 지원하지 않는 옵션입니다. `--help`로 허용 옵션을 확인하세요.");
    }
  }
  if (options.envFile.includes("\0") || options.rootDir.includes("\0")) {
    throw new Error("[deploy:secrets-map] 경로에 NUL 문자를 포함할 수 없습니다.");
  }
  return options;
}

function loadEnvMapForInspection(realRoot, explicitEnvFile) {
  const merged = createEmptyDict();
  const loadedFiles = [];
  const readOne = (targetPath, label, { override, requireExists }) => {
    const result = readContainedFileNoFollow(realRoot, targetPath, label, { requireExists });
    if (!result.exists) return false;
    let parsed;
    try {
      parsed = parseDotenvContent(result.content);
    } catch {
      throw new Error(`[deploy:secrets-map] ${label} 파싱에 실패했습니다(원문 미출력).`);
    }
    for (const key of Object.keys(parsed)) {
      if (override || merged[key] === undefined) merged[key] = parsed[key];
    }
    loadedFiles.push(label);
    return true;
  };
  if (explicitEnvFile) {
    readOne(resolve(realRoot, explicitEnvFile), "--env-file", { override: true, requireExists: true });
    return { primaryEnvFileExists: true, loadedFiles, values: merged };
  }
  const primaryEnvFileExists = readOne(join(realRoot, ".env.infrastructure.local"), ".env.infrastructure.local", { override: true, requireExists: false });
  readOne(join(realRoot, ".env.production.local"), ".env.production.local", { override: false, requireExists: false });
  readOne(join(realRoot, ".env.local"), ".env.local", { override: false, requireExists: false });
  return { primaryEnvFileExists, loadedFiles, values: merged };
}

function evaluateLocalEntryStatus(entry, envValues, fingerprintSalt) {
  const sourceKeys = entry.localSourceKeys;

  if (entry.compositePrefix) {
    let presentCount = 0;
    let placeholderCount = 0;
    const parts = [];
    for (const key of sourceKeys) {
      const raw = envValues[key];
      if (typeof raw !== "string" || !raw.trim()) continue;
      if (isPlaceholderCredentialValue(raw)) {
        placeholderCount += 1;
        continue;
      }
      presentCount += 1;
      parts.push(`${key}:${computeSaltedFingerprint(raw, fingerprintSalt)}`);
    }
    for (const key of Object.keys(envValues).filter((k) => k.startsWith(entry.compositePrefix) && !sourceKeys.includes(k)).sort()) {
      const raw = envValues[key];
      if (typeof raw !== "string" || !raw.trim()) continue;
      if (isPlaceholderCredentialValue(raw)) {
        placeholderCount += 1;
        continue;
      }
      parts.push(`${key}:${computeSaltedFingerprint(raw, fingerprintSalt)}`);
    }
    if (placeholderCount > 0) {
      return { localStatus: "placeholder", fingerprint: null, matchedLocalKey: `${entry.compositePrefix}*` };
    }
    if (presentCount === sourceKeys.length) {
      return {
        localStatus: "present",
        fingerprint: computeSaltedFingerprint(parts.sort().join("\n"), fingerprintSalt),
        matchedLocalKey: `${entry.compositePrefix}* (${parts.length}개)`,
      };
    }
    return { localStatus: "missing", fingerprint: null, matchedLocalKey: null };
  }

  let sawPlaceholderKey = null;
  for (const key of sourceKeys) {
    const raw = envValues[key];
    if (typeof raw !== "string" || !raw.trim()) continue;
    if (isPlaceholderCredentialValue(raw)) {
      sawPlaceholderKey = sawPlaceholderKey ?? key;
      continue;
    }
    return { localStatus: "present", fingerprint: computeSaltedFingerprint(raw, fingerprintSalt), matchedLocalKey: key };
  }
  return sawPlaceholderKey
    ? { localStatus: "placeholder", fingerprint: null, matchedLocalKey: sawPlaceholderKey }
    : { localStatus: "missing", fingerprint: null, matchedLocalKey: null };
}

export function inspectGitHubDeployTargets({
  repoSlug = GITHUB_REPO_SLUG,
  environmentName = GITHUB_DEPLOY_ENVIRONMENT,
  execFileImpl = execFileSync,
  timeoutMs = 8000,
} = {}) {
  const makeStatus = (available, environmentExists, configuredSecrets, configuredVariables, reasonKo) => ({
    checked: true, available, environmentExists, configuredSecrets, configuredVariables, reasonKo,
  });
  if (typeof repoSlug !== "string" || !SAFE_GITHUB_REPO_RE.test(repoSlug) || repoSlug !== GITHUB_REPO_SLUG) {
    return makeStatus(false, false, [], [], "저장소 슬러그가 정본과 일치하지 않아 GitHub 조회를 차단했습니다.");
  }
  if (typeof environmentName !== "string" || !SAFE_GITHUB_ENV_RE.test(environmentName) || environmentName !== GITHUB_DEPLOY_ENVIRONMENT) {
    return makeStatus(false, false, [], [], "GitHub Environment 이름이 정본과 일치하지 않아 조회를 차단했습니다.");
  }

  const healed = buildSelfHealingExecPath();
  const baseOpts = { cwd: ROOT, env: { ...process.env, PATH: healed.path, ...(healed.home ? { HOME: healed.home } : {}) }, timeout: timeoutMs };

  try {
    execFileImpl("gh", ["auth", "status"], { ...baseOpts, stdio: "ignore" });
  } catch {
    return makeStatus(false, false, [], [], "gh CLI 미설치·미인증 또는 오프라인 상태여서 로컬 메타데이터 기준으로 폴백했습니다.");
  }

  try {
    execFileImpl("gh", ["api", `repos/${repoSlug}/environments/${encodeURIComponent(environmentName)}`], {
      ...baseOpts, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const errText = `${error?.stderr ?? ""} ${error?.message ?? ""}`;
    if (/\b404\b|not found/iu.test(errText)) {
      return makeStatus(true, false, [], [], `GitHub '${environmentName}' Environment가 아직 생성되지 않았습니다. \`pnpm run deploy:auth:sync\`로 초기화하세요.`);
    }
    return makeStatus(false, false, [], [], "GitHub Environment 조회 실패(권한·속도 제한·네트워크·시간 초과) — 미조회 상태로 안전 폴백했습니다.");
  }

  const readJsonNames = (subcmd) => {
    const out = execFileImpl(
      "gh",
      [subcmd, "list", "--repo", repoSlug, "--env", environmentName, "--json", "name", "--jq", ".[].name"],
      { ...baseOpts, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return String(out || "").split(/\r?\n/u).map((l) => l.trim()).filter((n) => SAFE_ENV_NAME_RE.test(n));
  };

  try {
    const configuredSecrets = readJsonNames("secret");
    const configuredVariables = readJsonNames("variable");
    return makeStatus(true, true, configuredSecrets, configuredVariables, `GitHub '${environmentName}' 이름 목록 조회 완료(비밀값·변수값 미조회).`);
  } catch {
    return makeStatus(false, true, [], [], "GitHub 시크릿·변수 이름 목록 조회에 실패해 미조회(unchecked) 상태로 폴백했습니다.");
  }
}

function detectRedundantEnvWarnings(envValues, derivedByEnv) {
  const warnings = [];
  for (const key of Object.keys(envValues).sort((a, b) => a.localeCompare(b, "en"))) {
    if (RETIRED_ENV_TOKEN_RE.test(key)) {
      warnings.push({ key, category: "retired-provider", severity: "warn", reasonKo: "퇴역 인프라(vercel·render·neon) 잔여 변수입니다. 제거를 권장합니다." });
    } else if (/^SUPABASE_/u.test(key)) {
      warnings.push({ key, category: "legacy-dormant", severity: "info", reasonKo: "미사용 레거시 예외(SUPABASE_OBJECT_STORAGE_ENABLED=false) 변수입니다." });
    } else if (derivedByEnv[key]) {
      warnings.push({ key, category: "derived-constant-duplicate", severity: "info", reasonKo: `자동 파생 상수(${derivedByEnv[key].derivedFrom})와 중복되므로 별도 env 감축 대상입니다.` });
    }
  }
  return warnings;
}

export function assertNoRawSecretsInOutput(outputText, envValues, derivedByEnv = null, publicRegistryText = null) {
  if (!outputText || !envValues) return;
  const derivedValueSet = new Set();
  if (derivedByEnv) {
    for (const entry of Object.values(derivedByEnv)) {
      if (typeof entry?.derivedValue === "string" && entry.derivedValue.trim()) {
        derivedValueSet.add(entry.derivedValue.trim());
      }
    }
  }
  for (const key of Object.keys(envValues)) {
    const raw = envValues[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (trimmed.length < 6 || isPlaceholderCredentialValue(trimmed)) continue;
    if (derivedByEnv?.[key]?.derivedValue === trimmed) continue;
    if (derivedValueSet.has(trimmed)) continue;
    if (NONSECRET_OUTPUT_LITERALS.has(trimmed)) continue;
    const dsnPasswords = extractDsnPasswords(trimmed);
    const isSafePublicLiteral =
      dsnPasswords.length === 0
      && !containsPlaintextSecretPattern(trimmed)
      && !containsHighEntropySecretToken(trimmed);
    const maybePublicConsoleHost = trimmed.replace(/^https?:\/\//iu, "").split(/[/?#]/u)[0]?.toLowerCase() ?? "";
    if (
      isSafePublicLiteral
      && (ALLOWED_REISSUE_CONSOLE_HOSTS.has(maybePublicConsoleHost)
        || (typeof publicRegistryText === "string" && publicRegistryText.includes(trimmed)))
    ) {
      continue;
    }

    const candidates = [trimmed, JSON.stringify(trimmed).slice(1, -1)];
    for (const pw of dsnPasswords) {
      candidates.push(pw, JSON.stringify(pw).slice(1, -1));
    }
    for (const needle of candidates) {
      if (needle.length >= 4 && outputText.includes(needle)) {
        throw new Error("[deploy:secrets-map] 보안 가드 위반: 출력 버퍼에 원문 비밀값이 감지되어 출력을 차단했습니다.");
      }
    }
  }
}

function sanitizeSafeErrorText(text, guardContext) {
  const raw = typeof text === "string" ? text : String(text ?? "");
  if (containsPlaintextSecretPattern(raw)) return REDACTED_SECURITY_FALLBACK_ERROR;
  try {
    assertNoRawSecretsInOutput(raw, guardContext?.envValues, guardContext?.derivedByEnv);
  } catch {
    return REDACTED_SECURITY_FALLBACK_ERROR;
  }
  return raw;
}

export function buildSecretsMapReport({
  rootDir = ROOT,
  envFile = "",
  checkGithub = false,
  execFileImpl = execFileSync,
  githubTimeoutMs = 8000,
  fingerprintSalt = "",
} = {}) {
  const realRoot = resolveContainedRealRoot(rootDir);
  const effectiveSalt = fingerprintSalt || createHash("sha256").update(`toonstudio-fp-salt-v1:${realRoot}`, "utf8").digest("hex");

  const registryLoaded = readJsonSafe(realRoot, REGISTRY_PATH, REGISTRY_PATH);
  if (!registryLoaded.ok) throw new Error(`[deploy:secrets-map] ${registryLoaded.error}`);
  const manifestLoaded = readJsonSafe(realRoot, DEPLOY_MANIFEST_PATH, DEPLOY_MANIFEST_PATH);
  const contractLoaded = readJsonSafe(realRoot, ENVIRONMENT_CONTRACT_PATH, ENVIRONMENT_CONTRACT_PATH);

  const check = validateSecretLineageRegistry({
    registry: registryLoaded.value,
    deployManifest: manifestLoaded.ok ? manifestLoaded.value : null,
    environmentContract: contractLoaded.ok ? contractLoaded.value : null,
  });
  if (!check.ok) {
    const safeMsg = sanitizeSafeErrorText(`[deploy:secrets-map] 시크릿 지도 계약 검증 실패:\n - ${check.errors.join("\n - ")}`, null);
    const err = new Error(safeMsg);
    err.exitCode = 2;
    err.fatalSecurityViolation = check.fatalSecurityViolation;
    err.validationErrors = check.fatalSecurityViolation ? [check.errors[0]] : check.errors;
    throw err;
  }

  const registry = registryLoaded.value;
  const manifest = manifestLoaded.value;
  const localEnv = loadEnvMapForInspection(realRoot, envFile);
  const envValues = localEnv.values;
  const mode = localEnv.primaryEnvFileExists ? "local-vault-linked" : "cloud-zero-env";

  const derivedByEnv = createEmptyDict();
  for (const item of registry.derivedConstantsNoEnvNeeded) derivedByEnv[item.envName] = item;

  const githubStatus = checkGithub
    ? inspectGitHubDeployTargets({
        repoSlug: manifest.repository,
        environmentName: manifest.workflow.environment,
        execFileImpl,
        timeoutMs: githubTimeoutMs,
      })
    : {
        checked: false, available: false, environmentExists: false, configuredSecrets: [], configuredVariables: [],
        reasonKo: "오프라인 기본 모드(GitHub 원격 점검은 `--check-github`로 실행).",
      };

  const ghSecrets = new Set(githubStatus.configuredSecrets);
  const ghVars = new Set(githubStatus.configuredVariables);
  const items = [];
  const itemByEnv = createEmptyDict();

  for (const entry of registry.entries) {
    const localEval = evaluateLocalEntryStatus(entry, envValues, effectiveSalt);
    let githubSyncStatus = "not-applicable";
    if (entry.syncedDestinations.includes("github-env:production-deploy")) {
      if (!githubStatus.checked || !githubStatus.available) githubSyncStatus = "unchecked";
      else if (!githubStatus.environmentExists) githubSyncStatus = "missing";
      else githubSyncStatus = (entry.githubKind === "variable" ? ghVars.has(entry.envName) : ghSecrets.has(entry.envName)) ? "synced" : "missing";
    }
    const row = {
      id: entry.id, envName: entry.envName, tier: entry.tier,
      canonicalVault: entry.canonicalVault, syncedDestinations: entry.syncedDestinations,
      neverUploadTo: entry.neverUploadTo, cloudDeployNeeded: entry.cloudDeployNeeded,
      maskedByPlatform: entry.maskedByPlatform, pairedWith: entry.pairedWith ?? null,
      rotationDays: entry.rotationDays ?? null, reissueConsoleUrl: entry.reissueConsoleUrl,
      oneLineSyncCommand: entry.oneLineSyncCommand, purposeKo: entry.purposeKo,
      localStatus: localEval.localStatus, fingerprint: localEval.fingerprint,
      matchedLocalKey: localEval.matchedLocalKey, githubSyncStatus,
    };
    items.push(row);
    itemByEnv[row.envName] = row;
  }

  const driftWarnings = [];
  const checkedPairs = new Set();
  for (const row of items) {
    if (row.pairedWith && itemByEnv[row.pairedWith]) {
      const pairKey = [row.envName, row.pairedWith].sort().join("|");
      if (!checkedPairs.has(pairKey)) {
        checkedPairs.add(pairKey);
        const mate = itemByEnv[row.pairedWith];
        if (row.localStatus === "present" && mate.localStatus === "present" && row.fingerprint !== mate.fingerprint) {
          driftWarnings.push({
            code: "pair-fingerprint-mismatch", severity: "error", envNames: [row.envName, mate.envName],
            messageKo: `${row.envName}(${row.fingerprint}) ↔ ${mate.envName}(${mate.fingerprint}) 짝 시크릿 지문 불일치 — 양쪽 값을 맞춰 동기화하세요.`,
            recommendedCommand: "pnpm run deploy:auth:sync",
          });
        }
      }
    }
    if (row.cloudDeployNeeded && row.githubSyncStatus === "missing") {
      driftWarnings.push({
        code: "github-secret-missing", severity: "warn", envNames: [row.envName],
        messageKo: `클라우드 필수 키 ${row.envName}가 GitHub production-deploy 환경에 없습니다.`,
        recommendedCommand: row.oneLineSyncCommand,
      });
    }
    if (row.cloudDeployNeeded && mode === "local-vault-linked" && row.localStatus !== "present") {
      driftWarnings.push({
        code: row.localStatus === "placeholder" ? "local-placeholder" : "local-missing",
        severity: "warn", envNames: [row.envName],
        messageKo: `로컬 저장소에서 클라우드 필수 키 ${row.envName} 상태가 '${row.localStatus}'입니다.`,
        recommendedCommand: row.oneLineSyncCommand,
      });
    }
  }
  if (
    itemByEnv.ONPOD_TOKEN?.localStatus === "present"
    && itemByEnv.ONPOD_DEPLOY_TOKEN?.localStatus === "present"
    && itemByEnv.ONPOD_TOKEN.fingerprint === itemByEnv.ONPOD_DEPLOY_TOKEN.fingerprint
  ) {
    driftWarnings.push({
      code: "scoped-token-equals-owner-token", severity: "error", envNames: ["ONPOD_DEPLOY_TOKEN", "ONPOD_TOKEN"],
      messageKo: "ONPOD_DEPLOY_TOKEN 지문이 전권 ONPOD_TOKEN과 동일합니다. 앱 전용 키로 분리 발급하세요.",
      recommendedCommand: "pnpm run deploy:auth -- --provision-onpod-key",
    });
  }

  const redundantEnvWarnings = detectRedundantEnvWarnings(envValues, derivedByEnv);
  const requiredCloudItems = items.filter((item) => item.cloudDeployNeeded);
  const localCloudReadyCount = requiredCloudItems.filter((item) => item.localStatus === "present").length;
  const githubCloudReadyCount = requiredCloudItems.filter((item) => item.githubSyncStatus === "synced").length;
  const cloudReadinessPercent = githubStatus.checked && githubStatus.available
    ? Math.round((githubCloudReadyCount / Math.max(1, requiredCloudItems.length)) * 100)
    : mode === "local-vault-linked"
      ? Math.round((localCloudReadyCount / Math.max(1, requiredCloudItems.length)) * 100)
      : null;

  let nextExactAction = registry.aiQuickLookup.cloudCommand;
  const urgent = driftWarnings.find((w) => w.severity === "error") ?? driftWarnings.find((w) => w.severity === "warn");
  if (urgent) nextExactAction = urgent.recommendedCommand;
  else if (mode === "cloud-zero-env" && (!githubStatus.checked || !githubStatus.available)) {
    nextExactAction = "node scripts/deploy-secrets-map.mjs --check-github";
  }

  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    registrySchemaVersion: registry.schemaVersion,
    updatedAt: registry.updatedAt,
    zeroPlaintextGuarantee: true,
    mode,
    envFileExists: localEnv.primaryEnvFileExists,
    loadedEnvFiles: localEnv.loadedFiles,
    summary: {
      totalTrackedKeys: items.length,
      requiredCloudDeployCount: requiredCloudItems.length,
      localCloudReadyCount,
      githubCloudReadyCount: githubStatus.checked && githubStatus.available ? githubCloudReadyCount : null,
      cloudReadinessPercent,
      derivedConstantsEliminatedCount: registry.derivedConstantsNoEnvNeeded.length,
      maskedByPlatformCount: items.filter((item) => item.maskedByPlatform).length,
      driftWarningCount: driftWarnings.length,
      redundantEnvWarningCount: redundantEnvWarnings.length,
    },
    github: githubStatus,
    nextExactAction,
    aiQuickLookup: registry.aiQuickLookup,
    driftWarnings,
    redundantEnvWarnings,
    derivedConstantsNoEnvNeeded: registry.derivedConstantsNoEnvNeeded,
    entries: items,
  };
  REPORT_GUARD_CONTEXT.set(report, { envValues, derivedByEnv, publicRegistryText: JSON.stringify(registry) });
  return report;
}

function serializePublicReport(report) {
  const guardContext = REPORT_GUARD_CONTEXT.get(report);
  const text = `${JSON.stringify(report, null, 2)}\n`;
  assertNoRawSecretsInOutput(text, guardContext?.envValues, guardContext?.derivedByEnv, guardContext?.publicRegistryText);
  if (containsPlaintextSecretPattern(text)) throw new Error(REDACTED_SECURITY_FALLBACK_ERROR);
  return text;
}

export function formatHumanSecretsMap(report) {
  const lines = [
    "══ ToonStudio 최소 환경변수 · 시크릿 지도 (비밀값 원문 0바이트) ══",
    `모드: ${report.mode === "local-vault-linked" ? `로컬 저장소 연동 (${report.loadedEnvFiles.join(", ")})` : "클라우드 제로-ENV 모드 (로컬 .env 없음 · GitHub production-deploy 기준)"}`,
    `요약: 필수 클라우드 배포 ${report.summary.requiredCloudDeployCount}종 · 준비율 ${report.summary.cloudReadinessPercent === null ? "미조회(--check-github 권장)" : `${report.summary.cloudReadinessPercent}%`} · 자동 파생 env 감축 ${report.summary.derivedConstantsEliminatedCount}개 · 마스킹 주의 ${report.summary.maskedByPlatformCount}종`,
    `다음 1줄 명령: ${report.nextExactAction}`,
    "",
  ];
  const tiers = [
    ["required-cloud-deploy", "1. 클라우드 배포 최소 필수 키 (GitHub production-deploy)"],
    ["required-api-runtime", "2. Core API · Worker 런타임 필수 키"],
    ["optional-oauth", "3. 선택 소셜 로그인 · 공개 연동 키"],
    ["optional-local-ai-3d", "4. 선택 로컬 AI · 3D 도구 키 (CI 업로드 금지)"],
  ];
  for (const [tierId, title] of tiers) {
    const group = report.entries.filter((e) => e.tier === tierId);
    if (group.length === 0) continue;
    lines.push(`[${title}]`);
    for (const item of group) {
      const fpText = item.fingerprint ? `${item.localStatus}(${item.fingerprint})` : item.localStatus;
      const ghText = item.githubSyncStatus === "not-applicable" ? "CI미동기화" : `GH:${item.githubSyncStatus}`;
      const maskText = item.maskedByPlatform ? "마스킹주의" : "재조회가능";
      const neverText = item.neverUploadTo.includes("github-actions") ? " · GH업로드금지" : "";
      lines.push(`  - ${item.envName} | ${fpText} | ${ghText} | 원본:${item.canonicalVault} | ${maskText}${neverText}`);
      lines.push(`    용도: ${item.purposeKo} | 재발급: ${item.reissueConsoleUrl} | 1줄 복구: ${item.oneLineSyncCommand}`);
    }
    lines.push("");
  }
  lines.push(`[5. env 불필요 자동 파생 상수 (${report.derivedConstantsNoEnvNeeded.length}개 — 새 env 생성 금지)]`);
  for (const c of report.derivedConstantsNoEnvNeeded.slice(0, 8)) lines.push(`  - ${c.envName} = ${c.derivedValue} (${c.derivedFrom})`);
  if (report.derivedConstantsNoEnvNeeded.length > 8) lines.push(`  ... 외 ${report.derivedConstantsNoEnvNeeded.length - 8}개 (--json에서 전체 확인)`);
  if (report.driftWarnings.length > 0) {
    lines.push("", `[드리프트·보안 경보 ${report.driftWarnings.length}건]`);
    for (const w of report.driftWarnings) lines.push(`  ! [${w.severity.toUpperCase()}] ${w.messageKo} -> ${w.recommendedCommand}`);
  }
  if (report.redundantEnvWarnings.length > 0) {
    lines.push("", `[불필요·퇴역 env 감축 진단 ${report.redundantEnvWarnings.length}건]`);
    for (const w of report.redundantEnvWarnings) lines.push(`  * ${w.key} (${w.category}): ${w.reasonKo}`);
  }
  const text = `${lines.join("\n")}\n`;
  const guardContext = REPORT_GUARD_CONTEXT.get(report);
  assertNoRawSecretsInOutput(text, guardContext?.envValues, guardContext?.derivedByEnv, guardContext?.publicRegistryText);
  if (containsPlaintextSecretPattern(text)) throw new Error(REDACTED_SECURITY_FALLBACK_ERROR);
  return text;
}

export function runCli(
  argv = process.argv.slice(2),
  { stdout = (s) => process.stdout.write(s), stderr = (s) => process.stderr.write(s), execFileImpl = execFileSync } = {},
) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    stderr(`${sanitizeSafeErrorText(error instanceof Error ? error.message : String(error), null)}\n`);
    return 2;
  }
  if (options.help) {
    stdout(`${USAGE}\n`);
    return 0;
  }
  let guardContext = null;
  try {
    const report = buildSecretsMapReport({ rootDir: options.rootDir, envFile: options.envFile, checkGithub: options.checkGithub, execFileImpl });
    guardContext = REPORT_GUARD_CONTEXT.get(report) ?? null;
    if (options.checkContract) {
      stdout(
        options.json
          ? `${JSON.stringify({ ok: true, schemaVersion: report.registrySchemaVersion, trackedKeys: report.summary.totalTrackedKeys, requiredCloudDeployCount: report.summary.requiredCloudDeployCount, derivedConstantsEliminatedCount: report.summary.derivedConstantsEliminatedCount, zeroPlaintextGuarantee: true }, null, 2)}\n`
          : `[deploy:secrets-map] 계약 검증 통과 — 추적 키 ${report.summary.totalTrackedKeys}종 · 클라우드 최소 필수 ${report.summary.requiredCloudDeployCount}종 · 자동 파생 감축 ${report.summary.derivedConstantsEliminatedCount}종 (평문 비밀값 0바이트)\n`,
      );
      return 0;
    }
    stdout(options.json ? serializePublicReport(report) : formatHumanSecretsMap(report));
    return 0;
  } catch (error) {
    stderr(`${sanitizeSafeErrorText(error instanceof Error ? error.message : String(error), guardContext)}\n`);
    return error && typeof error === "object" && "exitCode" in error && Number.isInteger(error.exitCode) ? error.exitCode : 2;
  }
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === MODULE_PATH;
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) process.exitCode = runCli();
