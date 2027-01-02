import { describe, expect, it, vi } from "vitest";

import {
  hashUnsubscribeToken,
  subscribeToNewsletter,
  unsubscribeFromNewsletter,
} from "./newsletter-subscription.service";

function fakeQuery(options: { readonly table?: boolean } = {}) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      return { rows: [{ present: options.table !== false }] as T[] };
    }
    if (text.includes("INSERT INTO")) {
      return {
        rows: [
          {
            id: "sub-1",
            author_id: "author-1",
            status: "active",
            created_at: "2027-01-02T00:00:00.000Z",
          },
        ] as T[],
      };
    }
    return { rows: [{ id: "sub-1" }] as T[] };
  });
  return { calls, query };
}

describe("뉴스레터 서버 구독", () => {
  it("해지 토큰 원문은 저장하지 않고 해시만 넣는다", async () => {
    const { calls, query } = fakeQuery();
    const result = await subscribeToNewsletter(
      { authorId: "author-1", subscriberId: "reader-1" },
      query,
    );
    expect(result.subscription.status).toBe("active");
    expect(result.unsubscribeToken.length).toBeGreaterThan(20);
    const insert = calls.find((call) => call.text.includes("INSERT INTO"));
    expect(insert?.params).not.toContain(result.unsubscribeToken);
    expect(insert?.params).toContain(hashUnsubscribeToken(result.unsubscribeToken));
  });

  it("테이블이 없으면 구독을 저장한 것처럼 보이지 않는다", async () => {
    const { query } = fakeQuery({ table: false });
    await expect(
      subscribeToNewsletter({ authorId: "author-1", subscriberId: "reader-1" }, query),
    ).rejects.toMatchObject({ code: "newsletter_subscription_unavailable" });
  });

  it("토큰 해지는 해시로만 조회한다", async () => {
    const { calls, query } = fakeQuery();
    await expect(
      unsubscribeFromNewsletter({ unsubscribeToken: "token-value" }, query),
    ).resolves.toBe(true);
    const update = calls.find((call) => call.text.includes("UPDATE"));
    expect(update?.params).toEqual([hashUnsubscribeToken("token-value")]);
  });
});
