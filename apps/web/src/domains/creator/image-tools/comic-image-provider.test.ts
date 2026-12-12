import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import type { UserAiConnection } from "@/shared/ai/user-ai-types";
import { createStudioAiComicDirectorSession } from "../ai/studio-ai-comic-director-session";
import { decodeHistory } from "./comic-image-history";
import { reviewComicResult } from "./comic-image-review";
import { runComicImage, type ComicOptions } from "./comic-image-task";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const options: ComicOptions = {
  toolId: "manga-background", prompt: "서점", source: "data:image/png;base64," + png, references: [],
  size: "1024x1024", style: "", option: "", rotation: 0, tilt: 0, zoom: 1, density: 45,
  sourceLanguage: "ko", targetLanguage: "en",
};
function connection(id: string, priority: number): UserAiConnection {
  return {
    id, label: id, priority, apiKey: "fixture-key-" + id, baseUrl: "https://" + id + ".test/tenant/private",
    imageModel: id + "-image", textModel: "", costPolicy: "user-funded-byok", paidAutoUse: true,
    imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  };
}
beforeEach(() => {
  resetFreeAiRuntimeBudget();
  setUserAiConfiguration({
    version: 1, connections: [connection("first", 1), connection("second", 2)],
    assignments: { text: null, image: "first", inference: null, "three-d": null },
    routing: { mode: "priority", allowPaidFallback: true, managedPoolPriority: 50, serverProviderOrder: [] },
  });
  // Node에서는 브라우저의 디코딩 완료만 흉내 내고 파일 형식과 크기 검사는 그대로 거친다.
  vi.stubGlobal("Image", class {
    naturalWidth = 1;
    naturalHeight = 1;
    onload?: () => void;
    set src(_value: string) { this.onload?.(); }
    removeAttribute = vi.fn();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  lockUserAi(false);
  resetFreeAiRuntimeBudget();
});

it.each([
  { toolId: "manga-background", status: 429, action: "generated", endpoint: "generations" },
  { toolId: "line-art-extract", status: 401, action: "edited", endpoint: "edits" },
])("$toolId 요청이 $status 이후 성공한 연결의 출처만 기록과 컷에 남긴다", async ({ toolId, status, action, endpoint }) => {
  const fetchMock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: "limit" }, { status }))
    .mockResolvedValueOnce(Response.json({ data: [{ b64_json: png }], model: "untrusted/session/path" }));
  vi.stubGlobal("fetch", fetchMock);
  const result = await runComicImage({ ...options, toolId }, new AbortController().signal);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["first", "second"].map(id =>
    "https://" + id + ".test/tenant/private/images/" + endpoint));
  const source = { action, provider: "second.test", model: "second-image", transport: "byok", createdAt: expect.any(String) };
  expect(result.provenance).toEqual(source);
  const item = { ...result, title: "서점", id: "shelf", createdAt: new Date().toISOString() };
  const [saved] = decodeHistory(JSON.stringify([item]));
  if (!saved) throw Error("기록 없음");
  expect(saved.provenance).toEqual(source);
  const scene = reviewComicResult(createStudioAiComicDirectorSession(), saved, -1).scenes?.[0];
  expect(scene?.imageProvenance).toEqual(source);
  expect(scene?.imageCandidates?.[0]?.imageProvenance).toEqual(source);
});

it("처리 여부가 불분명한 오류는 다른 공급자에게 재전송하지 않는다", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: "unavailable" }, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(runComicImage(options, new AbortController().signal)).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
