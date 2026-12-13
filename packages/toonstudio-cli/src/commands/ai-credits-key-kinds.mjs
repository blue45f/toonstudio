/**
 * `toonstudio ai-credits` 로컬 환경 키 형식·길이 안전 분류 및 공급자별 진단 헬퍼.
 *
 * 보안 불변식:
 * - API 키·토큰·암호화 시크릿 원문이나 일부 문자열은 절대 저장·반환·출력하지 않는다.
 * - 분류 결과는 고정된 안전 열거형 문자열(`"anthropic-org-user"`, `"client-id-tcli"`, `"bytes-ge-32"` 등)만 허용한다.
 */

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { readTrimmedEnv } from "./ai-credits-probes.mjs";

const MASK_SET = "<SET>";
const MASK_MISSING = "<MISSING>";
const FORBIDDEN_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const LOCAL_INFRA_ENV_FILENAME = ".env.infrastructure.local";

export const SECRET_32_BYTE_ENV_KEYS = Object.freeze([
  "PERSONAL_CLOUD_OAUTH_STATE_SECRET",
  "ONPOD_API_ENV_PERSONAL_CLOUD_OAUTH_STATE_SECRET",
  "AUTH_STATE_SECRET",
  "ONPOD_API_ENV_AUTH_STATE_SECRET",
  "PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY",
  "ONPOD_API_ENV_PERSONAL_CLOUD_TOKEN_ENCRYPTION_KEY",
]);

const SECRET_32_BYTE_KEY_SET = new Set(SECRET_32_BYTE_ENV_KEYS);

/**
 * `.env` 우변 텍스트에서 따옴표와 인라인 주석을 제거한 값을 임시로 추출한다.
 * 반환값은 형식·바이트 길이 분류에만 즉시 사용하고 절대 외부로 노출하지 않는다.
 * @param {string} rawValue
 * @returns {string}
 */
function extractDotEnvValue(rawValue) {
  const trimmed = rawValue.trim();
  if (trimmed.length === 0 || trimmed.startsWith("#")) return "";
  const firstChar = trimmed[0];
  if (firstChar === "\"" || firstChar === "'") {
    let closeIndex = -1;
    for (let idx = 1; idx < trimmed.length; idx += 1) {
      if (trimmed[idx] === "\\" && firstChar === "\"") {
        idx += 1;
        continue;
      }
      if (trimmed[idx] === firstChar) {
        closeIndex = idx;
        break;
      }
    }
    const inner = closeIndex >= 0 ? trimmed.slice(1, closeIndex) : trimmed.slice(1);
    return inner.trim();
  }
  return trimmed.replace(/\s+#.*$/u, "").trim();
}

/**
 * `.env` 텍스트에서 진단이 필요한 키의 형식·길이 분류 열거형만 안전하게 추출한다.
 * @param {string} rawText
 * @returns {Record<string, string>}
 */
export function parseDotEnvKeyKinds(rawText) {
  if (typeof rawText !== "string" || rawText.length === 0) return {};
  /** @type {Record<string, string>} */
  const kinds = {};
  const lines = rawText.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i += 1) {
    const line = (i === 0 ? lines[i].replace(/^\uFEFF/u, "") : lines[i]).trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/u.exec(line);
    if (!match || FORBIDDEN_OBJECT_KEYS.has(match[1])) continue;
    const key = match[1];
    const value = extractDotEnvValue(match[2]);
    if (value.length === 0) {
      delete kinds[key];
      continue;
    }
    if (key === "ANTHROPIC_API_KEY") {
      kinds[key] = value.startsWith("sk-ant-usr-") ? "anthropic-org-user" : "anthropic-standard";
    } else if (key === "TRIPO_API_KEY") {
      kinds[key] = value.startsWith("tcli_")
        ? "client-id-tcli"
        : value.startsWith("tsk_")
          ? "secret-key-tsk"
          : "configured";
    } else if (SECRET_32_BYTE_KEY_SET.has(key)) {
      kinds[key] = Buffer.byteLength(value, "utf8") >= 32 ? "bytes-ge-32" : "bytes-lt-32";
    }
  }
  return kinds;
}

/**
 * `cwd`의 `.env.infrastructure.local`에서 키 형식·길이 안전 분류 맵만 읽는다.
 * @param {string | undefined} cwd
 * @returns {Record<string, string>}
 */
export function readLocalInfraEnvKeyKinds(cwd) {
  if (typeof cwd !== "string" || cwd.trim().length === 0) return {};
  const envPath = join(cwd, LOCAL_INFRA_ENV_FILENAME);
  try {
    if (!statSync(envPath).isFile()) return {};
    return parseDotEnvKeyKinds(readFileSync(envPath, "utf8"));
  } catch {
    return {};
  }
}

/**
 * 우선순위 키 그룹에서 첫 번째로 설정된 시크릿이 UTF-8 32바이트 이상인지 fail-closed로 판별한다.
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, true> | undefined} localEnvPresence
 * @param {Record<string, string> | undefined} localEnvKeyKinds
 * @param {readonly (readonly string[])[]} orderedKeyGroups
 * @returns {boolean}
 */
export function hasSecretAtLeast32Bytes(env, localEnvPresence, localEnvKeyKinds, orderedKeyGroups) {
  for (const group of orderedKeyGroups) {
    for (const key of group) {
      const envValue = readTrimmedEnv(env, key);
      if (envValue.length > 0) {
        return Buffer.byteLength(envValue, "utf8") >= 32;
      }
    }
    for (const key of group) {
      if (localEnvKeyKinds && Object.hasOwn(localEnvKeyKinds, key)) {
        return localEnvKeyKinds[key] === "bytes-ge-32";
      }
      if (localEnvPresence?.[key] === true) {
        return false;
      }
    }
  }
  return false;
}

/**
 * Anthropic 조직 범위 키(`sk-ant-usr-*`) 여부와 `anthropic-workspace-id` 준비 상태를 판정한다.
 * 프로세스 `env`와 `--local-env` 분류 맵(`localEnvKeyKinds`)을 함께 검사하며, 미분류 로컬 키는 fail-closed 처리한다.
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, true> | undefined} localEnvPresence
 * @param {Record<string, string> | undefined} localEnvKeyKinds
 */
export function buildAnthropicWorkspaceHeaderCheck(env, localEnvPresence, localEnvKeyKinds) {
  const anthropicEnvKey = readTrimmedEnv(env, "ANTHROPIC_API_KEY");
  const anthropicConfigured = anthropicEnvKey.length > 0 || localEnvPresence?.ANTHROPIC_API_KEY === true;

  let keyKind = "missing";
  if (anthropicEnvKey.length > 0) {
    keyKind = anthropicEnvKey.startsWith("sk-ant-usr-") ? "anthropic-org-user" : "anthropic-standard";
  } else if (localEnvKeyKinds && Object.hasOwn(localEnvKeyKinds, "ANTHROPIC_API_KEY")) {
    keyKind = localEnvKeyKinds.ANTHROPIC_API_KEY;
  } else if (anthropicConfigured) {
    keyKind = "unverified";
  }

  const orgUserScopedKeyDetected = keyKind === "anthropic-org-user";
  const keyKindUnverified = keyKind === "unverified";
  const workspaceIdConfigured = [
    "ANTHROPIC_WORKSPACE_ID",
    "STUDIO_AI_ANTHROPIC_WORKSPACE_ID",
  ].some((key) => readTrimmedEnv(env, key).length > 0 || localEnvPresence?.[key] === true);
  const workspaceIdStatus = workspaceIdConfigured ? MASK_SET : MASK_MISSING;
  const ready = (!orgUserScopedKeyDetected && !keyKindUnverified) || workspaceIdConfigured;

  let noteKo;
  if (orgUserScopedKeyDetected && workspaceIdConfigured) {
    noteKo = "조직 범위 키(sk-ant-usr-*)와 ANTHROPIC_WORKSPACE_ID(<SET>)가 모두 준비되어 anthropic-workspace-id 헤더 전송이 가능합니다.";
  } else if (orgUserScopedKeyDetected && !workspaceIdConfigured) {
    noteKo = "조직 범위 키(sk-ant-usr-*)가 감지되었으나 ANTHROPIC_WORKSPACE_ID가 <MISSING>입니다. 호출 시 anthropic-workspace-id 헤더 주입이 필요합니다.";
  } else if (keyKindUnverified && !workspaceIdConfigured) {
    noteKo = "로컬 환경 파일의 ANTHROPIC_API_KEY 형식이 분류되지 않았고 ANTHROPIC_WORKSPACE_ID가 <MISSING>입니다. 키 형식을 확인하거나 워크스페이스 ID를 설정하세요.";
  } else {
    noteKo = "조직 범위 키(sk-ant-usr-*)를 사용할 경우 ANTHROPIC_WORKSPACE_ID 설정 및 anthropic-workspace-id 헤더 전송이 필요합니다.";
  }

  return {
    orgUserScopedKeyDetected,
    keyKind,
    headerName: "anthropic-workspace-id",
    workspaceIdEnvVar: "ANTHROPIC_WORKSPACE_ID",
    workspaceIdStatus,
    required: orgUserScopedKeyDetected,
    ready,
    noteKo,
  };
}

/**
 * Tripo Studio 이중 지갑(개발자 OpenAPI `tsk_*` vs 개인 웹 OAuth MCP) 상태를 판정한다.
 * 프로세스 `env`와 `--local-env` 분류 맵(`localEnvKeyKinds`) 모두에서 `tcli_*` 오입력을 차단한다.
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, true> | undefined} localEnvPresence
 * @param {Record<string, string> | undefined} localEnvKeyKinds
 */
export function buildTripoStudioWorkflowReport(env, localEnvPresence, localEnvKeyKinds) {
  const rawTripoApiKey = readTrimmedEnv(env, "TRIPO_API_KEY");
  const tripoOpenApiKeyConfigured = rawTripoApiKey.length > 0 || localEnvPresence?.TRIPO_API_KEY === true;

  let tripoKeyFormat = "unconfigured";
  if (rawTripoApiKey.length > 0) {
    tripoKeyFormat = rawTripoApiKey.startsWith("tcli_")
      ? "client-id-tcli"
      : rawTripoApiKey.startsWith("tsk_")
        ? "secret-key-tsk"
        : "configured";
  } else if (localEnvKeyKinds && Object.hasOwn(localEnvKeyKinds, "TRIPO_API_KEY")) {
    tripoKeyFormat = localEnvKeyKinds.TRIPO_API_KEY;
  } else if (tripoOpenApiKeyConfigured) {
    tripoKeyFormat = "unverified";
  }

  const tripoClientIdDetected = tripoKeyFormat === "client-id-tcli";
  const tripoOpenApiReady = tripoOpenApiKeyConfigured && !tripoClientIdDetected && tripoKeyFormat !== "unverified";

  let noteKo;
  if (tripoClientIdDetected) {
    noteKo = "TRIPO_API_KEY에 OAuth 앱 client_id(tcli_*)가 입력되었습니다. OpenAPI/CLI 잔액 조회 및 호출에는 `https://platform.tripo3d.ai/api-keys`에서 발급한 시크릿 키(tsk_*)가 필요하며, 개인 웹 크레딧 지갑은 OAuth MCP(`https://msapi.tripo3d.ai/mcp`)로 분리 운영됩니다.";
  } else if (tripoKeyFormat === "unverified") {
    noteKo = "로컬 환경 파일의 TRIPO_API_KEY 형식이 분류되지 않았습니다. fail-closed 기준에 따라 `tcli_*`가 아닌 시크릿 키(`tsk_*`) 여부를 확인하세요.";
  } else {
    noteKo = "개발자 OpenAPI 키(TRIPO_API_KEY · `toonstudio design-tools --check tripo`)와 개인 웹 OAuth MCP(`https://msapi.tripo3d.ai/mcp` · `tripo-studio-mcp` 스킬)는 지갑이 분리되어 있습니다. 웹 크레딧 잔액은 MCP 조회 API가 없어 `https://studio.tripo3d.ai/` 브라우저에서 직접 확인하세요.";
  }

  return {
    id: "tripo-studio",
    labelKo: "Tripo Studio 3D 이중 지갑 워크플로",
    envVar: "TRIPO_API_KEY",
    status: tripoOpenApiKeyConfigured ? MASK_SET : MASK_MISSING,
    ready: tripoOpenApiReady,
    readinessScope: "local-configuration",
    accountVerified: false,
    availableCredits: null,
    dualWalletSeparated: true,
    openApiWallet: {
      walletId: "tripo-developer-openapi",
      labelKo: "개발자 OpenAPI 지갑 (USD 과금)",
      envVar: "TRIPO_API_KEY",
      status: tripoOpenApiKeyConfigured ? MASK_SET : MASK_MISSING,
      keyFormat: tripoKeyFormat,
      clientIdDetected: tripoClientIdDetected,
      balanceEndpoint: "https://openapi.tripo3d.ai/v3/account/balance",
      checkCommand: "toonstudio design-tools --check tripo",
      accountVerified: false,
      availableCredits: null,
    },
    studioOAuthWallet: {
      walletId: "tripo-studio-web-oauth",
      labelKo: "개인 Tripo Studio 웹 지갑 (OAuth MCP)",
      mcpUrl: "https://msapi.tripo3d.ai/mcp",
      skillName: "tripo-studio-mcp",
      authMethod: "oauth-dcr",
      balanceVisibility: "web-studio-browser",
      webStudioUrl: "https://studio.tripo3d.ai/",
      mcpBalanceToolAvailable: false,
      accountVerified: false,
      availableCredits: null,
    },
    noteKo,
  };
}
