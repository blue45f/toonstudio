#!/usr/bin/env node
/**
 * ToonStudio 사람·다중 AI 공용 최소 환경변수·제로 콘피그 배포 시크릿 지도 및 드리프트 프리플라이트.
 *
 * 절대 보안 불변식(AGENTS.md §9):
 * - 실제 비밀값 원문은 stdout/stderr/JSON/오류 메시지 어디에도 절대 출력하지 않는다.
 * - 단방향 SHA-256 앞 8자리 지문(`fp:<8hex>`)과 상태(`present` | `missing` | `placeholder`)만 다룬다.
 * - 기본 실행은 완전 오프라인이며, `--check-github` 명시 시에만 `gh`로 이름 목록만 안전 조회한다.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  GITHUB_DEPLOY_ENVIRONMENT,
  GITHUB_REPO_SLUG,
  isPlaceholderCredentialValue,
  parseDotenvContent,
  secretFingerprint,
} from "./lib/deploy-auth-env.mjs";
import { buildSelfHealingExecPath } from "./lib/deploy-manifest-briefing.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const ROOT = resolve(dirname(MODULE_PATH), "..");

export const REGISTRY_PATH = "config/deployment/secret-lineage-registry.json";
export const DEPLOY_MANIFEST_PATH = "deploy/DEPLOY_MANIFEST.json";
export const ENVIRONMENT_CONTRACT_PATH = "config/deployment/environment-contract.json";
export const REGISTRY_SCHEMA_VERSION = "toonstudio.secret-lineage-registry.v1";
export const REPORT_SCHEMA_VERSION = "toonstudio.deploy-secrets-map-report.v1";

const VALID_TIERS = new Set(["required-cloud-deploy", "required-api-runtime", "optional-oauth", "optional-local-ai-3d"]);
const MANDATORY_NEVER_UPLOAD_GITHUB = new Set([
  "ONPOD_TOKEN", "DATABASE_URL", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY",
  "MESHY_API_KEY", "TRIPO_API_KEY", "DEEPGRAM_API_KEY", "TOSS_PAYMENTS_SECRET_KEY",
]);
const RETIRED_PROVIDER_WORD_RE = /\b(?:vercel|render|neon)\b/iu;
const RETIRED_DOMAIN_RE = /\b(?:vercel\.app|onrender\.com|neon\.tech)\b/iu;
const RETIRED_ENV_PREFIX_RE = /^(?:VERCEL_|RENDER_|NEON_)/u;
const FORBIDDEN_COMMANDS = Object.freeze(["onpod app deploy --attach-db", "onpod app rollback", "onpod app rm", "onpod db rm"]);
const PLAINTEXT_SECRET_PATTERNS = Object.freeze([
  /postgres(?:ql)?:\/\/[^:/@\s]+:[^@\s]+@/iu,
  /\b(?:op_u|op_k|opk)_[A-Za-z0-9_-]{8,}/u,
  /\b(?:gh[pousr])_[A-Za-z0-9]{8,}/u,
  /\b(?:sk-ant|sk-proj)-[A-Za-z0-9_-]{8,}/u,
  /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{12,}/u,
  /\bsk-[A-Za-z0-9_-]{16,}/u,
  /\bmsy_[A-Za-z0-9_-]{8,}/u,
  /\bcfat_[A-Za-z0-9_-]{16,}/u,
  /\bAIza[0-9A-Za-z_-]{16,}/u,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/iu,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
]);

const USAGE = [
  "사용법: node scripts/deploy-secrets-map.mjs [옵션]",
  "  --json              AI 공용 표준 JSON 브리핑 출력(비밀값 0바이트)",
  "  --check-contract    레지스트리·DEPLOY_MANIFEST·environment-contract 교차 무결성 게이트(실패 시 exit 2)",
  "  --check-github      GitHub `production-deploy` 시크릿·변수 이름 조회로 클라우드 준비율·드리프트 진단",
  "  --root <dir>        검사 기준 저장소 루트 디렉터리 지정",
  "  --env-file <path>   특정 로컬 env 파일 경로 지정(기본: .env.infrastructure.local)",
  "  --help, -h          도움말 출력",
].join("\n");

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const createEmptyDict = () => Object.create(null);

export function containsPlaintextSecretPattern(text) {
  return typeof text === "string" && text.length > 0 && PLAINTEXT_SECRET_PATTERNS.some((re) => re.test(text));
}

function destinationConflicts(destination, neverRule) {
  const dest = String(destination || "").toLowerCase();
  const rule = String(neverRule || "").toLowerCase();
  if (!dest || !rule) return false;
  if (dest === rule) return true;
  if (rule === "github-actions" && (dest.startsWith("github-env:") || dest.startsWith("github-actions"))) return true;
  if (rule === "git" && (dest === "git" || dest.startsWith("git:"))) return true;
  if (rule === "cloudflare-workers" && dest.startsWith("cloudflare-worker")) return true;
  return false;
}

function findRetiredOrForbiddenIssue(text) {
  if (typeof text !== "string" || !text) return null;
  if (RETIRED_DOMAIN_RE.test(text) || RETIRED_PROVIDER_WORD_RE.test(text)) {
    return "퇴역 인프라(vercel·render·neon) 참조 금지";
  }
  const lowered = text.toLowerCase();
  for (const cmd of FORBIDDEN_COMMANDS) {
    if (lowered.includes(cmd)) return `금지 명령('${cmd}') 포함`;
  }
  return null;
}

function readJsonSafe(filePath, label) {
  if (!existsSync(filePath)) return { ok: false, error: `${label} 파일이 없습니다(${filePath}).` };
  try {
    return { ok: true, value: JSON.parse(readFileSync(filePath, "utf8")) };
  } catch (error) {
    return { ok: false, error: `${label} JSON 파싱 실패: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function validateSecretLineageRegistry({ registry, deployManifest, environmentContract }) {
  const errors = [];
  let fatalSecurityViolation = false;

  if (!isPlainObject(registry)) {
    return { ok: false, errors: ["레지스트리 최상위 구조는 JSON 객체여야 합니다."], fatalSecurityViolation: false };
  }
  if (containsPlaintextSecretPattern(JSON.stringify(registry))) {
    fatalSecurityViolation = true;
    errors.push("치명적 보안 위반: 레지스트리 JSON 내부에 평문 시크릿·자격증명 패턴이 감지되었습니다.");
  }
  if (registry.schemaVersion !== REGISTRY_SCHEMA_VERSION) {
    errors.push(`schemaVersion은 '${REGISTRY_SCHEMA_VERSION}'이어야 합니다.`);
  }
  if (registry.zeroPlaintextGuarantee !== true) errors.push("zeroPlaintextGuarantee는 반드시 true여야 합니다.");
  if (typeof registry.updatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(registry.updatedAt)) {
    errors.push("updatedAt은 YYYY-MM-DD 형식이어야 합니다.");
  }

  const derivedByEnv = createEmptyDict();
  const derivedList = Array.isArray(registry.derivedConstantsNoEnvNeeded) ? registry.derivedConstantsNoEnvNeeded : [];
  if (derivedList.length === 0) {
    errors.push("derivedConstantsNoEnvNeeded는 1개 이상의 자동 파생 상수를 포함해야 합니다.");
  }
  for (const item of derivedList) {
    if (!isPlainObject(item)) {
      errors.push("derivedConstantsNoEnvNeeded 항목은 객체여야 합니다.");
      continue;
    }
    if (item.tier !== "derived-no-env-needed") errors.push(`자동 파생 상수 '${String(item.envName)}' tier 오류`);
    if (typeof item.envName !== "string" || !/^[A-Z][A-Z0-9_]*$/u.test(item.envName)) {
      errors.push(`유효하지 않은 자동 파생 envName: ${String(item.envName)}`);
      continue;
    }
    if (RETIRED_ENV_PREFIX_RE.test(item.envName)) errors.push(`퇴역 접두사 자동 파생 금지: ${item.envName}`);
    if (derivedByEnv[item.envName]) errors.push(`중복된 자동 파생 envName: ${item.envName}`);
    else derivedByEnv[item.envName] = item;
    const hit = findRetiredOrForbiddenIssue(
      `${item.id ?? ""} ${item.envName} ${item.derivedValue ?? ""} ${item.derivedFrom ?? ""} ${item.reasonKo ?? ""}`,
    );
    if (hit) errors.push(`자동 파생 항목 '${item.envName}' 규칙 위반: ${hit}`);
  }

  const seenIds = createEmptyDict();
  const entryByEnv = createEmptyDict();
  const entries = Array.isArray(registry.entries) ? registry.entries : [];
  if (entries.length === 0) errors.push("entries는 1개 이상의 시크릿 메타데이터 항목을 포함해야 합니다.");

  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      errors.push("entries 항목은 객체여야 합니다.");
      continue;
    }
    const label = String(entry.envName || entry.id || "<unknown>");
    if (typeof entry.id !== "string" || !entry.id.trim()) errors.push(`항목 '${label}'의 id가 비어 있습니다.`);
    else if (seenIds[entry.id]) errors.push(`중복된 항목 id: ${entry.id}`);
    else seenIds[entry.id] = true;

    if (typeof entry.envName !== "string" || !/^[A-Z][A-Z0-9_]*$/u.test(entry.envName)) {
      errors.push(`유효하지 않은 envName: ${label}`);
      continue;
    }
    if (entryByEnv[entry.envName]) errors.push(`중복된 envName: ${entry.envName}`);
    else entryByEnv[entry.envName] = entry;

    if (RETIRED_ENV_PREFIX_RE.test(entry.envName)) errors.push(`퇴역 공급자 키 등록 금지: ${entry.envName}`);
    if (!VALID_TIERS.has(entry.tier)) errors.push(`허용되지 않은 tier('${entry.envName}'): ${String(entry.tier)}`);
    for (const field of ["canonicalVault", "oneLineSyncCommand", "purposeKo"]) {
      if (typeof entry[field] !== "string" || !entry[field].trim()) errors.push(`'${entry.envName}'.${field} 누락`);
    }
    if (typeof entry.reissueConsoleUrl !== "string" || !entry.reissueConsoleUrl.startsWith("https://")) {
      errors.push(`'${entry.envName}'.reissueConsoleUrl은 https:// URL이어야 합니다.`);
    }
    for (const field of ["cloudDeployNeeded", "maskedByPlatform"]) {
      if (typeof entry[field] !== "boolean") errors.push(`'${entry.envName}'.${field}는 boolean이어야 합니다.`);
    }
    const destList = Array.isArray(entry.syncedDestinations) ? entry.syncedDestinations : null;
    const neverList = Array.isArray(entry.neverUploadTo) ? entry.neverUploadTo : null;
    if (!destList) errors.push(`'${entry.envName}'.syncedDestinations는 배열이어야 합니다.`);
    if (!neverList) errors.push(`'${entry.envName}'.neverUploadTo는 배열이어야 합니다.`);

    for (const dest of destList ?? []) {
      for (const blocked of neverList ?? []) {
        if (destinationConflicts(dest, blocked)) {
          errors.push(`neverUploadTo 위반('${entry.envName}'): '${dest}'가 금지 대상 '${blocked}'와 충돌합니다.`);
        }
      }
    }
    if (neverList?.includes("github-actions") && entry.cloudDeployNeeded === true) {
      errors.push(`neverUploadTo 위반('${entry.envName}'): github-actions 금지 키는 cloudDeployNeeded=false여야 합니다.`);
    }
    if (MANDATORY_NEVER_UPLOAD_GITHUB.has(entry.envName)) {
      if (!neverList?.includes("github-actions")) errors.push(`최소권한 격리 위반('${entry.envName}'): neverUploadTo에 'github-actions'가 필수입니다.`);
      if (entry.cloudDeployNeeded !== false) errors.push(`최소권한 격리 위반('${entry.envName}'): cloudDeployNeeded는 false여야 합니다.`);
    }
    const hit = findRetiredOrForbiddenIssue(
      [entry.id, entry.envName, entry.canonicalVault, ...(destList ?? []), entry.reissueConsoleUrl, entry.oneLineSyncCommand, entry.purposeKo].join(" "),
    );
    if (hit) errors.push(`항목 '${entry.envName}' 정책 위반: ${hit}`);
  }

  if (!isPlainObject(registry.aiQuickLookup) || !registry.aiQuickLookup.localCommand || !registry.aiQuickLookup.cloudCommand || !Array.isArray(registry.aiQuickLookup.neverDo) || registry.aiQuickLookup.neverDo.length === 0) {
    errors.push("aiQuickLookup(localCommand·cloudCommand·neverDo)이 필요합니다.");
  }

  if (isPlainObject(deployManifest) && isPlainObject(deployManifest.activeInfra)) {
    const a = deployManifest.activeInfra;
    const checks = [
      ["WEB_APP_BASE_URL", a["cloudflare-static"]?.url], ["APEX_WEB_URL", a["cloudflare-apex-redirect"]?.url],
      ["CORE_API_ORIGIN", a["onpod-seoul-api"]?.url], ["VITE_STUDIO_REALTIME_ORIGIN", a["cloudflare-realtime"]?.url],
      ["CLOUDFLARE_R2_BUCKET", a["cloudflare-static"]?.r2Bucket], ["CLOUDFLARE_STATIC_WORKER_NAME", a["cloudflare-static"]?.service],
      ["CORE_API_IMAGE_REPOSITORY", a["onpod-seoul-api"]?.imageRepository], ["ONPOD_APP_NAME", a["onpod-seoul-api"]?.app],
      ["ONPOD_REGION", a["onpod-seoul-api"]?.region], ["ONPOD_DB_SLUG", a["onpod-seoul-db"]?.database],
      ["DATABASE_RUNTIME_ROLE_MODE", a["onpod-seoul-db"]?.runtimeRoleMode],
    ];
    for (const [envName, expectedVal] of checks) {
      if (typeof expectedVal !== "string") continue;
      if (!derivedByEnv[envName]) errors.push(`DEPLOY_MANIFEST.json 교차 검증 실패: 자동 파생 상수 '${envName}' 누락`);
      else if (derivedByEnv[envName].derivedValue !== expectedVal) {
        errors.push(`DEPLOY_MANIFEST.json 교차 불일치('${envName}'): '${derivedByEnv[envName].derivedValue}' !== '${expectedVal}'`);
      }
    }
  } else errors.push("deploy/DEPLOY_MANIFEST.json을 교차 검증할 수 없습니다.");

  if (isPlainObject(environmentContract)) {
    for (const pair of Array.isArray(environmentContract.pairs) ? environmentContract.pairs : []) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [left, right] = pair;
      if (!entryByEnv[left] || !entryByEnv[right]) errors.push(`environment-contract.json 짝 시크릿 누락: ${left} ↔ ${right}`);
      else if (entryByEnv[left].pairedWith !== right || entryByEnv[right].pairedWith !== left) {
        errors.push(`environment-contract.json 짝 시크릿 연결 불일치: ${left} ↔ ${right}`);
      }
    }
  } else errors.push("config/deployment/environment-contract.json을 교차 검증할 수 없습니다.");

  return { ok: errors.length === 0, errors, fatalSecurityViolation };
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

function loadEnvMapForInspection(rootDir, explicitEnvFile) {
  const merged = createEmptyDict();
  const loadedFiles = [];
  const readOne = (filePath, label, override) => {
    if (!existsSync(filePath)) return false;
    if (!statSync(filePath).isFile()) throw new Error(`[deploy:secrets-map] env 대상이 일반 파일이 아닙니다: ${label}`);
    const parsed = parseDotenvContent(readFileSync(filePath, "utf8"));
    for (const key of Object.keys(parsed)) {
      if (override || merged[key] === undefined) merged[key] = parsed[key];
    }
    loadedFiles.push(label);
    return true;
  };
  if (explicitEnvFile) {
    const exists = readOne(resolve(rootDir, explicitEnvFile), explicitEnvFile, true);
    return { primaryEnvFileExists: exists, loadedFiles, values: merged };
  }
  const primaryEnvFileExists = readOne(join(rootDir, ".env.infrastructure.local"), ".env.infrastructure.local", true);
  readOne(join(rootDir, ".env.production.local"), ".env.production.local", false);
  readOne(join(rootDir, ".env.local"), ".env.local", false);
  return { primaryEnvFileExists, loadedFiles, values: merged };
}

function evaluateLocalEntryStatus(entry, envValues) {
  const sourceKeys = Array.isArray(entry.localSourceKeys) && entry.localSourceKeys.length > 0
    ? entry.localSourceKeys
    : [entry.envName];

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
      parts.push(`${key}:${secretFingerprint(raw)}`);
    }
    for (const key of Object.keys(envValues).filter((k) => k.startsWith(entry.compositePrefix) && !sourceKeys.includes(k)).sort()) {
      const raw = envValues[key];
      if (typeof raw === "string" && raw.trim() && !isPlaceholderCredentialValue(raw)) {
        parts.push(`${key}:${secretFingerprint(raw)}`);
      }
    }
    if (presentCount === sourceKeys.length && placeholderCount === 0) {
      const digest = createHash("sha256").update(parts.sort().join("\n"), "utf8").digest("hex").slice(0, 8);
      return { localStatus: "present", fingerprint: `fp:${digest}`, matchedLocalKey: `${entry.compositePrefix}* (${parts.length}개)` };
    }
    if (placeholderCount > 0) {
      return { localStatus: "placeholder", fingerprint: null, matchedLocalKey: `${entry.compositePrefix}*` };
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
    return { localStatus: "present", fingerprint: `fp:${secretFingerprint(raw)}`, matchedLocalKey: key };
  }
  return sawPlaceholderKey
    ? { localStatus: "placeholder", fingerprint: null, matchedLocalKey: sawPlaceholderKey }
    : { localStatus: "missing", fingerprint: null, matchedLocalKey: null };
}

export function inspectGitHubDeployTargets({
  rootDir = ROOT,
  repoSlug = GITHUB_REPO_SLUG,
  environmentName = GITHUB_DEPLOY_ENVIRONMENT,
  execFileImpl = execFileSync,
  timeoutMs = 8000,
} = {}) {
  const healed = buildSelfHealingExecPath();
  const baseOpts = { cwd: rootDir, env: { ...process.env, PATH: healed.path, ...(healed.home ? { HOME: healed.home } : {}) }, timeout: timeoutMs };
  const makeStatus = (available, environmentExists, configuredSecrets, configuredVariables, reasonKo) => ({
    checked: true, available, environmentExists, configuredSecrets, configuredVariables, reasonKo,
  });

  try {
    execFileImpl("gh", ["auth", "status"], { ...baseOpts, stdio: "ignore" });
  } catch {
    return makeStatus(false, false, [], [], "gh CLI 미설치·미인증 또는 오프라인 상태여서 로컬 메타데이터 기준으로 폴백했습니다.");
  }
  try {
    execFileImpl("gh", ["api", `repos/${repoSlug}/environments/${encodeURIComponent(environmentName)}`], { ...baseOpts, stdio: "ignore" });
  } catch {
    return makeStatus(true, false, [], [], `GitHub '${environmentName}' Environment가 아직 생성되지 않았습니다. \`pnpm run deploy:auth:sync\`로 초기화하세요.`);
  }
  const readNames = (subcmd) => {
    try {
      const out = execFileImpl("gh", [subcmd, "list", "--repo", repoSlug, "--env", environmentName], { ...baseOpts, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      return String(out || "").split(/\r?\n/u).map((l) => l.trim().split(/\s+/u)[0]).filter((n) => n && n !== "NAME");
    } catch {
      return [];
    }
  };
  return makeStatus(true, true, readNames("secret"), readNames("variable"), `GitHub '${environmentName}' 이름 목록 조회 완료(비밀값 미조회).`);
}

function detectRedundantEnvWarnings(envValues, derivedByEnv) {
  const warnings = [];
  for (const key of Object.keys(envValues).sort((a, b) => a.localeCompare(b, "en"))) {
    if (RETIRED_ENV_PREFIX_RE.test(key)) {
      warnings.push({ key, category: "retired-provider", severity: "warn", reasonKo: "퇴역 인프라(vercel·render·neon) 잔여 변수입니다. 제거를 권장합니다." });
    } else if (/^SUPABASE_/u.test(key)) {
      warnings.push({ key, category: "legacy-dormant", severity: "info", reasonKo: "미사용 레거시 예외(SUPABASE_OBJECT_STORAGE_ENABLED=false) 변수입니다." });
    } else if (derivedByEnv[key]) {
      warnings.push({ key, category: "derived-constant-duplicate", severity: "info", reasonKo: `자동 파생 상수(${derivedByEnv[key].derivedFrom})와 중복되므로 별도 env 감축 대상입니다.` });
    }
  }
  return warnings;
}

export function assertNoRawSecretsInOutput(outputText, envValues, derivedNamesSet) {
  if (!outputText || !envValues) return;
  for (const key of Object.keys(envValues)) {
    if (derivedNamesSet?.has(key)) continue;
    const raw = envValues[key];
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (trimmed.length < 10 || isPlaceholderCredentialValue(trimmed)) continue;
    if (/^https?:\/\/(?:www\.toonstudio\.cloud|toonstudio\.cloud|toonstudio-api\.onpod\.ai|realtime\.toonstudio\.cloud)$/iu.test(trimmed)) continue;
    if (outputText.includes(trimmed)) {
      throw new Error("[deploy:secrets-map] 보안 가드 위반: 출력 버퍼에 원문 비밀값이 감지되어 출력을 차단했습니다.");
    }
  }
}

export function buildSecretsMapReport({
  rootDir = ROOT,
  envFile = "",
  checkGithub = false,
  execFileImpl = execFileSync,
  githubTimeoutMs = 8000,
} = {}) {
  const registryLoaded = readJsonSafe(join(rootDir, REGISTRY_PATH), REGISTRY_PATH);
  if (!registryLoaded.ok) throw new Error(`[deploy:secrets-map] ${registryLoaded.error}`);
  const manifestLoaded = readJsonSafe(join(rootDir, DEPLOY_MANIFEST_PATH), DEPLOY_MANIFEST_PATH);
  const contractLoaded = readJsonSafe(join(rootDir, ENVIRONMENT_CONTRACT_PATH), ENVIRONMENT_CONTRACT_PATH);

  const check = validateSecretLineageRegistry({
    registry: registryLoaded.value,
    deployManifest: manifestLoaded.ok ? manifestLoaded.value : null,
    environmentContract: contractLoaded.ok ? contractLoaded.value : null,
  });
  if (!check.ok) {
    const err = new Error(`[deploy:secrets-map] 시크릿 지도 계약 검증 실패:\n - ${check.errors.join("\n - ")}`);
    err.exitCode = 2;
    err.fatalSecurityViolation = check.fatalSecurityViolation;
    err.validationErrors = check.errors;
    throw err;
  }

  const registry = registryLoaded.value;
  const manifest = manifestLoaded.value;
  const localEnv = loadEnvMapForInspection(rootDir, envFile);
  const envValues = localEnv.values;
  const mode = localEnv.primaryEnvFileExists ? "local-vault-linked" : "cloud-zero-env";

  const derivedByEnv = createEmptyDict();
  const derivedNamesSet = new Set();
  for (const item of registry.derivedConstantsNoEnvNeeded) {
    derivedByEnv[item.envName] = item;
    derivedNamesSet.add(item.envName);
  }

  const githubStatus = checkGithub
    ? inspectGitHubDeployTargets({
        rootDir,
        repoSlug: manifest.repository || GITHUB_REPO_SLUG,
        environmentName: manifest.workflow?.environment || GITHUB_DEPLOY_ENVIRONMENT,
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
    const localEval = evaluateLocalEntryStatus(entry, envValues);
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
            messageKo: `${row.envName}(${row.fingerprint}) ↔ ${mate.envName}(${mate.fingerprint}) 짝 시크릿 지문 불일치 — 한쪽만 바꾸면 403/인증 실패가 발생합니다.`,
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
  else if (mode === "cloud-zero-env" && !githubStatus.checked) {
    nextExactAction = "node scripts/deploy-secrets-map.mjs --check-github";
  }

  return {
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
    _guardContext: { envValues, derivedNamesSet },
  };
}

function serializePublicReport(report) {
  const { _guardContext, ...publicReport } = report;
  const text = `${JSON.stringify(publicReport, null, 2)}\n`;
  assertNoRawSecretsInOutput(text, _guardContext?.envValues, _guardContext?.derivedNamesSet);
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
  assertNoRawSecretsInOutput(text, report._guardContext?.envValues, report._guardContext?.derivedNamesSet);
  return text;
}

export function runCli(
  argv = process.argv.slice(2),
  { stdout = (s) => process.stdout.write(s), stderr = (s) => process.stderr.write(s), execFileImpl = execFileSync } = {},
) {
  let options;
  try { options = parseCliArgs(argv); } catch (error) {
    stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  if (options.help) { stdout(`${USAGE}\n`); return 0; }
  try {
    const report = buildSecretsMapReport({ rootDir: options.rootDir, envFile: options.envFile, checkGithub: options.checkGithub, execFileImpl });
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
    stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    return error && typeof error === "object" && "exitCode" in error && Number.isInteger(error.exitCode) ? error.exitCode : 2;
  }
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === MODULE_PATH; } catch { return false; }
}

if (isExecutedDirectly()) process.exitCode = runCli();
