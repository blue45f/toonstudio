import { describe, expect, it, vi } from "vitest";
import { createStudioBg3dSectionPlane, parseStudioBg3dSectionPlanes, studioBg3dSectionPlaneFromPoints } from "../contracts/studio-bg3d-section-planes";
import { applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dSectionCommands, type StudioBg3dSectionHost } from "./studio-bg3d-section-ports";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";

const PLANE = createStudioBg3dSectionPlane("section", "실내 단면", [2, 3, 4], [1, 2, 3]);
const scene = (sectionPlanes = [PLANE]) => normalizeStudioBg3dSceneDocument({ ...BASE, render: { ...BASE.render, sectionPlanes } });
const snapshot = (document: StudioBg3dSceneDocument) => createStudioBg3dHistorySnapshot({ document, primitives: [], customModels: [] });
describe("단면 정본·저장·컷·실행 취소", () => {
  it("기존 문서에는 필드를 만들지 않고 새 단면은 저장 후 그대로 복원한다", () => {
    expect(BASE.render).not.toHaveProperty("sectionPlanes"); const document = scene(), json = serializeStudioBg3dSceneDocument(document);
    if (!json) throw Error("단면 직렬화 실패"); expect(parseStudioBg3dSceneDocument(json)).toEqual(document);
    expect(document.render.sectionPlanes).not.toBe([PLANE]); expect(Object.isFrozen(PLANE.normal)).toBe(true);
  });
  it("새 끈 컷은 []를 명시하고 기존 누락 컷은 현재 단면을 상속한다", () => {
    const off = captureStudioBg3dShot(BASE, { id: "off", name: "단면 없음" }); if (!off) throw Error("컷 저장 실패");
    expect(off.shots?.[0]?.render?.sectionPlanes).toEqual([]);
    const current = normalizeStudioBg3dSceneDocument({ ...scene(), shots: off.shots });
    expect(applyStudioBg3dShot(current, "off")?.render.sectionPlanes).toEqual([]);
    const legacy = normalizeStudioBg3dSceneDocument({ ...current, shots: current.shots?.map((shot) => ({ ...shot, render: {} })) });
    expect(applyStudioBg3dShot(legacy, "off")?.render.sectionPlanes).toEqual([PLANE]);
    const on = captureStudioBg3dShot(current, { id: "on", name: "실내 단면" }); if (!on) throw Error("컷 저장 실패");
    expect(applyStudioBg3dShot({ ...on, render: { ...on.render, sectionPlanes: [] } }, "on")?.render.sectionPlanes).toEqual([PLANE]);
  });
  it("24개 저장·동시 3개 활성 상한을 엄격히 적용한다", () => {
    const planes = Array.from({ length: 24 }, (_, index) => ({ ...PLANE, id: `s${index}`, enabled: index < 3 }));
    expect(parseStudioBg3dSectionPlanes(planes)).toHaveLength(24);
    expect(() => parseStudioBg3dSectionPlanes([...planes, { ...PLANE, id: "extra", enabled: false }])).toThrow(/24/u);
    expect(() => parseStudioBg3dSectionPlanes(planes.map((plane, index) => index === 3 ? { ...plane, enabled: true } : plane))).toThrow(/3개/u);
    expect(() => parseStudioBg3dSectionPlanes([PLANE, PLANE])).toThrow(/중복/u);
  });
  it.each([{ origin: [Infinity, 0, 0] }, { origin: [10001, 0, 0] }, { normal: [0, 0, 0] }, { enabled: 1 }, { fill: null }, { color: "red" }, { extra: true }, { name: "" }])("유효하지 않은 문서를 조용히 보정하지 않는다: %j", (patch) => {
    const planes = [{ ...PLANE, ...patch }]; expect(() => parseStudioBg3dSectionPlanes(planes)).toThrow(TypeError);
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...BASE, render: { ...BASE.render, sectionPlanes: planes } }))).toBeNull();
  });
  it("접근자·배열 iterator·희소 배열을 실행하거나 채우지 않는다", () => {
    let reads = 0; const accessor = { ...PLANE }; Object.defineProperty(accessor, "origin", { enumerable: true, get() { reads += 1; return [0, 0, 0]; } });
    expect(() => parseStudioBg3dSectionPlanes([accessor])).toThrow();
    const array = [PLANE]; Object.defineProperty(array, Symbol.iterator, { value() { reads += 1; return [][Symbol.iterator](); } });
    expect(() => parseStudioBg3dSectionPlanes(array)).toThrow(); expect(() => parseStudioBg3dSectionPlanes(new Array(1))).toThrow(); expect(reads).toBe(0);
  });
  it("세 점의 평면을 정확히 만들고 동일점·공선점은 저장하지 않는다", () => {
    expect(studioBg3dSectionPlaneFromPoints([[2, 3, 4], [3, 3, 4], [2, 4, 4]])).toEqual({ origin: [2, 3, 4], normal: [0, 0, 1] });
    expect(() => studioBg3dSectionPlaneFromPoints([[0, 0, 0], [1, 1, 1], [2, 2, 2]])).toThrow(/일직선/u);
    expect(() => studioBg3dSectionPlaneFromPoints([[0, 0, 0], [0, 0, 0], [1, 2, 3]])).toThrow();
  });
  it("실제 편집 포트는 최신 카메라/문서에서 하나의 명령을 만들며 undo/redo와 캡처 잠금을 지킨다", () => {
    let document = BASE; const source = { current: { document, primitives: [], customModels: [] } }, capture = { current: false };
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const timeline = resetStudioBg3dCommandHistory(refs, snapshot(document));
    const commit = vi.fn<NonNullable<StudioBg3dSectionHost["commitImmediateHistoryTransition"]>>((primitives, customModels, next) => {
      commitStudioBg3dHistoryTransition(refs, { before: snapshot(document), after: createStudioBg3dHistorySnapshot({ document: next, primitives, customModels }), commandId: "set-background", label: "단면" });
    });
    const host: StudioBg3dSectionHost = { open: true, cameraLensInteractionLocked: () => false, captureInFlightRef: capture, physicsRuntimeSourceRef: source,
      readCurrentCanonicalSceneForShot: () => document, commitImmediateHistoryTransition: commit, setSceneBaseDocument: (next) => { document = next; source.current.document = next; } };
    const ports = createStudioBg3dSectionCommands(host, () => "axis");
    document = normalizeStudioBg3dSceneDocument({ ...document, camera: { ...document.camera, target: [4, 5, 6] }, meta: { name: "최근 장면" } }); source.current.document = document;
    expect(ports.addAxis("x")).toBeNull(); expect(document.render.sectionPlanes?.[0]?.origin).toEqual([4, 5, 6]); expect(document.meta?.name).toBe("최근 장면");
    expect(commit).toHaveBeenCalledOnce(); expect(timeline.undo().state.document.render).not.toHaveProperty("sectionPlanes"); expect(timeline.redo().state.document.render.sectionPlanes).toHaveLength(1);
    expect(ports.update("axis", { fill: false })).toBeNull(); expect(commit).toHaveBeenCalledTimes(2); expect(ports.update("axis", { fill: false })).toBeNull(); expect(commit).toHaveBeenCalledTimes(2);
    capture.current = true; expect(ports.remove("axis")).toContain("캡처"); expect(commit).toHaveBeenCalledTimes(2);
    capture.current = false; expect(ports.remove("axis")).toBeNull(); expect(document.render.sectionPlanes).toEqual([]); expect(commit).toHaveBeenCalledTimes(3);
  });
  it("문서 캡처 지문은 활성/비활성 단면을 구별하고 기존 누락과 빈 목록은 같다", () => {
    const base = createStudioBg3dCaptureDocumentEnvironmentFingerprint(BASE, "desktop");
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene([]), "desktop")).toBe(base);
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene(), "desktop")).not.toBe(base);
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene([{ ...PLANE, enabled: false }]), "desktop")).not.toBe(createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene(), "desktop"));
  });
});
