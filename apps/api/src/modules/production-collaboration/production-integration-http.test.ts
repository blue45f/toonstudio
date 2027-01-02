import { beforeEach, describe, expect, it, vi } from "vitest";

const pinned = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../platform/adapters/network/pinned-fetch", () => ({
  pinnedPublicFetch: pinned.fetch,
}));

import { pinnedExternalFetchJson } from "./production-integration-http";

describe("pinnedExternalFetchJson", () => {
  beforeEach(() => pinned.fetch.mockReset());

  it("설정 URL을 DNS 고정 fetch로 호출하고 JSON을 돌려준다", async () => {
    pinned.fetch.mockResolvedValue({
      status: 200,
      ok: true,
      body: Buffer.from(JSON.stringify({ id: "1" })),
    });
    const result = await pinnedExternalFetchJson(
      "https://discord.example.com/api/webhooks/1",
      { headers: { "Content-Type": "application/json" }, body: "{}" },
      5_000,
    );
    expect(result).toEqual({ id: "1" });
    expect(pinned.fetch).toHaveBeenCalledWith(
      "https://discord.example.com/api/webhooks/1",
      expect.objectContaining({ method: "POST", timeoutMs: 5_000 }),
    );
  });

  it("허용되지 않은 목적지를 거절한다", async () => {
    pinned.fetch.mockImplementationOnce(async () => { throw new Error("destination-not-public-https"); });
    const error = await pinnedExternalFetchJson(
      "https://hooks.example.com/incoming",
      { body: "{}" },
      5_000,
    ).catch((caught: unknown) => caught);
    expect((error as { code: string }).code).toBe("external_destination_rejected");
  });

  it("리다이렉트와 과대 응답을 기존 오류 코드로 바꾼다", async () => {
    pinned.fetch.mockImplementationOnce(async () => { throw new Error("external-redirect-blocked"); });
    await expect(
      pinnedExternalFetchJson("https://ntfy.example.com/topic", { body: "x" }, 5_000),
    ).rejects.toMatchObject({ code: "external_redirect_blocked", uncertain: true });
    pinned.fetch.mockImplementationOnce(async () => { throw new Error("external-response-too-large"); });
    await expect(
      pinnedExternalFetchJson("https://ntfy.example.com/topic", { body: "x" }, 5_000),
    ).rejects.toMatchObject({ code: "external_response_too_large", uncertain: true });
  });

  it("HTTP 실패는 상태와 재시도 가능성을 보존한다", async () => {
    pinned.fetch.mockResolvedValue({
      status: 503,
      ok: false,
      body: Buffer.from(JSON.stringify({ message: "down" })),
    });
    await expect(
      pinnedExternalFetchJson("https://discord.example.com/hook", { body: "{}" }, 5_000),
    ).rejects.toMatchObject({ code: "external_http_503", status: 503, uncertain: true });
  });
});
