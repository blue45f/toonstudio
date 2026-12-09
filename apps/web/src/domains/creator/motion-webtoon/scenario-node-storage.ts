import { z } from "zod";
import {
  DEFAULT_TONE_STYLE_PROFILES,
  parseScenarioToNodeGraph,
  scenarioNodeGraphDocumentSchema,
  toneStyleProfileSchema,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { StudioLocalDatabase } from "../studio-local-database";
import { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";
import { ScenarioStorageUserError } from "./scenario-storage-error";

const draftSchema = z.object({
  version: z.literal(1),
  graph: scenarioNodeGraphDocumentSchema,
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  dirty: z.boolean(),
  writerId: z.string().min(1).max(100).optional(),
}).strict();
export type SavedScenarioDraft = z.infer<typeof draftSchema>;
const envelopeSchema = z.object({
  version: z.literal(1),
  storageRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
  draft: draftSchema,
}).strict();
const customTonesSchema = z.array(toneStyleProfileSchema).max(32).refine(
  (values) => new Set(values.map((item) => item.id)).size === values.length,
);
const DRAFT_NAMESPACE = "studio-scenario-documents";
const RECENT_NAMESPACE = "studio-scenario-recent";
const TONE_NAMESPACE = "studio-scenario-tones";
const documentKey = (actorId: string, projectId: string): string =>
  JSON.stringify([actorId, projectId]);

export interface ScenarioDraftSnapshot {
  readonly draft: SavedScenarioDraft;
  readonly storageRevision: number;
  readonly warning: string | null;
}
export interface ScenarioNodeStorage {
  loadDraft(actorId: string | null, projectId?: string): Promise<ScenarioDraftSnapshot>;
  claimDraft(actorId: string, expected: ScenarioDraftSnapshot, writerId: string): Promise<ScenarioDraftSnapshot>;
  saveDraft(actorId: string, draft: SavedScenarioDraft, expectedStorageRevision: number): Promise<ScenarioDraftSnapshot>;
  loadTones(actorId: string | null): Promise<readonly ToneStyleProfile[]>;
  saveTones(actorId: string | null, profiles: readonly ToneStyleProfile[], inMemory?: readonly ToneStyleProfile[]): Promise<readonly ToneStyleProfile[]>;
  retry(): Promise<void>;
}
export interface ScenarioNodeStoragePorts {
  readonly database: () => Promise<Pick<StudioLocalDatabase, "kvGet" | "kvSet">>;
  readonly runExclusive: <T>(actorId: string, task: () => Promise<T>) => Promise<T>;
  readonly retry?: () => Promise<void>;
}
export class ScenarioDraftConflictError extends ScenarioStorageUserError {
  constructor() {
    super("다른 탭의 원고 또는 저장 revision이 바뀌어 덮어쓰지 않았어요. 현재 원고를 JSON으로 내려받아 보관해 주세요.");
    this.name = "ScenarioDraftConflictError";
  }
}

export function defaultScenarioGraph(): ScenarioNodeGraphDocument {
  return parseScenarioToNodeGraph({
    title: "마지막 열차의 기록", rawScenarioText: DEFAULT_SAMPLE_SCENARIO_TEXT, genre: "modern-thriller",
  });
}
export function emptyScenarioDraft(projectId?: string): SavedScenarioDraft {
  const graph = defaultScenarioGraph();
  return { version: 1, graph: projectId ? { ...graph, projectId } : graph, revision: 0, dirty: true };
}
/** 명시적 이전 자료 가져오기와 SQLite 읽기에 같은 크기·스키마 검증을 적용한다. */
export function parseSavedScenarioDraft(raw: string): SavedScenarioDraft {
  if (raw.length > 2_200_000) throw new ScenarioStorageUserError("저장 원고 크기 제한을 넘었어요. 원본은 그대로 보존했어요.");
  return draftSchema.parse(JSON.parse(raw));
}
export function parseSavedCustomToneProfiles(raw: string): readonly ToneStyleProfile[] {
  if (raw.length > 128_000) throw new ScenarioStorageUserError("문체 저장 자료의 크기 제한을 넘었어요. 원본은 그대로 보존했어요.");
  return customTonesSchema.parse(JSON.parse(raw));
}
function withDefaults(custom: readonly ToneStyleProfile[]): readonly ToneStyleProfile[] {
  return [...DEFAULT_TONE_STYLE_PROFILES, ...custom.filter(
    (item) => !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === item.id),
  )];
}
function readEnvelope(raw: string | null): z.infer<typeof envelopeSchema> | null {
  if (raw === null) return null;
  if (raw.length > 2_201_000) throw new ScenarioStorageUserError("기기 원고 크기 제한을 넘었어요. 기존 자료를 덮어쓰지 않았어요.");
  return envelopeSchema.parse(JSON.parse(raw));
}
function sameContent(a: SavedScenarioDraft, b: SavedScenarioDraft): boolean {
  return JSON.stringify({ graph: a.graph, revision: a.revision, dirty: a.dirty })
    === JSON.stringify({ graph: b.graph, revision: b.revision, dirty: b.dirty });
}
async function writeVerified(
  database: Pick<StudioLocalDatabase, "kvGet" | "kvSet">,
  namespace: string, key: string, next: string,
): Promise<void> {
  let failed = false;
  let failure: unknown;
  try { await database.kvSet(namespace, key, next); }
  catch (cause) { failed = true; failure = cause; }
  // Worker 응답만 실패했을 수 있으므로 실제 후보와 일치할 때만 완료로 인정한다.
  const current = await database.kvGet(namespace, key);
  if (current !== next) {
    if (failed) throw failure;
    throw new ScenarioStorageUserError("기기 저장 결과를 확인하지 못했어요. 현재 원고를 JSON으로 내려받아 보관해 주세요.");
  }
}

export function createScenarioNodeStorage(ports: ScenarioNodeStoragePorts): ScenarioNodeStorage {
  const readTones = async (database: Awaited<ReturnType<ScenarioNodeStoragePorts["database"]>>, actorId: string) => {
    const raw = await database.kvGet(TONE_NAMESPACE, actorId);
    return raw === null ? [] : parseSavedCustomToneProfiles(raw);
  };
  return {
    async loadDraft(actorId, projectId) {
      if (!actorId) return { draft: emptyScenarioDraft(projectId), storageRevision: 0, warning: null };
      return ports.runExclusive(actorId, async () => {
        const database = await ports.database();
        const selected = projectId ?? await database.kvGet(RECENT_NAMESPACE, actorId);
        if (selected === null) return { draft: emptyScenarioDraft(), storageRevision: 0, warning: null };
        if (!selected || selected.length > 200) throw new ScenarioStorageUserError("최근 기기 원고 식별자가 손상됐어요. 기존 자료를 보존했어요.");
        const envelope = readEnvelope(await database.kvGet(DRAFT_NAMESPACE, documentKey(actorId, selected)));
        if (!envelope) {
          if (!projectId) throw new ScenarioStorageUserError("최근 원고의 저장 자료를 찾지 못했어요. 기존 기록을 보존했어요.");
          return { draft: emptyScenarioDraft(projectId), storageRevision: 0, warning: null };
        }
        if (envelope.draft.graph.projectId !== selected) throw new ScenarioStorageUserError("기기 원고의 작품 범위가 일치하지 않아요.");
        return { draft: envelope.draft, storageRevision: envelope.storageRevision, warning: null };
      });
    },
    async claimDraft(actorId, expected, writerId) {
      if (!actorId) throw new ScenarioDraftConflictError();
      return ports.runExclusive(actorId, async () => {
        const database = await ports.database();
        const key = documentKey(actorId, expected.draft.graph.projectId);
        const previous = readEnvelope(await database.kvGet(DRAFT_NAMESPACE, key));
        if ((previous?.storageRevision ?? 0) !== expected.storageRevision
          || (previous && !sameContent(previous.draft, expected.draft))) throw new ScenarioDraftConflictError();
        const draft = draftSchema.parse({ ...expected.draft, writerId });
        if (!previous) return { draft, storageRevision: 0, warning: null };
        if (previous.draft.writerId === writerId) {
          await writeVerified(database, RECENT_NAMESPACE, actorId, draft.graph.projectId);
          return { draft, storageRevision: previous.storageRevision, warning: null };
        }
        const next = envelopeSchema.parse({ version: 1, storageRevision: previous.storageRevision + 1, draft });
        await writeVerified(database, DRAFT_NAMESPACE, key, JSON.stringify(next));
        await writeVerified(database, RECENT_NAMESPACE, actorId, draft.graph.projectId);
        return { draft, storageRevision: next.storageRevision, warning: null };
      });
    },
    async saveDraft(actorId, input, expectedStorageRevision) {
      const draft = draftSchema.parse(input);
      if (!actorId || !draft.writerId) throw new ScenarioDraftConflictError();
      if (!Number.isSafeInteger(expectedStorageRevision) || expectedStorageRevision < 0) throw new ScenarioDraftConflictError();
      const serializedDraft = JSON.stringify(draft);
      if (serializedDraft.length > 2_200_000) throw new ScenarioStorageUserError("원고가 기기 저장 크기 제한을 넘었어요. JSON으로 내려받아 보관해 주세요.");
      return ports.runExclusive(actorId, async () => {
        const database = await ports.database();
        const key = documentKey(actorId, draft.graph.projectId);
        const previous = readEnvelope(await database.kvGet(DRAFT_NAMESPACE, key));
        if ((previous?.storageRevision ?? 0) !== expectedStorageRevision
          || (previous && (previous.draft.graph.projectId !== draft.graph.projectId
            || previous.draft.revision > draft.revision || previous.draft.writerId !== draft.writerId))) {
          throw new ScenarioDraftConflictError();
        }
        const next = envelopeSchema.parse({ version: 1, storageRevision: expectedStorageRevision + 1, draft });
        await writeVerified(database, DRAFT_NAMESPACE, key, JSON.stringify(next));
        let warning: string | null = null;
        try { await writeVerified(database, RECENT_NAMESPACE, actorId, draft.graph.projectId); }
        catch {
          warning = "원고는 기기에 저장했지만 최근 원고 목록을 갱신하지 못했어요. JSON으로도 내려받고 기기 저장을 다시 확인해 주세요.";
        }
        return { draft, storageRevision: next.storageRevision, warning };
      });
    },
    async loadTones(actorId) {
      if (!actorId) return DEFAULT_TONE_STYLE_PROFILES;
      return ports.runExclusive(actorId, async () => withDefaults(await readTones(await ports.database(), actorId)));
    },
    async saveTones(actorId, input, inMemory = DEFAULT_TONE_STYLE_PROFILES) {
      const incoming = customTonesSchema.parse(input);
      const merge = (previous: readonly ToneStyleProfile[]) => {
        const merged = new Map(previous.filter(
          (item) => !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === item.id),
        ).map((item) => [item.id, item]));
        for (const profile of incoming) merged.set(profile.id, profile);
        return customTonesSchema.parse([...merged.values()]);
      };
      if (!actorId) return withDefaults(merge(inMemory));
      return ports.runExclusive(actorId, async () => {
        const database = await ports.database();
        const next = merge(await readTones(database, actorId));
        const serialized = JSON.stringify(next);
        if (serialized.length > 128_000) throw new ScenarioStorageUserError("문체 저장 크기 제한을 넘었어요. .ton 파일은 그대로 보관해 주세요.");
        await writeVerified(database, TONE_NAMESPACE, actorId, serialized);
        return withDefaults(next);
      });
    },
    async retry() { await ports.retry?.(); },
  };
}

interface ScenarioLockManager {
  request<T>(name: string, options: { readonly mode: "exclusive" }, task: () => Promise<T>): Promise<T>;
}
async function runProductExclusive<T>(actorId: string, task: () => Promise<T>): Promise<T> {
  let manager: ScenarioLockManager | undefined;
  try { manager = typeof navigator === "undefined" ? undefined : navigator.locks; }
  catch { throw new ScenarioStorageUserError("기기 저장 잠금을 확인하지 못했어요. JSON으로 내려받아 보관해 주세요."); }
  if (!manager) throw new ScenarioStorageUserError("Web Locks가 없어 기기 원고를 안전하게 저장할 수 없어요. JSON으로 내려받아 보관해 주세요.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(["scenario-node", actorId])));
  const lockName = "toonstudio-scenario-storage:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return manager.request(lockName, { mode: "exclusive" }, task);
}
export const scenarioNodeStorage: ScenarioNodeStorage = createScenarioNodeStorage({
  database: async () => (await import("../studio-local-database-runtime")).acquireStudioLocalDatabase(),
  runExclusive: runProductExclusive,
  retry: async () => { await (await import("../studio-local-database-runtime")).retryFailedStudioLocalDatabaseOpen(); },
});
export const loadSavedScenarioDraft = scenarioNodeStorage.loadDraft;
export const claimScenarioDraft = scenarioNodeStorage.claimDraft;
export const saveScenarioDraft = scenarioNodeStorage.saveDraft;
export const loadSavedToneProfiles = scenarioNodeStorage.loadTones;
export function saveCustomToneProfile(
  profile: ToneStyleProfile, actorId: string | null = null, inMemory?: readonly ToneStyleProfile[],
): Promise<readonly ToneStyleProfile[]> {
  return scenarioNodeStorage.saveTones(actorId, [profile], inMemory);
}
