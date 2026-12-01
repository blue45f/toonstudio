/**
 * deploy-secret-map-model.ts — 운영자·크리에이터 콘솔용 메타데이터 전용 시크릿 지도 모델.
 *
 * 보안 불변식(AGENTS.md §9):
 * - 이 모듈은 실제 비밀값 원문을 타입·상태·props 어디에도 받지 않는다.
 * - `assertMetadataOnlyEntry`가 원문 시크릿 패턴이나 금지 필드를 감지하면 원문을 노출하지 않고 즉시 거부한다.
 */

export type SecretTierId =
  | "required-cloud-deploy"
  | "required-api-runtime"
  | "optional-oauth"
  | "optional-local-ai-3d";

export type SecretMapFilterTab =
  | "all"
  | "required-cloud-deploy"
  | "required-api-runtime"
  | "optional"
  | "derived-no-env-needed";

export type SecretLocalStatus = "present" | "missing" | "placeholder";

export type SecretGitHubSyncStatus = "synced" | "missing" | "unchecked" | "not-applicable";

export interface SecretMapEntryMetadata {
  readonly id: string;
  readonly envName: string;
  readonly tier: SecretTierId;
  readonly canonicalVault: string;
  readonly syncedDestinations: readonly string[];
  readonly neverUploadTo: readonly string[];
  readonly cloudDeployNeeded: boolean;
  readonly maskedByPlatform: boolean;
  readonly pairedWith?: string | null;
  readonly rotationDays?: number | null;
  readonly rotationAgeDays?: number | null;
  readonly reissueConsoleUrl: string;
  readonly oneLineSyncCommand: string;
  readonly purposeKo: string;
  readonly localStatus: SecretLocalStatus;
  readonly fingerprint: string | null;
  readonly githubSyncStatus: SecretGitHubSyncStatus;
}

export interface DerivedConstantMetadata {
  readonly id: string;
  readonly envName: string;
  readonly derivedValue: string;
  readonly tier: "derived-no-env-needed";
  readonly derivedFrom: string;
  readonly reasonKo: string;
}

export interface DeploySecretMapSnapshot {
  readonly schemaVersion: "toonstudio.secret-lineage-registry.v1";
  readonly updatedAt: string;
  readonly mode: "local-vault-linked" | "cloud-zero-env";
  readonly cloudDeployCommand: string;
  readonly localSyncCommand: string;
  readonly entries: readonly SecretMapEntryMetadata[];
  readonly derivedConstants: readonly DerivedConstantMetadata[];
  readonly redundantEnvKeys: readonly string[];
}

export interface SecretDriftAlert {
  readonly id: string;
  readonly severity: "error" | "warn";
  readonly code:
    | "pair-fingerprint-mismatch"
    | "github-sync-drift"
    | "rotation-expiring"
    | "required-cloud-missing"
    | "redundant-env-present";
  readonly envNames: readonly string[];
  readonly messageKo: string;
  readonly recommendedCommand: string;
}

export interface DeploySecretMapSummary {
  readonly requiredCloudReadyCount: number;
  readonly requiredCloudTotalCount: number;
  readonly cloudDeployReadinessPercent: number;
  readonly requiredRuntimeReadyCount: number;
  readonly requiredRuntimeTotalCount: number;
  readonly derivedEliminatedEnvCount: number;
  readonly maskedVaultOnlyCount: number;
  readonly driftAlerts: readonly SecretDriftAlert[];
  readonly recommendedNextCommand: string;
}

export interface SecretMapFilterCriteria {
  readonly tab: SecretMapFilterTab;
  readonly query: string;
  readonly maskedOnly: boolean;
}

export type MetadataValidationResult =
  | { readonly ok: true; readonly snapshot: DeploySecretMapSnapshot }
  | { readonly ok: false; readonly reasonKo: string };

const FORBIDDEN_RAW_VALUE_FIELDS: ReadonlySet<string> = new Set([
  "value",
  "rawValue",
  "secret",
  "secretValue",
  "token",
  "apiKey",
  "password",
  "privateKey",
  "dsn",
  "connectionString",
  "plaintext",
]);

const FINGERPRINT_FORMAT_RE = /^fp:[0-9a-f]{8,12}$/u;

const RAW_SECRET_PATTERNS: readonly RegExp[] = Object.freeze([
  /postgres(?:ql)?:\/\/[^:/@\s]+:[^@\s]+@/iu,
  /\bmsy_[A-Za-z0-9_-]{6,}/u,
  /\b(?:sk-ant|sk-proj)-[A-Za-z0-9_-]{6,}/u,
  /\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{10,}/u,
  /\bsk-[A-Za-z0-9_-]{14,}/u,
  /\b(?:gh[pousr])_[A-Za-z0-9]{8,}/u,
  /\b(?:op_u|op_k|opk)_[A-Za-z0-9_-]{8,}/u,
  /\bcfat_[A-Za-z0-9_-]{14,}/u,
  /\bAIza[0-9A-Za-z_-]{14,}/u,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/iu,
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/u,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
]);

export function containsRawSecretPattern(text: string): boolean {
  if (!text) return false;
  return RAW_SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

function destinationViolatesNeverUpload(destination: string, rule: string): boolean {
  const dest = destination.toLowerCase();
  const blocked = rule.toLowerCase();
  if (!dest || !blocked) return false;
  if (dest === blocked) return true;
  if (blocked === "github-actions" && (dest.startsWith("github-env:") || dest.startsWith("github-actions"))) {
    return true;
  }
  if (blocked === "git" && (dest === "git" || dest.startsWith("git:"))) return true;
  if (blocked === "cloudflare-workers" && dest.startsWith("cloudflare-worker")) return true;
  return false;
}

export function assertMetadataOnlyEntry(entry: unknown): SecretMapEntryMetadata {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new Error("시크릿 지도 항목은 메타데이터 객체여야 합니다.");
  }
  const record = entry as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_RAW_VALUE_FIELDS.has(key)) {
      throw new Error(`메타데이터 전용 가드 위반: 원문 비밀 필드('${key}')는 UI 모델에 전달할 수 없습니다.`);
    }
  }

  const candidate = entry as SecretMapEntryMetadata;
  const envLabel = typeof candidate.envName === "string" && candidate.envName ? candidate.envName : "unknown";

  if (candidate.fingerprint !== null && candidate.fingerprint !== undefined) {
    if (typeof candidate.fingerprint !== "string" || !FINGERPRINT_FORMAT_RE.test(candidate.fingerprint)) {
      throw new Error(`메타데이터 전용 가드 위반('${envLabel}'): 지문은 'fp:<8~12자리 hex>' 형식만 허용합니다.`);
    }
  }

  const stringFields: readonly unknown[] = [
    candidate.id,
    candidate.envName,
    candidate.canonicalVault,
    candidate.reissueConsoleUrl,
    candidate.oneLineSyncCommand,
    candidate.purposeKo,
    candidate.pairedWith ?? "",
    ...(Array.isArray(candidate.syncedDestinations) ? candidate.syncedDestinations : []),
    ...(Array.isArray(candidate.neverUploadTo) ? candidate.neverUploadTo : []),
  ];
  for (const fieldValue of stringFields) {
    if (typeof fieldValue === "string" && containsRawSecretPattern(fieldValue)) {
      throw new Error(
        `보안 가드 차단('${envLabel}'): 원문 시크릿 패턴이 감지되어 메타데이터 모델 유입을 거부했습니다.`,
      );
    }
  }

  const neverList = Array.isArray(candidate.neverUploadTo) ? candidate.neverUploadTo : [];
  const destList = Array.isArray(candidate.syncedDestinations) ? candidate.syncedDestinations : [];
  for (const dest of destList) {
    for (const blocked of neverList) {
      if (destinationViolatesNeverUpload(dest, blocked)) {
        throw new Error(`최소권한 격리 위반('${envLabel}'): 금지 대상('${blocked}')으로 동기화할 수 없습니다.`);
      }
    }
  }
  if (neverList.includes("github-actions") && candidate.cloudDeployNeeded) {
    throw new Error(`최소권한 격리 위반('${envLabel}'): GitHub Actions 업로드 금지 키는 클라우드 배포 필수 대상이 될 수 없습니다.`);
  }

  return candidate;
}

export function assertMetadataOnlySnapshot(snapshot: DeploySecretMapSnapshot): DeploySecretMapSnapshot {
  if (containsRawSecretPattern(snapshot.cloudDeployCommand) || containsRawSecretPattern(snapshot.localSyncCommand)) {
    throw new Error("보안 가드 차단: 명령 안내 문자열에 원문 시크릿 패턴이 감지되었습니다.");
  }
  for (const entry of snapshot.entries) {
    assertMetadataOnlyEntry(entry);
  }
  for (const derived of snapshot.derivedConstants) {
    const joined = `${derived.envName} ${derived.derivedValue} ${derived.derivedFrom} ${derived.reasonKo}`;
    if (containsRawSecretPattern(joined)) {
      throw new Error(`보안 가드 차단('${derived.envName}'): 자동 파생 상수에 원문 시크릿 패턴이 감지되었습니다.`);
    }
  }
  for (const redundantKey of snapshot.redundantEnvKeys) {
    if (containsRawSecretPattern(redundantKey)) {
      throw new Error("보안 가드 차단: 불필요 변수 이름 목록에 원문 시크릿 패턴이 감지되었습니다.");
    }
  }
  return snapshot;
}

export function validateMetadataOnlySnapshot(snapshot: DeploySecretMapSnapshot): MetadataValidationResult {
  try {
    return { ok: true, snapshot: assertMetadataOnlySnapshot(snapshot) };
  } catch (error) {
    return {
      ok: false,
      reasonKo: error instanceof Error ? error.message : "보안 가드 검증에 실패했습니다.",
    };
  }
}

export function filterSecretMapEntries(
  entries: readonly SecretMapEntryMetadata[],
  criteria: SecretMapFilterCriteria,
): readonly SecretMapEntryMetadata[] {
  const normalizedQuery = criteria.query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (criteria.maskedOnly && !entry.maskedByPlatform) return false;
    if (criteria.tab === "required-cloud-deploy" && entry.tier !== "required-cloud-deploy") return false;
    if (criteria.tab === "required-api-runtime" && entry.tier !== "required-api-runtime") return false;
    if (criteria.tab === "optional" && entry.tier !== "optional-oauth" && entry.tier !== "optional-local-ai-3d") {
      return false;
    }
    if (criteria.tab === "derived-no-env-needed") return false;
    if (!normalizedQuery) return true;
    const haystack = [
      entry.envName,
      entry.purposeKo,
      entry.canonicalVault,
      ...entry.syncedDestinations,
      ...entry.neverUploadTo,
      entry.reissueConsoleUrl,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function filterDerivedConstants(
  constants: readonly DerivedConstantMetadata[],
  query: string,
): readonly DerivedConstantMetadata[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return constants;
  return constants.filter((item) =>
    `${item.envName} ${item.derivedValue} ${item.derivedFrom} ${item.reasonKo}`
      .toLowerCase()
      .includes(normalizedQuery),
  );
}

export function computeDeploySecretMapSummary(snapshot: DeploySecretMapSnapshot): DeploySecretMapSummary {
  const requiredCloud = snapshot.entries.filter((e) => e.cloudDeployNeeded);
  const requiredRuntime = snapshot.entries.filter((e) => e.tier === "required-api-runtime");

  const isCloudEntryReady = (entry: SecretMapEntryMetadata): boolean => {
    if (entry.githubSyncStatus === "synced") return true;
    if (entry.githubSyncStatus === "missing") return false;
    return entry.localStatus === "present";
  };

  const requiredCloudReadyCount = requiredCloud.filter(isCloudEntryReady).length;
  const requiredCloudTotalCount = requiredCloud.length;
  const cloudDeployReadinessPercent = requiredCloudTotalCount === 0
    ? 100
    : Math.round((requiredCloudReadyCount / requiredCloudTotalCount) * 100);

  const requiredRuntimeReadyCount = requiredRuntime.filter((e) => e.localStatus === "present").length;
  const requiredRuntimeTotalCount = requiredRuntime.length;

  const byEnv = new Map(snapshot.entries.map((entry) => [entry.envName, entry]));
  const alerts: SecretDriftAlert[] = [];
  const checkedPairs = new Set<string>();

  for (const entry of snapshot.entries) {
    if (entry.pairedWith && byEnv.has(entry.pairedWith)) {
      const pairKey = [entry.envName, entry.pairedWith].sort().join("|");
      if (!checkedPairs.has(pairKey)) {
        checkedPairs.add(pairKey);
        const mate = byEnv.get(entry.pairedWith);
        if (
          mate
          && entry.localStatus === "present"
          && mate.localStatus === "present"
          && entry.fingerprint
          && mate.fingerprint
          && entry.fingerprint !== mate.fingerprint
        ) {
          alerts.push({
            id: `pair-${pairKey}`,
            severity: "error",
            code: "pair-fingerprint-mismatch",
            envNames: [entry.envName, mate.envName],
            messageKo: `${entry.envName}(${entry.fingerprint})와 ${mate.envName}(${mate.fingerprint}) 짝 지문이 다릅니다. 동기화하지 않으면 /api/* 403 오류가 발생합니다.`,
            recommendedCommand: snapshot.localSyncCommand,
          });
        }
      }
    }

    if (entry.cloudDeployNeeded && entry.githubSyncStatus === "missing") {
      alerts.push({
        id: `gh-missing-${entry.id}`,
        severity: "warn",
        code: "github-sync-drift",
        envNames: [entry.envName],
        messageKo: `클라우드 필수 키 ${entry.envName}가 GitHub production-deploy에 동기화되지 않았습니다.`,
        recommendedCommand: entry.oneLineSyncCommand,
      });
    } else if (entry.cloudDeployNeeded && snapshot.mode === "local-vault-linked" && entry.localStatus !== "present") {
      alerts.push({
        id: `local-missing-${entry.id}`,
        severity: "warn",
        code: "required-cloud-missing",
        envNames: [entry.envName],
        messageKo: `로컬 저장소에서 클라우드 필수 키 ${entry.envName}가 비어 있거나 플레이스홀더 상태입니다.`,
        recommendedCommand: entry.oneLineSyncCommand,
      });
    }

    if (
      typeof entry.rotationDays === "number"
      && typeof entry.rotationAgeDays === "number"
      && entry.rotationAgeDays >= entry.rotationDays - 14
    ) {
      const remaining = Math.max(0, entry.rotationDays - entry.rotationAgeDays);
      alerts.push({
        id: `rotation-${entry.id}`,
        severity: remaining <= 3 ? "error" : "warn",
        code: "rotation-expiring",
        envNames: [entry.envName],
        messageKo: `${entry.envName} 키 만료까지 ${remaining}일 남았습니다(${entry.rotationAgeDays}/${entry.rotationDays}일 경과).`,
        recommendedCommand: entry.oneLineSyncCommand,
      });
    }
  }

  if (snapshot.redundantEnvKeys.length > 0) {
    alerts.push({
      id: "redundant-envs",
      severity: "warn",
      code: "redundant-env-present",
      envNames: snapshot.redundantEnvKeys,
      messageKo: `불필요·퇴역 환경변수 ${snapshot.redundantEnvKeys.length}건(${snapshot.redundantEnvKeys.slice(0, 3).join(", ")})을 정리해 최소 env 구성을 유지하세요.`,
      recommendedCommand: "node scripts/deploy-secrets-map.mjs --json",
    });
  }

  const urgentAlert = alerts.find((a) => a.severity === "error") ?? alerts.find((a) => a.severity === "warn");

  return {
    requiredCloudReadyCount,
    requiredCloudTotalCount,
    cloudDeployReadinessPercent,
    requiredRuntimeReadyCount,
    requiredRuntimeTotalCount,
    derivedEliminatedEnvCount: snapshot.derivedConstants.length,
    maskedVaultOnlyCount: snapshot.entries.filter((e) => e.maskedByPlatform).length,
    driftAlerts: alerts,
    recommendedNextCommand: urgentAlert ? urgentAlert.recommendedCommand : snapshot.cloudDeployCommand,
  };
}

export const DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT: DeploySecretMapSnapshot = Object.freeze<DeploySecretMapSnapshot>({
  schemaVersion: "toonstudio.secret-lineage-registry.v1",
  updatedAt: "2026-12-01",
  mode: "cloud-zero-env",
  cloudDeployCommand: "gh workflow run cloud-production-deploy.yml -f mode=smart-release",
  localSyncCommand: "pnpm run deploy:auth:sync",
  redundantEnvKeys: [],
  derivedConstants: [
    {
      id: "derived-web-url",
      envName: "WEB_APP_BASE_URL",
      derivedValue: "https://www.toonstudio.cloud",
      tier: "derived-no-env-needed",
      derivedFrom: "deploy/DEPLOY_MANIFEST.json",
      reasonKo: "정본 웹 주소는 매니페스트에 고정되어 별도 env를 만들지 않는다.",
    },
    {
      id: "derived-core-api-origin",
      envName: "CORE_API_ORIGIN",
      derivedValue: "https://toonstudio-api.onpod.ai",
      tier: "derived-no-env-needed",
      derivedFrom: "deploy/DEPLOY_MANIFEST.json",
      reasonKo: "서울 onpod Core API 주소는 매니페스트·워크플로에서 자동 파생된다.",
    },
    {
      id: "derived-r2-bucket",
      envName: "CLOUDFLARE_R2_BUCKET",
      derivedValue: "toonspectrum-public-assets",
      tier: "derived-no-env-needed",
      derivedFrom: "deploy/cloudflare-static/wrangler.jsonc",
      reasonKo: "R2 버킷명은 wrangler.jsonc 정본에서 자동 파생된다.",
    },
    {
      id: "derived-ghcr-repository",
      envName: "CORE_API_IMAGE_REPOSITORY",
      derivedValue: "ghcr.io/blue45f/toonspectrum-core-api",
      tier: "derived-no-env-needed",
      derivedFrom: "deploy/DEPLOY_MANIFEST.json",
      reasonKo: "불변 GHCR 이미지 저장소는 매니페스트에서 자동 파생된다.",
    },
    {
      id: "derived-onpod-region",
      envName: "ONPOD_REGION",
      derivedValue: "seoul",
      tier: "derived-no-env-needed",
      derivedFrom: "deploy/DEPLOY_MANIFEST.json",
      reasonKo: "서울 리전 상수는 매니페스트에서 자동 파생된다.",
    },
    {
      id: "derived-db-role-mode",
      envName: "DATABASE_RUNTIME_ROLE_MODE",
      derivedValue: "single-owner",
      tier: "derived-no-env-needed",
      derivedFrom: "config/deployment/environment-contract.json",
      reasonKo: "onpod-current 프로필 계약에서 고정되는 비비밀 런타임 모드다.",
    },
  ],
  entries: [
    {
      id: "cloudflare-account-id",
      envName: "CLOUDFLARE_ACCOUNT_ID",
      tier: "required-cloud-deploy",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy"],
      neverUploadTo: ["git"],
      cloudDeployNeeded: true,
      maskedByPlatform: false,
      reissueConsoleUrl: "https://dash.cloudflare.com/",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "Cloudflare 정적 웹·R2·Worker 배포 대상 계정 식별자(32자리 16진수)",
      localStatus: "present",
      fingerprint: "fp:1a2b3c4d",
      githubSyncStatus: "synced",
    },
    {
      id: "cloudflare-api-token",
      envName: "CLOUDFLARE_API_TOKEN",
      tier: "required-cloud-deploy",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy"],
      neverUploadTo: ["git", "onpod:toonstudio-api"],
      cloudDeployNeeded: true,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://dash.cloudflare.com/profile/api-tokens",
      oneLineSyncCommand: "pnpm run deploy:auth -- --set-cloudflare-token && pnpm run deploy:auth:sync",
      purposeKo: "GitHub Actions 비대화형 Cloudflare 정적 웹·R2·Apex 배포 토큰",
      localStatus: "present",
      fingerprint: "fp:2b3c4d5e",
      githubSyncStatus: "synced",
    },
    {
      id: "onpod-deploy-token",
      envName: "ONPOD_DEPLOY_TOKEN",
      tier: "required-cloud-deploy",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy"],
      neverUploadTo: ["git", "cloudflare-workers"],
      cloudDeployNeeded: true,
      maskedByPlatform: true,
      rotationDays: 90,
      rotationAgeDays: 15,
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "pnpm run deploy:auth -- --provision-onpod-key && pnpm run deploy:auth:sync",
      purposeKo: "toonstudio-api 단일 앱 범위 제한 배포 키(90일 만료·DB 권한 없음)",
      localStatus: "present",
      fingerprint: "fp:b1481287",
      githubSyncStatus: "synced",
    },
    {
      id: "onpod-api-env-json",
      envName: "ONPOD_API_ENV_JSON",
      tier: "required-cloud-deploy",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy", "onpod:toonstudio-api"],
      neverUploadTo: ["git", "cloudflare-workers"],
      cloudDeployNeeded: true,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "DATABASE_URL을 제외한 서울 onpod Core API 런타임 환경변수 번들",
      localStatus: "present",
      fingerprint: "fp:4d5e6f7a",
      githubSyncStatus: "synced",
    },
    {
      id: "core-origin-secret",
      envName: "CORE_ORIGIN_SECRET",
      tier: "required-cloud-deploy",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["github-env:production-deploy", "cloudflare-worker:toonspectrum-web"],
      neverUploadTo: ["git"],
      cloudDeployNeeded: true,
      maskedByPlatform: true,
      pairedWith: "CLOUDFLARE_EDGE_ORIGIN_SECRET",
      reissueConsoleUrl: "https://dash.cloudflare.com/",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "정적 Worker↔Core API 신뢰 출처 증명 32바이트 짝 시크릿",
      localStatus: "present",
      fingerprint: "fp:5e6f7a8b",
      githubSyncStatus: "synced",
    },
    {
      id: "onpod-token",
      envName: "ONPOD_TOKEN",
      tier: "required-api-runtime",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["local-cli:onpod"],
      neverUploadTo: ["github-actions", "git", "cloudflare-workers"],
      cloudDeployNeeded: false,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "pnpm run deploy:auth -- --provision-onpod-key",
      purposeKo: "로컬 onpod CLI·MCP 전권 토큰(GitHub Actions 업로드 절대 금지)",
      localStatus: "present",
      fingerprint: "fp:6f7a8b9c",
      githubSyncStatus: "not-applicable",
    },
    {
      id: "database-url",
      envName: "DATABASE_URL",
      tier: "required-api-runtime",
      canonicalVault: "onpod-runtime-generated",
      syncedDestinations: ["onpod:toonstudio-api"],
      neverUploadTo: ["github-actions", "git", "cloudflare-workers"],
      cloudDeployNeeded: false,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "onpod db status toonstudio-db",
      purposeKo: "서울 onpod PostgreSQL 17 내부 DSN(onpod 자체 관리·CI 동기화 금지)",
      localStatus: "present",
      fingerprint: "fp:7a8b9c0d",
      githubSyncStatus: "not-applicable",
    },
    {
      id: "cloudflare-edge-origin-secret",
      envName: "CLOUDFLARE_EDGE_ORIGIN_SECRET",
      tier: "required-api-runtime",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["onpod:toonstudio-api"],
      neverUploadTo: ["git"],
      cloudDeployNeeded: false,
      maskedByPlatform: true,
      pairedWith: "CORE_ORIGIN_SECRET",
      reissueConsoleUrl: "https://console.onpod.ai/",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "Core API 엣지 출처 검증 시크릿(CORE_ORIGIN_SECRET과 동일 지문 필수)",
      localStatus: "present",
      fingerprint: "fp:5e6f7a8b",
      githubSyncStatus: "not-applicable",
    },
    {
      id: "vite-kakao-javascript-key",
      envName: "VITE_KAKAO_JAVASCRIPT_KEY",
      tier: "optional-oauth",
      canonicalVault: ".env.production.local",
      syncedDestinations: ["github-env:production-deploy", "cloudflare-static:build"],
      neverUploadTo: ["git"],
      cloudDeployNeeded: false,
      maskedByPlatform: false,
      reissueConsoleUrl: "https://developers.kakao.com/console/app",
      oneLineSyncCommand: "pnpm run deploy:auth:sync",
      purposeKo: "브라우저 카카오톡 공유 SDK 공개 JavaScript 키(선택)",
      localStatus: "present",
      fingerprint: "fp:8b9c0d1e",
      githubSyncStatus: "synced",
    },
    {
      id: "meshy-api-key",
      envName: "MESHY_API_KEY",
      tier: "optional-local-ai-3d",
      canonicalVault: ".env.local",
      syncedDestinations: ["local-dev:3d-mcp"],
      neverUploadTo: ["github-actions", "git", "cloudflare-workers"],
      cloudDeployNeeded: false,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://www.meshy.ai/api",
      oneLineSyncCommand: "pnpm run deploy:info",
      purposeKo: "선택형 Meshy 3D 로컬 MCP 키(기본 2D→3D는 키 없이 온디바이스 Lift3D 동작)",
      localStatus: "missing",
      fingerprint: null,
      githubSyncStatus: "not-applicable",
    },
    {
      id: "anthropic-api-key",
      envName: "ANTHROPIC_API_KEY",
      tier: "optional-local-ai-3d",
      canonicalVault: ".env.infrastructure.local",
      syncedDestinations: ["local-dev", "onpod:toonstudio-api"],
      neverUploadTo: ["github-actions", "git", "cloudflare-workers"],
      cloudDeployNeeded: false,
      maskedByPlatform: true,
      reissueConsoleUrl: "https://console.anthropic.com/settings/keys",
      oneLineSyncCommand: "pnpm run deploy:info",
      purposeKo: "선택형 고성능 텍스트 AI 보조 키(GitHub Actions 업로드 금지)",
      localStatus: "missing",
      fingerprint: null,
      githubSyncStatus: "not-applicable",
    },
  ],
});
