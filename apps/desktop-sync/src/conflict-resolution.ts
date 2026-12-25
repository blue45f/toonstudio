import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

import {
  DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA,
  DESKTOP_SYNC_CONFLICT_REPORT_SCHEMA,
  DesktopSyncConflictResolutionError,
  buildDesktopSyncConflictReport,
  descriptor,
  sha256Json,
} from "./conflict-resolution-report.js";
import { loadSyncJournal } from "./journal.js";
import { resolveSyncPath } from "./path-policy.js";
import { buildDesktopSyncPlan } from "./planner.js";
import { runDesktopSyncCycle } from "./runtime.js";
import { scanSyncFolder, sha256File } from "./scanner.js";

import type {
  ConflictTransactionRecord,
  DesktopSyncConflictBackupReceipt,
  DesktopSyncConflictDecision,
  DesktopSyncConflictDecisionReceipt,
  DesktopSyncConflictDescriptor,
  DesktopSyncConflictReport,
  DesktopSyncConflictResolution,
  DesktopSyncConflictResolutionReceipt,
  DesktopSyncConflictResolutionResult,
  DesktopSyncConflictSide,
} from "./conflict-resolution-report.js";
import type {
  RemoteFileSnapshot,
  SyncFileSnapshot,
} from "./model.js";
import type { SyncPlanItem } from "./planner.js";
import type {
  DesktopSyncCycleOptions,
  DesktopSyncRemote,
} from "./runtime.js";

export {
  DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA,
  DESKTOP_SYNC_CONFLICT_REPORT_SCHEMA,
  DesktopSyncConflictResolutionError,
  buildDesktopSyncConflictReport,
};
export type {
  DesktopSyncConflictBackupReceipt,
  DesktopSyncConflictDecision,
  DesktopSyncConflictDecisionReceipt,
  DesktopSyncConflictDescriptor,
  DesktopSyncConflictReport,
  DesktopSyncConflictResolution,
  DesktopSyncConflictResolutionReceipt,
  DesktopSyncConflictResolutionResult,
  DesktopSyncConflictSide,
};

function safePathSegments(relativePath: string): readonly string[] {
  return relativePath.split("/").filter(Boolean);
}

function internalPath(
  root: string,
  area: "attempts" | "backups" | "receipts",
  sessionId: string,
  ...segments: readonly string[]
): string {
  return join(
    root,
    ".toonstudio",
    "conflicts",
    area,
    sessionId,
    ...segments,
  );
}

async function writeJsonAtomically(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

async function fileSnapshot(
  absolutePath: string,
  relativePath: string,
): Promise<SyncFileSnapshot> {
  const metadata = await stat(absolutePath);
  return {
    relativePath,
    size: metadata.size,
    modifiedAtMs: Math.trunc(metadata.mtimeMs),
    sha256: await sha256File(absolutePath),
  };
}

async function assertLocalSnapshot(
  root: string,
  expected: SyncFileSnapshot,
): Promise<void> {
  const current = await fileSnapshot(
    resolveSyncPath(root, expected.relativePath),
    expected.relativePath,
  );
  if (current.sha256 !== expected.sha256 || current.size !== expected.size) {
    throw new DesktopSyncConflictResolutionError(
      "stale-report",
      `local file changed before conflict resolution: ${expected.relativePath}`,
    );
  }
}

async function backupLocal(
  root: string,
  sessionId: string,
  local: SyncFileSnapshot,
): Promise<DesktopSyncConflictBackupReceipt> {
  await assertLocalSnapshot(root, local);
  const destination = internalPath(
    root,
    "backups",
    sessionId,
    "local",
    ...safePathSegments(local.relativePath),
  );
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  await copyFile(resolveSyncPath(root, local.relativePath), destination);
  const backup = await fileSnapshot(destination, local.relativePath);
  if (backup.sha256 !== local.sha256 || backup.size !== local.size) {
    throw new DesktopSyncConflictResolutionError(
      "integrity",
      `local conflict backup failed verification: ${local.relativePath}`,
    );
  }
  return Object.freeze({
    side: "local",
    relativePath: local.relativePath,
    backupPath: destination.slice(root.length + 1),
    sha256: backup.sha256,
    size: backup.size,
  });
}

async function downloadVerified(
  remote: DesktopSyncRemote,
  snapshot: RemoteFileSnapshot,
  destination: string,
): Promise<void> {
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  const temporary = `${destination}.${randomUUID()}.download`;
  try {
    await remote.downloadFile({
      remote: snapshot,
      temporaryAbsolutePath: temporary,
    });
    const metadata = await stat(temporary);
    const hash = await sha256File(temporary);
    if (metadata.size !== snapshot.size || hash !== snapshot.sha256) {
      throw new DesktopSyncConflictResolutionError(
        "integrity",
        `remote download failed verification: ${snapshot.relativePath}`,
      );
    }
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

async function backupRemote(
  root: string,
  sessionId: string,
  remote: DesktopSyncRemote,
  snapshot: RemoteFileSnapshot,
): Promise<DesktopSyncConflictBackupReceipt> {
  const destination = internalPath(
    root,
    "backups",
    sessionId,
    "remote",
    ...safePathSegments(snapshot.relativePath),
  );
  await downloadVerified(remote, snapshot, destination);
  return Object.freeze({
    side: "remote",
    relativePath: snapshot.relativePath,
    backupPath: destination.slice(root.length + 1),
    sha256: snapshot.sha256,
    size: snapshot.size,
  });
}

function conflictSidecarCandidate(
  relativePath: string,
  source: "local" | "remote",
  conflictId: string,
  attempt: number,
): string {
  const extension = extname(relativePath);
  const name = basename(relativePath, extension);
  const parent = dirname(relativePath);
  const suffix = attempt === 0 ? "" : `-${attempt + 1}`;
  const fileName = `${name}.conflict-${source}-${conflictId.slice(0, 8)}${suffix}${extension}`;
  return parent === "." ? fileName : `${parent}/${fileName}`;
}

function occupiedPaths(
  localFiles: readonly SyncFileSnapshot[],
  remoteFiles: readonly RemoteFileSnapshot[],
): Set<string> {
  return new Set([
    ...localFiles.map((file) => file.relativePath),
    ...remoteFiles.map((file) => file.relativePath),
  ]);
}

function chooseConflictSidecarPath(
  relativePath: string,
  source: "local" | "remote",
  conflictId: string,
  occupied: Set<string>,
): string {
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const candidate = conflictSidecarCandidate(
      relativePath,
      source,
      conflictId,
      attempt,
    );
    if (!occupied.has(candidate)) {
      occupied.add(candidate);
      return candidate;
    }
  }
  throw new DesktopSyncConflictResolutionError(
    "decision-invalid",
    `could not reserve a conflict copy path for ${relativePath}`,
  );
}

async function uploadLocalSnapshot(
  root: string,
  remote: DesktopSyncRemote,
  local: SyncFileSnapshot,
  relativePath: string,
  expectedRemoteVersion: string | null,
): Promise<RemoteFileSnapshot> {
  await assertLocalSnapshot(root, local);
  return remote.uploadFile({
    relativePath,
    absolutePath: resolveSyncPath(root, local.relativePath),
    sha256: local.sha256,
    size: local.size,
    expectedRemoteVersion,
  });
}

async function copyLocalToSidecar(
  root: string,
  local: SyncFileSnapshot,
  sidecarPath: string,
): Promise<SyncFileSnapshot> {
  await assertLocalSnapshot(root, local);
  const destination = resolveSyncPath(root, sidecarPath);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(resolveSyncPath(root, local.relativePath), destination);
  const copied = await fileSnapshot(destination, sidecarPath);
  if (copied.sha256 !== local.sha256 || copied.size !== local.size) {
    throw new DesktopSyncConflictResolutionError(
      "integrity",
      `local conflict copy failed verification: ${sidecarPath}`,
    );
  }
  return copied;
}

async function applyConflict(
  root: string,
  remote: DesktopSyncRemote,
  sessionId: string,
  item: SyncPlanItem,
  descriptorValue: DesktopSyncConflictDescriptor,
  resolution: DesktopSyncConflictResolution,
  occupied: Set<string>,
): Promise<DesktopSyncConflictDecisionReceipt> {
  const backups: DesktopSyncConflictBackupReceipt[] = [];
  let sidecarPath: string | null = null;

  if (resolution === "use-local") {
    if (item.remote) backups.push(await backupRemote(root, sessionId, remote, item.remote));
    if (item.local) {
      await uploadLocalSnapshot(
        root,
        remote,
        item.local,
        item.relativePath,
        item.remote?.version ?? null,
      );
    } else if (item.remote) {
      await remote.deleteRemoteFile({
        remote: item.remote,
        expectedRemoteVersion: item.remote.version,
      });
    }
  } else if (resolution === "use-remote") {
    if (item.local) backups.push(await backupLocal(root, sessionId, item.local));
    if (item.remote) {
      if (item.local) await assertLocalSnapshot(root, item.local);
      await downloadVerified(
        remote,
        item.remote,
        resolveSyncPath(root, item.relativePath),
      );
    } else if (item.local) {
      await assertLocalSnapshot(root, item.local);
      await rm(resolveSyncPath(root, item.relativePath));
    }
  } else if (resolution === "keep-both-local-primary") {
    if (!item.local || !item.remote) {
      throw new DesktopSyncConflictResolutionError(
        "decision-invalid",
        `keep-both requires local and remote files: ${item.relativePath}`,
      );
    }
    backups.push(await backupRemote(root, sessionId, remote, item.remote));
    sidecarPath = chooseConflictSidecarPath(
      item.relativePath,
      "remote",
      descriptorValue.id,
      occupied,
    );
    await downloadVerified(
      remote,
      item.remote,
      resolveSyncPath(root, sidecarPath),
    );
    const remoteSidecarLocal = await fileSnapshot(
      resolveSyncPath(root, sidecarPath),
      sidecarPath,
    );
    await uploadLocalSnapshot(
      root,
      remote,
      remoteSidecarLocal,
      sidecarPath,
      null,
    );
    await uploadLocalSnapshot(
      root,
      remote,
      item.local,
      item.relativePath,
      item.remote.version,
    );
  } else {
    if (!item.local || !item.remote) {
      throw new DesktopSyncConflictResolutionError(
        "decision-invalid",
        `keep-both requires local and remote files: ${item.relativePath}`,
      );
    }
    backups.push(await backupLocal(root, sessionId, item.local));
    sidecarPath = chooseConflictSidecarPath(
      item.relativePath,
      "local",
      descriptorValue.id,
      occupied,
    );
    const localSidecar = await copyLocalToSidecar(
      root,
      item.local,
      sidecarPath,
    );
    await uploadLocalSnapshot(
      root,
      remote,
      localSidecar,
      sidecarPath,
      null,
    );
    await assertLocalSnapshot(root, item.local);
    await downloadVerified(
      remote,
      item.remote,
      resolveSyncPath(root, item.relativePath),
    );
  }

  return Object.freeze({
    conflictId: descriptorValue.id,
    relativePath: item.relativePath,
    resolution,
    sidecarPath,
    backups: Object.freeze(backups),
  });
}

function decisionsByConflict(
  report: DesktopSyncConflictReport,
  decisions: readonly DesktopSyncConflictDecision[],
): ReadonlyMap<string, DesktopSyncConflictResolution> {
  const map = new Map<string, DesktopSyncConflictResolution>();
  for (const decision of decisions) {
    if (map.has(decision.conflictId)) {
      throw new DesktopSyncConflictResolutionError(
        "decision-invalid",
        `duplicate conflict decision: ${decision.conflictId}`,
      );
    }
    map.set(decision.conflictId, decision.resolution);
  }
  if (map.size !== report.conflicts.length) {
    throw new DesktopSyncConflictResolutionError(
      "decision-missing",
      "every conflict requires exactly one decision",
    );
  }
  for (const conflict of report.conflicts) {
    const resolution = map.get(conflict.id);
    if (!resolution) {
      throw new DesktopSyncConflictResolutionError(
        "decision-missing",
        `missing decision for ${conflict.relativePath}`,
      );
    }
    if (!conflict.allowedResolutions.includes(resolution)) {
      throw new DesktopSyncConflictResolutionError(
        "decision-invalid",
        `resolution ${resolution} is not available for ${conflict.relativePath}`,
      );
    }
  }
  return map;
}

async function currentConflictPlan(
  root: string,
  remote: DesktopSyncRemote,
  options: DesktopSyncCycleOptions,
): Promise<{
  readonly plan: readonly SyncPlanItem[];
  readonly localFiles: readonly SyncFileSnapshot[];
  readonly remoteFiles: readonly RemoteFileSnapshot[];
}> {
  const [journal, localFiles, remoteFiles] = await Promise.all([
    loadSyncJournal(root),
    scanSyncFolder(root, options),
    remote.listRemoteFiles(options.signal),
  ]);
  return {
    plan: buildDesktopSyncPlan(localFiles, remoteFiles, journal),
    localFiles,
    remoteFiles,
  };
}

function safeFailure(error: unknown): string {
  const value = error instanceof Error ? error.message : String(error);
  return value.replace(/[\r\n\t]+/gu, " ").slice(0, 500);
}

export async function applyDesktopSyncConflictDecisions(
  root: string,
  remote: DesktopSyncRemote,
  report: DesktopSyncConflictReport,
  decisions: readonly DesktopSyncConflictDecision[],
  options: DesktopSyncCycleOptions & {
    readonly remoteLabel: string;
    readonly now?: string;
    readonly sessionId?: string;
  },
): Promise<DesktopSyncConflictResolutionResult> {
  if (report.conflicts.length === 0) {
    throw new DesktopSyncConflictResolutionError(
      "no-conflicts",
      "the conflict report has no conflicts to resolve",
    );
  }
  const selected = decisionsByConflict(report, decisions);
  const currentReport = await buildDesktopSyncConflictReport(root, remote, {
    ...options,
    createdAt: report.createdAt,
  });
  if (
    currentReport.reportId !== report.reportId
    || currentReport.rootFingerprint !== report.rootFingerprint
    || currentReport.remoteLabel !== report.remoteLabel
  ) {
    throw new DesktopSyncConflictResolutionError(
      "stale-report",
      "local or remote files changed after the conflict report was created",
    );
  }
  const current = await currentConflictPlan(root, remote, options);
  const conflictItems = current.plan.filter((item) => item.action === "conflict");
  const itemById = new Map(
    conflictItems.map((item) => [descriptor(item).id, item] as const),
  );
  const sessionId = options.sessionId ?? randomUUID();
  const startedAt = options.now ?? new Date().toISOString();
  const attemptPath = internalPath(
    root,
    "attempts",
    sessionId,
    "transaction.json",
  );
  const writeAttempt = async (
    state: ConflictTransactionRecord["state"],
    failure: string | null,
    receiptSha256: string | null,
  ): Promise<void> => {
    await writeJsonAtomically(attemptPath, {
      schemaVersion: 1,
      sessionId,
      reportId: report.reportId,
      remoteLabel: report.remoteLabel,
      state,
      startedAt,
      updatedAt: new Date().toISOString(),
      decisions,
      receiptSha256,
      failure,
    } satisfies ConflictTransactionRecord);
  };
  await writeAttempt("applying", null, null);

  try {
    const occupied = occupiedPaths(current.localFiles, current.remoteFiles);
    const decisionReceipts: DesktopSyncConflictDecisionReceipt[] = [];
    for (const conflict of report.conflicts) {
      const item = itemById.get(conflict.id);
      if (!item) {
        throw new DesktopSyncConflictResolutionError(
          "stale-report",
          `conflict disappeared before apply: ${conflict.relativePath}`,
        );
      }
      decisionReceipts.push(await applyConflict(
        root,
        remote,
        sessionId,
        item,
        conflict,
        selected.get(conflict.id)!,
        occupied,
      ));
    }

    await remote.commitMetadata?.(options.signal);
    const finalCycle = await runDesktopSyncCycle(root, remote, options);
    if (finalCycle.counts.conflict > 0 || finalCycle.execution === null) {
      throw new DesktopSyncConflictResolutionError(
        "unresolved-after-apply",
        "conflicts remain after applying the selected resolutions",
      );
    }
    const completedAt = new Date().toISOString();
    const receiptBody = {
      schemaVersion: DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA,
      sessionId,
      reportId: report.reportId,
      remoteLabel: report.remoteLabel,
      startedAt,
      completedAt,
      decisions: Object.freeze(decisionReceipts),
      finalSync: finalCycle.counts,
    };
    const receipt: DesktopSyncConflictResolutionReceipt = Object.freeze({
      ...receiptBody,
      receiptSha256: sha256Json(receiptBody),
    });
    const receiptPath = internalPath(
      root,
      "receipts",
      sessionId,
      "receipt.json",
    );
    await writeJsonAtomically(receiptPath, receipt);
    await writeAttempt("completed", null, receipt.receiptSha256);
    return Object.freeze({ receipt, receiptPath, finalCycle });
  } catch (error) {
    await writeAttempt("failed", safeFailure(error), null).catch(() => undefined);
    throw error;
  }
}

export async function readDesktopSyncConflictReceipt(
  receiptPath: string,
): Promise<DesktopSyncConflictResolutionReceipt> {
  const parsed: unknown = JSON.parse(await readFile(receiptPath, "utf8"));
  if (!parsed || typeof parsed !== "object") {
    throw new DesktopSyncConflictResolutionError(
      "integrity",
      "conflict receipt is invalid",
    );
  }
  const receipt = parsed as Partial<DesktopSyncConflictResolutionReceipt>;
  const { receiptSha256, ...body } = receipt;
  if (
    receipt.schemaVersion !== DESKTOP_SYNC_CONFLICT_RECEIPT_SCHEMA
    || typeof receiptSha256 !== "string"
    || receiptSha256 !== sha256Json(body)
  ) {
    throw new DesktopSyncConflictResolutionError(
      "integrity",
      "conflict receipt checksum is invalid",
    );
  }
  return receipt as DesktopSyncConflictResolutionReceipt;
}
