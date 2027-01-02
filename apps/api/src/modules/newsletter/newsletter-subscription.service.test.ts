import { describe, expect, it, vi } from "vitest";

import {
  countMyNewsletterSubscribers,
  hashUnsubscribeToken,
  listMyNewsletterSubscriptions,
  subscribeToNewsletter,
  unsubscribeFromNewsletter,
  updateNewsletterCadence,
} from "./newsletter-subscription.service";

function fakeQuery(
  options: { readonly table?: boolean; readonly author?: boolean } = {},
) {
  const calls: { text: string; params: readonly unknown[] }[] = [];
  const query = vi.fn(async <T extends Record<string, unknown>>(
    text: string,
    params: readonly unknown[],
  ): Promise<{ rows: T[] }> => {
    calls.push({ text, params });
    if (text.includes("to_regclass")) {
      return { rows: [{ present: options.table !== false }] as T[] };
    }
    if (text.includes('FROM public."user"')) {
      return {
        rows: (options.author === false
          ? []
          : [{ id: "author-1", name: "밤하늘 작가" }]) as T[],
      };
    }
    if (text.includes("INSERT INTO")) {
      return {
        rows: [
          {
            id: "sub-1",
            author_id: "author-1",
            status: "active",
            cadence: params[3],
            created_at: "2027-01-02T00:00:00.000Z",
          },
        ] as T[],
      };
    }
    if (text.includes("count(*)")) {
      return { rows: [{ count: 7 }] as T[] };
    }
    if (text.includes("LEFT JOIN")) {
      return {
        rows: [
          {
            id: "sub-1",
            author_id: "author-1",
            author_display_name: "밤하늘 작가",
            status: "active",
            cadence: "instant",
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
    expect(result.subscription.authorDisplayName).toBe("밤하늘 작가");
    expect(result.subscription.cadence).toBe("weekly");
    expect(result.unsubscribeToken.length).toBeGreaterThan(20);
    const insert = calls.find((call) => call.text.includes("INSERT INTO"));
    expect(insert?.params).not.toContain(result.unsubscribeToken);
    expect(insert?.params).toContain(hashUnsubscribeToken(result.unsubscribeToken));
  });

  it("부존재 작가 id는 구독 행을 만들지 않고 거절한다", async () => {
    const { calls, query } = fakeQuery({ author: false });
    await expect(
      subscribeToNewsletter({ authorId: "ghost", subscriberId: "reader-1" }, query),
    ).rejects.toMatchObject({ code: "newsletter_author_not_found" });
    expect(calls.some((call) => call.text.includes("INSERT INTO"))).toBe(false);
  });

  it("재구독은 해지 토큰을 회전시키고 주기를 갱신한다", async () => {
    const { calls, query } = fakeQuery();
    const first = await subscribeToNewsletter(
      { authorId: "author-1", subscriberId: "reader-1" },
      query,
    );
    const second = await subscribeToNewsletter(
      { authorId: "author-1", subscriberId: "reader-1", cadence: "instant" },
      query,
    );
    expect(second.unsubscribeToken).not.toBe(first.unsubscribeToken);
    expect(second.subscription.cadence).toBe("instant");
    const inserts = calls.filter((call) => call.text.includes("INSERT INTO"));
    expect(inserts).toHaveLength(2);
    // ON CONFLICT 갱신이 새 토큰 해시로 교체하므로 옛 해지 링크는 무효가 된다.
    expect(inserts[1]?.text).toContain(
      "unsubscribe_token_hash = EXCLUDED.unsubscribe_token_hash",
    );
    expect(inserts[1]?.params).toContain(
      hashUnsubscribeToken(second.unsubscribeToken),
    );
    expect(inserts[1]?.params).not.toContain(
      hashUnsubscribeToken(first.unsubscribeToken),
    );
  });

  it("테이블이 없으면 구독을 저장한 것처럼 보이지 않는다", async () => {
    const { query } = fakeQuery({ table: false });
    await expect(
      subscribeToNewsletter({ authorId: "author-1", subscriberId: "reader-1" }, query),
    ).rejects.toMatchObject({ code: "newsletter_subscription_unavailable" });
  });

  it("내 구독 목록은 작가 표시명과 주기를 함께 돌려준다", async () => {
    const { calls, query } = fakeQuery();
    const items = await listMyNewsletterSubscriptions("reader-1", query);
    expect(items).toEqual([
      expect.objectContaining({
        authorId: "author-1",
        authorDisplayName: "밤하늘 작가",
        cadence: "instant",
      }),
    ]);
    const select = calls.find((call) => call.text.includes("LEFT JOIN"));
    expect(select?.text).toContain("author.name AS author_display_name");
  });

  it("주기 변경은 활성 구독 행만 갱신한다", async () => {
    const { calls, query } = fakeQuery();
    const updated = await updateNewsletterCadence(
      { authorId: "author-1", subscriberId: "reader-1", cadence: "instant" },
      query,
    );
    expect(updated?.cadence).toBe("instant");
    const update = calls.find((call) => call.text.includes("WITH updated"));
    expect(update?.params).toEqual(["author-1", "reader-1", "instant"]);
    expect(update?.text).toContain("status = 'active'");
  });

  it("작가 본인 구독자 수는 활성 서버 구독만 센다", async () => {
    const { calls, query } = fakeQuery();
    await expect(countMyNewsletterSubscribers("author-1", query)).resolves.toBe(7);
    const count = calls.find((call) => call.text.includes("count(*)"));
    expect(count?.params).toEqual(["author-1"]);
    expect(count?.text).toContain("status = 'active'");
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
