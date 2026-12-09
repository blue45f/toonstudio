import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../studio-local-database";
import type { StudioOpfsAssetStore } from "../studio-opfs-asset-store";
import type { GeneratedVideoAudioTrack } from "./generated-video-audio";
import type { GeneratedVideoSource } from "./generated-video-edit";
import { normalizeGeneratedVideoOutput } from "./generated-video-output";
import {
  GENERATED_VIDEO_PROJECT_LIMITS, GeneratedVideoProjectError, generatedVideoProjectAssetSchema, generatedVideoProjectScopeKey,
  generatedVideoProjectScopeSchema, parseStoredGeneratedVideoProject, snapshotGeneratedVideoProject, videoProjectText as t,
  type GeneratedVideoProject, type GeneratedVideoProjectAsset, type GeneratedVideoProjectReceipt,
  type GeneratedVideoProjectScope, type LoadedGeneratedVideoProject, type StoredGeneratedVideoProject,
} from "./generated-video-project";

const NAMESPACE = "studio-generated-video-projects";
const pointerSchema = z.object({ schemaVersion: z.literal(1), scope: generatedVideoProjectScopeSchema, revision: z.string().min(1).max(96), previousRevision: z.string().min(1).max(96).optional(), savedAtIso: z.string().datetime() }).strict();
type Pointer = z.infer<typeof pointerSchema>;
const pending = new Map<string, Promise<void>>();
function active(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException(t("영상 프로젝트 저장·복원을 취소했어요.", "Video project storage was cancelled."), "AbortError"); }
function withProjectLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const name = `${NAMESPACE}:${key}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, task);
  const next = (pending.get(name) ?? Promise.resolve()).then(task, task);
  const settled = next.then(() => undefined, () => undefined); pending.set(name, settled);
  void settled.then(() => { if (pending.get(name) === settled) pending.delete(name); });
  return next;
}
function currentKey(key: string): string { return `current:${key}`; }
function revisionKey(key: string, revision: string): string { return `revision:${key}:${revision}`; }
function corrupt(cause?: unknown): GeneratedVideoProjectError {
  return new GeneratedVideoProjectError("corrupt", t("저장한 영상 프로젝트가 손상됐거나 현재 형식과 맞지 않아요. 기존 저장본은 덮어쓰지 않았어요.", "The saved video project is damaged or uses an unsupported format. The existing save has not been overwritten."), { cause });
}
function parsePointer(raw: string, key: string): Pointer {
  try {
    if (raw.length > 4096) throw corrupt();
    const pointer = pointerSchema.parse(JSON.parse(raw));
    if (generatedVideoProjectScopeKey(pointer.scope) !== key || pointer.revision === pointer.previousRevision) throw corrupt();
    return pointer;
  } catch (cause) { throw corrupt(cause); }
}
async function readRecord(kv: StudioAsyncKeyValueStore, key: string, pointer: Pointer): Promise<StoredGeneratedVideoProject> {
  try {
    const raw = await kv.get(revisionKey(key, pointer.revision));
    if (raw === null || raw.length > GENERATED_VIDEO_PROJECT_LIMITS.maxMetadataChars) throw corrupt();
    const value = parseStoredGeneratedVideoProject(JSON.parse(raw));
    if (generatedVideoProjectScopeKey(value.scope) !== key || value.revision !== pointer.revision || value.savedAtIso !== pointer.savedAtIso) throw corrupt();
    return value;
  } catch (cause) { throw corrupt(cause); }
}
async function writeVerified(kv: StudioAsyncKeyValueStore, key: string, value: string): Promise<void> {
  try { await kv.set(key, value); }
  catch (cause) {
    if (await kv.get(key) !== value) throw cause;
  }
  if (await kv.get(key) !== value) throw new GeneratedVideoProjectError("write-unverified", t("영상 프로젝트 쓰기를 다시 읽어 확인하지 못했어요. 저장을 다시 시도해 주세요.", "The video project write could not be verified. Retry saving."));
}
function media(record: StoredGeneratedVideoProject): Map<string, GeneratedVideoProjectAsset> {
  return new Map([...record.clips, ...record.audioTracks].map((item) => [item.asset.hash, item.asset]));
}
async function verifiedBytes(cas: StudioOpfsAssetStore, ref: GeneratedVideoProjectAsset, signal?: AbortSignal): Promise<Uint8Array> {
  active(signal);
  const bytes = await cas.get(ref.hash, { verify: true }); active(signal);
  if (!bytes || bytes.byteLength !== ref.bytes) throw new GeneratedVideoProjectError("missing-media", t("저장한 원본 영상·오디오가 없거나 손상됐어요. 현재 편집과 이전 저장본을 유지했어요.", "An original video or audio file is missing or damaged. The current edit and previous save were retained."));
  return bytes;
}
function sameSource(actual: GeneratedVideoSource, expected: GeneratedVideoSource): void {
  if (actual.mimeType !== expected.mimeType || actual.width !== expected.width || actual.height !== expected.height || Math.abs(actual.durationSec - expected.durationSec) > 0.001) throw corrupt();
}
export interface GeneratedVideoProjectRepository {
  /** 새 프로젝트 가져오기가 공개되기 전에 실패했을 때만 최초 저장을 회수한다. */
  discardImport?(scope: GeneratedVideoProjectScope, expectedRevision: string): Promise<void>;
  load(scope: GeneratedVideoProjectScope, signal?: AbortSignal): Promise<LoadedGeneratedVideoProject | null>;
  save(scope: GeneratedVideoProjectScope, value: GeneratedVideoProject, options: { readonly expectedRevision: string | null; readonly signal?: AbortSignal }): Promise<GeneratedVideoProjectReceipt>;
}
interface RepositoryOptions {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  readonly probeVideo?: (blob: Blob, signal?: AbortSignal) => Promise<GeneratedVideoSource>;
  readonly decodeAudio?: (file: File, signal?: AbortSignal) => Promise<GeneratedVideoAudioTrack>;
}

/** 실제 SQLite 메타데이터와 OPFS CAS를 사용한다. 메모리 저장소는 테스트 주입에서만 사용한다. */
export function createGeneratedVideoProjectRepository(options: RepositoryOptions = {}): GeneratedVideoProjectRepository {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../studio-local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership();
    return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => {
    const { acquireProductStudioAssetCasStore } = await import("../studio-asset-library-sqlite-opfs-repository");
    return acquireProductStudioAssetCasStore();
  });
  const probe = options.probeVideo ?? (async (blob: Blob, signal?: AbortSignal) => (await import("./generated-video-media")).probeGeneratedVideo(blob, signal));
  const decode = options.decodeAudio ?? (async (file: File, signal?: AbortSignal) => (await import("./generated-video-audio")).readGeneratedVideoAudio(file, signal));
  const sourceCache = new WeakMap<Blob, GeneratedVideoSource>();
  const refCache = new WeakMap<Blob, GeneratedVideoProjectAsset>();

  async function hydrate(record: StoredGeneratedVideoProject, cas: StudioOpfsAssetStore, signal?: AbortSignal): Promise<GeneratedVideoProject> {
    const blobs = new Map<string, Blob>();
    const readBlob = async (ref: GeneratedVideoProjectAsset): Promise<Blob> => {
      const known = blobs.get(ref.hash);
      if (known) return known.type === ref.mime ? known : known.slice(0, known.size, ref.mime);
      const bytes = await verifiedBytes(cas, ref, signal);
      const blob = new Blob([bytes.slice().buffer], { type: ref.mime }); blobs.set(ref.hash, blob); refCache.set(blob, ref); return blob;
    };
    const clips: GeneratedVideoProject["clips"][number][] = [];
    for (const { asset, ...item } of record.clips) {
      const blob = await readBlob(asset); active(signal);
      let actual = sourceCache.get(blob);
      if (!actual) { actual = await probe(blob, signal); active(signal); sourceCache.set(blob, actual); }
      sameSource(actual, item.source); clips.push({ ...item, blob });
    }
    const decoded = new Map<string, GeneratedVideoAudioTrack>(); const audioTracks: GeneratedVideoAudioTrack[] = [];
    for (const { asset, ...item } of record.audioTracks) {
      let audio = decoded.get(asset.hash);
      if (!audio) {
        const blob = await readBlob(asset);
        audio = await decode(new File([blob], item.name, { type: asset.mime }), signal); active(signal); decoded.set(asset.hash, audio); refCache.set(audio.blob, asset);
      }
      if (Math.abs(audio.durationSec - item.durationSec) > 0.001 || item.sourceEndSec > audio.durationSec + 1e-9) throw corrupt();
      audioTracks.push({ ...audio, ...item, durationSec: audio.durationSec });
      // 다른 샘플레이트의 브라우저에서 해독한 PCM도 기존 입력 예산을 적용한다.
      snapshotGeneratedVideoProject({ clips: [], audioTracks, captions: [], includeAudio: false, includeSourceAudio: false });
    }
    return snapshotGeneratedVideoProject({ clips, audioTracks, outputSettings: record.outputSettings, captions: record.captions, includeAudio: record.includeAudio, includeSourceAudio: record.includeSourceAudio, ...(record.sourceAudioVolumes !== undefined ? { sourceAudioVolumes: record.sourceAudioVolumes } : {}) });
  }

  return {
    async load(scope, signal) {
      const key = generatedVideoProjectScopeKey(scope); active(signal);
      return withProjectLock(key, async () => {
        active(signal); const kv = await metadata(); active(signal);
        const raw = await kv.get(currentKey(key)); active(signal);
        if (raw === null) return null;
        const pointer = parsePointer(raw, key); const record = await readRecord(kv, key, pointer); active(signal);
        const value = await hydrate(record, await assets(), signal); active(signal);
        return { value, revision: record.revision, savedAtIso: record.savedAtIso };
      });
    },
    async save(scope, input, { expectedRevision, signal }) {
      const selectedScope = generatedVideoProjectScopeSchema.parse(scope); const key = generatedVideoProjectScopeKey(selectedScope);
      const value = snapshotGeneratedVideoProject(input); active(signal);
      return withProjectLock(key, async () => {
        active(signal); const kv = await metadata(); const rawBefore = await kv.get(currentKey(key)); active(signal);
        const before = rawBefore === null ? null : parsePointer(rawBefore, key);
        if ((before?.revision ?? null) !== expectedRevision) throw new GeneratedVideoProjectError("conflict", t("다른 탭에서 이 영상 프로젝트를 저장했어요. 저장본을 다시 읽은 뒤 현재 편집 저장 또는 복원을 선택해 주세요.", "Another tab saved this video project. Reload the saved state, then choose to save your edit or restore it."));
        const previous = before ? await readRecord(kv, key, before) : null;
        const cas = await assets(); active(signal);
        if (previous) for (const ref of media(previous).values()) await verifiedBytes(cas, ref, signal);
        const written = new Map<Blob, GeneratedVideoProjectAsset>();
        const putBlob = async (blob: Blob, mime: string): Promise<GeneratedVideoProjectAsset> => {
          active(signal); const staged = written.get(blob);
          if (staged) return { ...staged, mime };
          const known = refCache.get(blob);
          if (known) {
            const bytes = await cas.get(known.hash, { verify: true }); active(signal);
            if (bytes) {
              if (bytes.byteLength !== known.bytes) throw corrupt();
              const ref = { ...known, mime }; written.set(blob, ref); return ref;
            }
            // 실패한 저장의 미참조 파일은 CAS 정리로 사라질 수 있다. 보유 중인 원본으로 다시 쓴다.
            refCache.delete(blob);
          }
          const bytes = new Uint8Array(await blob.arrayBuffer()); active(signal);
          const result = await cas.put(bytes, { mime }); active(signal);
          const ref = generatedVideoProjectAssetSchema.parse({ ...result.ref, mime }); await verifiedBytes(cas, ref, signal);
          written.set(blob, ref); refCache.set(blob, ref); return ref;
        };
        const clips: StoredGeneratedVideoProject["clips"] = [];
        for (const { blob, ...item } of value.clips) {
          let actual = sourceCache.get(blob);
          if (!actual) { actual = await probe(blob, signal); active(signal); sourceCache.set(blob, actual); }
          sameSource(actual, item.source);
          clips.push({ ...item, asset: await putBlob(blob, item.source.mimeType) });
        }
        const audioTracks: StoredGeneratedVideoProject["audioTracks"] = [];
        for (const { blob, sampleRate: _rate, channels: _channels, ...item } of value.audioTracks) audioTracks.push({ ...item, asset: await putBlob(blob, blob.type || "application/octet-stream") });
        const revision = crypto.randomUUID(); const savedAtIso = new Date().toISOString();
        const record = parseStoredGeneratedVideoProject({ schemaVersion: 2, scope: selectedScope, revision, savedAtIso, clips, audioTracks, outputSettings: normalizeGeneratedVideoOutput(value.outputSettings),
          captions: value.captions, includeAudio: value.includeAudio, includeSourceAudio: value.includeSourceAudio,
          ...(value.sourceAudioVolumes !== undefined ? { sourceAudioVolumes: value.sourceAudioVolumes } : {}), });
        const serialized = JSON.stringify(record);
        if (serialized.length > GENERATED_VIDEO_PROJECT_LIMITS.maxMetadataChars) throw new GeneratedVideoProjectError("invalid", t("영상 편집 정보가 저장 한도를 넘어요.", "The video editing metadata exceed the storage limit."));
        const owner = `${NAMESPACE}:${key}`; const oldRefs = previous ? [...media(previous).keys()] : [];
        const retained = [...new Set([...media(record).keys(), ...oldRefs])];
        const pinned = [...new Set([...await cas.ownerRefs(owner), ...retained])]; active(signal);
        await cas.setOwnerRefs(owner, pinned);
        const confirmedPins = new Set<string>(await cas.ownerRefs(owner));
        if (pinned.some((hash) => !confirmedPins.has(hash))) throw new GeneratedVideoProjectError("write-unverified", t("원본 파일의 보관 참조를 확인하지 못했어요.", "The original media ownership could not be verified."));
        active(signal);
        if (await kv.get(revisionKey(key, revision)) !== null) throw new GeneratedVideoProjectError("conflict", t("저장 revision이 중복됐어요. 다시 시도해 주세요.", "The save revision collided. Please retry."));
        await writeVerified(kv, revisionKey(key, revision), serialized); active(signal);
        if (await kv.get(currentKey(key)) !== rawBefore) throw new GeneratedVideoProjectError("conflict", t("저장 중 다른 탭의 프로젝트 변경을 발견했어요. 다시 불러와 주세요.", "Another tab changed the project during saving. Reload it."));
        active(signal);
        const pointer: Pointer = { schemaVersion: 1, scope: selectedScope, revision, savedAtIso, ...(before ? { previousRevision: before.revision } : {}) };
        // 이 한 번의 SQLite 포인터 쓰기가 커밋 지점이다. 이전 불변 문서와 원본도 한 세대 보존한다.
        await writeVerified(kv, currentKey(key), JSON.stringify(pointer));
        let cleanupPending = false;
        try {
          await cas.setOwnerRefs(owner, retained);
          if (before?.previousRevision) await kv.delete(revisionKey(key, before.previousRevision));
        } catch { cleanupPending = true; } // 저장 영수증은 확정됐으며 정리 실패만 별도로 알린다.
        return { revision, savedAtIso, ...(cleanupPending ? { cleanupPending: true } : {}) };
      });
    },
    async discardImport(scope, expectedRevision) {
      const key = generatedVideoProjectScopeKey(scope);
      await withProjectLock(key, async () => {
        const kv = await metadata(); const raw = await kv.get(currentKey(key));
        if (raw === null) return;
        const pointer = parsePointer(raw, key);
        if (pointer.revision !== expectedRevision || pointer.previousRevision) throw new GeneratedVideoProjectError("conflict", t("복원 뒤 영상이 편집되어 임시 저장을 지우지 않았어요.", "The video was edited after restore, so its save was retained."));
        await readRecord(kv, key, pointer);
        const cas = await assets();
        if (await kv.get(currentKey(key)) !== raw) throw corrupt();
        await kv.delete(currentKey(key));
        if (await kv.get(currentKey(key)) !== null) throw new GeneratedVideoProjectError("write-unverified", t("임시 영상 저장 정리를 확인하지 못했어요.", "Temporary video cleanup could not be verified."));
        await cas.setOwnerRefs(`${NAMESPACE}:${key}`, []);
        if ((await cas.ownerRefs(`${NAMESPACE}:${key}`)).length) throw new GeneratedVideoProjectError("write-unverified", t("임시 원본 보관 참조 정리를 확인하지 못했어요.", "Temporary media ownership cleanup could not be verified."));
        await kv.delete(revisionKey(key, pointer.revision));
      });
    },
  };
}
export const generatedVideoProjectRepository = createGeneratedVideoProjectRepository();
