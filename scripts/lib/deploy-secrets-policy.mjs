/**
 * ToonStudio 시크릿 지도 정책·패턴·정규화·HMAC 지문 공용 헬퍼.
 *
 * 보안 불변식(AGENTS.md §9):
 * - 이 모듈은 어떤 오류 메시지에도 원문 비밀값을 포함하지 않는다.
 * - 패턴 목록과 호스트·대상 화이트리스트는 UI 모델(`deploy-secret-map-model.ts`)과 테스트로 정합성을 잠근다.
 */
import { createHmac } from "node:crypto";

import { GITHUB_DEPLOY_ENVIRONMENT, GITHUB_REPO_SLUG } from "./deploy-auth-env.mjs";

export const REGISTRY_SCHEMA_VERSION = "toonstudio.secret-lineage-registry.v1";
export const SAFE_ENV_NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/u;
export const SAFE_ENTRY_ID_RE = /^[a-z0-9-]{1,64}$/u;
export const SAFE_COMPOSITE_PREFIX_RE = /^[A-Z][A-Z0-9_]{0,62}_$/u;
export const SAFE_GITHUB_REPO_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/u;
export const SAFE_GITHUB_ENV_RE = /^[A-Za-z0-9_-]{1,64}$/u;
export const SAFE_FINGERPRINT_RE = /^fp:[0-9a-f]{12,64}$/u;

export const DESTINATION_RE =
  /^(?:github-env|onpod|cloudflare-worker|cloudflare-static|local-cli|local-dev)(?::[a-z0-9-]+)?$/u;
export const NEVER_UPLOAD_RULE_RE =
  /^(?:github-actions|git|cloudflare-workers|onpod:[a-z0-9-]+)$/u;

export const VALID_TIERS = new Set([
  "required-cloud-deploy",
  "required-api-runtime",
  "optional-oauth",
  "optional-local-ai-3d",
]);

export const ALLOWED_GITHUB_VARIABLE_NAMES = new Set([
  "CLOUDFLARE_ACCOUNT_ID",
]);

export const MANDATORY_NEVER_UPLOAD_GITHUB = new Set([
  "ONPOD_TOKEN",
  "DATABASE_URL",
  "ONPOD_DATABASE_URL",
  "ONPOD_DATABASE_URL_PUBLIC",
  "PRODUCTION_DATABASE_DIRECT_URL",
  "ANTHROPIC_API_KEY",
  "STUDIO_AI_ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "STUDIO_AI_FREE_GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "MESHY_API_KEY",
  "TRIPO_API_KEY",
  "DEEPGRAM_API_KEY",
  "TOSS_PAYMENTS_SECRET_KEY",
]);

export const ALLOWED_REISSUE_CONSOLE_HOSTS = new Set([
  "dash.cloudflare.com",
  "console.onpod.ai",
  "developers.kakao.com",
  "open.neis.go.kr",
  "console.cloud.google.com",
  "developers.naver.com",
  "github.com",
  "developers.tosspayments.com",
  "console.anthropic.com",
  "aistudio.google.com",
  "platform.openai.com",
  "www.meshy.ai",
  "platform.tripo3d.ai",
  "console.deepgram.com",
]);

export const NONSECRET_OUTPUT_LITERALS = new Set([
  "https://www.toonstudio.cloud",
  "https://toonstudio.cloud",
  "https://toonstudio-api.onpod.ai",
  "https://realtime.toonstudio.cloud",
  "www.toonstudio.cloud",
  "toonstudio.cloud",
  "realtime.toonstudio.cloud",
  "toonspectrum-web",
  "toonspectrum-public-assets",
  "toonspectrum-realtime",
  "toonstudio-api",
  "toonstudio-db",
  "ghcr.io/blue45f/toonspectrum-core-api",
  "blue45f/toonstudio",
  "blue45f",
  "production-deploy",
  "single-owner",
  "single-instance-local",
  "cloudflare-realtime-v1",
  "cloudflare-durable-object",
  "Asia/Seoul",
  "seoul",
  "static",
  "memory",
  "production",
  "retired",
  "hyperdrive",
  "primary",
  "direct",
  "manual",
]);

export const PLAINTEXT_SECRET_PATTERNS = Object.freeze([
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s@]+@/iu,
  /(?<![A-Za-z0-9])(?:op_u|op_k|opk)_[A-Za-z0-9_-]{8,}/u,
  /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{16,})/u,
  /(?<![A-Za-z0-9])(?:sk-ant|sk-proj)-[A-Za-z0-9_-]{6,}/u,
  /(?<![A-Za-z0-9])(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{10,}/u,
  /(?<![A-Za-z0-9])(?:live_sk|test_sk|live_gsk|test_gsk)_[A-Za-z0-9_-]{8,}/u,
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{14,}/u,
  /(?<![A-Za-z0-9])msy_[A-Za-z0-9_-]{6,}/u,
  /(?<![A-Za-z0-9])cfat_[A-Za-z0-9_-]{14,}/u,
  /(?<![A-Za-z0-9])AIza[0-9A-Za-z_-]{14,}/u,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/u,
  /(?<![A-Za-z0-9])xox[baprs]-[0-9A-Za-z-]{10,}/u,
  /(?<![A-Za-z0-9])Bearer\s+[A-Za-z0-9._~+/=-]{10,}/iu,
  /(?<![A-Za-z0-9])eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
]);

const HIGH_ENTROPY_HEX_RE = /(?<![A-Za-z0-9])[A-Fa-f0-9]{32,}(?![A-Za-z0-9])/u;
const HIGH_ENTROPY_B64_RE = /(?<![A-Za-z0-9/+_-])[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9/+_-])/gu;
const HTTPS_URL_STRIP_RE = /https:\/\/[^\s"'`]+/giu;
const SAFE_FP_STRIP_RE = /\bfp:[0-9a-f]{12,64}\b/gu;

export const RETIRED_PROVIDER_WORD_RE = /(?<![A-Za-z])(?:vercel|onrender|neon)(?![A-Za-z])/iu;
export const RETIRED_DOMAIN_RE = /(?<![A-Za-z0-9.-])(?:vercel\.app|onrender\.com|neon\.tech)(?![A-Za-z0-9.-])/iu;
export const RETIRED_ENV_TOKEN_RE = /(?:^|_)(?:VERCEL|RENDER|NEON)(?:_|$)/u;

export function containsPlaintextSecretPattern(text) {
  if (typeof text !== "string" || text.length === 0) return false;
  return PLAINTEXT_SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

export function containsHighEntropySecretToken(text) {
  if (typeof text !== "string" || text.length < 32) return false;
  const cleaned = text.replace(HTTPS_URL_STRIP_RE, " ").replace(SAFE_FP_STRIP_RE, " ");
  if (HIGH_ENTROPY_HEX_RE.test(cleaned)) return true;
  HIGH_ENTROPY_B64_RE.lastIndex = 0;
  let match = HIGH_ENTROPY_B64_RE.exec(cleaned);
  while (match !== null) {
    const token = match[0];
    // UPPER_SNAKE_CASE 환경변수 이름과 하이픈 슬러그는 제외하고 고엔트로피 혼합 문자열만 차단한다.
    if (!/^[A-Z0-9_]+$/u.test(token) && !/^[a-z0-9-]+$/u.test(token)) {
      const classes =
        Number(/[a-z]/u.test(token))
        + Number(/[A-Z]/u.test(token))
        + Number(/[0-9]/u.test(token))
        + Number(/[+/=]/u.test(token));
      if (classes >= 2) return true;
    }
    match = HIGH_ENTROPY_B64_RE.exec(cleaned);
  }
  return false;
}

export function isValidReissueConsoleUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 240) return false;
  if (rawUrl !== rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.username !== "" || parsed.password !== "") return false;
    return ALLOWED_REISSUE_CONSOLE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isValidCalendarIsoDate(raw) {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

export function destinationConflicts(destination, neverRule) {
  if (typeof destination !== "string" || typeof neverRule !== "string") return false;
  if (!DESTINATION_RE.test(destination) || !NEVER_UPLOAD_RULE_RE.test(neverRule)) return false;
  if (destination === neverRule) return true;
  if (neverRule === "github-actions" && destination.startsWith("github-env:")) return true;
  if (neverRule === "cloudflare-workers" && destination.startsWith("cloudflare-worker")) return true;
  return false;
}

export function containsForbiddenOnpodCommand(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  const tokens = text
    .toLowerCase()
    .replace(/[;&|()<>`'"]+/gu, " ")
    .split(/\s+/u)
    .filter(Boolean);
  for (let i = 0; i < tokens.length; i += 1) {
    if (tokens[i] !== "onpod") continue;
    const sub = tokens[i + 1];
    const action = tokens[i + 2];
    if (sub === "app" && (action === "rollback" || action === "rm")) return true;
    if (sub === "db" && action === "rm") return true;
    if (sub === "app" && action === "deploy") {
      for (let j = i + 3; j < tokens.length; j += 1) {
        if (tokens[j] === "--attach-db" || tokens[j].startsWith("--attach-db=")) return true;
      }
    }
  }
  return false;
}

export function findRetiredOrForbiddenIssue(text) {
  if (typeof text !== "string" || !text) return null;
  if (RETIRED_DOMAIN_RE.test(text) || RETIRED_PROVIDER_WORD_RE.test(text) || RETIRED_ENV_TOKEN_RE.test(text)) {
    return "퇴역 인프라(vercel·render·neon) 참조 금지";
  }
  if (containsForbiddenOnpodCommand(text)) {
    return "금지된 onpod 명령(deploy --attach-db·rollback·rm) 포함";
  }
  return null;
}

export function computeSaltedFingerprint(rawValue, salt) {
  if (typeof rawValue !== "string") return null;
  const normalized = rawValue.trim();
  if (!normalized) return null;
  const key = typeof salt === "string" && salt.length > 0 ? salt : "toonstudio.secret-lineage-registry.v1";
  const hex = createHmac("sha256", key).update(normalized, "utf8").digest("hex").slice(0, 12);
  return `fp:${hex}`;
}

export function extractDsnPasswords(rawValue) {
  if (typeof rawValue !== "string" || !rawValue.includes("://")) return [];
  const found = [];
  const dsnRe = /[a-z][a-z0-9+.-]*:\/\/[^:/@\s]*:([^@\s]+)@/giu;
  let match = dsnRe.exec(rawValue);
  while (match !== null) {
    const pw = match[1];
    if (pw && pw.length >= 4) {
      found.push(pw);
      try {
        const decoded = decodeURIComponent(pw);
        if (decoded !== pw && decoded.length >= 4) found.push(decoded);
      } catch {
        // 잘못된 percent-encoding은 원문 그대로만 검사한다.
      }
    }
    match = dsnRe.exec(rawValue);
  }
  return found;
}

export function formatSafeLabel(value, fallbackIndexLabel) {
  if (typeof value === "string" && (SAFE_ENV_NAME_RE.test(value) || SAFE_ENTRY_ID_RE.test(value))) {
    return value;
  }
  return `${fallbackIndexLabel}(<redacted:len=${typeof value === "string" ? value.length : 0}>)`;
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const createEmptyDict = () => Object.create(null);

function scanRegistryFreeTextForHighEntropy(registry) {
  const texts = [];
  if (Array.isArray(registry.entries)) {
    for (const entry of registry.entries) {
      if (!isPlainObject(entry)) continue;
      for (const field of ["purposeKo", "oneLineSyncCommand", "canonicalVault"]) {
        if (typeof entry[field] === "string") texts.push(entry[field]);
      }
    }
  }
  if (Array.isArray(registry.derivedConstantsNoEnvNeeded)) {
    for (const item of registry.derivedConstantsNoEnvNeeded) {
      if (!isPlainObject(item)) continue;
      for (const field of ["reasonKo", "derivedValue", "derivedFrom"]) {
        if (typeof item[field] === "string") texts.push(item[field]);
      }
    }
  }
  if (isPlainObject(registry.aiQuickLookup)) {
    for (const key of ["summaryKo", "localCommand", "localSyncCommand", "cloudCommand", "cloudApiCommand", "localWebOAuthCommand"]) {
      if (typeof registry.aiQuickLookup[key] === "string") texts.push(registry.aiQuickLookup[key]);
    }
    if (Array.isArray(registry.aiQuickLookup.neverDo)) {
      for (const item of registry.aiQuickLookup.neverDo) {
        if (typeof item === "string") texts.push(item);
      }
    }
  }
  return texts.some((text) => containsHighEntropySecretToken(text));
}

export function validateSecretLineageRegistry({ registry, deployManifest, environmentContract }) {
  if (!isPlainObject(registry)) {
    return { ok: false, errors: ["레지스트리 최상위 구조는 JSON 객체여야 합니다."], fatalSecurityViolation: false };
  }

  // P0-2: 평문·고엔트로피 비밀 패턴 감지 시 즉시 정적 오류만 반환해 후속 오류가 원문을 에코하지 않게 차단한다.
  if (containsPlaintextSecretPattern(JSON.stringify(registry)) || scanRegistryFreeTextForHighEntropy(registry)) {
    return {
      ok: false,
      errors: ["치명적 보안 위반: 레지스트리 JSON 내부에 평문 시크릿·자격증명 패턴이 감지되었습니다."],
      fatalSecurityViolation: true,
    };
  }

  const errors = [];
  if (registry.schemaVersion !== REGISTRY_SCHEMA_VERSION) {
    errors.push(`schemaVersion은 '${REGISTRY_SCHEMA_VERSION}'이어야 합니다.`);
  }
  if (registry.zeroPlaintextGuarantee !== true) errors.push("zeroPlaintextGuarantee는 반드시 true여야 합니다.");
  if (!isValidCalendarIsoDate(registry.updatedAt)) {
    errors.push("updatedAt은 유효한 달력 날짜(YYYY-MM-DD, 2020~2100)여야 합니다.");
  }

  const derivedByEnv = createEmptyDict();
  const seenDerivedIds = createEmptyDict();
  const derivedList = Array.isArray(registry.derivedConstantsNoEnvNeeded) ? registry.derivedConstantsNoEnvNeeded : null;
  if (!derivedList || derivedList.length === 0) {
    errors.push("derivedConstantsNoEnvNeeded는 1개 이상의 자동 파생 상수를 포함해야 합니다.");
  } else {
    for (let idx = 0; idx < derivedList.length; idx += 1) {
      const item = derivedList[idx];
      const slot = `derivedConstantsNoEnvNeeded[${idx}]`;
      if (!isPlainObject(item)) {
        errors.push(`${slot} 항목은 객체여야 합니다.`);
        continue;
      }
      if (typeof item.id !== "string" || !SAFE_ENTRY_ID_RE.test(item.id)) {
        errors.push(`${slot}.id 형식이 유효하지 않습니다.`);
      } else if (seenDerivedIds[item.id]) {
        errors.push(`중복된 자동 파생 id: ${item.id}`);
      } else {
        seenDerivedIds[item.id] = true;
      }
      if (item.tier !== "derived-no-env-needed") errors.push(`${slot}.tier는 'derived-no-env-needed'여야 합니다.`);
      if (typeof item.envName !== "string" || !SAFE_ENV_NAME_RE.test(item.envName)) {
        errors.push(`${slot}.envName 형식이 유효하지 않습니다.`);
        continue;
      }
      const envTag = formatSafeLabel(item.envName, slot);
      if (RETIRED_ENV_TOKEN_RE.test(item.envName)) errors.push(`퇴역 접두사 자동 파생 금지: ${envTag}`);
      if (derivedByEnv[item.envName]) errors.push(`중복된 자동 파생 envName: ${envTag}`);
      else derivedByEnv[item.envName] = item;
      for (const field of ["derivedValue", "derivedFrom", "reasonKo"]) {
        if (typeof item[field] !== "string" || !item[field].trim() || item[field].length > 300) {
          errors.push(`${envTag}.${field}는 비어 있지 않은 문자열(<=300자)이어야 합니다.`);
        }
      }
      const hit = findRetiredOrForbiddenIssue(
        [item.id, item.envName, item.derivedValue, item.derivedFrom, item.reasonKo].filter((v) => typeof v === "string").join(" "),
      );
      if (hit) errors.push(`자동 파생 항목 '${envTag}' 규칙 위반: ${hit}`);
    }
  }

  const seenIds = createEmptyDict();
  const entryByEnv = createEmptyDict();
  const entries = Array.isArray(registry.entries) ? registry.entries : null;
  if (!entries || entries.length === 0) {
    errors.push("entries는 1개 이상의 시크릿 메타데이터 항목을 포함해야 합니다.");
  } else {
    for (let idx = 0; idx < entries.length; idx += 1) {
      const entry = entries[idx];
      const slot = `entries[${idx}]`;
      if (!isPlainObject(entry)) {
        errors.push(`${slot} 항목은 객체여야 합니다.`);
        continue;
      }
      if (typeof entry.id !== "string" || !SAFE_ENTRY_ID_RE.test(entry.id)) {
        errors.push(`${slot}.id 형식이 유효하지 않습니다.`);
      } else if (seenIds[entry.id]) {
        errors.push(`중복된 항목 id: ${entry.id}`);
      } else {
        seenIds[entry.id] = true;
      }

      if (typeof entry.envName !== "string" || !SAFE_ENV_NAME_RE.test(entry.envName)) {
        errors.push(`${slot}.envName 형식이 유효하지 않습니다.`);
        continue;
      }
      const envTag = formatSafeLabel(entry.envName, slot);
      if (entryByEnv[entry.envName]) errors.push(`중복된 envName: ${envTag}`);
      else entryByEnv[entry.envName] = entry;
      if (derivedByEnv[entry.envName]) errors.push(`항목 '${envTag}'가 derivedConstantsNoEnvNeeded와 중복됩니다.`);

      if (RETIRED_ENV_TOKEN_RE.test(entry.envName)) errors.push(`퇴역 공급자 키 등록 금지: ${envTag}`);
      if (!VALID_TIERS.has(entry.tier)) errors.push(`'${envTag}'.tier가 허용 범위를 벗어났습니다.`);
      for (const field of ["canonicalVault", "oneLineSyncCommand", "purposeKo"]) {
        if (typeof entry[field] !== "string" || !entry[field].trim() || entry[field].length > 300) {
          errors.push(`'${envTag}'.${field}가 비어 있거나 길이 상한을 초과했습니다.`);
        }
      }
      if (!isValidReissueConsoleUrl(entry.reissueConsoleUrl)) {
        errors.push(`'${envTag}'.reissueConsoleUrl은 허용된 공식 콘솔의 https:// URL이어야 합니다.`);
      }
      for (const field of ["cloudDeployNeeded", "maskedByPlatform"]) {
        if (typeof entry[field] !== "boolean") errors.push(`'${envTag}'.${field}는 boolean이어야 합니다.`);
      }
      if (entry.rotationDays !== undefined) {
        if (!Number.isInteger(entry.rotationDays) || entry.rotationDays < 1 || entry.rotationDays > 3650) {
          errors.push(`'${envTag}'.rotationDays는 1~3650 사이 정수여야 합니다.`);
        }
      }
      if (entry.pairedWith !== undefined) {
        if (typeof entry.pairedWith !== "string" || !SAFE_ENV_NAME_RE.test(entry.pairedWith) || entry.pairedWith === entry.envName) {
          errors.push(`'${envTag}'.pairedWith 형식이 유효하지 않습니다.`);
        }
      }

      const sourceKeys = Array.isArray(entry.localSourceKeys) ? entry.localSourceKeys : null;
      if (!sourceKeys || sourceKeys.length === 0) {
        errors.push(`'${envTag}'.localSourceKeys는 1개 이상의 유효한 환경변수 이름 배열이어야 합니다.`);
      } else {
        for (let sIdx = 0; sIdx < sourceKeys.length; sIdx += 1) {
          const sk = sourceKeys[sIdx];
          if (typeof sk !== "string" || !SAFE_ENV_NAME_RE.test(sk)) {
            errors.push(`'${envTag}'.localSourceKeys[${sIdx}] 형식이 유효하지 않습니다.`);
          } else if (RETIRED_ENV_TOKEN_RE.test(sk)) {
            errors.push(`'${envTag}'.localSourceKeys에 퇴역 공급자 키(${sk})를 포함할 수 없습니다.`);
          }
        }
      }

      if (entry.compositePrefix !== undefined) {
        if (typeof entry.compositePrefix !== "string" || !SAFE_COMPOSITE_PREFIX_RE.test(entry.compositePrefix)) {
          errors.push(`'${envTag}'.compositePrefix 형식이 유효하지 않습니다.`);
        } else {
          if (RETIRED_ENV_TOKEN_RE.test(entry.compositePrefix)) {
            errors.push(`'${envTag}'.compositePrefix에 퇴역 접두사를 사용할 수 없습니다.`);
          }
          for (const sk of sourceKeys ?? []) {
            if (typeof sk === "string" && !sk.startsWith(entry.compositePrefix)) {
              errors.push(`'${envTag}'.localSourceKeys 항목이 compositePrefix와 일치하지 않습니다.`);
            }
          }
        }
      }

      const destList = Array.isArray(entry.syncedDestinations) ? entry.syncedDestinations : null;
      const neverList = Array.isArray(entry.neverUploadTo) ? entry.neverUploadTo : null;
      if (!destList || destList.length === 0) {
        errors.push(`'${envTag}'.syncedDestinations는 1개 이상의 문자열 배열이어야 합니다.`);
      } else {
        for (let dIdx = 0; dIdx < destList.length; dIdx += 1) {
          if (typeof destList[dIdx] !== "string" || !DESTINATION_RE.test(destList[dIdx])) {
            errors.push(`'${envTag}'.syncedDestinations[${dIdx}]가 허용 대상 패턴을 벗어났습니다.`);
          }
        }
      }
      if (!neverList) {
        errors.push(`'${envTag}'.neverUploadTo는 문자열 배열이어야 합니다.`);
      } else {
        for (let nIdx = 0; nIdx < neverList.length; nIdx += 1) {
          if (typeof neverList[nIdx] !== "string" || !NEVER_UPLOAD_RULE_RE.test(neverList[nIdx])) {
            errors.push(`'${envTag}'.neverUploadTo[${nIdx}]가 허용 금지 규칙 패턴을 벗어났습니다.`);
          }
        }
      }

      for (const dest of destList ?? []) {
        for (const blocked of neverList ?? []) {
          if (destinationConflicts(dest, blocked)) {
            errors.push(`neverUploadTo 위반('${envTag}'): 동기화 대상과 금지 규칙이 충돌합니다.`);
          }
        }
      }

      const hasGithubEnvDest = (destList ?? []).some((d) => typeof d === "string" && d.startsWith("github-env:"));
      if (hasGithubEnvDest) {
        if (entry.githubKind !== "secret" && entry.githubKind !== "variable") {
          errors.push(`'${envTag}'.githubKind는 github-env 대상일 때 'secret' 또는 'variable'이어야 합니다.`);
        } else if (entry.githubKind === "variable") {
          if (entry.maskedByPlatform === true || !ALLOWED_GITHUB_VARIABLE_NAMES.has(entry.envName)) {
            errors.push(`'${envTag}': 마스킹 대상 또는 미허용 키에는 githubKind='variable'을 지정할 수 없습니다.`);
          }
        }
      } else if (entry.githubKind !== undefined) {
        errors.push(`'${envTag}': github-env 대상이 아닌 항목에는 githubKind를 설정할 수 없습니다.`);
      }

      if (neverList?.includes("github-actions") && entry.cloudDeployNeeded === true) {
        errors.push(`neverUploadTo 위반('${envTag}'): github-actions 금지 키는 cloudDeployNeeded=false여야 합니다.`);
      }

      const allCandidateKeys = [entry.envName, ...(sourceKeys ?? []).filter((sk) => typeof sk === "string")];
      if (allCandidateKeys.some((k) => MANDATORY_NEVER_UPLOAD_GITHUB.has(k))) {
        if (!neverList?.includes("github-actions")) {
          errors.push(`최소권한 격리 위반('${envTag}'): neverUploadTo에 'github-actions'가 필수입니다.`);
        }
        if (entry.cloudDeployNeeded !== false) {
          errors.push(`최소권한 격리 위반('${envTag}'): cloudDeployNeeded는 false여야 합니다.`);
        }
        if (hasGithubEnvDest) {
          errors.push(`최소권한 격리 위반('${envTag}'): 필수 격리 소스 키는 github-env 대상과 연결할 수 없습니다.`);
        }
      }

      const allTextFields = [
        entry.id, entry.envName, entry.canonicalVault, entry.compositePrefix, entry.pairedWith,
        entry.reissueConsoleUrl, entry.oneLineSyncCommand, entry.purposeKo,
        ...(sourceKeys ?? []), ...(destList ?? []), ...(neverList ?? []),
      ].filter((v) => typeof v === "string");
      const retiredHit = findRetiredOrForbiddenIssue(allTextFields.join(" "));
      if (retiredHit) errors.push(`항목 '${envTag}' 정책 위반: ${retiredHit}`);
    }

    for (const entry of entries) {
      if (!isPlainObject(entry) || typeof entry.envName !== "string" || typeof entry.pairedWith !== "string") continue;
      if (!SAFE_ENV_NAME_RE.test(entry.envName) || !SAFE_ENV_NAME_RE.test(entry.pairedWith)) continue;
      const mate = entryByEnv[entry.pairedWith];
      if (!mate) errors.push(`짝 시크릿 대상 누락('${entry.envName}'): '${entry.pairedWith}' 항목이 존재하지 않습니다.`);
      else if (mate.pairedWith !== entry.envName) errors.push(`짝 시크릿 대칭 불일치: '${entry.envName}' ↔ '${entry.pairedWith}'`);
    }
  }

  if (!isPlainObject(registry.aiQuickLookup)) {
    errors.push("aiQuickLookup 객체가 필요합니다.");
  } else {
    const cmdFields = ["localCommand", "localSyncCommand", "cloudCommand", "cloudApiCommand", "localWebOAuthCommand"];
    for (const key of ["summaryKo", ...cmdFields]) {
      const v = registry.aiQuickLookup[key];
      if (typeof v !== "string" || !v.trim()) errors.push(`aiQuickLookup.${key}는 비어 있지 않은 문자열이어야 합니다.`);
      else if (cmdFields.includes(key)) {
        const hit = findRetiredOrForbiddenIssue(v);
        if (hit) errors.push(`aiQuickLookup.${key} 정책 위반: ${hit}`);
      }
    }
    const neverDo = registry.aiQuickLookup.neverDo;
    if (!Array.isArray(neverDo) || neverDo.length === 0 || neverDo.some((item) => typeof item !== "string" || !item.trim())) {
      errors.push("aiQuickLookup.neverDo는 비어 있지 않은 문자열 배열이어야 합니다.");
    }
  }

  if (isPlainObject(deployManifest) && isPlainObject(deployManifest.activeInfra)) {
    if (typeof deployManifest.repository !== "string" || !SAFE_GITHUB_REPO_RE.test(deployManifest.repository) || deployManifest.repository !== GITHUB_REPO_SLUG) {
      errors.push(`DEPLOY_MANIFEST.json repository는 정본 '${GITHUB_REPO_SLUG}'과 일치해야 합니다.`);
    }
    const envNameInManifest = deployManifest.workflow?.environment;
    if (typeof envNameInManifest !== "string" || !SAFE_GITHUB_ENV_RE.test(envNameInManifest) || envNameInManifest !== GITHUB_DEPLOY_ENVIRONMENT) {
      errors.push(`DEPLOY_MANIFEST.json workflow.environment는 정본 '${GITHUB_DEPLOY_ENVIRONMENT}'과 일치해야 합니다.`);
    }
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
      if (typeof expectedVal !== "string" || !expectedVal.trim()) {
        errors.push(`DEPLOY_MANIFEST.json 필수 필드 누락('${envName}')`);
        continue;
      }
      if (!derivedByEnv[envName]) errors.push(`DEPLOY_MANIFEST.json 교차 검증 실패: 자동 파생 상수 '${envName}' 누락`);
      else if (derivedByEnv[envName].derivedValue !== expectedVal) errors.push(`DEPLOY_MANIFEST.json 교차 불일치('${envName}')`);
    }
  } else {
    errors.push("deploy/DEPLOY_MANIFEST.json을 교차 검증할 수 없습니다.");
  }

  if (isPlainObject(environmentContract)) {
    const pairs = environmentContract.pairs;
    if (!Array.isArray(pairs) || pairs.length === 0) {
      errors.push("config/deployment/environment-contract.json pairs 배열이 비어 있거나 누락되었습니다.");
    } else {
      for (let idx = 0; idx < pairs.length; idx += 1) {
        const pair = pairs[idx];
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string" || !SAFE_ENV_NAME_RE.test(pair[0]) || !SAFE_ENV_NAME_RE.test(pair[1])) {
          errors.push(`environment-contract.json pairs[${idx}] 형식이 유효하지 않습니다.`);
          continue;
        }
        const [left, right] = pair;
        if (!entryByEnv[left] || !entryByEnv[right]) errors.push(`environment-contract.json 짝 시크릿 누락: ${left} ↔ ${right}`);
        else if (entryByEnv[left].pairedWith !== right || entryByEnv[right].pairedWith !== left) {
          errors.push(`environment-contract.json 짝 시크릿 연결 불일치: ${left} ↔ ${right}`);
        }
      }
    }
  } else {
    errors.push("config/deployment/environment-contract.json을 교차 검증할 수 없습니다.");
  }

  return { ok: errors.length === 0, errors, fatalSecurityViolation: false };
}
