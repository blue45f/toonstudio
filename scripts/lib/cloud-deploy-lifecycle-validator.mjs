/**
 * 다중 AI 4단계 인프라 수명주기 정본 · DEPLOY_MANIFEST.json · 격리 템플릿 _STATUS.json ·
 * 중앙 GitHub Actions 워크플로 4자 정합성 검증기 (외부 npm 의존성 없음).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readJsonFile(rootDir, relativePath, issues) {
  const fullPath = join(rootDir, relativePath);
  if (!existsSync(fullPath)) {
    issues.push(`필수 정본 파일이 없습니다: ${relativePath}`);
    return null;
  }
  const raw = readFileSync(fullPath, "utf8");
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

function validateLifecycleUnits(lifecycle, manifest, issues) {
  const units = Array.isArray(lifecycle.units) ? lifecycle.units : [];
  if (units.length === 0) {
    issues.push(`${LIFECYCLE_MANIFEST_PATH}: units 배열이 비어 있습니다.`);
    return { countsByState: {} };
  }

  const seenIds = new Set();
  const byId = new Map();
  const countsByState = Object.fromEntries(LIFECYCLE_STATES.map((state) => [state, 0]));

  for (const unit of units) {
    if (!isPlainObject(unit) || typeof unit.id !== "string" || !unit.id.trim()) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: 유효하지 않은 unit 항목이 있습니다.`);
      continue;
    }
    if (seenIds.has(unit.id)) issues.push(`${LIFECYCLE_MANIFEST_PATH}: 중복 unit id가 있습니다(${unit.id}).`);
    seenIds.add(unit.id);
    byId.set(unit.id, unit);
    if (!LIFECYCLE_STATES.includes(unit.lifecycleState)) {
      issues.push(`${LIFECYCLE_MANIFEST_PATH}: unit '${unit.id}'의 lifecycleState('${String(unit.lifecycleState)}')가 4종 enum 밖입니다.`);
      continue;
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
  if (byId.get("cloudflare-static")?.url !== active["cloudflare-static"]?.url) {
    issues.push("cloudflare-static URL이 deploy/DEPLOY_MANIFEST.json과 불일치합니다.");
  }
  if (byId.get("cloudflare-r2-public-assets")?.bucket !== active["cloudflare-static"]?.r2Bucket) {
    issues.push("cloudflare-r2-public-assets 버킷명이 deploy/DEPLOY_MANIFEST.json과 불일치합니다.");
  }
  if (byId.get("onpod-seoul-api")?.url !== active["onpod-seoul-api"]?.url) {
    issues.push("onpod-seoul-api URL이 deploy/DEPLOY_MANIFEST.json과 불일치합니다.");
  }
  if (byId.get("onpod-seoul-db")?.database !== active["onpod-seoul-db"]?.database) {
    issues.push("onpod-seoul-db DB명이 deploy/DEPLOY_MANIFEST.json과 불일치합니다.");
  }

  const burstUnit = byId.get("onpod-incheon-h100");
  if (burstUnit && (burstUnit.autoDeployAllowed !== false || burstUnit.autoFailoverAllowed !== false || burstUnit.hourlyRateKrw !== 4965)) {
    issues.push("onpod-incheon-h100은 hourlyRateKrw=4965, autoDeployAllowed=false, autoFailoverAllowed=false여야 합니다.");
  }

  for (const retiredEntry of Array.isArray(manifest?.retiredInfra) ? manifest.retiredInfra : []) {
    const retiredId = typeof retiredEntry === "string" ? retiredEntry : retiredEntry?.id;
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
      for (const entry of readdirSync(fedDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === "supabase") continue;
        if (classifications[entry.name]?.lifecycleState !== "optional-offload-lane") {
          issues.push(`${FEDERATED_DATA_PLANE_STATUS_PATH}: 하위 디렉터리 '${entry.name}'는 'optional-offload-lane'으로 분류되어야 합니다.`);
        }
      }
    }
  }
}

function validateCentralWorkflowAlignment(rootDir, issues) {
  const workflowPath = join(rootDir, CLOUD_DEPLOY_WORKFLOW_PATH);
  if (!existsSync(workflowPath)) {
    issues.push(`중앙 배포 워크플로가 없습니다: ${CLOUD_DEPLOY_WORKFLOW_PATH}`);
    return;
  }
  const source = readFileSync(workflowPath, "utf8");
  if (SECRET_LEAK_PATTERN.test(source)) issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 민감 자격증명 패턴이 감지되었습니다.`);
  if (!/^\s*workflow_dispatch:\s*$/mu.test(source)) {
    issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: workflow_dispatch 트리거가 선언되어야 합니다.`);
  }
  if (/^\s*(?:push|pull_request|schedule|workflow_run):\s*$/mu.test(source)) {
    issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 자동 트리거(push/pull_request/schedule/workflow_run)는 금지입니다.`);
  }
  for (const marker of ["smart-release", "verify-release-gate", "release-summary", "70517470", "verify-production-post-deploy-smoke.mjs"]) {
    if (!source.includes(marker)) issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 필수 안전 계약 마커가 누락되었습니다(${marker}).`);
  }
  if (/\bonpod\s+app\s+rollback\b|--attach-db\b/u.test(source)) {
    issues.push(`${CLOUD_DEPLOY_WORKFLOW_PATH}: 금지 onpod 명령(onpod app rollback / --attach-db)이 포함되어 있습니다.`);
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
