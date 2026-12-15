import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { GENERATED_VIDEO_BATCH_LIMIT, generatedVideoJobSchema, generatedVideoResolution, readGeneratedVideoSourceImage,
  type GeneratedVideoProviderJob, type GeneratedVideoSourceImage } from "./generated-video-provider";
import { generatedVideoMime } from "./generated-video-media";

const NAMESPACE = "studio-generated-video-jobs";
const listSchema = z.object({ version: z.literal(1), scope: z.string().min(1).max(1024), jobs: z.array(generatedVideoJobSchema).max(64) }).strict();
const pending = new Map<string, Promise<void>>();
function withLock<T>(scope: string, task: () => Promise<T>): Promise<T> {
  const name = `${NAMESPACE}:${scope}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, task);
  const next = (pending.get(name) ?? Promise.resolve()).then(task, task); const settled = next.then(() => undefined, () => undefined);
  pending.set(name, settled); void settled.then(() => { if (pending.get(name) === settled) pending.delete(name); }); return next;
}
function key(scope: string): string { return `jobs:${encodeURIComponent(z.string().min(1).max(1024).parse(scope))}`; }
function parse(raw: string | null, scope: string): GeneratedVideoProviderJob[] {
  if (raw === null) return [];
  if (raw.length > 1024 * 1024) throw new Error("영상 작업 기록이 저장 한도를 넘었습니다.");
  const value = listSchema.parse(JSON.parse(raw));
  if (value.scope !== scope || value.jobs.some((job) => job.scope !== scope) || new Set(value.jobs.map((job) => job.id)).size !== value.jobs.length) throw new Error("영상 작업의 소유 범위가 일치하지 않습니다.");
  return value.jobs;
}
async function write(kv: StudioAsyncKeyValueStore, scope: string, jobs: readonly GeneratedVideoProviderJob[]) {
  const serialized = JSON.stringify(listSchema.parse({ version: 1, scope, jobs }));
  if (serialized.length > 1024 * 1024) throw new Error("영상 작업 기록이 저장 한도를 넘었습니다.");
  try { await kv.set(key(scope), serialized); } catch (cause) { if (await kv.get(key(scope)) !== serialized) throw cause; }
  if (await kv.get(key(scope)) !== serialized) throw new Error("영상 작업 기록의 저장을 확인하지 못했습니다.");
}
function sourceOwner(scope: string, id: string): string {
  key(scope); z.string().uuid().parse(id); return `${NAMESPACE}:${scope}:${id}`;
}
function originalFields(job: GeneratedVideoProviderJob): string {
  return JSON.stringify([job.fingerprint, job.engine, job.prompt, job.durationSec, job.generateAudio, job.aspect,
    generatedVideoResolution(job), job.sourceImage ?? null, job.batch ?? null]);
}

/** 원장은 SQLite, 배치 입력·완료 원본은 검증한 CAS에 보관한다. 키 원문·서명 URL은 저장하지 않는다. */
export function createGeneratedVideoProviderRepository(options: {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
} = {}) {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership(); return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => (await import("../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  const list = async (scope: string) => parse(await (await metadata()).get(key(scope)), scope);
  async function putSource(scope: string, id: string, image: string): Promise<GeneratedVideoSourceImage> {
    const owner = sourceOwner(scope, id); const { bytes, mime } = readGeneratedVideoSourceImage(image); const cas = await assets();
    const stored = await cas.put(bytes, { mime }); const verified = await cas.get(stored.ref.hash, { verify: true });
    if (!verified || verified.byteLength !== bytes.byteLength) throw new Error("일괄 생성할 이미지 원본을 저장하지 못했습니다.");
    await cas.setOwnerRefs(owner, [...new Set([...await cas.ownerRefs(owner), stored.ref.hash])]);
    return { hash: stored.ref.hash, bytes: bytes.byteLength, mime };
  }
  return {
    list,
    saveSourceImage: putSource,
    async prepareBatch(scope: string, inputs: readonly GeneratedVideoProviderJob[]) {
      const prepared = z.array(generatedVideoJobSchema).min(1).max(GENERATED_VIDEO_BATCH_LIMIT).parse(inputs);
      const batchId = prepared[0]?.batch?.id;
      if (!batchId || prepared.some((job, index) => job.scope !== scope || job.state !== "prepared" || job.providerRequestId
        || !job.sourceImage || job.batch?.id !== batchId || job.batch.index !== index || job.batch.total !== prepared.length)
        || new Set(prepared.map((job) => job.id)).size !== prepared.length || new Set(prepared.map((job) => job.fingerprint)).size !== prepared.length) throw new Error("일괄 생성 원본과 순서가 올바르지 않습니다.");
      await withLock(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        if (jobs.some((job) => prepared.some((entry) => entry.id === job.id || entry.batch?.id === job.batch?.id
          || (entry.fingerprint === job.fingerprint && !["failed", "cancelled"].includes(job.state))))) throw new Error("같은 원본의 영상 작업 또는 일괄 접수 기록이 이미 있습니다.");
        const cas = await assets();
        for (const job of prepared) {
          const ref = job.sourceImage; if (!ref) throw new Error("일괄 생성 원본이 없습니다.");
          const bytes = await cas.get(ref.hash, { verify: true });
          const pinned = new Set<string>(await cas.ownerRefs(sourceOwner(scope, job.id)));
          if (!bytes || bytes.byteLength !== ref.bytes || !pinned.has(ref.hash)) throw new Error("일괄 생성 원본 보관을 확인하지 못했습니다.");
        }
        await write(kv, scope, [...jobs, ...prepared]);
      });
    },
    async discardUnrecordedSources(scope: string, ids: readonly string[]) {
      // 원장 확인이 실패하면 참조를 해제하지 않는다. 기록된 원본은 취소 뒤에도 보존한다.
      await withLock(scope, async () => {
        const recorded = new Set((await list(scope)).map((job) => job.id)); const cas = await assets();
        for (const id of ids) if (!recorded.has(id)) await cas.setOwnerRefs(sourceOwner(scope, id), []);
      });
    },
    async loadSourceImage(input: GeneratedVideoProviderJob): Promise<string> {
      const job = generatedVideoJobSchema.parse(input); const ref = job.sourceImage;
      if (!ref) throw new Error("보관한 생성 입력 이미지가 없습니다.");
      const current = (await list(job.scope)).find((item) => item.id === job.id);
      if (!current || originalFields(current) !== originalFields(job)) throw new Error("일괄 생성 입력 기록이 달라졌습니다.");
      const bytes = await (await assets()).get(ref.hash, { verify: true });
      if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("보관한 생성 입력 이미지가 없거나 손상됐습니다.");
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      const dataUrl = `data:${ref.mime};base64,${btoa(binary)}`; readGeneratedVideoSourceImage(dataUrl); return dataUrl;
    },
    async upsert(scope: string, input: GeneratedVideoProviderJob) {
      let job = generatedVideoJobSchema.parse(input);
      if (job.scope !== scope) throw new Error("다른 프로젝트의 영상 작업은 저장할 수 없습니다.");
      await withLock(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        const previous = jobs.find((item) => item.id === job.id);
        if (previous && (originalFields(previous) !== originalFields(job) || (previous.providerRequestId && previous.providerRequestId !== job.providerRequestId))) throw new Error("영상 작업의 원본 접수 정보가 달라졌습니다.");
        // 늦은 조회·취소는 완료 원본·확정 상태를 지우지 않는다. 취소 의도도 되돌리지 않는다.
        if (previous && ["completed", "cancelled", "failed"].includes(previous.state)) return;
        if (previous?.cancellationRequested) job = { ...job, cancellationRequested: true,
          ...(job.providerRequestId && ["queued", "running"].includes(job.state) ? { state: "cancel-requested" as const } : {}) };
        if (previous?.state === "cancel-requested" && ["queued", "running"].includes(job.state)) job = { ...job, state: "cancel-requested" };
        if (previous?.state === "running" && job.state === "queued") return;
        if (previous?.providerRequestId && ["prepared", "submission-unknown"].includes(job.state)) return;
        await write(kv, scope, previous ? jobs.map((item) => item.id === job.id ? job : item) : [...jobs, job]);
      });
    },
    async requestBatchCancellation(scope: string, batchId: string) {
      z.string().uuid().parse(batchId);
      await withLock(scope, async () => {
        const kv = await metadata(); const jobs = parse(await kv.get(key(scope)), scope);
        if (!jobs.some((job) => job.batch?.id === batchId)) throw new Error("이 프로젝트의 일괄 생성 기록을 찾지 못했습니다.");
        const updatedAt = new Date().toISOString();
        await write(kv, scope, jobs.map((job): GeneratedVideoProviderJob => {
          if (job.batch?.id !== batchId || ["completed", "failed", "cancelled"].includes(job.state)) return job;
          return { ...job, cancellationRequested: true, updatedAt,
            state: job.state === "prepared" ? "cancelled" : job.providerRequestId ? "cancel-requested" : "submission-unknown" };
        }));
      });
    },
    async saveArtifact(scope: string, id: string, blob: Blob): Promise<NonNullable<GeneratedVideoProviderJob["artifact"]>> {
      const owner = sourceOwner(scope, id); const mime = await generatedVideoMime(blob); const cas = await assets(); const bytes = new Uint8Array(await blob.arrayBuffer());
      const stored = await cas.put(bytes, { mime }); const verified = await cas.get(stored.ref.hash, { verify: true });
      if (!verified || verified.byteLength !== bytes.byteLength) throw new Error("생성한 영상 원본의 저장을 확인하지 못했습니다.");
      await cas.setOwnerRefs(owner, [...new Set([...await cas.ownerRefs(owner), stored.ref.hash])]);
      return { hash: stored.ref.hash, bytes: bytes.byteLength, mime, name: `generated-${id}.${mime === "video/mp4" ? "mp4" : "webm"}` };
    },
    async loadArtifact(input: GeneratedVideoProviderJob): Promise<Blob> {
      const job = generatedVideoJobSchema.parse(input); const ref = job.artifact;
      if (!ref) throw new Error("이 작업에는 저장된 영상 원본이 없습니다.");
      const current = (await list(job.scope)).find((item) => item.id === job.id);
      if (current?.artifact?.hash !== ref.hash) throw new Error("영상 작업의 저장 상태가 바뀌었습니다. 목록을 다시 읽어 주세요.");
      const bytes = await (await assets()).get(ref.hash, { verify: true });
      if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("저장한 영상 원본이 없거나 손상됐습니다.");
      const blob = new Blob([Uint8Array.from(bytes).buffer], { type: ref.mime }); await generatedVideoMime(blob); return blob;
    },
  };
}
export type GeneratedVideoProviderRepository = ReturnType<typeof createGeneratedVideoProviderRepository>;
export const generatedVideoProviderRepository = createGeneratedVideoProviderRepository();
