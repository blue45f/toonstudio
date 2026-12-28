import { describe, expect, it } from "vitest";

import {
  createStudioAgentReceiptStore,
  STUDIO_AGENT_RECEIPT_NAMESPACE,
  type AgentReceiptDatabase,
} from "./studio-agent-receipt-store";

function createMemoryReceiptDb() {
  const rows = new Map<string, string>();
  const db: AgentReceiptDatabase = {
    async kvGet(namespace, key) {
      return rows.get(`${namespace}\0${key}`) ?? null;
    },
    async kvSet(namespace, key, value) {
      rows.set(`${namespace}\0${key}`, value);
    },
    async kvDelete(namespace, key) {
      rows.delete(`${namespace}\0${key}`);
    },
    async kvList(namespace, options) {
      const prefix = `${namespace}\0${options?.prefix ?? ""}`;
      const matched = [...rows.entries()]
        .filter(([fullKey]) => fullKey.startsWith(prefix))
        .map(([fullKey, value]) => ({
          key: fullKey.slice(namespace.length + 1),
          value,
        }))
        .slice(0, options?.limit ?? 100);
      return matched;
    },
  };
  return { db, rows };
}

describe("studio-agent-receipt-store", () => {
  it("stores only audit metadata in the studio-agent-receipts KV namespace scoped by hashed owner", async () => {
    const { db, rows } = createMemoryReceiptDb();
    const store = createStudioAgentReceiptStore({
      openDatabase: async () => db,
      now: () => "2026-12-28T04:00:00.000Z",
    });

    const saved = await store.record(
      {
        operationId: "agent-op-0123456789abcdef",
        planId: "plan-0123456789abcdef",
        toolName: "studio.account.generate_text",
        riskClass: "remote-billable",
        status: "verified",
        consentGrantedAt: "2026-12-28T03:59:00.000Z",
        maxCredits: 5,
        chargedCredits: 2,
        outputDigest: "a".repeat(64),
      },
      "user-secret-owner-id",
    );

    expect(saved.schemaVersion).toBe(1);
    const storedEntries = [...rows.entries()];
    expect(storedEntries).toHaveLength(1);
    expect(storedEntries[0]![0].startsWith(`${STUDIO_AGENT_RECEIPT_NAMESPACE}\0`)).toBe(true);
    expect(storedEntries[0]![0]).not.toContain("user-secret-owner-id");

    const loaded = await store.get("agent-op-0123456789abcdef", "user-secret-owner-id");
    expect(loaded).toEqual(saved);
    expect(await store.get("agent-op-0123456789abcdef", "other-owner")).toBeNull();
  });

  it("rejects extra fields such as tokens, API keys, or raw manuscript body", async () => {
    const { db, rows } = createMemoryReceiptDb();
    const store = createStudioAgentReceiptStore({ openDatabase: async () => db });

    await expect(
      store.record({
        operationId: "agent-op-1111222233334444",
        planId: "plan-1",
        toolName: "studio.account.save_story",
        riskClass: "local-mutation",
        status: "verified",
        // @ts-expect-error 검증을 위한 금지 필드 주입
        storyText: "원고 원문 본문",
      }),
    ).rejects.toThrow();

    await expect(
      store.record({
        operationId: "sk-live-secret-token-value-12345",
        planId: "plan-1",
        toolName: "studio.account.status",
        riskClass: "read-only",
        status: "verified",
      }),
    ).rejects.toThrow();

    expect(rows.size).toBe(0);
  });

  it("skips corrupt receipt rows without breaking valid listing", async () => {
    const { db, rows } = createMemoryReceiptDb();
    const store = createStudioAgentReceiptStore({
      openDatabase: async () => db,
      now: () => "2026-12-28T04:00:00.000Z",
    });

    await store.record(
      {
        operationId: "agent-op-valid-000000000001",
        planId: "plan-1",
        toolName: "studio.local.preflight_check",
        riskClass: "read-only",
        status: "verified",
      },
      "guest",
    );
    const validKey = [...rows.keys()][0]!;
    const prefix = validKey.slice(0, validKey.lastIndexOf(":") + 1);
    rows.set(`${prefix}corrupt-row`, "{not-json");

    const listed = await store.list({ ownerKey: "guest" });
    expect(listed).toHaveLength(1);
    expect(listed[0]!.operationId).toBe("agent-op-valid-000000000001");
  });
});
