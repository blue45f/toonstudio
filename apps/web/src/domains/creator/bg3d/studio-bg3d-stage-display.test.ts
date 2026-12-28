import { describe, expect, it, vi } from "vitest";

import { resolveStudioBg3dDeviceQuality, type StudioBg3dDeviceSignals } from "./studio-bg3d-device-quality";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { canShowStageStillInk, stageDisplayDpr, stageUsesSoftwareRenderer } from "./studio-bg3d-stage-display";

function stage(signals: Partial<StudioBg3dDeviceSignals> = {}, recoveryCeiling = false) {
  const sceneBaseDocument = createDefaultStudioBg3dSceneDocument();
  const deviceSignals: StudioBg3dDeviceSignals = {
    cssWidth: 339, cssHeight: 256, pointer: "coarse", devicePixelRatio: 1,
    hardwareConcurrency: 8, deviceMemoryGb: 8, saveData: false, ...signals,
  };
  return {
    sceneBaseDocument, deviceSignals,
    deviceQuality: resolveStudioBg3dDeviceQuality({ document: sceneBaseDocument, mode: "edit", signals: deviceSignals, recoveryCeiling }),
    adaptiveDprScale: 1, bg3dFrameLoop: "demand" as const,
    isCapturing: false, isBatchRenderingShots: false, immersiveSceneActive: false, effectiveIsQuadView: false,
  };
}

describe("웹툰 장면의 화면 해상도", () => {
  it("소프트웨어로 확인된 편집 화면만 추가 확대를 생략하고 장면 출력 배율을 보존한다", () => {
    const getParameter = vi.fn(() => "ANGLE (Google, Vulkan 1.3 (SwiftShader Device))");
    const getExtension = vi.fn(() => ({ UNMASKED_RENDERER_WEBGL: 0x9246 as const }));
    const renderer = { isWebGLRenderer: true, getContext: () => ({ getExtension, getParameter }) };
    const software = stageUsesSoftwareRenderer(renderer);
    expect(software).toBe(true);
    expect(getParameter).toHaveBeenCalledWith(0x9246);
    for (const devicePixelRatio of [1, 1.25, 1.5, 2]) {
      const view = stage({ devicePixelRatio });
      expect(stageDisplayDpr(view, true, software)).toBe(Math.min(1.5, devicePixelRatio));
      expect(stageDisplayDpr({ ...view, isCapturing: true }, true, software)).toBe(view.deviceQuality.effectiveDpr);
    }
    getParameter.mockReturnValue("ANGLE (Apple M2)");
    expect(stageUsesSoftwareRenderer(renderer)).toBe(false);
  });

  it("확장을 사용할 수 없는 기기와 WebGPU는 추가 매개변수를 조회하지 않는다", () => {
    const getParameter = vi.fn(), getExtension = vi.fn(() => null);
    const getContext = vi.fn(() => ({ getExtension, getParameter }));
    expect(stageUsesSoftwareRenderer({ isWebGLRenderer: false, getContext })).toBe(false);
    expect(getContext).not.toHaveBeenCalled();
    expect(stageUsesSoftwareRenderer({ isWebGLRenderer: true, getContext })).toBe(false);
    expect(getParameter).not.toHaveBeenCalled();
    getContext.mockImplementationOnce(() => { throw new Error("lost"); });
    expect(stageUsesSoftwareRenderer({ isWebGLRenderer: true, getContext })).toBe(false);
  });

  it.each([1, 1.25, 1.5, 2, 3])("기기 배율 %s의 작은 뷰에서 인물 윤곽을 더 촘촘하게 그리고 출력은 바꾸지 않는다", devicePixelRatio => {
    const view = stage({ devicePixelRatio });
    expect(stageDisplayDpr(view, true)).toBe(2);
    expect(stageDisplayDpr(view, false)).toBe(Math.min(devicePixelRatio, 1.5));
    expect(stageDisplayDpr({ ...view, isCapturing: true }, true)).toBe(view.deviceQuality.effectiveDpr);
    expect(view.deviceQuality.renderPixels).toBeLessThanOrEqual(339 * 256 * Math.min(devicePixelRatio, 2) ** 2);
  });

  it("데스크톱은 실제 작업면 크기에 따라 픽셀 예산 안에서만 높인다", () => {
    const view = stage({ cssWidth: 963, cssHeight: 721, pointer: "fine" });
    expect(stageDisplayDpr(view, true)).toBe(1.5);
    expect(stageDisplayDpr(stage({ cssWidth: 1920, cssHeight: 1080, pointer: "fine" }), true)).toBe(1);
    expect(stageDisplayDpr(stage({ cssWidth: 1920, cssHeight: 1080, pointer: "fine", devicePixelRatio: 2 }), true)).toBe(1.5);
    expect(stageDisplayDpr({ ...view, deviceQuality: { ...view.deviceQuality, maxRenderPixels: 800_000 } }, true)).toBe(1);
    const quality = view.sceneBaseDocument.quality;
    const low = { ...quality, desktop: { ...quality.desktop, dprMax: 1.25 } };
    expect(stageDisplayDpr({ ...view, sceneBaseDocument: { ...view.sceneBaseDocument, quality: low } }, true)).toBe(1.25);
  });

  it.each([
    { deviceMemoryGb: 4 }, { hardwareConcurrency: 4 }, { saveData: true },
    { hardwareConcurrency: Number.NaN }, { deviceMemoryGb: 0 }, { pointer: "none" },
    { devicePixelRatio: 0 }, { cssWidth: Number.NaN }, { devicePixelRatio: 0.8 },
  ] satisfies StudioBg3dDeviceSignals[])("기기 제약이나 불확실한 신호가 있으면 원래 배율을 따른다 %o", signals => {
    const view = stage(signals);
    expect(stageDisplayDpr(view, true)).toBe(view.deviceQuality.effectiveDpr);
  });

  it("복구·연속 그리기·다중 뷰·구도 출력·몰입 모드의 해상도를 유지한다", () => {
    const view = stage({ devicePixelRatio: 2 });
    expect(stageDisplayDpr(stage({ devicePixelRatio: 2 }, true), true)).toBe(0.75);
    expect(stageDisplayDpr({ ...view, adaptiveDprScale: 0.7 }, true)).toBe(1.4);
    expect(stageDisplayDpr({ ...view, isCapturing: true, adaptiveDprScale: 0.9 }, true)).toBe(1.8);
    expect(stageDisplayDpr({ ...view, effectiveIsQuadView: true }, true)).toBe(1.5);
    expect(stageDisplayDpr({ ...view, isBatchRenderingShots: true }, true)).toBe(1.5);
    expect(stageDisplayDpr({ ...view, bg3dFrameLoop: "always" }, true)).toBe(1.5);
    expect(stageDisplayDpr({ ...view, immersiveSceneActive: true }, true)).toBe(1.5);
    expect(stageDisplayDpr({ ...view, deviceQuality: { ...view.deviceQuality, preference: "mobile" } }, true)).toBe(1.5);
  });
});

it("원고 촬영과 선화, 캐릭터 조작, 분할 및 몰입 화면에서는 정지 화면용 외곽선을 쓰지 않는다", () => {
  const available = {
    ...stage(), lineArtPreview: false, isTransforming: false, placementActive: false, isRestoringScene: false,
  };
  expect(canShowStageStillInk(available)).toBe(true);
  expect(canShowStageStillInk({ ...available, bg3dFrameLoop: "always" })).toBe(false);
  for (const key of [
    "lineArtPreview", "isTransforming", "placementActive", "isRestoringScene",
    "effectiveIsQuadView", "immersiveSceneActive", "isCapturing", "isBatchRenderingShots",
  ] as const) expect(canShowStageStillInk({ ...available, [key]: true }), key).toBe(false);
});
