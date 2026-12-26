import { StudioRevisionCompareError } from "./revision-compare-error";
import {
  STUDIO_REVISION_CHANGE_DETAIL_LIMIT,
  STUDIO_REVISION_CHANGE_FIELD_LIMIT,
  STUDIO_REVISION_CHANGE_KINDS,
  STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT,
  type StudioRevisionChange,
  type StudioRevisionChangeKind,
  type StudioRevisionChangeScope,
  type StudioRevisionDiff,
  type StudioRevisionNumericSnapshot,
} from "./revision-diff";
import type {
  StudioRevisionPublicationImpact,
  StudioServerRevisionComparison,
  StudioServerRevisionComparisonInput,
} from "./server-revision-comparison";

export const STUDIO_REVISION_COMPARE_WORKER_VERSION = 1 as const;
export const STUDIO_REVISION_COMPARE_MAX_REVISION = 2_147_483_647;
export const STUDIO_REVISION_COMPARE_MAX_PAGE_ID_LIST = 200;
export const STUDIO_REVISION_COMPARE_MAX_PAGE_LABELS = 600;
export const STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_NAME = 120;
export const STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_MESSAGE = 2_000;

export interface StudioRevisionCompareWorkerRequest {
  type: "studio-revision-compare/run";
  version: typeof STUDIO_REVISION_COMPARE_WORKER_VERSION;
  input: StudioServerRevisionComparisonInput;
}

export interface StudioRevisionCompareWorkerSuccess {
  type: "studio-revision-compare/success";
  version: typeof STUDIO_REVISION_COMPARE_WORKER_VERSION;
  comparison: StudioServerRevisionComparison;
}

export interface StudioRevisionCompareWorkerFailure {
  type: "studio-revision-compare/failure";
  version: typeof STUDIO_REVISION_COMPARE_WORKER_VERSION;
  error: { name: string; message: string };
}

export type StudioRevisionCompareWorkerResponse =
  | StudioRevisionCompareWorkerSuccess
  | StudioRevisionCompareWorkerFailure;

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function isRevision(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= STUDIO_REVISION_COMPARE_MAX_REVISION;
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function hasOnlyDataKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  required: readonly string[] = []
): boolean {
  if (Object.getOwnPropertySymbols(value).length > 0) return false;
  const keys = Object.keys(value);
  if (Object.getOwnPropertyNames(value).length !== keys.length) return false;
  if (keys.some((key) => !allowed.has(key))) return false;
  if (required.some((key) => !Object.hasOwn(value, key))) return false;
  return keys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable);
  });
}

function isBoundedDescriptorString(value: unknown, allowEmpty = true): value is string {
  return typeof value === "string" &&
    (allowEmpty || value.length > 0) &&
    value.length <= STUDIO_REVISION_DESCRIPTOR_STRING_LIMIT;
}

function isDenseDataArray(value: unknown, maximumItems: number): value is readonly unknown[] {
  if (!Array.isArray(value) || value.length > maximumItems) return false;
  const keys = Object.keys(value);
  if (
    keys.length !== value.length ||
    Object.getOwnPropertyNames(value).length !== keys.length + 1 ||
    Object.getOwnPropertySymbols(value).length > 0
  ) {
    return false;
  }
  return keys.every((key, index) => {
    if (key !== String(index)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return Boolean(descriptor && "value" in descriptor && descriptor.enumerable);
  });
}

function isBoundedStringArray(value: unknown, maximumItems: number): value is readonly string[] {
  return isDenseDataArray(value, maximumItems) &&
    value.every((item) => isBoundedDescriptorString(item));
}

function isNumericSnapshot(value: unknown): value is StudioRevisionNumericSnapshot {
  if (!isPlainRecord(value)) return false;
  const keys = Object.keys(value);
  if (keys.length > STUDIO_REVISION_CHANGE_FIELD_LIMIT) return false;
  if (!hasOnlyDataKeys(value, new Set(keys))) return false;
  return keys.every((key) =>
    isBoundedDescriptorString(key) &&
    (value[key] === null || (typeof value[key] === "number" && Number.isFinite(value[key])))
  );
}

const CHANGE_KEYS = new Set([
  "kind",
  "scope",
  "pageId",
  "previousPageId",
  "elementId",
  "elementType",
  "previousElementType",
  "field",
  "fields",
  "fieldCount",
  "beforeIndex",
  "afterIndex",
  "before",
  "after",
  "beforePageIds",
  "afterPageIds",
  "elementCount",
  "commonElementCount",
  "firstChangedElementId",
]);
const CHANGE_KIND_SET = new Set<string>(STUDIO_REVISION_CHANGE_KINDS);
const CHANGE_SCOPES = new Set<StudioRevisionChangeScope>(["document", "page", "element"]);

function expectedScope(kind: StudioRevisionChangeKind): StudioRevisionChangeScope {
  if (kind.startsWith("page-")) return "page";
  if (kind.startsWith("element-")) return "element";
  return "document";
}

function isStudioRevisionChange(value: unknown): value is StudioRevisionChange {
  if (!isPlainRecord(value) || !hasOnlyDataKeys(value, CHANGE_KEYS, ["kind", "scope"])) return false;
  if (typeof value.kind !== "string" || !CHANGE_KIND_SET.has(value.kind)) return false;
  if (typeof value.scope !== "string" || !CHANGE_SCOPES.has(value.scope as StudioRevisionChangeScope)) {
    return false;
  }
  const kind = value.kind as StudioRevisionChangeKind;
  if (value.scope !== expectedScope(kind)) return false;

  for (const key of [
    "pageId",
    "previousPageId",
    "elementId",
    "elementType",
    "previousElementType",
    "firstChangedElementId",
  ] as const) {
    if (value[key] !== undefined && !isBoundedDescriptorString(value[key], false)) return false;
  }
  if (value.field !== undefined && !isBoundedDescriptorString(value.field)) return false;
  if (value.fields !== undefined && !isBoundedStringArray(value.fields, STUDIO_REVISION_CHANGE_FIELD_LIMIT)) {
    return false;
  }
  if (value.fieldCount !== undefined) {
    if (!isNonNegativeInteger(value.fieldCount) || !Array.isArray(value.fields)) return false;
    if (value.fieldCount < value.fields.length) return false;
  }
  for (const key of [
    "beforeIndex",
    "afterIndex",
    "elementCount",
    "commonElementCount",
  ] as const) {
    if (value[key] !== undefined && !isNonNegativeInteger(value[key])) return false;
  }
  if (value.before !== undefined && !isNumericSnapshot(value.before)) return false;
  if (value.after !== undefined && !isNumericSnapshot(value.after)) return false;
  if (
    value.beforePageIds !== undefined &&
    !isBoundedStringArray(value.beforePageIds, STUDIO_REVISION_COMPARE_MAX_PAGE_ID_LIST)
  ) {
    return false;
  }
  if (
    value.afterPageIds !== undefined &&
    !isBoundedStringArray(value.afterPageIds, STUDIO_REVISION_COMPARE_MAX_PAGE_ID_LIST)
  ) {
    return false;
  }
  return true;
}

const DIFF_KEYS = new Set(["hasChanges", "totalChanges", "truncated", "summary", "changes"]);

function isStudioRevisionDiff(value: unknown): value is StudioRevisionDiff {
  if (
    !isPlainRecord(value) ||
    !hasOnlyDataKeys(value, DIFF_KEYS, ["hasChanges", "totalChanges", "truncated", "summary", "changes"]) ||
    typeof value.hasChanges !== "boolean" ||
    !isNonNegativeInteger(value.totalChanges) ||
    typeof value.truncated !== "boolean"
  ) {
    return false;
  }
  const summary = value.summary;
  const changes = value.changes;
  if (!isPlainRecord(summary) || !isDenseDataArray(changes, STUDIO_REVISION_CHANGE_DETAIL_LIMIT)) {
    return false;
  }

  const summaryKeys = new Set<string>(STUDIO_REVISION_CHANGE_KINDS);
  if (!hasOnlyDataKeys(summary, summaryKeys, STUDIO_REVISION_CHANGE_KINDS)) return false;
  let summaryTotal = 0;
  const summaryCounts = Object.fromEntries(
    STUDIO_REVISION_CHANGE_KINDS.map((kind) => [kind, 0])
  ) as Record<StudioRevisionChangeKind, number>;
  const detailedCounts = Object.fromEntries(
    STUDIO_REVISION_CHANGE_KINDS.map((kind) => [kind, 0])
  ) as Record<StudioRevisionChangeKind, number>;
  for (const kind of STUDIO_REVISION_CHANGE_KINDS) {
    const count = summary[kind];
    if (!isNonNegativeInteger(count) || summaryTotal > Number.MAX_SAFE_INTEGER - count) return false;
    summaryCounts[kind] = count;
    summaryTotal += count;
  }
  for (const change of changes) {
    if (!isStudioRevisionChange(change)) return false;
    detailedCounts[change.kind] += 1;
  }
  if (summaryTotal !== value.totalChanges) return false;
  if (value.hasChanges !== (value.totalChanges > 0)) return false;
  if (changes.length !== Math.min(value.totalChanges, STUDIO_REVISION_CHANGE_DETAIL_LIMIT)) {
    return false;
  }
  if (value.truncated !== (value.totalChanges > changes.length)) return false;
  return STUDIO_REVISION_CHANGE_KINDS.every(
    (kind) => summaryCounts[kind] >= detailedCounts[kind]
  );
}

const PUBLICATION_IMPACT_KEYS = new Set(["statusChange", "changedRelations"]);
const STATUS_CHANGE_KEYS = new Set(["before", "after"]);
const PUBLICATION_RELATION_FIELDS = new Set([
  "titleId",
  "seriesId",
  "challengeId",
  "episodeNo",
  "remixFromId",
]);

function isPublicationStatus(value: unknown): value is "draft" | "published" | null {
  return value === null || value === "draft" || value === "published";
}

function isStudioRevisionPublicationImpact(value: unknown): value is StudioRevisionPublicationImpact {
  if (
    !isPlainRecord(value) ||
    !hasOnlyDataKeys(value, PUBLICATION_IMPACT_KEYS, ["statusChange", "changedRelations"]) ||
    !isDenseDataArray(value.changedRelations, PUBLICATION_RELATION_FIELDS.size) ||
    !value.changedRelations.every(
      (field) => typeof field === "string" && PUBLICATION_RELATION_FIELDS.has(field)
    ) ||
    new Set(value.changedRelations).size !== value.changedRelations.length
  ) {
    return false;
  }
  if (value.statusChange === null) return true;
  return isPlainRecord(value.statusChange) &&
    hasOnlyDataKeys(value.statusChange, STATUS_CHANGE_KEYS, ["before", "after"]) &&
    isPublicationStatus(value.statusChange.before) &&
    isPublicationStatus(value.statusChange.after) &&
    value.statusChange.before !== value.statusChange.after;
}

function isStudioRevisionPageLabels(value: unknown): value is Readonly<Record<string, string>> {
  if (!isPlainRecord(value)) return false;
  const pageIds = Object.keys(value);
  if (pageIds.length > STUDIO_REVISION_COMPARE_MAX_PAGE_LABELS) return false;
  if (!hasOnlyDataKeys(value, new Set(pageIds))) return false;
  return pageIds.every((pageId) =>
    isBoundedDescriptorString(pageId, false) &&
    typeof value[pageId] === "string" &&
    value[pageId].length <= 80
  );
}

const COMPARISON_KEYS = new Set([
  "targetRevision",
  "baseRevision",
  "localToTarget",
  "serverToLocal",
  "publicationImpact",
  "pageLabels",
]);

function isStudioServerRevisionComparison(value: unknown): value is StudioServerRevisionComparison {
  return isPlainRecord(value) &&
    hasOnlyDataKeys(
      value,
      COMPARISON_KEYS,
      [
        "targetRevision",
        "baseRevision",
        "localToTarget",
        "serverToLocal",
        "publicationImpact",
        "pageLabels",
      ]
    ) &&
    isRevision(value.targetRevision) &&
    isRevision(value.baseRevision) &&
    isStudioRevisionDiff(value.localToTarget) &&
    isStudioRevisionDiff(value.serverToLocal) &&
    isStudioRevisionPublicationImpact(value.publicationImpact) &&
    isStudioRevisionPageLabels(value.pageLabels);
}

const SUCCESS_KEYS = new Set(["type", "version", "comparison"]);
const FAILURE_KEYS = new Set(["type", "version", "error"]);
const ERROR_KEYS = new Set(["name", "message"]);

export function parseWorkerResponse(value: unknown): StudioRevisionCompareWorkerResponse {
  let versionMismatch = false;
  try {
    if (!isPlainRecord(value) || typeof value.type !== "string") {
      throw new StudioRevisionCompareError("workerContractInvalid");
    }
    if (value.version !== STUDIO_REVISION_COMPARE_WORKER_VERSION) {
      versionMismatch = true;
      throw new StudioRevisionCompareError("workerVersionInvalid");
    }
    if (value.type === "studio-revision-compare/success") {
      if (
        !hasOnlyDataKeys(value, SUCCESS_KEYS, ["type", "version", "comparison"]) ||
        !isStudioServerRevisionComparison(value.comparison)
      ) {
        throw new StudioRevisionCompareError("workerContractInvalid");
      }
      return value as unknown as StudioRevisionCompareWorkerSuccess;
    }
    if (value.type === "studio-revision-compare/failure") {
      if (
        !hasOnlyDataKeys(value, FAILURE_KEYS, ["type", "version", "error"]) ||
        !isPlainRecord(value.error) ||
        !hasOnlyDataKeys(value.error, ERROR_KEYS, ["name", "message"]) ||
        typeof value.error.name !== "string" ||
        value.error.name.length === 0 ||
        value.error.name.length > STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_NAME ||
        typeof value.error.message !== "string" ||
        value.error.message.length === 0 ||
        value.error.message.length > STUDIO_REVISION_COMPARE_MAX_WORKER_ERROR_MESSAGE
      ) {
        throw new StudioRevisionCompareError("workerContractInvalid");
      }
      return value as unknown as StudioRevisionCompareWorkerFailure;
    }
    throw new StudioRevisionCompareError("workerContractInvalid");
  } catch {
    if (versionMismatch) throw new StudioRevisionCompareError("workerVersionInvalid");
    throw new StudioRevisionCompareError("workerContractInvalid");
  }
}
