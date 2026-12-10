import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { createStudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, normalizeStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { StudioBg3dSectionOrbitLease, StudioBg3dSectionTransformController, studioBg3dSectionFrontView, type StudioBg3dSectionTransformSnapshot } from "./studio-bg3d-section-transform";
import { createStudioBg3dSectionCommands, type StudioBg3dSectionHost } from "./studio-bg3d-section-ports";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";

const PLANE = createStudioBg3dSectionPlane("plane", "단면", [2, 3, 4], [0, 0, 1]);
describe("단면 정면 카메라와 원자적 드래그", () => {
  it("카메라 잠금은 동일 컨트롤에만 복원하고 새 캡처 잠금을 풀지 않는다", () => {
    const lease = new StudioBg3dSectionOrbitLease(), controls = { enabled: true }, replacement = { enabled: false };
    lease.acquire(controls); lease.acquire(controls); expect(controls.enabled).toBe(false); lease.release(controls, true); expect(controls.enabled).toBe(true);
    lease.acquire(controls); lease.release(controls, false); expect(controls.enabled).toBe(false);
    controls.enabled = true; lease.acquire(controls); lease.release(replacement, true); expect(controls.enabled).toBe(false); expect(replacement.enabled).toBe(false);
    lease.acquire(replacement); lease.release(replacement, true); expect(replacement.enabled).toBe(false);
  });
  it.each(([[0, 0, 1], [0, 1, 0], [0, -1, 0], [1, 2, 3]] as const).map(normal => ({ normal })))("실제 평면 법선 $normal의 바깥쪽에서 중심을 보며 기존 거리·렌즈를 보존한다", ({ normal }) => {
    const plane = createStudioBg3dSectionPlane("p", "평면", [2, 3, 4], normal);
    const view: StudioBg3dCameraSettings = { ...BASE.camera, position: [4, 3, 12], target: [4, 3, 2], lensShift: [0.4, -0.3] };
    const next = { ...view, ...studioBg3dSectionFrontView(view, plane) }, direction = new Vector3(...next.target).sub(new Vector3(...next.position));
    expect(direction.length()).toBeCloseTo(10); expect(direction.normalize().dot(new Vector3(...plane.normal))).toBeCloseTo(1);
    expect(new Vector3(...(next.up ?? [0, 1, 0])).dot(direction)).toBeCloseTo(0); expect(next.target).toEqual(plane.origin);
    expect(next.lensShift).toEqual([0, 0]); expect(next.fovDegrees).toBe(view.fovDegrees); expect(next.zoom).toBe(view.zoom); expect(next.projection).toBe(view.projection);
  });
  it("정면 버튼은 호출 시점의 카메라 명령을 사용하고 캡처·기즈모 잠금은 거부한다", () => {
    const document = normalizeStudioBg3dSceneDocument({ ...BASE, render: { ...BASE.render, sectionPlanes: [PLANE] } });
    const source = { current: { document, primitives: [], customModels: [] } }, capture = { current: false };
    let patch: Partial<StudioBg3dCameraSettings> | null = null;
    const apply = vi.fn((change: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => { patch = change({ ...BASE.camera, position: [0, 0, 20], target: [0, 0, 0] }); return true; });
    const host: StudioBg3dSectionHost = { open: true, cameraLensInteractionLocked: () => false, captureInFlightRef: capture, physicsRuntimeSourceRef: source,
      readCurrentCanonicalSceneForShot: () => document, commitImmediateHistoryTransition: vi.fn(), setSceneBaseDocument: vi.fn(), updateCameraLens: apply };
    const ports = createStudioBg3dSectionCommands(host); expect(ports.faceCamera("plane")).toBeNull(); expect(patch).toMatchObject({ position: [2, 3, -16], target: [2, 3, 4] });
    expect(ports.faceCamera("missing")).toContain("없어"); capture.current = true; expect(ports.faceCamera("plane")).toContain("카메라"); expect(apply).toHaveBeenCalledOnce();
    capture.current = false; expect(createStudioBg3dSectionCommands({ ...host, isTransforming: true }).faceCamera("plane")).toContain("카메라");
  });
  it("정면 이동이 월드 예산 밖이면 중심을 임의로 자르지 않고 거부한다", () => {
    const plane = createStudioBg3dSectionPlane("p", "경계", [10000, 0, 0], [-1, 0, 0]);
    expect(() => studioBg3dSectionFrontView(BASE.camera, plane)).toThrow(/좌표 범위/u);
  });
  it("여러 미리보기 이동·회전을 하나의 기존 명령으로 커밋하고 undo/redo한다", () => {
    let document = normalizeStudioBg3dSceneDocument({ ...BASE, render: { ...BASE.render, sectionPlanes: [PLANE] } });
    const source = { current: { document, primitives: [], customModels: [] } };
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const snapshot = () => createStudioBg3dHistorySnapshot(source.current), timeline = resetStudioBg3dCommandHistory(refs, snapshot());
    const commit = vi.fn<NonNullable<StudioBg3dSectionHost["commitImmediateHistoryTransition"]>>((primitives, customModels, next) => {
      commitStudioBg3dHistoryTransition(refs, { before: snapshot(), after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: next }), commandId: "set-background", label: "단면 조작" });
    });
    const host: StudioBg3dSectionHost = { open: true, cameraLensInteractionLocked: () => false, physicsRuntimeSourceRef: source,
      readCurrentCanonicalSceneForShot: () => document, commitImmediateHistoryTransition: commit, setSceneBaseDocument: next => { document = next; source.current.document = next; } };
    const preview = vi.fn(), dragging = vi.fn(), controller = new StudioBg3dSectionTransformController({ available: () => true,
      read: () => ({ planes: document.render.sectionPlanes ?? [], session: "scene", shot: undefined }), preview, dragging,
      commit: (id, patch) => createStudioBg3dSectionCommands(host).update(id, patch), report: vi.fn() });
    expect(controller.begin("plane")).toBe(true);
    expect(controller.update([4, 5, 6], [1, 0, 0])).toBe(true); expect(controller.update([6, 7, 8], [0, 3, 0])).toBe(true);
    expect(document.render.sectionPlanes).toEqual([PLANE]); expect(commit).not.toHaveBeenCalled();
    expect(controller.finish()).toBe(true); expect(commit).toHaveBeenCalledOnce(); expect(document.render.sectionPlanes?.[0]).toMatchObject({ origin: [6, 7, 8], normal: [0, 1, 0] });
    expect(timeline.undo().state.document.render.sectionPlanes).toEqual([PLANE]); expect(timeline.redo().state.document.render.sectionPlanes?.[0]?.origin).toEqual([6, 7, 8]);
    expect(preview).toHaveBeenLastCalledWith(null); expect(dragging).toHaveBeenLastCalledWith(false);
    controller.begin("plane"); controller.finish(); expect(commit).toHaveBeenCalledOnce();
  });
  it.each(["capture", "session", "shot", "plane", "invalid", "cancel"] as const)("%s 중단은 미리보기만 버리고 이전·새 문서를 덮지 않는다", (kind) => {
    let available = true, snapshot: StudioBg3dSectionTransformSnapshot = { planes: [PLANE], session: "a", shot: "one" };
    const commit = vi.fn(() => null), preview = vi.fn(), dragging = vi.fn();
    const controller = new StudioBg3dSectionTransformController({ available: () => available, read: () => snapshot, commit, preview, dragging, report: vi.fn() });
    controller.begin("plane"); controller.update([10, 0, 0], [1, 0, 0]);
    if (kind === "capture") available = false;
    else if (kind === "session") snapshot = { ...snapshot, session: "b" };
    else if (kind === "shot") snapshot = { ...snapshot, shot: "two" };
    else if (kind === "plane") snapshot = { ...snapshot, planes: [{ ...PLANE, color: "#123456" }] };
    else if (kind === "invalid") expect(controller.update([10001, 0, 0], [0, 0, 0])).toBe(false);
    else controller.cancel();
    expect(controller.finish()).toBe(false); expect(commit).not.toHaveBeenCalled(); expect(preview).toHaveBeenLastCalledWith(null); expect(dragging).toHaveBeenLastCalledWith(false);
  });
});
