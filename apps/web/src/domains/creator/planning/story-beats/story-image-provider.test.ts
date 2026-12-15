// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAiResolvedImageReference } from "../../ai/studio-ai-reference-images";
import type { StoryImageRequest } from "./story-image-generation";
import { generateStoryImage } from "./story-image-provider";

const mock = vi.hoisted(() => ({ userId: "test-user" as string | null, routes: [] as object[], configuration: {}, background: vi.fn(), references: vi.fn(), server: vi.fn(), status: vi.fn(), decode: vi.fn(), prepare: vi.fn(), quota: null as { userRemaining: number } | null }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => mock.userId }));
vi.mock("@/shared/ai/user-ai-store", () => ({ getUserAiSnapshot: () => ({ configuration: mock.configuration }) }));
vi.mock("../../ai/studio-ai-personal-image-route", () => ({ studioPersonalImageRoutes: () => mock.routes }));
vi.mock("../../ai/studio-ai-client", () => ({ generateBackgroundImage: mock.background, generateImageWithRoleReferences: mock.references }));
vi.mock("../../workspace/server-ai-client", () => ({ getStudioServerAiStatusQuiet: mock.status, readStudioServerFreeImageQuota: () => mock.quota, generateStudioServerFreeImage: mock.server, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH: 4000 }));
vi.mock("../../ai/studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: mock.prepare }));
vi.mock("./story-image-raster", () => ({ decodeStoryImage: mock.decode, assertStoryImageNotAborted: (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException("Aborted", "AbortError"); } }));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const route = { baseUrl: "https://image.example/v1", apiKey: "fixture-not-a-secret", imageModel: "gpt-image-1", textModel: "text", imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions", routeId: "selected-route" };
const request = (references: readonly StudioAiResolvedImageReference[] = []): StoryImageRequest => ({ kind: "cut", targetId: "c1", projectId: "p", prompt: "Draw a room", inputFingerprint: "fp", references });
const reference: StudioAiResolvedImageReference = { referenceId: "ref", role: "style", dataUrl: png };
beforeEach(() => {
  vi.clearAllMocks(); mock.routes = [route]; mock.userId = "test-user"; mock.configuration = {}; mock.quota = null;
  mock.decode.mockResolvedValue({ width: 1, height: 1 });
  mock.background.mockResolvedValue({ ok: true, data: { dataUrl: png, width: 1024, height: 1024, model: "actual-model" } });
  mock.references.mockResolvedValue({ ok: true, data: { dataUrl: png } });
  mock.status.mockResolvedValue({ images: { configured: true, references: { configured: true, maxReferences: 4, maxEdge: 512 } } });
  mock.prepare.mockResolvedValue({ contentType: "image/jpeg", base64: "prepared" });
  mock.server.mockResolvedValue({ ok: true, data: { dataUrl: png, width: 1024, height: 1024, model: "server-model", provider: "server-provider" } });
});

describe("실제 이미지 경로의 실패·참조 보호", () => {
  it("사용자가 선택한 개인 모델과 원본prompt를 보내고 실제 해독 치수로 기록한다", async () => {
    const image = await generateStoryImage(request(), new AbortController().signal);
    expect(mock.background.mock.calls[0]?.[0]).toEqual({ ...route, routeId: undefined });
    expect(image).toMatchObject({ width: 1, height: 1, model: "actual-model", inputFingerprint: "fp", provider: "image.example", prompt: "Draw a room" });
    expect(mock.server).not.toHaveBeenCalled();
  });
  it("역할 참조를 모두 기존 실제 이미지 편집 클라이언트에 전달한다", async () => {
    await generateStoryImage(request([reference]), new AbortController().signal);
    expect(mock.references.mock.calls[0]?.[1]).toEqual([reference]); expect(mock.background).not.toHaveBeenCalled();
  });
  it("공급자 오류는 실패로 전달하고 다른 유료 요청이나 무참조 생성으로 재시도하지 않는다", async () => {
    mock.references.mockResolvedValueOnce({ ok: false, error: "provider rejected" });
    await expect(generateStoryImage(request([reference]), new AbortController().signal)).rejects.toThrow("provider rejected");
    expect(mock.references).toHaveBeenCalledTimes(1); expect(mock.background).not.toHaveBeenCalled(); expect(mock.server).not.toHaveBeenCalled();
  });
  it("참조를 받지 않는 개인 모델은 API 호출 전에 거부한다", async () => {
    mock.routes = [{ ...route, imageModel: "dall-e-3" }];
    await expect(generateStoryImage(request([reference]), new AbortController().signal)).rejects.toThrow(/참조/);
    expect(mock.references).not.toHaveBeenCalled(); expect(mock.background).not.toHaveBeenCalled();
  });
  it("서버 참조 준비 실패를 이미지 누락으로 숨기지 않는다", async () => {
    mock.routes = []; mock.prepare.mockResolvedValueOnce(null);
    await expect(generateStoryImage(request([reference]), new AbortController().signal)).rejects.toThrow(/준비에 실패/);
    expect(mock.server).not.toHaveBeenCalled();
  });
  it("서버 한도를 넘는 참조와 긴prompt는 자동 잘라내기 전에 거부한다", async () => {
    mock.routes = []; mock.status.mockResolvedValueOnce({ images: { configured: true, references: { configured: true, maxReferences: 0, maxEdge: 512 } } });
    await expect(generateStoryImage(request([reference]), new AbortController().signal)).rejects.toThrow(/한도/);
    await expect(generateStoryImage({ ...request(), prompt: "x".repeat(4001) }, new AbortController().signal)).rejects.toThrow(/너무 길/);
    expect(mock.server).not.toHaveBeenCalled();
  });
  it("설정 변경·로그아웃·취소가 발생하면 이미 생성된 응답도 성공으로 반환하지 않는다", async () => {
    mock.background.mockImplementationOnce(async () => { mock.configuration = { changed: true }; return { ok: true, data: { dataUrl: png, model: "model" } }; });
    await expect(generateStoryImage(request(), new AbortController().signal)).rejects.toThrow(/설정이 바뀌어/);
    mock.routes = []; mock.userId = null;
    await expect(generateStoryImage(request(), new AbortController().signal)).rejects.toThrow(/로그인/);
    const controller = new AbortController(); controller.abort();
    await expect(generateStoryImage(request(), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(mock.server).not.toHaveBeenCalled();
  });
});
