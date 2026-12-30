import { StudioBg3dLibraryPayloadError } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import type {
  StudioBg3dLibrariesAuthority,
  StudioBg3dLibraryBlobReceipt,
  StudioBg3dLibraryReadSnapshotContext,
} from "./studio-bg3d-libraries-sqlite-opfs-authority";

interface ThumbnailManifest {
  readonly thumbnails: readonly {
    readonly id: string;
    readonly ref: StudioBg3dLibraryBlobReceipt;
  }[];
}

const MAX_PARALLEL_READS = 4;

/** 여러 모델이 같은 썸네일을 쓸 수 있다. 파일을 검증하고 변환한 결과는 이번 조회에서만 공유한다. */
export async function loadStudioBg3dLibraryThumbnails<T extends ThumbnailManifest>(
  authority: StudioBg3dLibrariesAuthority,
  parse: (raw: string | null) => T,
  toUrl: (mime: string, bytes: Uint8Array) => string,
) {
  async function read({ currentRaw, getBlob }: StudioBg3dLibraryReadSnapshotContext) {
    const manifest = parse(currentRaw);
    const thumbnails = new Map<string, string>();
    const byReceipt = new Map<string, Promise<string>>();
    for (let offset = 0; offset < manifest.thumbnails.length; offset += MAX_PARALLEL_READS) {
      const page = manifest.thumbnails.slice(offset, offset + MAX_PARALLEL_READS);
      // 한 파일이 손상돼도 같은 묶음의 나머지 읽기가 완료된 뒤 잠금을 푼다.
      const results = await Promise.allSettled(page.map(async ({ id, ref }) => {
        const key = JSON.stringify([ref.hash, ref.bytes, ref.mime]);
        let pending = byReceipt.get(key);
        if (!pending) {
          pending = getBlob(ref).then(bytes => toUrl(ref.mime, bytes));
          byReceipt.set(key, pending);
        }
        try {
          thumbnails.set(id, await pending);
        } catch (error) {
          // 재생성 가능한 미리보기 한 장이 없어도 원본 모델과 나머지 목록은 사용할 수 있다.
          if (!(error instanceof StudioBg3dLibraryPayloadError)) throw error;
        }
      }));
      for (const result of results) {
        if (result.status === "rejected") throw result.reason;
      }
    }
    return { manifest, thumbnails };
  }
  if (authority.withReadSnapshot && authority.hasReadLock !== false) return authority.withReadSnapshot("models", read);
  return read({
    currentRaw: await authority.readManifest("models"),
    getBlob: receipt => authority.readBlob(receipt),
  });
}
