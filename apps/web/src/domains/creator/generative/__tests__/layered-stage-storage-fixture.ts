import { beforeEach, vi } from "vitest";

import { deviceRead, deviceCompareAndSet, scenarioTestDatabase } from "../../motion-webtoon/__tests__/scenario-device-database";
import { createStudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import { useApp } from "@/shared/lib/store";

let fs = createStudioOpfsMemoryFileSystem();
let assets = createStudioOpfsAssetStore({ fs });
let locks = new Map<string, Promise<unknown>>();

vi.mock("../layered-stage-storage-authority", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../layered-stage-storage-authority")>();
  return {
    ...actual,
    acquireLayeredStageDatabase: async () => ({ kvGet: deviceRead, kvCompareAndSet: deviceCompareAndSet }),
    acquireLayeredStageAssets: async () => assets,
    withLayeredStageStorageLock: <T>(key: string, work: () => Promise<T>): Promise<T> => {
      const next = (locks.get(key) ?? Promise.resolve()).catch(() => undefined).then(work);
      locks.set(key, next.catch(() => undefined));
      return next;
    },
  };
});

export { deviceRead, deviceCompareAndSet, scenarioTestDatabase as layeredTestDatabase } from "../../motion-webtoon/__tests__/scenario-device-database";
export const layeredTestAssets = () => assets;
export const layeredTestFiles = () => fs;

/** UI의 기존 resetAllMocks 뒤에도 실제 SQLite/CAS 포트의 구현을 복원한다. */
export function resetLayeredStageTestStorageMocks(): void {
  deviceRead.mockReset().mockImplementation((namespace, key) => scenarioTestDatabase().kvGet(namespace, key));
  deviceCompareAndSet.mockReset().mockImplementation((namespace, key, expected, next) => scenarioTestDatabase().kvCompareAndSet(namespace, key, expected, next));
}

beforeEach(() => {
  fs = createStudioOpfsMemoryFileSystem();
  assets = createStudioOpfsAssetStore({ fs });
  locks = new Map();
  useApp.setState({ userId: null, authGeneration: 0, sessionToken: null });
  resetLayeredStageTestStorageMocks();
});
