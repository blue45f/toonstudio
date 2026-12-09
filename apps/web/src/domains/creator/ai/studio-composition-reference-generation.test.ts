import { describe, expect, it, vi } from "vitest";
import type { StudioAiResult } from "./studio-ai-client";
import type { StudioCompositionGeneratedImage } from "./studio-composition-reference-runtime";
import type { CompositionGenerationRequest } from "./studio-composition-generation-brief";
import { captureStudioCompositionReference, captureStudioCompositionReferenceBundle, runStudioCompositionReferenceGeneration, type StudioCompositionReferenceGenerationInput } from "./studio-composition-reference-generation";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const PROVENANCE = { action: "generated" as const, provider: "images.example", model: "image-fixture", transport: "byok" as const, promptVersion: 1 as const, createdAt: "2026-12-08T18:00:00.000Z" };
const request: CompositionGenerationRequest = {
  version: 1, prompt: "A hero in this camera composition", briefKo: "주인공 구도",
  consistencyKeys: ["hero"], requiresCompositionReference: true, negativePrompt: "captions",
  aspectHint: "square", fallback: "insert-capture-as-is",
};
function deferred<T>() {
  let fulfill: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { fulfill = resolve; });
  return { promise, resolve: (value: T) => fulfill?.(value) };
}
function setup(patch: Partial<StudioCompositionReferenceGenerationInput> = {}) {
  const capture = vi.fn(async () => ({ pngDataUrl: PNG, width: 1, height: 1 }));
  const generate = vi.fn<StudioCompositionReferenceGenerationInput["generate"]>().mockResolvedValue({ ok: true, data: { dataUrl: PNG, aiProvenance: PROVENANCE } });
  const measure = vi.fn(async () => ({ width: 1, height: 1 }));
  const onInsert = vi.fn(() => true);
  const controller = new AbortController();
  const input: StudioCompositionReferenceGenerationInput = { request, capture, generate, measure, onInsert, signal: controller.signal, isCurrent: () => true, ...patch };
  return { input, capture, generate, measure, onInsert, controller };
}

describe("포저 구도 참조 생성", () => {
  it("실제 PNG 캡처 바이트를 method 참조로 넘기고 반환 픽셀을 기존 삽입 콜백에 전달한다", async () => {
    const s = setup();
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: true });
    expect(s.capture).toHaveBeenCalledOnce();
    expect(s.generate).toHaveBeenCalledWith(expect.objectContaining({ role: "method", dataUrl: PNG, referenceId: "composition-capture" }), expect.stringContaining("Avoid: captions"), s.controller.signal);
    expect(s.measure).toHaveBeenCalledWith(PNG, s.controller.signal);
    expect(s.onInsert).toHaveBeenCalledWith({ pngDataUrl: PNG, width: 1, height: 1, aiProvenance: PROVENANCE });
  });

  it("장면이나 저장 상태가 준비되지 않으면 캡처를 시작하지 않는다", async () => {
    const scene = { captureDataUrl: vi.fn(async () => ({ pngDataUrl: PNG, width: 1, height: 1 })) };
    await expect(captureStudioCompositionReference(scene, 2, false)).rejects.toThrow();
    await expect(captureStudioCompositionReference(null, 2, true)).rejects.toThrow();
    expect(scene.captureDataUrl).not.toHaveBeenCalled();
    await captureStudioCompositionReference(scene, 2, true);
    expect(scene.captureDataUrl).toHaveBeenCalledWith(2);
  });

  it("손상된 캡처는 참조 없는 생성으로 바꾸지 않고 요청 전에 거부한다", async () => {
    const s = setup({ capture: async () => ({ pngDataUrl: "data:image/png;base64,broken", width: 1, height: 1 }) });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "capture" });
    expect(s.generate).not.toHaveBeenCalled();
    expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("캡처 실패와 공급자 거절에서 삽입·자동 재시도를 하지 않는다", async () => {
    const s = setup({ capture: async () => { throw new Error("WebGL context lost"); } });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "capture" });
    expect(s.generate).not.toHaveBeenCalled();
    const rejected = setup({ generate: async () => ({ ok: false, code: "network_error", error: "Provider rejected" }) });
    expect(await runStudioCompositionReferenceGeneration(rejected.input)).toEqual({ ok: false, reason: "provider", detail: "Provider rejected" });
    expect(rejected.onInsert).not.toHaveBeenCalled();
  });

  it("이미 취소된 요청은 캡처나 공급자를 호출하지 않는다", async () => {
    const s = setup(); s.controller.abort();
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "cancelled" });
    expect(s.capture).not.toHaveBeenCalled(); expect(s.generate).not.toHaveBeenCalled();
  });

  it("캡처 중 취소하면 늦게 도착한 바이트로 유료 요청을 시작하지 않는다", async () => {
    const pending = deferred<{ pngDataUrl: string; width: number; height: number }>();
    const s = setup({ capture: () => pending.promise });
    const result = runStudioCompositionReferenceGeneration(s.input);
    s.controller.abort();
    expect(await result).toEqual({ ok: false, reason: "cancelled" });
    pending.resolve({ pngDataUrl: PNG, width: 1, height: 1 });
    await Promise.resolve();
    expect(s.generate).not.toHaveBeenCalled();
  });

  it("공급자가 중단을 무시해도 취소를 즉시 마치고 늦은 결과를 버린다", async () => {
    const pending = deferred<StudioAiResult<StudioCompositionGeneratedImage>>();
    const s = setup({ generate: () => pending.promise });
    const result = runStudioCompositionReferenceGeneration(s.input);
    await Promise.resolve(); await Promise.resolve();
    s.controller.abort();
    expect(await result).toEqual({ ok: false, reason: "cancelled" });
    pending.resolve({ ok: true, data: { dataUrl: PNG, aiProvenance: PROVENANCE } });
    await Promise.resolve();
    expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("생성 중 문서·페이지가 바뀌면 삽입 전에 거부한다", async () => {
    let current = true;
    const s = setup({ isCurrent: () => current, generate: async () => { current = false; return { ok: true, data: { dataUrl: PNG, aiProvenance: PROVENANCE } }; } });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "document" });
    expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("호스트의 onInsert false를 성공으로 표시하지 않는다", async () => {
    const s = setup({ onInsert: () => false });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "document" });
  });

  it("결과를 디코딩하지 못하면 원본 캡처로 바꿔 넣지 않는다", async () => {
    const s = setup({ measure: async () => { throw new Error("decode failed"); } });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "output" });
    expect(s.onInsert).not.toHaveBeenCalled();
  });
  it("OpenPose를 명시하면 실제 pose 캡처만 호출하고 원래 장면으로 대체하지 않는다", async () => {
    const scene = { captureDataUrl: vi.fn(), captureOpenPoseDataUrl: vi.fn(async () => ({ pngDataUrl: PNG, width: 1, height: 1 })) };
    const signal = new AbortController().signal;
    await captureStudioCompositionReference(scene, 2, true, signal, "openpose");
    expect(scene.captureOpenPoseDataUrl).toHaveBeenCalledWith(2, { signal });
    expect(scene.captureDataUrl).not.toHaveBeenCalled();
    await expect(captureStudioCompositionReference({ captureDataUrl: scene.captureDataUrl }, 2, true, signal, "openpose")).rejects.toThrow();
    const s = setup({ referenceKind: "openpose" });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: true });
    expect(s.capture).toHaveBeenCalledWith(s.controller.signal);
    expect(s.generate).toHaveBeenCalledWith(expect.objectContaining({ role: "method", referenceId: "composition-openpose", label: "OpenPose COCO 18 pose reference", dataUrl: PNG, guidance: expect.stringContaining("colored skeleton") }), expect.any(String), s.controller.signal);
  });

});

describe("선택한 손 확대 참조를 포함하는 생성", () => {
  const capture = { pngDataUrl: PNG, width: 1, height: 1 };
  it("원래 캡처를 따로 반복하지 않고 원고·손 두 실제 PNG를 함께 전달한다", async () => {
    const captureBundle = vi.fn(async () => ({ primary: capture, hands: capture }));
    const s = setup({ captureBundle, referenceKind: "openpose" });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: true });
    expect(captureBundle).toHaveBeenCalledWith(s.controller.signal); expect(s.capture).not.toHaveBeenCalled();
    expect(s.generate).toHaveBeenCalledWith(expect.objectContaining({ referenceId: "composition-openpose", dataUrl: PNG }),
      expect.any(String), s.controller.signal, [expect.objectContaining({ referenceId: "composition-hands", role: "method", dataUrl: PNG })]);
    expect(s.onInsert).toHaveBeenCalledOnce();
  });

  it("손 PNG가 손상되면 첫 참조만 보내는 생성으로 바꾸지 않는다", async () => {
    const s = setup({ captureBundle: async () => ({ primary: capture, hands: { ...capture, pngDataUrl: "data:image/png;base64,broken" } }) });
    expect(await runStudioCompositionReferenceGeneration(s.input)).toEqual({ ok: false, reason: "capture" });
    expect(s.capture).not.toHaveBeenCalled(); expect(s.generate).not.toHaveBeenCalled(); expect(s.onInsert).not.toHaveBeenCalled();
  });

  it("손 인코딩 중 취소·문서 변경 뒤 늦은 묶음으로 요청하지 않는다", async () => {
    for (const reason of ["cancelled", "document"] as const) {
      const pending = deferred<{ primary: typeof capture; hands: typeof capture }>();
      let current = true;
      const s = setup({ captureBundle: () => pending.promise, isCurrent: () => current });
      const result = runStudioCompositionReferenceGeneration(s.input);
      if (reason === "cancelled") s.controller.abort(); else current = false;
      pending.resolve({ primary: capture, hands: capture });
      expect(await result).toEqual({ ok: false, reason }); expect(s.generate).not.toHaveBeenCalled(); expect(s.onInsert).not.toHaveBeenCalled();
    }
  });

  it("저장 준비·장면 지원·취소를 확인하고 정본 bundle 캡처에 kind와 signal을 전달한다", async () => {
    const captureReferenceBundle = vi.fn(async () => ({ primary: capture, hands: capture }));
    const scene = { captureReferenceBundle }, controller = new AbortController();
    await expect(captureStudioCompositionReferenceBundle(scene, 2, false)).rejects.toThrow();
    await expect(captureStudioCompositionReferenceBundle({}, 2, true)).rejects.toThrow();
    expect(captureReferenceBundle).not.toHaveBeenCalled();
    await captureStudioCompositionReferenceBundle(scene, 2, true, controller.signal, "openpose");
    expect(captureReferenceBundle).toHaveBeenCalledWith(2, "openpose", { signal: controller.signal });
    controller.abort();
    await expect(captureStudioCompositionReferenceBundle(scene, 2, true, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(captureReferenceBundle).toHaveBeenCalledOnce();
  });
});
