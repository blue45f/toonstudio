import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { motionJobSchema, motionScopeSchema, type MotionJob } from "./motion-production-contract";
import { validateMotionArtifact } from "./motion-production-client";
import { isActiveMotionWorkflowJob, motionWorkflowJobReferenceSchema, type MotionWorkflowJobReference } from "./motion-workflow-execution";

const NAMESPACE = "studio-motion-production";
const ledgerSchema = z.object({ version: z.literal(1), scope: motionScopeSchema, jobs: z.array(motionJobSchema).max(64) }).strict();
const referenceIndexSchema = z.object({ version: z.literal(1), scope: motionScopeSchema, references: z.array(motionWorkflowJobReferenceSchema).max(64) }).strict();
const pending = new Map<string, Promise<void>>();
function locked<T>(scope: string, run: () => Promise<T>): Promise<T> {
  const name = NAMESPACE + ":" + scope;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, run);
  const next = (pending.get(name) ?? Promise.resolve()).then(run, run);
  const finished = next.then(() => undefined, () => undefined);
  pending.set(name, finished); void finished.then(() => { if (pending.get(name) === finished) pending.delete(name); });
  return next;
}
function key(scope: string) { return "jobs:" + encodeURIComponent(motionScopeSchema.parse(scope)); }
function referencesKey(scope: string) { return "workflow-references:" + encodeURIComponent(motionScopeSchema.parse(scope)); }
function parse(raw: string | null, scope: string): MotionJob[] {
  if (raw === null) return [];
  if (raw.length > 2 * 1024 * 1024) throw new Error("제작 기록의 크기가 너무 커요.");
  const ledger = ledgerSchema.parse(JSON.parse(raw));
  if (ledger.scope !== scope || ledger.jobs.some((job) => job.scope !== scope) || new Set(ledger.jobs.map((job) => job.id)).size !== ledger.jobs.length) throw new Error("제작 기록의 계정 또는 작품이 달라요.");
  const providerIds = ledger.jobs.flatMap((job) => job.providerId ? [job.kind + ":" + job.providerId] : []);
  if (new Set(providerIds).size !== providerIds.length) throw new Error("같은 접수 ID가 서로 다른 작업에 연결됐어요.");
  return ledger.jobs;
}
async function write(kv: StudioAsyncKeyValueStore, scope: string, jobs: readonly MotionJob[]) {
  const text = JSON.stringify(ledgerSchema.parse({ version: 1, scope, jobs }));
  await kv.set(key(scope), text);
  if (await kv.get(key(scope)) !== text) throw new Error("제작 기록의 저장을 확인하지 못했어요.");
}
function parseReferences(raw: string | null, scope: string, jobs: readonly MotionJob[]): MotionWorkflowJobReference[] {
  if (raw === null) return [];
  if (raw.length > 256 * 1024) throw new Error("제작 흐름의 실행 참조가 너무 커요. 원본 기록을 보존했어요.");
  const index = referenceIndexSchema.parse(JSON.parse(raw));
  if (index.scope !== scope || new Set(index.references.map((reference) => reference.jobId)).size !== index.references.length) throw new Error("실행 참조의 작품 범위나 작업 식별자가 달라요.");
  for (const reference of index.references) {
    if (!jobs.some((job) => job.id === reference.jobId && job.scope === scope && job.fingerprint === reference.jobFingerprint)) throw new Error("실행 참조와 원래 작업 기록이 일치하지 않아요.");
    if (reference.inputJobs.some((input) => !jobs.some((job) => job.id === input.jobId && job.scope === scope && job.fingerprint === input.jobFingerprint
      && job.state === "completed" && job.artifact?.hash === input.artifactHash))) throw new Error("실행 참조의 입력 원본 기록이 바뀌었어요.");
  }
  return index.references;
}
function owner(scope: string, id: string): string { key(scope); z.string().uuid().parse(id); return NAMESPACE + ":" + scope + ":" + id; }

/** 키와 다운로드 URL은 저장하지 않고, 작업 기록과 CAS 원본을 각 계정·작품 범위에 보존한다. */
export function createMotionProductionRepository(options: {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
} = {}) {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership();
    return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => (await import("../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  const list = async (scope: string) => parse(await (await metadata()).get(key(scope)), scope);
  return {
    list,
    async listWorkflowReferences(scope: string): Promise<MotionWorkflowJobReference[]> {
      return locked(scope, async () => {
        const kv = await metadata();
        const jobs = parse(await kv.get(key(scope)), scope);
        return parseReferences(await kv.get(referencesKey(scope)), scope, jobs);
      });
    },
    async bindWorkflowReference(scope: string, input: MotionWorkflowJobReference): Promise<void> {
      const reference = motionWorkflowJobReferenceSchema.parse(input);
      await locked(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        const references = parseReferences(await kv.get(referencesKey(scope)), scope, jobs);
        const job = jobs.find((entry) => entry.id === reference.jobId && entry.fingerprint === reference.jobFingerprint);
        if (job?.state !== "submission-unknown" || job.providerId) throw new Error("접수 전 저장한 작업에만 흐름을 연결할 수 있어요.");
        const previous = references.find((entry) => entry.jobId === reference.jobId);
        if (previous) {
          if (JSON.stringify(previous) !== JSON.stringify(reference)) throw new Error("기존 작업의 흐름 연결은 바꿀 수 없어요.");
          return;
        }
        if (references.some((entry) => entry.workflowId === reference.workflowId && entry.nodeId === reference.nodeId
          && jobs.some((existing) => existing.id === entry.jobId && isActiveMotionWorkflowJob(existing)))) throw new Error("이 단계에 진행 중인 작업이 있어요. 기존 작업을 먼저 확인해 주세요.");
        const text = JSON.stringify(referenceIndexSchema.parse({ version: 1, scope, references: [...references, reference] }));
        parseReferences(text, scope, jobs);
        await kv.set(referencesKey(scope), text);
        if (await kv.get(referencesKey(scope)) !== text) throw new Error("제작 흐름의 실행 참조 저장을 확인하지 못했어요.");
      });
    },
    async upsert(scope: string, input: MotionJob): Promise<void> {
      const job = motionJobSchema.parse(input);
      if (job.scope !== scope) throw new Error("다른 작품의 작업은 저장할 수 없어요.");
      await locked(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        const previous = jobs.find((entry) => entry.id === job.id);
        if (job.providerId && jobs.some((entry) => entry.id !== job.id && entry.kind === job.kind && entry.providerId === job.providerId)) throw new Error("이미 다른 기록에 연결된 접수 ID예요.");
        if (previous && (previous.fingerprint !== job.fingerprint || previous.operation !== job.operation || previous.kind !== job.kind
          || JSON.stringify(previous.payload) !== JSON.stringify(job.payload) || (previous.providerId && previous.providerId !== job.providerId))) throw new Error("기존 접수 정보가 바뀌었어요.");
        if (previous && ["completed", "rejected", "failed", "blocked"].includes(previous.state)) return;
        if (previous?.providerId && !job.providerId) return;
        if (previous?.state === "ready" && ["queued", "running"].includes(job.state)) return;
        if (previous?.state === "running" && job.state === "queued") return;
        await write(kv, scope, previous ? jobs.map((entry) => entry.id === job.id ? job : entry) : [...jobs, job]);
      });
    },
    async saveArtifact(job: MotionJob, blob: Blob): Promise<NonNullable<MotionJob["artifact"]>> {
      motionJobSchema.parse(job);
      const mime = await validateMotionArtifact(blob, job.kind);
      const cas = await assets(); const bytes = new Uint8Array(await blob.arrayBuffer());
      const expectedHash = "sha256:" + sha256HexPortable(bytes);
      const stored = await cas.put(bytes, { mime });
      if (stored.ref.hash !== expectedHash) throw new Error("완성 원본의 보관 해시가 달라요.");
      const verified = await cas.get(stored.ref.hash, { verify: true });
      if (!verified || verified.byteLength !== bytes.byteLength || "sha256:" + sha256HexPortable(verified) !== expectedHash) throw new Error("완성 원본의 보관을 확인하지 못했어요.");
      const assetOwner = owner(job.scope, job.id);
      await locked(job.scope, async () => {
        const current = (await list(job.scope)).find((entry) => entry.id === job.id);
        if (!current || !current.providerId || current.providerId !== job.providerId || current.fingerprint !== job.fingerprint || current.state !== "ready") throw new Error("원본을 보관할 제작 기록이 바뀌었어요.");
        await cas.setOwnerRefs(assetOwner, [...new Set([...await cas.ownerRefs(assetOwner), stored.ref.hash])]);
        if (!(await cas.ownerRefs(assetOwner)).includes(stored.ref.hash)) throw new Error("이 작품의 원본 보관을 확인하지 못했어요.");
      });
      const extension = mime.split("/")[1] === "jpeg" ? "jpg" : mime.split("/")[1];
      return { hash: stored.ref.hash, bytes: bytes.byteLength, mime: z.enum(["video/mp4", "video/webm", "image/png", "image/jpeg", "image/webp"]).parse(mime), name: "motion-" + job.id + "." + extension };
    },
    async loadArtifact(input: MotionJob): Promise<Blob> {
      const job = motionJobSchema.parse(input); const artifact = job.artifact;
      if (!artifact) throw new Error("저장한 원본이 없어요.");
      const current = (await list(job.scope)).find((entry) => entry.id === job.id);
      if (current?.state !== "completed" || current.artifact?.hash !== artifact.hash || current.fingerprint !== job.fingerprint || current.providerId !== job.providerId) throw new Error("작업 기록이 바뀌었어요. 목록을 다시 읽어 주세요.");
      const cas = await assets();
      if (!(await cas.ownerRefs(owner(job.scope, job.id))).some((hash) => hash === artifact.hash)) throw new Error("이 작품에 보관된 원본이 아니에요.");
      const bytes = await cas.get(artifact.hash, { verify: true });
      if (!bytes || bytes.byteLength !== artifact.bytes || "sha256:" + sha256HexPortable(bytes) !== artifact.hash) throw new Error("저장 원본이 없거나 손상됐어요.");
      const blob = new Blob([Uint8Array.from(bytes).buffer], { type: artifact.mime });
      await validateMotionArtifact(blob, job.kind); return blob;
    },
  };
}
export type MotionProductionRepository = ReturnType<typeof createMotionProductionRepository>;
export const motionProductionRepository = createMotionProductionRepository();

