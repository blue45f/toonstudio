/**
 * Reconciliation contracts, journal port types, and entry identity/selection helpers for the
 * OPFS-primary autosave session.
 */

import {
  assertStudioAutosaveReaderSupported,
  studioLifecycleAutosaveSidecarKey,
  type StudioAutosavePayload,
  type StudioAutosaveStorage,
} from "../studio-autosave";
import type { StudioOpfsStorageManagerLike } from "../wasm64/core-runtime/studio-opfs-filesystem";
import type { StudioAutosaveDocumentLease } from "./autosave-document-leader";
import { autosaveKeyDigest, MAX_AUTOSAVE_BYTES } from "./autosave-opfs-envelope";
import { StudioAutosaveOpfsError } from "./autosave-opfs-error";
import type {
  StudioOpfsRecoveryEntry,
  StudioOpfsRecoveryJournalIdentity,
  StudioOpfsRecoveryScan,
  StudioOpfsRecoveryWriterLease,
} from "./opfs-recovery-journal";

export const STUDIO_AUTOSAVE_OPFS_ENGINE_VERSION = "studio-autosave-v2" as const;
export const AUTOSAVE_PAGE_ID = "document";

export type StudioAutosaveOpfsReadResult =
  | Readonly<{
      state: "snapshot";
      savedAt: string;
      payload: StudioAutosavePayload;
      sequence: number;
      revision: number;
    }>
  | Readonly<{
      state: "cleared";
      savedAt: string;
      sequence: number;
      revision: number;
    }>
  | null;

export type StudioAutosaveDurableAuthority =
  | "opfs-journal"
  | "sqlite-fallback";

export type StudioAutosaveRecoveryAuthority =
  | StudioAutosaveDurableAuthority
  | "browser-storage-compatibility";

export type StudioAutosavePersistenceReceipt = Readonly<{
  authority: StudioAutosaveDurableAuthority;
  savedAt: string;
  sequence: number | null;
  revision: number | null;
}>;

export type StudioAutosaveRecoveryCandidate = Readonly<{
  key: string;
  authority: StudioAutosaveRecoveryAuthority;
  savedAt: string;
  sequence: number | null;
  revision: number | null;
  payload: StudioAutosavePayload;
}>;

export type StudioAutosaveReconciliation = Readonly<{
  candidate: StudioAutosaveRecoveryCandidate | null;
  emptyReadIncomplete?: boolean;
  compatibilityCandidate: StudioAutosaveRecoveryCandidate | null;
  authority: StudioAutosaveRecoveryAuthority | null;
  durability: "durable" | "compatibility-only" | "none";
  migratedToOpfs: boolean;
}>;

export interface StudioAutosaveOpfsJournalPort {
  scan(options?: { readonly signal?: AbortSignal }): Promise<StudioOpfsRecoveryScan>;
  readPayload(
    entry: StudioOpfsRecoveryEntry,
    options?: { readonly signal?: AbortSignal },
  ): AsyncIterable<Uint8Array>;
  acquireWriter(input: {
    readonly ownerId: string;
    readonly signal?: AbortSignal;
  }): Promise<StudioOpfsRecoveryWriterLease>;
  renewWriter(
    writer: StudioOpfsRecoveryWriterLease,
    options?: { readonly signal?: AbortSignal },
  ): Promise<StudioOpfsRecoveryWriterLease>;
  releaseWriter(
    writer: StudioOpfsRecoveryWriterLease,
    options?: { readonly signal?: AbortSignal },
  ): Promise<void>;
  appendCheckpoint(
    writer: StudioOpfsRecoveryWriterLease,
    input: {
      readonly id: string;
      readonly pageId: string;
      readonly revision: number;
      readonly payload: Uint8Array;
      readonly byteLength: number;
      readonly createdAt: number;
      readonly compactThroughSequence: number;
    },
    options?: { readonly signal?: AbortSignal },
  ): Promise<StudioOpfsRecoveryEntry>;
  evictObsolete(
    writer: StudioOpfsRecoveryWriterLease,
    options?: { readonly signal?: AbortSignal },
  ): Promise<unknown>;
}

export interface StudioAutosaveOpfsSessionOptions {
  readonly autosaveKey: string;
  readonly journal: StudioAutosaveOpfsJournalPort;
  readonly ownerId: string;
  readonly now?: () => number;
  /** An acquired tab-lifetime document lock protects idle periods between journal writes. */
  readonly documentLease?: Pick<StudioAutosaveDocumentLease, "role" | "basis">;
}

export interface StudioAutosaveBrowserScope {
  readonly navigator?: {
    readonly storage?: Partial<StudioOpfsStorageManagerLike>;
    readonly locks?: {
      request<T>(
        name: string,
        options: {
          readonly mode: "exclusive";
          /** Web Locks `ifAvailable`. Used by document-open leader arbitration. */
          readonly ifAvailable?: boolean;
          readonly signal?: AbortSignal;
        },
        callback: (lock?: unknown) => T | PromiseLike<T>,
      ): Promise<T>;
    };
  };
  readonly localStorage?: Storage;
  readonly crypto?: {
    readonly randomUUID?: () => string;
  };
}

export async function collectEntryBytes(
  journal: StudioAutosaveOpfsJournalPort,
  entry: StudioOpfsRecoveryEntry,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  if (
    !Number.isSafeInteger(entry.byteLength)
    || entry.byteLength <= 0
    || entry.byteLength > MAX_AUTOSAVE_BYTES
  ) {
    throw new StudioAutosaveOpfsError("entryTooLarge");
  }
  const output = new Uint8Array(entry.byteLength);
  let offset = 0;
  for await (const chunk of journal.readPayload(entry, { signal })) {
    if (!(chunk instanceof Uint8Array) || offset + chunk.byteLength > output.byteLength) {
      throw new StudioAutosaveOpfsError("entryChunkBoundary");
    }
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (offset !== output.byteLength) {
    throw new StudioAutosaveOpfsError("entryPartial");
  }
  return output;
}

export function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function journalIdentity(autosaveKey: string): StudioOpfsRecoveryJournalIdentity {
  return Object.freeze({
    documentId: `autosave-${autosaveKeyDigest(autosaveKey).slice(0, 48)}`,
    documentVersion: 2,
    engineVersion: STUDIO_AUTOSAVE_OPFS_ENGINE_VERSION,
  });
}

/** 저널에서 찾은 두 항목이 같은 기록인지. 설명자 CRC 에는 본문 조각마다의 CRC 가 들어 있다. */
export function isSameEntry(
  left: StudioOpfsRecoveryEntry,
  right: StudioOpfsRecoveryEntry | null,
): boolean {
  return right !== null
    && left.id === right.id
    && left.sequence === right.sequence
    && left.descriptorPath === right.descriptorPath
    && left.descriptorCrc32 === right.descriptorCrc32;
}

export function latestDocumentEntry(scan: StudioOpfsRecoveryScan): StudioOpfsRecoveryEntry | null {
  let latest: StudioOpfsRecoveryEntry | null = null;
  for (const entry of scan.entries) {
    if (entry.pageId !== AUTOSAVE_PAGE_ID) continue;
    if (latest === null || entry.sequence > latest.sequence) latest = entry;
  }
  return latest;
}

export function browserRecoveryCandidate(
  candidate: Readonly<{ key: string; payload: StudioAutosavePayload }> | null,
): StudioAutosaveRecoveryCandidate | null {
  return candidate
    ? Object.freeze({
        key: candidate.key,
        authority: "browser-storage-compatibility" as const,
        savedAt: candidate.payload.savedAt,
        sequence: null,
        revision: null,
        payload: candidate.payload,
      })
    : null;
}

export function discardAutosaveBrowserCompatibility(
  storage: StudioAutosaveStorage,
  key: string,
): void {
  try {
    assertStudioAutosaveReaderSupported(storage.getItem(key));
    assertStudioAutosaveReaderSupported(storage.getItem(studioLifecycleAutosaveSidecarKey(key)));
    storage.removeItem(key);
    storage.removeItem(studioLifecycleAutosaveSidecarKey(key));
  } catch {
    // Browser KV is compatibility/discard-only; cleanup denial never changes durable authority.
  }
}

export function isAbortError(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  return (cause as { name?: unknown }).name === "AbortError" || (cause as { code?: unknown }).code === "ABORTED";
}

export function throwIfSignalAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (isAbortError(signal.reason)) throw signal.reason;
  throw new DOMException("Studio autosave operation was aborted.", "AbortError");
}
