import { z } from "zod";
import { scenarioNodeGraphDocumentSchema, toneStyleProfileSchema } from "@toonstudio/contracts/scenario-node-pipeline";

export const MAX_SCENARIO_DRAFT_CHARS = 2_200_000;
export const MAX_SCENARIO_TONE_CHARS = 128_000;
export const SCENARIO_DRAFT_NAMESPACE = "studio-scenario-node-drafts";
export const SCENARIO_PROJECT_NAMESPACE = "studio-scenario-documents";
export const SCENARIO_RECENT_NAMESPACE = "studio-scenario-recent";
export const SCENARIO_TONE_NAMESPACE = "studio-scenario-tone-profiles";
export const SCENARIO_PROJECT_TONE_NAMESPACE = "studio-scenario-tones";
export const SCENARIO_RECOVERY_NAMESPACE = "studio-scenario-recovery";

export const savedScenarioDraftSchema = z.object({
  version: z.literal(1), graph: scenarioNodeGraphDocumentSchema,
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  dirty: z.boolean(), writerId: z.string().min(1).max(100).optional(),
}).strict();
export type SavedScenarioDraft = z.infer<typeof savedScenarioDraftSchema>;
export const scenarioProjectEnvelopeSchema = z.object({
  version: z.literal(1), storageRevision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
  draft: savedScenarioDraftSchema,
}).strict();
const fingerprintSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const scenarioSourceReceiptSchema = z.object({
  recentProjectId: z.string().min(1).max(200).nullable(), recentFingerprint: fingerprintSchema.nullable(),
  selectedProjectId: z.string().min(1).max(200).nullable(), selectedFingerprint: fingerprintSchema.nullable(),
}).strict();
export type ScenarioSourceReceipt = z.infer<typeof scenarioSourceReceiptSchema>;
export const scenarioDraftLedgerSchema = z.object({
  schemaVersion: z.literal(1), draftRaw: z.string().max(MAX_SCENARIO_DRAFT_CHARS).nullable(),
  unreadableRaw: z.string().max(MAX_SCENARIO_DRAFT_CHARS).nullable(),
  sourceReceipt: scenarioSourceReceiptSchema.optional(),
  storageRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1).optional(),
}).strict();
export type ScenarioDraftLedger = z.infer<typeof scenarioDraftLedgerSchema>;
export function nextScenarioStorageRevision(ledger: ScenarioDraftLedger): number {
  const previous = ledger.storageRevision ?? 0;
  if (previous >= Number.MAX_SAFE_INTEGER - 1) throw new Error("기기 저장 revision 한도에 도달했어요. 원고를 보존하고 저장을 멈췄어요.");
  return previous + 1;
}
export const scenarioCustomTonesSchema = z.array(toneStyleProfileSchema).max(32)
  .refine((values) => new Set(values.map((item) => item.id)).size === values.length);
export const scenarioToneEnvelopeSchema = z.object({
  schemaVersion: z.literal(1), profiles: scenarioCustomTonesSchema,
  sourceFingerprint: fingerprintSchema.nullable(),
}).strict();

export function parseScenarioDraft(raw: string | null): SavedScenarioDraft | null {
  if (raw === null) return null;
  if (raw.length > MAX_SCENARIO_DRAFT_CHARS) throw new Error("저장 원고 크기 제한을 넘었어요. 원문은 보존했어요.");
  return savedScenarioDraftSchema.parse(JSON.parse(raw));
}
export function parseScenarioLedger(raw: string | null): ScenarioDraftLedger {
  return raw === null ? { schemaVersion: 1, draftRaw: null, unreadableRaw: null }
    : scenarioDraftLedgerSchema.parse(JSON.parse(raw));
}
export function scenarioDraftContent(draft: SavedScenarioDraft): string {
  return JSON.stringify({ graph: draft.graph, revision: draft.revision, dirty: draft.dirty });
}

export function parseRetainedScenarioDraft(source: string | null): SavedScenarioDraft | null {
  let raw = source;
  for (let depth = 0; depth < 8 && raw !== null; depth += 1) {
    try { return parseScenarioDraft(raw); }
    catch { /* 구형 writer는 원장 전체를 보존 문자열로 감쌀 수 있다. */ }
    try {
      const ledger = parseScenarioLedger(raw);
      try { const draft = parseScenarioDraft(ledger.draftRaw); if (draft) return draft; }
      catch { /* 더 안쪽의 보존 원문도 확인한다. */ }
      raw = ledger.unreadableRaw;
    } catch { return null; }
  }
  return null;
}
