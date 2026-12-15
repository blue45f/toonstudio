import { z } from "zod";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";
import type { StudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { studioMediaProvenanceSchema } from "../../media-provenance/studio-media-provenance";
import { STORY_COLOR_LIMITS, assertStoryColorActive, assertStoryColorResultSource, validateStoryColorInput, storyColorSettingsSchema, type StoryColorJob, type StoryColorScope, type StoryColorSource, type StoryColorResult } from "./story-color-model";
import { storyColorAiReceiptSchema, storyColorSourceSchema, storyColorScopeSchema, storyColorPaletteSchema, storyColorSnapshotSchema, storyColorPreparedSchema, storyColorResultSchema, storyColorReferenceTransformSchema } from "./story-color-worker-protocol";
import { inspectStoryColorBytes, storyColorHash } from "./story-color-source";
import { validateStoryColorSourceOrigin } from "./story-color-source-origin";
import { storyColorAiOutputSchema, storyColorDepthReceiptSchema, storyColorLayerViewsSchema, storyColorAiReferenceCount } from "./story-color-output";

const refSchema = z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().positive().max(STORY_COLOR_LIMITS.maxResultBytes), mime: z.string().min(1).max(100) }).strict();
type Ref = z.infer<typeof refSchema>;
const sourceSchema = storyColorSourceSchema.omit({ blob: true }).extend({ blob: refSchema });
const paletteSchema = storyColorPaletteSchema.omit({ reference: true }).extend({ reference: sourceSchema.optional() });
const rowSchema = z.object({
  id: z.string().uuid(), scope: storyColorScopeSchema, createdAtIso: z.string().datetime(),
  source: sourceSchema, marks: z.array(z.object({ label: z.enum(["A", "B", "C", "D", "E", "F"]), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict()).max(64), palettes: z.array(paletteSchema).length(6),
  settings: storyColorSettingsSchema, firstAiJobId: z.string().uuid().optional(), firstAiReference: sourceSchema.optional(),
  phase: z.enum(["prepared", "working", "uncertain", "paused", "failed", "complete"]), error: z.string().max(2000).nullable(), revision: z.number().int().positive(), request: refSchema.nullable(), remoteJobId: z.string().min(1).max(256).nullable(),
  detachedComplete: z.literal(true).optional(), archivedReferenceTransform: storyColorReferenceTransformSchema.optional(),
  artifact: z.object({ blob: refSchema, sha256: z.string().regex(/^[a-f0-9]{64}$/u), width: z.number().int().positive(), height: z.number().int().positive(), receipt: storyColorAiReceiptSchema }).strict().nullable(),
  result: z.object({ sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u), width: z.number().int().positive(), height: z.number().int().positive(), mode: z.enum(["local", "ai"]), composite: refSchema, provenance: studioMediaProvenanceSchema,
    layers: z.array(z.object({ role: z.enum(["lineart", "base", "shadow", "highlight", "ai-color", "disclosure"]), name: z.string().min(1).max(100), blendMode: z.enum(["normal", "multiply", "screen"]), opacity: z.number().min(0).max(1), locked: z.boolean(), clipping: z.boolean(), png: refSchema }).strict()).min(2).max(5),
    bytes: z.number().int().positive().max(STORY_COLOR_LIMITS.maxResultBytes), statistics: z.object({ painted: z.number().int().nonnegative(), shadow: z.number().int().nonnegative(), highlight: z.number().int().nonnegative(), tiles: z.number().int().positive() }).strict().nullable(), alignment: z.enum(["native-source", "provider-reference-crop-to-source"]), aiOutput: storyColorAiOutputSchema.optional(), depth: storyColorDepthReceiptSchema.optional(), view: z.object({ layers: storyColorLayerViewsSchema, composite: refSchema }).strict().optional(),
  }).strict().nullable(),
}).strict();
type Row = z.infer<typeof rowSchema>;
const manifestSchema = z.object({ version: z.literal(1), scope: storyColorScopeSchema, rows: z.array(rowSchema).max(STORY_COLOR_LIMITS.maxJobs) }).strict();
type Manifest = z.infer<typeof manifestSchema>;
const NAMESPACE = "studio-story-color-jobs-v1";
const MAX_MANIFEST_BYTES = 1_048_576;
const MAX_DEVICE_BYTES = 384 * 1024 * 1024;
const activeWrites = new Map<string, Promise<void>>();
export function storyColorScopeKey(scope: StoryColorScope): string { return sha256HexPortable(new TextEncoder().encode(JSON.stringify(storyColorScopeSchema.parse(scope)))); }
function serial<T>(key: string, work: () => Promise<T>): Promise<T> {
  const execute = () => globalThis.navigator?.locks ? navigator.locks.request(NAMESPACE + ":" + key, work) : work();
  const result = (activeWrites.get(key) ?? Promise.resolve()).then(execute, execute); const settled = result.then(() => {}, () => {});
  activeWrites.set(key, settled); void settled.then(() => { if (activeWrites.get(key) === settled) activeWrites.delete(key); }); return result;
}
function rowRefs(row: Row): Ref[] { return [row.source.blob, ...row.palettes.flatMap(palette => palette.reference ? [palette.reference.blob] : []), ...(row.firstAiReference ? [row.firstAiReference.blob] : []), ...(row.request ? [row.request] : []), ...(row.artifact ? [row.artifact.blob] : []), ...(row.result ? [row.result.composite, ...row.result.layers.map(layer => layer.png), ...(row.result.view ? [row.result.view.composite] : [])] : [])]; }
function manifestRefs(manifest: Manifest): Ref[] {
  const refs = new Map<string, Ref>();
  for (const row of manifest.rows) for (const ref of rowRefs(row)) { const prior = refs.get(ref.hash); if (prior && (prior.bytes !== ref.bytes || prior.mime !== ref.mime)) throw new Error("채색 원장의 같은 해시 메타데이터가 달라요."); refs.set(ref.hash, ref); }
  return [...refs.values()];
}
function parse(raw: string | null, scope: StoryColorScope): Manifest {
  if (raw === null) return { version: 1, scope, rows: [] };
  if (new TextEncoder().encode(raw).byteLength > MAX_MANIFEST_BYTES) throw new Error("채색 기기 원장이 너무 커요. 기존 기록은 보존했어요.");
  const manifest = manifestSchema.parse(JSON.parse(raw)); const key = storyColorScopeKey(scope);
  if (storyColorScopeKey(manifest.scope) !== key || new Set(manifest.rows.map(row => row.id)).size !== manifest.rows.length || manifest.rows.some(row => storyColorScopeKey(row.scope) !== key || row.id === "")) throw new Error("다른 계정·작품의 채색 원장이에요.");
  if (manifestRefs(manifest).reduce((sum, ref) => sum + ref.bytes, 0) > MAX_DEVICE_BYTES) throw new Error("채색 기기 보관함이 384MiB 한도를 넘어요.");
  return manifest;
}
export interface StoryColorStorage {
  load(scope: StoryColorScope, signal?: AbortSignal): Promise<readonly StoryColorJob[]>;
  save(scope: StoryColorScope, job: StoryColorJob, expectedRevision: number | null, signal?: AbortSignal, isCurrent?: () => boolean): Promise<StoryColorJob>;
  remove(scope: StoryColorScope, id: string, expectedRevision: number, downloadConfirmed: boolean, signal?: AbortSignal, isCurrent?: () => boolean): Promise<void>;
  stageCompleted(scope: StoryColorScope, jobs: readonly StoryColorJob[], signal?: AbortSignal, isCurrent?: () => boolean): Promise<{ readonly rollback: () => Promise<void> }>;
}
interface Options { readonly metadata?: () => Promise<StudioAsyncKeyValueStore>; readonly assets?: () => Promise<StudioOpfsAssetStore> }
export function createStoryColorStorage(options: Options = {}): StoryColorStorage {
  const metadata = options.metadata ?? (async () => (await (await import("../../workspace/local-database-runtime")).acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE));
  const assets = options.assets ?? (async () => (await import("../../assets/asset-library-sqlite-opfs-repository")).acquireProductStudioAssetCasStore());
  function current(signal?: AbortSignal, guard?: () => boolean) { assertStoryColorActive(signal); if (guard?.() === false) throw new DOMException("계정·작품이 바뀌어 채색 저장을 중단했어요.", "AbortError"); }
  async function put(cas: StudioOpfsAssetStore, blob: Blob, expectedHash?: string): Promise<Ref> {
    if (!blob.size || blob.size > STORY_COLOR_LIMITS.maxResultBytes) throw new Error("보관할 채색 파일의 크기가 올바르지 않아요.");
    const bytes = new Uint8Array(await blob.arrayBuffer()); const hash = "sha256:" + storyColorHash(bytes);
    if (expectedHash && hash !== "sha256:" + expectedHash) throw new Error("채색 원본 해시가 변경되어 보관하지 않았어요.");
    const result = await cas.put(bytes, { mime: blob.type, codec: "identity" }); const ref = refSchema.parse(result.ref);
    if (ref.hash !== hash || ref.bytes !== bytes.length || ref.mime !== blob.type) throw new Error("채색 파일의 CAS 보관 영수증이 달라요.");
    const stored = await cas.get(ref.hash, { verify: true }); if (!stored || stored.length !== ref.bytes || storyColorHash(stored) !== hash.slice(7)) throw new Error("채색 원본을 기기에서 다시 읽지 못했어요."); return ref;
  }
  async function get(cas: StudioOpfsAssetStore, ref: Ref, signal?: AbortSignal): Promise<Blob> {
    assertStoryColorActive(signal); const bytes = await cas.get(ref.hash, { verify: true }); assertStoryColorActive(signal);
    if (!bytes || bytes.length !== ref.bytes || "sha256:" + storyColorHash(bytes) !== ref.hash) throw new Error("기기 채색 파일이 없거나 손상됐어요. 기존 원장은 보존했어요.");
    return new Blob([Uint8Array.from(bytes).buffer], { type: ref.mime });
  }
  async function encode(cas: StudioOpfsAssetStore, job: StoryColorJob, revision: number): Promise<Row> {
    const snapshot = storyColorSnapshotSchema.parse(job.snapshot); validateStoryColorInput(snapshot);
    validateDetached(job); validateReference(job);
    const saveSource = async (source: StoryColorSource) => {
      validateStoryColorSourceOrigin(source);
      const size = inspectStoryColorBytes(new Uint8Array(await source.blob.arrayBuffer()), source.mime);
      if (size.width !== source.width || size.height !== source.height) throw new Error("실제 채색 원본 크기가 달라요.");
      return { ...source, blob: await put(cas, source.blob, source.sha256) };
    };
    const source = await saveSource(snapshot.source); const palettes = [];
    for (const palette of snapshot.palettes) palettes.push({ ...palette, reference: palette.reference ? await saveSource(palette.reference) : undefined });
    const firstAiReference = snapshot.firstAiReference ? await saveSource(snapshot.firstAiReference) : undefined;
    const request = job.request ? await put(cas, new Blob([JSON.stringify(storyColorPreparedSchema.parse(job.request))], { type: "application/json" })) : null;
    if (job.artifact) {
      const size = inspectStoryColorBytes(new Uint8Array(await job.artifact.blob.arrayBuffer()), job.artifact.blob.type);
      if (size.width !== job.artifact.width || size.height !== job.artifact.height) throw new Error("AI 원본의 실제 크기가 보관 영수증과 달라요.");
    }
    const artifact = job.artifact ? { ...job.artifact, blob: await put(cas, job.artifact.blob, job.artifact.sha256) } : null;
    let result = null;
    if (job.result) {
      const valid = storyColorResultSchema.parse(job.result); assertStoryColorResultSource(valid, snapshot, job.artifact?.sha256);
      const savePng = async (blob: Blob) => { inspectStudioPngStructure(new Uint8Array(await blob.arrayBuffer()), valid.width, valid.height); return put(cas, blob); };
      const layers = []; for (const layer of valid.layers) layers.push({ ...layer, png: await savePng(layer.png) });
      result = { ...valid, composite: await savePng(valid.composite), layers, view: valid.view ? { layers: valid.view.layers, composite: await savePng(valid.view.composite) } : undefined };
    }
    if (job.phase === "complete" && !result) throw new Error("실제 이미지 없는 작업은 완료로 보관할 수 없어요.");
    if (job.request && (job.request.body.requestId !== snapshot.id || job.request.body.projectId !== snapshot.scope.projectId) || !job.detachedComplete && artifact && (artifact.receipt.requestId !== snapshot.id || artifact.receipt.jobId !== job.remoteJobId)) throw new Error("채색 요청·영수증의 식별자가 달라요.");
    return rowSchema.parse({ ...snapshot, source, palettes, firstAiReference, phase: job.phase, error: job.error?.slice(0, 2000) ?? null, revision, request, remoteJobId: job.remoteJobId, artifact, result, detachedComplete: job.detachedComplete, archivedReferenceTransform: job.archivedReferenceTransform });
  }
  async function decode(cas: StudioOpfsAssetStore, row: Row, signal?: AbortSignal): Promise<StoryColorJob> {
    const loadSource = async (value: z.infer<typeof sourceSchema>): Promise<StoryColorSource> => {
      validateStoryColorSourceOrigin(value);
      const blob = await get(cas, value.blob, signal); const bytes = new Uint8Array(await blob.arrayBuffer()); const size = inspectStoryColorBytes(bytes, value.mime);
      if (value.blob.hash !== "sha256:" + value.sha256 || size.width !== value.width || size.height !== value.height) throw new Error("보관된 원본 이미지의 정보가 달라요."); return { ...value, blob };
    };
    const source = await loadSource(row.source); const palettes = [];
    for (const palette of row.palettes) palettes.push({ ...palette, reference: palette.reference ? await loadSource(palette.reference) : undefined });
    const firstAiReference = row.firstAiReference ? await loadSource(row.firstAiReference) : undefined;
    let request = null;
    if (row.request) { if (row.request.bytes > STORY_COLOR_LIMITS.maxRequestBytes + 4096) throw new Error("보관된 AI 채색 요청이 한도를 넘어요."); request = storyColorPreparedSchema.parse(JSON.parse(await (await get(cas, row.request, signal)).text())); }
    const artifact = row.artifact ? { ...row.artifact, blob: await get(cas, row.artifact.blob, signal) } : null;
    if (artifact) { const size = inspectStoryColorBytes(new Uint8Array(await artifact.blob.arrayBuffer()), artifact.blob.type); if (size.width !== artifact.width || size.height !== artifact.height || storyColorHash(new Uint8Array(await artifact.blob.arrayBuffer())) !== artifact.sha256) throw new Error("기기의 AI 원본 이미지가 영수증과 달라요."); }
    let result: StoryColorResult | null = null;
    if (row.result) {
      const completed = row.result;
      const loadPng = async (ref: Ref) => { const blob = await get(cas, ref, signal); inspectStudioPngStructure(new Uint8Array(await blob.arrayBuffer()), completed.width, completed.height); return blob; };
      const layers = []; for (const layer of completed.layers) layers.push({ ...layer, png: await loadPng(layer.png) }); result = storyColorResultSchema.parse({ ...completed, layers, composite: await loadPng(completed.composite), view: completed.view ? { layers: completed.view.layers, composite: await loadPng(completed.view.composite) } : undefined });
    }
    const snapshot = storyColorSnapshotSchema.parse({ id: row.id, scope: row.scope, createdAtIso: row.createdAtIso, source, palettes, settings: row.settings, marks: row.marks, firstAiJobId: row.firstAiJobId, firstAiReference }); validateStoryColorInput(snapshot);
    if (request && (request.body.requestId !== row.id || request.body.projectId !== row.scope.projectId) || !row.detachedComplete && artifact && (artifact.receipt.requestId !== row.id || artifact.receipt.jobId !== row.remoteJobId) || result && (result.sourceSha256 !== source.sha256 || result.width !== source.width || result.height !== source.height || result.mode !== snapshot.settings.mode) || row.phase === "complete" && !result) throw new Error("기기 채색 기록과 실제 결과가 일치하지 않아요.");
    if (result) assertStoryColorResultSource(result, snapshot, artifact?.sha256);
    const job: StoryColorJob = { snapshot, phase: row.phase === "working" ? "paused" : row.phase, error: row.error, request, artifact, remoteJobId: row.remoteJobId, result, revision: row.revision, persisted: true, detachedComplete: row.detachedComplete, archivedReferenceTransform: row.archivedReferenceTransform };
    validateDetached(job); validateReference(job); return job;
  }
  function validateReference(job: StoryColorJob) {
    const prepared = job.request; if (!prepared) return;
    const reference = job.snapshot.firstAiReference;
    if (reference ? prepared.firstAiReferenceSha256 !== reference.sha256 || prepared.body.references?.length !== storyColorAiReferenceCount(job.snapshot) : prepared.firstAiReferenceSha256 !== undefined) throw new Error("후속 요청의 네 번째 실제 참조와 보관한 원본 해시가 달라요.");
  }
  function validateDetached(job: StoryColorJob) {
    if (!job.detachedComplete) { if (job.archivedReferenceTransform) throw new Error("복원 출처 변환이 활성 요청에 섞였어요."); return; }
    if (job.phase !== "complete" || !job.result || job.request !== null || job.remoteJobId !== null || job.snapshot.firstAiJobId || job.snapshot.settings.mode === "ai" && (!job.artifact || !job.archivedReferenceTransform) || job.snapshot.settings.mode === "local" && (job.artifact || job.archivedReferenceTransform)) throw new Error("복원한 완료 기록에는 실제 결과만 보관하며 요청·조회 권한을 붙일 수 없어요.");
    const transform = job.archivedReferenceTransform;
    if (transform && (transform.sourceRect.x + transform.sourceRect.width > transform.referenceWidth || transform.sourceRect.y + transform.sourceRect.height > transform.referenceHeight || !job.artifact || Math.abs(job.artifact.width / job.artifact.height - transform.referenceWidth / transform.referenceHeight) > .005)) throw new Error("복원한 AI 참조의 실제 정합 영역이 달라요.");
  }
  async function commit(kv: StudioAsyncKeyValueStore, cas: StudioOpfsAssetStore, previous: Manifest, next: Manifest, key: string, signal?: AbortSignal, guard?: () => boolean) {
    const serialized = JSON.stringify(next); parse(serialized, next.scope); current(signal, guard);
    const owner = NAMESPACE + ":" + key; const oldRefs = await cas.ownerRefs(owner); const refs = manifestRefs(next).map(ref => ref.hash);
    // 파일 소유 참조를 먼저 추가한다. 기록 실패 때 이전·새 원본을 모두 보존한다.
    await cas.setOwnerRefs(owner, [...new Set([...oldRefs, ...manifestRefs(previous).map(ref => ref.hash), ...refs])]); current(signal, guard);
    try { await kv.set(key, serialized); } catch (cause) { if (await kv.get(key) !== serialized) throw cause; }
    const observed = await kv.get(key);
    if (observed !== serialized) {
      let validOther = false;
      try { if (observed !== null) { parse(observed, next.scope); validOther = true; } } catch { validOther = false; }
      if (validOther) throw new Error("다른 화면의 채색 원장이 보여 덮어쓰지 않았어요. 완료 결과는 복구 보관함에 유지했어요.");
      const backup = JSON.stringify({ previous, rejected: observed });
      await kv.set("rejected:" + key + ":" + crypto.randomUUID(), backup);
      const previousText = JSON.stringify(previous); await kv.set(key, previousText);
      if (await kv.get(key) !== previousText) throw new Error("이전 채색 원장 복구도 확인하지 못했어요. 격리 기록과 원본을 보존했어요.");
      throw new Error("채색 원장의 저장 확인이 실패해 이전 저장 지점을 복구했어요. 완료 결과는 복구 보관함에 유지했어요.");
    }
    await cas.setOwnerRefs(owner, refs); current(signal, guard);
  }
  return {
    load: (scope, signal) => serial(storyColorScopeKey(scope), async () => {
      const kv = await metadata(), cas = await assets(); const manifest = parse(await kv.get(storyColorScopeKey(scope)), scope); const result = [];
      for (const row of manifest.rows) result.push(await decode(cas, row, signal)); return result;
    }),
    save: (scope, job, expectedRevision, signal, guard) => serial(storyColorScopeKey(scope), async () => {
      const key = storyColorScopeKey(scope); current(signal, guard); if (storyColorScopeKey(job.snapshot.scope) !== key) throw new Error("현재 계정·작품의 채색 작업이 아니에요.");
      const kv = await metadata(), cas = await assets(); const previous = parse(await kv.get(key), scope); const existing = previous.rows.find(row => row.id === job.snapshot.id);
      if (expectedRevision === null ? Boolean(existing) : !existing || existing.revision !== expectedRevision) throw new Error("다른 화면에서 채색 작업이 바뀌었어요. 기기 기록을 다시 읽어 주세요.");
      if (!existing && job.snapshot.settings.mode === "ai" && previous.rows.some(row => row.source.sha256 === job.snapshot.source.sha256 && row.settings.mode === "ai" && !["complete", "failed"].includes(row.phase))) throw new Error("이 원본의 미확인 AI 채색 요청이 있어요. 같은 요청 확인을 먼저 실행해 주세요.");
      const revision = (existing?.revision ?? 0) + 1; const encoded = await encode(cas, job, revision); current(signal, guard);
      const next: Manifest = { version: 1, scope, rows: existing ? previous.rows.map(row => row.id === encoded.id ? encoded : row) : [...previous.rows, encoded] };
      await commit(kv, cas, previous, next, key, signal, guard); return { ...job, revision, persisted: true };
    }),
    remove: (scope, id, expectedRevision, confirmed, signal, guard) => serial(storyColorScopeKey(scope), async () => {
      if (!confirmed) throw new Error("원본·결과 다운로드를 확인한 뒤 기록을 정리해 주세요.");
      const key = storyColorScopeKey(scope); const kv = await metadata(), cas = await assets(); const previous = parse(await kv.get(key), scope); const row = previous.rows.find(value => value.id === id);
      if (!row || row.revision !== expectedRevision || row.phase !== "complete" && !(row.phase === "failed" && (row.settings.mode === "local" || row.artifact || row.remoteJobId || !row.request))) throw new Error("미확인 또는 진행 중인 AI 기록은 정리하지 않았어요. 같은 요청을 먼저 확인해 주세요.");
      if (previous.rows.some(value => value.id !== id && value.firstAiJobId === id && !value.firstAiReference && value.phase !== "complete")) throw new Error("후속 원고가 첫 AI 완성 참조를 기다리고 있어 이 기록을 유지했어요.");
      await commit(kv, cas, previous, { ...previous, rows: previous.rows.filter(value => value.id !== id) }, key, signal, guard);
    }),
    stageCompleted: (scope, jobs, signal, guard) => serial(storyColorScopeKey(scope), async () => {
      const key = storyColorScopeKey(scope), owner = NAMESPACE + ":" + key;
      current(signal, guard);
      if (!jobs.length || jobs.length > STORY_COLOR_LIMITS.maxJobs || jobs.some(job => !job.detachedComplete || storyColorScopeKey(job.snapshot.scope) !== key)) throw new Error("새 작품의 완료 채색 기록만 복원할 수 있어요.");
      const kv = await metadata(), cas = await assets();
      if (await kv.get(key) !== null) throw new Error("대상 작품에 채색 기록이 있어 복원하지 않았어요.");
      const oldRefs = await cas.ownerRefs(owner), rows: Row[] = [];
      for (const job of jobs) { current(signal, guard); rows.push(await encode(cas, job, 1)); }
      const next: Manifest = { version: 1, scope, rows }, serialized = JSON.stringify(next); parse(serialized, scope);
      const refs = manifestRefs(next).map(ref => ref.hash); let removedOwnHead = false, rolledBack = false;
      const undo = async () => {
        if (rolledBack) return;
        const observed = await kv.get(key);
        if (observed !== serialized && !(observed === null && removedOwnHead)) throw new Error("복원 이후 채색 기록이 바뀌어 다른 작업을 보존했어요.");
        if (!removedOwnHead) {
          try { await kv.delete(key); } catch (cause) { if (await kv.get(key) !== null) throw cause; }
          if (await kv.get(key) !== null) throw new Error("복원한 채색 기록의 회수를 확인하지 못했어요.");
          removedOwnHead = true;
        }
        await cas.setOwnerRefs(owner, oldRefs); rolledBack = true;
      };
      try {
        current(signal, guard);
        if (await kv.get(key) !== null) throw new Error("대상 작품이 바뀌어 완료 채색을 덮어쓰지 않았어요.");
        await cas.setOwnerRefs(owner, [...new Set([...oldRefs, ...refs])]); current(signal, guard);
        try { await kv.set(key, serialized); } catch (cause) { if (await kv.get(key) !== serialized) throw cause; }
        if (await kv.get(key) !== serialized) throw new Error("완료 채색 복원의 실제 저장 내용을 확인하지 못했어요.");
        for (const row of rows) { await decode(cas, row, signal); current(signal, guard); }
        await cas.setOwnerRefs(owner, refs); current(signal, guard);
      } catch (cause) {
        const observed = await kv.get(key);
        if (observed === serialized) await undo();
        else if (observed === null) await cas.setOwnerRefs(owner, oldRefs);
        throw cause;
      }
      return { rollback: () => serial(key, undo) };
    }),
  };
}
export const storyColorStorage = createStoryColorStorage();
