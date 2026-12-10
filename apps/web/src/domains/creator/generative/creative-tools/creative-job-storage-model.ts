import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { CREATIVE_LIMITS, creativeOperationSchema, creativeOptionsSchema, creativeReferenceSchema, creativeRequestSchema, type CreativeArtifact, type CreativeRequest } from "./creative-provider-schema";
import { creativeRequestFingerprint } from "./creative-provider";
import { creativeReferenceBytes } from "./creative-provider-request";

export const jobText = (ko: string, en: string) => translateBilingualPair("studio.generative.creativeJobs", ko, en);
export const CREATIVE_JOB_NAMESPACE = "studio-creative-media-jobs";
export const CREATIVE_JOB_LIMITS = { jobs: 64, resultBytes: 128 * 1024 * 1024, scopeBytes: 512 * 1024 * 1024, metadataCharacters: 8 * 1024 * 1024 } as const;
export type CreativeJobGuard = (() => boolean) & { readonly signal?: AbortSignal };
export function assertCreativeJobCurrent(guard: CreativeJobGuard): void {
  if (!guard() || guard.signal?.aborted) throw new DOMException("작업 범위가 변경되었습니다.", "AbortError");
}
export function creativeJobScopeKey(scope: string): string {
  const tuple = z.tuple([z.string().trim().min(1).max(256), z.string().trim().min(1).max(256), z.string().regex(/^fal:[a-f0-9]{64}$/u)]).parse(JSON.parse(scope));
  if (JSON.stringify(tuple) !== scope) throw new Error(jobText("작업의 계정·프로젝트 범위가 올바르지 않아요.", "The job account and project scope is invalid."));
  return sha256HexPortable(new TextEncoder().encode(scope));
}
export const terminalCreativeJob = (state: CreativeJobSummary["state"]) => ["completed", "failed", "cancelled"].includes(state);
export class CreativeJobStorageError extends Error {
  constructor(readonly code: "conflict" | "corrupt" | "unverified" | "unsupported" | "legacy-check-required", message: string) { super(message); this.name = "CreativeJobStorageError"; }
}
export const corruptCreativeJobs = () => new CreativeJobStorageError("corrupt", jobText("보관한 작업 원본을 확인하지 못했어요. 기존 기록은 보존했습니다.", "The saved originals could not be verified. Existing records were retained."));
export const creativeJobConflict = () => new CreativeJobStorageError("conflict", jobText("다른 탭에서 작업 기록이 바뀌었어요. 다시 읽고 확인해 주세요.", "Another tab changed the job records. Reload and check them."));

const jobFields = z.object({
  id: z.string().uuid(), operation: creativeOperationSchema, prompt: z.string().max(20000),
  state: z.enum(["prepared", "submission-unknown", "queued", "running", "cancel-requested", "cancelled", "completed", "failed"]),
  providerRequestId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(), artifactCount: z.number().int().min(0).max(32),
  error: z.string().max(4000).optional(),
}).strict();
export type CreativeJobSummary = z.infer<typeof jobFields>;
function validateJob(job: CreativeJobSummary & { request: Pick<CreativeRequest, "operation" | "prompt" | "costConfirmed"> }, context: z.RefinementCtx) {
  if (job.request.costConfirmed || job.operation !== job.request.operation || job.prompt !== job.request.prompt) {
    context.addIssue({ code: "custom", message: jobText("작업 원본과 비용 확인 기록이 올바르지 않아요.", "The job input or billing confirmation record is invalid.") });
  }
  if (["prepared", "submission-unknown"].includes(job.state) && job.providerRequestId) context.addIssue({ code: "custom", message: jobText("접수 이전 기록에 요청 ID가 들어 있어요.", "A pre-submission record contains a request ID.") });
  if (["queued", "running", "completed"].includes(job.state) && !job.providerRequestId) context.addIssue({ code: "custom", message: jobText("공급자 요청 ID가 없어요.", "The provider request ID is missing.") });
  if ((job.state === "completed") !== (job.artifactCount > 0)) context.addIssue({ code: "custom", message: jobText("완료 상태와 보관한 원본 수가 다릅니다.", "The completed state does not match the saved original count.") });
}
export const creativeJobSchema = jobFields.extend({ request: creativeRequestSchema }).superRefine(validateJob);
export type CreativeJob = Omit<z.infer<typeof creativeJobSchema>, "request"> & { readonly request: CreativeRequest };
export type CreativeJobUpdate = Pick<CreativeJob, "state" | "updatedAt"> & Partial<Pick<CreativeJob, "providerRequestId" | "error">>;
export function creativeJobSummary(job: CreativeJobSummary): CreativeJobSummary { return jobFields.parse({
  id: job.id, operation: job.operation, prompt: job.prompt, state: job.state, createdAt: job.createdAt, updatedAt: job.updatedAt,
  artifactCount: job.artifactCount, ...(job.providerRequestId ? { providerRequestId: job.providerRequestId } : {}), ...(job.error === undefined ? {} : { error: job.error }),
}); }

export const creativeJobRefSchema = z.object({
  hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(CREATIVE_JOB_LIMITS.resultBytes),
  mime: z.enum(["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm", "audio/wav", "audio/mpeg", "text/plain"]),
}).strict();
export type CreativeJobRef = z.infer<typeof creativeJobRefSchema>;
const storedReferenceSchema = creativeReferenceSchema.omit({ dataUrl: true }).extend({
  ref: creativeJobRefSchema, prefix: z.string().regex(/^data:(?:image\/(?:png|jpeg|webp)|video\/(?:mp4|webm)|audio\/(?:wav|mpeg));base64,$/u),
  tail: z.string().length(4).regex(/^[A-Za-z0-9+/]{2}(?:[A-Za-z0-9+/]{2}|[A-Za-z0-9+/]=|==)$/u),
}).strict();
export const storedCreativeJobSchema = jobFields.extend({ request: z.object({
  operation: creativeOperationSchema, prompt: z.string().max(20000), references: z.array(storedReferenceSchema).max(12),
  options: creativeOptionsSchema.optional(), costConfirmed: z.literal(false),
}).strict() }).superRefine(validateJob);
const artifactFields = z.object({ name: z.string().min(1).max(240), kind: z.enum(["image", "video", "text"]), layerIndex: z.number().int().min(0).max(31).optional() }).strict();
const artifactSchema = artifactFields.extend({ blob: z.custom<Blob>((value) => typeof Blob !== "undefined" && value instanceof Blob) }).strict();
export const storedCreativeArtifactSchema = artifactFields.extend({ ref: creativeJobRefSchema }).strict();
export const storedCreativeJobRecordSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u), job: storedCreativeJobSchema, artifacts: z.array(storedCreativeArtifactSchema).max(32),
  legacyRecoverySignature: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
}).strict();
export type StoredCreativeJobRecord = z.infer<typeof storedCreativeJobRecordSchema>;
export const creativeJobRevisionSchema = z.object({
  schemaVersion: z.literal(1), scope: z.string().max(1024), revision: z.string().uuid(), savedAt: z.string().datetime(),
  legacyImported: z.boolean(), jobs: z.array(storedCreativeJobRecordSchema).max(CREATIVE_JOB_LIMITS.jobs),
  legacyChecked: z.boolean().optional(), legacySourceSignature: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
}).strict();
export type CreativeJobRevision = z.infer<typeof creativeJobRevisionSchema>;
export function creativeJobLegacyChecked(value: CreativeJobRevision | null): boolean {
  return value?.legacyChecked === true || value?.legacyImported === true;
}
export const creativeJobHeadSchema = z.object({
  schemaVersion: z.literal(1), scope: z.string().max(1024), revision: z.string().uuid(), digest: z.string().regex(/^[a-f0-9]{64}$/u), previousRevision: z.string().uuid().optional(),
}).strict();
export type CreativeJobHead = z.infer<typeof creativeJobHeadSchema>;
export function retainedCreativeJobBytes(records: readonly StoredCreativeJobRecord[]): number {
  return records.reduce((total, record) => total + record.job.request.references.reduce((sum, reference) => sum + reference.ref.bytes, 0)
    + record.artifacts.reduce((sum, artifact) => sum + artifact.ref.bytes, 0), 0);
}
export function validateCreativeJobRecords(records: readonly StoredCreativeJobRecord[]): void {
  const ids = records.map((record) => record.job.id); const requests = records.flatMap((record) => record.job.providerRequestId ? [record.job.providerRequestId] : []);
  const active = records.filter((record) => !terminalCreativeJob(record.job.state));
  // 이미 존재하던 current·legacy 작업 각 1개만 함께 회수한다. 일반 접수의 복수 active는 계속 거절한다.
  const legacyRecoveryPair = active.length === 2 && active.filter((record) => record.legacyRecoverySignature !== undefined).length === 1;
  if (records.length > CREATIVE_JOB_LIMITS.jobs || new Set(ids).size !== ids.length || new Set(requests).size !== requests.length || active.length > 1 && !legacyRecoveryPair
    || retainedCreativeJobBytes(records) + active.length * CREATIVE_JOB_LIMITS.resultBytes > CREATIVE_JOB_LIMITS.scopeBytes) throw corruptCreativeJobs();
  for (const record of records) {
    const kind = record.job.operation === "visual-prompt" ? "text" : record.job.operation.startsWith("video-") || record.job.operation === "avatar" ? "video" : "image";
    if (record.artifacts.length !== record.job.artifactCount || new Set(record.job.request.references.map((reference) => reference.id)).size !== record.job.request.references.length
      || record.job.request.references.some((reference) => reference.prefix !== `data:${reference.ref.mime};base64,` || !reference.ref.mime.startsWith(reference.kind + "/")
        || reference.ref.bytes > (reference.kind === "image" ? CREATIVE_LIMITS.imageInputBytes : reference.kind === "video" ? CREATIVE_LIMITS.videoInputBytesExclusive - 1 : CREATIVE_LIMITS.audioInputBytes))
      || record.artifacts.some((artifact) => artifact.kind !== kind || !artifact.ref.mime.startsWith(artifact.kind + "/"))
      || record.job.request.references.reduce((sum, reference) => sum + reference.ref.bytes, 0) > CREATIVE_LIMITS.totalInputBytes
      || record.artifacts.reduce((sum, artifact) => sum + artifact.ref.bytes, 0) > CREATIVE_JOB_LIMITS.resultBytes) throw corruptCreativeJobs();
  }
}
export function creativeJobReferences(records: readonly StoredCreativeJobRecord[]): CreativeJobRef[] {
  return records.flatMap((record) => [...record.job.request.references.map((reference) => reference.ref), ...record.artifacts.map((artifact) => artifact.ref)]);
}
export async function creativeJobDigest(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) return sha256HexPortable(bytes);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export async function verifyCreativeJobArtifact(input: CreativeArtifact) {
  const artifact = artifactSchema.parse(input); const { blob, kind } = artifact;
  if (!blob.size || blob.size > CREATIVE_JOB_LIMITS.resultBytes) throw new Error(jobText("결과 파일의 크기가 보관 한도를 벗어났어요.", "The result size exceeds the archive limit."));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (kind === "text") {
    if (blob.type !== "text/plain" || blob.size > 64 * 1024 || !new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim()) throw corruptCreativeJobs();
  } else {
    const starts = (values: readonly number[]) => values.every((value, index) => bytes[index] === value);
    const ascii = (offset: number, value: string) => [...value].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
    const valid = kind === "image"
      ? blob.type === "image/png" && starts([137, 80, 78, 71, 13, 10, 26, 10]) || blob.type === "image/jpeg" && starts([255, 216, 255]) || blob.type === "image/webp" && ascii(0, "RIFF") && ascii(8, "WEBP")
      : blob.type === "video/mp4" && bytes.length >= 12 && ascii(4, "ftyp") || blob.type === "video/webm" && starts([26, 69, 223, 163]);
    if (!valid) throw corruptCreativeJobs();
  }
  return { artifact, bytes, sha256: await creativeJobDigest(bytes) };
}

const legacyRecordSchema = z.object({ version: z.literal(1), key: z.string(), scope: z.string().min(1).max(1024),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u), job: creativeJobSchema,
  artifacts: z.array(artifactSchema.extend({ sha256: z.string().regex(/^[a-f0-9]{64}$/u) })).max(32),
}).strict();
export async function parseLegacyCreativeJobs(input: unknown, scope: string, guard: CreativeJobGuard) {
  const records = z.array(legacyRecordSchema).max(CREATIVE_JOB_LIMITS.jobs).parse(input);
  const ids = new Set<string>(); const requestIds = new Set<string>(); let bytes = 0; let active = 0;
  const signatures = [];
  for (const record of records) {
    assertCreativeJobCurrent(guard);
    if (record.scope !== scope || record.key !== JSON.stringify([scope, record.job.id]) || ids.has(record.job.id)
      || record.fingerprint !== creativeRequestFingerprint(record.job.request) || record.artifacts.length !== record.job.artifactCount) throw corruptCreativeJobs();
    ids.add(record.job.id); if (!terminalCreativeJob(record.job.state)) active += 1;
    if (record.job.providerRequestId) { if (requestIds.has(record.job.providerRequestId)) throw corruptCreativeJobs(); requestIds.add(record.job.providerRequestId); }
    const references = [];
    for (const { dataUrl, ...reference } of record.job.request.references) {
      bytes += creativeReferenceBytes({ ...reference, dataUrl });
      references.push({ ...reference, dataUrlDigest: await creativeJobDigest(new TextEncoder().encode(dataUrl)) }); assertCreativeJobCurrent(guard);
    }
    const expectedKind = record.job.operation === "visual-prompt" ? "text" : record.job.operation.startsWith("video-") || record.job.operation === "avatar" ? "video" : "image";
    for (const saved of record.artifacts) {
      const { sha256: expected, ...artifact } = saved; const checked = await verifyCreativeJobArtifact(artifact); assertCreativeJobCurrent(guard);
      if (checked.sha256 !== expected || artifact.kind !== expectedKind) throw corruptCreativeJobs(); bytes += artifact.blob.size;
    }
    if (record.artifacts.reduce((sum, artifact) => sum + artifact.blob.size, 0) > CREATIVE_JOB_LIMITS.resultBytes) throw corruptCreativeJobs();
    signatures.push({ ...record, job: { ...record.job, request: { ...record.job.request, references } },
      artifacts: record.artifacts.map(({ blob, ...artifact }) => ({ ...artifact, bytes: blob.size, mime: blob.type })) });
  }
  if (active > 1 || bytes + (active ? CREATIVE_JOB_LIMITS.resultBytes : 0) > CREATIVE_JOB_LIMITS.scopeBytes) throw corruptCreativeJobs();
  const signature = await creativeJobDigest(new TextEncoder().encode(JSON.stringify(signatures.sort((a, b) => a.job.id.localeCompare(b.job.id)))));
  assertCreativeJobCurrent(guard); return { records, signature, bytes };
}
