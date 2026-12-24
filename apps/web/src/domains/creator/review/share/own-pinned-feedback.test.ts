// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readOwnPinnedFeedback, rememberOwnPinnedFeedback } from "./own-pinned-feedback";

const SHARE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = Date.parse("2026-12-24T00:00:00.000Z");
const LATER = "2026-12-27T00:00:00.000Z";
const sent = (index: number, body = `의견 ${index}`) => ({
  id: `${String(index).padStart(8, "0")}-3333-4333-8333-333333333333`, pageOrdinal: 0, reviewerName: "편집자", body,
  createdAt: "2026-12-24T00:00:00.000Z",
});

beforeEach(() => { localStorage.clear(); vi.spyOn(Date, "now").mockReturnValue(NOW); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe("이 브라우저에서 보낸 검수 의견", () => {
  it("공유마다 따로 기억하고 같은 의견은 한 번만 남긴다", () => {
    rememberOwnPinnedFeedback(SHARE, LATER, sent(1));
    rememberOwnPinnedFeedback(SHARE, LATER, sent(2));
    rememberOwnPinnedFeedback(SHARE, LATER, sent(1));
    expect(readOwnPinnedFeedback(SHARE).map((item) => item.body)).toEqual(["의견 1", "의견 2"]);
    expect(readOwnPinnedFeedback(OTHER)).toEqual([]);
  });

  it("기한이 지난 공유의 글은 브라우저에 남기지 않는다", () => {
    rememberOwnPinnedFeedback(SHARE, "2026-12-23T00:00:00.000Z", sent(1));
    expect(readOwnPinnedFeedback(SHARE)).toEqual([]);
    rememberOwnPinnedFeedback(OTHER, LATER, sent(2));
    expect(JSON.stringify({ ...localStorage })).not.toContain("의견 1");
  });

  it("비공개 토큰은 저장하지 않고, 읽을 수 없는 저장본이나 막힌 저장소에서도 멈추지 않는다", () => {
    rememberOwnPinnedFeedback(SHARE, LATER, sent(1));
    const key = localStorage.key(0) ?? "";
    expect(localStorage.getItem(key)).not.toMatch(/token/iu);
    localStorage.setItem(key, "{깨진 글");
    expect(readOwnPinnedFeedback(SHARE)).toEqual([]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(() => rememberOwnPinnedFeedback(SHARE, LATER, sent(1))).not.toThrow();
  });
});
