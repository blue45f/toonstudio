import {
  DEFAULT_TONE_STYLE_PROFILES,
  parseScenarioToNodeGraph,
  toneStyleProfileSchema,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";

import { DEFAULT_SAMPLE_SCENARIO_TEXT } from "./scenario-node-sample";
import {
  ScenarioStorageUserError,
  rethrowScenarioStorageOwnershipBusyError,
  scenarioStorageFailureMessage,
} from "./scenario-storage-error";
import {
  captureScenarioDeviceGuard,
  commitScenarioDeviceRecord,
  readScenarioDeviceRecord,
  readScenarioLegacyValue,
  scenarioDeviceKey,
  type ScenarioDeviceGuard,
} from "./scenario-device-store";

import {
  MAX_SCENARIO_DRAFT_CHARS as MAX_DRAFT_CHARS, MAX_SCENARIO_TONE_CHARS as MAX_TONE_CHARS,
  savedScenarioDraftSchema as draftSchema, parseScenarioLedger as parseLedger, parseScenarioDraft as parseDraft,
  scenarioCustomTonesSchema as customTonesSchema, scenarioDraftContent, parseRetainedScenarioDraft, nextScenarioStorageRevision,
  type ScenarioDraftLedger as DraftLedger, type SavedScenarioDraft,
} from "./scenario-storage-contract";
import { preserveScenarioSource, resolveScenarioDraftSources, assertScenarioSourcesUnchanged, inspectScenarioSources } from "./scenario-storage-compatibility";
import { readCompatibleScenarioTones, serializeCompatibleScenarioTones } from "./scenario-tone-compatibility";
import { scenarioStorageReceipt, scenarioReceiptMatches, scenarioReceiptScopeCurrent,
  type ScenarioDraftStorageReceipt } from "./scenario-storage-receipt";

export type { SavedScenarioDraft } from "./scenario-storage-contract";
export type { ScenarioDraftStorageReceipt } from "./scenario-storage-receipt";

const draftKey = (actorId: string): string => `ts_scenario_node_graph_doc:${encodeURIComponent(actorId)}`;
const tonesKey = (actorId: string): string => `ts_scenario_custom_tone_profiles:${encodeURIComponent(actorId)}`;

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

export async function loadSavedScenarioDraft(actorId: string | null, current?: ScenarioDeviceGuard): Promise<{
  readonly draft: SavedScenarioDraft;
  readonly warning: string | null;
  readonly blocked?: boolean;
  readonly receipt: ScenarioDraftStorageReceipt | null;
}> {
  if (!actorId) return { draft: defaultScenarioDraft(), warning: null, receipt: null };
  const record = await draftRecord(actorId, current);
  try {
    const resolved = await resolveScenarioDraftSources(record, actorId);
    const draft = parseDraft(resolved.ledger.draftRaw) ?? defaultScenarioDraft();
    const receipt = scenarioStorageReceipt(resolved.record, actorId);
    return resolved.warning ? { draft, warning: resolved.warning, blocked: true, receipt } : { draft, warning: null, receipt };
  } catch (cause) {
    let draft = defaultScenarioDraft();
    try { draft = parseDraft(parseLedger(record.raw).draftRaw) ?? draft; }
    catch { /* 손상된 원장은 복구 목록에서 원문 그대로 내려받는다. */ }
    return { draft, blocked: true, receipt: scenarioStorageReceipt(record, actorId),
      warning: scenarioStorageFailureMessage(cause, "draft",
        "기기 원고를 보존하고 저장을 멈췄어요. 기존 원문은 보존했으며 다시 확인할 수 있어요.") };
  }
}

/** 읽었던 원장·writer가 그대로인 때에만 쓰기 소유를 인수한다. */
export async function claimScenarioDraft(actorId: string | null, expected: SavedScenarioDraft, writerId: string,
  current?: ScenarioDeviceGuard, expectedReceipt?: ScenarioDraftStorageReceipt | null): Promise<boolean> {
  if (!actorId || !scenarioReceiptScopeCurrent(actorId, expectedReceipt)) return false;
  try {
    const issued = await draftRecord(actorId, () => (current?.() ?? true) && scenarioReceiptScopeCurrent(actorId, expectedReceipt));
    if (!scenarioReceiptMatches(issued, actorId, expectedReceipt)) return false;
    const resolved = await resolveScenarioDraftSources(issued, actorId);
    if (resolved.warning) return false;
    const { record, ledger } = resolved;
    const previous = parseDraft(ledger.draftRaw);
    if (previous === null) return true;
    if (scenarioDraftContent(previous) !== scenarioDraftContent(expected) || previous.writerId !== expected.writerId) return false;
    const owned = draftSchema.parse({ ...previous, writerId });
    const saved = await commitScenarioDeviceRecord(record, JSON.stringify({ ...ledger, draftRaw: JSON.stringify(owned),
      storageRevision: nextScenarioStorageRevision(ledger) }));
    if (saved && ledger.sourceReceipt) await assertScenarioSourcesUnchanged(record, actorId, ledger.sourceReceipt);
    return saved;
  } catch { return false; }
}

export async function saveScenarioDraft(actorId: string | null, draft: SavedScenarioDraft, current?: ScenarioDeviceGuard,
  expectedReceipt?: ScenarioDraftStorageReceipt | null): Promise<boolean> {
  if (!actorId || !scenarioReceiptScopeCurrent(actorId, expectedReceipt)) return false;
  const serialized = JSON.stringify(draftSchema.parse(draft));
  if (serialized.length > MAX_DRAFT_CHARS) throw new ScenarioStorageUserError("저장 원고가 너무 커서 기기에 저장하지 못했어요.");
  try {
    const record = await draftRecord(actorId, () => (current?.() ?? true) && scenarioReceiptScopeCurrent(actorId, expectedReceipt));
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
      if (previous.writerId && previous.writerId !== draft.writerId) return false;
    }
    const sameDraft = previous !== null && JSON.stringify(previous) === serialized;
    // 쓰기 ACK만 유실된 재시도는 동일 원고를 읽어 확인한다. 새 쓰기는 이전 영수증 없이는 허용하지 않는다.
    if (!scenarioReceiptMatches(record, actorId, expectedReceipt) && !sameDraft) return false;
    if (!ledger.sourceReceipt && parseRetainedScenarioDraft(ledger.unreadableRaw)) return false;
    if (ledger.sourceReceipt) await assertScenarioSourcesUnchanged(record, actorId, ledger.sourceReceipt);
    else {
      const sources = await inspectScenarioSources(record, actorId);
      if (sources.recent || sources.hasUnselectedProjects) return false;
    }
    if (sameDraft) return true;
    if (previous && previous.graph.projectId !== draft.graph.projectId && record.raw !== null) {
      await preserveScenarioSource(record, actorId, previous.graph.projectId, { namespace: record.namespace, key: record.key, raw: record.raw });
    }
    // 손상 원문과 새 원고를 한 CAS로 보존한다. 작품 전환 전 원고는 불변 복구 행에도 남는다.
    const saved = await commitScenarioDeviceRecord(record, JSON.stringify({ ...ledger, draftRaw: serialized,
      storageRevision: nextScenarioStorageRevision(ledger) }));
    if (saved && ledger.sourceReceipt) await assertScenarioSourcesUnchanged(record, actorId, ledger.sourceReceipt);
    return saved;
  } catch (cause) {
    // 소유권 경합만 호출자에게 알려 사용자 안내로 바꾼다. 그 외 실패는 저장 실패로 처리한다.
    rethrowScenarioStorageOwnershipBusyError(cause);
    return false;
  }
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
function withPresets(profiles: readonly ToneStyleProfile[]): readonly ToneStyleProfile[] {
  return [...DEFAULT_TONE_STYLE_PROFILES, ...profiles.filter((profile) => !DEFAULT_TONE_STYLE_PROFILES.some((preset) => preset.id === profile.id))];
}

export async function loadSavedToneProfiles(actorId: string | null = null, current?: ScenarioDeviceGuard): Promise<readonly ToneStyleProfile[]> {
  if (!actorId) return DEFAULT_TONE_STYLE_PROFILES;
  return withPresets((await readCompatibleScenarioTones(await toneRecord(actorId, current), actorId)).profiles);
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
  try {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const record = await toneRecord(actorId, guard);
    const compatible = await readCompatibleScenarioTones(record, actorId);
    const next = merge(record.raw === null && compatible.sourceRaw === null ? inMemoryProfiles : compatible.profiles);
    const raw = compatible.sourceRaw === null && record.raw === null ? JSON.stringify(next)
      : await serializeCompatibleScenarioTones(record, actorId, next, compatible);
    if (raw.length > MAX_TONE_CHARS) throw new ScenarioStorageUserError("문체 프로필 크기가 저장 한도를 넘어요.");
    if (await commitScenarioDeviceRecord(record, raw)) return withPresets(next);
  }
  throw new ScenarioStorageUserError("다른 탭에서 문체가 바뀌어 저장하지 못했어요. 현재 문체 파일은 보존해 주세요.");
  } catch (cause) {
    // 호출부가 오류 문구를 그대로 보여주므로 내부 저장소 텍스트는 여기서 사용자 안내로 바꾼다.
    if (cause instanceof ScenarioStorageUserError) throw cause;
    throw new ScenarioStorageUserError(scenarioStorageFailureMessage(cause, "tone"), cause);
  }
}
