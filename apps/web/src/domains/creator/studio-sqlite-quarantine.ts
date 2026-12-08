/** 손상된 SQLite 이미지를 초기화하기 전 1세대 격리 백업을 보관하는 OPFS 디렉터리. */
export const STUDIO_SQLITE_OPFS_QUARANTINE_DIRECTORY = "toonstudio-studio-sqlite-quarantine";

export interface StudioSqliteQuarantineReceipt {
  readonly quarantinedAtIso: string;
  readonly filename: string;
  readonly byteLength: number;
  readonly reason: string;
}

export interface StudioSqliteQuarantinePoolSource {
  readonly exportFile?: (filename: string) => Uint8Array;
}

interface OpfsDirEntry {
  getFileHandle?: (name: string, options?: { create?: boolean }) => Promise<{
    getFile?: () => Promise<{ arrayBuffer: () => Promise<ArrayBuffer> }>;
    createWritable?: () => Promise<{ write: (data: Uint8Array | string) => Promise<void>; close: () => Promise<void> }>;
  }>;
  getDirectoryHandle?: (name: string, options?: { create?: boolean }) => Promise<OpfsDirEntry>;
  removeEntry?: (name: string, options?: { recursive?: boolean }) => Promise<void>;
  keys?: () => AsyncIterable<string>;
}

let lastQuarantineReceipt: StudioSqliteQuarantineReceipt | null = null;

export function getLastStudioSqliteRecoveryReceipt(): StudioSqliteQuarantineReceipt | null {
  return lastQuarantineReceipt;
}

/**
 * Best-effort 1-generation quarantine backup before corrupt SQLite image reset (DATA-001).
 * Failures are never fatal so recovery cannot get deadlocked on a malformed file.
 */
export async function quarantineCorruptStudioSqliteImage(
  pool?: StudioSqliteQuarantinePoolSource,
  reason = "sqlite-corruption-recovery",
  primaryOpfsDirectory = "toonstudio-studio-sqlite",
  databaseFilename = "studio-local-v12.db",
): Promise<StudioSqliteQuarantineReceipt | null> {
  const storage = (
    globalThis as {
      navigator?: { storage?: { getDirectory?: () => Promise<OpfsDirEntry> } };
    }
  ).navigator?.storage;
  let bytes: Uint8Array | null = null;
  if (pool && typeof pool.exportFile === "function") {
    try {
      const exported = pool.exportFile(`/${databaseFilename}`);
      if (exported instanceof Uint8Array && exported.byteLength > 0) {
        bytes = exported;
      }
    } catch {
      // Fall back to direct OPFS read below.
    }
  }
  if (typeof storage?.getDirectory !== "function") {
    return null;
  }
  try {
    const root = await storage.getDirectory();
    if (!bytes && typeof root.getDirectoryHandle === "function") {
      try {
        const dbDir = await root.getDirectoryHandle(primaryOpfsDirectory);
        const fh = await dbDir.getFileHandle?.(databaseFilename);
        const file = await fh?.getFile?.();
        if (file) {
          const buf = await file.arrayBuffer();
          if (buf.byteLength > 0) bytes = new Uint8Array(buf);
        }
      } catch {
        // Primary directory missing or locked behind SAHPool.
      }
    }
    if (!bytes || bytes.byteLength === 0 || typeof root.getDirectoryHandle !== "function") {
      return null;
    }
    const qDir = await root.getDirectoryHandle(STUDIO_SQLITE_OPFS_QUARANTINE_DIRECTORY, { create: true });
    if (typeof qDir.keys === "function" && typeof qDir.removeEntry === "function") {
      const stale: string[] = [];
      for await (const key of qDir.keys()) {
        if (key.startsWith("corrupt-backup-") && key.endsWith(".sqlite3")) stale.push(key);
      }
      for (const oldName of stale) {
        try {
          await qDir.removeEntry(oldName);
        } catch {
          // Best-effort pruning of previous quarantine generation.
        }
      }
    }
    const quarantinedAtIso = new Date().toISOString();
    const safeStamp = quarantinedAtIso.replaceAll(":", "-").replaceAll(".", "-");
    const filename = `corrupt-backup-${safeStamp}.sqlite3`;
    const backupHandle = await qDir.getFileHandle?.(filename, { create: true });
    const writable = await backupHandle?.createWritable?.();
    if (writable) {
      await writable.write(bytes);
      await writable.close();
    }
    const receipt: StudioSqliteQuarantineReceipt = Object.freeze({
      quarantinedAtIso,
      filename,
      byteLength: bytes.byteLength,
      reason,
    });
    const metaHandle = await qDir.getFileHandle?.("corrupt-backup-meta.json", { create: true });
    const metaWritable = await metaHandle?.createWritable?.();
    if (metaWritable) {
      await metaWritable.write(JSON.stringify(receipt, null, 2));
      await metaWritable.close();
    }
    lastQuarantineReceipt = receipt;
    return receipt;
  } catch {
    return null;
  }
}

export async function wipeOpfsDirectoryTargets(
  targetNames: readonly string[],
  isIgnorableError: (error: unknown) => boolean,
): Promise<boolean> {
  const storage = (
    globalThis as {
      navigator?: { storage?: { getDirectory?: () => Promise<FileSystemDirectoryHandle> } };
    }
  ).navigator?.storage;
  if (typeof storage?.getDirectory !== "function") return false;
  try {
    const root = await storage.getDirectory();
    let removed = false;
    for (const name of targetNames) {
      try {
        await root.removeEntry(name, { recursive: true });
        removed = true;
      } catch (error) {
        if (isIgnorableError(error)) continue;
        throw error;
      }
    }
    return removed;
  } catch (error) {
    if (isIgnorableError(error)) return false;
    throw error;
  }
}
