import { afterEach, describe, expect, it, vi } from "vitest";

import { setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import { parseNaturalCommandIntent } from "./natural-command-intent-parser";
import { assistAmbiguousNaturalIntentOnDevice } from "./on-device-intent-assist";

describe("on-device-intent-assist (모호할 때만 온디바이스 Gemini Nano 보조)", () => {
  afterEach(() => {
    setGenerativeAiOn(true);
    vi.restoreAllMocks();
  });

  it("결정론 신뢰도가 확실하면 온디바이스 모델을 호출하지 않는다", async () => {
    const create = vi.fn();
    const availability = vi.fn(async () => "available");
    const host = { LanguageModel: { availability, create } };
    const parsed = parseNaturalCommandIntent("인스타 4컷 정사각형 새 원고");

    const res = await assistAmbiguousNaturalIntentOnDevice("인스타 4컷 정사각형 새 원고", parsed, { host });

    expect(res.usedOnDeviceModel).toBe(false);
    expect(res.candidates[0]?.id).toBe("new-sns-4cut-square");
    expect(availability).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("파괴적 명령은 절대 온디바이스 모델에 넘기지 않는다", async () => {
    const create = vi.fn();
    const availability = vi.fn(async () => "available");
    const host = { LanguageModel: { availability, create } };
    const parsed = parseNaturalCommandIntent("원고 전체 삭제해줘");

    const res = await assistAmbiguousNaturalIntentOnDevice("원고 전체 삭제해줘", parsed, { host });

    expect(res.usedOnDeviceModel).toBe(false);
    expect(availability).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("온디바이스 모델이 없거나 unavailable이면 오류·네트워크 없이 결정론 후보로 조용히 폴백한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const parsed = parseNaturalCommandIntent("독자 폰에서 어색한지 한번 쭉 내려보고 싶어");
    expect(parsed.ambiguous).toBe(true);

    const res = await assistAmbiguousNaturalIntentOnDevice("독자 폰에서 어색한지 한번 쭉 내려보고 싶어", parsed, {
      host: {},
    });

    expect(res.usedOnDeviceModel).toBe(false);
    expect(res.candidates).toEqual(parsed.candidates);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("모호한 입력 + Gemini Nano available일 때만 호출하고 허용 목록 ID만 채택한 뒤 세션을 해제한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const destroy = vi.fn();
    const prompt = vi.fn(async () => JSON.stringify({
      intentIds: ["vertical-scroll-preview", "invented-unsafe-id", "guarded-clear-search-history"],
    }));
    const create = vi.fn(async () => ({ prompt, destroy }));
    const host = {
      LanguageModel: {
        availability: vi.fn(async () => "available"),
        create,
      },
    };
    const query = "독자 휴대폰으로 봤을 때 어떤 느낌인지 체크하고 싶어";
    const parsed = parseNaturalCommandIntent(query);
    expect(parsed.ambiguous).toBe(true);

    const res = await assistAmbiguousNaturalIntentOnDevice(query, parsed, { host });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(res.usedOnDeviceModel).toBe(true);
    expect(res.candidates.map((c) => c.id)).toContain("vertical-scroll-preview");
    expect(res.candidates.map((c) => c.id)).not.toContain("invented-unsafe-id");
    expect(res.candidates.map((c) => c.id)).not.toContain("guarded-clear-search-history");
    expect(res.candidates[0]?.source).toBe("on-device-gemini-nano");
  });

  it("온디바이스 모델 prompt가 실패해도 예외 없이 결정론 후보로 폴백하고 세션을 닫는다", async () => {
    const destroy = vi.fn();
    const host = {
      LanguageModel: {
        availability: vi.fn(async () => "available"),
        create: vi.fn(async () => ({
          prompt: vi.fn(async () => { throw new Error("model busy"); }),
          destroy,
        })),
      },
    };
    const query = "완성 전에 상업 저작권 문제 없는지 훑어볼래";
    const parsed = parseNaturalCommandIntent(query);

    const res = await assistAmbiguousNaturalIntentOnDevice(query, parsed, { host });

    expect(res.usedOnDeviceModel).toBe(false);
    expect(res.candidates).toEqual(parsed.candidates);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("생성형 AI 스위치가 꺼져 있으면 온디바이스 모델을 호출하지 않는다", async () => {
    setGenerativeAiOn(false);
    const create = vi.fn();
    const host = {
      LanguageModel: {
        availability: vi.fn(async () => "available"),
        create,
      },
    };
    const query = "독자 휴대폰에서 어색한지 보고 싶어";
    const parsed = parseNaturalCommandIntent(query);

    const res = await assistAmbiguousNaturalIntentOnDevice(query, parsed, { host });

    expect(res.usedOnDeviceModel).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });
});
