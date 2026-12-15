import { describe, expect, it, vi } from "vitest";
import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import { parseStudioColorProofDocument } from "../color/studio-color-proof-document";
import { normalizeStudioEyedropperSettings } from "../color/eyedropper";
import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import { sampleStudioCanvasEyedropper } from "./studio-canvas-eyedropper";
import type { StudioCanvasEyedropperCaptureInput } from "./studio-canvas-eyedropper-source";
import type { StudioCanvasEyedropperCompatibilityInput } from "./studio-canvas-eyedropper-compatibility";
import { eyedropperCapture, eyedropperPage, eyedropperScope } from "./studio-canvas-eyedropper-test-fixture";
import { eyedropperSurface } from "./studio-canvas-eyedropper-surface-test-fixture";

function request() {
  return { scope: eyedropperScope(), settings: normalizeStudioEyedropperSettings(),
    point: { x: 20, y: 20 }, signal: new AbortController().signal, surface: eyedropperSurface() };
}
const captureBlue = async (input: StudioCanvasEyedropperCaptureInput) => eyedropperCapture([0, 68, 204, 128], input.plan);
const captureDisplay = (input: StudioCanvasEyedropperCompatibilityInput) => eyedropperCapture([102, 51, 102, 255], input.plan);

describe("표시 상태와 저장 설정을 구분하는 채집", () => {
  it("닫힌 타임라인 설정은 문서에 보존하고 정본 읽기 투영에서만 제외한다", async () => {
    const input = request();
    const timeline = createEmptyAnimationTimelineDoc();
    input.scope = eyedropperScope({ page: eyedropperPage({ animTimeline: timeline }) });
    const original = JSON.stringify(input.scope.page);
    const capture = vi.fn(captureBlue);
    const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toMatchObject({ status: "sampled" });
    expect(capture.mock.calls[0]?.[0].page.animTimeline).toBeUndefined();
    expect(input.scope.page?.animTimeline).toBe(timeline);
    expect(JSON.stringify(input.scope.page)).toBe(original);
    expect(compatibility).not.toHaveBeenCalled();
  });
  it("저장된 출력 프로필은 표시색을 차단하지 않고 원고에도 그대로 남긴다", async () => {
    const proof = parseStudioColorProofDocument({ version: 1, sourceSpace: "srgb", intent: "media-relative",
      profile: { name: "Structural fixture", base64: "AAAA".repeat(44), sha256: "0".repeat(64), embeddingAuthorized: true } });
    if (!proof) throw new Error("A structurally admitted proof document is required.");
    const input = request(); input.scope = eyedropperScope({ page: eyedropperPage({ colorProof: proof }) });
    const original = JSON.stringify(input.scope.page);
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toMatchObject({ status: "sampled" });
    expect(capture.mock.calls[0]?.[0].page.colorProof).toBeUndefined();
    expect(input.scope.page?.colorProof).toBe(proof);
    expect(JSON.stringify(input.scope.page)).toBe(original);
    expect(compatibility).not.toHaveBeenCalled();
  });
  it.each(["timeline", "master"] as const)("활성 %s 표시는 현재 호환 트리를 읽는다", async kind => {
    const input = request();
    input.scope = eyedropperScope({ masterEditMode: kind === "master" });
    input.surface = eyedropperSurface({ requiresCompatibility: true });
    const capture = vi.fn(captureBlue);
    const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility))
      .toMatchObject({ status: "sampled", layerId: null, sample: { hex: "#663366" } });
    expect(capture).not.toHaveBeenCalled();
    expect(compatibility).toHaveBeenCalledOnce();
  });
  it("정본 Skia가 지원하지 않는 배경·효과는 완전한 호환 트리에서만 읽는다", async () => {
    const input = request();
    const capture = vi.fn(async () => ({ status: "unsupported" as const, reason: "paper-grain" }));
    const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility))
      .toMatchObject({ status: "sampled", sample: { hex: "#663366" } });
    expect(capture).toHaveBeenCalledOnce();
    expect(compatibility).toHaveBeenCalledOnce();
  });
  it("GPU가 완전한 원고를 소유할 때 일반 문서는 분리된 정본 Skia로 읽는다", async () => {
    const input = request(); input.surface = eyedropperSurface({ compatibilityReason: "gpu-document-owner" });
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toMatchObject({ status: "sampled" });
    expect(capture).toHaveBeenCalledOnce();
    expect(compatibility).not.toHaveBeenCalled();
  });
  it("활성 표시 투영의 호환 트리가 불완전하면 저장된 정지 그림으로 대체하지 않는다", async () => {
    const input = request(); input.surface = eyedropperSurface({ requiresCompatibility: true, compatibilityReason: "gpu-document-owner" });
    const capture = vi.fn(captureBlue);
    const compatibility = vi.fn(() => ({ status: "unsupported" as const, reason: "gpu-document-owner" }));
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toEqual({ status: "unsupported", reason: "gpu-document-owner" });
    expect(capture).not.toHaveBeenCalled();
  });
  it.each(["vignette", "color-vision"] as const)("%s 화면 효과는 근사색을 반환하지 않는다", async kind => {
    const input = request(); input.surface = eyedropperSurface(kind === "vignette"
      ? { grade: { ...DEFAULT_PAGE_GRADE, vignette: 0.4 } } : { unsupportedReason: "color-vision-projection" });
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toMatchObject({ status: "unsupported" });
    expect(capture).not.toHaveBeenCalled(); expect(compatibility).not.toHaveBeenCalled();
  });
  it("페이지 세대가 맞지 않는 화면은 읽지 않는다", async () => {
    const input = request(); input.surface = eyedropperSurface({ generation: 2 });
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility)).toEqual({ status: "unavailable", reason: "stale-surface" });
    expect(capture).not.toHaveBeenCalled(); expect(compatibility).not.toHaveBeenCalled();
  });
  it("미정착 gesture·handoff 표시가 남으면 일반 merged도 저장된 정지 그림으로 읽지 않는다", async () => {
    const input = request(); input.surface = eyedropperSurface({ requiresCompatibility: false,
      compatibilityReason: "live-gesture-owner", unavailableReason: "live-presentation-in-progress" });
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility))
      .toEqual({ status: "unavailable", reason: "live-presentation-in-progress" });
    expect(capture).not.toHaveBeenCalled(); expect(compatibility).not.toHaveBeenCalled();
  });
  it("viewport 표면이 해제된 UI 요청은 정지 문서로 대신 읽지 않는다", async () => {
    const input = { ...request(), surface: null };
    const capture = vi.fn(captureBlue); const compatibility = vi.fn(captureDisplay);
    expect(await sampleStudioCanvasEyedropper(input, capture, compatibility))
      .toEqual({ status: "unavailable", reason: "surface-unavailable" });
    expect(capture).not.toHaveBeenCalled(); expect(compatibility).not.toHaveBeenCalled();
  });
});
