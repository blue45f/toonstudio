import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_AI_DEFAULT_SETTINGS, generateBackgroundImage, generateConsistentCharacterImage, generateImageWithRoleReferences } from "../studio-ai-client";
import { buildCharacterCanonSheet } from "./studio-character-canon";
import { compileCanonScenePrompt } from "./studio-character-canon-prompt";

const unified = vi.hoisted(() => ({
  json: vi.fn<typeof import("@/shared/ai/user-ai-transport").userAiLegacyJson>(),
  form: vi.fn<typeof import("@/shared/ai/user-ai-transport").userAiLegacyForm>(),
}));
vi.mock("@/shared/ai/user-ai-transport", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/shared/ai/user-ai-transport")>(),
  userAiLegacyJson: unified.json, userAiLegacyForm: unified.form,
}));

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVwAAAABJRU5ErkJggg==";
const sheet = buildCharacterCanonSheet({ name: "유진", appearance: "검은 단발", outfit: "파란 외투", tags: [],
  referenceImage: null, referenceSource: null, referenceLabel: null,
  writingGuide: { sourceId: "royal_editor", label: "첨삭하는 인물", speechEndings: ["~군요"], sampleLines: ["반가워요."], forbiddenLines: ["금지 대사를 생략하지 않는다."], visualDirection: "마지막 행동도 유지: 편지를 접는다." } });
const prompt = compileCanonScenePrompt("x".repeat(1_800), [sheet]);
const fetchImage = vi.fn<typeof fetch>();
const promptFromBody = (body: unknown): unknown => (
  body && typeof body === "object" && "prompt" in body ? body.prompt : undefined
);

beforeEach(() => {
  vi.clearAllMocks();
  const payload = { data: [{ b64_json: "aGVsbG8=" }] };
  fetchImage.mockImplementation(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetchImage);
  unified.json.mockResolvedValue(payload); unified.form.mockResolvedValue(payload);
});
afterEach(() => vi.unstubAllGlobals());

describe.each(["byok", "unified"] as const)("%s 이미지 클라이언트의 캐논 원문", transport => {
  it.each(["background", "character", "roles"] as const)("%s 요청이 전체 가이드와 끝부분을 그대로 전송한다", async mode => {
    const settings = { ...STUDIO_AI_DEFAULT_SETTINGS, apiKey: "fixture-key", baseUrl: "https://image-fixture.example.test/v1", imageModel: "fixture-image",
      ...(transport === "unified" ? { routeId: "fixture-route" } : {}) };
    const result = mode === "background" ? await generateBackgroundImage(settings, prompt)
      : mode === "character" ? await generateConsistentCharacterImage(settings, image, prompt)
      : await generateImageWithRoleReferences(settings, [{ referenceId: "hero", role: "character", dataUrl: image }], prompt);
    expect(result.ok).toBe(true);
    let submitted: unknown;
    if (transport === "unified") {
      if (mode === "background") submitted = promptFromBody(unified.json.mock.calls[0]?.[1]);
      else submitted = unified.form.mock.calls[0]?.[0].get("prompt");
      expect(fetchImage).not.toHaveBeenCalled();
    } else {
      const body = fetchImage.mock.calls[0]?.[1]?.body;
      submitted = body instanceof FormData ? body.get("prompt") : promptFromBody(JSON.parse(String(body)));
      expect(fetchImage).toHaveBeenCalledOnce();
    }
    expect(prompt.length).toBeGreaterThan(2_000);
    expect(submitted).toEqual(expect.stringContaining(prompt));
    expect(submitted).toEqual(expect.stringContaining("마지막 행동도 유지: 편지를 접는다."));
  });
});
