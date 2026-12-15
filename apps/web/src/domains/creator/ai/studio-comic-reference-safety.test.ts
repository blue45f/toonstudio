import { beforeEach, expect, it, vi } from "vitest";
import { generateFreeServerBackgroundImage, generateFreeServerReferenceImage } from "./studio-ai-free-image";
import { buildCharacterCanonSheet } from "./canon/studio-character-canon";
import { compileCanonScenePrompt } from "./canon/studio-character-canon-prompt";

const mocks = vi.hoisted(() => ({ prepare: vi.fn(), image: vi.fn(), text: vi.fn() }));
vi.mock("./studio-ai-free-image-reference", () => ({ prepareStudioFreeImageReference: mocks.prepare }));
vi.mock("../workspace/server-ai-client", () => ({
  STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH: 2_000,
  completeStudioServerText: mocks.text, generateStudioServerFreeImage: mocks.image,
}));
const reference = { referenceId: "hero", role: "character" as const, dataUrl: "data:image/png;base64,aGVybw==" };
const options = { maxReferences: 4, maxEdge: 512, requireAllReferences: true };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.prepare.mockResolvedValue({ contentType: "image/png", base64: "aGVybw==" });
  mocks.image.mockResolvedValue({ ok: true, data: { dataUrl: "data:image/png;base64,bmV3", width: 1024, height: 1024, model: "test" } });
});

it("참조를 읽지 못하면 참조 없는 그림으로 바꿔 요청하지 않는다", async () => {
  mocks.prepare.mockResolvedValueOnce(null);
  expect(await generateFreeServerReferenceImage("A hero at a doorway", [reference], options)).toMatchObject({ ok: false, code: "invalid_input" });
  expect(mocks.image).not.toHaveBeenCalled(); expect(mocks.text).not.toHaveBeenCalled();
});

it("참조 수가 모델 한도를 넘으면 일부만 보내지 않는다", async () => {
  const references = Array.from({ length: 5 }, (_, index) => ({ ...reference, referenceId: String(index) }));
  expect(await generateFreeServerReferenceImage("A hero", references, options)).toMatchObject({ ok: false, code: "invalid_input" });
  expect(mocks.prepare).not.toHaveBeenCalled(); expect(mocks.image).not.toHaveBeenCalled();
});

it("참조 범례를 포함한 프롬프트가 한도를 넘으면 원문 절삭 없이 중단한다", async () => {
  const prompt = "x".repeat(1_950);
  const result = await generateFreeServerReferenceImage(prompt, [reference], options);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", error: expect.stringContaining("2,000") });
  expect(mocks.image).not.toHaveBeenCalled();
  expect(await generateFreeServerBackgroundImage("x".repeat(2_001), { preservePrompt: true })).toMatchObject({ ok: false });
  expect(mocks.image).not.toHaveBeenCalled();
});

it("유효한 참조를 모두 보내고 긴 참조 이름도 임의로 자르지 않는다", async () => {
  const label = "l".repeat(100);
  expect(await generateFreeServerReferenceImage("A hero at a doorway", [{ ...reference, label }], options)).toMatchObject({ ok: true, data: { referenceCount: 1 } });
  expect(mocks.image.mock.calls[0]?.[0]).toMatchObject({ prompt: expect.stringContaining(label), references: [{ contentType: "image/png", base64: "aGVybw==" }] });
});

it.each(["background", "reference"] as const)("캐논 가이드를 번역한 %s 요청이 최종 2000자 한도를 넘으면 이미지 요청 전에 알린다", async mode => {
  const prompt = compileCanonScenePrompt("편지를 읽는 장면", [buildCharacterCanonSheet({
    name: "유진", appearance: "검은 단발", outfit: "", tags: [], referenceImage: null, referenceSource: null, referenceLabel: null,
    writingGuide: { sourceId: "source", label: "말투 유형", speechEndings: ["~군요"], sampleLines: ["반가워요."], forbiddenLines: ["피할 표현"], visualDirection: "편지에 밑줄을 긋는다." },
  })]);
  mocks.text.mockResolvedValue({ ok: true, data: { content: "x".repeat(2_001) } });
  const result = mode === "background" ? await generateFreeServerBackgroundImage(prompt, { preservePrompt: true })
    : await generateFreeServerReferenceImage(prompt, [reference], options);
  expect(result).toMatchObject({ ok: false, code: "invalid_input", error: expect.stringContaining("2,000") });
  expect(mocks.text.mock.calls[0]?.[0].user).toBe(prompt);
  expect(mocks.image).not.toHaveBeenCalled();
});
