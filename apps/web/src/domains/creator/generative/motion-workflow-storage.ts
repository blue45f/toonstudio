import { z } from "zod";
import type { StudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import {
  MOTION_WORKFLOW_LIMITS, importMotionWorkflow, serializeMotionWorkflow,
  type MotionWorkflowDocument,
} from "./motion-workflow";

const NAMESPACE = "studio-motion-workflow";
const RECORD_BYTES = MOTION_WORKFLOW_LIMITS.documentBytes + 2048;
const identity = z.string().min(1).max(200).refine((value) => value.trim().length > 0 && !value.includes("\u0000") && !/[\r\n]/u.test(value));
const scopeSchema = z.object({ ownerId: identity, projectId: identity }).strict();
const recordSchema = z.object({
  version: z.literal(1), scope: scopeSchema, revision: z.string().uuid(),
  savedAt: z.string().datetime(), value: z.unknown(),
}).strict();

export interface MotionWorkflowScope { readonly ownerId: string; readonly projectId: string }
export interface MotionWorkflowReceipt { readonly revision: string; readonly savedAt: string }
export interface MotionWorkflowSaved extends MotionWorkflowReceipt { readonly value: MotionWorkflowDocument }
export interface MotionWorkflowRepository {
  load(scope: MotionWorkflowScope, signal?: AbortSignal): Promise<MotionWorkflowSaved | null>;
  save(scope: MotionWorkflowScope, value: unknown, expectedRevision: string | null, signal?: AbortSignal): Promise<MotionWorkflowReceipt>;
}
type Database = Pick<StudioAtomicKeyValueDatabase, "kvGet" | "kvCompareAndSet">;
interface Dependencies {
  readonly database?: () => Promise<Database>;
  readonly exclusive?: <T>(key: string, task: () => Promise<T>, signal?: AbortSignal) => Promise<T>;
}
export class MotionWorkflowStorageError extends Error {
  constructor(readonly code: "scope" | "corrupt" | "conflict" | "unsupported" | "unverified", message: string) {
    super(message); this.name = "MotionWorkflowStorageError";
  }
}

function validatedScope(input: MotionWorkflowScope): MotionWorkflowScope {
  const result = scopeSchema.safeParse(input);
  if (!result.success) throw new MotionWorkflowStorageError("scope", "제작 흐름을 보관할 계정과 작품을 확인해 주세요.");
  return result.data;
}
function scopeKey(scope: MotionWorkflowScope): string { return JSON.stringify([scope.ownerId, scope.projectId]); }
function corrupt(): never {
  throw new MotionWorkflowStorageError("corrupt", "저장된 제작 흐름을 검증하지 못했어요. 원본은 보존했으며 새 초안으로 덮어쓰지 않습니다.");
}
function readRecord(raw: string | null, scope: MotionWorkflowScope): MotionWorkflowSaved | null {
  if (raw === null) return null;
  if (raw.length > RECORD_BYTES || new TextEncoder().encode(raw).byteLength > RECORD_BYTES) return corrupt();
  try {
    const record = recordSchema.parse(JSON.parse(raw));
    if (scopeKey(record.scope) !== scopeKey(scope)) return corrupt();
    const value = importMotionWorkflow(serializeMotionWorkflow(record.value));
    return { value, revision: record.revision, savedAt: record.savedAt };
  } catch { return corrupt(); }
}
function conflict(): never {
  throw new MotionWorkflowStorageError("conflict", "다른 화면에서 제작 흐름을 바꿨어요. 현재 초안을 JSON으로 보관한 뒤 저장본을 다시 불러와 주세요.");
}

/** 그래프와 revision을 한 SQLite 행에서 원자적으로 교체한다. 이전 browser KV에는 쓰지 않는다. */
export function createMotionWorkflowRepository(deps: Dependencies = {}): MotionWorkflowRepository {
  const database = deps.database ?? (async () => {
    const runtime = await import("../workspace/local-database-runtime");
    await runtime.resetFailedStudioLocalDatabaseOwnership();
    const { requireStudioAtomicKeyValueDatabase } = await import("../storage/studio-local-conditional-writes");
    return requireStudioAtomicKeyValueDatabase(await runtime.acquireStudioLocalDatabase());
  });
  const exclusive = deps.exclusive ?? (<T>(key: string, task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (typeof navigator === "undefined" || !navigator.locks) {
      throw new MotionWorkflowStorageError("unsupported", "이 브라우저에서 안전한 동시 저장을 사용할 수 없어요. 흐름을 JSON으로 내보내 주세요.");
    }
    return navigator.locks.request(key, signal ? { mode: "exclusive", signal } : { mode: "exclusive" }, task);
  });
  return {
    async load(input, signal) {
      const scope = validatedScope(input); signal?.throwIfAborted();
      const db = await database(); signal?.throwIfAborted();
      const raw = await db.kvGet(NAMESPACE, scopeKey(scope)); signal?.throwIfAborted();
      return readRecord(raw, scope);
    },
    async save(input, value, expectedRevision, signal) {
      const scope = validatedScope(input);
      const snapshot = importMotionWorkflow(serializeMotionWorkflow(value));
      if (!z.string().uuid().nullable().safeParse(expectedRevision).success) conflict();
      signal?.throwIfAborted();
      const key = scopeKey(scope);
      return exclusive(NAMESPACE + ":" + key, async () => {
        signal?.throwIfAborted();
        const db = await database(); signal?.throwIfAborted();
        const before = await db.kvGet(NAMESPACE, key); signal?.throwIfAborted();
        const previous = readRecord(before, scope);
        if ((previous?.revision ?? null) !== expectedRevision) conflict();
        const receipt = { revision: crypto.randomUUID(), savedAt: new Date().toISOString() };
        const next = JSON.stringify({ version: 1, scope, ...receipt, value: snapshot });
        if (new TextEncoder().encode(next).byteLength > RECORD_BYTES) return corrupt();
        signal?.throwIfAborted();
        // 원문 CAS가 커밋 지점이다. 응답을 잃으면 읽기로 확인하고, 커밋 뒤 취소는 저장 실패로 바꾸지 않는다.
        try { if (!await db.kvCompareAndSet(NAMESPACE, key, before, next)) conflict(); }
        catch (cause) { if (await db.kvGet(NAMESPACE, key) !== next) throw cause; }
        if (await db.kvGet(NAMESPACE, key) !== next) {
          throw new MotionWorkflowStorageError("unverified", "제작 흐름의 저장 결과를 확인하지 못했어요. 초안을 보관하고 저장본을 다시 읽어 주세요.");
        }
        return receipt;
      }, signal);
    },
  };
}

export const motionWorkflowRepository = createMotionWorkflowRepository();
