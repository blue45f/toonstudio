import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { isMotionCloudVoice, type MotionCloudVoice, type MotionCloudVoiceSettings } from "./motion-dialogue-cloud-model";
import { decodeMotionDialogueWave, MAX_MOTION_DIALOGUE_WAVE_BYTES, type MotionDialoguePcm } from "./motion-dialogue-wave";

const NAMESPACE = "studio-motion-dialogue-audio";
const identity = z.string().trim().min(1).max(240);
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const settingsSchema = z.record(z.string().max(240), z.custom<MotionCloudVoice>(isMotionCloudVoice)).refine((value) => Object.keys(value).length <= 200);
const scopeSchema = z.object({ ownerId: identity, episodeId: identity });
const preferencesSchema = scopeSchema.extend({ schemaVersion: z.literal(1), voices: settingsSchema });
const storedSchema = scopeSchema.extend({ schemaVersion: z.literal(1), fingerprint: hash,
  generatedClipCount: z.number().int().min(1).max(48), overrunClipIds: z.array(z.string().max(500)).max(48),
  createdAtIso: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  ref: z.object({ hash, bytes: z.number().int().min(46).max(MAX_MOTION_DIALOGUE_WAVE_BYTES), mime: z.literal("audio/wav") }),
});
export interface MotionDialogueScope { readonly ownerId: string; readonly episodeId: string }
export interface MotionStoredDialogue {
  readonly fingerprint: string;
  readonly blob: Blob;
  readonly pcm: MotionDialoguePcm;
  readonly generatedClipCount: number;
  readonly overrunClipIds: readonly string[];
}
export type MotionDialogueWaveResult = Omit<MotionStoredDialogue, "pcm">;
const pending = new Map<string, Promise<void>>();

/** 동일 계정·입력의 탭 간 중복 합성과 기기 쓰기를 직렬화한다. */
export function withMotionDialogueLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const name = `${NAMESPACE}:${key}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(name, task);
  const next = (pending.get(name) ?? Promise.resolve()).then(task, task);
  const settled = next.then(() => undefined, () => undefined);
  pending.set(name, settled);
  void settled.then(() => { if (pending.get(name) === settled) pending.delete(name); });
  return next;
}
function scopeKey(scope: MotionDialogueScope): string {
  scopeSchema.parse(scope);
  return `${encodeURIComponent(scope.ownerId)}:${encodeURIComponent(scope.episodeId)}`;
}
async function writeVerified(store: StudioAsyncKeyValueStore, key: string, value: string) {
  try { await store.set(key, value); } catch (cause) { if (await store.get(key) !== value) throw cause; }
  if (await store.get(key) !== value) throw new Error("Dialogue metadata write was not verified");
}

export function createMotionDialogueDeviceRepository(options: {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
} = {}) {
  const metadata = options.acquireMetadata ?? (async () => {
    const { acquireStudioLocalDatabase, resetFailedStudioLocalDatabaseOwnership } = await import("../workspace/local-database-runtime");
    await resetFailedStudioLocalDatabaseOwnership();
    return (await acquireStudioLocalDatabase()).asAsyncKeyValueStore(NAMESPACE);
  });
  const assets = options.acquireAssets ?? (async () => {
    const { acquireProductStudioAssetCasStore } = await import("../assets/asset-library-sqlite-opfs-repository");
    return acquireProductStudioAssetCasStore();
  });
  return {
    async loadSettings(scope: MotionDialogueScope): Promise<MotionCloudVoiceSettings> {
      const raw = await (await metadata()).get(`settings:${scopeKey(scope)}`);
      if (raw === null) return {};
      if (raw.length > 64_000) throw new Error("Invalid dialogue settings size");
      const record = preferencesSchema.parse(JSON.parse(raw));
      if (record.ownerId !== scope.ownerId || record.episodeId !== scope.episodeId) throw new Error("Dialogue settings scope mismatch");
      return record.voices;
    },
    async saveSettings(scope: MotionDialogueScope, voices: MotionCloudVoiceSettings): Promise<void> {
      const key = `settings:${scopeKey(scope)}`;
      const serialized = JSON.stringify(preferencesSchema.parse({ schemaVersion: 1, ...scope, voices }));
      await withMotionDialogueLock(key, async () => writeVerified(await metadata(), key, serialized));
    },
    async load(scope: MotionDialogueScope, fingerprint: string): Promise<MotionStoredDialogue | null> {
      hash.parse(fingerprint);
      const raw = await (await metadata()).get(`render:${scopeKey(scope)}:${fingerprint}`);
      if (raw === null) return null;
      if (raw.length > 64_000) throw new Error("Invalid dialogue metadata size");
      const record = storedSchema.parse(JSON.parse(raw));
      if (record.ownerId !== scope.ownerId || record.episodeId !== scope.episodeId || record.fingerprint !== fingerprint) throw new Error("Dialogue audio scope mismatch");
      const bytes = await (await assets()).get(record.ref.hash, { verify: true });
      if (!bytes || bytes.byteLength !== record.ref.bytes) throw new Error("Saved dialogue audio is missing or corrupt");
      return { fingerprint, blob: new Blob([bytes.slice().buffer], { type: "audio/wav" }), pcm: decodeMotionDialogueWave(bytes),
        generatedClipCount: record.generatedClipCount, overrunClipIds: record.overrunClipIds };
    },
    async save(scope: MotionDialogueScope, result: MotionDialogueWaveResult): Promise<void> {
      hash.parse(result.fingerprint);
      const key = `render:${scopeKey(scope)}:${result.fingerprint}`;
      if (result.blob.size > MAX_MOTION_DIALOGUE_WAVE_BYTES) throw new Error("Dialogue audio exceeds the storage limit");
      const bytes = new Uint8Array(await result.blob.arrayBuffer());
      decodeMotionDialogueWave(bytes);
      await withMotionDialogueLock(key, async () => {
        const [kv, cas] = await Promise.all([metadata(), assets()]);
        const stored = await cas.put(bytes, { mime: "audio/wav" });
        const verified = await cas.get(stored.ref.hash, { verify: true });
        if (!verified || verified.byteLength !== bytes.byteLength) throw new Error("Dialogue audio write was not verified");
        const serialized = JSON.stringify(storedSchema.parse({ schemaVersion: 1, ...scope, fingerprint: result.fingerprint,
          generatedClipCount: result.generatedClipCount, overrunClipIds: result.overrunClipIds, createdAtIso: new Date().toISOString(), ref: stored.ref }));
        const owner = `${NAMESPACE}:${key}`;
        const before = await cas.ownerRefs(owner);
        await cas.setOwnerRefs(owner, [...new Set([...before, stored.ref.hash])]);
        await writeVerified(kv, key, serialized);
        await cas.setOwnerRefs(owner, [stored.ref.hash]);
      });
    },
  };
}
export const motionDialogueDeviceRepository = createMotionDialogueDeviceRepository();
