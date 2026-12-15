import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";

export const LAYERED_WORKBENCH_NAMESPACE = "studio-layered-workbench-v12";
export const LAYERED_RECIPE_NAMESPACE = "studio-layered-recipes-v12";

export interface LayeredStageStorageGuard {
  readonly assertCurrent?: () => void;
}

export function captureLayeredStageStorageGuard(extra?: () => void): Required<LayeredStageStorageGuard> {
  const auth = captureStudioComicAuthScope();
  return { assertCurrent() {
    if (!studioComicAuthScopeIsCurrent(auth)) throw new Error("계정 또는 인증 상태가 바뀌어 원고 저장을 중단했어요.");
    extra?.();
  } };
}

export class WorkbenchStorageConflictError extends Error {
  constructor() {
    super("다른 탭에서 원고가 바뀌어 자동 저장을 멈췄어요. 이 원고를 PSD로 보관한 뒤 새로고침해 주세요.");
    this.name = "WorkbenchStorageConflictError";
  }
}

export async function acquireLayeredStageDatabase(): Promise<StudioAtomicKeyValueDatabase> {
  const [{ acquireStudioLocalDatabase }, { requireStudioAtomicKeyValueDatabase }] = await Promise.all([
    import("../workspace/local-database-runtime"),
    import("../storage/studio-local-conditional-writes"),
  ]);
  try { return requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase()); }
  catch (cause) { throw new Error("원고 자동 저장소를 열지 못했어요. 현재 작업을 PSD로 보관해 주세요.", { cause }); }
}

export async function acquireLayeredStageAssets(): Promise<StudioOpfsAssetStore> {
  const { acquireProductStudioAssetCasStore } = await import("../assets/asset-library-sqlite-opfs-repository");
  return acquireProductStudioAssetCasStore();
}

/** OPFS 참조의 읽기·변경도 문서별로 직렬화한다. SQLite revision 비교는 별도 원자 CAS가 맡는다. */
export function withLayeredStageStorageLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator === "undefined" || !navigator.locks) {
    return Promise.reject(new Error("원고 자동 저장 잠금을 사용할 수 없어요. PSD로 원고를 보관해 주세요."));
  }
  const locks = navigator.locks;
  // 전체 스냅샷 writer와 같은 잠금을 먼저 잡는다. 구형 탭의 원문·참조 정리와 이관이 겹치지 않는다.
  return locks.request(`studio-layered-artwork:${key}`, () =>
    locks.request(`toonstudio:layered-stage:${key}`, work));
}
