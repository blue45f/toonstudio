import { vi } from "vitest";

import { createStudioOpfsAssetStore } from "../../apps/web/src/domains/creator/studio-opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../apps/web/src/domains/creator/studio-opfs-filesystem";

export function createLayeredStagePersistenceHarness() {
  const values = new Map<string, string>();
  const key = (namespace: string, scope: string) => JSON.stringify([namespace, scope]);
  const database = {
    kvGet: vi.fn(async (namespace: string, scope: string) => values.get(key(namespace, scope)) ?? null),
    kvSet: vi.fn(async (namespace: string, scope: string, value: string) => { values.set(key(namespace, scope), value); }),
    kvDelete: vi.fn(async (namespace: string, scope: string) => { values.delete(key(namespace, scope)); }),
  };
  const fs = createStudioOpfsMemoryFileSystem();
  const assets = createStudioOpfsAssetStore({ fs });
  const tails = new Map<string, Promise<void>>();
  const locks = {
    request<T>(name: string, optionsOrRun: { readonly mode: "exclusive" } | (() => Promise<T>), callback?: () => Promise<T>): Promise<T> {
      const run = typeof optionsOrRun === "function" ? optionsOrRun : callback;
      if (!run) throw new Error("missing lock callback");
      const next = (tails.get(name) ?? Promise.resolve()).then(run);
      tails.set(name, next.then(() => undefined, () => undefined));
      return next;
    },
  };
  return { values, key, database, assets, fs, locks };
}

export let layeredStagePersistence = createLayeredStagePersistenceHarness();
let previousLocks: PropertyDescriptor | undefined;
export function resetLayeredStagePersistence() {
  layeredStagePersistence = createLayeredStagePersistenceHarness();
  previousLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
  Object.defineProperty(navigator, "locks", { configurable: true, value: layeredStagePersistence.locks });
}
export function restoreLayeredStagePersistenceLocks() {
  if (previousLocks) Object.defineProperty(navigator, "locks", previousLocks);
  else Reflect.deleteProperty(navigator, "locks");
}
export async function acquireLayeredStageTestDatabase() { return layeredStagePersistence.database; }
export async function acquireLayeredStageTestAssets() { return layeredStagePersistence.assets; }
