import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateStudioServerFreeImage } from "../../workspace/server-ai-client";
import { colorizeLineArt, STUDIO_AI_DEFAULT_SETTINGS } from "../studio-ai-client";
import { composeColorizeContextPrompt } from "../studio-ai-context-prompt";
import { freeImageEnglishPrompt } from "../studio-ai-free-image";
import { colorizeLineArtWithFreeImage, composeStudioFreeColorizePrompt, type StudioFreeColorizeImageIo } from "../studio-ai-free-image-colorize";
import { applyReferencePalettePrompt, parseReferencePalettePrompt } from "./studio-reference-palette";

vi.mock("../../workspace/server-ai-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../workspace/server-ai-client")>(),
  generateStudioServerFreeImage: vi.fn(),
}));
vi.mock("../studio-ai-free-image", () => ({ freeImageEnglishPrompt: vi.fn() }));

const regions = Array.from({ length: 16 }, (_, index) => ({
  region: "region_" + index + "_long_name",
  color: "#" + (index * 3217).toString(16).padStart(6, "0"),
}));
const SOURCE = "data:image/png;base64,bGluZS1hcnQ=";
const RESULT = "data:image/png;base64,Y29sb3JlZA==";
const io: StudioFreeColorizeImageIo = {
  inspect: async () => ({ width: 400, height: 400, painted: false }),
  squareReference: async () => "c3F1YXJl",
  compose: async () => RESULT,
};

function prompt() {
  const applied = applyReferencePalettePrompt("선화를 유지하고 채색", regions);
  if (!applied.ok) throw new Error(applied.error);
  return composeColorizeContextPrompt({ basePrompt: applied.value });
}

beforeEach(() => {
  vi.mocked(generateStudioServerFreeImage).mockResolvedValue({
    ok: true, data: { dataUrl: RESULT, width: 1024, height: 1024, model: "test-image-model", provider: "test-provider" },
  });
  vi.mocked(freeImageEnglishPrompt).mockResolvedValue("Translated direction. ".repeat(200));
});
afterEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe("실제 채색 요청까지 참조 배색 보존", () => {
  it("무료 이미지 번역에는 자유 지시만 보내고 16부위 HEX를 서버 요청에 전부 넣는다", async () => {
    const result = await colorizeLineArtWithFreeImage(SOURCE, prompt(), { referenceMaxEdge: 512, io });
    expect(result).toEqual({ ok: true, data: { dataUrl: RESULT } });
    expect(freeImageEnglishPrompt).toHaveBeenCalledWith("선화를 유지하고 채색", undefined);
    const payload = vi.mocked(generateStudioServerFreeImage).mock.calls[0]?.[0];
    expect(payload?.prompt.length).toBeLessThanOrEqual(2_000);
    for (const entry of regions) expect(payload?.prompt).toContain(entry.region + "=" + entry.color);
    expect(payload?.references).toHaveLength(1);
    expect(parseReferencePalettePrompt(payload?.prompt ?? "").ok).toBe(true);
  });

  it("BYOK의 multipart prompt도 같은16부위를 잘라내지 않는다", async () => {
    let postedPrompt: FormDataEntryValue | null = null;
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.body instanceof FormData) postedPrompt = init.body.get("prompt");
      return new Response(JSON.stringify({ data: [{ b64_json: "Y29sb3JlZA==" }] }), { status: 200 });
    }));
    const instruction = prompt();
    const result = await colorizeLineArt({
      ...STUDIO_AI_DEFAULT_SETTINGS,
      baseUrl: "https://api.example.com/v1",
      apiKey: "sk-test-key",
      imageModel: "custom-image-model",
    }, SOURCE, instruction);
    expect(result.ok).toBe(true);
    expect(postedPrompt).toBe(instruction);
    for (const entry of regions) expect(postedPrompt).toContain(entry.region + "=" + entry.color);
  });

  it("망가진 배색 블록은 무료 AI 호출을 하지 않는다", async () => {
    const result = await colorizeLineArtWithFreeImage(SOURCE, "지시\n[Region colors]\nhair=#112233", { referenceMaxEdge: 512, io });
    expect(result.ok).toBe(false);
    expect(generateStudioServerFreeImage).not.toHaveBeenCalled();
    expect(freeImageEnglishPrompt).not.toHaveBeenCalled();
  });

  it("일반 프롬프트의2000자 서버 상한과 선화 보존 지시도 유지한다", () => {
    const compiled = composeStudioFreeColorizePrompt("x".repeat(4_000));
    expect(compiled.length).toBeLessThanOrEqual(2_000);
    expect(compiled).toContain("Keep every line");
  });
});
