import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { generatedVideoMime } from "../generative/generated-video-media";
import { NEURAL_LIP_SYNC_LIMITS as LIMITS, neuralLipSyncText as t, type NeuralLipSyncPrepared } from "./neural-lip-sync-input";

const NAMESPACE = "studio-neural-lip-sync";
const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const mediaSchema = z.object({ hash: hashSchema, bytes: z.number().int().positive().max(LIMITS.resultBytes), mime: z.string().min(1).max(100) }).strict();
export const neuralLipSyncJobSchema = z.object({
  id: z.string().uuid(), scope: z.string().min(1).max(1024), fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  prompt: z.string().min(1).max(2000), audioName: z.string().min(1).max(240),
  durationSec: z.number().positive().max(LIMITS.maxSeconds + 1 / 48000),
  inputs: z.object({ image: mediaSchema, originalAudio: mediaSchema, submittedAudio: mediaSchema }).strict(),
  state: z.enum(["prepared", "submission-unknown", "queued", "running", "cancel-requested", "cancelled", "failed", "completed"]),
  cancelIntent: z.boolean().default(false),
  providerRequestId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u).optional(),
  artifact: mediaSchema.extend({ mime: z.enum(["video/mp4", "video/webm"]) }).strict().optional(),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(),
}).strict().superRefine((value, context) => {
  if (["queued", "running", "cancel-requested", "completed"].includes(value.state) && !value.providerRequestId) context.addIssue({ code: "custom", message: "공급자 요청 ID가 없습니다." });
  if ((value.state === "completed") !== Boolean(value.artifact)) context.addIssue({ code: "custom", message: "완료 상태와 검증 원본이 일치하지 않습니다." });
  if (!["image/png", "image/jpeg", "image/webp"].includes(value.inputs.image.mime) || value.inputs.image.bytes > LIMITS.imageBytes || value.inputs.originalAudio.bytes > LIMITS.audioBytes || value.inputs.submittedAudio.mime !== "audio/wav" || value.inputs.submittedAudio.bytes > 44 + 48000 * 4 * LIMITS.maxSeconds) context.addIssue({ code: "custom", message: "원본 이미지·음성 기록이 한도를 벗어났습니다." });
});
export type NeuralLipSyncJob = z.infer<typeof neuralLipSyncJobSchema>;
const ledgerSchema = z.object({ version: z.literal(1), scope: z.string().min(1).max(1024), jobs: z.array(neuralLipSyncJobSchema).max(LIMITS.jobs) }).strict();
const terminal = (state: NeuralLipSyncJob["state"]) => ["completed", "cancelled", "failed"].includes(state);
const pending = new Map<string, Promise<void>>();
async function locked<T>(scope: string, operation: () => Promise<T>): Promise<T> {
  const name = NAMESPACE + ":" + scope;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, operation);
  const task = (pending.get(name) ?? Promise.resolve()).then(operation, operation);
  const settled = task.then(() => undefined, () => undefined); pending.set(name, settled);
  void settled.then(() => { if (pending.get(name) === settled) pending.delete(name); }); return task;
}
function key(scope: string) { return "jobs:" + encodeURIComponent(z.string().min(1).max(1024).parse(scope)); }
function owner(scope: string, id: string) { return NAMESPACE + ":" + scope + ":" + id; }
function parse(raw: string | null, scope: string): NeuralLipSyncJob[] {
  if (raw === null) return [];
  if (raw.length > 1024 * 1024) throw new Error(t("립싱크 작업 원장 크기가 한도를 넘었어요.", "The lip sync ledger exceeds its size limit."));
  const value = ledgerSchema.parse(JSON.parse(raw));
  if (value.scope !== scope || value.jobs.some((job) => job.scope !== scope) || new Set(value.jobs.map((job) => job.id)).size !== value.jobs.length) throw new Error(t("립싱크 원장의 계정·프로젝트 범위가 일치하지 않아요.", "The lip sync ledger account or project does not match."));
  return value.jobs;
}
function retainedBytes(jobs: readonly NeuralLipSyncJob[]): number {
  const refs = new Map<string, number>(); let reservations = 0;
  for (const job of jobs) {
    for (const media of [...Object.values(job.inputs), ...(job.artifact ? [job.artifact] : [])]) {
      const old = refs.get(media.hash); if (old !== undefined && old !== media.bytes) throw new Error("같은 원본 해시의 용량 기록이 다릅니다.");
      refs.set(media.hash, media.bytes);
    }
    if (!terminal(job.state)) reservations += LIMITS.resultBytes;
  }
  return [...refs.values()].reduce((sum, size) => sum + size, 0) + reservations;
}
async function write(kv: StudioAsyncKeyValueStore, scope: string, jobs: readonly NeuralLipSyncJob[]) {
  const serialized = JSON.stringify(ledgerSchema.parse({ version: 1, scope, jobs }));
  if (serialized.length > 1024 * 1024 || retainedBytes(jobs) > LIMITS.retainedBytes) throw new Error(t("립싱크 원본 보관 한도에 도달했어요. 완료·실패 기록을 확인해 정리해 주세요.", "The lip sync archive limit was reached. Review and remove completed or failed records."));
  try { await kv.set(key(scope), serialized); } catch (cause) { if (await kv.get(key(scope)) !== serialized) throw cause; }
  if (await kv.get(key(scope)) !== serialized) throw new Error(t("립싱크 작업 기록을 다시 읽어 확인하지 못했어요.", "The lip sync job write could not be verified."));
}
export function createNeuralLipSyncRepository(options: {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>; readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
} = {}) {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership(); return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => (await import("../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  async function put(cas: StudioOpfsAssetStore, blob: Blob, expectedHash?: string) {
    const bytes = new Uint8Array(await blob.arrayBuffer()); const mime = blob.type || "application/octet-stream";
    const result = await cas.put(bytes, { mime }); const readBack = await cas.get(result.ref.hash, { verify: true });
    if (!readBack || readBack.byteLength !== bytes.byteLength || expectedHash !== undefined && result.ref.hash !== expectedHash) throw new Error(t("원본 파일을 저장 후 검증하지 못했어요.", "The original file could not be verified after saving."));
    return mediaSchema.parse({ hash: result.ref.hash, bytes: bytes.byteLength, mime });
  }
  async function pin(cas: StudioOpfsAssetStore, scope: string, id: string, refs: readonly string[]) {
    const name = owner(scope, id); await cas.setOwnerRefs(name, [...new Set([...await cas.ownerRefs(name), ...refs])]);
    const pinned = new Set<string>(await cas.ownerRefs(name));
    if (refs.some((hash) => !pinned.has(hash))) throw new Error(t("원본 파일의 보관 참조를 확인하지 못했어요.", "The original retention references could not be verified."));
  }
  return {
    async list(scope: string) { return parse(await (await metadata()).get(key(scope)), scope); },
    async prepare(scope: string, input: NeuralLipSyncPrepared): Promise<NeuralLipSyncJob> {
      return locked(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        if (jobs.some((job) => !terminal(job.state))) throw new Error(t("진행 중이거나 접수 미확정인 작업을 먼저 확인해 주세요.", "Resolve the active or uncertain job first."));
        if (jobs.some((job) => job.fingerprint === input.fingerprint && job.state === "completed")) throw new Error(t("같은 이미지·음성의 완료 원본이 있어요. 저장한 영상을 열어 주세요.", "A completed original exists for this image and audio. Open the saved video."));
        if (jobs.length >= LIMITS.jobs) throw new Error(t("이 프로젝트의 립싱크 작업은 최대32개까지 보관해요. 이전 기록을 확인해 정리해 주세요.", "This project retains up to 32 lip sync jobs. Review and remove earlier records."));
        const provisional = [
          { hash: input.imageHash, bytes: input.image.size, mime: input.image.type },
          { hash: input.originalAudioHash, bytes: input.originalAudio.size, mime: input.originalAudio.type || "application/octet-stream" },
          { hash: input.submittedAudioHash, bytes: input.submittedAudio.size, mime: input.submittedAudio.type },
        ];
        const createdAt = new Date().toISOString();
        let job = neuralLipSyncJobSchema.parse({ id: crypto.randomUUID(), scope, fingerprint: input.fingerprint, prompt: input.prompt, audioName: input.audioName, durationSec: input.durationSec, inputs: { image: provisional[0], originalAudio: provisional[1], submittedAudio: provisional[2] }, state: "prepared", createdAt, updatedAt: createdAt });
        if (retainedBytes([...jobs, job]) > LIMITS.retainedBytes) throw new Error(t("완료 원본의 저장 공간까지 예약할 수 없어 접수하지 않았어요.", "The request was not submitted because storage for its completed original could not be reserved."));
        const cas = await assets();
        const image = await put(cas, input.image, input.imageHash);
        const originalAudio = await put(cas, input.originalAudio, input.originalAudioHash);
        const submittedAudio = await put(cas, input.submittedAudio, input.submittedAudioHash);
        job = neuralLipSyncJobSchema.parse({ ...job, inputs: { image, originalAudio, submittedAudio } });
        await pin(cas, scope, job.id, Object.values(job.inputs).map((ref) => ref.hash));
        await write(kv, scope, [...jobs, job]); return job;
      });
    },
    async upsert(input: NeuralLipSyncJob): Promise<NeuralLipSyncJob> {
      const job = neuralLipSyncJobSchema.parse(input);
      return locked(job.scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(job.scope)), job.scope);
        const previous = jobs.find((item) => item.id === job.id);
        if (!previous) throw new Error(t("저장한 립싱크 작업을 찾지 못했어요.", "The saved lip sync job was not found."));
        if (previous.fingerprint !== job.fingerprint || previous.prompt !== job.prompt || previous.audioName !== job.audioName || previous.durationSec !== job.durationSec || JSON.stringify(previous.inputs) !== JSON.stringify(job.inputs) || previous.createdAt !== job.createdAt || previous.providerRequestId && previous.providerRequestId !== job.providerRequestId) throw new Error(t("원래 접수 정보가 바뀌어 저장하지 않았어요.", "The original submission fields changed and were not saved."));
        if (terminal(previous.state)) return previous;
        if (job.state === "completed" || job.artifact) throw new Error(t("완료 원본은 파일 저장·검증 절차를 통해서만 등록할 수 있어요.", "Completed originals must be registered through file storage and verification."));
        if (previous.providerRequestId && ["prepared", "submission-unknown"].includes(job.state) || previous.state === "running" && job.state === "queued") return previous;
        const next = { ...job, cancelIntent: previous.cancelIntent || job.cancelIntent,
          state: previous.state === "cancel-requested" && ["queued", "running"].includes(job.state) ? "cancel-requested" as const : job.state };
        await write(kv, job.scope, jobs.map((entry) => entry.id === job.id ? next : entry)); return next;
      });
    },
    async complete(input: NeuralLipSyncJob, blob: Blob): Promise<NeuralLipSyncJob> {
      const candidate = neuralLipSyncJobSchema.parse(input);
      return locked(candidate.scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(candidate.scope)), candidate.scope);
        const job = jobs.find((entry) => entry.id === candidate.id);
        if (!job || job.fingerprint !== candidate.fingerprint || !job.providerRequestId || job.providerRequestId !== candidate.providerRequestId) throw new Error(t("립싱크 완료 원본의 접수 정보가 다릅니다.", "The completed original does not match its submission."));
        if (terminal(job.state)) return job;
        const mime = await generatedVideoMime(blob); const cas = await assets();
        const stored = await put(cas, new Blob([blob], { type: mime }));
        const next = neuralLipSyncJobSchema.parse({ ...job, state: "completed", artifact: { ...stored, mime }, updatedAt: new Date().toISOString() });
        await pin(cas, job.scope, job.id, [stored.hash]); await write(kv, job.scope, jobs.map((entry) => entry.id === job.id ? next : entry)); return next;
      });
    },
    async original(scope: string, id: string): Promise<{ job: NeuralLipSyncJob; blob: Blob }> {
      const job = parse(await (await metadata()).get(key(scope)), scope).find((entry) => entry.id === id);
      if (!job?.artifact || job.state !== "completed") throw new Error(t("검증된 완료 원본이 없습니다.", "There is no verified completed original."));
      const bytes = await (await assets()).get(job.artifact.hash, { verify: true });
      if (!bytes || bytes.byteLength !== job.artifact.bytes) throw new Error(t("완료 원본이 없거나 손상됐어요. 기존 기록은 보존했어요.", "The completed original is missing or damaged. The existing record was retained."));
      const blob = new Blob([Uint8Array.from(bytes).buffer], { type: job.artifact.mime }); await generatedVideoMime(blob);
      return { job, blob };
    },
    async remove(scope: string, id: string): Promise<void> {
      await locked(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope); const job = jobs.find((entry) => entry.id === id);
        if (!job || !terminal(job.state)) throw new Error(t("완료·실패·취소가 확인된 기록만 지울 수 있어요.", "Only confirmed completed, failed or cancelled records can be removed."));
        await write(kv, scope, jobs.filter((entry) => entry.id !== id));
        await (await assets()).setOwnerRefs(owner(scope, id), []);
      });
    },
  };
}
export type NeuralLipSyncRepository = ReturnType<typeof createNeuralLipSyncRepository>;
export const neuralLipSyncRepository = createNeuralLipSyncRepository();
