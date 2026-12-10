import { describe, expect, it } from "vitest";

import { createMarketMessageRequestHref, readMarketMessageRequestDraft } from "./message-request-draft";

const resourceId = "123e4567-e89b-42d3-a456-426614174001";
function params() {
  return new URLSearchParams({ source: "market", contextType: "general", to: "seller-account", contextLabel: "교실 소품", marketResourceId: resourceId });
}

describe("마켓 문의 초안의 제한된 query 계약", () => {
  it("실제 계정과 소재 UUID로 기존 일반 문의 경로를 만들며 임의 본문을 받지 않는다", () => {
    const href = createMarketMessageRequestHref({ recipientId: "seller-account", recipientName: "판매 작가", resourceId, resourceName: "교실 소품" });
    expect(href).not.toBeNull();
    const query = new URL(href ?? "", "https://example.invalid").searchParams;
    expect(query.get("to")).toBe("seller-account");
    expect(query.get("contextType")).toBe("general");
    expect(query.has("text")).toBe(false);
    expect(query.has("draft")).toBe(false);
    expect(readMarketMessageRequestDraft(query)).toEqual({ resourceId, resourceName: "교실 소품", href: `/market/resource/${resourceId}` });
  });

  it.each([
    ["source", "profile"], ["contextType", "work"], ["contextId", "other-work"],
    ["marketResourceId", "https://example.invalid/product"], ["marketResourceId", `${resourceId}/../../messages`],
    ["to", ""], ["contextLabel", ""], ["contextLabel", "소재\n다른 내용"],
  ])("잘못된 %s 입력을 초안으로 사용하지 않는다", (key, value) => {
    const query = params();
    query.set(key, value);
    expect(readMarketMessageRequestDraft(query)).toBeNull();
  });

  it("임의 draft/text query를 초안 데이터로 노출하지 않고 UUID 대소문자를 정규화한다", () => {
    const query = params();
    query.set("marketResourceId", resourceId.toUpperCase());
    query.set("draft", "자동으로 보내면 안 되는 본문");
    query.set("text", "https://example.invalid");
    expect(readMarketMessageRequestDraft(query)).toEqual({ resourceId, resourceName: "교실 소품", href: `/market/resource/${resourceId}` });
  });
});
