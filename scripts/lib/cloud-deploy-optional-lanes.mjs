/**
 * GitHub Actions 조건부 선택 레인 계획기, Sigstore/GitHub Artifact Attestation 계약 검증기,
 * 사후 스모크 실패 자동 롤백 명령 생성기 및 4단계 수명주기 정합성 통합 모듈.
 *
 * 보안 불변식:
 * - 외부 npm 의존성 없이 Node 내장 모듈만 사용한다.
 * - 시크릿·토큰·DSN 원문을 출력하지 않는다.
 * - 컷오버 이전 금지 Worker 버전(`70517470*`)과 `onpod app rollback`·`--attach-db`·`rm`을 원천 차단한다.
 */
import { createHash } from "node:crypto";

import {
  CAPABILITY_WORKER_STATUS_PATH,
  CLOUD_DEPLOY_WORKFLOW_PATH,
  DEPLOY_MANIFEST_PATH,
  FEDERATED_DATA_PLANE_STATUS_PATH,
  LIFECYCLE_MANIFEST_PATH,
  LIFECYCLE_SCHEMA_VERSION,
  LIFECYCLE_STATES,
  OPTIONAL_WORKFLOW_LANE_DEFINITIONS,
  PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX,
  REQUIRED_ACTIVE_CORE_IDS,
  REQUIRED_BURST_IDS,
  REQUIRED_OPTIONAL_OFFLOAD_IDS,
  REQUIRED_RETIRED_FORBIDDEN_IDS,
  SECRET_LEAK_PATTERN,
  isPlainObject,
  validateMultiAiDeployLifecycle,
} from "./cloud-deploy-lifecycle-validator.mjs";

export {
  CAPABILITY_WORKER_STATUS_PATH,
  CLOUD_DEPLOY_WORKFLOW_PATH,
  DEPLOY_MANIFEST_PATH,
  FEDERATED_DATA_PLANE_STATUS_PATH,
  LIFECYCLE_MANIFEST_PATH,
  LIFECYCLE_SCHEMA_VERSION,
  LIFECYCLE_STATES,
  OPTIONAL_WORKFLOW_LANE_DEFINITIONS,
  PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX,
  REQUIRED_ACTIVE_CORE_IDS,
  REQUIRED_BURST_IDS,
  REQUIRED_OPTIONAL_OFFLOAD_IDS,
  REQUIRED_RETIRED_FORBIDDEN_IDS,
  validateMultiAiDeployLifecycle,
};

export const ATTESTATION_CONTRACT_SCHEMA_VERSION = "toonstudio.artifact-attestation-contract.v1";
export const DEFAULT_STATIC_WORKER_NAME = "toonspectrum-web";
export const DEFAULT_ONPOD_APP_NAME = "toonstudio-api";
export const DEFAULT_API_IMAGE_REPO = "ghcr.io/blue45f/toonspectrum-core-api";
export const DEFAULT_GITHUB_REPOSITORY = "blue45f/toonstudio";

const SHA40_PATTERN = /^[0-9a-f]{40}$/u;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const WORKER_VERSION_PATTERN = /^[0-9a-f][0-9a-f-]{7,63}$/iu;
const FORBIDDEN_ROLLBACK_COMMAND_PATTERN =
  /(?:\bonpod\s+app\s+rollback\b|\bonpod\s+app\s+deploy\b[^\n]*--attach-db\b|--attach-db\b|\bonpod\s+(?:app|db)\s+(?:rm|delete)\b|--replace-env\b)/iu;
const PLACEHOLDER_VALUE_PATTERN =
  /^(?:<[^>]+>|your[-_].+|change[-_]?me.*|placeholder.*|todo|tbd|none|null|undefined|example.*)$/iu;

function isTruthyFlag(raw) {
  if (typeof raw === "boolean") return raw;
  const normalized = String(raw ?? "").trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on";
}

function hasConfiguredValue(raw) {
  if (typeof raw === "boolean") return raw;
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  return Boolean(trimmed) && !PLACEHOLDER_VALUE_PATTERN.test(trimmed);
}

export function extractShaFromImageRef(imageRef) {
  if (typeof imageRef !== "string") return null;
  const trimmed = imageRef.trim();
  const withoutDigest = trimmed.includes("@sha256:") ? trimmed.slice(0, trimmed.indexOf("@sha256:")) : trimmed;
  const colonIdx = withoutDigest.lastIndexOf(":");
  if (colonIdx < 0) return null;
  const candidate = withoutDigest.slice(colonIdx + 1).trim();
  return SHA40_PATTERN.test(candidate) ? candidate : null;
}

export function computeSha256Hex(input) {
  const buffer = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * 롤백 명령 문자열이 금지 패턴(`onpod app rollback`, `--attach-db`, `rm`, `70517470*`)을 포함하는지 fail-closed 검사한다.
 */
export function validateRollbackCommandSafe(command) {
  const text = String(command ?? "").trim();
  const issues = [];
  if (!text) issues.push("롤백 명령이 비어 있습니다.");
  if (FORBIDDEN_ROLLBACK_COMMAND_PATTERN.test(text)) {
    issues.push("금지된 파괴적·환경파손 롤백 명령(onpod app rollback / --attach-db / rm)이 포함되어 있습니다.");
  }
  if (text.toLowerCase().includes(PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX)) {
    issues.push(`컷오버 이전 금지 Worker 버전(${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX}*)은 롤백 대상이 될 수 없습니다.`);
  }
  if (SECRET_LEAK_PATTERN.test(text)) issues.push("롤백 명령에 민감 시크릿 패턴이 포함되어 있습니다.");
  return { ok: issues.length === 0, issues };
}

/**
 * 조건부 선택 레인(`ENABLE_B2_MIRROR`, `ENABLE_READ_SHARDS_PUBLISH`, `ENABLE_TURSO_READ_SYNC`, `ENABLE_DENO_LANE`)
 * 플래그와 설정 키 존재 여부(값 원문 비노출)를 해석해 단일 중앙 워크플로 계획을 생성한다.
 */
export function planOptionalDeployLanes({
  env = {},
  vars = {},
  configuredKeys = [],
  mode = "smart-release",
  releaseSha = "",
  strictConfig = false,
  laneDefinitions = OPTIONAL_WORKFLOW_LANE_DEFINITIONS,
} = {}) {
  const normalizedMode = String(mode || "smart-release").trim();
  const merged = { ...env, ...vars };
  const configuredKeySet = new Set(
    Array.isArray(configuredKeys) ? configuredKeys.map((k) => String(k).trim()).filter(Boolean) : [],
  );

  const lanes = laneDefinitions.map((lane) => {
    if (!isTruthyFlag(merged[lane.flagName])) {
      return {
        laneId: lane.laneId,
        flagName: lane.flagName,
        unitId: lane.unitId,
        lifecycleState: "optional-offload-lane",
        stage: lane.stage,
        enabled: false,
        status: "skipped-optional",
        fallbackTarget: lane.fallbackTarget,
        missingConfigKeys: [],
        reason: `${lane.flagName} 미설정 — 오류 없이 생략하고 ${lane.fallbackTarget} 경로를 유지합니다.`,
      };
    }

    const missingConfigKeys = lane.requiredEnvKeys.filter(
      (key) => !configuredKeySet.has(key) && !hasConfiguredValue(merged[key]),
    );
    if (missingConfigKeys.length > 0) {
      return {
        laneId: lane.laneId,
        flagName: lane.flagName,
        unitId: lane.unitId,
        lifecycleState: "optional-offload-lane",
        stage: lane.stage,
        enabled: true,
        status: strictConfig ? "blocked-missing-config" : "skipped-missing-config",
        fallbackTarget: lane.fallbackTarget,
        missingConfigKeys,
        reason: `${lane.flagName}=true이나 필수 설정 키(${missingConfigKeys.join(", ")})가 미구성되어 ${lane.fallbackTarget}로 폴백합니다.`,
      };
    }

    if (normalizedMode === "dry-run") {
      return {
        laneId: lane.laneId,
        flagName: lane.flagName,
        unitId: lane.unitId,
        lifecycleState: "optional-offload-lane",
        stage: lane.stage,
        enabled: true,
        status: "dry-run-planned",
        fallbackTarget: lane.fallbackTarget,
        missingConfigKeys: [],
        reason: "mode=dry-run이므로 실제 외부 동기화 없이 선택 레인 실행 가능성만 확인했습니다.",
      };
    }

    if (normalizedMode === "api-only") {
      return {
        laneId: lane.laneId,
        flagName: lane.flagName,
        unitId: lane.unitId,
        lifecycleState: "optional-offload-lane",
        stage: lane.stage,
        enabled: true,
        status: "skipped-mode-scope",
        fallbackTarget: lane.fallbackTarget,
        missingConfigKeys: [],
        reason: `mode=api-only 실행 범위 밖(${lane.stage})이므로 자동 생략합니다.`,
      };
    }

    return {
      laneId: lane.laneId,
      flagName: lane.flagName,
      unitId: lane.unitId,
      lifecycleState: "optional-offload-lane",
      stage: lane.stage,
      enabled: true,
      status: "scheduled",
      fallbackTarget: lane.fallbackTarget,
      missingConfigKeys: [],
      reason: `단일 중앙 워크플로(${CLOUD_DEPLOY_WORKFLOW_PATH}) 내 ${lane.stage} 단계에 조건부 편입됩니다.`,
    };
  });

  const scheduledLanes = lanes.filter((item) => item.status === "scheduled").map((item) => item.laneId);
  const skippedOptionalLanes = lanes.filter((item) => item.status === "skipped-optional").map((item) => item.laneId);
  const blockedLanes = lanes.filter((item) => item.status === "blocked-missing-config").map((item) => item.laneId);

  return {
    workflow: CLOUD_DEPLOY_WORKFLOW_PATH,
    mode: normalizedMode,
    releaseSha: SHA40_PATTERN.test(releaseSha) ? releaseSha : null,
    ok: blockedLanes.length === 0,
    scheduledCount: scheduledLanes.length,
    skippedOptionalCount: skippedOptionalLanes.length,
    blockedCount: blockedLanes.length,
    scheduledLanes,
    skippedOptionalLanes,
    blockedLanes,
    hasActiveOptionalLanes: scheduledLanes.length > 0,
    lanes,
  };
}

/**
 * `dist/.vite/build-meta.json` 및 GHCR 불변 이미지 다이제스트용 Sigstore/GitHub Artifact Attestation 계약을 생성한다.
 */
export function buildArtifactAttestationContract({
  releaseSha,
  webBuildMetaContent = null,
  webBuildMetaSha256 = null,
  apiImageDigest = null,
  apiImageRepository = DEFAULT_API_IMAGE_REPO,
  repository = DEFAULT_GITHUB_REPOSITORY,
  workflowRef = `${DEFAULT_GITHUB_REPOSITORY}/${CLOUD_DEPLOY_WORKFLOW_PATH}@refs/heads/main`,
} = {}) {
  const issues = [];
  if (!SHA40_PATTERN.test(String(releaseSha ?? ""))) {
    issues.push("releaseSha는 소문자 40자리 16진수 Git SHA여야 합니다.");
  }

  let resolvedWebSha256 = webBuildMetaSha256
    ? String(webBuildMetaSha256).replace(/^sha256:/u, "").trim().toLowerCase()
    : null;
  let parsedBuildMetaSha = null;
  if (webBuildMetaContent !== null && webBuildMetaContent !== undefined) {
    const serialized = typeof webBuildMetaContent === "string"
      ? webBuildMetaContent
      : JSON.stringify(webBuildMetaContent);
    resolvedWebSha256 = computeSha256Hex(serialized);
    try {
      const parsed = typeof webBuildMetaContent === "string" ? JSON.parse(webBuildMetaContent) : webBuildMetaContent;
      parsedBuildMetaSha = typeof parsed?.gitSha === "string" ? parsed.gitSha.trim() : null;
      if (parsedBuildMetaSha && SHA40_PATTERN.test(String(releaseSha ?? "")) && parsedBuildMetaSha !== releaseSha) {
        issues.push(`dist/.vite/build-meta.json의 gitSha(${parsedBuildMetaSha})가 releaseSha(${releaseSha})와 일치하지 않습니다.`);
      }
    } catch {
      issues.push("dist/.vite/build-meta.json 본문이 유효한 JSON이 아닙니다.");
    }
  }

  if (resolvedWebSha256 !== null && !SHA256_HEX_PATTERN.test(resolvedWebSha256)) {
    issues.push("webBuildMetaSha256은 64자리 16진수 SHA-256 다이제스트여야 합니다.");
  }

  let resolvedApiDigest = null;
  if (apiImageDigest !== null && apiImageDigest !== undefined && String(apiImageDigest).trim() !== "") {
    const cleaned = String(apiImageDigest).replace(/^sha256:/u, "").trim().toLowerCase();
    if (!SHA256_HEX_PATTERN.test(cleaned)) issues.push("apiImageDigest는 sha256:<64자리-16진수> 형식이어야 합니다.");
    else resolvedApiDigest = cleaned;
  }

  if (!resolvedWebSha256 && !resolvedApiDigest) {
    issues.push("서명 증명 대상(webBuildMeta 또는 apiImageDigest)이 하나 이상 필요합니다.");
  }

  const subjects = [];
  const verifyCommands = [];
  if (resolvedWebSha256 && SHA256_HEX_PATTERN.test(resolvedWebSha256)) {
    subjects.push({
      kind: "web-build-meta",
      name: "dist/.vite/build-meta.json",
      digest: { sha256: resolvedWebSha256 },
      gitSha: parsedBuildMetaSha ?? (SHA40_PATTERN.test(String(releaseSha ?? "")) ? releaseSha : null),
    });
    verifyCommands.push(
      `gh attestation verify dist/.vite/build-meta.json --repo ${repository} --predicate-type https://slsa.dev/provenance/v1`,
    );
  }
  if (resolvedApiDigest && SHA256_HEX_PATTERN.test(resolvedApiDigest)) {
    const imageRef = `${apiImageRepository}@sha256:${resolvedApiDigest}`;
    subjects.push({
      kind: "api-ghcr-image",
      name: `${apiImageRepository}:${releaseSha}`,
      immutableRef: imageRef,
      digest: { sha256: resolvedApiDigest },
    });
    verifyCommands.push(
      `gh attestation verify oci://${imageRef} --repo ${repository} --predicate-type https://slsa.dev/provenance/v1`,
    );
  }

  return {
    ok: issues.length === 0,
    issues,
    contract: {
      schemaVersion: ATTESTATION_CONTRACT_SCHEMA_VERSION,
      attestationProvider: "github-sigstore-oidc",
      actionRef: "actions/attest-build-provenance",
      predicateType: "https://slsa.dev/provenance/v1",
      repository,
      workflowRef,
      releaseSha: SHA40_PATTERN.test(String(releaseSha ?? "")) ? releaseSha : null,
      subjects,
      verifyCommands,
    },
  };
}

/**
 * 발행된 Sigstore / Artifact Attestation 영수증을 fail-closed 검증한다.
 */
export function verifyArtifactAttestationReceipt(
  receipt,
  { expectedSha, expectedRepository = DEFAULT_GITHUB_REPOSITORY } = {},
) {
  const issues = [];
  if (!isPlainObject(receipt)) {
    return { ok: false, issues: ["증명 영수증이 JSON 객체가 아닙니다."], verifiedSubjects: [] };
  }
  if (receipt.schemaVersion !== ATTESTATION_CONTRACT_SCHEMA_VERSION) {
    issues.push(`schemaVersion 불일치: ${String(receipt.schemaVersion ?? "missing")}`);
  }
  if (receipt.attestationProvider !== "github-sigstore-oidc") {
    issues.push("attestationProvider는 github-sigstore-oidc여야 합니다.");
  }
  if (receipt.repository !== expectedRepository) {
    issues.push(`repository 불일치: 기대=${expectedRepository}, 실제=${String(receipt.repository ?? "missing")}`);
  }
  if (!SHA40_PATTERN.test(String(expectedSha ?? "")) || receipt.releaseSha !== expectedSha) {
    issues.push("releaseSha가 승인된 40자리 Git SHA와 일치하지 않습니다.");
  }
  if (!Array.isArray(receipt.subjects) || receipt.subjects.length === 0) {
    issues.push("검증할 아티팩트 subject 목록이 비어 있습니다.");
  }

  const verifiedSubjects = [];
  for (const subject of Array.isArray(receipt.subjects) ? receipt.subjects : []) {
    if (!SHA256_HEX_PATTERN.test(String(subject?.digest?.sha256 ?? ""))) {
      issues.push(`유효하지 않은 SHA-256 다이제스트(${String(subject?.name ?? "unknown")})`);
      continue;
    }
    if (subject.kind === "web-build-meta" && subject.gitSha && subject.gitSha !== expectedSha) {
      issues.push(`web-build-meta gitSha 불일치(${subject.gitSha} !== ${expectedSha})`);
      continue;
    }
    if (subject.kind === "api-ghcr-image" && !String(subject.name ?? "").startsWith(`${DEFAULT_API_IMAGE_REPO}:`)) {
      issues.push(`비승인 컨테이너 이미지 저장소(${String(subject.name ?? "unknown")})`);
      continue;
    }
    verifiedSubjects.push(subject.kind);
  }
  if (SECRET_LEAK_PATTERN.test(JSON.stringify(receipt))) {
    issues.push("증명 영수증에 민감 자격증명 패턴이 포함되어 있습니다.");
  }
  return { ok: issues.length === 0, issues, verifiedSubjects };
}

/**
 * 사후 스모크 실패 시 직전 정상 `previous_worker_version_id` 및 GHCR SHA 기반 자동 롤백 계획을 생성한다.
 */
export function buildPostSmokeAutoRollbackPlan({
  smokePassed = true,
  previousWorkerVersionId = "",
  previousApiImage = "",
  previousApiSha = "",
  deployedWeb = false,
  deployedApiOnpod = false,
  workerName = DEFAULT_STATIC_WORKER_NAME,
  onpodAppName = DEFAULT_ONPOD_APP_NAME,
  apiImageRepository = DEFAULT_API_IMAGE_REPO,
} = {}) {
  if (smokePassed) {
    return { rollbackRequired: false, readyToExecute: false, actions: [], blockedReasons: [], manualRecoveryRequired: false };
  }

  const actions = [];
  const blockedReasons = [];

  if (deployedWeb) {
    const trimmedWorker = String(previousWorkerVersionId ?? "").trim();
    if (!trimmedWorker) {
      blockedReasons.push("직전 Cloudflare Worker 버전 ID(previous_worker_version_id)가 기록되지 않아 자동 웹 롤백을 중단합니다.");
    } else if (trimmedWorker.toLowerCase().startsWith(PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX)) {
      blockedReasons.push(`컷오버 이전 금지 Worker 버전(${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX}*)이 감지되어 웹 자동 롤백을 원천 차단했습니다.`);
    } else if (!WORKER_VERSION_PATTERN.test(trimmedWorker)) {
      blockedReasons.push("previous_worker_version_id 형식이 올바르지 않아 자동 웹 롤백을 중단합니다.");
    } else {
      const command = `pnpm exec wrangler versions deploy ${trimmedWorker}@100 --name ${workerName} --yes`;
      const safety = validateRollbackCommandSafe(command);
      if (!safety.ok) blockedReasons.push(...safety.issues);
      else actions.push({ unit: "cloudflare-static", targetVersion: trimmedWorker, command, autoRollbackEligible: true });
    }
  }

  if (deployedApiOnpod) {
    const resolvedApiSha = SHA40_PATTERN.test(String(previousApiSha ?? "").trim())
      ? String(previousApiSha).trim()
      : extractShaFromImageRef(previousApiImage);
    if (!resolvedApiSha) {
      blockedReasons.push("직전 정상 40자리 API SHA가 없어 서울 onpod 롤백을 중단합니다(`onpod app rollback`은 DB·시크릿 파손 위험으로 금지).");
    } else {
      const command = `onpod app update ${onpodAppName} --image ${apiImageRepository}:${resolvedApiSha}`;
      const safety = validateRollbackCommandSafe(command);
      if (!safety.ok) blockedReasons.push(...safety.issues);
      else actions.push({ unit: "onpod-seoul-api", targetSha: resolvedApiSha, command, autoRollbackEligible: true, preservesDatabaseAndEnv: true });
    }
  }

  return {
    rollbackRequired: true,
    readyToExecute: actions.length > 0 && blockedReasons.length === 0,
    actions,
    blockedReasons,
    manualRecoveryRequired: blockedReasons.length > 0 || actions.length === 0,
  };
}

/**
 * GitHub Actions Step Summary용 조건부 선택 레인 + 자동 롤백 계약 마크다운 요약을 생성한다.
 */
export function formatOptionalLanesAndRollbackSummary({ lifecycleReport, optionalLanePlan, rollbackPlan = null } = {}) {
  const lines = [
    "### 🧭 다중 AI 4단계 수명주기 · 조건부 선택 레인 요약",
    "",
    `- **수명주기 정합성 검증:** \`${lifecycleReport?.ok ? "PASS" : "FAIL"}\``,
    `- **중앙 워크플로:** \`${optionalLanePlan?.workflow ?? CLOUD_DEPLOY_WORKFLOW_PATH}\` (\`mode=${optionalLanePlan?.mode ?? "smart-release"}\`)`,
    `- **활성 선택 레인:** \`${optionalLanePlan?.scheduledCount ?? 0}개\` / 미설정 자동 생략 \`${optionalLanePlan?.skippedOptionalCount ?? 0}개\``,
    "",
    "| 선택 레인 | 플래그 | 상태 | 폴백 대상 |",
    "| --- | --- | --- | --- |",
  ];
  for (const lane of optionalLanePlan?.lanes ?? []) {
    lines.push(`| \`${lane.laneId}\` | \`${lane.flagName}\` | \`${lane.status}\` | \`${lane.fallbackTarget}\` |`);
  }
  if (rollbackPlan?.rollbackRequired) {
    lines.push("", "#### ⚠️ 사후 스모크 실패 자동 롤백 계획");
    for (const action of rollbackPlan.actions) lines.push(`- **${action.unit}:** \`${action.command}\``);
    for (const blocked of rollbackPlan.blockedReasons ?? []) lines.push(`- **차단 사유:** ${blocked}`);
  }
  return `${lines.join("\n")}\n`;
}
