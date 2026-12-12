import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { assertStoryColorActive, type StoryColorJob, type StoryColorScope, type StoryColorSource } from "./story-color-model";
import { storyColorStorage, type StoryColorStorage } from "./story-color-storage";
import { decodeStoryColorBitmap, decodeStoryColorLayer, storyColorHash } from "./story-color-source";
import { completedStoryColorRecordSchema, storyColorArchiveManifestSchema, storyColorArchiveRefSchema, storyColorArchiveRefs, type CompletedStoryColorRecord, type StoryColorArchiveManifest, type StoryColorArchiveRef } from "./story-color-archive-model";
import { storyImageText as t } from "./story-image-copy";

export interface StoryColorArchiveAsset extends StoryColorArchiveRef { readonly blob: Blob }
export interface ExportedStoryColorArchive { readonly manifest: StoryColorArchiveManifest; readonly assets: readonly StoryColorArchiveAsset[]; readonly contentKey: string }
interface Options { readonly storage?: StoryColorStorage; readonly actor?: () => string | null; readonly authRevision?: () => number }

function imageBlob(media: ReadonlyMap<string, Blob>, ref: StoryColorArchiveRef): Blob {
  const blob = media.get(ref.hash);
  if (!blob || blob.size !== ref.bytes || blob.type !== ref.mime) throw new Error(t("보관한 채색 이미지의 원본·형식·길이가 달라요.", "An archived coloring image is missing or has a different format or length."));
  return blob;
}

/** 다른 작업의 mediaMap을 함께 받을 수 있다. 이 manifest가 참조한 파일만 실제 해독한다. */
export async function validateCompletedStoryColorArchive(manifest: StoryColorArchiveManifest, media: ReadonlyMap<string, Blob>, signal?: AbortSignal): Promise<void> {
  assertStoryColorActive(signal);
  const parsed = storyColorArchiveManifestSchema.parse(manifest), refs = storyColorArchiveRefs(parsed);
  const dimensions = new Map<string, { readonly width: number; readonly height: number; readonly source: boolean }>();
  const add = (ref: StoryColorArchiveRef, width: number, height: number, source: boolean) => {
    const previous = dimensions.get(ref.hash);
    if (previous && (previous.width !== width || previous.height !== height)) throw new Error(t("같은 채색 이미지 해시에 서로 다른 크기가 기록됐어요.", "The same archived image hash has conflicting dimensions."));
    dimensions.set(ref.hash, { width, height, source: source || previous?.source === true });
  };
  for (const record of parsed.records) {
    for (const source of [record.source, ...record.palettes.flatMap(palette => palette.reference ? [palette.reference] : []), ...(record.firstAiReference ? [record.firstAiReference] : [])]) add(source.blob, source.width, source.height, true);
    if (record.artifact) add(record.artifact.blob, record.artifact.width, record.artifact.height, true);
    add(record.result.composite, record.result.width, record.result.height, false);
    if (record.result.view) add(record.result.view.composite, record.result.width, record.result.height, false);
    for (const layer of record.result.layers) add(layer.png, record.result.width, record.result.height, false);
  }
  for (const ref of refs) {
    assertStoryColorActive(signal); const blob = imageBlob(media, ref), size = dimensions.get(ref.hash);
    if (!size || "sha256:" + storyColorHash(new Uint8Array(await blob.arrayBuffer())) !== ref.hash) throw new Error(t("보관한 채색 파일의 실제 SHA-256이 달라요.", "An archived coloring file has a different SHA-256 hash."));
    const bitmap = size.source
      ? await decodeStoryColorBitmap({ blob, sha256: ref.hash.slice(7), width: size.width, height: size.height, mime: ref.mime }, signal)
      : await decodeStoryColorLayer(blob, size.width, size.height, signal);
    bitmap.close(); assertStoryColorActive(signal);
  }
}

export function createStoryColorArchiveService(options: Options = {}) {
  const storage = options.storage ?? storyColorStorage, actor = options.actor ?? getAuthUserId, authRevision = options.authRevision ?? getAuthSessionRevision;
  function boundary(scope: StoryColorScope, signal?: AbortSignal, isCurrent?: () => boolean) {
    const revision = authRevision();
    const current = () => !signal?.aborted && actor() === scope.ownerId && authRevision() === revision && isCurrent?.() !== false;
    const check = () => { assertStoryColorActive(signal); if (!current()) throw new DOMException(t("계정·작품이 바뀌어 완료 채색 보관을 중단했어요.", "The account or project changed; completed-color archive work was stopped."), "AbortError"); };
    check(); return { current, check };
  }
  async function exportCompleted(scope: StoryColorScope, signal?: AbortSignal, isCurrent?: () => boolean): Promise<ExportedStoryColorArchive> {
    const session = boundary(scope, signal, isCurrent); const jobs = await storage.load(scope, signal); session.check();
    const assets = new Map<string, StoryColorArchiveAsset>(), records: CompletedStoryColorRecord[] = [];
    const ref = async (blob: Blob): Promise<StoryColorArchiveRef> => {
      session.check(); const hash = "sha256:" + storyColorHash(new Uint8Array(await blob.arrayBuffer())); session.check();
      const previous = assets.get(hash);
      if (previous && (previous.bytes !== blob.size || previous.mime !== blob.type)) throw new Error(t("같은 완료 이미지의 해시 정보가 달라요.", "The completed image hash has conflicting metadata."));
      const value = storyColorArchiveRefSchema.parse({ hash, bytes: blob.size, mime: blob.type });
      assets.set(hash, { ...value, blob }); return value;
    };
    const source = async (value: StoryColorSource) => ({ ...value, blob: await ref(value.blob) });
    for (const job of jobs) {
      session.check(); if (job.phase !== "complete" || !job.persisted || !job.result) continue;
      const palettes = []; for (const palette of job.snapshot.palettes) palettes.push({ ...palette, reference: palette.reference ? await source(palette.reference) : undefined });
      const layers = []; for (const layer of job.result.layers) layers.push({ ...layer, png: await ref(layer.png) });
      const transform = job.request ?? job.archivedReferenceTransform;
      records.push(completedStoryColorRecordSchema.parse({ id: job.snapshot.id, createdAtIso: job.snapshot.createdAtIso, source: await source(job.snapshot.source), marks: [...job.snapshot.marks], palettes, settings: job.snapshot.settings, firstAiReference: job.snapshot.firstAiReference ? await source(job.snapshot.firstAiReference) : undefined,
        artifact: job.artifact ? { ...job.artifact, blob: await ref(job.artifact.blob) } : null,
        result: { ...job.result, composite: await ref(job.result.composite), layers, view: job.result.view ? { layers: job.result.view.layers, composite: await ref(job.result.view.composite) } : undefined },
        referenceTransform: transform ? { sourceRect: transform.sourceRect, referenceWidth: transform.referenceWidth, referenceHeight: transform.referenceHeight } : null }));
    }
    const manifest = storyColorArchiveManifestSchema.parse({ schemaVersion: 1, records });
    const used = storyColorArchiveRefs(manifest), media = new Map([...assets].map(([hash, value]) => [hash, value.blob]));
    await validateCompletedStoryColorArchive(manifest, media, signal); session.check();
    const selected = used.map(value => { const asset = assets.get(value.hash); if (!asset) throw new Error("완료 채색 원본의 실제 파일을 찾지 못했어요."); return asset; });
    return { manifest, assets: selected, contentKey: storyColorHash(new TextEncoder().encode(JSON.stringify(manifest))) };
  }
  async function stageCompleted(scope: StoryColorScope, manifest: StoryColorArchiveManifest, media: ReadonlyMap<string, Blob>, isCurrent: () => boolean, signal?: AbortSignal) {
    const session = boundary(scope, signal, isCurrent), parsed = storyColorArchiveManifestSchema.parse(manifest);
    await validateCompletedStoryColorArchive(parsed, media, signal); session.check();
    if (!parsed.records.length) return { rollback: async () => {} };
    const source = (value: CompletedStoryColorRecord["source"]): StoryColorSource => ({ ...value, blob: imageBlob(media, value.blob) });
    const jobs: StoryColorJob[] = parsed.records.map(record => ({
      snapshot: { id: crypto.randomUUID(), scope, createdAtIso: record.createdAtIso, source: source(record.source), marks: record.marks, palettes: record.palettes.map(palette => ({ ...palette, reference: palette.reference ? source(palette.reference) : undefined })), settings: record.settings, firstAiReference: record.firstAiReference ? source(record.firstAiReference) : undefined },
      phase: "complete", error: null, revision: 0, persisted: false, request: null, remoteJobId: null, detachedComplete: true,
      archivedReferenceTransform: record.referenceTransform ?? undefined,
      artifact: record.artifact ? { ...record.artifact, blob: imageBlob(media, record.artifact.blob) } : null,
      result: { ...record.result, composite: imageBlob(media, record.result.composite), view: record.result.view ? { layers: record.result.view.layers, composite: imageBlob(media, record.result.view.composite) } : undefined, layers: record.result.layers.map(layer => ({ ...layer, png: imageBlob(media, layer.png) })) },
    }));
    const staged = await storage.stageCompleted(scope, jobs, signal, session.current);
    try { session.check(); return staged; }
    catch (cause) { await staged.rollback(); throw cause; }
  }
  return { exportCompletedStoryColorArchive: exportCompleted, stageCompletedStoryColorArchive: stageCompleted };
}

const service = createStoryColorArchiveService();
export const exportCompletedStoryColorArchive = service.exportCompletedStoryColorArchive;
export const stageCompletedStoryColorArchive = service.stageCompletedStoryColorArchive;
