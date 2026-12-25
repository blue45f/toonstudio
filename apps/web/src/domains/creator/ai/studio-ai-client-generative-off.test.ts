/**
 * 작가가 경로까지 직접 적은 서버는 주소만 봐서는 AI인지 알 수 없다. 요청을 막는 겹 없이도 이 클라이언트가
 * 스스로 «꺼 두었는지»를 확인하는지 본다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import { convertImageToAnimeStyle, generateBackgroundImage, generateScenarioScenes, STUDIO_AI_DEFAULT_SETTINGS, type StudioAiSettings } from "./studio-ai-client";
import { repairStudioAiComicImageRegion, type StudioAiComicRepairImageIo } from "./studio-ai-comic-director-media";

const OWN_SERVER: StudioAiSettings = {
  ...STUDIO_AI_DEFAULT_SETTINGS, baseUrl: "https://draw.example", apiKey: "own-key", imageModel: "own-image", textModel: "own-text",
  imageGenerationPath: "/draw", imageEditPath: "/redraw", chatCompletionsPath: "/talk",
};
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+X8hAAAAAAElFTkSuQmCC";
const pixels = () => ({ width: 1, height: 1, pixels: new Uint8ClampedArray([255, 255, 255, 255]) });
const io: StudioAiComicRepairImageIo = { read: async () => pixels(), write: () => PNG };

const network = vi.fn<typeof fetch>();
const REQUESTS = [
  ["배경 그리기", "/draw", (signal?: AbortSignal) => generateBackgroundImage(OWN_SERVER, "옥상", { signal })],
  ["그림체 바꾸기", "/redraw", (signal?: AbortSignal) => convertImageToAnimeStyle(OWN_SERVER, PNG, "", undefined, { signal })],
  ["장면 글 쓰기", "/talk", (signal?: AbortSignal) => generateScenarioScenes(OWN_SERVER, "옥상에서 만난다", { signal })],
  ["영역 다시 그리기", "/redraw", (signal?: AbortSignal) => repairStudioAiComicImageRegion({
    settings: OWN_SERVER, sourceImageDataUrl: PNG, maskDataUrl: PNG, prompt: "손", target: "hands", parentCandidateId: "c1", io, ...(signal ? { signal } : {}),
  })],
] as const;

beforeEach(() => { network.mockReset().mockImplementation(async () => Response.json({})); vi.stubGlobal("fetch", network); });
afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); });

describe("작가가 경로를 직접 적은 서버", () => {
  it.each(REQUESTS)("%s: 꺼 두면 보내지 않고, 주소나 연결 문제가 아니라 꺼 두었다고 답한다", async (_name, _path, run) => {
    setGenerativeAiOn(false);
    expect(await run()).toEqual({ ok: false, code: "http_error", error: generativeAiOffMessage() });
    expect(network).not.toHaveBeenCalled();
  });

  it.each(REQUESTS)("%s: 답을 기다리는 중에 끄면 바로 끊는다", async (_name, _path, run) => {
    network.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => { reject(init.signal?.reason); });
    }));
    const caller = new AbortController();
    const waiting = run(caller.signal);
    await vi.waitFor(() => expect(network).toHaveBeenCalledOnce());
    setGenerativeAiOn(false);
    expect(await waiting).toEqual({ ok: false, code: "http_error", error: generativeAiOffMessage() });
    expect(caller.signal.aborted).toBe(false);
  });

  it.each(REQUESTS)("%s: 켜 두면 전처럼 작가의 서버로 한 번 나가고, 작가가 취소할 수 있다", async (_name, path, run) => {
    await run();
    expect(network).toHaveBeenCalledOnce(); expect(network.mock.calls[0]?.[0]).toBe(`https://draw.example${path}`);
    expect(network.mock.calls[0]?.[1]).toMatchObject({ method: "POST", headers: { Authorization: "Bearer own-key" } });

    network.mockImplementation((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => { reject(init.signal?.reason); });
    }));
    const caller = new AbortController(); const waiting = run(caller.signal);
    await vi.waitFor(() => expect(network).toHaveBeenCalledTimes(2));
    caller.abort();
    expect(await waiting).toMatchObject({ ok: false, code: "network_error", error: expect.stringContaining("취소됐어요") });
  });
});
