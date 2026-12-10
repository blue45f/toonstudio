import { z } from "zod";
import { requireStudioEnumerableKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { readScenarioDeviceRecord, scenarioDeviceKey, type ScenarioDeviceGuard } from "./scenario-device-store";
import {
  SCENARIO_DRAFT_NAMESPACE, SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECOVERY_NAMESPACE, SCENARIO_RECENT_NAMESPACE,
  SCENARIO_TONE_NAMESPACE, SCENARIO_PROJECT_TONE_NAMESPACE,
  parseScenarioDraft, parseScenarioLedger, savedScenarioDraftSchema, scenarioProjectEnvelopeSchema, nextScenarioStorageRevision,
  type SavedScenarioDraft,
} from "./scenario-storage-contract";
import {
  assertScenarioCurrent, assertScenarioSourcesUnchanged, inspectScenarioSources, preserveScenarioSource,
  scenarioActorPrefix, scenarioRecoverySchema, scenarioSourceFingerprint,
} from "./scenario-storage-compatibility";

const sourceNamespaceSchema = z.enum([SCENARIO_DRAFT_NAMESPACE, SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECOVERY_NAMESPACE, SCENARIO_TONE_NAMESPACE, SCENARIO_PROJECT_TONE_NAMESPACE]);
const candidateIdSchema = z.tuple([sourceNamespaceSchema, z.string().min(1), z.string().regex(/^[a-f0-9]{64}$/u), z.number().int().min(1).max(8).optional()]);
const cursorSchema = z.object({ namespace: z.enum([SCENARIO_PROJECT_NAMESPACE, SCENARIO_RECOVERY_NAMESPACE]), afterKey: z.string().optional() }).strict();
const PAGE_SIZE = 50;

export interface ScenarioRecoveryCandidate {
  readonly id: string; readonly projectId: string | null; readonly title: string;
  readonly readable: boolean; readonly source: "current" | "project" | "recovery";
}
export interface ScenarioRecoveryPreview {
  readonly candidate: ScenarioRecoveryCandidate; readonly raw: string;
  readonly draft: SavedScenarioDraft | null; readonly expectedActiveRaw: string | null;
  readonly current: ScenarioDeviceGuard;
}
function activeRecord(actorId: string, current?: ScenarioDeviceGuard) {
  return readScenarioDeviceRecord({ namespace: SCENARIO_DRAFT_NAMESPACE, key: scenarioDeviceKey(actorId), maxBytes: 12 * 1024 * 1024, current });
}
function belongsToActor(namespace: string, key: string, actorId: string): boolean {
  if (namespace === SCENARIO_PROJECT_TONE_NAMESPACE || namespace === SCENARIO_RECENT_NAMESPACE) return key === actorId;
  try {
    const parsed: unknown = JSON.parse(key);
    return Array.isArray(parsed) && parsed[0] === actorId && (namespace === SCENARIO_DRAFT_NAMESPACE || namespace === SCENARIO_TONE_NAMESPACE
      ? parsed.length === 1 : namespace === SCENARIO_PROJECT_NAMESPACE ? parsed.length === 2 && typeof parsed[1] === "string" : parsed.length === 3);
  } catch { return false; }
}
/** 구형 writer가 새 원장을 unreadableRaw에 감싼 경우에도 각 원고를 별도로 찾는다. */
async function retainedRaw(namespace: string, key: string, raw: string, actorId: string, depth: number): Promise<string | null> {
  if (!belongsToActor(namespace, key, actorId) || raw.length > 12 * 1024 * 1024) return null;
  if (namespace === SCENARIO_RECOVERY_NAMESPACE) {
    const saved = scenarioRecoverySchema.parse(JSON.parse(raw));
    if (saved.actorId !== actorId || saved.sourceNamespace === SCENARIO_RECOVERY_NAMESPACE
      || await scenarioSourceFingerprint(saved.sourceRaw) !== saved.sourceFingerprint) return null;
    return retainedRaw(saved.sourceNamespace, saved.sourceKey, saved.sourceRaw, actorId, depth);
  }
  if (namespace !== SCENARIO_DRAFT_NAMESPACE) return null;
  let nested: string | null = raw;
  for (let index = 0; index < depth; index += 1) {
    if (nested === null) return null;
    nested = parseScenarioLedger(nested).unreadableRaw;
  }
  return nested;
}

async function decodeSource(namespace: string, key: string, raw: string, actorId: string, retainedDepth = 0): Promise<{
  readonly raw: string; readonly draft: SavedScenarioDraft | null;
}> {
  if (!belongsToActor(namespace, key, actorId)) throw new Error("다른 계정의 복구 원고에는 접근할 수 없어요.");
  if (raw.length > 12 * 1024 * 1024) throw new Error("복구 원본이 읽기 한도를 넘었어요. 원본은 보존했어요.");
  if (retainedDepth > 0) {
    const nested = await retainedRaw(namespace, key, raw, actorId, retainedDepth);
    if (nested === null) throw new Error("보존된 원고 경로를 찾지 못했어요. 원본 기록은 그대로 남아 있어요.");
    let draft: SavedScenarioDraft | null = null;
    try { draft = parseScenarioDraft(nested); }
    catch {
      try { draft = parseScenarioDraft(parseScenarioLedger(nested).draftRaw); }
      catch { /* 손상된 보존 원문도 내려받을 수 있다. */ }
    }
    return { raw: nested, draft };
  }
  if (namespace === SCENARIO_RECOVERY_NAMESPACE) {
    const saved = scenarioRecoverySchema.safeParse(JSON.parse(raw));
    if (!saved.success || saved.data.actorId !== actorId || saved.data.sourceNamespace === SCENARIO_RECOVERY_NAMESPACE
      || await scenarioSourceFingerprint(saved.data.sourceRaw) !== saved.data.sourceFingerprint) return { raw, draft: null };
    return decodeSource(saved.data.sourceNamespace, saved.data.sourceKey, saved.data.sourceRaw, actorId);
  }
  try {
    if (namespace === SCENARIO_DRAFT_NAMESPACE) return { raw, draft: parseScenarioDraft(parseScenarioLedger(raw).draftRaw) };
    if (namespace === SCENARIO_PROJECT_NAMESPACE) {
      const draft = scenarioProjectEnvelopeSchema.parse(JSON.parse(raw)).draft;
      if (JSON.stringify([actorId, draft.graph.projectId]) !== key) return { raw, draft: null };
      return { raw, draft };
    }
    return { raw, draft: null };
  } catch { return { raw, draft: null }; }
}
async function candidateFor(namespace: string, key: string, raw: string, actorId: string, retainedDepth = 0): Promise<ScenarioRecoveryCandidate> {
  let draft: SavedScenarioDraft | null = null;
  try { draft = (await decodeSource(namespace, key, raw, actorId, retainedDepth)).draft; }
  catch { /* 읽지 못하는 행도 원문 다운로드 목록에서 숨기지 않는다. */ }
  return { id: JSON.stringify([namespace, key, await scenarioSourceFingerprint(raw), ...(retainedDepth > 0 ? [retainedDepth] : [])]),
    projectId: draft?.graph.projectId ?? null, title: draft?.graph.title ?? (namespace === SCENARIO_TONE_NAMESPACE || namespace === SCENARIO_PROJECT_TONE_NAMESPACE ? "문체 원본" : "읽지 못한 원고 원본"), readable: draft !== null,
    source: retainedDepth > 0 ? "recovery" : namespace === SCENARIO_DRAFT_NAMESPACE ? "current" : namespace === SCENARIO_PROJECT_NAMESPACE ? "project" : "recovery" };
}

async function candidatesFor(namespace: string, key: string, raw: string, actorId: string): Promise<ScenarioRecoveryCandidate[]> {
  const candidates = [await candidateFor(namespace, key, raw, actorId)];
  for (let depth = 1; depth <= 8; depth += 1) {
    let nested: string | null;
    try { nested = await retainedRaw(namespace, key, raw, actorId, depth); }
    catch { break; }
    if (nested === null) break;
    candidates.push(await candidateFor(namespace, key, raw, actorId, depth));
  }
  return candidates;
}

/** 최신 포인터와 무관하게 계정의 모든 작품·불변 복구 행을 페이지별로 찾는다. */
export async function listScenarioRecoveryCandidates(actorId: string, current?: ScenarioDeviceGuard, cursor?: string | null): Promise<{
  readonly items: readonly ScenarioRecoveryCandidate[]; readonly nextCursor: string | null;
}> {
  const record = await activeRecord(actorId, current);
  const position: z.infer<typeof cursorSchema> = cursor ? cursorSchema.parse(JSON.parse(cursor)) : { namespace: SCENARIO_PROJECT_NAMESPACE };
  const items: ScenarioRecoveryCandidate[] = [];
  if (!cursor && record.raw !== null) items.push(...await candidatesFor(record.namespace, record.key, record.raw, actorId));
  if (!cursor) for (const namespace of [SCENARIO_TONE_NAMESPACE, SCENARIO_PROJECT_TONE_NAMESPACE]) {
    const key = namespace === SCENARIO_TONE_NAMESPACE ? scenarioDeviceKey(actorId) : actorId;
    const raw = await record.database.kvGet(namespace, key);
    assertScenarioCurrent(record.current);
    if (raw !== null) items.push(await candidateFor(namespace, key, raw, actorId));
  }
  const rows = await requireStudioEnumerableKeyValueDatabase(record.database).kvList(position.namespace,
    { prefix: scenarioActorPrefix(actorId), limit: PAGE_SIZE, afterKey: position.afterKey });
  for (const row of rows) {
    assertScenarioCurrent(record.current);
    if (belongsToActor(position.namespace, row.key, actorId)) items.push(...await candidatesFor(position.namespace, row.key, row.value, actorId));
  }
  assertScenarioCurrent(record.current);
  const last = rows.at(-1);
  const nextCursor = rows.length === PAGE_SIZE && last ? JSON.stringify({ namespace: position.namespace, afterKey: last.key })
    : position.namespace === SCENARIO_PROJECT_NAMESPACE ? JSON.stringify({ namespace: SCENARIO_RECOVERY_NAMESPACE }) : null;
  return { items, nextCursor };
}

export async function preserveActiveScenarioDraft(actorId: string, current?: ScenarioDeviceGuard): Promise<void> {
  const record = await activeRecord(actorId, current);
  if (record.raw === null) return;
  const draft = parseScenarioDraft(parseScenarioLedger(record.raw).draftRaw);
  await preserveScenarioSource(record, actorId, draft?.graph.projectId ?? null, { namespace: record.namespace, key: record.key, raw: record.raw });
}

/** 원본 envelope와 revision을 바꾸지 않고 선택한 작품을 읽는다. */
export async function readScenarioRecoveryCandidate(actorId: string, candidateId: string, current?: ScenarioDeviceGuard): Promise<ScenarioRecoveryPreview> {
  const [namespace, key, fingerprint, retainedDepth] = candidateIdSchema.parse(JSON.parse(candidateId));
  if (!belongsToActor(namespace, key, actorId)) throw new Error("복구할 원고의 계정 범위가 일치하지 않아요.");
  const record = await activeRecord(actorId, current);
  const raw = await record.database.kvGet(namespace, key);
  assertScenarioCurrent(record.current);
  if (raw === null || await scenarioSourceFingerprint(raw) !== fingerprint) throw new Error("복구 원본이 바뀌었어요. 목록을 다시 확인해 주세요.");
  let decoded: Awaited<ReturnType<typeof decodeSource>>;
  try { decoded = await decodeSource(namespace, key, raw, actorId, retainedDepth); }
  catch { decoded = { raw, draft: null }; }
  assertScenarioCurrent(record.current);
  return { candidate: await candidateFor(namespace, key, raw, actorId, retainedDepth), raw: decoded.raw,
    draft: decoded.draft, expectedActiveRaw: record.raw, current: record.current };
}

export async function restoreScenarioRecoveryCandidate(actorId: string, preview: ScenarioRecoveryPreview,
  writerId: string, current?: ScenarioDeviceGuard): Promise<SavedScenarioDraft> {
  assertScenarioCurrent(preview.current);
  const record = await activeRecord(actorId, () => preview.current() && (current?.() ?? true));
  if (record.raw !== preview.expectedActiveRaw) throw new Error("확인하는 동안 현재 원고가 바뀌었어요. 현재 편집을 보존했어요.");
  const latest = await readScenarioRecoveryCandidate(actorId, preview.candidate.id, record.current);
  if (!latest.draft) throw new Error("복구 원본을 해석하지 못했어요. 원문을 내려받아 보관해 주세요.");
  const [namespace, sourceKey] = candidateIdSchema.parse(JSON.parse(preview.candidate.id));
  const selectedProjectId = namespace === SCENARIO_PROJECT_NAMESPACE ? latest.draft.graph.projectId : null;
  const sources = await inspectScenarioSources(record, actorId, selectedProjectId, true);
  // 선택하지 않은 원고도 receipt가 확인했다면 보존한다. 구형 writer가 나중에 같은 행을 바꿀 수 있다.
  if (sources.recentPointer !== null) await preserveScenarioSource(record, actorId, sources.receipt.recentProjectId,
    { namespace: SCENARIO_RECENT_NAMESPACE, key: actorId, raw: sources.recentPointer });
  if (sources.recentRaw !== null && sources.receipt.recentProjectId !== null) await preserveScenarioSource(record, actorId, sources.receipt.recentProjectId,
    { namespace: SCENARIO_PROJECT_NAMESPACE, key: JSON.stringify([actorId, sources.receipt.recentProjectId]), raw: sources.recentRaw });
  if (sources.selected && sources.selected.key !== sources.recent?.key) {
    await preserveScenarioSource(record, actorId, sources.selected.draft.graph.projectId, sources.selected);
  }
  if (record.raw !== null) {
    let projectId: string | null = null;
    try { projectId = parseScenarioDraft(parseScenarioLedger(record.raw).draftRaw)?.graph.projectId ?? null; }
    catch { /* 손상 원문 전체도 아래 복구 행에 보존한다. */ }
    await preserveScenarioSource(record, actorId, projectId, { namespace: record.namespace, key: record.key, raw: record.raw });
  }
  if (namespace !== SCENARIO_RECOVERY_NAMESPACE) {
    const outerRaw = await record.database.kvGet(namespace, sourceKey);
    if (outerRaw === null) throw new Error("선택한 원본이 바뀌어 복구를 중단했어요.");
    await preserveScenarioSource(record, actorId, latest.draft.graph.projectId, { namespace, key: sourceKey, raw: outerRaw });
  }
  const draft = savedScenarioDraftSchema.parse({ ...latest.draft, writerId });
  let ledger = parseScenarioLedger(null);
  try { ledger = parseScenarioLedger(record.raw); }
  catch { /* 원장 전체가 이미 불변 복구 행으로 보존됐다. */ }
  const next = JSON.stringify({ schemaVersion: 1, draftRaw: JSON.stringify(draft), unreadableRaw: ledger.unreadableRaw,
    sourceReceipt: sources.receipt, storageRevision: nextScenarioStorageRevision(ledger) });
  await readScenarioRecoveryCandidate(actorId, preview.candidate.id, record.current);
  await assertScenarioSourcesUnchanged(record, actorId, sources.receipt);
  assertScenarioCurrent(record.current);
  if (!await record.database.kvCompareAndSet(record.namespace, record.key, record.raw, next)) throw new Error("다른 탭의 원고를 덮어쓰지 않았어요. 복구 목록을 다시 확인해 주세요.");
  assertScenarioCurrent(record.current);
  await assertScenarioSourcesUnchanged(record, actorId, sources.receipt);
  return draft;
}
