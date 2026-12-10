import { describe, expect, it } from "vitest";
import { createStudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { createStudioBg3dBackplateSettings, parseStudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { applyStudio3dLightingSettings } from "./studio-bg3d-grade-plates";
import { applyStudioBg3dGeographicSun, DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS } from "./studio-bg3d-geographic-sun";
import { applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE,
  normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dCaptureBackgroundSnapshot } from "./studio-bg3d-capture-background";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { createStudioBg3dCaptureEnvironmentIntent } from "./studio-bg3d-capture-environment-intent";
import { resolveStudioBg3dEnvironmentSettings } from "./studio-bg3d-hdri-environment";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { beginStudio3dGradeDocumentGesture, commitStudio3dGradeDocumentGesture, ensureStudio3dGradeHistory, stepUnifiedStudio3dHistory } from "./studio-bg3d-grade-history-bridge";
import { resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";

const BACKPLATE = createStudioBg3dBackplateSettings({ hash: `sha256:${"a".repeat(64)}`, byteSize: 1234, mime: "image/png", width: 640, height: 360 });
const SCENE = normalizeStudioBg3dSceneDocument({ ...BASE, background: { ...BASE.background, color: "#1a2b3c", backplate: BACKPLATE },
  lighting: applyStudioBg3dGeographicSun(BASE.lighting, DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS) });

describe("배경 이미지·태양의 장면/컷 계약", () => {
  it("실제 문서 명령 history에서 배경·태양을 undo/redo해 해시 참조와 설정을 그대로 복원한다", () => {
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const before = createStudioBg3dHistorySnapshot({ primitives: [], customModels: [], document: BASE });
    resetStudioBg3dCommandHistory(refs, before);
    const grade = ensureStudio3dGradeHistory(null, BASE);
    const gesture = beginStudio3dGradeDocumentGesture(null, { grade, beforeDocument: BASE, primaryCommandId: "set-background" });
    const committed = commitStudio3dGradeDocumentGesture({ gesture, refs, primitives: [], customModels: [], afterDocument: SCENE, source: "inspector" });
    if (!committed) throw Error("명령 history 저장 실패");
    const undone = stepUnifiedStudio3dHistory(refs, committed.grade, "undo");
    expect(undone.via).toBe("adapter"); expect(serializeStudioBg3dSceneDocument(undone.grade.scene)).toBe(serializeStudioBg3dSceneDocument(BASE));
    const redone = stepUnifiedStudio3dHistory(refs, undone.grade, "redo");
    expect(serializeStudioBg3dSceneDocument(redone.grade.scene)).toBe(serializeStudioBg3dSceneDocument(SCENE));
  });
  it("이전 문서에 새 키를 만들지 않고 새 설정은 strict 저장 왕복한다", () => {
    expect(BASE.background).not.toHaveProperty("backplate"); expect(BASE.lighting).not.toHaveProperty("solar");
    const serialized = serializeStudioBg3dSceneDocument(SCENE);
    if (!serialized) throw Error("정본 직렬화 실패");
    expect(parseStudioBg3dSceneDocument(serialized)).toEqual(SCENE);
    expect(serialized.length).toBeLessThan(16_000); expect(serialized).not.toContain("data:image");
  });
  it("새 컷은 효과가 꺼져 있는 상태도 null로 저장해 다른 컷 설정을 상속하지 않는다", () => {
    const saved = captureStudioBg3dShot(BASE, { id: "off", name: "꺼진 컷" });
    if (!saved) throw Error("컷 저장 실패");
    expect(saved.shots?.[0]?.background?.backplate).toBeNull(); expect(saved.shots?.[0]?.lighting?.solar).toBeNull();
    const current = normalizeStudioBg3dSceneDocument({ ...SCENE, shots: saved.shots });
    const restored = applyStudioBg3dShot(current, "off");
    expect(restored?.background.backplate).toBeNull(); expect(restored?.lighting.solar).toBeNull();
  });
  it("켜진 컷에 이미지 변환·지리 입력·실제 라이트를 보존한다", () => {
    const localLights = [createStudioBg3dLocalLight("point", "lamp", "전등")];
    const litScene = applyStudio3dLightingSettings(SCENE, { localLights });
    const document = captureStudioBg3dShot(litScene, { id: "on", name: "낮 배경" });
    if (!document) throw Error("컷 저장 실패");
    const changed = normalizeStudioBg3dSceneDocument({
      ...document,
      background: { ...document.background, backplate: null },
      lighting: { ...BASE.lighting, solar: null },
    });
    const restored = applyStudioBg3dShot(changed, "on");
    expect(restored?.background.backplate).toEqual(BACKPLATE);
    expect(restored?.lighting).toStrictEqual(litScene.lighting);
    expect(restored?.lighting.localLights).toEqual(localLights);
  });
  it("조명이 생략된 이전 문서의 컷은 정규 문서에 빈 키를 추가하지 않는다", () => {
    const document = captureStudioBg3dShot(SCENE, { id: "sun", name: "태양만 있는 컷" });
    expect(document?.shots?.[0]?.lighting?.localLights).toEqual([]);
    const restored = applyStudioBg3dShot(document, "sun");
    expect(restored?.lighting).toStrictEqual(SCENE.lighting);
    expect(restored?.lighting).not.toHaveProperty("localLights");
  });
  it("이전 부분 컷의 필드 누락은 기존 상속 의미를 유지한다", () => {
    const document = captureStudioBg3dShot(SCENE, { id: "old", name: "이전 컷" });
    if (!document) throw Error("컷 저장 실패");
    const old = normalizeStudioBg3dSceneDocument({ ...document, shots: document.shots?.map((shot) => ({ ...shot, background: {}, lighting: {} })) });
    expect(applyStudioBg3dShot(old, "old")?.background.backplate).toEqual(BACKPLATE);
    expect(applyStudioBg3dShot(old, "old")?.lighting.solar).toEqual(DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS);
  });
  it("수동 키 라이트 변경은 저장된 태양 자동 설정을 해제한다", () => {
    const changed = applyStudio3dLightingSettings(SCENE, { key: { ...SCENE.lighting.key, intensity: 4 } });
    expect(changed.lighting.solar).toBeNull(); expect(changed.lighting.key.intensity).toBe(4);
  });
  it("캡처 snapshot이 이미지 바탕색을 바꾸지 않아 실제 환경 영수증과 일치한다", () => {
    const snapshot = createStudioBg3dCaptureBackgroundSnapshot({ background: SCENE.background, transparent: false });
    expect(snapshot.background.color).toBe("#1a2b3c");
    const intent = createStudioBg3dCaptureEnvironmentIntent({ settings: resolveStudioBg3dEnvironmentSettings(SCENE.lighting), fileTier: "2k",
      skyPresetId: snapshot.skyPresetId, panoramaRotationDegrees: snapshot.panoramaRotation, immersiveAr: false,
      backplate: snapshot.background.backplate, backplateColor: snapshot.background.color });
    expect(intent.background).toBe("backplate"); expect(intent.fingerprint).toBe(createStudioBg3dCaptureDocumentEnvironmentFingerprint(SCENE, "desktop"));
    const transparent = createStudioBg3dCaptureEnvironmentIntent({ ...intent, transparentBackground: true });
    expect(transparent.background).toBe("none"); expect(transparent.environment).toBe(intent.environment);
    expect(transparent.fingerprint).not.toContain(BACKPLATE.asset.hash);
  });
  it.each([{ scale: 0 }, { offsetX: Infinity }, { rotationDegrees: 181 }, { tint: "#ABCDEF" }, { tintStrength: 2 }, { enabled: "yes" }])("손상된 이미지 편집 설정을 조용히 보정하지 않는다: %j", (patch) => {
    expect(() => parseStudioBg3dBackplateSettings({ ...BACKPLATE, ...patch })).toThrow(TypeError);
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...SCENE, background: { ...SCENE.background, backplate: { ...BACKPLATE, ...patch } } }))).toBeNull();
  });
});
