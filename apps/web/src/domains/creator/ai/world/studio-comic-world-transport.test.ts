// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioComicWorldTransport } from "./studio-comic-world-transport";
import { worldDocument, worldServer } from "./studio-comic-world-test-support";

afterEach(() => vi.unstubAllGlobals());

describe("세계관 계정 API 클라이언트", () => {
  it("명시한 소유자·CAS를 보내며 인증 토큰을 문서에 넣지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(worldServer(worldDocument, 3))); vi.stubGlobal("fetch", fetcher);
    expect(await createStudioComicWorldTransport("actor-a", "fixture-signed-token").save(2, worldDocument, new AbortController().signal)).toMatchObject({ ownerId: "actor-a", revision: 3 });
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ expectedOwnerId: "actor-a", baseRevision: 2, document: worldDocument });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "PUT", credentials: "include" });
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("x-user-id")).toBe("fixture-signed-token");
  });

  it("다른 계정의 성공·충돌 응답을 사용하지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...worldServer(), ownerId: "actor-b" }))
      .mockResolvedValueOnce(Response.json({ latest: { ...worldServer(worldDocument, 3), ownerId: "actor-b" } }, { status: 409 }));
    vi.stubGlobal("fetch", fetcher); const api = createStudioComicWorldTransport("actor-a");
    await expect(api.get(new AbortController().signal)).rejects.toMatchObject({ kind: "auth" });
    await expect(api.save(1, worldDocument, new AbortController().signal)).rejects.toMatchObject({ kind: "invalid" });
  });

  it("409의 최신 저장본과 서버 오류를 구분하고 oversized 문서를 요청 전에 거절한다", async () => {
    const latest = worldServer(worldDocument, 8);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ latest }, { status: 409 })).mockResolvedValueOnce(new Response("offline", { status: 503 }));
    vi.stubGlobal("fetch", fetcher); const api = createStudioComicWorldTransport("actor-a");
    await expect(api.save(2, worldDocument, new AbortController().signal)).rejects.toMatchObject({ kind: "conflict", latest });
    await expect(api.get(new AbortController().signal)).rejects.toMatchObject({ kind: "network" });
    await expect(api.save(2, { ...worldDocument, rules: [{ id: "large", text: "가".repeat(1_001), active: true }] }, new AbortController().signal)).rejects.toMatchObject({ kind: "invalid" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
