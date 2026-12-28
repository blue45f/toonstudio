import { describe, expect, it, vi } from "vitest";
import { constrainStudioBg3dPerspectiveCameraForEdit, readStudioBg3dPerspectiveLockField } from "../contracts/studio-bg3d-camera-perspective-lock";
import { applyStudioBg3dShot, captureStudioBg3dShot, createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dPerspectiveLockCommands } from "./studio-bg3d-perspective-lock-commands";
import { sameStudioBg3dNavigationView, StudioBg3dCameraNavigationHistory } from "./studio-bg3d-camera-navigation-history";
import type { StudioBg3dCameraSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

function documentWith(camera: Partial<StudioBg3dCameraSettings> = {}): StudioBg3dSceneDocument {
  const base = createDefaultStudioBg3dSceneDocument();
  return { ...base, camera: { ...base.camera, position: [0, 2, 10], target: [0, 2, 0], up: [0, 1, 0], ...camera } };
}
function required<T>(value: T | null): T { if (value === null) throw new Error("정본 결과가 필요합니다."); return value; }
const request = (id: string) => ({ id, name: id });

describe("2점 투시의 정본·컷·카메라 명령 계약", () => {
  it("기존 카메라는 새 키 없이 바이트 그대로 읽고 다시 저장한다", () => {
    const base = createDefaultStudioBg3dSceneDocument(), text = required(serializeStudioBg3dSceneDocument(base));
    expect(text).not.toContain("twoPointLocked");
    expect(serializeStudioBg3dSceneDocument(required(parseStudioBg3dSceneDocument(text)))).toBe(text);
  });

  it.each([true, false])("명시적 %s는 저장·복원하며 수평 Orbit의 ulp 오차도 그대로 보존한다", (twoPointLocked) => {
    const original = documentWith({ twoPointLocked, position: [0, 2.0000000000000004, 10] });
    const restored = required(parseStudioBg3dSceneDocument(required(serializeStudioBg3dSceneDocument(original))));
    expect(restored.camera).toEqual(original.camera);
  });

  it.each([null, 0, "true", {}, []].map(value => ({ value })))("잠금의 잘못된 값 $value를 저장 경계에서 거부한다", ({ value: twoPointLocked }) => {
    const base = documentWith();
    expect(serializeStudioBg3dSceneDocument({ ...base, camera: { ...base.camera, twoPointLocked } })).toBeNull();
  });

  it("getter를 실행하지 않고 잠금 accessor를 거부한다", () => {
    const getter = vi.fn(() => true), candidate = Object.defineProperty({}, "twoPointLocked", { get: getter });
    expect(() => readStudioBg3dPerspectiveLockField(candidate)).toThrow(TypeError);
    expect(getter).not.toHaveBeenCalled();
  });

  it("저장 중 수직 시선·기울기·정사영을 조용히 바꾸지 않고 거부한다", () => {
    const base = documentWith({ twoPointLocked: true });
    for (const camera of [
      { ...base.camera, target: [0, 4, 0] },
      { ...base.camera, target: [0, 0, 10] },
      { ...base.camera, up: [0.1, 1, 0] },
      { ...base.camera, projection: "orthographic" },
    ]) expect(serializeStudioBg3dSceneDocument({ ...base, camera })).toBeNull();
    const edited = constrainStudioBg3dPerspectiveCameraForEdit({ ...base.camera, target: [0, 7, 0] });
    expect(edited.target).toEqual([0, 2, 0]);
    expect(serializeStudioBg3dSceneDocument({ ...base, camera: edited })).not.toBeNull();
    const parallel = constrainStudioBg3dPerspectiveCameraForEdit({ ...base.camera, projection: "orthographic" });
    expect(parallel.twoPointLocked).toBe(false);
    expect(serializeStudioBg3dSceneDocument({ ...base, camera: parallel })).not.toBeNull();
  });

  it("새 컷은 꺼짐을 false로 기록하고 켜짐 컷과 교대로 적용한다", () => {
    const off = required(captureStudioBg3dShot(documentWith(), request("off")));
    expect(off.shots?.[0].camera?.twoPointLocked).toBe(false);
    const on = required(captureStudioBg3dShot({ ...off, camera: { ...off.camera, twoPointLocked: true, lensShift: [0.1, -0.3] } }, request("on")));
    const restored = required(parseStudioBg3dSceneDocument(required(serializeStudioBg3dSceneDocument(on))));
    const appliedOff = required(applyStudioBg3dShot(restored, "off"));
    expect(appliedOff.camera.twoPointLocked).toBe(false);
    const appliedOn = required(applyStudioBg3dShot(appliedOff, "on"));
    expect(appliedOn.camera.twoPointLocked).toBe(true);
    expect(appliedOn.camera.lensShift).toEqual([0.1, -0.3]);
    expect(appliedOn.camera.target[1]).toBe(appliedOn.camera.position[1]);
  });

  it("키가 없는 기존 부분 컷은 현재 잠금을 상속한다", () => {
    const base = documentWith({ twoPointLocked: true });
    const legacy = normalizeStudioBg3dSceneDocument({ ...base, shots: [{ id: "legacy", name: "legacy", camera: { fovDegrees: 40 } }] });
    expect(legacy.shots?.[0].camera).not.toHaveProperty("twoPointLocked");
    expect(required(applyStudioBg3dShot(legacy, "legacy")).camera).toMatchObject({ twoPointLocked: true, fovDegrees: 40 });
    expect(required(applyStudioBg3dShot({ ...legacy, camera: { ...legacy.camera, twoPointLocked: false } }, "legacy")).camera.twoPointLocked).toBe(false);
  });

  it("부분 컷에 명시한 2점 잠금과 정사영·피치·롤이 충돌하면 저장을 거부한다", () => {
    const base = documentWith();
    for (const camera of [{ twoPointLocked: true, projection: "orthographic" },
      { twoPointLocked: true, position: [0, 2, 10], target: [0, 4, 0] },
      { twoPointLocked: true, up: [0.6, 0.8, 0] }]) {
      expect(serializeStudioBg3dSceneDocument({ ...base, shots: [{ id: "invalid", name: "invalid", camera }] })).toBeNull();
    }
  });

  it("켜기·끄기는 기존 명령 이력에 각 한 단계이며 undo/redo가 원래 렌즈와 잠금을 복원한다", () => {
    let live = documentWith({ target: [0, 4, 0], zoom: 1.5, lensShift: [0.12, -0.04] });
    const before = live;
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const snapshot = (document: StudioBg3dSceneDocument) => createStudioBg3dHistorySnapshot({ document, primitives: [], customModels: [] });
    resetStudioBg3dCommandHistory(refs, snapshot(live));
    const commands = createStudioBg3dPerspectiveLockCommands({ blocked: () => false, finish: vi.fn(), read: () => live.camera, report: vi.fn(),
      update(patch) {
        const next = { ...live, camera: constrainStudioBg3dPerspectiveCameraForEdit({ ...live.camera, ...patch(live.camera) }) };
        required(serializeStudioBg3dSceneDocument(next));
        commitStudioBg3dHistoryTransition(refs, { before: snapshot(live), after: snapshot(next) }); live = next; return true;
      } });
    commands.apply(); const locked = live;
    expect(refs.historyRef.current).toHaveLength(2);
    expect(locked.camera.twoPointLocked).toBe(true);
    expect(locked.camera.lensShift?.[0]).toBe(0.12);
    commands.apply(); expect(refs.historyRef.current).toHaveLength(2);
    commands.reset(); expect(refs.historyRef.current).toHaveLength(3);
    expect(live.camera).toEqual({ ...locked.camera, twoPointLocked: false });
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toEqual(locked.camera);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.camera).toEqual(before.camera);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document.camera).toEqual(locked.camera);
  });

  it("캡처/다른 도구 잠금 때 수정하지 않고 정사영·정수직 보정은 설명하고 거부한다", () => {
    const update = vi.fn(() => true), report = vi.fn(), finish = vi.fn();
    let blocked = true, view = documentWith().camera;
    const commands = createStudioBg3dPerspectiveLockCommands({ blocked: () => blocked, finish, read: () => view, update, report });
    commands.apply(); commands.reset(); expect(update).not.toHaveBeenCalled(); expect(finish).not.toHaveBeenCalled();
    blocked = false; view = { ...view, projection: "orthographic" }; commands.apply();
    expect(report).toHaveBeenLastCalledWith(expect.stringContaining("원근"));
    view = { ...view, projection: "perspective", position: [0, 10, 0], target: [0, 0, 0] }; commands.apply();
    expect(report).toHaveBeenLastCalledWith(expect.stringContaining("정수직")); expect(update).not.toHaveBeenCalled();
  });

  it("복원 중 좌표나 화각이 비어 있으면 같은 구도로 표시하지 않는다", () => {
    const view = documentWith().camera;
    const { position, target, fovDegrees } = view;
    expect(sameStudioBg3dNavigationView({ position, target }, view)).toBe(false);
    expect(sameStudioBg3dNavigationView({ fovDegrees, target }, view)).toBe(false);
    expect(sameStudioBg3dNavigationView(view, { fovDegrees, position })).toBe(false);
  });

  it("동일한 수평 구도라도 잠금을 켜고 끈 이력을 구분한다", () => {
    const free = documentWith().camera, locked = { ...free, twoPointLocked: true };
    expect(sameStudioBg3dNavigationView(free, { ...free, twoPointLocked: false })).toBe(true);
    expect(sameStudioBg3dNavigationView(free, locked)).toBe(false);
    const history = new StudioBg3dCameraNavigationHistory(); history.record(free); history.record(locked);
    expect(history.count).toBe(2); expect(history.read(1)?.twoPointLocked).toBe(true);
    expect(history.acknowledge(0, locked)).toBe(false);
    expect(history.acknowledge(0, free)).toBe(true);
  });
});
