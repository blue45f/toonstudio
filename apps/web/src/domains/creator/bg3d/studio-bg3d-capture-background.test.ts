import { describe, expect, it } from "vitest";

import {
  createStudioBg3dCaptureBackgroundSnapshot,
  studioBg3dCaptureBackgroundRequestFromSnapshot,
} from "./studio-bg3d-capture-background";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

describe("Studio BG3D capture background snapshot", () => {
  it("freezes one canonical intent for document, scene, and raster consumers", () => {
    const background = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
      skyPresetId: "sunset" as const,
      panoramaRotation: 540,
    };
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background,
      transparent: true,
    });

    expect(snapshot).toMatchObject({
      clearColor: "#f2b183",
      panoramaRotation: 180,
      skyPresetId: "sunset",
      transparent: true,
    });
    expect(snapshot.insertPlan).toMatchObject({
      transparent: true,
      captureAlpha: 0,
      suppressSceneBackground: true,
      documentBackgroundMode: "transparent",
    });
    expect(studioBg3dCaptureBackgroundRequestFromSnapshot(snapshot)).toEqual({
      color: "#f2b183",
      alpha: 0,
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.background)).toBe(true);
    expect(Object.isFrozen(snapshot.insertPlan)).toBe(true);
    expect(snapshot.background).toMatchObject({
      color: "#f2b183",
      mode: "transparent",
      panoramaRotation: 180,
      skyPresetId: "sunset",
    });

    // Later draft mutations cannot alter the in-flight capture intent.
    background.panoramaRotation = -45;
    expect(snapshot.panoramaRotation).toBe(180);
    expect(snapshot.background.panoramaRotation).toBe(180);
  });

  it("falls back to the local blank preset for a non-allowlisted runtime id", () => {
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background: {
        ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
        skyPresetId: "remote-sky" as never,
      },
      transparent: false,
    });

    expect(snapshot).toMatchObject({
      clearColor: "#ffffff",
      skyPresetId: "blank",
      transparent: false,
    });
    expect(studioBg3dCaptureBackgroundRequestFromSnapshot(snapshot)).toEqual({
      color: "#ffffff",
      alpha: 1,
    });
  });

  it("단색 배경은 캡처 요청과 저장 후 재열기에서 하늘 프리셋 색으로 바뀌지 않는다", () => {
    const background = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
      mode: "color" as const, color: "#315579", skyPresetId: "sunset" as const };
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({ background, transparent: false });
    expect(snapshot.background).toEqual(background);
    expect(snapshot.insertPlan).toMatchObject({ documentBackgroundMode: "color", captureAlpha: 1, clearColor: "#315579" });
    expect(studioBg3dCaptureBackgroundRequestFromSnapshot(snapshot)).toEqual({ color: "#315579", alpha: 1 });
    const encoded = serializeStudioBg3dSceneDocument({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, background: snapshot.background });
    expect(encoded).not.toBeNull();
    const reopened = encoded ? parseStudioBg3dSceneDocument(encoded) : null;
    expect(reopened?.background).toEqual(background);
  });

  it("단색의 투명 출력은 요청 색을 보존하면서 alpha만 0으로 만든다", () => {
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({
      background: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background, mode: "color", color: "#214365", skyPresetId: "night" },
      transparent: true,
    });
    expect(snapshot.background).toMatchObject({ color: "#214365", mode: "color" });
    expect(snapshot.insertPlan.documentBackgroundMode).toBe("color");
    expect(studioBg3dCaptureBackgroundRequestFromSnapshot(snapshot)).toEqual({ color: "#214365", alpha: 0 });
  });

  it("유효하지 않은 단색은 다른 하늘색으로 대체하지 않고 거부한다", () => {
    expect(() => createStudioBg3dCaptureBackgroundSnapshot({
      background: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background, mode: "color", color: "invalid" }, transparent: false,
    })).toThrow(TypeError);
  });
});
