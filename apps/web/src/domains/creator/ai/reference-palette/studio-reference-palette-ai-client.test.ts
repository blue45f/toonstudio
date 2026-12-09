import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import type { AssistRoute } from "@/shared/ai/assist/assist-route";
import { runReferencePaletteAi } from "./studio-reference-palette-ai-client";
import { prepareReferencePaletteAiImage } from "./studio-reference-palette-ai-image";
import { ReferencePaletteAiSchema } from "./studio-reference-palette-ai";

const revision = vi.hoisted(() => ({ value: 1 }));
vi.mock("@/shared/ai/user-ai-store", () => ({ getUserAiSnapshot: () => ({ revision: revision.value }) }));
vi.mock("@/shared/ai/assist/assist-transport", () => ({ assistParse: vi.fn() }));
vi.mock("./studio-reference-palette-ai-image", () => ({ prepareReferencePaletteAiImage: vi.fn() }));

const route: AssistRoute = { routeId: "chosen", connectionId: "chosen", label: "Chosen", model: "claude-sonnet-5-5", apiKey: "test-only", revision: 1 };
const regions = [{ region: "hair", color: null }, { region: "skin", color: null }];
const image = { mediaType: "image/png" as const, data: "aW1hZ2U=", width: 256, height: 512 };
const message: Anthropic.Message = {
  id: "test-message", type: "message", role: "assistant", model: "actual-test-model",
  content: [], stop_reason: "end_turn", stop_sequence: null,
  container: null, diagnostics: null, stop_details: null,
  usage: {
    input_tokens: 10, output_tokens: 10, cache_creation_input_tokens: null, cache_read_input_tokens: null,
    cache_creation: null, inference_geo: null, output_tokens_details: null, server_tool_use: null, service_tier: null, speed: null,
  },
};
const file = new File(["reference"], "reference.png", { type: "image/png" });
const input = () => ({ file, regions, route, signal: new AbortController().signal });

beforeEach(() => {
  revision.value = 1;
  vi.mocked(prepareReferencePaletteAiImage).mockResolvedValue(image);
  vi.mocked(assistParse).mockResolvedValue({ message, parsed: { colors: [{ region: "hair", hex: "#AABBCC" }] } });
});
afterEach(() => vi.clearAllMocks());

describe("선택한 연결로 AI 부위색 요청", () => {
  it("참조 이미지와 현재 부위를 구조화 요청에 넣고 실제 모델과 검증한 색만 반환한다", async () => {
    const request = input();
    const result = await runReferencePaletteAi(request);
    expect(result).toEqual({ regions: [{ region: "hair", color: "#aabbcc" }], model: "actual-test-model" });
    const call = vi.mocked(assistParse).mock.calls[0];
    expect(call?.[0]).toBe(route);
    expect(call?.[1].model).toBe(route.model);
    expect(call?.[1].system).toContain('["hair","skin"]');
    expect(call?.[1].messages[0]?.content).toEqual([{ type: "image", source: { type: "base64", media_type: "image/png", data: "aW1hZ2U=" } }]);
    expect(call?.[2]).toBe(ReferencePaletteAiSchema);
    expect(call?.[3]?.signal).toBe(request.signal);
    expect(call?.[3]?.budgetOverride).toBeUndefined();
    expect(call?.[3]?.capUsd).toBeGreaterThan(0);
  });
  it("관리형 연결도 명시 전달된 경우에만 동일 전송 계약을 사용한다", async () => {
    const managed = { ...route, routeId: "toonstudio:managed", managed: true, apiKey: "" };
    await runReferencePaletteAi({ ...input(), route: managed });
    expect(vi.mocked(assistParse).mock.calls[0]?.[0]).toBe(managed);
  });
  it("알 수 없는 부위는 성공 응답이어도 적용하지 않는다", async () => {
    vi.mocked(assistParse).mockResolvedValueOnce({ message, parsed: { colors: [{ region: "unknown", hex: "#112233" }] } });
    await expect(runReferencePaletteAi(input())).rejects.toMatchObject({ code: "aiInvalidResult" });
    expect(assistParse).toHaveBeenCalledTimes(1);
  });
  it("이미지 준비 중 연결 리비전이 바뀌면 API를 호출하지 않는다", async () => {
    vi.mocked(prepareReferencePaletteAiImage).mockImplementationOnce(async () => { revision.value = 2; return image; });
    await expect(runReferencePaletteAi(input())).rejects.toMatchObject({ code: "aiConnectionRequired" });
    expect(assistParse).not.toHaveBeenCalled();
  });
  it("취소·미설정은 API를 호출하지 않는다", async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(runReferencePaletteAi({ ...input(), signal: abort.signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(runReferencePaletteAi({ ...input(), route: { ...route, apiKey: "" } })).rejects.toMatchObject({ code: "aiConnectionRequired" });
    expect(assistParse).not.toHaveBeenCalled();
  });
  it("실패한 제공자를 다른 모델이나 연결로 자동 재시도하지 않는다", async () => {
    vi.mocked(assistParse).mockRejectedValueOnce(new Error("provider rejected"));
    await expect(runReferencePaletteAi(input())).rejects.toThrow("provider rejected");
    expect(assistParse).toHaveBeenCalledTimes(1);
  });
});
