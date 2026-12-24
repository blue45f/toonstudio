import {
  assertStudioAutosaveReaderSupported, StudioAutosaveUnsupportedVersionError,
  parseStudioAutosaveEnvelope,
  readStudioAutosaveDocument,
  serializeStudioAutosaveSegments,
  studioAutosaveHasContent,
  type StudioAutosavePayload,
} from "../studio-autosave";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import {
  joinStudioJsonSegments,
  nestStudioJsonSegments,
  parseStudioJsonSegments,
  studioJsonSegmentsEqual,
  type StudioJsonSegments,
} from "./studio-json-segments";
import { createStudioKeyValueOutliner } from "./studio-key-value-outline";
import { canCopyStudioKeyValues } from "./studio-local-conditional-writes";

import type { StudioLocalDatabase } from "../workspace/local-database";

export const STUDIO_AUTOSAVE_SQLITE_NAMESPACE = "studio-autosave-v1" as const;
export const STUDIO_AUTOSAVE_SQLITE_ENVELOPE_KIND =
  "toonspectrum:studio-autosave-sqlite" as const;
export const STUDIO_AUTOSAVE_SQLITE_ENVELOPE_VERSION = 1 as const;
export const STUDIO_AUTOSAVE_SQLITE_LAST_KNOWN_GOOD_PREFIX =
  "last-known-good:" as const;

type StudioAutosaveSqliteEnvelope = Readonly<{
  kind: typeof STUDIO_AUTOSAVE_SQLITE_ENVELOPE_KIND;
  version: typeof STUDIO_AUTOSAVE_SQLITE_ENVELOPE_VERSION;
  state: "snapshot" | "cleared";
  savedAt: string;
  payload: string | null;
}>;

/** 기록한 저장본. 그림은 원고와 같은 문자열을 가리키므로 들고 있어도 그림만큼의 자리를 더 쓰지 않는다. */
type StudioAutosaveSqliteSnapshot = Readonly<{
  key: string;
  savedAt: string;
  payload: StudioJsonSegments;
}>;

type StudioAutosaveSqliteRecoveryMarker = Readonly<{
  recoveredFrom?: "last-known-good";
}>;

export type StudioAutosaveSqliteReadResult =
  | (Readonly<{
      state: "snapshot";
      savedAt: string;
      payload: StudioAutosavePayload;
    }> & StudioAutosaveSqliteRecoveryMarker)
  | (Readonly<{
      state: "cleared";
      savedAt: string;
    }> & StudioAutosaveSqliteRecoveryMarker)
  | null;

export type StudioAutosaveSqliteWriteOptions = Readonly<{
  mode?: "normal" | "emergency";
}>;

export interface StudioAutosaveSqlitePort {
  read(key: string): Promise<StudioAutosaveSqliteReadResult>;
  write(
    key: string,
    payload: StudioAutosavePayload,
    options?: StudioAutosaveSqliteWriteOptions,
  ): Promise<void>;
  clear(key: string, savedAt?: string): Promise<void>;
}

export function studioAutosaveSqliteLastKnownGoodKey(key: string): string {
  return `${STUDIO_AUTOSAVE_SQLITE_LAST_KNOWN_GOOD_PREFIX}${key}`;
}

function validSavedAt(value: unknown): value is string {
  return (
    typeof value === "string"
    && value.length >= 20
    && value.length <= 64
    && Number.isFinite(Date.parse(value))
  );
}

function assertSavedAt(savedAt: string): void {
  if (!validSavedAt(savedAt)) {
    throw new Error("SQLite 자동저장 시각이 올바르지 않아요.");
  }
}

function encodeSnapshot({ savedAt, payload }: StudioAutosaveSqliteSnapshot): StudioJsonSegments {
  return nestStudioJsonSegments({
    kind: STUDIO_AUTOSAVE_SQLITE_ENVELOPE_KIND,
    version: STUDIO_AUTOSAVE_SQLITE_ENVELOPE_VERSION,
    state: "snapshot",
    savedAt,
  } satisfies Omit<StudioAutosaveSqliteEnvelope, "payload">, "payload", payload);
}

function encodeTombstone(savedAt: string): string {
  assertSavedAt(savedAt);
  return JSON.stringify({
    kind: STUDIO_AUTOSAVE_SQLITE_ENVELOPE_KIND,
    version: STUDIO_AUTOSAVE_SQLITE_ENVELOPE_VERSION,
    state: "cleared",
    savedAt,
    payload: null,
  } satisfies StudioAutosaveSqliteEnvelope);
}

/** 봉투에서 꺼낸 원고가 되살릴 수 있는 것인지 확인하고 현재 형식으로 낸다. */
function restoreSnapshot(document: unknown, savedAt: string): StudioAutosavePayload {
  const normalized = readStudioAutosaveDocument(document);
  if (!normalized || !studioAutosaveHasContent(normalized)) {
    throw new Error("SQLite 자동저장 snapshot에 복구할 Studio 내용이 없어요.");
  }
  if (normalized.savedAt !== savedAt) {
    throw new Error("SQLite 자동저장 envelope와 payload 시각이 서로 맞지 않아요.");
  }
  return normalized;
}

function decodeEnvelope(raw: string): Exclude<StudioAutosaveSqliteReadResult, null> {
  let parsed: ReturnType<typeof parseStudioAutosaveEnvelope>;
  try {
    parsed = parseStudioAutosaveEnvelope(raw);
  } catch (cause) {
    if (cause instanceof StudioAutosaveUnsupportedVersionError) throw cause;
    throw new Error("SQLite 자동저장 envelope JSON이 손상됐어요.", { cause });
  }
  const { value } = parsed;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("SQLite 자동저장 envelope 형식이 올바르지 않아요.");
  }
  const envelope = value as Partial<StudioAutosaveSqliteEnvelope>;
  if (
    envelope.kind !== STUDIO_AUTOSAVE_SQLITE_ENVELOPE_KIND
    || envelope.version !== STUDIO_AUTOSAVE_SQLITE_ENVELOPE_VERSION
    || (envelope.state !== "snapshot" && envelope.state !== "cleared")
    || !validSavedAt(envelope.savedAt)
  ) {
    throw new Error("SQLite 자동저장 envelope 계약 정보가 맞지 않아요.");
  }
  if (envelope.state === "cleared") {
    if (envelope.payload !== null) {
      throw new Error("SQLite 자동저장 tombstone에 payload가 들어 있어요.");
    }
    return Object.freeze({ state: "cleared", savedAt: envelope.savedAt });
  }
  if (typeof envelope.payload !== "string") {
    throw new Error("SQLite 자동저장 snapshot payload가 없어요.");
  }
  return Object.freeze({
    state: "snapshot",
    savedAt: envelope.savedAt,
    payload: restoreSnapshot(parsed.document, envelope.savedAt),
  });
}

function markRecovered(
  result: Exclude<StudioAutosaveSqliteReadResult, null>,
): Exclude<StudioAutosaveSqliteReadResult, null> {
  return Object.freeze({ ...result, recoveredFrom: "last-known-good" as const });
}

async function readLastKnownGood(
  database: Pick<StudioLocalDatabase, "kvGet">,
  key: string,
): Promise<Exclude<StudioAutosaveSqliteReadResult, null> | null> {
  const raw = await database.kvGet(
    STUDIO_AUTOSAVE_SQLITE_NAMESPACE,
    studioAutosaveSqliteLastKnownGoodKey(key),
  );
  return raw === null ? null : markRecovered(decodeEnvelope(raw));
}

/**
 * 되살릴 수 있는 저장본인지 읽을 때와 같은 판정으로 본다. 더 최신 앱이 쓴 저장본이면 던진다.
 * 이 저장소가 쓴 저장본은 조각으로 넘겨받아 그림 글자를 다시 해석하지 않는다.
 */
function isRestorable(stored: string | StudioAutosaveSqliteSnapshot): boolean {
  try {
    if (typeof stored === "string") decodeEnvelope(stored);
    else restoreSnapshot(parseStudioJsonSegments(stored.payload), stored.savedAt);
    return true;
  } catch (cause) {
    if (cause instanceof StudioAutosaveUnsupportedVersionError) throw cause;
    return false;
  }
}

/** 그림 밖의 글이 이보다 긴 저장본은 붙잡아 두지 않는다. 획이 많은 쪽은 좌표를 글로 적은 것이 원고의 몇 배라, 두면 그만큼을 내내 쓴다. */
const KEPT_TEXT_MAX_LENGTH = 1_000_000;

function isSmallBesidesPictures({ payload }: StudioAutosaveSqliteSnapshot): boolean {
  return payload.reduce((total, { text, verbatim }) => total + (verbatim ? 0 : text.length), 0) <= KEPT_TEXT_MAX_LENGTH;
}

async function archiveCurrentEnvelope(
  database: Pick<StudioLocalDatabase, "kvGet" | "kvSet">,
  key: string,
  isCurrent: () => boolean,
  lineage: {
    readonly committed: StudioAutosaveSqliteSnapshot | null;
    /** 복구본을 이 저장소가 확인했거나 직접 쓴 원고. */
    readonly checkedRecoveryKeys: Set<string>;
    readonly outline: ReturnType<typeof createStudioKeyValueOutliner>;
  },
): Promise<void> {
  const known = lineage.committed?.key === key && lineage.checkedRecoveryKeys.has(key) ? lineage.committed : null;
  if (known && canCopyStudioKeyValues(database) && isRestorable(known)) {
    try {
      // 데이터베이스가 지금 행을 읽어, 마지막으로 확정한 글 그대로일 때만 그 행을 제자리에서 복구본으로 베낀다.
      const outline = await lineage.outline.buildAsync(encodeSnapshot(known), isCurrent);
      if (!isCurrent()) return;
      const copied = await database.kvCompareAndCopy(
        STUDIO_AUTOSAVE_SQLITE_NAMESPACE, key, studioAutosaveSqliteLastKnownGoodKey(key), outline,
      );
      if (copied || !isCurrent()) return;
    } catch {
      // 베끼지 못했거나 응답을 잃었으면 아래에서 행을 직접 읽어 판단한다.
    }
  }
  if (!isCurrent()) return;
  const raw = await database.kvGet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, key);
  if (!isCurrent()) return;
  // 마지막으로 확정한 글과 한 글자도 다르지 않으면 그 뒤로 다른 기록이 없었다. 이때는 그림까지 다시 해석하지 않는다.
  const own = raw !== null && lineage.committed?.key === key
    && studioJsonSegmentsEqual(encodeSnapshot(lineage.committed), raw) ? lineage.committed : null;
  // Only rotate a fully validated authority row. A corrupt primary must never overwrite the
  // last-known-good generation that may still be the user's only recoverable draft.
  const restorable = raw !== null && isRestorable(own ?? raw);
  if (!own || !lineage.checkedRecoveryKeys.has(key)) {
    assertStudioAutosaveReaderSupported(await database.kvGet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, studioAutosaveSqliteLastKnownGoodKey(key)));
    lineage.checkedRecoveryKeys.add(key);
  }
  if (raw === null || !restorable || !isCurrent()) return;

  try {
    await database.kvSet(
      STUDIO_AUTOSAVE_SQLITE_NAMESPACE,
      studioAutosaveSqliteLastKnownGoodKey(key),
      raw,
    );
  } catch {
    // The newest primary write is more important than rotating an optional recovery generation.
    // The outer write still reports its own failure through the existing save reliability path.
  }
}

export function createStudioAutosaveSqliteStore(
  database: Pick<StudioLocalDatabase, "kvGet" | "kvSet">,
): StudioAutosaveSqlitePort {
  type CommittedPrimary = Readonly<{ seq: number; envelope: string }>;
  type Mutation = Readonly<{ completion: Promise<void>; seq: number }>;
  type MutationGroup = {
    latest: Mutation;
    pending: number;
    nextSeq: number;
    latestCommitted: CommittedPrimary | null;
  };
  const mutations = new Map<string, MutationGroup>();
  const unsupportedKeys = new Map<string, StudioAutosaveUnsupportedVersionError>();
  const checkedRecoveryKeys = new Set<string>();
  const outline = createStudioKeyValueOutliner();
  /** 마지막으로 확정한 저장본 하나. 다음 저장이 복구본으로 옮길 때 내용을 다시 해석하지 않으려고 둔다. */
  let committed: StudioAutosaveSqliteSnapshot | null = null;

  /** 그림이 없거나 그림 밖의 글이 긴 원고는 그 글을 붙잡게 되므로 두지 않고, 다음 저장이 행을 다시 해석하게 한다. 앞서 잰 그림의 글도 함께 놓는다. */
  function remember(snapshot: StudioAutosaveSqliteSnapshot | null): void {
    committed = snapshot?.payload.some(({ verbatim }) => verbatim) && isSmallBesidesPictures(snapshot) ? snapshot : null;
    outline.retain(committed?.payload ?? []);
  }

  function mutate(
    key: string,
    execute: (
      isCurrent: () => boolean,
      commitPrimary: (envelope: string) => Promise<void>,
    ) => Promise<void>,
  ): Promise<void> {
    let resolveCompletion!: () => void;
    let rejectCompletion!: (cause: unknown) => void;
    const completion = new Promise<void>((resolve, reject) => {
      resolveCompletion = resolve;
      rejectCompletion = reject;
    });
    const existingGroup = mutations.get(key);
    const seq = (existingGroup?.nextSeq ?? 0) + 1;
    const mutation: Mutation = { completion, seq };
    const group: MutationGroup = existingGroup ?? {
      latest: mutation,
      pending: 0,
      nextSeq: seq,
      latestCommitted: null,
    };
    group.latest = mutation;
    group.nextSeq = seq;
    group.pending += 1;
    mutations.set(key, group);

    async function commitPrimary(primaryEnvelope: string): Promise<void> {
      await database.kvSet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, key, primaryEnvelope);
      if (!group.latestCommitted || seq >= group.latestCommitted.seq) {
        group.latestCommitted = { seq, envelope: primaryEnvelope };
        return;
      }
      // 병행 중인 더 최신 컷/tombstone 저장이 먼저 커밋된 뒤 과거 비동기 쓰기가 뒤늦게 완료된 경우,
      // 방금 덮어쓴 주 슬롯을 최신 확정 envelope 로 즉시 복구해 과거 컷 역전을 막는다.
      let repairedSeq = seq;
      while (group.latestCommitted && group.latestCommitted.seq > repairedSeq) {
        const newer = group.latestCommitted;
        repairedSeq = newer.seq;
        await database.kvSet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, key, newer.envelope);
      }
    }

    async function finish() {
      let outcome: { failed: false } | { failed: true; cause: unknown } = { failed: false };
      try {
        // Start immediately: an emergency primary must not queue behind an older recovery RPC.
        await execute(() => group.latest === mutation, commitPrimary);
      } catch (cause) {
        outcome = { failed: true, cause };
      }

      // Superseded callers share the newest result instead of acknowledging a snapshot that was
      // skipped. Follow further successors too if another mutation starts while awaiting a receipt.
      let observed = mutation;
      while (group.latest !== observed) {
        observed = group.latest;
        try {
          await observed.completion;
          outcome = { failed: false };
        } catch (cause) {
          outcome = { failed: true, cause };
        }
      }
      if (outcome.failed) rejectCompletion(outcome.cause);
      else resolveCompletion();
      group.pending -= 1;
      if (group.pending === 0) mutations.delete(key);
    }

    void finish();
    return completion;
  }

  return Object.freeze({
    async read(key: string) {
      const raw = await database.kvGet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, key);
      try {
        if (raw === null) return await readLastKnownGood(database, key);
        return decodeEnvelope(raw);
      } catch (primaryCause) {
        if (primaryCause instanceof StudioAutosaveUnsupportedVersionError) { unsupportedKeys.set(key, primaryCause); throw primaryCause; }
        try {
          const recovered = await readLastKnownGood(database, key);
          if (recovered !== null) return recovered;
        } catch (recoveryCause) {
          if (recoveryCause instanceof StudioAutosaveUnsupportedVersionError) { unsupportedKeys.set(key, recoveryCause); throw recoveryCause; }
          throw new AggregateError(
            [primaryCause, recoveryCause],
            "SQLite 자동저장 주 저장본과 마지막 정상 저장본이 모두 손상됐어요.",
            { cause: recoveryCause },
          );
        }
        throw primaryCause;
      }
    },

    async write(
      key: string,
      payload: StudioAutosavePayload,
      options?: StudioAutosaveSqliteWriteOptions,
    ) {
      if (!studioAutosaveHasContent(payload)) {
        throw new Error("내용이 없는 Studio 자동저장은 SQLite snapshot으로 기록하지 않아요.");
      }
      assertSavedAt(payload.savedAt);
      const snapshot: StudioAutosaveSqliteSnapshot = Object.freeze({
        key, savedAt: payload.savedAt, payload: serializeStudioAutosaveSegments(payload),
      });
      const envelope = joinStudioJsonSegments(encodeSnapshot(snapshot));
      // beforeunload can suspend the recovery-read response before this document submits its
      // newest snapshot. Emergency writes submit the primary without that round trip, retaining
      // the existing recovery generation until a normal write rotates it. Success still requires
      // the primary commit below; dispatch alone is not a durability receipt.
      return mutate(key, async (isCurrent, commitPrimary) => {
        if (unsupportedKeys.has(key)) throw unsupportedKeys.get(key);
        if (options?.mode !== "emergency") {
          try { await archiveCurrentEnvelope(database, key, isCurrent, { committed, checkedRecoveryKeys, outline }); }
          catch (cause) { if (cause instanceof StudioAutosaveUnsupportedVersionError) unsupportedKeys.set(key, cause); throw cause; }
        }
        if (!isCurrent()) return;
        await commitPrimary(envelope);
        // 긴급 저장은 앞 행을 보지 않고 덮는다. 그 사이 더 최신 앱이 복구본을 적었을 수 있어 다음 저장이 다시 확인한다.
        if (options?.mode === "emergency") checkedRecoveryKeys.delete(key);
        if (isCurrent()) remember(snapshot);
      });
    },

    async clear(key: string, savedAt = new Date().toISOString()) {
      const tombstone = encodeTombstone(savedAt);
      remember(null);
      // Commit the recovery tombstone first. If it cannot be made durable, the operation fails
      // while the primary snapshot remains intact; acknowledging success would allow that older
      // recovery generation to resurrect after a later primary-row failure.
      return mutate(key, async (isCurrent, commitPrimary) => {
        if (unsupportedKeys.has(key)) throw unsupportedKeys.get(key);
        const existing = await Promise.all([key, studioAutosaveSqliteLastKnownGoodKey(key)].map((candidate) => database.kvGet(STUDIO_AUTOSAVE_SQLITE_NAMESPACE, candidate)));
        for (const raw of existing) assertStudioAutosaveReaderSupported(raw);
        if (!isCurrent()) return;
        await database.kvSet(
          STUDIO_AUTOSAVE_SQLITE_NAMESPACE,
          studioAutosaveSqliteLastKnownGoodKey(key),
          tombstone,
        );
        if (!isCurrent()) return;
        await commitPrimary(tombstone);
      });
    },
  });
}

/** Lazy product entry: shares the single app-lifetime OPFS SQLite handle with history/tournament. */
export async function acquireStudioAutosaveSqliteStore(): Promise<StudioAutosaveSqlitePort> {
  return createStudioAutosaveSqliteStore(await acquireStudioLocalDatabase());
}
