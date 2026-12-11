import { createStudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { describe, expect, it } from "vitest";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import type { StudioBg3dCaptureEnvironmentIntentInput } from "./studio-bg3d-capture-environment-intent";

const input: StudioBg3dCaptureEnvironmentIntentInput = { settings: { source: "hdri", assetId: "combination-room",
  intensity: 2.25, rotationDegrees: 137, useAsBackground: false }, fileTier: "2k", skyPresetId: "clear_day",
  panoramaRotationDegrees: 75, immersiveAr: false };
describe("캡처 환경의 불변 요청", () => {
  it("입력 객체와 키 순서가 달라도 같은 정본 요청은 같은 fingerprint다", () => {
    const mutable = { ...input, settings: { ...input.settings } };
    const frozen = createStudioBg3dCaptureEnvironmentIntent(mutable);
    expect(frozen.fingerprint).toBe(createStudioBg3dCaptureEnvironmentIntent({ ...input, settings: {
      useAsBackground: false, rotationDegrees: 137, intensity: 2.25, assetId: "combination-room", source: "hdri" } }).fingerprint);
    mutable.settings.intensity = 3;
    expect(frozen.settings.intensity).toBe(2.25); expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.settings)).toBe(true); expect(frozen.environment).toBe("hdri"); expect(frozen.background).toBe("panorama");
  });
  it.each(["asset", "tier", "intensity", "rotation", "background", "preset", "panorama", "ar"] as const)("%s 요청 변경은 다른 fingerprint다", (change) => {
    const changed = { ...input, settings: { ...input.settings } };
    if (change === "asset") changed.settings.assetId = "konigsallee";
    if (change === "tier") changed.fileTier = "1k";
    if (change === "intensity") changed.settings.intensity = 0;
    if (change === "rotation") changed.settings.rotationDegrees = 138;
    if (change === "background") changed.settings.useAsBackground = true;
    if (change === "preset") changed.skyPresetId = "night";
    if (change === "panorama") changed.panoramaRotationDegrees = 76;
    if (change === "ar") changed.immersiveAr = true;
    expect(createStudioBg3dCaptureEnvironmentIntent(changed).fingerprint).not.toBe(createStudioBg3dCaptureEnvironmentIntent(input).fingerprint);
  });
  it("회전의 기존 정규화만 사용하고 0 intensity를 임의 none으로 바꾸지 않는다", () => {
    const zero = createStudioBg3dCaptureEnvironmentIntent({ ...input, settings: { ...input.settings, intensity: 0 } });
    expect(zero.environment).toBe("hdri");
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...input, settings: { ...input.settings, rotationDegrees: 497 }, panoramaRotationDegrees: 435 }).fingerprint)
      .toBe(createStudioBg3dCaptureEnvironmentIntent(input).fingerprint);
    const ar = createStudioBg3dCaptureEnvironmentIntent({ ...input, immersiveAr: true });
    expect(ar.environment).toBe("none"); expect(ar.background).toBe("none");
  });
  it("정본 카탈로그의 티어별 로컬 URL을 fingerprint에 보존하고 AR에서는 요청하지 않는다", () => {
    const desktop = createStudioBg3dCaptureEnvironmentIntent(input);
    const mobile = createStudioBg3dCaptureEnvironmentIntent({ ...input, fileTier: "1k" });
    expect(desktop.hdriUrl).toBe("/assets/3d/hdri/combination_room_2k.hdr");
    expect(mobile.hdriUrl).toBe("/assets/3d/hdri/combination_room_1k.hdr");
    expect(desktop.fingerprint).toContain(desktop.hdriUrl);
    expect(mobile.fingerprint).toContain(mobile.hdriUrl);
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...input, immersiveAr: true }).hdriUrl).toBeNull();
  });
  it.each([NaN, Infinity, -1, 4.001])("잘못된 intensity %s를 낮추거나 fallback하지 않는다", (intensity) => {
    expect(() => createStudioBg3dCaptureEnvironmentIntent({ ...input, settings: { ...input.settings, intensity } })).toThrow(TypeError);
  });
  it("투명 배경 요청에서는 IBL 환경 조명을 유지하고 배경 스카이·HDRI만 none으로 비운다", () => {
    const opaque = createStudioBg3dCaptureEnvironmentIntent({
      ...input,
      settings: { ...input.settings, useAsBackground: true },
    });
    const transparent = createStudioBg3dCaptureEnvironmentIntent({
      ...input,
      settings: { ...input.settings, useAsBackground: true },
      transparentBackground: true,
    });
    expect(transparent.environment).toBe("hdri");
    expect(transparent.background).toBe("none");
    expect(transparent.transparentBackground).toBe(true);
    expect(transparent.fingerprint).not.toBe(opaque.fingerprint);
  });

  it("단색은 배경 슬롯만 맡고 색상마다 별도 fingerprint를 발행한다", () => {
    const colored = createStudioBg3dCaptureEnvironmentIntent({ ...input,
      settings: { ...input.settings, useAsBackground: true }, backgroundColor: "#ABCDEF" });
    expect(colored).toMatchObject({ environment: "hdri", background: "color", backgroundColor: "#abcdef" });
    expect(colored.settings.useAsBackground).toBe(true);
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...colored, backgroundColor: "#abcdef" }).fingerprint).toBe(colored.fingerprint);
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...colored, backgroundColor: "#112233" }).fingerprint).not.toBe(colored.fingerprint);
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...colored, transparentBackground: true }).background).toBe("none");
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...colored, immersiveAr: true }).background).toBe("none");
    expect(() => createStudioBg3dCaptureEnvironmentIntent({ ...input, backgroundColor: "red" })).toThrow(TypeError);
  });
  it("배경 이미지가 단색과 HDRI보다 우선하고 투명 출력에서는 조명만 남긴다", () => {
    const backplate = createStudioBg3dBackplateSettings({ hash: `sha256:${"1".repeat(64)}`, byteSize: 24, mime: "image/png", width: 4, height: 2 });
    const configured = { ...input, settings: { ...input.settings, useAsBackground: true }, backplate, backgroundColor: "#123456" };
    const visible = createStudioBg3dCaptureEnvironmentIntent(configured);
    expect(visible).toMatchObject({ environment: "hdri", background: "backplate", backplate });
    const transparent = createStudioBg3dCaptureEnvironmentIntent({ ...configured, transparentBackground: true });
    expect(transparent).toMatchObject({ environment: "hdri", background: "none" });
    expect(transparent.backplate).toBeUndefined();
    expect(createStudioBg3dCaptureEnvironmentIntent(configured).fingerprint).toBe(visible.fingerprint);
    expect(createStudioBg3dCaptureEnvironmentIntent({ ...configured, backplate: null }).background).toBe("color");
  });
});
