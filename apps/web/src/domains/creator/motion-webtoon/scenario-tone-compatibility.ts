import type { ToneStyleProfile } from "@toonstudio/contracts/scenario-node-pipeline";
import type { ScenarioDeviceRecord } from "./scenario-device-store";
import { MAX_SCENARIO_TONE_CHARS, SCENARIO_PROJECT_TONE_NAMESPACE, scenarioCustomTonesSchema, scenarioToneEnvelopeSchema } from "./scenario-storage-contract";
import { assertScenarioCurrent, preserveScenarioSource, scenarioSourceFingerprint } from "./scenario-storage-compatibility";
import { ScenarioStorageUserError } from "./scenario-storage-error";

function parseTones(raw: string | null): { readonly profiles: readonly ToneStyleProfile[]; readonly sourceFingerprint?: string | null } {
  if (raw === null) return { profiles: [] };
  if (raw.length > MAX_SCENARIO_TONE_CHARS + 200) throw new ScenarioStorageUserError("저장한 문체가 크기 한도를 넘었어요. 원본은 보존했어요.");
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? { profiles: scenarioCustomTonesSchema.parse(parsed) } : scenarioToneEnvelopeSchema.parse(parsed);
}

/** 이름이 같은 서로 다른 문체는 묵시적으로 선택하지 않는다. 확인한 원본만 receipt로 연결한다. */
export async function readCompatibleScenarioTones(record: ScenarioDeviceRecord, actorId: string): Promise<{
  readonly profiles: readonly ToneStyleProfile[]; readonly sourceRaw: string | null; readonly sourceFingerprint: string | null;
}> {
  const canonical = parseTones(record.raw);
  const sourceRaw = await record.database.kvGet(SCENARIO_PROJECT_TONE_NAMESPACE, actorId);
  assertScenarioCurrent(record.current);
  if (sourceRaw !== null && sourceRaw.length > MAX_SCENARIO_TONE_CHARS) throw new ScenarioStorageUserError("이전 문체가 크기 한도를 넘었어요. 원본은 보존했어요.");
  const sourceFingerprint = sourceRaw === null ? null : await scenarioSourceFingerprint(sourceRaw);
  if (canonical.sourceFingerprint !== undefined && canonical.sourceFingerprint === sourceFingerprint) {
    return { profiles: canonical.profiles, sourceRaw, sourceFingerprint };
  }
  const incoming = sourceRaw === null ? [] : scenarioCustomTonesSchema.parse(JSON.parse(sourceRaw));
  const merged = new Map(canonical.profiles.map((profile) => [profile.id, profile]));
  for (const profile of incoming) {
    const existing = merged.get(profile.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(profile)) {
      throw new ScenarioStorageUserError("같은 이름의 문체가 두 저장본에서 달라요. 두 원본을 보존했으며 자동으로 덮어쓰지 않았어요.");
    }
    merged.set(profile.id, profile);
  }
  assertScenarioCurrent(record.current);
  return { profiles: scenarioCustomTonesSchema.parse([...merged.values()]), sourceRaw, sourceFingerprint };
}

export async function serializeCompatibleScenarioTones(record: ScenarioDeviceRecord, actorId: string,
  profiles: readonly ToneStyleProfile[], source: { readonly sourceRaw: string | null; readonly sourceFingerprint: string | null }): Promise<string> {
  if (record.raw !== null) await preserveScenarioSource(record, actorId, null, { namespace: record.namespace, key: record.key, raw: record.raw });
  if (source.sourceRaw !== null) await preserveScenarioSource(record, actorId, null,
    { namespace: SCENARIO_PROJECT_TONE_NAMESPACE, key: actorId, raw: source.sourceRaw });
  const raw = JSON.stringify({ schemaVersion: 1, profiles: scenarioCustomTonesSchema.parse(profiles), sourceFingerprint: source.sourceFingerprint });
  if (raw.length > MAX_SCENARIO_TONE_CHARS) throw new ScenarioStorageUserError("문체 저장 한도를 넘었어요. 두 원본은 보존했어요.");
  assertScenarioCurrent(record.current);
  if (await record.database.kvGet(SCENARIO_PROJECT_TONE_NAMESPACE, actorId) !== source.sourceRaw) {
    throw new ScenarioStorageUserError("다른 화면에서 문체가 바뀌었어요. 다시 확인한 뒤 저장해 주세요.");
  }
  assertScenarioCurrent(record.current);
  return raw;
}
