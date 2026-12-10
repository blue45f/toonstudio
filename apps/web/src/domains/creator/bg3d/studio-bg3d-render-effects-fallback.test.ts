import { describe, expect, it } from "vitest";
import { recoverStudioBg3dCaptureOrRethrow, resolveStudioBg3dInsertFailureMessage } from "./studio-bg3d-fallback-raster";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

describe("화면 효과 출력 실패 경계", () => {
  it("효과가 켜진 캡처 실패를 가짜 원본 canvas로 바꾸지 않는다", () => {
    const source = { viewportHost: null, width: 2, height: 2, background: { color: "#ffffff", alpha: 0 }, aborted: false, sixPassLocked: false };
    const unsupported = new StudioBg3dRenderEffectsError("타일 출력에서는 효과를 지원하지 않아요.");
    expect(() => recoverStudioBg3dCaptureOrRethrow(unsupported, source)).toThrow(unsupported);
    const gpu = new Error("장치 복사 실패"); expect(() => recoverStudioBg3dCaptureOrRethrow(gpu, { ...source, effectsLocked: true })).toThrow(gpu);
    expect(resolveStudioBg3dInsertFailureMessage(unsupported, "capture", false)).toBe(unsupported.message);
  });
});
