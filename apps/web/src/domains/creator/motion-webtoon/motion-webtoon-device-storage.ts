import { z } from "zod";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import type { MotionEpisode } from "./motion-webtoon-model";
import { decodeMotionRasterDataUrl, encodeMotionRasterDataUrl, MOTION_IMAGE_MAX_BYTES, motionEpisodeSchema, parseMotionEpisode, validateMotionRasterBytes } from "./motion-episode-validation";

const NAMESPACE = "studio-motion-episodes";
const MAX_EPISODE_MEDIA_BYTES = 128 * 1024 * 1024;
const MAX_METADATA_CHARS = 8 * 1024 * 1024;
const refSchema = z.object({ hash: z.string().regex(/^sha256:[a-f0-9]{64}$/u), bytes: z.number().int().min(4).max(MOTION_IMAGE_MAX_BYTES), mime: z.enum(["image/png", "image/jpeg", "image/webp"]) });
const recordSchema = z.object({ schemaVersion: z.literal(1), episode: motionEpisodeSchema, images: z.record(z.string(), refSchema), savedAtIso: z.string().datetime() });
const pending = new Map<string, Promise<void>>();

function withEpisodeLock<T>(id: string, task: () => Promise<T>): Promise<T> {
  const key = `${NAMESPACE}:${id}`;
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request(key, task);
  const next = (pending.get(key) ?? Promise.resolve()).then(task, task);
  const settled = next.then(() => undefined, () => undefined);
  pending.set(key, settled);
  void settled.then(() => { if (pending.get(key) === settled) pending.delete(key); });
  return next;
}
function episodeKey(id: string): string {
  return `episode:${encodeURIComponent(z.string().trim().min(1).max(240).parse(id))}`;
}

/** 회차 본문은 SQLite, 생성 이미지 원본은 기존 CAS에 저장한다. 쓰기 영수증과 바이트 검증 뒤에만 성공한다. */
export function createMotionEpisodeDeviceRepository(options: {
  readonly acquireMetadata?: () => Promise<StudioAsyncKeyValueStore>;
  readonly acquireAssets?: () => Promise<StudioOpfsAssetStore>;
  readonly fetchBlob?: (url: string) => Promise<Blob>;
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
  const fetchBlob = options.fetchBlob ?? (async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("컷 이미지 원본을 읽지 못했습니다.");
    return response.blob();
  });
  return {
    async save(input: MotionEpisode): Promise<void> {
      // 대기열 앞의 쓰기를 기다리는 동안 호출자가 원본 객체를 바꿔도 저장 스냅샷은 변하지 않는다.
      const episode = parseMotionEpisode(input);
      const key = episodeKey(episode.id);
      return withEpisodeLock(episode.id, async () => {
        const kv = await metadata();
        const images: Record<string, z.infer<typeof refSchema>> = Object.create(null);
        const cuts = [];
        let mediaBytes = 0;
        let cas: StudioOpfsAssetStore | null = null;
        for (const cut of episode.cuts) {
          let raster: { bytes: Uint8Array; mime: string } | null = null;
          if (/^data:image\/(?:png|jpeg|webp);base64,/u.test(cut.imageUrl)) raster = decodeMotionRasterDataUrl(cut.imageUrl);
          else if (cut.imageUrl.startsWith("blob:")) {
            const blob = await fetchBlob(cut.imageUrl);
            if (blob.size > MOTION_IMAGE_MAX_BYTES) throw new Error("컷 이미지가 저장 한도를 넘습니다.");
            raster = { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type };
            validateMotionRasterBytes(raster.bytes, raster.mime);
          }
          if (raster) {
            mediaBytes += raster.bytes.byteLength;
            if (mediaBytes > MAX_EPISODE_MEDIA_BYTES) throw new Error("회차 이미지 합계가 저장 한도를 넘습니다.");
            cas ??= await assets();
            const result = await cas.put(raster.bytes, { mime: raster.mime });
            const verified = await cas.get(result.ref.hash, { verify: true });
            if (!verified || verified.byteLength !== raster.bytes.byteLength) throw new Error("컷 이미지 저장을 확인하지 못했습니다.");
            images[cut.id] = refSchema.parse(result.ref);
            cuts.push({ ...cut, imageUrl: "" });
          } else cuts.push(cut);
        }
        const serialized = JSON.stringify(recordSchema.parse({ schemaVersion: 1, episode: { ...episode, cuts }, images, savedAtIso: new Date().toISOString() }));
        if (serialized.length > MAX_METADATA_CHARS) throw new Error("회차 본문이 저장 한도를 넘습니다.");
        const owner = `${NAMESPACE}:${key}`;
        const hashes = Object.values(images).map((ref) => ref.hash);
        // 원고 커밋 전에는 이전 이미지의 소유 참조도 유지한다.
        if (cas) await cas.setOwnerRefs(owner, [...new Set([...await cas.ownerRefs(owner), ...hashes])]);
        try { await kv.set(key, serialized); } catch (cause) { if (await kv.get(key) !== serialized) throw cause; }
        if (await kv.get(key) !== serialized) throw new Error("회차 저장을 확인하지 못했습니다.");
        if (cas) await cas.setOwnerRefs(owner, hashes);
      });
    },
    async load(id: string): Promise<MotionEpisode | null> {
      const raw = await (await metadata()).get(episodeKey(id));
      if (raw === null) return null;
      if (raw.length > MAX_METADATA_CHARS) throw new Error("회차 본문이 저장 한도를 넘습니다.");
      const record = recordSchema.parse(JSON.parse(raw));
      if (record.episode.id !== id) throw new Error("회차 식별자가 맞지 않습니다.");
      if (Object.keys(record.images).some((cutId) => !record.episode.cuts.some((cut) => cut.id === cutId))) throw new Error("컷 이미지 참조가 맞지 않습니다.");
      let totalBytes = 0;
      let cas: StudioOpfsAssetStore | null = null;
      const cuts = [];
      for (const cut of record.episode.cuts) {
        const ref = record.images[cut.id];
        if (!ref) { cuts.push(cut); continue; }
        totalBytes += ref.bytes;
        if (totalBytes > MAX_EPISODE_MEDIA_BYTES) throw new Error("회차 이미지 합계가 저장 한도를 넘습니다.");
        cas ??= await assets();
        const bytes = await cas.get(ref.hash, { verify: true });
        if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("저장한 컷 이미지가 없거나 손상됐습니다.");
        cuts.push({ ...cut, imageUrl: encodeMotionRasterDataUrl(bytes, ref.mime) });
      }
      return parseMotionEpisode({ ...record.episode, cuts });
    },
  };
}
export const motionEpisodeDeviceRepository = createMotionEpisodeDeviceRepository();
