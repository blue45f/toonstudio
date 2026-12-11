import { OrthographicCamera, PerspectiveCamera, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS as DEFAULT, hasStudioBg3dRenderEffects, parseStudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dCaptureDocumentEnvironmentFingerprint } from "./studio-bg3d-capture-document-environment";
import { createStudioBg3dRenderEffectsPorts } from "./studio-bg3d-render-effects-ports";
import type { StudioBg3dSceneSnapshotHostBag } from "./studio-bg3d-scene-snapshot-host";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resolveStudioBg3dDofOptics, studioBg3dDofRadiusAtDistance } from "./studio-bg3d-render-effects-optics";
import { assertStudioBg3dRenderEffectsUnsupported, readStudioBg3dRenderEffects, registerStudioBg3dRenderEffects } from "./studio-bg3d-render-effects-registry";

const ACTIVE = { ...DEFAULT, dof: { ...DEFAULT.dof, enabled: true }, bloom: { ...DEFAULT.bloom, enabled: true }, color: { ...DEFAULT.color, enabled: true, brightness: 0.5 } };
const withEffects = (effects = ACTIVE) => normalizeStudioBg3dSceneDocument({ ...BASE, render: { ...BASE.render, effects } });
const snapshot = (document: StudioBg3dSceneDocument) => createStudioBg3dHistorySnapshot({ document, primitives: [], customModels: [] });

describe("화면 효과 정본·컷·실행 취소", () => {
  it("기존 문서는 새 필드 없이 유지하며 새 설정을 저장 왕복한다", () => {
    expect(BASE.render).not.toHaveProperty("effects");
    const scene = withEffects(), json = serializeStudioBg3dSceneDocument(scene); if (!json) throw Error("직렬화 실패");
    expect(parseStudioBg3dSceneDocument(json)).toEqual(scene);
    expect(scene.render.effects).not.toBe(ACTIVE);
    expect(hasStudioBg3dRenderEffects(DEFAULT)).toBe(false); expect(hasStudioBg3dRenderEffects(ACTIVE)).toBe(true);
  });
  it("발광 선택은 이전 문서 형식을 유지하며 컷·캡처 지문에만 새 의도를 구분한다", () => {
    const legacy = withEffects();
    expect(legacy.render.effects?.bloom).not.toHaveProperty("emissiveOnly");
    expect(parseStudioBg3dRenderEffects({ ...ACTIVE, bloom: { ...ACTIVE.bloom, emissiveOnly: false } })).toEqual(ACTIVE);
    const settings = { ...ACTIVE, bloom: { ...ACTIVE.bloom, emissiveOnly: true } };
    const scene = withEffects(settings);
    expect(scene.render.effects?.bloom.emissiveOnly).toBe(true);
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(scene, "desktop"))
      .not.toBe(createStudioBg3dCaptureDocumentEnvironmentFingerprint(legacy, "desktop"));
    const captured = captureStudioBg3dShot(scene, { id: "glow", name: "발광만" });
    if (!captured) throw Error("발광 컷 저장 실패");
    const json = serializeStudioBg3dSceneDocument(captured);
    if (!json) throw Error("발광 문서 직렬화 실패");
    const reopened = parseStudioBg3dSceneDocument(json);
    if (!reopened) throw Error("발광 문서 복원 실패");
    expect(applyStudioBg3dShot({ ...reopened, render: legacy.render }, "glow")?.render.effects).toEqual(settings);
    expect(hasStudioBg3dRenderEffects({ ...DEFAULT, bloom: { ...DEFAULT.bloom, emissiveOnly: true } })).toBe(false);
  });
  it("발광 선택은 boolean만 허용하고 접근자를 실행하지 않는다", () => {
    const getter = vi.fn(() => true);
    const invalid = Object.defineProperty({ ...DEFAULT.bloom }, "emissiveOnly", { enumerable: true, get: getter });
    for (const bloom of [invalid, { ...DEFAULT.bloom, emissiveOnly: undefined }, { ...DEFAULT.bloom, emissiveOnly: 1 },
      { ...DEFAULT.bloom, emissiveOnly: true, extra: true }]) {
      expect(() => parseStudioBg3dRenderEffects({ ...DEFAULT, bloom })).toThrow(TypeError);
    }
    expect(getter).not.toHaveBeenCalled();
  });
  it("새 꺼진 컷의 null은 현재 효과를 끄고 이전 부분 컷의 누락은 상속한다", () => {
    const saved = captureStudioBg3dShot(BASE, { id: "off", name: "효과 끔" }); if (!saved) throw Error("컷 저장 실패");
    expect(saved.shots?.[0]?.render?.effects).toBeNull();
    const current = normalizeStudioBg3dSceneDocument({ ...withEffects(), shots: saved.shots });
    expect(applyStudioBg3dShot(current, "off")?.render.effects).toBeNull();
    const legacy = normalizeStudioBg3dSceneDocument({ ...current, shots: current.shots?.map((shot) => ({ ...shot, render: {} })) });
    expect(applyStudioBg3dShot(legacy, "off")?.render.effects).toEqual(ACTIVE);
    const lit = captureStudioBg3dShot(current, { id: "on", name: "효과 켬" }); if (!lit) throw Error("켜진 컷 저장 실패");
    expect(applyStudioBg3dShot({ ...lit, render: { ...lit.render, effects: null } }, "on")?.render.effects).toEqual(ACTIVE);
  });
  it("실제 포트가 최신 문서를 읽고 단일 정본 명령으로 undo/redo한다", () => {
    let document = BASE;
    const source = { current: { document, primitives: [], customModels: [] } };
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const timeline = resetStudioBg3dCommandHistory(refs, snapshot(document));
    const commit = vi.fn<StudioBg3dSceneSnapshotHostBag["commitImmediateHistoryTransition"]>((primitives, customModels, next) => { commitStudioBg3dHistoryTransition(refs, { before: snapshot(document), after: createStudioBg3dHistorySnapshot({ document: next, primitives, customModels }), commandId: "set-background", label: "화면 효과" }); });
    const host: Parameters<typeof createStudioBg3dRenderEffectsPorts>[0] = { open: true, cameraLensInteractionLocked: () => false, physicsRuntimeSourceRef: source,
      readCurrentCanonicalSceneForShot: () => document, commitImmediateHistoryTransition: commit,
      setSceneBaseDocument: (next) => { document = next; source.current.document = next; } };
    const ports = createStudioBg3dRenderEffectsPorts(host);
    document = normalizeStudioBg3dSceneDocument({ ...document, meta: { name: "이후 변경" } }); source.current.document = document;
    expect(ports.disabled).toBe(false); expect(ports.onChange(ACTIVE)).toBeNull(); expect(document.meta?.name).toBe("이후 변경");
    expect(document.render.effects).toEqual(ACTIVE); expect(commit).toHaveBeenCalledOnce();
    expect(timeline.undo().state.document.render).not.toHaveProperty("effects");
    expect(timeline.redo().state.document.render.effects).toEqual(ACTIVE);
    expect(ports.onChange(ACTIVE)).toBeNull(); expect(commit).toHaveBeenCalledOnce();
  });
  it("이미 생성한 포트도 캡처 잠금을 다시 읽으며 정투영 DoF를 거부한다", () => {
    const capture = { current: false }, commit = vi.fn();
    const orthographic = normalizeStudioBg3dSceneDocument({ ...BASE, camera: { ...BASE.camera, projection: "orthographic" } });
    const ports = createStudioBg3dRenderEffectsPorts({ open: true, cameraLensInteractionLocked: () => false, captureInFlightRef: capture,
      physicsRuntimeSourceRef: { current: { document: BASE, primitives: [], customModels: [] } }, readCurrentCanonicalSceneForShot: () => orthographic,
      commitImmediateHistoryTransition: commit, setSceneBaseDocument: vi.fn() });
    capture.current = true; expect(ports.onChange(ACTIVE)).toContain("캡처");
    capture.current = false; expect(ports.onChange(ACTIVE)).toContain("원근"); expect(commit).not.toHaveBeenCalled();
    expect(createStudioBg3dRenderEffectsPorts({}).disabled).toBe(true);
  });
  it("효과 변경은 캡처 환경 지문에 포함되고 null과 기존 없음은 같은 무효과 의도다", () => {
    const base = createStudioBg3dCaptureDocumentEnvironmentFingerprint(BASE, "desktop");
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint(withEffects(), "desktop")).not.toBe(base);
    expect(createStudioBg3dCaptureDocumentEnvironmentFingerprint({ ...BASE, render: { ...BASE.render, effects: null } }, "desktop")).toBe(base);
  });
  it.each([undefined, false, {}, { ...DEFAULT, extra: true }, { ...DEFAULT, dof: { ...DEFAULT.dof, focusDistance: NaN } },
    { ...DEFAULT, bloom: { ...DEFAULT.bloom, radiusPx: 100 } }, { ...DEFAULT, color: { ...DEFAULT.color, saturation: -1 } }])("잘못된 효과 계약을 보정 없이 거부한다: %j", (value) => {
    expect(() => parseStudioBg3dRenderEffects(value)).toThrow(TypeError);
  });
  it("접근자와 외부 모델 extras가 효과를 실행하지 못한다", () => {
    let reads = 0; const value = { ...DEFAULT };
    Object.defineProperty(value, "dof", { enumerable: true, get() { reads += 1; return DEFAULT.dof; } });
    expect(() => parseStudioBg3dRenderEffects(value)).toThrow(TypeError); expect(reads).toBe(0);
    const scene = new Scene(); scene.userData.renderEffects = ACTIVE; expect(readStudioBg3dRenderEffects(scene)).toBeNull();
    const first = registerStudioBg3dRenderEffects(scene, ACTIVE); expect(() => assertStudioBg3dRenderEffectsUnsupported(scene, "WebGPU")).toThrow(/WebGPU/u);
    const second = registerStudioBg3dRenderEffects(scene, null); first.dispose(); expect(second.isCurrent()).toBe(true);
    expect(() => assertStudioBg3dRenderEffectsUnsupported(scene, "WebGPU")).not.toThrow(); second.dispose(); expect(first.isCurrent()).toBe(false);
  });
});

describe("실제 카메라 얇은 렌즈 심도", () => {
  it("50mm·F2·5m 초점 수치와 F 값·crop 배율이 물리식에 맞는다", () => {
    const camera = new PerspectiveCamera(50, 1.5, 0.1, 1000); camera.filmGauge = 36; camera.setFocalLength(50);
    const settings = { ...DEFAULT.dof, enabled: true, focusDistance: 5, fStop: 2, maxBlurPx: 32 };
    const optics = resolveStudioBg3dDofOptics(camera, settings, 1080);
    // 50² × 1080 / (2 × 2 × (5000−50) × 24) = 5.681818…
    expect(optics.radiusCoefficient).toBeCloseTo(5.681818181818182, 10);
    expect(studioBg3dDofRadiusAtDistance(5, optics)).toBe(0); expect(studioBg3dDofRadiusAtDistance(10, optics)).toBeCloseTo(2.840909090909091, 10);
    expect(studioBg3dDofRadiusAtDistance(0.1, optics)).toBe(32);
    const f4 = resolveStudioBg3dDofOptics(camera, { ...settings, fStop: 4 }, 1080);
    expect(f4.radiusCoefficient).toBeCloseTo(optics.radiusCoefficient / 2, 10);
    camera.setViewOffset(1620, 1080, 0, 270, 1620, 540);
    const crop = resolveStudioBg3dDofOptics(camera, settings, 540);
    expect(crop.radiusCoefficient).toBeCloseTo(optics.radiusCoefficient, 10);
    camera.position.set(10, 20, 30); expect(resolveStudioBg3dDofOptics(camera, settings, 540)).toEqual(crop);
    camera.zoom = 2; expect(resolveStudioBg3dDofOptics(camera, settings, 540).radiusCoefficient).toBeCloseTo(crop.radiusCoefficient * 2, 10);
  });
  it("정투영·잘못된 클립·렌즈보다 가까운 초점은 명시적으로 거부한다", () => {
    expect(() => resolveStudioBg3dDofOptics(new OrthographicCamera(), ACTIVE.dof, 1080)).toThrow(/원근/u);
    const camera = new PerspectiveCamera(); camera.near = 0;
    expect(() => resolveStudioBg3dDofOptics(camera, ACTIVE.dof, 1080)).toThrow();
    camera.near = 0.1; camera.setFocalLength(200);
    expect(() => resolveStudioBg3dDofOptics(camera, { ...ACTIVE.dof, focusDistance: 0.1 }, 1080)).toThrow();
  });
});
