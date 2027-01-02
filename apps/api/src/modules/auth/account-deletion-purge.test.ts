import { describe, expect, it, vi } from "vitest";

import { runAccountDeletionPurge } from "./account-deletion-purge";

function fakeQuery(options: {
  readonly jobTable?: boolean;
  readonly userStatus?: string;
  readonly failDelete?: boolean;
  readonly absentTables?: readonly string[];
} = {}) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      const table = String(params[0]).replace(/^public\./, "");
      const present = table === "account_deletion_job"
        ? options.jobTable !== false
        : !(options.absentTables ?? []).includes(table);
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

  it("익명화 스냅샷은 본인 행만 스크럽하고 증거성 항목은 건드리지 않는다", async () => {
    const { calls, query } = fakeQuery();
    await runAccountDeletionPurge(query);
    const scrubs = calls.filter(
      (call) =>
        call.text.includes("creator_profile")
        || call.text.includes("creator_work_review_feedback")
        || call.text.includes("production_stage_gate")
        || call.text.includes("studio_space_poll")
        || call.text.includes("creator_ip_proposal")
        || call.text.includes("creator_support_offer")
        || call.text.includes("education_institution"),
    );
    // 확정 목록 10건이 전부 실행되고, 전부 본인 id 하나로만 좁혀진다.
    expect(scrubs).toHaveLength(10);
    for (const scrub of scrubs) {
      expect(scrub.params).toEqual(["user-1"]);
      expect(scrub.text).toContain("$1");
    }
    const byTable = (table: string) =>
      scrubs.find((call) =>
        new RegExp(`public\\.${table}(?![\\w"])`).test(call.text),
      )?.text ?? "";
    expect(byTable("creator_profile")).toContain('DELETE FROM public.creator_profile WHERE "userId" = $1');
    // 게스트 피드백(reviewerUserId NULL)은 이름이 그대로 남는다.
    const feedback = byTable("creator_work_review_feedback");
    expect(feedback).toContain(`SET "reviewerName" = '탈퇴한 사용자'`);
    expect(feedback).toContain('WHERE "reviewerUserId" = $1');
    expect(feedback).not.toContain("IS NULL");
    expect(byTable("production_stage_gate")).toContain("lead_reviewer_id = $1");
    expect(byTable("production_stage_gate_round")).toContain("submitted_by_id = $1");
    expect(byTable("production_stage_gate_decision")).toContain("reviewer_id = $1");
    expect(byTable("studio_space_poll")).toContain('"createdBy" = $1');
    expect(byTable("studio_space_poll_vote")).toContain('SET "voterName" = NULL');
    expect(byTable("studio_space_poll_vote")).toContain('"voterId" = $1');
    expect(byTable("creator_ip_proposal")).toContain('"senderId" = $1');
    expect(byTable("creator_support_offer")).toContain('DELETE FROM public.creator_support_offer WHERE "supporterId" = $1');
    expect(byTable("education_institution")).toContain('"ownerId" = $1');
    // 멱등 술어: 이미 스크럽된 행은 다시 쓰지 않는다.
    for (const scrub of scrubs.filter((call) => call.text.startsWith("UPDATE"))) {
      expect(scrub.text).toMatch(/<>|IS NOT NULL/);
    }
    // 증거성 항목은 보관 후 스크럽이라 어떤 쿼리도 건드리지 않는다.
    for (const call of calls) {
      expect(call.text).not.toContain("evidenceSnapshot");
      expect(call.text).not.toContain("publisherIdSnapshot");
      expect(call.text).not.toContain("admin_audit_logs");
      expect(call.text).not.toContain("member_message_report");
    }
    expect(calls.at(-1)?.params).toEqual(["user-1", "blocked", "awaiting_classification"]);
  });

  it("스크럽 대상 테이블이 없으면 그 항목만 건너뛴다", async () => {
    const { calls, query } = fakeQuery({
      absentTables: ["creator_profile", "studio_space_poll_vote"],
    });
    await expect(runAccountDeletionPurge(query)).resolves.toEqual({
      claimed: 1,
      blocked: 1,
      failed: 0,
    });
    expect(calls.some((call) => call.text.includes("DELETE FROM public.creator_profile"))).toBe(false);
    expect(calls.some((call) => call.text.includes("studio_space_poll_vote"))).toBe(false);
    expect(calls.some((call) => call.text.includes("creator_work_review_feedback"))).toBe(true);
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
