import { beforeEach, describe, expect, it, vi } from "vitest";
import { SCENARIO_GRAPH_MAX_BYTES } from "@toonstudio/contracts/scenario-node-pipeline";

import { createScenarioNodeApiClient, ScenarioNodeApiError } from "./scenario-node-api";
import { defaultScenarioGraph } from "./scenario-node-storage";

const session = vi.hoisted((): { token: string | null } => ({ token: "signed-test-session" }));
vi.mock("@/shared/lib/store", () => ({ useApp: { getState: () => ({ sessionToken: session.token }) } }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const saved = (graph = defaultScenarioGraph(), revision = 1) => ({ graph, revision, updatedAtIso: "2026-12-08T09:00:00.000Z" });
beforeEach(() => { session.token = "signed-test-session"; });

describe("Scenario 서버 원고 API 경계", () => {
  it("서명 세션·쿠키·CSRF와 원고 revision만 PUT으로 전달한다", async () => {
    const graph = defaultScenarioGraph();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(saved(graph, 3)));
    expect(await createScenarioNodeApiClient(fetcher).save(graph, 2)).toEqual(saved(graph, 3));
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`/api/studio-ai/scenario-node/projects/${graph.projectId}`);
    expect(init).toMatchObject({ method: "PUT", credentials: "include", redirect: "error", cache: "no-store" });
    const headers = new Headers(init?.headers);
    expect(headers.get("x-user-id")).toBe("signed-test-session");
    expect(headers.get("x-toonstudio-csrf")).toBe("1");
    expect(JSON.parse(String(init?.body))).toEqual({ graph, expectedRevision: 2 });
  });

  it("세션 토큰이 없으면 사용자 ID를 꾸미지 않고 쿠키 인증 경계를 유지한다", async () => {
    session.token = null;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ projects: [] }));
    expect(await createScenarioNodeApiClient(fetcher).list()).toEqual({ projects: [] });
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).has("x-user-id")).toBe(false);
    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe("include");
  });

  it("잘못된 ID·revision·추가 원고 필드는 네트워크 전에 거부한다", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const api = createScenarioNodeApiClient(fetcher);
    const graph = defaultScenarioGraph();
    await expect(api.load("../someone-else")).rejects.toThrow();
    await expect(api.save(graph, NaN)).rejects.toThrow();
    await expect(api.save({ ...graph, projectId: "../escape" }, 0)).rejects.toThrow();
    await expect(api.save(Object.assign({}, graph, { userId: "forged-owner" }), 0)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("불러온 원고 ID가 요청과 다르면 적용하지 않는다", async () => {
    const graph = defaultScenarioGraph();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(saved({ ...graph, projectId: "another-project" })));
    await expect(createScenarioNodeApiClient(fetcher).load(graph.projectId)).rejects.toMatchObject({ name: "ScenarioNodeApiError", status: 200 });
  });

  it("저장 응답이 다른 작품이거나 revision이 증가하지 않으면 실패한다", async () => {
    const graph = defaultScenarioGraph();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json(saved(graph, 2)))
      .mockResolvedValueOnce(json(saved({ ...graph, projectId: "another-project" }, 3)));
    const api = createScenarioNodeApiClient(fetcher);
    await expect(api.save(graph, 2)).rejects.toBeInstanceOf(ScenarioNodeApiError);
    await expect(api.save(graph, 2)).rejects.toBeInstanceOf(ScenarioNodeApiError);
  });

  it("409는 서버의 임의 문구 대신 편집본 보존과 새 사본 복구를 안내한다", async () => {
    const graph = defaultScenarioGraph();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ message: "remote-internal-detail" }, 409));
    await expect(createScenarioNodeApiClient(fetcher).save(graph, 1)).rejects.toMatchObject({ status: 409, message: expect.stringContaining("현재 원고") });
  });

  it("서버 오류와 잘못된 응답 구조를 저장 성공으로 표시하지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(new Response("not-json", { status: 200 }))
      .mockResolvedValueOnce(json({ projects: [], userId: "unexpected" }));
    const api = createScenarioNodeApiClient(fetcher);
    await expect(api.list()).rejects.toMatchObject({ status: 401 });
    await expect(api.list()).rejects.toMatchObject({ status: 200, message: expect.stringContaining("읽을 수") });
    await expect(api.list()).rejects.toMatchObject({ status: 200, message: expect.stringContaining("형식") });
  });

  it("응답 크기 상한을 넘으면 본문을 취소하고 현재 원고를 보존하는 오류를 반환한다", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({ cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { headers: { "Content-Length": String(SCENARIO_GRAPH_MAX_BYTES + 128_001) } }));
    await expect(createScenarioNodeApiClient(fetcher).list()).rejects.toBeInstanceOf(ScenarioNodeApiError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("네트워크 오류는 자동 재전송하지 않고 caller signal을 그대로 전달한다", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("network-unavailable"));
    await expect(createScenarioNodeApiClient(fetcher).list(controller.signal)).rejects.toThrow("network-unavailable");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });

  it("헤더 수신 이후 본문 읽기 취소도 AbortError로 보존한다", async () => {
    const controller = new AbortController();
    const body = new ReadableStream<Uint8Array>({ start(stream) {
      controller.signal.addEventListener("abort", () => stream.error(controller.signal.reason), { once: true });
    } });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body));
    const pending = createScenarioNodeApiClient(fetcher).list(controller.signal);
    await Promise.resolve();
    controller.abort(new DOMException("취소", "AbortError"));
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
