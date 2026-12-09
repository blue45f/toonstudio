import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveCharacterCanonSchema, emptyCharacterCanonDocument, type CharacterCanonDocument } from "@toonstudio/contracts/studio-character-canon";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@/shared/lib/csrf";

import { CanonSyncError, createCharacterCanonTransport } from "./studio-character-canon-sync-client";
import { buildCharacterCanonSheet } from "./studio-character-canon";

vi.mock("@/platform/api", () => ({ apiPath: (path: string) => `http://localhost${path}` }));
const payload = (ownerId = "owner-a") => ({ ownerId, revision: 1, document: emptyCharacterCanonDocument(), updatedAt: "2026-12-09T00:00:00.000Z" });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("캐논 동기화 HTTP 클라이언트", () => {
  it("고정 API 경로·쿠키·CSRF와 요청을 시작한 계정 정보를 전송한다", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload())); vi.stubGlobal("fetch", network);
    const transport = createCharacterCanonTransport("owner-a");
    await transport.save(0, emptyCharacterCanonDocument(), new AbortController().signal);
    const [url, init] = network.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost/api/me/canon-characters");
    expect(init).toMatchObject({ method: "PUT", credentials: "include", cache: "no-store" });
    expect(new Headers(init?.headers).get(TOONSPECTRUM_CSRF_HEADER)).toBe(TOONSPECTRUM_CSRF_HEADER_VALUE);
    expect(JSON.parse(String(init?.body))).toEqual({ expectedOwnerId: "owner-a", baseRevision: 0, document: emptyCharacterCanonDocument() });
  });

  it("다른 소유자 응답과 401·403은 인증 실패로 분리한다", async () => {
    const network = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(payload("owner-b")))
      .mockResolvedValueOnce(new Response("", { status: 401 }))
      .mockResolvedValueOnce(new Response("", { status: 403 }));
    vi.stubGlobal("fetch", network);
    const transport = createCharacterCanonTransport("owner-a");
    for (let index = 0; index < 3; index += 1) await expect(transport.get(new AbortController().signal)).rejects.toMatchObject({ kind: "auth" });
  });

  it("409의 본인 최신 스냅샷만 충돌 해결에 전달한다", async () => {
    const network = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ latest: payload() }, { status: 409 }));
    vi.stubGlobal("fetch", network);
    await expect(createCharacterCanonTransport("owner-a").get(new AbortController().signal)).rejects.toMatchObject({ kind: "conflict", latest: payload() });
  });

  it("취소 뒤 도착한 응답을 저장 성공으로 반환하지 않는다", async () => {
    const controller = new AbortController(); controller.abort();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload())));
    await expect(createCharacterCanonTransport("owner-a").get(controller.signal)).rejects.toBeInstanceOf(CanonSyncError);
  });

  it("무응답 요청은 30초에 중단하고 자동으로 쓰기를 재실행하지 않는다", async () => {
    vi.useFakeTimers();
    const network = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }));
    vi.stubGlobal("fetch", network);
    const pending = createCharacterCanonTransport("owner-a").save(0, emptyCharacterCanonDocument(), new AbortController().signal);
    const rejection = expect(pending).rejects.toMatchObject({ kind: "network" });
    await vi.advanceTimersByTimeAsync(30_000); await rejection;
    expect(network).toHaveBeenCalledOnce();
  });

  it("서버와 같은 저장 schema 및 응답 파서를 거쳐 집필 가이드 전체를 왕복한다", async () => {
    const writingGuide = { sourceId: "source", label: "차분한 인물", speechEndings: ["~군요"],
      sampleLines: ["첫 줄\n둘째 줄"], forbiddenLines: ["피할 표현"], visualDirection: "손에 쥔 편지를 접는다." };
    const document = { ...emptyCharacterCanonDocument(), sheets: [buildCharacterCanonSheet({
      name: "유진", appearance: "검은 머리", outfit: "파란 외투", tags: [],
      referenceImage: null, referenceSource: null, referenceLabel: null, writingGuide,
    })] };
    let saved: CharacterCanonDocument = document;
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      if (init?.body) saved = SaveCharacterCanonSchema.parse(JSON.parse(String(init.body))).document;
      return Response.json({ ...payload(), document: saved });
    }));
    const transport = createCharacterCanonTransport("owner-a");
    expect((await transport.save(0, document, new AbortController().signal)).document.sheets[0]?.writingGuide).toEqual(writingGuide);
    expect((await transport.get(new AbortController().signal)).document.sheets[0]?.writingGuide).toEqual(writingGuide);
  });
});
