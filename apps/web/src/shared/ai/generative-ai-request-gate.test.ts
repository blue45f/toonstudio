// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setRuntimeApiBase } from "@/platform/runtime-api-base";

import { installGenerativeAiRequestGate } from "./generative-ai-request-gate";
import { GENERATIVE_API_ROUTES, GENERATIVE_PROVIDER_HOSTS } from "./generative-ai-request-policy";

const KEY = "toonstudio.generative-ai.v1";
const POST: RequestInit = { method: "POST", body: "{}" };
const send = vi.fn<typeof fetch>();

/** 표가 막는 요청. 문은 이 요청을 하나도 빠짐없이 붙잡아야 한다. */
const BLOCKED: readonly (readonly [string, string])[] = [
  ...[...GENERATIVE_API_ROUTES.answer, ...GENERATIVE_API_ROUTES.submission].map((route) => {
    const [method = "", path = ""] = route.replace(/:\w+/gu, "item-1").split(" ");
    return [method, `/api${path}`] as const;
  }),
  ["POST", "/api/studio-ai/brand-new"],
  ...Object.values(GENERATIVE_PROVIDER_HOSTS).flat().map((host) => ["POST", `https://${host}/v1/anything`] as const),
  ["POST", "http://127.0.0.1:8188/prompt"],
  ["POST", "https://my-server.example/v1/chat/completions"],
];
/** 표를 기다리면 안 되는 요청. 표를 끝내 받지 못해도 저장과 로그인은 되어야 한다. */
const NEVER_HELD: readonly (readonly [string, string, string])[] = [
  ["원고 저장", "PUT", "/api/studio/projects/p1/document"],
  ["정산 생성", "POST", "/api/admin/marketplace/settlements/generate"],
  ["일반 재시도", "POST", "/api/admin/imports/job/retry"],
  ...GENERATIVE_API_ROUTES.open.map((route) => {
    const [method = "", path = ""] = route.replace(/:\w+/gu, "item-1").split(" ");
    return ["AI 아래의 기록·취소·검사", method, `/api${path}`] as const;
  }),
  ["AI 주소와 비슷한 일반 관리", "POST", "/api/admin/studio-ai/retry"],
  ["AI 주소 접두사와 비슷한 일반 저장", "POST", "/api/studio-ai-settings"],
  ["외부 AI 주소와 비슷한 일반 저장", "POST", "/api/creator/assets/generate-report"],
  ["접수한 fal 작업 취소", "PUT", "https://queue.fal.run/fal-ai/flux-lora/requests/r1/cancel"],
  ["작품 저장", "POST", "/api/creator/works/w1/episodes"],
  ["원고 조각 업로드", "PUT", "/api/creator/uploads/u1/chunks/3"],
  ["로그인", "POST", "/api/auth/login"],
  ["결제 승인", "POST", "/api/commerce/payments/confirm"],
  ["댓글", "POST", "/api/community/posts/1/comments"],
  ["원고 지우기", "DELETE", "/api/creator/works/w1"],
  ["정적 파일", "GET", "/assets/studio/brush.png"],
  ["접수한 작업의 결과", "GET", "https://queue.fal.run/fal-ai/flux-lora/requests/r1"],
  ["결과 내려받기", "GET", "https://v3.fal.media/files/a.png"],
];

const loadGuard = () => import("./generative-ai-request-guard");
/** 새로 고침처럼 저장된 값부터 다시 읽고 문을 씌운다. */
function start(load: Parameters<typeof installGenerativeAiRequestGate>[0]) {
  vi.stubGlobal("fetch", send);
  installGenerativeAiRequestGate(load);
}
const neverLoads = () => new Promise<never>(() => undefined);

beforeEach(() => {
  vi.resetModules(); localStorage.clear(); document.documentElement.removeAttribute("data-generative-ai");
  send.mockReset().mockImplementation(async () => Response.json({ ok: true }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); setRuntimeApiBase(""); });

describe("꺼 둔 채 앱을 열면", () => {
  beforeEach(() => { localStorage.setItem(KEY, "off"); });

  it("막을 요청을 가리는 표가 오기 전에 보낸 AI 요청도 나가지 않고, 표가 오면 이유를 돌려준다", async () => {
    start(loadGuard);
    expect(document.documentElement.getAttribute("data-generative-ai")).toBe("off");
    const early = fetch("/api/studio-ai/chat", POST);
    const provider = expect(fetch("https://api.openai.com/v1/chat/completions", POST)).rejects.toMatchObject({ code: "GENERATIVE_AI_OFF" });
    expect(await (await early).json()).toMatchObject({ code: "GENERATIVE_AI_OFF" });
    await provider;
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(BLOCKED)("표가 오기 전에는 %s %s 를 붙잡아 둔다", (method, url) => {
    start(neverLoads);
    void fetch(url, { method }); void fetch(new Request(new URL(url, location.href), { method }));
    expect(send).not.toHaveBeenCalled();
  });

  it.each(NEVER_HELD)("%s(%s %s)은 표를 기다리지 않고 받은 그대로 나간다", (_name, method, url) => {
    start(neverLoads);
    const init: RequestInit = { method }; void fetch(url, init);
    expect(send).toHaveBeenCalledOnce(); expect(send.mock.calls[0]?.[0]).toBe(url); expect(send.mock.calls[0]?.[1]).toBe(init);
  });

  it("주소가 다른 우리 API 서버의 저장도 기다리지 않는다", () => {
    setRuntimeApiBase("https://api.toonstudio.cloud"); start(neverLoads);
    void fetch("https://api.toonstudio.cloud/api/studio-ai/chat", POST);
    expect(send).not.toHaveBeenCalled();
    void fetch("https://api.toonstudio.cloud/api/creator/works/w1/episodes", POST);
    expect(send).toHaveBeenCalledOnce();
  });

  it("붙잡았던 요청이 AI가 아니면 받은 그대로 한 번 내보낸다", async () => {
    start(loadGuard);
    await fetch("https://content.dropboxapi.com/2/files/upload", POST);
    expect(send).toHaveBeenCalledExactlyOnceWith("https://content.dropboxapi.com/2/files/upload", POST);
  });

  it("표를 받지 못하면 AI 요청은 나가지 않고, 저장은 되고, 다음 요청이 표를 다시 받는다", async () => {
    const load = vi.fn(loadGuard).mockRejectedValueOnce(new TypeError("offline")).mockRejectedValueOnce(new TypeError("offline"));
    start(load);
    await expect(fetch("/api/studio-ai/chat", POST)).rejects.toThrow("offline");
    expect(send).not.toHaveBeenCalled();
    expect((await fetch("/api/creator/works/w1/episodes", POST)).ok).toBe(true);
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(403);
    expect(send).toHaveBeenCalledOnce(); expect(load).toHaveBeenCalledTimes(3);
  });
});

describe("켜 둔 채 앱을 열면", () => {
  it("표를 기다리지 않고 받은 인자 그대로 원래 함수를 바로 부른다", async () => {
    start(neverLoads);
    for (const [method, url] of [...BLOCKED, ...NEVER_HELD.map(([, ...request]) => request)]) {
      send.mockClear();
      const init: RequestInit = { method, headers: { "X-Test": "1" } }; const answer = Promise.resolve(Response.json({}));
      send.mockReturnValueOnce(answer);
      expect(fetch(url, init)).toBe(answer);
      expect(send).toHaveBeenCalledOnce(); expect(send.mock.calls[0]?.[0]).toBe(url); expect(send.mock.calls[0]?.[1]).toBe(init);
      expect(send.mock.contexts[0]).toBe(globalThis);
    }
    expect(document.documentElement.hasAttribute("data-generative-ai")).toBe(false);
  });

  it("표는 첫 화면이 뜬 뒤에 받고, 그때부터는 끄는 순간 기다리던 답을 끊는다", async () => {
    vi.useFakeTimers();
    const load = vi.fn(loadGuard); start(load);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledOnce(); vi.useRealTimers();
    await vi.waitFor(async () => {
      send.mockClear(); await fetch("/api/studio-ai/chat", POST);
      expect(send.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    });
    send.mockImplementation((_input, init) => new Promise((_resolve, reject) => { init?.signal?.addEventListener("abort", () => { reject(init.signal?.reason); }); }));
    const waiting = expect(fetch("/api/studio-ai/chat", POST)).rejects.toMatchObject({ code: "GENERATIVE_AI_OFF" });
    // 다른 탭에서 껐다.
    localStorage.setItem(KEY, "off"); window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue: "off" }));
    await waiting;
    expect(document.documentElement.getAttribute("data-generative-ai")).toBe("off");
    send.mockClear();
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it("표를 받지 못한 탭도 다른 탭에서 끄면 AI 요청을 내보내지 않는다", async () => {
    vi.useFakeTimers();
    const load = vi.fn(loadGuard).mockRejectedValueOnce(new TypeError("offline")); start(load);
    await vi.advanceTimersByTimeAsync(1_000); vi.useRealTimers();
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(200);
    localStorage.setItem(KEY, "off");
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(403);
    expect(send).toHaveBeenCalledOnce();
  });

  it("저장하지 못하고 이 탭에서만 껐어도 붙잡는다", async () => {
    start(loadGuard);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    const { setGenerativeAiOn } = await import("./generative-ai-switch");
    expect(setGenerativeAiOn(false)).toBe(false);
    expect((await fetch("/api/studio-ai/chat", POST)).status).toBe(403);
    expect(send).not.toHaveBeenCalled(); vi.restoreAllMocks();
  });
});
