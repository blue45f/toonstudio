import { describe, expect, it } from "vitest";
import { createStudioBg3dLocalLight, parseStudioBg3dLocalLights } from "../contracts/studio-bg3d-local-lights";
import { applyStudio3dLightingSettings } from "./studio-bg3d-grade-plates";
import { applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { beginStudio3dGradeDocumentGesture, commitStudio3dGradeDocumentGesture, ensureStudio3dGradeHistory, stepUnifiedStudio3dHistory } from "./studio-bg3d-grade-history-bridge";
import { resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";

const LIGHTS = [createStudioBg3dLocalLight("point", "lamp", "전등"), createStudioBg3dLocalLight("spot", "spot", "스팟"), createStudioBg3dLocalLight("rect", "window", "창문")];
const SCENE = applyStudio3dLightingSettings(BASE, { localLights: LIGHTS });

describe("지역 조명 정본·컷·명령 경계", () => {
  it("이전 문서는 새 키 없이 유지하고 세 종류의 새 조명은 strict 저장 왕복한다", () => {
    expect(BASE.lighting).not.toHaveProperty("localLights");
    const json = serializeStudioBg3dSceneDocument(SCENE); if (!json) throw Error("장면 직렬화 실패");
    expect(parseStudioBg3dSceneDocument(json)).toEqual(SCENE); expect(SCENE.lighting.localLights).toEqual(LIGHTS);
    expect(SCENE.lighting.localLights).not.toBe(LIGHTS);
  });
  it("새 빈 컷은 []를 명시해 이후 다른 컷의 조명을 상속하지 않는다", () => {
    const saved = captureStudioBg3dShot(BASE, { id: "empty", name: "조명 없음" }); if (!saved) throw Error("컷 저장 실패");
    expect(saved.shots?.[0]?.lighting?.localLights).toEqual([]);
    const current = normalizeStudioBg3dSceneDocument({ ...SCENE, shots: saved.shots });
    expect(applyStudioBg3dShot(current, "empty")?.lighting.localLights).toEqual([]);
  });
  it("켜진 컷은 지역 조명을 복원하며 이전 부분 컷의 누락은 상속한다", () => {
    const saved = captureStudioBg3dShot(SCENE, { id: "lit", name: "실내" }); if (!saved) throw Error("컷 저장 실패");
    expect(applyStudioBg3dShot(applyStudio3dLightingSettings(saved, { localLights: [] }), "lit")?.lighting.localLights).toEqual(LIGHTS);
    const legacy = normalizeStudioBg3dSceneDocument({ ...saved, shots: saved.shots?.map((shot) => ({ ...shot, lighting: {} })) });
    expect(applyStudioBg3dShot(legacy, "lit")?.lighting.localLights).toEqual(LIGHTS);
  });
  it("실제 lighting gesture history에서 세 조명의 추가·삭제를 undo/redo한다", () => {
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot({ primitives: [], customModels: [], document: BASE }));
    const grade = ensureStudio3dGradeHistory(null, BASE);
    const gesture = beginStudio3dGradeDocumentGesture(null, { grade, beforeDocument: BASE, primaryCommandId: "set-light" });
    const committed = commitStudio3dGradeDocumentGesture({ gesture, refs, primitives: [], customModels: [], afterDocument: SCENE, source: "inspector" });
    if (!committed) throw Error("명령 저장 실패");
    const undo = stepUnifiedStudio3dHistory(refs, committed.grade, "undo");
    expect(undo.grade.scene.lighting).not.toHaveProperty("localLights");
    const redo = stepUnifiedStudio3dHistory(refs, undo.grade, "redo"); expect(redo.grade.scene.lighting.localLights).toEqual(LIGHTS);
  });
  it("지역 조명 편집과 빈 목록도 동결한 캡처의 환경 지문을 바꾼다", () => {
    const base = createStudioBg3dCaptureDocumentEnvironmentFingerprint(BASE, "desktop");
    const current = createStudioBg3dCaptureDocumentEnvironmentFingerprint(SCENE, "desktop");
    expect(current).not.toBe(base); expect(current).toContain('"localLights"');
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(applyStudio3dLightingSettings(SCENE, { localLights: [] }), "desktop")).not.toBe(current);
  });
  it("16개 조명·동시 지역 그림자 4개 한도를 적용하고 꺼진 그림자는 보존한다", () => {
    const lights = Array.from({ length: 16 }, (_, index) => ({ ...createStudioBg3dLocalLight("point", `l${index}`, `조명 ${index}`), castsShadow: true, enabled: index < 4 }));
    expect(parseStudioBg3dLocalLights(lights)).toHaveLength(16);
    expect(() => parseStudioBg3dLocalLights([...lights, createStudioBg3dLocalLight("rect", "extra", "추가")])).toThrow(/16/u);
    expect(() => parseStudioBg3dLocalLights(lights.map((light, index) => index === 4 ? { ...light, enabled: true } : light))).toThrow(/4/u);
  });
  it.each([{ intensity: NaN }, { range: 0 }, { range: 1001 }, { position: [0, Infinity, 0] }, { color: "#ABCDEF" }, { enabled: 1 }, { name: "  조명" }, { surprise: true }])("잘못된 값을 조용히 보정하지 않는다: %j", (patch) => {
    expect(() => parseStudioBg3dLocalLights([{ ...LIGHTS[0], ...patch }])).toThrow(TypeError);
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...SCENE, lighting: { ...SCENE.lighting, localLights: [{ ...LIGHTS[0], ...patch }] } }))).toBeNull();
  });
  it("중복 ID·없는 조명·target 일치·사각 그림자 주장을 거부한다", () => {
    expect(() => parseStudioBg3dLocalLights([LIGHTS[0], LIGHTS[0]])).toThrow(TypeError);
    expect(() => parseStudioBg3dLocalLights(null)).toThrow(TypeError);
    expect(() => parseStudioBg3dLocalLights([{ ...LIGHTS[1], target: LIGHTS[1]?.position }])).toThrow(TypeError);
    expect(() => parseStudioBg3dLocalLights([{ ...LIGHTS[2], castsShadow: true }])).toThrow(TypeError);
  });
  it("배열과 좌표 getter·사용자 iterator를 실행하지 않는다", () => {
    let reads = 0; const accessor = [LIGHTS[0]];
    Object.defineProperty(accessor, "0", { enumerable: true, get() { reads += 1; return LIGHTS[0]; } });
    expect(() => parseStudioBg3dLocalLights(accessor)).toThrow(TypeError);
    const position = [0, 1, 0]; Object.defineProperty(position, "1", { enumerable: true, get() { reads += 1; return 1; } });
    expect(() => parseStudioBg3dLocalLights([{ ...LIGHTS[0], position }])).toThrow(TypeError);
    const iterator = [LIGHTS[0]]; Object.defineProperty(iterator, Symbol.iterator, { value() { reads += 1; return [][Symbol.iterator](); } });
    expect(() => parseStudioBg3dLocalLights(iterator)).toThrow(TypeError); expect(reads).toBe(0);
  });
});
