import { z } from "zod";

import {
  studioProjectRecordSchema,
  type StudioProjectRecord,
} from "./studio-project-graph-contract";

export const STUDIO_PROJECT_GRAPH_CACHE_SCHEMA = 1 as const;
export const STUDIO_PROJECT_GRAPH_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
export const STUDIO_PROJECT_GRAPH_CACHE_PREFIX =
  "toonstudio:project-graph-cache:v1:";
const MAX_CACHE_BYTES = 2 * 1_024 * 1_024;
const MAX_ALIAS_LENGTH = 512;

export interface StudioProjectGraphCacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const MAX_SESSION_ALIASES = 16;
let memoryScope: { actor: string | null; revision: number; storage: StudioProjectGraphCacheStorage } | null = null;

function removeUnattributedGraphMetadata(): void {
  try {
    if (typeof window === "undefined") return;
    const legacy = window.localStorage;
    for (let index = legacy.length - 1; index >= 0; index -= 1) {
      const key = legacy.key(index);
      if (key?.startsWith(STUDIO_PROJECT_GRAPH_CACHE_PREFIX)) legacy.removeItem(key);
    }
  } catch {
    // 저장소 차단은 현재 세션 메모리나 원고 보관에 영향을 주지 않는다.
  }
}

/** 서버 메타데이터는 획·원고 OPFS와 달리 현재 인증 세대에서만 재사용한다. */
export function studioProjectGraphSessionStorage(actor: string | null, revision: number): StudioProjectGraphCacheStorage | null {
  if (memoryScope && revision < memoryScope.revision) return null;
  if (!memoryScope || memoryScope.actor !== actor || memoryScope.revision !== revision) {
    removeUnattributedGraphMetadata();
    const values = new Map<string, string>();
    memoryScope = {
      actor, revision,
      storage: {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
          values.delete(key);
          while (values.size >= MAX_SESSION_ALIASES) {
            const first = values.keys().next().value;
            if (first === undefined) break;
            values.delete(first);
          }
          values.set(key, value);
        },
        removeItem: (key) => { values.delete(key); },
      },
    };
  }
  return actor ? memoryScope.storage : null;
}

const cacheEntrySchema = z
  .object({
    schema: z.literal(STUDIO_PROJECT_GRAPH_CACHE_SCHEMA),
    alias: z.string().trim().min(1).max(MAX_ALIAS_LENGTH),
    cachedAt: z.number().int().positive(),
    expiresAt: z.number().int().positive(),
    record: studioProjectRecordSchema,
  })
  .strict()
  .superRefine((entry, context) => {
    if (entry.expiresAt !== entry.cachedAt + STUDIO_PROJECT_GRAPH_CACHE_TTL_MS) {
      context.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "cache expiry must match the bounded retention window",
      });
    }
    if (entry.alias !== entry.record.id && entry.alias !== entry.record.workId) {
      context.addIssue({
        code: "custom",
        path: ["alias"],
        message: "cache alias must identify the project or linked work",
      });
    }
  });

export interface StudioProjectGraphCacheEntry {
  readonly record: StudioProjectRecord;
  readonly cachedAt: number;
}

function normalizedAlias(value: string): string | null {
  const alias = value.trim();
  return alias.length > 0 && alias.length <= MAX_ALIAS_LENGTH ? alias : null;
}

export function studioProjectGraphCacheKey(alias: string): string | null {
  const normalized = normalizedAlias(alias);
  return normalized
    ? `${STUDIO_PROJECT_GRAPH_CACHE_PREFIX}${encodeURIComponent(normalized)}`
    : null;
}

function bestEffortRemove(
  storage: StudioProjectGraphCacheStorage,
  key: string,
): void {
  try {
    storage.removeItem(key);
  } catch {
    // A corrupt metadata cache must not block the local document authority.
  }
}

export function readStudioProjectGraphCache(input: {
  readonly storage: StudioProjectGraphCacheStorage | null;
  readonly alias: string;
  readonly now?: number;
}): StudioProjectGraphCacheEntry | null {
  const key = studioProjectGraphCacheKey(input.alias);
  if (!input.storage || !key) return null;
  let raw: string | null;
  try {
    raw = input.storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw || raw.length > MAX_CACHE_BYTES) {
    if (raw) bestEffortRemove(input.storage, key);
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    bestEffortRemove(input.storage, key);
    return null;
  }
  const result = cacheEntrySchema.safeParse(parsed);
  if (!result.success) {
    bestEffortRemove(input.storage, key);
    return null;
  }
  const now = input.now ?? Date.now();
  if (result.data.expiresAt <= now) {
    // 만료된 스냅샷은 어느 별칭으로 읽어도 다시 표시하지 않고, 프로젝트·작업
    // 양쪽 키를 함께 지워 다른 별칭으로 되살아나지 않게 한다.
    clearStudioProjectGraphCache({
      storage: input.storage,
      projectId: result.data.record.id,
      workId: result.data.record.workId,
    });
    return null;
  }
  return Object.freeze({
    record: result.data.record,
    cachedAt: result.data.cachedAt,
  });
}

export function writeStudioProjectGraphCache(input: {
  readonly storage: StudioProjectGraphCacheStorage | null;
  readonly record: StudioProjectRecord;
  readonly now?: number;
}): boolean {
  if (!input.storage) return false;
  const record = studioProjectRecordSchema.parse(input.record);
  const cachedAt = input.now ?? Date.now();
  if (!Number.isSafeInteger(cachedAt) || cachedAt <= 0) return false;
  const aliases = [record.id, record.workId];
  const written: string[] = [];
  try {
    for (const alias of aliases) {
      const key = studioProjectGraphCacheKey(alias);
      if (!key) throw new TypeError("invalid project cache alias");
      const raw = JSON.stringify({
        schema: STUDIO_PROJECT_GRAPH_CACHE_SCHEMA,
        alias,
        cachedAt,
        expiresAt: cachedAt + STUDIO_PROJECT_GRAPH_CACHE_TTL_MS,
        record,
      });
      if (raw.length > MAX_CACHE_BYTES) return false;
      input.storage.setItem(key, raw);
      written.push(key);
    }
    return written.every((key) => input.storage?.getItem(key) !== null);
  } catch {
    for (const key of written) bestEffortRemove(input.storage, key);
    return false;
  }
}

export function clearStudioProjectGraphCache(input: {
  readonly storage: StudioProjectGraphCacheStorage | null;
  readonly projectId: string;
  readonly workId?: string;
}): void {
  if (!input.storage) return;
  for (const alias of [input.projectId, input.workId].filter(
    (value): value is string => typeof value === "string",
  )) {
    const key = studioProjectGraphCacheKey(alias);
    if (key) bestEffortRemove(input.storage, key);
  }
}
