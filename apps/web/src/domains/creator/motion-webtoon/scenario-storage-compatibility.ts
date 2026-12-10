import { z } from "zod";
import { requireStudioEnumerableKeyValueDatabase, type StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { ScenarioDeviceScopeChangedError, type ScenarioDeviceGuard, type ScenarioDeviceRecord } from "./scenario-device-store";
import {
  MAX_SCENARIO_DRAFT_CHARS, SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECENT_NAMESPACE,
  SCENARIO_RECOVERY_NAMESPACE, scenarioProjectEnvelopeSchema, scenarioDraftContent, parseScenarioDraft,
  parseScenarioLedger, parseRetainedScenarioDraft, nextScenarioStorageRevision,
  type SavedScenarioDraft, type ScenarioSourceReceipt, type ScenarioDraftLedger,
} from "./scenario-storage-contract";

export interface ScenarioStoredSource {
  readonly namespace: string; readonly key: string; readonly raw: string; readonly fingerprint: string;
}
export interface ScenarioProjectSource extends ScenarioStoredSource {
  readonly draft: SavedScenarioDraft;
}
export const scenarioRecoverySchema = z.object({
  version: z.literal(1), actorId: z.string().min(1), projectId: z.string().nullable(),
  sourceNamespace: z.string().min(1), sourceKey: z.string().min(1),
  sourceRaw: z.string(), sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();

export function assertScenarioCurrent(current: ScenarioDeviceGuard): void {
  if (!current()) throw new ScenarioDeviceScopeChangedError();
}
export function scenarioActorPrefix(actorId: string): string {
  return `${JSON.stringify([actorId]).slice(0, -1)},`;
}
export async function scenarioSourceFingerprint(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function readScenarioProjectSource(database: StudioAtomicKeyValueDatabase, actorId: string,
  projectId: string, current: ScenarioDeviceGuard): Promise<ScenarioProjectSource | null> {
  if (!projectId || projectId.length > 200 || projectId.includes("\u0000")) throw new Error("기기 원고의 작품 식별자가 올바르지 않아요.");
  assertScenarioCurrent(current);
  const key = JSON.stringify([actorId, projectId]);
  const raw = await database.kvGet(SCENARIO_PROJECT_NAMESPACE, key);
  assertScenarioCurrent(current);
  if (raw === null) return null;
  if (raw.length > MAX_SCENARIO_DRAFT_CHARS + 1_000) throw new Error("기기 원고 크기가 한도를 넘었어요. 원본은 보존했어요.");
  const envelope = scenarioProjectEnvelopeSchema.parse(JSON.parse(raw));
  if (envelope.draft.graph.projectId !== projectId) throw new Error("기기 원고의 작품 범위가 일치하지 않아요.");
  const fingerprint = await scenarioSourceFingerprint(raw);
  assertScenarioCurrent(current);
  return { namespace: SCENARIO_PROJECT_NAMESPACE, key, raw, fingerprint, draft: envelope.draft };
}

/** 원문은 별도 불변 행으로 복사한다. 재시도·다른 탭은 같은 내용을 덮어쓰지 않는다. */
export async function preserveScenarioSource(record: ScenarioDeviceRecord, actorId: string, projectId: string | null,
  source: Pick<ScenarioStoredSource, "namespace" | "key" | "raw">): Promise<void> {
  assertScenarioCurrent(record.current);
  const fingerprint = await scenarioSourceFingerprint(JSON.stringify([source.namespace, source.key, source.raw]));
  const sourceFingerprint = await scenarioSourceFingerprint(source.raw);
  const key = JSON.stringify([actorId, projectId, fingerprint]);
  const raw = JSON.stringify({ version: 1, actorId, projectId, sourceNamespace: source.namespace,
    sourceKey: source.key, sourceRaw: source.raw, sourceFingerprint });
  assertScenarioCurrent(record.current);
  if (!await record.database.kvCompareAndSet(SCENARIO_RECOVERY_NAMESPACE, key, null, raw)
    && await record.database.kvGet(SCENARIO_RECOVERY_NAMESPACE, key) !== raw) {
    throw new Error("원고 복구 사본을 확인하지 못해 저장을 중단했어요. 현재 원본은 보존했어요.");
  }
  assertScenarioCurrent(record.current);
}

export async function inspectScenarioSources(record: ScenarioDeviceRecord, actorId: string,
  selectedProjectId: string | null = null, allowBrokenRecent = false): Promise<{
    readonly recent: ScenarioProjectSource | null; readonly selected: ScenarioProjectSource | null;
    readonly receipt: ScenarioSourceReceipt; readonly hasUnselectedProjects: boolean;
    readonly recentPointer: string | null; readonly recentRaw: string | null;
  }> {
  assertScenarioCurrent(record.current);
  const recentPointer = await record.database.kvGet(SCENARIO_RECENT_NAMESPACE, actorId);
  assertScenarioCurrent(record.current);
  if (recentPointer !== null && recentPointer.length > MAX_SCENARIO_DRAFT_CHARS) throw new Error("최근 원고 기록이 너무 커서 원본을 보존하고 중단했어요.");
  const recentProjectId = recentPointer && recentPointer.length <= 200 && !recentPointer.includes("\u0000") ? recentPointer : null;
  const recentRaw = recentProjectId === null ? null : await record.database.kvGet(SCENARIO_PROJECT_NAMESPACE, JSON.stringify([actorId, recentProjectId]));
  assertScenarioCurrent(record.current);
  if (recentRaw !== null && recentRaw.length > MAX_SCENARIO_DRAFT_CHARS + 1_000) throw new Error("최근 기기 원고 크기가 한도를 넘었어요. 원본은 보존했어요.");
  const recentFingerprint = recentPointer === null ? null : await scenarioSourceFingerprint(JSON.stringify([recentPointer, recentRaw]));
  let recent: ScenarioProjectSource | null = null;
  if (recentPointer !== null) {
    try {
      if (!recentProjectId || recentRaw === null) throw new Error("최근 기기 원고의 본문을 찾지 못했어요.");
      const envelope = scenarioProjectEnvelopeSchema.parse(JSON.parse(recentRaw));
      if (envelope.draft.graph.projectId !== recentProjectId) throw new Error("최근 원고의 작품 범위가 일치하지 않아요.");
      recent = { namespace: SCENARIO_PROJECT_NAMESPACE, key: JSON.stringify([actorId, recentProjectId]),
        raw: recentRaw, fingerprint: await scenarioSourceFingerprint(recentRaw), draft: envelope.draft };
    } catch (cause) {
      if (!allowBrokenRecent) throw new Error("최근 기기 원고 기록을 확인하지 못했어요. 복구 목록에서 원고를 확인해 주세요.", { cause });
    }
  }
  const selected = selectedProjectId === null || selectedProjectId === recentProjectId ? recent
    : await readScenarioProjectSource(record.database, actorId, selectedProjectId, record.current);
  if (selectedProjectId !== null && selected === null) throw new Error("선택한 기기 원고의 원본을 찾지 못했어요. 현재 원고는 보존했어요.");
  let hasUnselectedProjects = false;
  if (recentProjectId === null) {
    const rows = await requireStudioEnumerableKeyValueDatabase(record.database)
      .kvList(SCENARIO_PROJECT_NAMESPACE, { prefix: scenarioActorPrefix(actorId), limit: 1 });
    hasUnselectedProjects = rows.length > 0;
  }
  assertScenarioCurrent(record.current);
  return { recent, selected, hasUnselectedProjects, recentPointer, recentRaw, receipt: {
    recentProjectId, recentFingerprint,
    selectedProjectId, selectedFingerprint: selectedProjectId === null ? null : selected?.fingerprint ?? null,
  } };
}

export async function assertScenarioSourcesUnchanged(record: ScenarioDeviceRecord, actorId: string,
  expected: ScenarioSourceReceipt): Promise<void> {
  const current = await inspectScenarioSources(record, actorId, expected.selectedProjectId, true);
  if (JSON.stringify(current.receipt) !== JSON.stringify(expected)) {
    throw new Error("다른 화면에서 기기 원고가 바뀌었어요. 두 원본을 보존했으니 복구 목록에서 다시 확인해 주세요.");
  }
}

export async function resolveScenarioDraftSources(record: ScenarioDeviceRecord, actorId: string): Promise<{
  readonly record: ScenarioDeviceRecord; readonly ledger: ScenarioDraftLedger; readonly warning: string | null;
}> {
  const ledger = parseScenarioLedger(record.raw);
  if (!ledger.sourceReceipt && parseRetainedScenarioDraft(ledger.unreadableRaw)) {
    return { record, ledger, warning: "이전 화면이 보존한 다른 원고를 찾았어요. 복구 목록에서 두 원고를 확인할 때까지 자동 저장을 멈춰요." };
  }
  const sources = await inspectScenarioSources(record, actorId, ledger.sourceReceipt?.selectedProjectId ?? null, Boolean(ledger.sourceReceipt));
  if (ledger.sourceReceipt) {
    const changed = JSON.stringify(ledger.sourceReceipt) !== JSON.stringify(sources.receipt);
    return { record, ledger, warning: changed
      ? "다른 저장 경로의 원고가 바뀌었어요. 두 원본을 보존했으며 복구할 원고를 선택할 때까지 자동 저장을 멈춰요." : null };
  }
  if (!sources.recent && !sources.hasUnselectedProjects) return { record, ledger, warning: null };
  const current = parseScenarioDraft(ledger.draftRaw);
  if (!sources.recent || (current && scenarioDraftContent(current) !== scenarioDraftContent(sources.recent.draft))) {
    return { record, ledger, warning: "기기에 서로 다른 원고가 보존돼 있어요. 복구 목록에서 사용할 원고를 선택해 주세요. 자동 저장은 멈췄어요." };
  }
  if (record.raw !== null) await preserveScenarioSource(record, actorId, current?.graph.projectId ?? null,
    { namespace: record.namespace, key: record.key, raw: record.raw });
  await preserveScenarioSource(record, actorId, sources.recent.draft.graph.projectId, sources.recent);
  const next: ScenarioDraftLedger = { ...ledger, draftRaw: ledger.draftRaw ?? JSON.stringify(sources.recent.draft),
    sourceReceipt: sources.receipt, storageRevision: nextScenarioStorageRevision(ledger) };
  const raw = JSON.stringify(next);
  await assertScenarioSourcesUnchanged(record, actorId, sources.receipt);
  assertScenarioCurrent(record.current);
  if (!await record.database.kvCompareAndSet(record.namespace, record.key, record.raw, raw)) {
    throw new Error("원고를 연결하는 동안 저장본이 바뀌었어요. 현재 원고를 보존하고 다시 확인해 주세요.");
  }
  assertScenarioCurrent(record.current);
  await assertScenarioSourcesUnchanged(record, actorId, sources.receipt);
  return { record: { ...record, raw }, ledger: next, warning: null };
}
