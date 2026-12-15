import { PLOTR_ART_STYLE_PRESETS } from "../planning/story-beats/story-beat-consistency-and-batch";
import type {
  PlotrArtStyleDna,
  PlotrArtStylePresetId,
} from "../planning/story-beats/story-beat-types";
import { acquireStudioLocalDatabase } from "../workspace/local-database-runtime";
import type { ConsistencyAssetSlot } from "./StudioConsistencyAssetStrip";
import {
  commitExpandedLiveWorkspace,
  readExpandedLiveWorkspace,
} from "./studio-expanded-tool-live-adapters";

export const STUDIO_CONSISTENCY_PAYLOAD_EVENT = "studio:consistency-payload-updated";
const SQLITE_CONSISTENCY_NAMESPACE = "studio-consistency-references";

export interface ConsistencyStyleTrainerDna extends PlotrArtStyleDna {
  readonly styleKeywords: readonly string[];
}

export interface CanonicalConsistencyAnchor {
  readonly slotId: string;
  readonly name: string;
  readonly imageRef: string | null;
  readonly styleNotes: string;
  readonly pinnedToActiveCut: boolean;
}

export interface CanonicalConsistencyReferencePayload {
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly cutId: string | null;
  readonly updatedAt: string;
  readonly charAnchors: readonly CanonicalConsistencyAnchor[];
  readonly bgAnchors: readonly CanonicalConsistencyAnchor[];
  readonly propAnchors: readonly CanonicalConsistencyAnchor[];
  readonly styleDna: ConsistencyStyleTrainerDna;
  readonly batchCutPromptContext: string;
}

export interface StoredConsistencyReferenceSession {
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly slots: readonly ConsistencyAssetSlot[];
  readonly styleDna: ConsistencyStyleTrainerDna;
  readonly updatedAt: string;
  readonly persistenceBackend: "sqlite-opfs" | "workspace-local" | "memory";
}

const memorySessionStore = new Map<string, StoredConsistencyReferenceSession>();
let latestCanonicalPayload: CanonicalConsistencyReferencePayload | null = null;

export function createDefaultConsistencyStyleDna(
  presetId: PlotrArtStylePresetId = "anime",
): ConsistencyStyleTrainerDna {
  const base =
    PLOTR_ART_STYLE_PRESETS.find((item) => item.presetId === presetId) ??
    PLOTR_ART_STYLE_PRESETS[1]!;
  return {
    ...base,
    styleKeywords: [base.labelKo, base.coloringTone, base.proportionStyle],
  };
}

function toAnchorList(
  slots: readonly ConsistencyAssetSlot[],
  category: ConsistencyAssetSlot["category"],
  activeCutId: string | null,
): readonly CanonicalConsistencyAnchor[] {
  return slots
    .filter((slot) => slot.category === category)
    .map((slot) => ({
      slotId: slot.id,
      name: slot.name,
      imageRef: slot.imageRef ?? null,
      styleNotes: slot.styleNotes ?? "",
      pinnedToActiveCut: Boolean(activeCutId && slot.pinnedCutIds.includes(activeCutId)),
    }));
}

export function buildCanonicalConsistencyPayload(
  projectId: string,
  cutId: string | null,
  slots: readonly ConsistencyAssetSlot[],
  styleDna: ConsistencyStyleTrainerDna,
): CanonicalConsistencyReferencePayload {
  const charAnchors = toAnchorList(slots, "character", cutId);
  const bgAnchors = toAnchorList(slots, "background", cutId);
  const propAnchors = toAnchorList(slots, "prop", cutId);

  const summaryParts = [
    `스타일:${styleDna.labelKo}(선두께${styleDna.lineWeight}, 질감${styleDna.textureGrain}%)`,
    charAnchors.length > 0 ? `인물[${charAnchors.map((a) => a.name).join(",")}]` : null,
    bgAnchors.length > 0 ? `배경[${bgAnchors.map((a) => a.name).join(",")}]` : null,
    propAnchors.length > 0 ? `소품[${propAnchors.map((a) => a.name).join(",")}]` : null,
    styleDna.styleKeywords.length > 0 ? `키워드(${styleDna.styleKeywords.join(" · ")})` : null,
  ].filter((part): part is string => Boolean(part));

  return {
    schemaVersion: 1,
    projectId,
    cutId,
    updatedAt: new Date().toISOString(),
    charAnchors,
    bgAnchors,
    propAnchors,
    styleDna,
    batchCutPromptContext: summaryParts.join(" / "),
  };
}

export function emitCanonicalConsistencyPayload(
  payload: CanonicalConsistencyReferencePayload,
): CanonicalConsistencyReferencePayload {
  latestCanonicalPayload = payload;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<CanonicalConsistencyReferencePayload>(
        STUDIO_CONSISTENCY_PAYLOAD_EVENT,
        { detail: payload },
      ),
    );
  }
  return payload;
}

export function getLatestCanonicalConsistencyPayload(): CanonicalConsistencyReferencePayload | null {
  return latestCanonicalPayload;
}

function parseSessionJson(
  raw: string | null,
  projectId: string,
): StoredConsistencyReferenceSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredConsistencyReferenceSession> | null;
    if (!parsed || parsed.projectId !== projectId || !Array.isArray(parsed.slots)) {
      return null;
    }
    return {
      schemaVersion: 1,
      projectId,
      slots: parsed.slots,
      styleDna: parsed.styleDna ?? createDefaultConsistencyStyleDna(),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      persistenceBackend: "sqlite-opfs",
    };
  } catch {
    return null;
  }
}

async function tryReadSqliteSession(
  projectId: string,
): Promise<StoredConsistencyReferenceSession | null> {
  if (typeof Worker === "undefined") return null;
  try {
    const db = await acquireStudioLocalDatabase();
    const store = db.asAsyncKeyValueStore(SQLITE_CONSISTENCY_NAMESPACE);
    const raw = await store.get(`consistency:${projectId}`);
    return parseSessionJson(raw, projectId);
  } catch {
    return null;
  }
}

async function tryWriteSqliteSession(
  session: StoredConsistencyReferenceSession,
): Promise<boolean> {
  if (typeof Worker === "undefined") return false;
  try {
    const db = await acquireStudioLocalDatabase();
    const store = db.asAsyncKeyValueStore(SQLITE_CONSISTENCY_NAMESPACE);
    await store.set(`consistency:${session.projectId}`, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

/**
 * SQLite/OPFS를 1순위로 읽고, 미가용 시 확장 작업공간 스토어(workspace-local) 및 메모리 캐시로 안전하게 폴백한다.
 */
export async function loadConsistencyReferenceSession(
  projectId: string,
  fallbackSlots?: readonly ConsistencyAssetSlot[],
): Promise<StoredConsistencyReferenceSession> {
  const fromSqlite = await tryReadSqliteSession(projectId);
  if (fromSqlite) {
    memorySessionStore.set(projectId, fromSqlite);
    return fromSqlite;
  }
  const fromMemory = memorySessionStore.get(projectId);
  if (fromMemory) return fromMemory;

  const workspace = readExpandedLiveWorkspace(projectId);
  const resolvedSlots =
    fallbackSlots && fallbackSlots.length > 0 ? fallbackSlots : workspace.consistencySlots;
  const session: StoredConsistencyReferenceSession = {
    schemaVersion: 1,
    projectId,
    slots: resolvedSlots,
    styleDna: createDefaultConsistencyStyleDna(),
    updatedAt: workspace.updatedAt,
    persistenceBackend: "workspace-local",
  };
  memorySessionStore.set(projectId, session);
  return session;
}

export async function saveConsistencyReferenceSession(
  projectId: string,
  slots: readonly ConsistencyAssetSlot[],
  styleDna: ConsistencyStyleTrainerDna,
  cutId: string | null = null,
): Promise<StoredConsistencyReferenceSession> {
  const baseSession: StoredConsistencyReferenceSession = {
    schemaVersion: 1,
    projectId,
    slots: [...slots],
    styleDna,
    updatedAt: new Date().toISOString(),
    persistenceBackend: "memory",
  };

  commitExpandedLiveWorkspace(
    projectId,
    "consistency-asset-strip",
    `일관성 소재 ${slots.length}개 · ${styleDna.labelKo} 화풍 DNA를 저장했어요.`,
    (prev) => ({ ...prev, consistencySlots: [...slots] }),
    { payload: { slotCount: slots.length, stylePresetId: styleDna.presetId, activeCutId: cutId } },
  );

  const sqliteSaved = await tryWriteSqliteSession({
    ...baseSession,
    persistenceBackend: "sqlite-opfs",
  });
  const finalSession: StoredConsistencyReferenceSession = {
    ...baseSession,
    persistenceBackend: sqliteSaved ? "sqlite-opfs" : "workspace-local",
  };
  memorySessionStore.set(projectId, finalSession);
  emitCanonicalConsistencyPayload(
    buildCanonicalConsistencyPayload(projectId, cutId, slots, styleDna),
  );
  return finalSession;
}
