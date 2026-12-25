import { createHash } from "node:crypto";

import {
  desktopSyncRootFingerprint,
  loadSyncJournal,
} from "./journal.js";
import { buildDesktopSyncPlan } from "./planner.js";
import { scanSyncFolder } from "./scanner.js";

import type {
  RemoteFileSnapshot,
  SyncFileSnapshot,
  SyncJournalEntry,
} from "./model.js";
import type { SyncPlanItem } from "./planner.js";
import type {
  DesktopSyncCycleOptions,
  DesktopSyncCycleResult,
  DesktopSyncRemote,
} from "./runtime.js";

export const DESKTOP_SYNC_CONFLICT_REPORT_SCHEMA = 1 as const;
export const DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA = 1 as const;

export type DesktopSyncConflictResolution =
  | "use-local"
  | "use-remote"
  | "keep-both-local-primary"
  | "keep-both-remote-primary";

export interface DesktopSyncConflictSide {
  readonly exists: boolean;
  readonly sha256: string | null;
  readonly size: number | null;
  readonly modifiedAtMs: number | null;
  readonly version: string | null;
}

export interface DesktopSyncConflictDescriptor {
  readonly id: string;
  readonly relativePath: string;
  readonly reason: string;
  readonly local: DesktopSyncConflictSide;
  readonly remote: DesktopSyncConflictSide;
  readonly base: {
    readonly localSha256: string | null;
    readonly remoteSha256: string | null;
    readonly remoteVersion: string | null;
    readonly syncedAt: string | null;
  };
  readonly allowedResolutions: readonly DesktopSyncConflictResolution[];
}

export interface DesktopSyncConflictReport {
  readonly schemaVersion: typeof DESKTOP_SYNC_CONFLICT_REPORT_SCHEMA;
  readonly reportId: string;
  readonly createdAt: string;
  readonly rootFingerprint: string;
  readonly remoteLabel: string;
  readonly conflicts: readonly DesktopSyncConflictDescriptor[];
}

export interface DesktopSyncConflictDecision {
  readonly conflictId: string;
  readonly resolution: DesktopSyncConflictResolution;
}

export interface DesktopSyncConflictBackupReceipt {
  readonly side: "local" | "remote";
  readonly relativePath: string;
  readonly backupPath: string;
  readonly sha256: string;
  readonly size: number;
}

export interface DesktopSyncConflictDecisionReceipt {
  readonly conflictId: string;
  readonly relativePath: string;
  readonly resolution: DesktopSyncConflictResolution;
  readonly sidecarPath: string | null;
  readonly backups: readonly DesktopSyncConflictBackupReceipt[];
}

export interface DesktopSyncConflictResolutionReceipt {
  readonly schemaVersion: typeof DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA;
  readonly receiptSha256: string;
  readonly sessionId: string;
  readonly reportId: string;
  readonly remoteLabel: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly decisions: readonly DesktopSyncConflictDecisionReceipt[];
  readonly finalSync: DesktopSyncCycleResult["counts"];
}

export interface DesktopSyncConflictResolutionResult {
  readonly receipt: DesktopSyncConflictResolutionReceipt;
  readonly receiptPath: string;
  readonly finalCycle: DesktopSyncCycleResult;
}

export interface ConflictTransactionRecord {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly reportId: string;
  readonly remoteLabel: string;
  readonly state: "applying" | "completed" | "failed";
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly decisions: readonly DesktopSyncConflictDecision[];
  readonly receiptSha256: string | null;
  readonly failure: string | null;
}

export class DesktopSyncConflictResolutionError extends Error {
  constructor(
    readonly code:
      | "decision-invalid"
      | "decision-missing"
      | "integrity"
      | "no-conflicts"
      | "stale-report"
      | "unresolved-after-apply",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "DesktopSyncConflictResolutionError";
  }
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function sha256Text(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function sha256Json(value: unknown): string {
  return sha256Text(canonicalJson(value));
}

function side(
  value: SyncFileSnapshot | RemoteFileSnapshot | null,
): DesktopSyncConflictSide {
  if (value === null) {
    return {
      exists: false,
      sha256: null,
      size: null,
      modifiedAtMs: null,
      version: null,
    };
  }
  return {
    exists: true,
    sha256: value.sha256,
    size: value.size,
    modifiedAtMs: "modifiedAtMs" in value ? value.modifiedAtMs : null,
    version: "version" in value ? value.version : null,
  };
}

function base(value: SyncJournalEntry | null): DesktopSyncConflictDescriptor["base"] {
  return {
    localSha256: value?.localSha256 ?? null,
    remoteSha256: value?.remoteSha256 ?? null,
    remoteVersion: value?.remoteVersion ?? null,
    syncedAt: value?.syncedAt ?? null,
  };
}

function allowedResolutions(
  item: SyncPlanItem,
): readonly DesktopSyncConflictResolution[] {
  const values: DesktopSyncConflictResolution[] = ["use-local", "use-remote"];
  if (item.local !== null && item.remote !== null) {
    values.push("keep-both-local-primary", "keep-both-remote-primary");
  }
  return Object.freeze(values);
}

export function descriptor(item: SyncPlanItem): DesktopSyncConflictDescriptor {
  const identity = {
    relativePath: item.relativePath,
    reason: item.reason,
    local: side(item.local),
    remote: side(item.remote),
    base: base(item.base),
  };
  return Object.freeze({
    id: sha256Json(identity),
    ...identity,
    allowedResolutions: allowedResolutions(item),
  });
}

function reportIdentity(input: {
  readonly rootFingerprint: string;
  readonly remoteLabel: string;
  readonly conflicts: readonly DesktopSyncConflictDescriptor[];
}): string {
  return sha256Json({
    rootFingerprint: input.rootFingerprint,
    remoteLabel: input.remoteLabel,
    conflicts: input.conflicts.map((conflict) => ({
      id: conflict.id,
      relativePath: conflict.relativePath,
    })),
  });
}

export async function buildDesktopSyncConflictReport(
  root: string,
  remote: DesktopSyncRemote,
  options: DesktopSyncCycleOptions & {
    readonly remoteLabel: string;
    readonly createdAt?: string;
  },
): Promise<DesktopSyncConflictReport> {
  if (options.signal?.aborted) throw options.signal.reason;
  await remote.assertDistinctFrom?.(root);
  const [journal, localFiles, remoteFiles, rootFingerprint] = await Promise.all([
    loadSyncJournal(root),
    scanSyncFolder(root, options),
    remote.listRemoteFiles(options.signal),
    desktopSyncRootFingerprint(root),
  ]);
  const conflicts = buildDesktopSyncPlan(localFiles, remoteFiles, journal)
    .filter((item) => item.action === "conflict")
    .map(descriptor);
  const reportId = reportIdentity({
    rootFingerprint,
    remoteLabel: options.remoteLabel,
    conflicts,
  });
  return Object.freeze({
    schemaVersion: DESKTOP_SYNC_CONFLICT_REPORT_SCHEMA,
    reportId,
    createdAt: options.createdAt ?? options.now ?? new Date().toISOString(),
    rootFingerprint,
    remoteLabel: options.remoteLabel,
    conflicts: Object.freeze(conflicts),
  });
}
