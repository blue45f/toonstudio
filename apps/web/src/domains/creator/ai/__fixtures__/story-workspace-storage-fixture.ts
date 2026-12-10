import { vi } from "vitest";
import type { StudioKeyValueListOptions } from "../../storage/studio-local-conditional-writes";
import { createStoryWorkspaceStorage, STORY_WORKSPACE_NAMESPACE } from "../story-workspace-storage";
import { storyWorkspaceStorageKey, type StoryWorkspaceDocument } from "../story-workspace-document";

export function storyTestKey(scope: string): string {
  const key = storyWorkspaceStorageKey(scope);
  if (!key) throw new Error("테스트 저장 범위가 없습니다.");
  return key;
}
export function createStoryStorageFixture() {
  const rows = new Map<string, string>();
  const id = (namespace: string, key: string) => JSON.stringify([namespace, key]);
  const read = (namespace: string, key: string) => rows.get(id(namespace, key)) ?? null;
  const write = (namespace: string, key: string, raw: string) => { rows.set(id(namespace, key), raw); };
  const database = {
    kvGet: vi.fn(async (namespace: string, key: string): Promise<string | null> => read(namespace, key)),
    kvCompareAndSet: vi.fn(async (namespace: string, key: string, expected: string | null, next: string | null) => {
      if (read(namespace, key) !== expected) return false;
      if (next === null) rows.delete(id(namespace, key)); else write(namespace, key, next);
      return true;
    }),
    kvList: vi.fn(async (namespace: string, options: StudioKeyValueListOptions = {}) => [...rows].flatMap(([identity, value]) => {
      const [storedNamespace, key]: unknown[] = JSON.parse(identity);
      return storedNamespace === namespace && typeof key === "string" && key.startsWith(options.prefix ?? "")
        && (!options.afterKey || key > options.afterKey) ? [{ key, value }] : [];
    }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0).slice(0, options.limit ?? 100)),
  };
  const readLegacy = vi.fn((key: string) => localStorage.getItem(key));
  const store = createStoryWorkspaceStorage({ openDatabase: async () => database, readLegacy });
  const seed = (scope: string, document: StoryWorkspaceDocument, revision = 1) => {
    const key = storyTestKey(scope);
    write(STORY_WORKSPACE_NAMESPACE, key, JSON.stringify({ schemaVersion: 1, key, storageRevision: revision,
      commitId: "c8d993c7-124e-49e3-bd4e-e50a8435200a", document }));
  };
  return { store, database, rows, readLegacy, read, write, seed };
}
