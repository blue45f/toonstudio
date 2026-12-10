import { StudioAssetLibraryRepositoryError } from "../studio-asset-library-repository-error";
import { createStudioOpfsAssetStore } from "../studio-opfs-asset-store";

import type {
  StudioOpfsAssetStore,
  StudioOpfsAssetStoreOptions,
  StudioOpfsAssetStoreRunExclusive,
} from "../studio-opfs-asset-store";

/** 문서·보관함 잠금 안에서 얻는 짧은 색인 잠금이다. 상위 잠금 이름을 재사용하지 않는다. */
export const STUDIO_ASSET_CAS_INDEX_LOCK_NAME = "toonstudio-studio-assets:cas-index";

export interface StudioAssetCasLockManager {
  request<T>(
    name: string,
    options: { readonly mode: "exclusive" },
    callback: () => Promise<T>,
  ): Promise<T>;
}

type StudioProductAssetCasOptions = Pick<StudioOpfsAssetStoreOptions, "fs" | "estimator"> & {
  /** undefined는 실제 브라우저 잠금, null은 잠금 미지원 환경을 뜻한다. */
  readonly lockManager?: StudioAssetCasLockManager | null;
};

function browserLockManager(): StudioAssetCasLockManager | null {
  try {
    const manager = typeof navigator === "undefined" ? null : navigator.locks;
    return manager && typeof manager.request === "function" ? manager : null;
  } catch {
    return null;
  }
}

function mutationLock(manager: StudioAssetCasLockManager | null): StudioOpfsAssetStoreRunExclusive {
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (!manager) throw new StudioAssetLibraryRepositoryError("unavailable", "webLocksUnavailable");
    let entered = false;
    try {
      return await manager.request(STUDIO_ASSET_CAS_INDEX_LOCK_NAME, { mode: "exclusive" }, async () => {
        entered = true;
        return await task();
      });
    } catch (cause) {
      // 바이트 쓰기·검증·정리 오류는 보존한다. 진입 전 실패만 잠금 불가로 분류한다.
      if (entered) throw cause;
      throw new StudioAssetLibraryRepositoryError("unavailable", "webLocksUnavailable", undefined, { cause });
    }
  };
}

/** 공유 CAS의 탭 간 색인 갱신을 직렬화한다. 문서 revision·metadata 발행 잠금은 호출자가 소유한다. */
export function createStudioProductAssetCasStore(options: StudioProductAssetCasOptions): StudioOpfsAssetStore {
  const manager = options.lockManager === undefined ? browserLockManager() : options.lockManager;
  return createStudioOpfsAssetStore({
    fs: options.fs,
    estimator: options.estimator ?? null,
    freshReads: true,
    validateNewOwnerRefs: true,
    // 잠금이 없어도 기존 바이트는 읽을 수 있지만 어떤 mutation도 무잠금으로 실행하지 않는다.
    mutationRunExclusive: mutationLock(manager),
  });
}
