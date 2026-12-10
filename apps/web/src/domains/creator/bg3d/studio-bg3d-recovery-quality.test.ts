import { describe, expect, it } from "vitest";
import { resolveStudioBg3dDeviceQuality, STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS, type StudioBg3dDeviceSignals } from "./studio-bg3d-device-quality";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

const signals: StudioBg3dDeviceSignals = Object.freeze({ cssWidth: 1920, cssHeight: 1080, devicePixelRatio: 2,
  pointer: "fine", saveData: false, deviceMemoryGb: 32, hardwareConcurrency: 16 });
const document = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;

describe("편집 세션 복구 품질 상한", () => {
  it.each(["edit", "capture"] as const)("%s 품질에서 실제 신호를 보존하며 모바일 프로필과 DPR 0.75 상한을 적용한다", mode => {
    const before = structuredClone(signals), quality = resolveStudioBg3dDeviceQuality({ document, mode, signals, recoveryCeiling: true });
    expect(signals).toEqual(before);
    expect(quality).toMatchObject({ profile: "mobile", preference: "auto", cssWidth: 1920, cssHeight: 1080,
      effectiveDpr: 0.75, renderWidth: 1440, renderHeight: 810, antialias: false, shadows: false, targetFps: 30 });
    expect(quality.reasons.map(value => value.code)).toContain("session-recovery-ceiling");
  });
  it("확대된 실제 뷰포트와 높은 저장 프로필에도 복구 픽셀 예산을 지키고 호스트의 더 작은 상한도 존중한다", () => {
    const raised = { ...document, quality: { ...document.quality, mobile: { ...document.quality.mobile, maxRenderPixels: 16_777_216, dprMax: 8 } } };
    for (const absolutePixelCap of [undefined, 250_000]) {
      const quality = resolveStudioBg3dDeviceQuality({ document: raised, mode: "edit", signals: { ...signals, cssWidth: 7680, cssHeight: 4320, devicePixelRatio: 4 },
        recoveryCeiling: true, absolutePixelCap });
      expect(quality.cssWidth).toBe(7680); expect(quality.cssHeight).toBe(4320);
      expect(quality.effectiveDpr).toBeLessThanOrEqual(0.75);
      expect(quality.renderPixels).toBeLessThanOrEqual(absolutePixelCap ?? STUDIO_BG3D_RECOVERY_MAX_RENDER_PIXELS);
    }
  });
  it("원래 품질이 더 제한적이면 복구가 DPR·픽셀·텍스처·LOD·FPS를 높이지 않는다", () => {
    const restricted = { ...document, quality: { ...document.quality, desktop: { ...document.quality.desktop,
      dprMin: 0.1, dprMax: 0.3, maxRenderPixels: 300_000, textureScale: 0.25, lodBias: 3, targetFps: 20 } } };
    const normal = resolveStudioBg3dDeviceQuality({ document: restricted, mode: "edit", signals });
    const recovery = resolveStudioBg3dDeviceQuality({ document: restricted, mode: "edit", signals, recoveryCeiling: true });
    for (const field of ["effectiveDpr", "maxRenderPixels", "textureScale", "targetFps"] as const) expect(recovery[field]).toBeLessThanOrEqual(normal[field]);
    expect(recovery.lodBias).toBeGreaterThanOrEqual(normal.lodBias); expect(document.quality.desktop.dprMax).toBe(2);
  });
  it("상한을 선택하지 않은 정상 모드의 품질과 이유는 기존 계약을 유지한다", () => {
    const base = resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals });
    expect(base.profile).toBe("desktop"); expect(base.effectiveDpr).toBe(2);
    expect(base.antialias).toBe(document.render.antialias);
    expect(resolveStudioBg3dDeviceQuality({ document, mode: "edit", signals, recoveryCeiling: false })).toEqual(base);
    expect(base.reasons.map(value => value.code)).not.toContain("session-recovery-ceiling");
  });
});
