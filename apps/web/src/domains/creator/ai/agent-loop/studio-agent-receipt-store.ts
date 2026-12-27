import { z } from "zod";

import { sha256HexPortable } from "@toonstudio/contracts/sha256-portable";

import { AGENT_TOOL_NAMES, type StudioAgentToolName, type StudioAgentToolRiskClass } from "./studio-agent-tool-registry";

export const STUDIO_AGENT_RECEIPT_NAMESPACE = "studio-agent-receipts";
const MAX_STORED_RECEIPTS = 100;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/u;
const SAFE_CODE_PATTERN = /^[A-Za-z0-9._-]{1,80}$/u;
const SECRET_LIKE_PREFIX = /^(?:sk-|AIza|ghp_|gho_|xoxb-|Bearer\b)/iu;

export const STUDIO_AGENT_RECEIPT_STATUSES = [
  "planned",
  "dry-run",
  "executed",
  "verified",
  "skipped",
  "aborted",
  "blocked",
  "conflict",
  "failed",
] as const;

export type StudioAgentReceiptStatus = (typeof STUDIO_AGENT_RECEIPT_STATUSES)[number];

/** 비밀키·원본 토큰·원문 본문을 제외하고 실행 감사 메타데이터만 엄격히 보관한다. */
export const StudioAgentReceiptSchema = z
  .object({
    schemaVersion: z.literal(1),
    operationId: z
      .string()
      .regex(OPERATION_ID_PATTERN)
      .refine((value) => !SECRET_LIKE_PREFIX.test(value), "식별자에 비밀값 형식을 넣을 수 없어요."),
    planId: z.string().min(1).max(128).refine((value) => !SECRET_LIKE_PREFIX.test(value)),
    toolName: z.enum(AGENT_TOOL_NAMES),
    riskClass: z.enum(["read-only", "local-mutation", "remote-billable"]),
    status: z.enum(STUDIO_AGENT_RECEIPT_STATUSES),
    consentGrantedAt: z.string().datetime({ offset: true }).nullable(),
    maxCredits: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    chargedCredits: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
    expectedRevision: z.number().int().nonnegative().max(2_147_483_647).nullable(),
    verifiedRevision: z.number().int().nonnegative().max(2_147_483_647).nullable(),
    outputDigest: z.string().regex(/^[0-9a-f]{64}$/u).nullable(),
    errorCode: z.string().regex(SAFE_CODE_PATTERN).nullable(),
    recordedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type StudioAgentReceipt = z.infer<typeof StudioAgentReceiptSchema>;

export interface StudioAgentReceiptInput {
  readonly operationId: string;
  readonly planId: string;
  readonly toolName: StudioAgentToolName;
  readonly riskClass: StudioAgentToolRiskClass;
  readonly status: StudioAgentReceiptStatus;
  readonly consentGrantedAt?: string | null;
  readonly maxCredits?: number;
  readonly chargedCredits?: number | null;
  readonly expectedRevision?: number | null;
  readonly verifiedRevision?: number | null;
  readonly outputDigest?: string | null;
  readonly errorCode?: string | null;
  readonly recordedAt?: string;
}

export interface AgentReceiptDatabase {
  kvGet(namespace: string, key: string): Promise<string | null>;
  kvSet(namespace: string, key: string, value: string): Promise<void>;
  kvDelete(namespace: string, key: string): Promise<void>;
  kvList(
    namespace: string,
    options?: { readonly prefix?: string; readonly limit?: number; readonly afterKey?: string },
  ): Promise<readonly { readonly key: string; readonly value: string }[]>;
}

export interface StudioAgentReceiptStore {
  record(input: StudioAgentReceiptInput, ownerKey?: string): Promise<StudioAgentReceipt>;
  get(operationId: string, ownerKey?: string): Promise<StudioAgentReceipt | null>;
  list(options?: { readonly ownerKey?: string; readonly limit?: number }): Promise<readonly StudioAgentReceipt[]>;
  remove(operationId: string, ownerKey?: string): Promise<void>;
}

function ownerScopeHash(ownerKey = "guest"): string {
  const normalized = ownerKey.trim() || "guest";
  return sha256HexPortable(new TextEncoder().encode(`agent-receipt-owner:${normalized}`)).slice(0, 24);
}

function scopedKey(operationId: string, ownerKey = "guest"): string {
  return `${ownerScopeHash(ownerKey)}:${operationId}`;
}

async function openDefaultDatabase(): Promise<AgentReceiptDatabase> {
  const [{ acquireStudioLocalDatabase }, { requireStudioEnumerableKeyValueDatabase }] =
    await Promise.all([
      import("../../workspace/local-database-runtime"),
      import("../../storage/studio-local-conditional-writes"),
    ]);
  const database = await acquireStudioLocalDatabase();
  const enumerable = requireStudioEnumerableKeyValueDatabase(database);
  return {
    kvGet: (namespace, key) => database.kvGet(namespace, key),
    kvSet: (namespace, key, value) => database.kvSet(namespace, key, value),
    kvDelete: (namespace, key) => database.kvDelete(namespace, key),
    kvList: (namespace, options) => enumerable.kvList(namespace, options),
  };
}

export function createStudioAgentReceiptStore(options: {
  readonly openDatabase?: () => Promise<AgentReceiptDatabase>;
  readonly now?: () => string;
} = {}): StudioAgentReceiptStore {
  const acquire = options.openDatabase ?? openDefaultDatabase;
  const nowIso = options.now ?? (() => new Date().toISOString());

  function buildCleanReceipt(input: StudioAgentReceiptInput): StudioAgentReceipt {
    // 추가 키(토큰·비밀키·원문 본문 등)가 섞이면 strict 스키마가 즉시 거부한다.
    return StudioAgentReceiptSchema.parse({
      ...input,
      schemaVersion: 1,
      consentGrantedAt: input.consentGrantedAt ?? null,
      maxCredits: input.maxCredits ?? 0,
      chargedCredits: input.chargedCredits ?? null,
      expectedRevision: input.expectedRevision ?? null,
      verifiedRevision: input.verifiedRevision ?? null,
      outputDigest: input.outputDigest ?? null,
      errorCode: input.errorCode ?? null,
      recordedAt: input.recordedAt ?? nowIso(),
    });
  }

  return {
    async record(input, ownerKey = "guest") {
      const clean = buildCleanReceipt(input);
      const database = await acquire();
      const key = scopedKey(clean.operationId, ownerKey);
      await database.kvSet(STUDIO_AGENT_RECEIPT_NAMESPACE, key, JSON.stringify(clean));
      return clean;
    },

    async get(operationId, ownerKey = "guest") {
      if (!OPERATION_ID_PATTERN.test(operationId) || SECRET_LIKE_PREFIX.test(operationId)) {
        return null;
      }
      const database = await acquire();
      const raw = await database.kvGet(STUDIO_AGENT_RECEIPT_NAMESPACE, scopedKey(operationId, ownerKey));
      if (!raw) return null;
      try {
        const parsed = StudioAgentReceiptSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    },

    async list(listOptions = {}) {
      const database = await acquire();
      const prefix = `${ownerScopeHash(listOptions.ownerKey)}:`;
      const limit = Math.min(Math.max(listOptions.limit ?? MAX_STORED_RECEIPTS, 1), MAX_STORED_RECEIPTS);
      const rows = await database.kvList(STUDIO_AGENT_RECEIPT_NAMESPACE, { prefix, limit });
      const items: StudioAgentReceipt[] = [];
      for (const row of rows) {
        try {
          const parsed = StudioAgentReceiptSchema.safeParse(JSON.parse(row.value));
          if (parsed.success) items.push(parsed.data);
        } catch {
          // 손상된 단일 영수증은 건너뛰고 정상 영수증 조회를 보존한다.
        }
      }
      return items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    },

    async remove(operationId, ownerKey = "guest") {
      if (!OPERATION_ID_PATTERN.test(operationId) || SECRET_LIKE_PREFIX.test(operationId)) return;
      const database = await acquire();
      await database.kvDelete(STUDIO_AGENT_RECEIPT_NAMESPACE, scopedKey(operationId, ownerKey));
    },
  };
}

export const studioAgentReceiptStore = createStudioAgentReceiptStore();
