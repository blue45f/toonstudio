/**
 * GitHub Actions 조건부 선택 레인 계획기, Sigstore/GitHub Artifact Attestation 계약 검증기,
 * 사후 스모크 실패 자동 롤백 명령 생성기 및 4단계 수명주기 정합성 통합 모듈.
 *
 * 보안 불변식:
 * - 외부 npm 의존성 없이 Node 내장 모듈만 사용한다.
 * - 모든 불리언 입력은 엄격 파싱(Fail-Closed)하며 `"false"`가 truthy로 취급되지 않는다.
 * - 식별자(workerName·onpodAppName·repository·apiImageRepository)는 엄격 정규식으로 검증하고
 *   argv 배열을 1급으로 제공해 셸 주입을 원천 차단한다.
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
  extractWorkflowRunBlocks,
  extractWorkflowTriggerKeys,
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
  extractWorkflowRunBlocks,
  extractWorkflowTriggerKeys,
  validateMultiAiDeployLifecycle,
};

export const ATTESTATION_CONTRACT_SCHEMA_VERSION = "toonstudio.artifact-attestation-contract.v1";
export const ATTESTATION_PREDICATE_TYPE = "https://slsa.dev/provenance/v1";
export const ALLOWED_ATTESTATION_SUBJECT_KINDS = Object.freeze(["web-build-meta", "api-ghcr-image"]);
export const ALLOWED_WORKFLOW_MODES = Object.freeze([
  "custom",
  "smart-release",
  "web-only",
  "api-only",
  "dry-run",
]);

export const DEFAULT_STATIC_WORKER_NAME = "toonspectrum-web";
export const DEFAULT_ONPOD_APP_NAME = "toonstudio-api";
export const DEFAULT_API_IMAGE_REPO = "ghcr.io/blue45f/toonspectrum-core-api";
export const DEFAULT_GITHUB_REPOSITORY = "blue45f/toonstudio";
export const DEFAULT_WORKFLOW_REF = `${DEFAULT_GITHUB_REPOSITORY}/${CLOUD_DEPLOY_WORKFLOW_PATH}@refs/heads/main`;

const SHA40_PATTERN = /^[0-9a-f]{40}$/u;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const WORKER_VERSION_PATTERN = /^[0-9a-f][0-9a-f-]{7,63}$/iu;
const SAFE_DEPLOY_IDENT_PATTERN = /^[a-z0-9][a-z0-9._/-]*$/u;
const SAFE_GITHUB_REPO_PATTERN = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/iu;
const SHELL_METACHAR_PATTERN = /[;&|`$<>()\r\n\\]/u;
const PLACEHOLDER_VALUE_PATTERN =
  /^(?:<[^>]+>|your[-_].+|change[-_]?me.*|placeholder.*|todo|tbd|none|null|undefined|example.*)$/iu;

/**
 * GitHub Actions 문자열 불리언("true"/"false")과 원시 boolean을 fail-closed 엄격 파싱한다.
 * `true`/`"true"`만 true, 그 외(`"false"`, `false`, 누락, 오타 등)는 모두 false를 반환한다.
 */
export function parseStrictBoolean(value, { defaultWhenUndefined = false } = {}) {
  if (value === undefined) return defaultWhenUndefined;
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
  }
  return false;
}

function isSafeIdentifier(value, { allowSlash = false } = {}) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) return false;
  if (value.includes("..")) return false;
  if (!allowSlash && value.includes("/")) return false;
  return SAFE_DEPLOY_IDENT_PATTERN.test(value);
}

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
 * 롤백 명령 문자열이 안전한지 fail-closed 검증한다.
 * - 문자열 타입 강제(배열 등 비문자열 즉시 거부)
 * - 셸 메타문자(`[;&|`$<>()\r\n\\]`) 즉시 거부
 * - 따옴표 제거 + 소문자 토큰화로 `7051""7470` 분할 우회·`rm`·`onpod ... rollback`·`--attach-db` 전부 차단
 */
export function validateRollbackCommandSafe(command) {
  const issues = [];
  if (typeof command !== "string") {
    return { ok: false, issues: ["롤백 명령은 반드시 문자열이어야 합니다."] };
  }
  const text = command.trim();
  if (!text) return { ok: false, issues: ["롤백 명령이 비어 있습니다."] };

  if (SHELL_METACHAR_PATTERN.test(text)) {
    issues.push("롤백 명령에 셸 메타문자(;, &, |, `, $, <, >, 괄호, 역슬래시, 개행)가 포함되어 있습니다.");
  }
  if (SECRET_LEAK_PATTERN.test(text)) {
    issues.push("롤백 명령에 민감 시크릿 패턴이 포함되어 있습니다.");
  }

  const dequotedLower = text.replace(/["']/gu, "").toLowerCase();
  if (dequotedLower.includes(PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX)) {
    issues.push(`컷오버 이전 금지 Worker 버전(${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX}*)은 롤백 대상이 될 수 없습니다.`);
  }

  const tokens = dequotedLower.split(/\s+/u).filter(Boolean);
  if (tokens.includes("rm") || tokens.includes("delete") || tokens.includes("--attach-db") || tokens.includes("--replace-env")) {
    issues.push("금지된 파괴적·환경파손 명령(rm / delete / --attach-db / --replace-env)이 포함되어 있습니다.");
  }
  if (tokens.includes("onpod") && (tokens.includes("rollback") || tokens.includes("deploy") || tokens.includes("db"))) {
    issues.push("금지된 onpod 명령(onpod app rollback / onpod app deploy / onpod db)이 포함되어 있습니다.");
  }
  if (tokens.includes("rollback")) {
    issues.push("임의 rollback 서브커맨드는 허용되지 않습니다.");
  }

  return { ok: issues.length === 0, issues };
}

/**
 * 조건부 선택 레인(`ENABLE_B2_MIRROR`, `ENABLE_READ_SHARDS_PUBLISH`, `ENABLE_TURSO_READ_SYNC`, `ENABLE_DENO_LANE`)
 * 계획을 생성한다. 미지원 `mode`는 즉시 Fail-Closed 차단한다.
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
  const normalizedMode = typeof mode === "string" ? mode.trim() : "";
  const modeValid = ALLOWED_WORKFLOW_MODES.includes(normalizedMode);
  const merged = { ...env, ...vars };
  const configuredKeySet = new Set(
    Array.isArray(configuredKeys) ? configuredKeys.map((k) => String(k).trim()).filter(Boolean) : [],
  );

  if (!modeValid) {
    const blockedLanes = laneDefinitions.map((lane) => ({
      laneId: lane.laneId,
      flagName: lane.flagName,
      unitId: lane.unitId,
      lifecycleState: "optional-offload-lane",
      stage: lane.stage,
      enabled: false,
      status: "blocked-invalid-mode",
      fallbackTarget: lane.fallbackTarget,
      missingConfigKeys: [],
      reason: `지원하지 않는 배포 mode('${normalizedMode || "empty"}')가 전달되어 fail-closed 차단했습니다.`,
    }));
    return {
      workflow: CLOUD_DEPLOY_WORKFLOW_PATH,
      mode: normalizedMode || "invalid",
      releaseSha: SHA40_PATTERN.test(releaseSha) ? releaseSha : null,
      ok: false,
      issues: [`지원하지 않는 mode입니다: '${normalizedMode}' (허용: ${ALLOWED_WORKFLOW_MODES.join(", ")})`],
      scheduledCount: 0,
      skippedOptionalCount: 0,
      blockedCount: blockedLanes.length,
      scheduledLanes: [],
      skippedOptionalLanes: [],
      blockedLanes: blockedLanes.map((l) => l.laneId),
      hasActiveOptionalLanes: false,
      lanes: blockedLanes,
    };
  }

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
    issues: [],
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
 * - 원시 파일 바이트(string | Uint8Array)만 해싱하며, `gitSha` 누락 시 실패 처리한다.
 * - `repository`·`apiImageRepository`를 정규식으로 검증하고 argv 배열을 함께 반환한다.
 */
export function buildArtifactAttestationContract({
  releaseSha,
  webBuildMetaContent = null,
  webBuildMetaSha256 = null,
  webBuildMetaGitSha = null,
  apiImageDigest = null,
  apiImageRepository = DEFAULT_API_IMAGE_REPO,
  repository = DEFAULT_GITHUB_REPOSITORY,
  workflowRef = DEFAULT_WORKFLOW_REF,
} = {}) {
  const issues = [];
  if (!SHA40_PATTERN.test(String(releaseSha ?? ""))) {
    issues.push("releaseSha는 소문자 40자리 16진수 Git SHA여야 합니다.");
  }
  if (!SAFE_GITHUB_REPO_PATTERN.test(String(repository ?? ""))) {
    issues.push("repository는 유효한 'owner/repo' 식별자여야 합니다.");
  }
  if (!isSafeIdentifier(apiImageRepository, { allowSlash: true })) {
    issues.push("apiImageRepository 형식이 안전하지 않습니다.");
  }

  let resolvedWebSha256 = webBuildMetaSha256
    ? String(webBuildMetaSha256).replace(/^sha256:/u, "").trim().toLowerCase()
    : null;
  let parsedBuildMetaSha = typeof webBuildMetaGitSha === "string" ? webBuildMetaGitSha.trim() : null;

  if (webBuildMetaContent !== null && webBuildMetaContent !== undefined) {
    if (typeof webBuildMetaContent !== "string" && !(webBuildMetaContent instanceof Uint8Array)) {
      issues.push("webBuildMetaContent는 파일 원문 문자열 또는 Uint8Array 바이트여야 합니다(객체 JSON 재직렬화 해싱 금지).");
    } else {
      resolvedWebSha256 = computeSha256Hex(webBuildMetaContent);
      try {
        const text = typeof webBuildMetaContent === "string"
          ? webBuildMetaContent
          : Buffer.from(webBuildMetaContent).toString("utf8");
        const parsed = JSON.parse(text);
        if (typeof parsed?.gitSha !== "string" || !SHA40_PATTERN.test(parsed.gitSha.trim())) {
          issues.push("dist/.vite/build-meta.json에 유효한 40자리 gitSha 필드가 누락되었습니다.");
        } else {
          parsedBuildMetaSha = parsed.gitSha.trim();
          if (SHA40_PATTERN.test(String(releaseSha ?? "")) && parsedBuildMetaSha !== releaseSha) {
            issues.push(`dist/.vite/build-meta.json의 gitSha(${parsedBuildMetaSha})가 releaseSha(${releaseSha})와 일치하지 않습니다.`);
          }
        }
      } catch {
        issues.push("dist/.vite/build-meta.json 본문이 유효한 JSON이 아닙니다.");
      }
    }
  } else if (resolvedWebSha256 !== null && (!parsedBuildMetaSha || parsedBuildMetaSha !== releaseSha)) {
    issues.push("webBuildMetaSha256 단독 제공 시에도 일치하는 webBuildMetaGitSha(40자리 SHA)가 필수입니다.");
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
  const verifyArgvList = [];

  if (issues.length === 0) {
    if (resolvedWebSha256 && SHA256_HEX_PATTERN.test(resolvedWebSha256)) {
      subjects.push({
        kind: "web-build-meta",
        name: "dist/.vite/build-meta.json",
        digest: { sha256: resolvedWebSha256 },
        gitSha: parsedBuildMetaSha,
      });
      const argv = [
        "gh", "attestation", "verify", "dist/.vite/build-meta.json",
        "--repo", repository, "--predicate-type", ATTESTATION_PREDICATE_TYPE,
      ];
      verifyArgvList.push(argv);
      verifyCommands.push(argv.join(" "));
    }
    if (resolvedApiDigest && SHA256_HEX_PATTERN.test(resolvedApiDigest)) {
      const imageRef = `${apiImageRepository}@sha256:${resolvedApiDigest}`;
      subjects.push({
        kind: "api-ghcr-image",
        name: `${apiImageRepository}:${releaseSha}`,
        immutableRef: imageRef,
        digest: { sha256: resolvedApiDigest },
      });
      const argv = [
        "gh", "attestation", "verify", `oci://${imageRef}`,
        "--repo", repository, "--predicate-type", ATTESTATION_PREDICATE_TYPE,
      ];
      verifyArgvList.push(argv);
      verifyCommands.push(argv.join(" "));
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    contract: {
      schemaVersion: ATTESTATION_CONTRACT_SCHEMA_VERSION,
      attestationProvider: "github-sigstore-oidc",
      actionRef: "actions/attest-build-provenance",
      predicateType: ATTESTATION_PREDICATE_TYPE,
      repository,
      workflowRef,
      releaseSha: SHA40_PATTERN.test(String(releaseSha ?? "")) ? releaseSha : null,
      subjects,
      verifyArgvList,
      verifyCommands,
    },
  };
}

/**
 * 발행된 Sigstore / Artifact Attestation 영수증을 fail-closed 엄격 검증한다.
 * - 허용 `kind` allowlist, `predicateType`, `workflowRef`, `gitSha === expectedSha`,
 *   `name === repo:expectedSha`, `immutableRef === repo@sha256:digest`, 필수 subject 집합을 모두 강제한다.
 */
export function verifyArtifactAttestationReceipt(
  receipt,
  {
    expectedSha,
    expectedRepository = DEFAULT_GITHUB_REPOSITORY,
    expectedImageRepository = DEFAULT_API_IMAGE_REPO,
    expectedWorkflowRef = `${expectedRepository}/${CLOUD_DEPLOY_WORKFLOW_PATH}@refs/heads/main`,
    requiredSubjects = [],
  } = {},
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
  if (receipt.predicateType !== ATTESTATION_PREDICATE_TYPE) {
    issues.push(`predicateType 불일치: 기대=${ATTESTATION_PREDICATE_TYPE}, 실제=${String(receipt.predicateType ?? "missing")}`);
  }
  if (receipt.workflowRef !== expectedWorkflowRef) {
    issues.push(`workflowRef 불일치: 기대=${expectedWorkflowRef}, 실제=${String(receipt.workflowRef ?? "missing")}`);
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
  const seenKinds = new Set();
  for (const subject of Array.isArray(receipt.subjects) ? receipt.subjects : []) {
    if (!isPlainObject(subject) || !ALLOWED_ATTESTATION_SUBJECT_KINDS.includes(subject.kind)) {
      issues.push(`허용되지 않은 subject kind입니다: ${String(subject?.kind ?? "unknown")}`);
      continue;
    }
    if (seenKinds.has(subject.kind)) {
      issues.push(`중복된 subject kind입니다: ${subject.kind}`);
      continue;
    }
    seenKinds.add(subject.kind);

    const sha256 = String(subject?.digest?.sha256 ?? "");
    if (!SHA256_HEX_PATTERN.test(sha256)) {
      issues.push(`유효하지 않은 SHA-256 다이제스트(${String(subject?.name ?? "unknown")})`);
      continue;
    }
    if (subject.kind === "web-build-meta") {
      if (subject.name !== "dist/.vite/build-meta.json") {
        issues.push(`web-build-meta name 불일치(${String(subject.name)})`);
        continue;
      }
      if (subject.gitSha !== expectedSha) {
        issues.push(`web-build-meta gitSha 누락 또는 불일치(${String(subject.gitSha ?? "missing")} !== ${expectedSha})`);
        continue;
      }
    }
    if (subject.kind === "api-ghcr-image") {
      const expectedName = `${expectedImageRepository}:${expectedSha}`;
      const expectedImmutableRef = `${expectedImageRepository}@sha256:${sha256}`;
      if (subject.name !== expectedName) {
        issues.push(`비승인 컨테이너 이미지 태그 또는 저장소(${String(subject.name ?? "unknown")} !== ${expectedName})`);
        continue;
      }
      if (subject.immutableRef !== expectedImmutableRef) {
        issues.push(`api-ghcr-image immutableRef 불일치(${String(subject.immutableRef ?? "missing")} !== ${expectedImmutableRef})`);
        continue;
      }
    }
    verifiedSubjects.push(subject.kind);
  }

  for (const requiredKind of requiredSubjects) {
    if (!verifiedSubjects.includes(requiredKind)) {
      issues.push(`필수 증명 대상('${requiredKind}')이 영수증에서 검증되지 않았습니다.`);
    }
  }
  if (SECRET_LEAK_PATTERN.test(JSON.stringify(receipt))) {
    issues.push("증명 영수증에 민감 자격증명 패턴이 포함되어 있습니다.");
  }
  return { ok: issues.length === 0, issues, verifiedSubjects };
}

/**
 * 사후 스모크 실패 시 직전 정상 `previous_worker_version_id` 및 GHCR SHA 기반 자동 롤백 계획을 생성한다.
 * - 불리언 입력 엄격 파싱(`"false"`를 실패로 정확히 처리)
 * - 식별자 정규식 검증 및 `argv` 배열 1급 반환으로 셸 인젝션 원천 차단.
 */
export function buildPostSmokeAutoRollbackPlan({
  smokePassed = false,
  previousWorkerVersionId = "",
  previousApiImage = "",
  previousApiSha = "",
  deployedWeb = false,
  deployedApiOnpod = false,
  workerName = DEFAULT_STATIC_WORKER_NAME,
  onpodAppName = DEFAULT_ONPOD_APP_NAME,
  apiImageRepository = DEFAULT_API_IMAGE_REPO,
} = {}) {
  const isSmokePassed = parseStrictBoolean(smokePassed, { defaultWhenUndefined: false });
  if (isSmokePassed) {
    return { rollbackRequired: false, readyToExecute: false, actions: [], blockedReasons: [], manualRecoveryRequired: false };
  }

  const shouldRollbackWeb = parseStrictBoolean(deployedWeb, { defaultWhenUndefined: false });
  const shouldRollbackApi = parseStrictBoolean(deployedApiOnpod, { defaultWhenUndefined: false });
  const actions = [];
  const blockedReasons = [];

  if (shouldRollbackWeb) {
    const trimmedWorker = String(previousWorkerVersionId ?? "").trim();
    if (!isSafeIdentifier(workerName)) {
      blockedReasons.push(`workerName('${String(workerName)}')에 허용되지 않는 문자가 포함되어 자동 롤백을 차단했습니다.`);
    } else if (!trimmedWorker) {
      blockedReasons.push("직전 Cloudflare Worker 버전 ID(previous_worker_version_id)가 기록되지 않아 자동 웹 롤백을 중단합니다.");
    } else if (trimmedWorker.toLowerCase().startsWith(PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX)) {
      blockedReasons.push(`컷오버 이전 금지 Worker 버전(${PRE_CUTOVER_FORBIDDEN_WORKER_PREFIX}*)이 감지되어 웹 자동 롤백을 원천 차단했습니다.`);
    } else if (!WORKER_VERSION_PATTERN.test(trimmedWorker)) {
      blockedReasons.push("previous_worker_version_id 형식이 올바르지 않아 자동 웹 롤백을 중단합니다.");
    } else {
      const argv = ["pnpm", "exec", "wrangler", "versions", "deploy", `${trimmedWorker}@100`, "--name", workerName, "--yes"];
      const command = argv.join(" ");
      const safety = validateRollbackCommandSafe(command);
      if (!safety.ok) blockedReasons.push(...safety.issues);
      else actions.push({ unit: "cloudflare-static", targetVersion: trimmedWorker, argv, command, autoRollbackEligible: true });
    }
  }

  if (shouldRollbackApi) {
    const resolvedApiSha = SHA40_PATTERN.test(String(previousApiSha ?? "").trim())
      ? String(previousApiSha).trim()
      : extractShaFromImageRef(previousApiImage);
    if (!isSafeIdentifier(onpodAppName)) {
      blockedReasons.push(`onpodAppName('${String(onpodAppName)}')에 허용되지 않는 문자가 포함되어 자동 롤백을 차단했습니다.`);
    } else if (!isSafeIdentifier(apiImageRepository, { allowSlash: true })) {
      blockedReasons.push(`apiImageRepository('${String(apiImageRepository)}') 형식이 안전하지 않아 자동 롤백을 차단했습니다.`);
    } else if (!resolvedApiSha) {
      blockedReasons.push("직전 정상 40자리 API SHA가 없어 서울 onpod 롤백을 중단합니다(`onpod app rollback`은 DB·시크릿 파손 위험으로 금지).");
    } else {
      const argv = ["onpod", "app", "update", onpodAppName, "--image", `${apiImageRepository}:${resolvedApiSha}`];
      const command = argv.join(" ");
      const safety = validateRollbackCommandSafe(command);
      if (!safety.ok) blockedReasons.push(...safety.issues);
      else {
        actions.push({
          unit: "onpod-seoul-api",
          targetSha: resolvedApiSha,
          argv,
          command,
          autoRollbackEligible: true,
          preservesDatabaseAndEnv: true,
        });
      }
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

/** GitHub Actions Step Summary용 조건부 선택 레인 + 자동 롤백 계약 마크다운 요약을 생성한다. */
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
