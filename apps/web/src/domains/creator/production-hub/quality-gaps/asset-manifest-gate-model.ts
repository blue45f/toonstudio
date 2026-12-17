/**
 * 자산 매니페스트 + 자동 검증 게이트 — 순수 판정 모델.
 *
 * 출고 패키지에 들어갈 자산을 목록(매니페스트)으로 고정하고, 각 항목의 해시·
 * 크기·형식·권리 상태를 기계적으로 검증해 통과/경고/차단을 판정한다. 파일을
 * 읽거나 해시를 계산하지 않는다 — 재료는 어댑터가 채우고, 재료가 없으면
 * 통과로 치지 않고 문제로 올린다.
 *
 * 권리 미검증(unverified)을 차단할지 경고로 둘지는 정책 입력이다. 다만 사용이
 * 제한된 자산(restricted)은 정책과 무관하게 항상 차단한다.
 */
import type { BilingualLabel } from "../production-labels";

/** verified=권리 확인됨 · unverified=미검증 · restricted=사용 제한됨 */
export type AssetRightsStatus = "verified" | "unverified" | "restricted";

export const ASSET_RIGHTS_STATUS_LABELS: Readonly<Record<AssetRightsStatus, BilingualLabel>> =
  Object.freeze({
    verified: { ko: "권리 확인됨", en: "Rights verified" },
    unverified: { ko: "권리 미검증", en: "Rights unverified" },
    restricted: { ko: "사용 제한됨", en: "Use restricted" },
  });

export interface AssetManifestEntry {
  readonly id: string;
  /** 패키지 안 경로 또는 파일명. 중복 판정의 기준이다. */
  readonly path: string;
  /** 내용 해시. 모르면 undefined — 해시 요구 정책에서는 문제로 올라간다. */
  readonly hash?: string;
  readonly sizeBytes?: number;
  /** 확장자·형식 표기(예: "png", ".PNG"). 대소문자·앞점은 정규화해 비교한다. */
  readonly format?: string;
  readonly rightsStatus: AssetRightsStatus;
}

/** 권리 미검증을 어떻게 다룰지. 기본값은 차단이다. */
export type UnverifiedRightsPolicy = "block" | "warn";

export interface AssetGatePolicy {
  readonly unverifiedRights: UnverifiedRightsPolicy;
  /** 허용 형식 목록. 비어 있거나 없으면 형식 제한을 걸지 않는다. */
  readonly allowedFormats?: readonly string[];
  /** 항목 하나의 최대 크기. 없으면 크기 상한을 걸지 않는다. */
  readonly maxSizeBytes?: number;
  /** 해시 필수 여부. 기본 true. */
  readonly requireHash?: boolean;
  /** 크기 필수 여부. 기본 true. */
  readonly requireSize?: boolean;
}

export const DEFAULT_ASSET_GATE_POLICY: AssetGatePolicy = Object.freeze({
  unverifiedRights: "block",
  requireHash: true,
  requireSize: true,
});

export type AssetGateIssueCode =
  | "empty-manifest"
  | "missing-id"
  | "missing-path"
  | "missing-asset"
  | "duplicate-id"
  | "duplicate-path"
  | "duplicate-hash"
  | "missing-hash"
  | "missing-size"
  | "invalid-size"
  | "size-over-limit"
  | "missing-format"
  | "unsupported-format"
  | "rights-unverified"
  | "rights-restricted";

export type AssetGateIssueSeverity = "block" | "warn";

export interface AssetGateIssue {
  readonly code: AssetGateIssueCode;
  readonly severity: AssetGateIssueSeverity;
  /** 문제가 붙은 자산 id. 매니페스트 전체 문제면 undefined. */
  readonly assetId?: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/** pass=통과 · warn=경고 있음(진행 가능) · block=차단(진행 불가) */
export type AssetGateVerdict = "pass" | "warn" | "block";

export const ASSET_GATE_VERDICT_LABELS: Readonly<Record<AssetGateVerdict, BilingualLabel>> =
  Object.freeze({
    pass: { ko: "통과", en: "Pass" },
    warn: { ko: "경고", en: "Warning" },
    block: { ko: "차단", en: "Blocked" },
  });

export interface AssetGateResult {
  readonly verdict: AssetGateVerdict;
  readonly canProceed: boolean;
  readonly issues: readonly AssetGateIssue[];
  readonly totalEntries: number;
  readonly blockIssueCount: number;
  readonly warnIssueCount: number;
  /** 기대 목록에 있는데 매니페스트에 없는 자산 id. */
  readonly missingAssetIds: readonly string[];
  readonly duplicateIds: readonly string[];
  readonly duplicatePaths: readonly string[];
}

function normalizeFormat(format: string | undefined): string | undefined {
  if (format === undefined) return undefined;
  const normalized = format.trim().toLowerCase().replace(/^\.+/, "");
  return normalized.length > 0 ? normalized : undefined;
}

function normalizeHash(hash: string | undefined): string | undefined {
  if (hash === undefined) return undefined;
  const normalized = hash.trim().toLowerCase();
  return normalized.length > 0 ? normalized : undefined;
}

function duplicatedValues(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicated.add(value);
    else seen.add(value);
  }
  return [...duplicated];
}

/**
 * 매니페스트를 검증한다.
 * - expectedAssetIds를 주면 누락 자산을 차단 문제로 올린다. 주지 않으면 누락은
 *   판정하지 않는다(기대 목록을 지어내지 않는다).
 * - 빈 id·경로와 id·경로 중복은 차단, 같은 해시(같은 내용 재사용 가능)는 경고다.
 * - 빈 매니페스트는 통과가 아니라 차단이다(검증할 자산이 없는 출고는 막는다).
 */
export function evaluateAssetManifestGate(
  entries: readonly AssetManifestEntry[],
  policy: AssetGatePolicy = DEFAULT_ASSET_GATE_POLICY,
  expectedAssetIds?: readonly string[],
): AssetGateResult {
  const issues: AssetGateIssue[] = [];
  const requireHash = policy.requireHash ?? true;
  const requireSize = policy.requireSize ?? true;
  const allowedFormats = (policy.allowedFormats ?? [])
    .map((format) => normalizeFormat(format))
    .filter((format): format is string => format !== undefined);

  if (entries.length === 0) {
    issues.push({
      code: "empty-manifest",
      severity: "block",
      detail: {
        ko: "매니페스트에 자산이 하나도 없어요.",
        en: "The manifest contains no assets.",
      },
      detailValues: {},
    });
  }

  const entryIds = new Set(entries.map((entry) => entry.id));
  const missingAssetIds = expectedAssetIds
    ? [...new Set(expectedAssetIds.filter((id) => !entryIds.has(id)))]
    : [];
  for (const assetId of missingAssetIds) {
    issues.push({
      code: "missing-asset",
      severity: "block",
      assetId,
      detail: {
        ko: "기대 자산이 매니페스트에 없어요: {assetId}",
        en: "Expected asset is missing from the manifest: {assetId}",
      },
      detailValues: { assetId },
    });
  }

  // 빈 값끼리의 겹침은 중복이 아니라 아래 missing-id/missing-path로만 알린다.
  const duplicateIds = duplicatedValues(
    entries.map((entry) => entry.id).filter((id) => id.trim().length > 0),
  );
  for (const assetId of duplicateIds) {
    issues.push({
      code: "duplicate-id",
      severity: "block",
      assetId,
      detail: {
        ko: "자산 id가 중복됐어요: {assetId}",
        en: "Duplicate asset id: {assetId}",
      },
      detailValues: { assetId },
    });
  }

  const duplicatePaths = duplicatedValues(
    entries.map((entry) => entry.path.trim()).filter((path) => path.length > 0),
  );
  for (const path of duplicatePaths) {
    issues.push({
      code: "duplicate-path",
      severity: "block",
      detail: {
        ko: "자산 경로가 중복됐어요: {path}",
        en: "Duplicate asset path: {path}",
      },
      detailValues: { path },
    });
  }

  const knownHashes = entries
    .map((entry) => normalizeHash(entry.hash))
    .filter((hash): hash is string => hash !== undefined);
  for (const hash of duplicatedValues(knownHashes)) {
    issues.push({
      code: "duplicate-hash",
      severity: "warn",
      detail: {
        ko: "같은 내용 해시의 자산이 여럿이에요: {hash}",
        en: "Multiple assets share the same content hash: {hash}",
      },
      detailValues: { hash },
    });
  }

  for (const entry of entries) {
    const assetId = entry.id.trim().length > 0 ? entry.id : undefined;
    if (assetId === undefined) {
      issues.push({
        code: "missing-id",
        severity: "block",
        detail: {
          ko: "자산 id가 비어 있는 항목이 있어요.",
          en: "An entry has an empty asset id.",
        },
        detailValues: {},
      });
    }
    if (entry.path.trim().length === 0) {
      issues.push({
        code: "missing-path",
        severity: "block",
        ...(assetId !== undefined ? { assetId } : {}),
        detail: {
          ko: "자산 경로가 비어 있는 항목이 있어요.",
          en: "An entry has an empty asset path.",
        },
        detailValues: {},
      });
    }

    if (requireHash && normalizeHash(entry.hash) === undefined) {
      issues.push({
        code: "missing-hash",
        severity: "block",
        assetId: entry.id,
        detail: {
          ko: "해시가 없어요: {path}",
          en: "Missing hash: {path}",
        },
        detailValues: { path: entry.path },
      });
    }

    if (entry.sizeBytes === undefined) {
      if (requireSize) {
        issues.push({
          code: "missing-size",
          severity: "block",
          assetId: entry.id,
          detail: {
            ko: "크기를 알 수 없어요: {path}",
            en: "Missing size: {path}",
          },
          detailValues: { path: entry.path },
        });
      }
    } else if (!Number.isInteger(entry.sizeBytes) || entry.sizeBytes <= 0) {
      issues.push({
        code: "invalid-size",
        severity: "block",
        assetId: entry.id,
        detail: {
          ko: "크기가 올바르지 않아요: {path}",
          en: "Invalid size: {path}",
        },
        detailValues: { path: entry.path },
      });
    } else if (policy.maxSizeBytes !== undefined && entry.sizeBytes > policy.maxSizeBytes) {
      issues.push({
        code: "size-over-limit",
        severity: "block",
        assetId: entry.id,
        detail: {
          ko: "크기 상한을 넘었어요: {path}",
          en: "Size exceeds the limit: {path}",
        },
        detailValues: { path: entry.path },
      });
    }

    const format = normalizeFormat(entry.format);
    if (format === undefined) {
      issues.push({
        code: "missing-format",
        severity: "warn",
        assetId: entry.id,
        detail: {
          ko: "형식 표기가 없어요: {path}",
          en: "Missing format: {path}",
        },
        detailValues: { path: entry.path },
      });
    } else if (allowedFormats.length > 0 && !allowedFormats.includes(format)) {
      issues.push({
        code: "unsupported-format",
        severity: "block",
        assetId: entry.id,
        detail: {
          ko: "허용되지 않은 형식이에요: {path} ({format})",
          en: "Unsupported format: {path} ({format})",
        },
        detailValues: { path: entry.path, format },
      });
    }

    if (entry.rightsStatus === "restricted") {
      issues.push({
        code: "rights-restricted",
        severity: "block",
        assetId: entry.id,
        detail: {
          ko: "사용이 제한된 자산이에요: {path}",
          en: "Use of this asset is restricted: {path}",
        },
        detailValues: { path: entry.path },
      });
    } else if (entry.rightsStatus === "unverified") {
      issues.push({
        code: "rights-unverified",
        severity: policy.unverifiedRights,
        assetId: entry.id,
        detail: {
          ko: "권리가 검증되지 않은 자산이에요: {path}",
          en: "Rights are unverified for this asset: {path}",
        },
        detailValues: { path: entry.path },
      });
    }
  }

  const blockIssueCount = issues.filter((issue) => issue.severity === "block").length;
  const warnIssueCount = issues.length - blockIssueCount;
  const verdict: AssetGateVerdict =
    blockIssueCount > 0 ? "block" : warnIssueCount > 0 ? "warn" : "pass";

  return {
    verdict,
    canProceed: verdict !== "block",
    issues,
    totalEntries: entries.length,
    blockIssueCount,
    warnIssueCount,
    missingAssetIds,
    duplicateIds,
    duplicatePaths,
  };
}

/** 자산 하나의 문제만 골라 본다(항목별 배지용). 전체 문제(assetId 없음)는 제외한다. */
export function assetGateIssuesFor(
  result: AssetGateResult,
  assetId: string,
): readonly AssetGateIssue[] {
  return result.issues.filter((issue) => issue.assetId === assetId);
}
