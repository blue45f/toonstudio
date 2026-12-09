import { vi } from "vitest";
import { createScenarioNodeStorage, type ScenarioNodeStoragePorts } from "../scenario-node-storage";

export const scenarioRowKey = (namespace: string, key: string): string => JSON.stringify([namespace, key]);
export const scenarioDocumentKey = (actorId: string, projectId: string): string => JSON.stringify([actorId, projectId]);
export function createScenarioStorageFixture() {
  const rows = new Map<string, string>();
  const database = {
    kvGet: vi.fn(async (namespace: string, key: string): Promise<string | null> =>
      rows.get(scenarioRowKey(namespace, key)) ?? null),
    kvSet: vi.fn(async (namespace: string, key: string, value: string): Promise<void> => {
      rows.set(scenarioRowKey(namespace, key), value);
    }),
  };
  const tails = new Map<string, Promise<void>>();
  const ports: ScenarioNodeStoragePorts = {
    database: async () => database,
    runExclusive: <T>(actorId: string, task: () => Promise<T>): Promise<T> => {
      const next = (tails.get(actorId) ?? Promise.resolve()).then(task, task);
      tails.set(actorId, next.then(() => undefined, () => undefined));
      return next;
    },
    retry: vi.fn(async () => undefined),
  };
  return { rows, database, ports, storage: createScenarioNodeStorage(ports) };
}
