import { z } from "zod";
import {
  DEFAULT_TONE_STYLE_PROFILES,
  parseScenarioToNodeGraph,
  scenarioNodeGraphDocumentSchema,
  toneStyleProfileSchema,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";
import {
  captureScenarioDeviceGuard,
  commitScenarioDeviceRecord,
  readScenarioDeviceRecord,
  readScenarioLegacyValue,
  scenarioDeviceKey,
  type ScenarioDeviceGuard,
} from "./scenario-device-store";

const MAX_DRAFT_CHARS = 2_200_000;
const MAX_TONE_CHARS = 128_000;
const draftSchema = z.object({
  version: z.literal(1),
  graph: scenarioNodeGraphDocumentSchema,
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  dirty: z.boolean(),
  writerId: z.string().min(1).max(100).optional(),
}).strict();
export type SavedScenarioDraft = z.infer<typeof draftSchema>;
const draftKey = (actorId: string): string => `ts_scenario_node_graph_doc:${encodeURIComponent(actorId)}`;
const tonesKey = (actorId: string): string => `ts_scenario_custom_tone_profiles:${encodeURIComponent(actorId)}`;
const ledgerSchema = z.object({
  schemaVersion: z.literal(1),
  draftRaw: z.string().max(MAX_DRAFT_CHARS).nullable(),
  unreadableRaw: z.string().max(MAX_DRAFT_CHARS).nullable(),
}).strict();
type DraftLedger = z.infer<typeof ledgerSchema>;
const customTonesSchema = z.array(toneStyleProfileSchema).max(32)
  .refine((values) => new Set(values.map((item) => item.id)).size === values.length);

export function defaultScenarioGraph(): ScenarioNodeGraphDocument {
  return parseScenarioToNodeGraph({ title: "마지막 열차의 기록", rawScenarioText: DEFAULT_SAMPLE_SCENARIO_TEXT, genre: "modern-thriller" });
}
export function defaultScenarioDraft(): SavedScenarioDraft {
  return { version: 1, graph: defaultScenarioGraph(), revision: 0, dirty: true };
}

function draftRecord(actorId: string, current?: ScenarioDeviceGuard, importLegacy = false) {
  return readScenarioDeviceRecord({
    namespace: "studio-scenario-node-drafts", key: scenarioDeviceKey(actorId), maxBytes: 12 * 1024 * 1024, current,
    legacy: importLegacy ? () => {
      const draftRaw = readScenarioLegacyValue(draftKey(actorId), MAX_DRAFT_CHARS);
      const unreadableRaw = readScenarioLegacyValue(`${draftKey(actorId)}:unreadable`, MAX_DRAFT_CHARS);
      return draftRaw === null && unreadableRaw === null ? null : JSON.stringify({ schemaVersion: 1, draftRaw, unreadableRaw });
    } : undefined,
  });
}

export async function importLegacyScenarioDraft(actorId: string | null, current?: ScenarioDeviceGuard): Promise<boolean> {
  if (!actorId) throw new Error("이전 원고를 가져오려면 해당 계정으로 로그인해 주세요.");
  return (await draftRecord(actorId, current, true)).imported;
}

function parseLedger(raw: string | null): DraftLedger {
  return raw === null ? { schemaVersion: 1, draftRaw: null, unreadableRaw: null } : ledgerSchema.parse(JSON.parse(raw));
}
function parseDraft(raw: string | null): SavedScenarioDraft | null {
  if (raw === null) return null;
  if (raw.length > MAX_DRAFT_CHARS) throw new Error("저장 원고 크기 제한");
  return draftSchema.parse(JSON.parse(raw));
}

export async function loadSavedScenarioDraft(actorId: string | null, current?: ScenarioDeviceGuard): Promise<{
  readonly draft: SavedScenarioDraft;
  readonly warning: string | null;
}> {
  if (!actorId) return { draft: defaultScenarioDraft(), warning: null };
  try {
    const record = await draftRecord(actorId, current);
    return { draft: parseDraft(parseLedger(record.raw).draftRaw) ?? defaultScenarioDraft(), warning: null };
  } catch {
    return { draft: defaultScenarioDraft(), warning: "이 계정의 기기 복구본을 읽지 못했어요. 기존 원문은 보존했고 새 편집본을 저장하기 전에 복구 사본을 확인해요." };
  }
}

/** 읽었던 원고·revision·dirty가 그대로인 때에만 같은 원장에서 쓰기 소유를 인수한다. */
export async function claimScenarioDraft(actorId: string | null, expected: SavedScenarioDraft, writerId: string, current?: ScenarioDeviceGuard): Promise<boolean> {
  if (!actorId) return false;
  try {
    const record = await draftRecord(actorId, current);
    const ledger = parseLedger(record.raw);
    const previous = parseDraft(ledger.draftRaw);
    if (previous === null) return true;
    const content = (value: SavedScenarioDraft): string => JSON.stringify({ graph: value.graph, revision: value.revision, dirty: value.dirty });
    if (content(previous) !== content(expected)) return false;
    const owned = draftSchema.parse({ ...previous, writerId });
    return await commitScenarioDeviceRecord(record, JSON.stringify({ ...ledger, draftRaw: JSON.stringify(owned) }));
  } catch { return false; }
}

export async function saveScenarioDraft(actorId: string | null, draft: SavedScenarioDraft, current?: ScenarioDeviceGuard): Promise<boolean> {
  if (!actorId) return false;
  const serialized = JSON.stringify(draftSchema.parse(draft));
  if (serialized.length > MAX_DRAFT_CHARS) throw new Error("저장 원고 크기 제한");
  try {
    const record = await draftRecord(actorId, current);
    let ledger: DraftLedger;
    try { ledger = parseLedger(record.raw); }
    catch {
      // 원장 자체가 손상돼도 원문 전체를 복구 사본으로 남긴 뒤에만 교체한다.
      if (record.raw === null || record.raw.length > MAX_DRAFT_CHARS) return false;
      ledger = { schemaVersion: 1, draftRaw: record.raw, unreadableRaw: null };
    }
    let previous: SavedScenarioDraft | null = null;
    try { previous = parseDraft(ledger.draftRaw); }
    catch {
      if (ledger.unreadableRaw !== null && ledger.unreadableRaw !== ledger.draftRaw) return false;
      ledger = { ...ledger, unreadableRaw: ledger.draftRaw };
    }
    if (previous) {
      if (previous.graph.projectId === draft.graph.projectId && previous.revision > draft.revision) return false;
      if (previous.writerId && draft.writerId && previous.writerId !== draft.writerId && previous.dirty
        && JSON.stringify(previous.graph) !== JSON.stringify(draft.graph)) return false;
    }
    // 손상 원문과 새 원고를 하나의 SQLite 행에 CAS해 둘 중 하나만 남는 상태를 만들지 않는다.
    return await commitScenarioDeviceRecord(record, JSON.stringify({ ...ledger, draftRaw: serialized }));
  } catch { return false; }
}

function toneRecord(actorId: string, current?: ScenarioDeviceGuard, importLegacy = false) {
  return readScenarioDeviceRecord({
    namespace: "studio-scenario-tone-profiles", key: scenarioDeviceKey(actorId), maxBytes: MAX_TONE_CHARS * 4, current,
    legacy: importLegacy ? () => readScenarioLegacyValue(tonesKey(actorId), MAX_TONE_CHARS) : undefined,
  });
}

export async function importLegacyScenarioToneProfiles(actorId: string | null, current?: ScenarioDeviceGuard): Promise<boolean> {
  if (!actorId) throw new Error("이전 문체를 가져오려면 해당 계정으로 로그인해 주세요.");
  return (await toneRecord(actorId, current, true)).imported;
}
function parseCustomTones(raw: string | null): readonly ToneStyleProfile[] {
  if (raw === null) return [];
  if (raw.length > MAX_TONE_CHARS) throw new Error("저장 문체 크기 제한");
  return customTonesSchema.parse(JSON.parse(raw));
}
function withPresets(profiles: readonly ToneStyleProfile[]): readonly ToneStyleProfile[] {
  return [...DEFAULT_TONE_STYLE_PROFILES, ...profiles.filter((profile) => !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === profile.id))];
}

export async function loadSavedToneProfiles(actorId: string | null = null, current?: ScenarioDeviceGuard): Promise<readonly ToneStyleProfile[]> {
  if (!actorId) return DEFAULT_TONE_STYLE_PROFILES;
  return withPresets(parseCustomTones((await toneRecord(actorId, current)).raw));
}

export async function saveCustomToneProfile(profile: ToneStyleProfile, actorId: string | null = null,
  inMemoryProfiles: readonly ToneStyleProfile[] = DEFAULT_TONE_STYLE_PROFILES, current?: ScenarioDeviceGuard,
): Promise<readonly ToneStyleProfile[]> {
  const clean = toneStyleProfileSchema.parse(profile);
  const guard = captureScenarioDeviceGuard(current);
  const merge = (profiles: readonly ToneStyleProfile[]) => customTonesSchema.parse([
    ...profiles.filter((item) => item.id !== clean.id && !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === item.id)), clean,
  ]);
  if (!actorId) return withPresets(merge(inMemoryProfiles));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const record = await toneRecord(actorId, guard);
    const next = merge(record.raw === null ? inMemoryProfiles : parseCustomTones(record.raw));
    const raw = JSON.stringify(next);
    if (raw.length > MAX_TONE_CHARS) throw new Error("문체 프로필 크기가 저장 한도를 넘어요.");
    if (await commitScenarioDeviceRecord(record, raw)) return withPresets(next);
  }
  throw new Error("다른 탭에서 문체가 바뀌어 저장하지 못했어요. 현재 문체 파일은 보존해 주세요.");
}
