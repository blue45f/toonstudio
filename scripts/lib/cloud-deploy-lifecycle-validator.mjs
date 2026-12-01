/**
 * 다중 AI 4단계 인프라 수명주기 정본 · DEPLOY_MANIFEST.json · 격리 템플릿 _STATUS.json ·
 * 중앙 GitHub Actions 워크플로 4자 정합성 검증기 (외부 npm 의존성 없음).
 *
 * 보안 불변식:
 * - 퇴역 벤더 정규화 deny-list 검사 및 빈 URL/버킷/DB 거부.
 * - 격리 템플릿 디렉터리의 심볼릭 링크 및 루트 외부 경로 탈출 차단(lstat/realpath).
 * - 중앙 워크플로 `on:` 트리거 allowlist(`workflow_dispatch` 단독), `run:` 줄 이어쓰기·따옴표 제거
 *   대소문자 무시 금지 명령 탐지, `70517470`의 deploy/rollback 인자 위치 사용 즉시 차단.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

export const LIFECYCLE_MANIFEST_PATH = "config/deployment/multi-ai-infra-lifecycle.json";
export const DEPLOY_MANIFEST_PATH = "deploy/DEPLOY_MANIFEST.json";
export const CLOUD_DEPLOY_WORKFLOW_PATH = ".github/workflows/cloud-production-deploy.yml";
export const CAPABILITY_WORKER_STATUS_PATH = "deploy/capability-worker/_STATUS.json";
export const FEDERATED_DATA_PLANE_STATUS_PATH = "deploy/federated-data-plane/_STATUS.json";

export const LIFECYCLE_SCHEMA_VERSION = "toonstudio.multi-ai-infra-lifecycle.v2";
export const PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX = "70517470";

export const LIFECYCLE_STATES = Object.freeze([
  "active-core",
  "optional-offload-lane",
  "on-demand-burst-only",
  "retired-forbidden",
]);

export const REQUIRED_ACTIVE_CORE_IDS = Object.freeze([
  "cloudflare-static",
  "cloudflare-r2-public-assets",
  "cloudflare-apex-redirect",
  "cloudflare-realtime-do",
  "cloudflare-analytics-d1",
  "onpod-seoul-api",
  "onpod-seoul-db",
]);

export const REQUIRED_OPTIONAL_OFFLOAD_IDS = Object.freeze([
  "turso",
  "tidb-cloud-starter",
  "backblaze-b2",
  "deno-deploy",
  "upstash-redis",
  "tigris",
  "storj",
  "imagekit",
  "koyeb",
  "aws-lambda",
  "gcp-cloud-run",
  "azure-functions",
]);

export const REQUIRED_BURST_IDS = Object.freeze(["onpod-incheon-h100"]);

export const REQUIRED_RETIRED_FORBIDDEN_IDS = Object.freeze([
  "vercel",
  "render",
  "neon",
  "supabase",
  "oracle",
  "aiven-free-mysql",
]);

export const OPTIONAL_WORKFLOW_LANE_DEFINITIONS = Object.freeze([
  Object.freeze({
    laneId: "b2-mirror",
    flagName: "ENABLE_B2_MIRROR",
    unitId: "backblaze-b2",
    requiredEnvKeys: Object.freeze(["B2_KEY_ID", "B2_APPLICATION_KEY", "B2_BUCKET_NAME"]),
    fallbackTarget: "cloudflare-r2-public-assets",
    stage: "post-web-build",
    description: "Backblaze B2 공개 에셋 미러 동기화",
  }),
  Object.freeze({
    laneId: "read-shards-publish",
    flagName: "ENABLE_READ_SHARDS_PUBLISH",
    unitId: "tidb-cloud-starter",
    requiredEnvKeys: Object.freeze(["TIDB_HOST", "TIDB_USER", "TIDB_PASSWORD"]),
    fallbackTarget: "onpod-seoul-db",
    stage: "post-web-build",
    description: "TiDB Cloud Starter 읽기 샤드 발행",
  }),
  Object.freeze({
    laneId: "turso-read-sync",
    flagName: "ENABLE_TURSO_READ_SYNC",
    unitId: "turso",
    requiredEnvKeys: Object.freeze(["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN"]),
    fallbackTarget: "cloudflare-r2-public-assets",
    stage: "post-web-build",
    description: "Turso libSQL 공개 카탈로그 읽기 동기화",
  }),
  Object.freeze({
    laneId: "deno-lane",
    flagName: "ENABLE_DENO_LANE",
    unitId: "deno-deploy",
    requiredEnvKeys: Object.freeze(["DENO_DEPLOY_TOKEN", "DENO_PROJECT_NAME"]),
    fallbackTarget: "cloudflare-static",
    stage: "post-web-build",
    description: "Deno Deploy 보조 엣지 레인 배포",
  }),
]);

export const SECRET_LEAK_PATTERN =
  /(?:postgres(?:ql)?:\/\/[^:/@\s]+:[^@\s]+@|\b(?:opk?|op_u|op_k|gh[pousr])_[A-Za-z0-9_-]{8,}|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}|\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{20,}|\bcfat_[A-Za-z0-9_-]{20,})/iu;

const ACTIVE_SURFACE_FORBIDDEN_VENDOR_PATTERN = /(?:\boracle\b|\boci\b|deploy\/oci)/iu;
const RETIRED_VENDOR_DENY_PATTERN =
  /(?:^|[-_./:\s])(?:vercel|render|onrender|neon|supabase|oracle|oci|aiven)(?:$|[-_./:\s])/iu;

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isPathWithinRoot(rootReal, targetReal) {
  const rel = relative(rootReal, targetReal);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(`..${sep}`) && rel !== "..";
}

function assertNotSymlinkInsideRoot(rootDir, relativePath, issues) {
  const rootReal = realpathSync(rootDir);
  const fullPath = resolve(rootDir, relativePath);
  if (!existsSync(fullPath)) return null;
  const stat = lstatSync(fullPath);
  if (stat.isSymbolicLink()) {
    issues.push(`심볼릭 링크가 감지되어 차단했습니다: ${relativePath}`);
    return null;
  }
  const realTarget = realpathSync(fullPath);
  if (!isPathWithinRoot(rootReal, realTarget)) {
    issues.push(`저장소 루트 외부를 가리키는 경로가 감지되었습니다: ${relativePath}`);
    return null;
  }
  return { fullPath, realTarget, stat };
}

function readJsonFile(rootDir, relativePath, issues) {
  const fullPath = join(rootDir, relativePath);
  if (!existsSync(fullPath)) {
    issues.push(`필수 정본 파일이 없습니다: ${relativePath}`);
    return null;
  }
  const checked = assertNotSymlinkInsideRoot(rootDir, relativePath, issues);
  if (!checked) return null;

  const raw = readFileSync(checked.fullPath, "utf8");
  if (SECRET_LEAK_PATTERN.test(raw)) {
    issues.push(`민감 자격증명 패턴이 감지되었습니다: ${relativePath}`);
  }
  try {
    return { raw, data: JSON.parse(raw) };
  } catch (error) {
    issues.push(`JSON 파싱 실패(${relativePath}): ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function assertNonEmptyEqual(label, left, right, issues) {
  if (!isNonEmptyString(left) || !isNonEmptyString(right)) {
    issues.push(`${label} 값이 비어 있거나 문자열이 아닙니다.`);
    return;
  }
  if (left.trim() !== right.trim()) {
    issues.push(`${label} 값이 deploy/DEPLOY_MANIFEST.json과 불일치합니다.`);
  }
}

function validateLifecycleUnits(lifecycle, manifest, issues) {
  const units = Array.isArray(lifecycle.units) ? lifecycle.units : [];
  if (units.length === 0) {
    issues.push(`${LIFECYCLE_MANIFEST_PATH}: units 배열이 비어 있습니다.`);
    return { countsByState: {} };
  }

  const seenNormalizedIds = new Set();
  const byId = new Map();
  const countsByState = Object.fromEntries(LIFECYCLE_STATES.map((state) => [state, 0]));

  for (const unit of units) {
    if (!isPlainObject(unit) || !isNonEmptyString(unit.id)) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: 유효하지 않은 unit 항목이 있습니다.`);
      continue;
    }
    const rawId = unit.id;
    const normalizedId = rawId.trim().toLowerCase();
    if (rawId !== normalizedId) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: unit id '${rawId}'는 공백 없는 소문자 정규화 문자열이어야 합니다.`);
    }
    if (seenNormalizedIds.has(normalizedId)) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: 중복 unit id가 있습니다(${normalizedId}).`);
    }
    seenNormalizedIds.add(normalizedId);
    byId.set(normalizedId, unit);

    if (!LIFECYCLE_STATES.includes(unit.lifecycleState)) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: unit '${rawId}'의 lifecycleState('${String(unit.lifecycleState)}')가 4종 enum 밖입니다.`);
      continue;
    }

    if (unit.lifecycleState !== "retired-forbidden") {
      const candidateFields = [normalizedId, unit.provider, unit.name, unit.url, unit.app, unit.service]
        .filter((v) => typeof v === "string")
        .join(" ");
      if (RETIRED_VENDOR_DENY_PATTERN.test(candidateFields)) {
        issues.push(`${LIFECYCLE_MANIFEST_PATH}: 퇴역 벤더 식별자가 '${unit.lifecycleState}' 상태 단위('${rawId}')에 혼입되었습니다.`);
      }
    }
    countsByState[unit.lifecycleState] += 1;
  }

  const checkRequired = (expectedIds, expectedState) => {
    for (const id of expectedIds) {
      const unit = byId.get(id);
      if (!unit) issues.push(`${LIFECYCLE_MANIFEST_PATH}: 필수 단위 '${id}'(${expectedState})가 누락되었습니다.`);
      else if (unit.lifecycleState !== expectedState) {
        issues.push(`${LIFECYCLE_MANIFEST_PATH}: 단위 '${id}'는 '${expectedState}'여야 합니다(현재 '${unit.lifecycleState}').`);
      }
    }
  };

  checkRequired(REQUIRED_ACTIVE_CORE_IDS, "active-core");
  checkRequired(REQUIRED_OPTIONAL_OFFLOAD_IDS, "optional-offload-lane");
  checkRequired(REQUIRED_BURST_IDS, "on-demand-burst-only");
  checkRequired(REQUIRED_RETIRED_FORBIDDEN_IDS, "retired-forbidden");

  const active = isPlainObject(manifest?.activeInfra) ? manifest.activeInfra : {};
  assertNonEmptyEqual("cloudflare-static.url", byId.get("cloudflare-static")?.url, active["cloudflare-static"]?.url, issues);
  assertNonEmptyEqual("cloudflare-r2-public-assets.bucket", byId.get("cloudflare-r2-public-assets")?.bucket, active["cloudflare-static"]?.r2Bucket, issues);
  assertNonEmptyEqual("onpod-seoul-api.url", byId.get("onpod-seoul-api")?.url, active["onpod-seoul-api"]?.url, issues);
  assertNonEmptyEqual("onpod-seoul-db.database", byId.get("onpod-seoul-db")?.database, active["onpod-seoul-db"]?.database, issues);

  const burstUnit = byId.get("onpod-incheon-h100");
  if (burstUnit && (burstUnit.autoDeployAllowed !== false || burstUnit.autoFailoverAllowed !== false || burstUnit.hourlyRateKrw !== 4965)) {
    issues.push("onpod-incheon-h100은 hourlyRateKrw=4965, autoDeployAllowed=false, autoFailoverAllowed=false여야 합니다.");
  }

  for (const retiredEntry of Array.isArray(manifest?.retiredInfra) ? manifest.retiredInfra : []) {
    const retiredId = (typeof retiredEntry === "string" ? retiredEntry : retiredEntry?.id)?.trim().toLowerCase();
    if (retiredId && byId.get(retiredId)?.lifecycleState !== "retired-forbidden") {
      issues.push(`DEPLOY_MANIFEST.json의 퇴역 항목 '${retiredId}'가 retired-forbidden에 반영되지 않았습니다.`);
    }
  }

  return { countsByState };
}

function validateQuarantinedTemplates(rootDir, issues) {
  const capRes = readJsonFile(rootDir, CAPABILITY_WORKER_STATUS_PATH, issues);
  if (capRes) {
    if (ACTIVE_SURFACE_FORBIDDEN_VENDOR_PATTERN.test(capRes.raw)) {
      issues.push(`${CAPABILITY_WORKER_STATUS_PATH}: deploy/ 활성 표면에 금지 벤더 식별자가 포함되어 있습니다.`);
    }
    const statusData = capRes.data;
    if (statusData?.status !== "archived-template-do-not-deploy") {
      issues.push(`${CAPABILITY_WORKER_STATUS_PATH}: status는 'archived-template-do-not-deploy'여야 합니다.`);
    }
    if (statusData?.activeProductionTarget !== false || statusData?.autoDeployed !== false) {
      issues.push(`${CAPABILITY_WORKER_STATUS_PATH}: activeProductionTarget=false, autoDeployed=false여야 합니다.`);
    }
    const sealed = Array.isArray(statusData?.sealedFiles) ? statusData.sealedFiles : [];
    for (const fileName of ["render.yaml", "fly.toml", "railway.json"]) {
      if (!sealed.includes(fileName)) {
        issues.push(`${CAPABILITY_WORKER_STATUS_PATH}: sealedFiles에 '${fileName}'가 누락되었습니다.`);
      }
    }
  }
  const capDir = join(rootDir, "deploy/capability-worker");
  if (existsSync(capDir)) {
    for (const entry of readdirSync(capDir)) {
      assertNotSymlinkInsideRoot(rootDir, join("deploy/capability-worker", entry), issues);
    }
  }

  const fedRes = readJsonFile(rootDir, FEDERATED_DATA_PLANE_STATUS_PATH, issues);
  if (fedRes) {
    if (ACTIVE_SURFACE_FORBIDDEN_VENDOR_PATTERN.test(fedRes.raw)) {
      issues.push(`${FEDERATED_DATA_PLANE_STATUS_PATH}: deploy/ 활성 표면에 금지 벤더 식별자가 포함되어 있습니다.`);
    }
    const statusData = fedRes.data;
    if (statusData?.status !== "optional-template-not-auto-deployed") {
      issues.push(`${FEDERATED_DATA_PLANE_STATUS_PATH}: status는 'optional-template-not-auto-deployed'여야 합니다.`);
    }
    const classifications = isPlainObject(statusData?.subdirectoryClassifications)
      ? statusData.subdirectoryClassifications
      : {};
    if (classifications.supabase?.lifecycleState !== "retired-forbidden") {
      issues.push(`${FEDERATED_DATA_PLANE_STATUS_PATH}: supabase 하위 디렉터리는 'retired-forbidden'이어야 합니다.`);
    }
    const fedDir = join(rootDir, "deploy/federated-data-plane");
    if (existsSync(fedDir)) {
      for (const entryName of readdirSync(fedDir)) {
        const relEntry = join("deploy/federated-data-plane", entryName);
        const checked = assertNotSymlinkInsideRoot(rootDir, relEntry, issues);
        if (!checked || !checked.stat.isDirectory()) continue;
        if (entryName === "supabase") continue;
        if (classifications[entryName]?.lifecycleState !== "optional-offload-lane") {
          issues.push(`${FEDERATED_DATA_PLANE_STATUS_PATH}: 하위 디렉터리 '${entryName}'는 'optional-offload-lane'으로 분류되어야 합니다.`);
        }
      }
    }
  }
}

function stripYamlComment(line) {
  let quote = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (ch === quote && line[i - 1] !== "\\") quote = "";
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/u.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function unquoteYamlKey(rawKey) {
  const trimmed = rawKey.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * 외부 YAML 라이브러리 없이 워크플로 최상위 `on:` 트리거 키 목록을 정확히 추출한다.
 * 스칼라(`on: workflow_dispatch`), 플로우 배열(`on: [a, b]`), 플로우 맵(`on: { a: {} }`), 블록 맵 모두 파싱한다.
 */
export function extractWorkflowTriggerKeys(workflowSource) {
  const lines = workflowSource.split(/\r?\n/u);
  const triggerKeys = [];
  let inOnBlock = false;
  let blockChildIndent = null;

  for (const rawLine of lines) {
    const clean = stripYamlComment(rawLine);
    if (!clean.trim()) continue;
    const indent = clean.length - clean.trimStart().length;

    if (!inOnBlock) {
      const onMatch = /^(?:"on"|'on'|on)\s*:\s*(.*)$/u.exec(clean);
      if (!onMatch) continue;
      const rest = onMatch[1].trim();
      if (!rest) {
        inOnBlock = true;
        blockChildIndent = null;
        continue;
      }
      if (rest.startsWith("[") && rest.endsWith("]")) {
        for (const item of rest.slice(1, -1).split(",")) {
          const key = unquoteYamlKey(item);
          if (key) triggerKeys.push(key);
        }
      } else if (rest.startsWith("{") && rest.endsWith("}")) {
        for (const pair of rest.slice(1, -1).split(",")) {
          const colon = pair.indexOf(":");
          const key = unquoteYamlKey(colon >= 0 ? pair.slice(0, colon) : pair);
          if (key) triggerKeys.push(key);
        }
      } else {
        triggerKeys.push(unquoteYamlKey(rest));
      }
      break;
    }

    if (indent === 0) break;
    if (blockChildIndent === null) blockChildIndent = indent;
    if (indent === blockChildIndent) {
      const keyMatch = /^([^:]+?)\s*:/u.exec(clean.trim());
      if (keyMatch) triggerKeys.push(unquoteYamlKey(keyMatch[1]));
    }
  }
  return triggerKeys;
}

/** 워크플로의 모든 `run:` 스크립트 블록을 추출하고 줄 이어쓰기(`\`+개행)를 병합한다. */
export function extractWorkflowRunBlocks(workflowSource) {
  const lines = workflowSource.split(/\r?\n/u);
  const blocks = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = /^(\s*)(?:-\s+)?run\s*:\s*(.*)$/u.exec(line);
    if (!match) continue;
    const baseIndent = match[1].length + (line.trimStart().startsWith("-") ? 2 : 0);
    const rest = match[2].trim();

    if (/^[|>][+-]?\d*$/u.test(rest)) {
      const blockLines = [];
      let contentIndent = null;
      for (let j = i + 1; j < lines.length; j += 1) {
        const nextLine = lines[j];
        if (!nextLine.trim()) {
          blockLines.push("");
          continue;
        }
        const nextIndent = nextLine.length - nextLine.trimStart().length;
        if (nextIndent <= baseIndent) break;
        if (contentIndent === null) contentIndent = nextIndent;
        blockLines.push(nextLine.slice(Math.min(contentIndent, nextIndent)));
        i = j;
      }
      blocks.push(blockLines.join("\n"));
    } else if (rest) {
      blocks.push(unquoteYamlKey(stripYamlComment(rest)));
    }
  }
  return blocks;
}

function normalizeShellBlockForAudit(block) {
  return block
    .replace(/\\\r?\n\s*/gu, " ")
    .replace(/["'`]/gu, "")
    .toLowerCase();
}

function validateCentralWorkflowAlignment(rootDir, issues) {
  const workflowPath = join(rootDir, CLOUD_DEPLOY_WORKFLOW_PATH);
  if (!existsSync(workflowPath)) {
    issues.push(`중앙 배포 워크플로가 없습니다: ${CLOUD_DEPLOY_WORKFLOW_PATH}`);
    return;
  }
  const checked = assertNotSymlinkInsideRoot(rootDir, CLOUD_DEPLOY_WORKFLOW_PATH, issues);
  if (!checked) return;

  const source = readFileSync(checked.fullPath, "utf8");
  if (SECRET_LEAK_PATTERN.test(source)) issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 민감 자격증명 패턴이 감지되었습니다.`);

  const triggerKeys = extractWorkflowTriggerKeys(source);
  if (triggerKeys.length !== 1 || triggerKeys[0] !== "workflow_dispatch") {
    issues.push(
      `${CLOUD_DEPLOY_WORKFLOW_PATH}: 워크플로 트리거는 오직 'workflow_dispatch' 단독 allowlist만 허용합니다(감지: ${triggerKeys.join(", ") || "없음"}).`,
    );
  }

  for (const marker of ["smart-release", "verify-release-gate", "release-summary", "verify-production-post-deploy-smoke.mjs"]) {
    if (!source.includes(marker)) issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 필수 안전 계약 마커가 누락되었습니다(${marker}).`);
  }

  const runBlocks = extractWorkflowRunBlocks(source);
  let hasPreCutoverGuard = false;
  for (const rawBlock of runBlocks) {
    const normalized = normalizeShellBlockForAudit(rawBlock);
    if (/(?:!=|!==|\bnot\b)[^\n]*70517470/u.test(normalized)) {
      hasPreCutoverGuard = true;
    }

    // 금지 onpod 명령 탐지 (플래그 끼워넣기·줄 이어쓰기·따옴표 분할·대소문자 우회 전부 차단)
    if (
      /\bonpod\b[^\n;|&]*(?:\bapp\b[^\n;|&]*\b(?:rollback|rm|delete)\b|\bdb\b[^\n;|&]*\b(?:rm|delete|rotate-password)\b)/u.test(normalized)
      || /--attach-db\b|--replace-env\b/u.test(normalized)
    ) {
      issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 금지 onpod 명령(rollback / --attach-db / rm / --replace-env)이 run 블록에 포함되어 있습니다.`);
    }

    // 70517470이 deploy 또는 rollback 명령 인자 위치에 등장하면 즉시 차단
    if (/\b(?:deploy|rollback|versions\s+deploy)\b[^\n;|&]*70517470/u.test(normalized)) {
      issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 컷오버 이전 금지 버전(70517470)이 deploy/rollback 인자에 포함되어 있습니다.`);
    }
  }

  if (!hasPreCutoverGuard) {
    issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 컷오버 이전 금지 버전(70517470) 배제 가드 조건(!= 70517470*)이 누락되었습니다.`);
  }
}

/**
 * `multi-ai-infra-lifecycle.json` ↔ `DEPLOY_MANIFEST.json` ↔ `_STATUS.json` ↔ `cloud-production-deploy.yml`
 * 4자 정합성을 전수 검증한다.
 */
export function validateMultiAiDeployLifecycle(rootDir) {
  const issues = [];
  const lifecycleRes = readJsonFile(rootDir, LIFECYCLE_MANIFEST_PATH, issues);
  const manifestRes = readJsonFile(rootDir, DEPLOY_MANIFEST_PATH, issues);

  let countsByState = {};
  if (lifecycleRes) {
    const lifecycle = lifecycleRes.data;
    if (lifecycle?.schemaVersion !== LIFECYCLE_SCHEMA_VERSION) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: schemaVersion은 '${LIFECYCLE_SCHEMA_VERSION}'이어야 합니다.`);
    }
    const twoLine = Array.isArray(lifecycle?.aiBriefingGateway?.twoLineBriefing)
      ? lifecycle.aiBriefingGateway.twoLineBriefing
      : [];
    for (const cmd of ["pnpm run deploy:doctor -- --json", "node scripts/deploy-secrets-map.mjs --json"]) {
      if (!twoLine.includes(cmd)) issues.push(`${LIFECYCLE_MANIFEST_PATH}: aiBriefingGateway.twoLineBriefing에 '${cmd}'가 누락되었습니다.`);
    }
    if (lifecycle?.aiBriefingGateway?.singleLineCentralDeploy !== "pnpm run deploy:cloud -- --smart --watch") {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: singleLineCentralDeploy는 'pnpm run deploy:cloud -- --smart --watch'여야 합니다.`);
    }
    const laneFlags = new Set(
      Array.isArray(lifecycle?.optionalWorkflowLanes)
        ? lifecycle.optionalWorkflowLanes.map((item) => item?.flagName).filter(Boolean)
        : [],
    );
    for (const def of OPTIONAL_WORKFLOW_LANE_DEFINITIONS) {
      if (!laneFlags.has(def.flagName)) issues.push(`${LIFECYCLE_MANIFEST_PATH}: optionalWorkflowLanes에 '${def.flagName}'가 누락되었습니다.`);
    }
    if (lifecycle?.attestationAndRollback?.preCutoverForbiddenWorkerVersionPrefix !== PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: 컷오버 이전 금지 Worker 버전 접두사(${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX})가 누락되었습니다.`);
    }
    if (lifecycle?.billingGuards?.forbidCloudflareKvForSessionsOrSettings !== true) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: billingGuards.forbidCloudflareKvForSessionsOrSettings는 true여야 합니다.`);
    }
    countsByState = validateLifecycleUnits(lifecycle, manifestRes?.data ?? null, issues).countsByState;
  }

  validateQuarantinedTemplates(rootDir, issues);
  validateCentralWorkflowAlignment(rootDir, issues);

  return {
    ok: issues.length === 0,
    schemaVersion: LIFECYCLE_SCHEMA_VERSION,
    checkedFiles: [
      LIFECYCLE_MANIFEST_PATH,
      DEPLOY_MANIFEST_PATH,
      CAPABILITY_WORKER_STATUS_PATH,
      FEDERATED_DATA_PLANE_STATUS_PATH,
      CLOUD_DEPLOY_WORKFLOW_PATH,
    ],
    countsByState,
    issues,
  };
}
