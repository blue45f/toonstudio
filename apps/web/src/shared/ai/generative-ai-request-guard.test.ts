import { defaultHttp as ky } from "@/platform/http-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setRuntimeApiBase } from "@/platform/runtime-api-base";

import { guardGenerativeAiRequests } from "./generative-ai-request-guard";
import { GENERATIVE_API_ROUTES, GENERATIVE_PROVIDER_HOSTS } from "./generative-ai-request-policy";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "./generative-ai-switch";

const PAGE = "https://www.toonstudio.cloud";
const send = vi.fn<typeof fetch>();
const guarded = guardGenerativeAiRequests(send);

/** 표의 `:id` 자리를 실제 값으로 채운다. */
const routes = (kind: keyof typeof GENERATIVE_API_ROUTES) => GENERATIVE_API_ROUTES[kind].map((route) => {
  const [method = "", path = ""] = route.replace(/:\w+/gu, "item-1").split(" ");
  return [method, `/api${path}`] as const;
});

const PROVIDER_REQUESTS = [
  ...[...GENERATIVE_PROVIDER_HOSTS.answer, ...GENERATIVE_PROVIDER_HOSTS.submission].map((host) => `https://${host}/v1/anything`),
  "https://ws-1.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions",
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
  "https://queue.fal.run/fal-ai/flux-lora",
];
const OWN_SERVER_REQUESTS = [
  "chat/completions", "v1/responses", "images/generations", "images/edits", "audio/speech", "videos/generations",
  "v1/messages", "models/any:generateContent", "models/any:streamGenerateContent", "prompt", "upload/image",
].map((path) => `http://192.168.0.7:8000/${path}`);

/** 꺼져 있어도 막으면 안 되는 요청. 저장, 로그인, 결제, 내려받기를 막으면 작가가 원고를 잃는다. */
const ORDINARY_REQUESTS: readonly (readonly [string, string, string])[] = [
  ["원고 저장", "PUT", "/api/studio/projects/p1/document"],
  ["작품 저장", "POST", "/api/creator/works/w1/episodes"],
  ["원고 조각 업로드", "PUT", "/api/creator/uploads/u1/chunks/3"],
  ["에셋 업로드", "POST", "/api/creator/assets"],
  ["로그인", "POST", "/api/auth/login"],
  ["로그인 갱신", "POST", "/api/auth/refresh"],
  ["결제 승인", "POST", "/api/commerce/payments/confirm"],
  ["결제 회사", "POST", "https://api.tosspayments.com/v1/payments/confirm"],
  ["댓글", "POST", "/api/community/posts/1/comments"],
  ["공개 검토 의견", "POST", "/api/production/public-reviews/p1/r1/responses"],
  ["상담원에게 보내기", "POST", "/api/support/conversations/c1/escalate"],
  ["함께 그리기 입장권", "POST", "/api/studio-realtime/tickets"],
  ["정적 파일", "GET", "/assets/studio/brush.png"],
  ["번역 파일", "GET", "/i18n/app/common/ko.json"],
  ["드라이브 업로드", "POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable"],
  ["드롭박스 업로드", "POST", "https://content.dropboxapi.com/2/files/upload"],
  ["원드라이브 업로드", "PUT", "https://graph.microsoft.com/v1.0/me/drive/root:/a.zip:/content"],
  ["영상 변환 도구", "POST", "http://127.0.0.1:47631/v1/jobs"],
  ["설문 응답", "POST", "https://survey.example/api/surveys/app/responses"],
  ["받아쓰기", "POST", "https://api.groq.com/openai/v1/audio/transcriptions"],
  ["받아쓰기 접수", "POST", "https://queue.fal.run/fal-ai/wizper"],
  ["배경 지우기 접수", "POST", "https://queue.fal.run/fal-ai/bria/background/remove"],
  ["접수한 작업 취소", "PUT", "https://queue.fal.run/fal-ai/flux-lora/requests/r1/cancel"],
  ["접수한 작업 확인", "GET", "https://queue.fal.run/fal-ai/flux-lora/requests/r1/status"],
  ["결과 내려받기", "GET", "https://v3.fal.media/files/a.png"],
  ["올린 원고 지우기", "DELETE", "https://generativelanguage.googleapis.com/v1beta/files/f1"],
  ["모델 목록", "GET", "https://api.openai.com/v1/models"],
  ["읽을 수 없는 주소", "POST", "http://[bad"],
];

beforeEach(() => {
  vi.stubGlobal("location", new URL(`${PAGE}/studio`));
  send.mockReset().mockImplementation(async () => Response.json({ ok: true }));
});
afterEach(() => { vi.unstubAllGlobals(); setRuntimeApiBase(""); setGenerativeAiOn(true); });

describe("생성형 AI를 꺼 두었을 때", () => {
  beforeEach(() => { setGenerativeAiOn(false); });

  it.each([...routes("answer"), ...routes("submission")])("우리 서버의 %s %s 를 보내지 않고 이유를 돌려준다", async (method, path) => {
    for (const input of [path, new URL(path, PAGE), new Request(PAGE + path, { method, body: "{}" })]) {
      const response = await guarded(input, input instanceof Request ? undefined : { method, body: "{}" });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: "GENERATIVE_AI_OFF", message: generativeAiOffMessage() });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it.each([...PROVIDER_REQUESTS, ...OWN_SERVER_REQUESTS])("%s 로 보내지 않고, 키가 거절된 것처럼 보이는 응답도 만들지 않는다", async (url) => {
    await expect(guarded(url, { method: "POST", body: "{}" })).rejects.toBeInstanceOf(GenerativeAiOffError);
    await expect(guarded(new Request(url, { method: "POST", body: "{}" }))).rejects.toBeInstanceOf(GenerativeAiOffError);
    expect(send).not.toHaveBeenCalled();
  });

  it("주소가 다른 API 서버로 가는 요청도 길로 알아본다", async () => {
    setRuntimeApiBase("https://api.toonstudio.cloud");
    expect((await guarded("https://api.toonstudio.cloud/api/studio-ai/chat", { method: "POST" })).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
    await guarded("https://api.toonstudio.cloud/api/production/public-reviews/p1/r1/responses", { method: "POST" });
    expect(send).toHaveBeenCalledOnce();
  });

  it.each(routes("open"))("저장, 확인, 내려받기, 취소, 계산인 %s %s 는 그대로 지나간다", async (method, path) => {
    const init = { method, body: "{}" };
    await guarded(path, init);
    expect(send.mock.calls).toEqual([[path, init]]);
  });

  it.each(ORDINARY_REQUESTS)("%s(%s %s)은 받은 그대로 지나간다", async (_name, method, url) => {
    const init: RequestInit = method === "GET" ? { method } : { method, body: "원고" };
    const response = Response.json({ saved: true });
    send.mockResolvedValueOnce(response);
    expect(await guarded(url, init)).toBe(response);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]?.[0]).toBe(url);
    expect(send.mock.calls[0]?.[1]).toBe(init);
  });

  it("다시 켜면 같은 요청이 나간다", async () => {
    setGenerativeAiOn(true);
    expect((await guarded("/api/studio-ai/chat", { method: "POST" })).status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
  });
});

describe("생성형 AI를 켜 두었을 때", () => {
  it.each([...ORDINARY_REQUESTS, ...routes("open").map((route) => ["여는 길", ...route] as const), ...routes("submission").map((route) => ["접수", ...route] as const)])(
    "%s(%s %s)은 받은 인자 그대로 원래 함수를 한 번 부른다", async (_name, method, url) => {
      const init: RequestInit = { method, headers: { "X-Test": "1" } };
      const answer = Promise.resolve(Response.json({}));
      send.mockReturnValueOnce(answer);
      expect(guarded(url, init)).toBe(answer);
      expect(send).toHaveBeenCalledOnce();
      expect(send.mock.calls[0]?.[0]).toBe(url);
      expect(send.mock.calls[0]?.[1]).toBe(init);
      expect(send.mock.contexts[0]).toBe(globalThis);
      await answer;
    });

  it("설정 없이 부르면 설정 없이 부른다", async () => {
    await guarded("/data/titles.json");
    expect(send.mock.calls).toEqual([["/data/titles.json"]]);
  });

  it("답을 기다리는 AI 요청은 취소 신호만 더해 한 번 나간다", async () => {
    const body = JSON.stringify({ prompt: "장면" });
    const init: RequestInit = { method: "POST", headers: { "Idempotency-Key": "k" }, body, credentials: "include", redirect: "error", cache: "no-store" };
    await guarded("/api/studio-ai/chat", init);
    expect(send).toHaveBeenCalledOnce();
    const [input, sent] = send.mock.calls[0] ?? [];
    expect(input).toBe("/api/studio-ai/chat");
    const { signal, ...rest } = sent ?? {};
    expect(rest).toEqual(init);
    expect(signal?.aborted).toBe(false);
  });

  it("Request로 부른 AI 요청도 방법, 머리말, 본문, 보낸 곳을 그대로 지킨다", async () => {
    const request = new Request("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { Authorization: "Bearer k" }, body: "{\"a\":1}", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    });
    await guarded(request);
    const [input, init] = send.mock.calls[0] ?? [];
    expect(input).toBe(request);
    const received = new Request(input ?? "", init);
    for (const key of ["method", "url", "credentials", "redirect", "cache", "referrer", "referrerPolicy"] as const) expect(received[key]).toBe(request[key]);
    expect(received.headers.get("authorization")).toBe("Bearer k");
    expect(await received.text()).toBe("{\"a\":1}");
  });

  it("앱의 API 클라이언트(ky)로 불러도 본문까지 한 번 나가고, 끄면 나가지 않는다", async () => {
    vi.stubGlobal("fetch", guarded);
    const bodies: string[] = [];
    send.mockImplementation(async (input, init) => { bodies.push(await new Request(input, init).text()); return Response.json({ ok: true }); });
    const post = () => ky.post(`${PAGE}/api/studio-ai/chat`, { json: { user: "안녕" }, retry: 0, throwHttpErrors: false });
    expect(await (await post()).json()).toEqual({ ok: true });
    expect(bodies).toEqual(["{\"user\":\"안녕\"}"]);
    setGenerativeAiOn(false);
    expect((await post()).status).toBe(403);
    expect(bodies).toHaveLength(1);
    await ky.put(`${PAGE}/api/studio/projects/p1/document`, { json: { page: 1 } });
    expect(bodies).toEqual(["{\"user\":\"안녕\"}", "{\"page\":1}"]);
  });
});

describe("보내는 중에 끄면", () => {
  /** 신호가 울려야 끝나는 요청. 브라우저처럼 신호의 이유로 거절한다. */
  function untilAborted(signals: AbortSignal[]) {
    send.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) return;
      signals.push(signal);
      signal.addEventListener("abort", () => { reject(signal.reason); });
    }));
  }

  it("답을 기다리던 요청은 바로 끊고 꺼 두었다고 알린다", async () => {
    const signals: AbortSignal[] = []; untilAborted(signals);
    const caller = new AbortController();
    const waiting = [
      guarded("/api/studio-ai/chat", { method: "POST" }),
      guarded("https://api.openai.com/v1/images/generations", { method: "POST", signal: caller.signal }),
      guarded(new Request("https://my-server.example/v1/chat/completions", { method: "POST", signal: caller.signal })),
    ].map((sent) => expect(sent).rejects.toBeInstanceOf(GenerativeAiOffError));
    setGenerativeAiOn(false);
    await Promise.all(waiting);
    expect(signals).toHaveLength(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(caller.signal.aborted).toBe(false);
  });

  it("브라우저가 이유를 잃고 다른 오류로 거절해도 꺼 두었다고 알린다", async () => {
    send.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => { reject(new TypeError("Failed to fetch")); });
    }));
    const waiting = expect(guarded("/api/studio-ai/chat", { method: "POST" })).rejects.toBeInstanceOf(GenerativeAiOffError);
    setGenerativeAiOn(false);
    await waiting;
  });

  it("작가가 스스로 취소한 것과 연결이 끊긴 것은 원래 오류로 남긴다", async () => {
    const signals: AbortSignal[] = []; untilAborted(signals);
    const caller = new AbortController();
    const cancelled = expect(guarded("/api/studio-ai/chat", { method: "POST", signal: caller.signal })).rejects.toMatchObject({ name: "AbortError" });
    caller.abort();
    await cancelled;
    send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(guarded("/api/studio-ai/chat", { method: "POST" })).rejects.toBeInstanceOf(TypeError);
  });

  it("보내기 시작한 유료 접수는 끊지 않아 영수증이 돌아온다", async () => {
    const caller = new AbortController();
    const receipts = new Map<string, (response: Response) => void>();
    send.mockImplementation((input) => new Promise((resolve) => { receipts.set(String(input), resolve); }));
    const urls = ["https://queue.fal.run/fal-ai/flux-lora", "/api/studio-ai/3d/jobs", "http://127.0.0.1:8188/prompt"];
    const sent = urls.map((url) => guarded(url, { method: "POST", signal: caller.signal }));
    setGenerativeAiOn(false);
    expect(send.mock.calls.every(([, init]) => init?.signal === caller.signal && !init.signal.aborted)).toBe(true);
    for (const url of urls) receipts.get(url)?.(Response.json({ request_id: url }));
    expect(await Promise.all(sent.map(async (response) => (await response).json()))).toEqual(urls.map((url) => ({ request_id: url })));
    await expect(guarded("https://queue.fal.run/fal-ai/flux-lora", { method: "POST" })).rejects.toBeInstanceOf(GenerativeAiOffError);
  });

  it("신호를 합치지 못하는 브라우저에서도 끊는다", async () => {
    vi.stubGlobal("AbortSignal", Object.assign(function AbortSignalWithoutAny() { return undefined; }, { any: undefined }));
    const signals: AbortSignal[] = []; untilAborted(signals);
    const caller = new AbortController();
    const waiting = expect(guarded("/api/studio-ai/chat", { method: "POST", signal: caller.signal })).rejects.toBeInstanceOf(GenerativeAiOffError);
    setGenerativeAiOn(false);
    await waiting;
    expect(signals[0]?.aborted).toBe(true);
  });
});
