import { describe, expect, it, vi } from "vitest";

import { runAccountDeletionPurge } from "./account-deletion-purge";

function fakeQuery(options: {
  readonly jobTable?: boolean;
  readonly userStatus?: string;
  readonly failDelete?: boolean;
} = {}) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      const present = String(params[0]).includes("account_deletion_job")
        ? options.jobTable !== false
        : true;
      return { rows: [{ present }] as T[] };
    }
    if (text.includes("WITH due AS")) {
      return { rows: [{ userId: "user-1", attempts: 1 }] as T[] };
    }
    if (text.includes(`FROM public."user"`)) {
      return { rows: [{ status: options.userStatus ?? "deleted" }] as T[] };
    }
    if (options.failDelete && text.startsWith("DELETE FROM public.account ")) {
      throw new Error("db unavailable");
    }
    return { rows: [] };
  });
  return { calls, query };
}

describe("runAccountDeletionPurge", () => {
  it("작업 테이블이 없으면 아무것도 하지 않는다", async () => {
    const { calls, query } = fakeQuery({ jobTable: false });
    await expect(runAccountDeletionPurge(query)).resolves.toEqual({
      claimed: 0,
      blocked: 0,
      failed: 0,
    });
    expect(calls).toHaveLength(1);
  });

  it("즉시 삭제 잔존물과 사적 데이터를 지우고 분류 대기로 남긴다", async () => {
    const { calls, query } = fakeQuery();
    await expect(runAccountDeletionPurge(query)).resolves.toEqual({
      claimed: 1,
      blocked: 1,
      failed: 0,
    });
    const deletes = calls.filter((call) => call.text.startsWith("DELETE FROM"));
    expect(deletes.length).toBeGreaterThanOrEqual(13);
    expect(deletes.some((call) => call.text.includes("creator_collection_item"))).toBe(true);
    expect(deletes.some((call) => call.text.includes("character_chat_profile"))).toBe(true);
    const organizationDelete = deletes.find((call) =>
      call.text.includes("production_organization organization"),
    );
    expect(organizationDelete?.text).toContain("member.user_id <> $1");
    expect(organizationDelete?.text).toContain("organization_credit_account pool");
    expect(organizationDelete?.text).toContain("pool.available_amount > 0");
    expect(organizationDelete?.text).toContain("team_subscription");
    expect(organizationDelete?.text).toContain("team_subscription_charge");
    expect(organizationDelete?.text).toContain("organization_sso_provider");
    const mark = calls.at(-1);
    expect(mark?.params).toEqual(["user-1", "blocked", "awaiting_classification"]);
  });

  it("삭제 상태가 아닌 사용자는 지우지 않는다", async () => {
    const { calls, query } = fakeQuery({ userStatus: "active" });
    await expect(runAccountDeletionPurge(query)).resolves.toEqual({
      claimed: 1,
      blocked: 1,
      failed: 0,
    });
    expect(calls.some((call) => call.text.startsWith("DELETE FROM"))).toBe(false);
    expect(calls.at(-1)?.params).toEqual(["user-1", "blocked", "user_not_deleted"]);
  });

  it("삭제 실패는 재시도 가능 상태로 남긴다", async () => {
    const { calls, query } = fakeQuery({ failDelete: true });
    await expect(runAccountDeletionPurge(query)).resolves.toEqual({
      claimed: 1,
      blocked: 0,
      failed: 1,
    });
    expect(calls.at(-1)?.params).toEqual(["user-1", "failed", "purge_stage_failed"]);
  });
});
