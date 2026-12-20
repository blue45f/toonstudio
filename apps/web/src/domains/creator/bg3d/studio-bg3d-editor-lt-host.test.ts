// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { STUDIO_BG3D_INTERIOR_SUPPRESSION_DEFAULT_STRENGTH } from "../contracts/studio-bg3d-scene-document-constants";
import { attachStudioBg3dEditorLtHost } from "./studio-bg3d-editor-lt-host";
import { studioBg3dAssistantLineSettings, studioBg3dAssistantOutputSettings } from "./studio-bg3d-scene-assistant";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";
import { WEBTOON_NPR_QUICK_LOOK_PRESETS } from "./studio-bg3d-webtoon-asset-normalizer";

vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({
  isStudioBg3dPhysicsTransientPhase: (phase: string) => phase !== "idle",
}));

function attach(sceneBaseDocument: StudioBg3dSceneDocument) {
  const host = {
    sceneBaseDocument,
    captureInFlightRef: { current: false },
    physicsPhaseRef: { current: "idle" },
    primitives: [],
    customModels: [],
    isRestoringScene: false,
    setError: vi.fn(),
    setSunRigConfig: vi.fn(),
    setSceneBaseDocument: vi.fn<(next: StudioBg3dSceneDocument) => void>(),
    commitImmediateHistoryTransition: vi.fn(),
    updateLtStyle: vi.fn<StudioBg3dEditorHostBag["updateLtStyle"]>(),
  };
  attachStudioBg3dEditorLtHost(host as unknown as StudioBg3dEditorHostBag);
  return host;
}

describe("원고 작화 설정의 실행 취소 단위", () => {
  it.each(["line", "tone", "color", "reference"] as const)("%s 선택 시 선과 톤을 한 장면으로만 기록한다", (style) => {
    const source = createDefaultStudioBg3dSceneDocument();
    const host = attach(source);
    const change = { line: studioBg3dAssistantLineSettings(style), tone: studioBg3dAssistantOutputSettings(style).tone };
    host.updateLtStyle(change);
    const result = host.setSceneBaseDocument.mock.calls[0]?.[0];
    if (!result) throw new Error("선·톤을 적용한 문서가 없습니다.");
    expect(host.setSceneBaseDocument).toHaveBeenCalledOnce();
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.commitImmediateHistoryTransition.mock.calls[0]?.[2]).toBe(result);
    // 기본 억제 강도는 정규화할 때 생략된다.
    expect({
      ...result.output,
      line: { interiorSuppressionStrength: STUDIO_BG3D_INTERIOR_SUPPRESSION_DEFAULT_STRENGTH, ...result.output.line },
    }).toMatchObject(change);
    expect(result.camera).toEqual(source.camera);
    expect(result.lighting).toEqual(source.lighting);
    expect(source.output.tone.mode).toBe("flat");

    const again = attach(result);
    again.updateLtStyle(change);
    expect(again.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  });

  it("빠른 작화의 조명과 명암을 함께 기록하고 분위기의 선 두께보다 작화의 선 두께를 우선한다", () => {
    const source = createDefaultStudioBg3dSceneDocument();
    const host = attach(source);
    const look = WEBTOON_NPR_QUICK_LOOK_PRESETS.find((item) => item.atmospherePresetId === "morning");
    if (!look) throw new Error("아침 조명을 적용하는 작화 프리셋이 없습니다.");
    const change = { line: look.linePatch, tone: look.tonePatch };
    host.updateLtStyle(change, look.atmospherePresetId);
    const result = host.setSceneBaseDocument.mock.calls[0]?.[0];
    if (!result) throw new Error("조명을 적용한 문서가 없습니다.");
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.commitImmediateHistoryTransition.mock.calls[0]?.[2]).toBe(result);
    expect(host.setSunRigConfig).toHaveBeenCalledOnce();
    expect(result.output).toMatchObject(change);
    expect(result.lighting).not.toEqual(source.lighting);
  });

  it("캡처나 복원 중에는 조명도 선·톤도 변경하지 않는다", () => {
    const host = attach(createDefaultStudioBg3dSceneDocument());
    host.captureInFlightRef.current = true;
    host.updateLtStyle({ tone: { mode: "none" } }, "morning");
    host.captureInFlightRef.current = false;
    host.isRestoringScene = true;
    host.updateLtStyle({ line: { enabled: false } });
    expect(host.setSunRigConfig).not.toHaveBeenCalled();
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(host.setSceneBaseDocument).not.toHaveBeenCalled();
  });
});
