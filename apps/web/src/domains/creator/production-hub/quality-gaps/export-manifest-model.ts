/**
 * 내보내기 매니페스트·체크섬 + 복원 드라이런 — 순수 판정 모델.
 *
 * 내보낸 묶음(원고·이미지·설정 파일 등)이 나중에 온전한지 확인할 수 있도록,
 * 파일 목록·크기·체크섬을 매니페스트로 고정하고, 실제 파일 목록과 대조해
 * 누락·크기 불일치·체크섬 불일치·여분 파일을 가려낸다. 체크섬은 이 모델이
 * 계산하지 않는다 — 호출자가 준 해시 값을 비교만 한다(입력 해시 비교).
 * 알고리즘이 다르면 "불일치"가 아니라 "비교 불가"로 남긴다.
 *
 * 복원은 실행하지 않는다. planRestoreDryRun은 무엇이 복원되고 무엇이 왜
 * 막히는지 계획과 차단 사유만 돌려준다(executed는 항상 false).
 *
 * 재료가 없으면 지어내지 않는다: 체크섬이 없는 항목은 검증 통과로 치지 않고,
 * 여유 공간을 모르면 용량 검사를 통과로 치지 않는다.
 */
import type { BilingualLabel } from "../production-labels";

/** 체크섬 한 건. value는 호출자가 계산한 해시 문자열이다. */
export interface ExportChecksum {
  /** 해시 알고리즘 이름(예: "sha-256"). 비교는 같은 알고리즘끼리만 한다. */
  readonly algorithm: string;
  readonly value: string;
}

export interface ExportManifestEntry {
  /** 묶음 안 상대 경로. 절대 경로나 ".." 탈출 경로는 허용하지 않는다. */
  readonly path: string;
  readonly sizeBytes: number;
  readonly checksum?: ExportChecksum;
  /** 파일 종류 표시(예: "manuscript", "image"). 집계에만 쓴다. */
  readonly kind?: string;
}

export interface ExportManifest {
  readonly id: string;
  /** 내보낸 시각(ISO 문자열). 호출자가 제공한다 — 모델이 시계를 읽지 않는다. */
  readonly createdAt?: string;
  readonly entries: readonly ExportManifestEntry[];
}

export type ManifestIssueCode =
  | "empty-path"
  | "absolute-path"
  | "path-traversal"
  | "duplicate-path"
  | "invalid-size"
  | "empty-checksum";

export interface ManifestIssue {
  readonly code: ManifestIssueCode;
  readonly path?: string;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

/** 경로를 비교용으로 정규화한다: 역슬래시→슬래시, 앞뒤 공백·"./" 제거. */
export function normalizeExportPath(path: string): string {
  // 이미 정규형인 경로는 정규식 치환을 건너뛴다. 검증·대조가 항목마다
  // 같은 경로를 여러 번 정규화하므로 흔한 경우의 비용을 줄인다.
  if (
    !path.includes("\\") &&
    !path.includes("//") &&
    !path.startsWith("./") &&
    path.trim() === path
  ) {
    return path;
  }
  let normalized = path.trim().replace(/\\/g, "/");
  while (normalized.startsWith("./")) normalized = normalized.slice(2);
  return normalized.replace(/\/{2,}/g, "/");
}

function pathIssue(normalized: string): ManifestIssueCode | null {
  if (!normalized) return "empty-path";
  if (normalized.startsWith("/") || /^[a-zA-Z]:\//.test(normalized)) return "absolute-path";
  if (normalized.split("/").includes("..")) return "path-traversal";
  return null;
}

const PATH_ISSUE_DETAIL: Readonly<Record<ManifestIssueCode, BilingualLabel>> = Object.freeze({
  "empty-path": { ko: "경로가 비어 있는 항목이 있어요.", en: "An entry has an empty path." },
  "absolute-path": { ko: "절대 경로는 매니페스트에 넣을 수 없어요.", en: "Absolute paths are not allowed in a manifest." },
  "path-traversal": { ko: "\"..\"로 묶음 밖을 가리키는 경로는 허용하지 않아요.", en: "Paths escaping the bundle with \"..\" are not allowed." },
  "duplicate-path": { ko: "같은 경로가 두 번 들어 있어요.", en: "The same path appears twice." },
  "invalid-size": { ko: "파일 크기는 0 이상의 숫자여야 해요.", en: "File size must be a number of 0 or more." },
  "empty-checksum": { ko: "체크섬 알고리즘·값이 비어 있어요.", en: "Checksum algorithm or value is empty." },
});

/** 매니페스트 정의 자체의 오류를 모은다. 체크섬이 없는 항목은 오류가 아니다(검증 단계에서 드러난다). */
export function validateExportManifest(manifest: ExportManifest): readonly ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const seen = new Set<string>();
  for (const entry of manifest.entries) {
    const normalized = normalizeExportPath(entry.path);
    const code = pathIssue(normalized);
    if (code) {
      issues.push({ code, path: entry.path, detail: PATH_ISSUE_DETAIL[code], detailValues: {} });
      continue;
    }
    if (seen.has(normalized)) {
      issues.push({ code: "duplicate-path", path: normalized, detail: PATH_ISSUE_DETAIL["duplicate-path"], detailValues: {} });
    }
    seen.add(normalized);
    if (typeof entry.sizeBytes !== "number" || !Number.isFinite(entry.sizeBytes) || entry.sizeBytes < 0) {
      issues.push({ code: "invalid-size", path: normalized, detail: PATH_ISSUE_DETAIL["invalid-size"], detailValues: {} });
    }
    if (entry.checksum && (!entry.checksum.algorithm.trim() || !entry.checksum.value.trim())) {
      issues.push({ code: "empty-checksum", path: normalized, detail: PATH_ISSUE_DETAIL["empty-checksum"], detailValues: {} });
    }
  }
  return issues;
}

export interface BuiltExportManifest {
  readonly manifest: ExportManifest;
  readonly issues: readonly ManifestIssue[];
  readonly totalBytes: number;
  readonly fileCount: number;
  /** 알고리즘·값이 모두 기록된 체크섬 항목 수. 전체와 다르면 그만큼 검증이 약하다. */
  readonly checksummedCount: number;
  readonly bytesByKind: Readonly<Record<string, number>>;
}

/**
 * 파일 목록에서 매니페스트를 만든다. 경로는 정규화하고 경로순으로 정렬해
 * 같은 입력이면 같은 매니페스트가 나오게 한다. 잘못된 항목은 버리지 않고
 * issues에 남긴 채 그대로 담는다 — 조용히 빠뜨리는 것보다 드러내는 쪽이 낫다.
 */
export function buildExportManifest(
  id: string,
  entries: readonly ExportManifestEntry[],
  createdAt?: string,
): BuiltExportManifest {
  const normalizedEntries = entries
    .map((entry) => ({ ...entry, path: normalizeExportPath(entry.path) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const manifest: ExportManifest = {
    id,
    ...(createdAt !== undefined ? { createdAt } : {}),
    entries: normalizedEntries,
  };
  const bytesByKind: Record<string, number> = {};
  let totalBytes = 0;
  let checksummedCount = 0;
  for (const entry of normalizedEntries) {
    if (Number.isFinite(entry.sizeBytes) && entry.sizeBytes >= 0) {
      totalBytes += entry.sizeBytes;
      const kind = entry.kind ?? "unspecified";
      bytesByKind[kind] = (bytesByKind[kind] ?? 0) + entry.sizeBytes;
    }
    if (entry.checksum?.algorithm.trim() && entry.checksum.value.trim()) checksummedCount += 1;
  }
  return {
    manifest,
    issues: validateExportManifest(manifest),
    totalBytes,
    fileCount: normalizedEntries.length,
    checksummedCount,
    bytesByKind,
  };
}

/** 실제 파일 한 건의 관측값. 체크섬은 호출자가 같은 방식으로 계산해 준다. */
export interface ActualExportFile {
  readonly path: string;
  readonly sizeBytes: number;
  readonly checksum?: ExportChecksum;
}

export type ManifestFileStatus =
  | "ok"
  | "missing"
  | "duplicate"
  | "size-mismatch"
  | "checksum-mismatch"
  | "checksum-unverifiable"
  | "extra";

export interface ManifestFileResult {
  readonly path: string;
  readonly status: ManifestFileStatus;
  readonly expectedSizeBytes?: number;
  readonly actualSizeBytes?: number;
  /** 표시 문구 템플릿. 동적 값은 detailValues로 따로 건넨다. */
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface ExportManifestVerification {
  readonly manifestId: string;
  readonly manifestIssues: readonly ManifestIssue[];
  readonly files: readonly ManifestFileResult[];
  readonly okCount: number;
  readonly missingPaths: readonly string[];
  /** 실제 파일 목록에서 같은 경로가 두 번 이상 나온 경로. 어느 파일인지 정할 수 없다. */
  readonly duplicatePaths: readonly string[];
  readonly sizeMismatchPaths: readonly string[];
  readonly checksumMismatchPaths: readonly string[];
  /** 체크섬 재료가 없어 온전함을 확인할 수 없었던 경로. 통과로 세지 않는다. */
  readonly unverifiablePaths: readonly string[];
  /** 매니페스트에 없는데 실제로 있는 파일. */
  readonly extraPaths: readonly string[];
  /**
   * 묶음이 온전하다고 말할 수 있는지: 매니페스트가 비어 있지 않고 오류가
   * 없으며, 누락·실제 파일 중복·불일치·검증 불가 없음. 여분 파일 하나는 온전함을 깨지 않지만
   * extraPaths에 남고, 여분 경로가 중복되면 duplicatePaths에도 남는다.
   */
  readonly intact: boolean;
}

function checksumState(
  expected: ExportChecksum | undefined,
  actual: ExportChecksum | undefined,
): "match" | "mismatch" | "unverifiable" {
  if (!expected?.value.trim() || !actual?.value.trim()) return "unverifiable";
  if (expected.algorithm.trim().toLowerCase() !== actual.algorithm.trim().toLowerCase()) return "unverifiable";
  return expected.value.trim().toLowerCase() === actual.value.trim().toLowerCase() ? "match" : "mismatch";
}

/** 매니페스트와 실제 파일 목록을 대조한다. 입력 순서를 바꾸지 않고 매니페스트 순서로 보고한다. */
export function verifyExportManifest(
  manifest: ExportManifest,
  actualFiles: readonly ActualExportFile[],
): ExportManifestVerification {
  const manifestIssues = validateExportManifest(manifest);
  const actualByPath = new Map<string, ActualExportFile>();
  // 중복 경로를 배열 includes로 확인하면 중복 파일이 많을 때 O(n²)가 된다.
  // Set 삽입 순서는 처음 중복이 발견된 순서와 같아 결과 순서는 그대로다.
  const duplicatePathSet = new Set<string>();
  for (const file of actualFiles) {
    const normalized = normalizeExportPath(file.path);
    if (actualByPath.has(normalized)) {
      // 첫 파일만 조용히 쓰면 어느 파일이 진짜인지 알 수 없는 상태가 숨는다.
      duplicatePathSet.add(normalized);
      continue;
    }
    actualByPath.set(normalized, file);
  }
  const duplicatePaths = [...duplicatePathSet];

  const files: ManifestFileResult[] = [];
  const seenExpected = new Set<string>();
  for (const entry of manifest.entries) {
    const path = normalizeExportPath(entry.path);
    if (seenExpected.has(path)) continue; // 중복은 manifestIssues에 이미 남았다.
    seenExpected.add(path);
    const actual = actualByPath.get(path);
    if (!actual) {
      files.push({
        path,
        status: "missing",
        expectedSizeBytes: entry.sizeBytes,
        detail: { ko: "매니페스트에 있는데 파일이 없어요.", en: "Listed in the manifest but the file is missing." },
        detailValues: {},
      });
      continue;
    }
    if (duplicatePathSet.has(path)) {
      files.push({
        path,
        status: "duplicate",
        expectedSizeBytes: entry.sizeBytes,
        actualSizeBytes: actual.sizeBytes,
        detail: {
          ko: "같은 경로의 실제 파일이 여럿이라 어느 파일인지 정할 수 없어요.",
          en: "Several actual files share this path, so it is unclear which one counts.",
        },
        detailValues: {},
      });
      continue;
    }
    if (actual.sizeBytes !== entry.sizeBytes) {
      files.push({
        path,
        status: "size-mismatch",
        expectedSizeBytes: entry.sizeBytes,
        actualSizeBytes: actual.sizeBytes,
        detail: {
          ko: "크기가 달라요: 기록 {recordedSizeBytes}바이트, 실제 {actualSizeBytes}바이트",
          en: "Size differs: recorded {recordedSizeBytes} bytes, actual {actualSizeBytes} bytes",
        },
        detailValues: { recordedSizeBytes: entry.sizeBytes, actualSizeBytes: actual.sizeBytes },
      });
      continue;
    }
    const state = checksumState(entry.checksum, actual.checksum);
    if (state === "mismatch") {
      files.push({
        path,
        status: "checksum-mismatch",
        expectedSizeBytes: entry.sizeBytes,
        actualSizeBytes: actual.sizeBytes,
        detail: { ko: "체크섬이 기록과 달라요. 내용이 바뀌었을 수 있어요.", en: "Checksum differs from the record; contents may have changed." },
        detailValues: {},
      });
    } else if (state === "unverifiable") {
      files.push({
        path,
        status: "checksum-unverifiable",
        expectedSizeBytes: entry.sizeBytes,
        actualSizeBytes: actual.sizeBytes,
        detail: {
          ko: "체크섬 재료가 없어 온전함을 확인할 수 없어요.",
          en: "No comparable checksum, so integrity cannot be confirmed.",
        },
        detailValues: {},
      });
    } else {
      files.push({
        path,
        status: "ok",
        expectedSizeBytes: entry.sizeBytes,
        actualSizeBytes: actual.sizeBytes,
        detail: { ko: "크기와 체크섬이 기록과 같아요.", en: "Size and checksum match the record." },
        detailValues: {},
      });
    }
  }

  const extraPaths = [...actualByPath.keys()].filter((path) => !seenExpected.has(path));
  for (const path of extraPaths) {
    const duplicated = duplicatePathSet.has(path);
    files.push({
      path,
      status: duplicated ? "duplicate" : "extra",
      actualSizeBytes: actualByPath.get(path)?.sizeBytes,
      detail: duplicated
        ? {
            ko: "매니페스트에 없는 같은 경로의 실제 파일이 여럿 있어요.",
            en: "Several actual files outside the manifest share this path.",
          }
        : { ko: "매니페스트에 없는 파일이 있어요.", en: "A file exists that is not in the manifest." },
      detailValues: {},
    });
  }

  // 상태별 경로는 한 번의 순회로 모은다(상태마다 filter로 다시 훑지 않는다).
  const missingPaths: string[] = [];
  const sizeMismatchPaths: string[] = [];
  const checksumMismatchPaths: string[] = [];
  const unverifiablePaths: string[] = [];
  let okCount = 0;
  for (const file of files) {
    if (file.status === "missing") missingPaths.push(file.path);
    else if (file.status === "size-mismatch") sizeMismatchPaths.push(file.path);
    else if (file.status === "checksum-mismatch") checksumMismatchPaths.push(file.path);
    else if (file.status === "checksum-unverifiable") unverifiablePaths.push(file.path);
    else if (file.status === "ok") okCount += 1;
  }

  return {
    manifestId: manifest.id,
    manifestIssues,
    files,
    okCount,
    missingPaths,
    duplicatePaths,
    sizeMismatchPaths,
    checksumMismatchPaths,
    unverifiablePaths,
    extraPaths,
    intact:
      manifestIssues.length === 0 &&
      manifest.entries.length > 0 &&
      missingPaths.length === 0 &&
      duplicatePaths.length === 0 &&
      sizeMismatchPaths.length === 0 &&
      checksumMismatchPaths.length === 0 &&
      unverifiablePaths.length === 0,
  };
}

export type RestoreConflictPolicy = "block" | "skip" | "overwrite-planned";

export interface RestoreDryRunOptions {
  /** 복원 대상에 이미 있는 경로들. 모르면 비워 두되, 그 경우 충돌 검사는 하지 않는다. */
  readonly existingTargetPaths?: readonly string[];
  /** 대상 여유 공간(바이트). 모르면 undefined — 용량 검사를 통과로 치지 않는다. */
  readonly availableBytes?: number;
  /** 대상에 같은 경로가 있을 때의 방침. 기본은 block(막고 알림). */
  readonly conflictPolicy?: RestoreConflictPolicy;
  /** 체크섬 검증 불가 파일을 계획에 포함할지. 기본은 포함하지 않음(false). */
  readonly allowUnverifiable?: boolean;
}

export type RestoreStepAction = "restore" | "skip" | "blocked";

export interface RestorePlanStep {
  readonly path: string;
  readonly action: RestoreStepAction;
  readonly sizeBytes: number;
  /** 사유 문구 템플릿. 동적 값은 reasonValues로 따로 건넨다. */
  readonly reason: BilingualLabel;
  readonly reasonValues: Readonly<Record<string, string | number>>;
}

/** 복원 차단 사유 한 건. detail은 템플릿이고 동적 값은 detailValues로 건넨다. */
export interface RestoreBlocker {
  readonly detail: BilingualLabel;
  readonly detailValues: Readonly<Record<string, string | number>>;
}

export interface RestoreDryRunPlan {
  readonly manifestId: string;
  /** 드라이런이므로 항상 false다. 실제 복원은 이 모델의 일이 아니다. */
  readonly executed: false;
  readonly steps: readonly RestorePlanStep[];
  readonly restoreCount: number;
  readonly skipCount: number;
  readonly blockedCount: number;
  /** 복원 계획에 들어간 파일들의 총 바이트. */
  readonly plannedBytes: number;
  /** 여유 공간을 알 때만 true/false, 모르면 null. */
  readonly fitsAvailableBytes: boolean | null;
  /** 계획을 그대로 실행해도 되는지: 막힌 단계 없음 + 용량 확인됨·충분함. */
  readonly canProceed: boolean;
  readonly blockers: readonly RestoreBlocker[];
}

/**
 * 복원 드라이런 계획을 만든다. 검증(verifyExportManifest) 결과를 재료로,
 * 온전한 파일만 복원 단계에 넣고 나머지는 사유와 함께 막거나 건너뛴다.
 * 실제로 파일을 쓰지 않으며, 실행 여부는 호출자가 따로 결정한다.
 */
export function planRestoreDryRun(
  manifest: ExportManifest,
  actualFiles: readonly ActualExportFile[],
  options: RestoreDryRunOptions = {},
): RestoreDryRunPlan {
  const verification = verifyExportManifest(manifest, actualFiles);
  const conflictPolicy = options.conflictPolicy ?? "block";
  const existing = new Set((options.existingTargetPaths ?? []).map(normalizeExportPath));
  const sizeByPath = new Map(
    manifest.entries.map((entry) => [normalizeExportPath(entry.path), entry.sizeBytes] as const),
  );

  const steps: RestorePlanStep[] = [];
  const blockers: RestoreBlocker[] = [];
  for (const issue of verification.manifestIssues) {
    blockers.push({ detail: issue.detail, detailValues: issue.detailValues });
  }
  for (const path of verification.duplicatePaths) {
    blockers.push({
      detail: {
        ko: "같은 경로의 실제 파일이 여럿 있어요: {path}",
        en: "Several actual files share the same path: {path}",
      },
      detailValues: { path },
    });
  }
  if (manifest.entries.length === 0) {
    blockers.push({
      detail: {
        ko: "복원할 파일이 없어요. 매니페스트가 비어 있어요.",
        en: "Nothing to restore: the manifest is empty.",
      },
      detailValues: {},
    });
  }

  for (const file of verification.files) {
    if (file.status === "extra") continue; // 여분 파일은 복원 대상이 아니다.
    // 매니페스트 밖 중복은 단계로 만들지 않고 위 차단 사유로만 남긴다.
    if (file.status === "duplicate" && !sizeByPath.has(file.path)) continue;
    const sizeBytes = sizeByPath.get(file.path) ?? 0;
    if (
      file.status === "missing" ||
      file.status === "duplicate" ||
      file.status === "size-mismatch" ||
      file.status === "checksum-mismatch"
    ) {
      steps.push({ path: file.path, action: "blocked", sizeBytes, reason: file.detail, reasonValues: file.detailValues });
      continue;
    }
    if (file.status === "checksum-unverifiable" && !options.allowUnverifiable) {
      steps.push({
        path: file.path,
        action: "blocked",
        sizeBytes,
        reason: {
          ko: "체크섬을 확인할 수 없어 복원 계획에서 막았어요.",
          en: "Blocked from the restore plan because the checksum cannot be verified.",
        },
        reasonValues: {},
      });
      continue;
    }
    if (existing.has(file.path)) {
      if (conflictPolicy === "block") {
        steps.push({
          path: file.path,
          action: "blocked",
          sizeBytes,
          reason: { ko: "복원 대상에 같은 경로가 이미 있어요.", en: "The restore target already has this path." },
          reasonValues: {},
        });
        continue;
      }
      if (conflictPolicy === "skip") {
        steps.push({
          path: file.path,
          action: "skip",
          sizeBytes,
          reason: { ko: "대상에 이미 있어 건너뛰어요.", en: "Skipped because the target already has this path." },
          reasonValues: {},
        });
        continue;
      }
      steps.push({
        path: file.path,
        action: "restore",
        sizeBytes,
        reason: { ko: "대상 파일을 덮어쓰는 것으로 계획했어요.", en: "Planned to overwrite the target file." },
        reasonValues: {},
      });
      continue;
    }
    steps.push({
      path: file.path,
      action: "restore",
      sizeBytes,
      reason:
        file.status === "checksum-unverifiable"
          ? { ko: "체크섬 미확인 상태로 복원을 계획했어요.", en: "Planned without checksum confirmation." }
          : { ko: "검증을 통과해 복원할 수 있어요.", en: "Verified and ready to restore." },
      reasonValues: {},
    });
  }

  const restoreSteps = steps.filter((step) => step.action === "restore");
  const plannedBytes = restoreSteps.reduce((sum, step) => sum + step.sizeBytes, 0);
  const blockedCount = steps.filter((step) => step.action === "blocked").length;
  if (blockedCount > 0) {
    blockers.push({
      detail: {
        ko: "막힌 파일이 {blockedCount}개 있어요.",
        en: "{blockedCount} file(s) are blocked.",
      },
      detailValues: { blockedCount },
    });
  }
  const fitsAvailableBytes =
    options.availableBytes === undefined ? null : plannedBytes <= options.availableBytes;
  if (fitsAvailableBytes === false) {
    blockers.push({
      detail: {
        ko: "여유 공간이 모자라요: 필요 {plannedBytes}바이트, 여유 {availableBytes}바이트",
        en: "Not enough space: need {plannedBytes} bytes, have {availableBytes} bytes",
      },
      detailValues: { plannedBytes, availableBytes: options.availableBytes ?? 0 },
    });
  } else if (fitsAvailableBytes === null) {
    blockers.push({
      detail: {
        ko: "대상 여유 공간을 몰라 용량을 확인하지 못했어요.",
        en: "Available space is unknown, so capacity was not confirmed.",
      },
      detailValues: {},
    });
  }

  return {
    manifestId: manifest.id,
    executed: false,
    steps,
    restoreCount: restoreSteps.length,
    skipCount: steps.filter((step) => step.action === "skip").length,
    blockedCount,
    plannedBytes,
    fitsAvailableBytes,
    canProceed:
      manifest.entries.length > 0 &&
      blockedCount === 0 &&
      verification.duplicatePaths.length === 0 &&
      verification.manifestIssues.length === 0 &&
      fitsAvailableBytes === true,
    blockers,
  };
}

export function serializeExportManifest(manifest: ExportManifest): string {
  return JSON.stringify(manifest);
}

/** 저장된 매니페스트를 방어적으로 읽는다. 모양이 깨졌으면 null을 돌려준다. */
export function parseExportManifest(raw: string | null): ExportManifest | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as { id?: unknown; createdAt?: unknown; entries?: unknown };
    if (typeof record.id !== "string" || !Array.isArray(record.entries)) return null;
    const entries: ExportManifestEntry[] = [];
    for (const item of record.entries) {
      if (typeof item !== "object" || item === null) return null;
      const entry = item as { path?: unknown; sizeBytes?: unknown; checksum?: unknown; kind?: unknown };
      if (typeof entry.path !== "string" || typeof entry.sizeBytes !== "number") return null;
      let checksum: ExportChecksum | undefined;
      if (entry.checksum !== undefined) {
        if (typeof entry.checksum !== "object" || entry.checksum === null) return null;
        const rawChecksum = entry.checksum as { algorithm?: unknown; value?: unknown };
        if (typeof rawChecksum.algorithm !== "string" || typeof rawChecksum.value !== "string") return null;
        checksum = { algorithm: rawChecksum.algorithm, value: rawChecksum.value };
      }
      entries.push({
        path: entry.path,
        sizeBytes: entry.sizeBytes,
        ...(checksum ? { checksum } : {}),
        ...(typeof entry.kind === "string" ? { kind: entry.kind } : {}),
      });
    }
    return {
      id: record.id,
      ...(typeof record.createdAt === "string" ? { createdAt: record.createdAt } : {}),
      entries,
    };
  } catch {
    return null;
  }
}
