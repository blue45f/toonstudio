// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";

import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument } from "./character-surface-ink";
import { CHARACTER_SURFACE_INK_SQLITE_NAMESPACE } from "./character-surface-ink-storage";
import { clearCharacterSurfaceInkLayer } from "./character-surface-ink-layers";
import { CHARACTER_SURFACE_INK_GROUP_NAME, characterMeshConnectivitySignature, characterSurfaceObjectPath, characterSurfaceTopologyRevision } from "./character-surface-ink-three-mesh";
import { useCharacterSurfaceInkRuntime } from "./use-character-surface-ink-runtime";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { characterSurfaceInkProjectionKey } from "../application/character-authoring-sections";
import { characterDocumentHair, planCharacterDocumentSteps } from "../application/character-sculpt-document-plan";
import { createCharacterDocumentV2 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "../sculpt-workspace/character-sculpt-capability";
import { startCharacterPrecisionGesture } from "../ui/character-precision-gesture";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterSurfaceInkDocument } from "./character-surface-ink";

const GUEST_INK_NAMESPACE = CHARACTER_SURFACE_INK_SQLITE_NAMESPACE + "/null";
const db = vi.hoisted(() => ({ rows: new Map<string, string>(), writes: [] as { key: string; value: string }[] }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => db.rows.get(`${namespace}:${key}`) ?? null,
    set: async (key: string, value: string) => { db.rows.set(`${namespace}:${key}`, value); db.writes.push({ key, value }); },
  }) }),
}));
beforeEach(() => { db.rows.clear(); db.writes.length = 0; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const read = () => JSON.parse(db.rows.get(`${GUEST_INK_NAMESPACE}:model-a`)!) as CharacterSurfaceInkDocument;
const status = (document: CharacterSurfaceInkDocument) => document.layers[0]?.strokes[0]?.status;
/** 펜선 그룹 아래 리본 메시 수(레이어 그룹은 세지 않는다). */
function ribbons(scene: Scene): number {
  let count = 0;
  scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)?.traverse((object) => {
    if (object instanceof Mesh && object.userData.toonstudioSurfaceInk === true) count += 1;
  });
  return count;
}

function fixture(modelKey = "model-a") {
  const scene = new Scene();
  const root = new Group(); root.name = "character";
  const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial()); mesh.name = "face";
  root.add(mesh); scene.add(root);
  const id = characterSurfaceObjectPath(mesh);
  const revision = characterSurfaceTopologyRevision(modelKey, mesh);
  const anchor = { meshAssetId: id, topologyRevision: revision, primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
  const document = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", {
    strokeId: "stored-ink", meshAssetId: id, topologyRevision: revision, anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }], status: "valid",
    style: { color: "#171717", widthMode: "surface", baseWidth: 0.008, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0.35, surfaceOffset: 0.0008, cap: "round", join: "round", frontFacesOnly: true },
  });
  db.rows.set(`${GUEST_INK_NAMESPACE}:${modelKey}`, JSON.stringify(document));
  const h = { status: "ready", activeModelId: modelKey, vrm: { scene: root }, captureSceneGeneration: 1, captureRef: { current: { scene, camera: new PerspectiveCamera(), gl: { domElement: window.document.createElement("canvas") } } } } as unknown as StudioVrmPoserHost;
  const start = () => renderHook(({ revisionKey }) => useCharacterSurfaceInkRuntime({ h, modelKey, revisionKey }), { initialProps: { revisionKey: "r1" } });
  return { h, scene, root, mesh, document, start, modelKey, rendered: () => ribbons(scene) };
}

describe("surface ink topology on real mesh recovery", () => {
  async function drawable() {
    const f = fixture();
    const capture = f.h.captureRef.current!;
    const camera = capture.camera as PerspectiveCamera;
    camera.position.z = 2;
    camera.updateMatrixWorld();
    f.scene.updateMatrixWorld(true);
    if (!capture.gl) throw new Error("렌더러 대역 누락");
    const canvas = capture.gl.domElement;
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    act(() => hook.result.current.setActive(true));
    const draw = () => act(() => {
      for (const [type, x] of [["pointerdown", 45], ["pointermove", 55], ["pointerup", 55]] as const) {
        const event = new MouseEvent(type, { button: 0, clientX: x, clientY: 50, bubbles: true, cancelable: true });
        Object.defineProperties(event, { pointerId: { value: 1 }, pressure: { value: 0.5 } });
        canvas.dispatchEvent(event);
      }
    });
    return { ...f, hook, draw };
  }

  it("uses secure random bytes when randomUUID is unavailable and preserves both strokes through history", async () => {
    const f = await drawable();
    let sequence = 0;
    const getRandomValues = vi.fn((bytes: Uint8Array) => bytes.fill(++sequence));
    vi.stubGlobal("crypto", { getRandomValues });
    f.draw();
    f.draw();
    expect(getRandomValues).toHaveBeenCalledTimes(2);
    expect(f.hook.result.current.document.layers[0]?.strokes.map((stroke) => stroke.strokeId)).toEqual([
      "stored-ink", `ink:${"01".repeat(16)}`, `ink:${"02".repeat(16)}`,
    ]);
    act(() => f.hook.result.current.undo());
    expect(f.hook.result.current.strokeCount).toBe(2);
    act(() => f.hook.result.current.redo());
    expect(f.hook.result.current.strokeCount).toBe(3);
    await waitFor(() => expect(JSON.stringify(read())).toBe(JSON.stringify(f.hook.result.current.document)));
  });

  it("reports unavailable secure randomness without changing existing ink or history", async () => {
    const f = await drawable();
    vi.stubGlobal("crypto", undefined);
    f.draw();
    expect(f.hook.result.current.document).toEqual(f.document);
    expect(f.hook.result.current.canUndo).toBe(false);
    expect(f.hook.result.current.notice).toContain("식별자를 만들 수 없어요");
    expect(read()).toEqual(f.document);
  });

  it("같은 모델을 연 채 계정을 바꾸면 기존 리본을 떼고 돌아왔을 때만 복원한다", async () => {
    const { userId, authGeneration } = useApp.getState();
    const f = fixture();
    const hook = f.start();
    try {
      await waitFor(() => expect(f.rendered()).toBe(1));
      act(() => { useApp.setState({ userId: "writer-b", authGeneration: authGeneration + 1 }); });
      expect(f.rendered()).toBe(0);
      await waitFor(() => expect(hook.result.current.editable).toBe(true));
      expect(hook.result.current.strokeCount).toBe(0);
      expect(read()).toEqual(f.document);
      act(() => { useApp.setState({ userId, authGeneration: authGeneration + 2 }); });
      await waitFor(() => expect(f.rendered()).toBe(1));
      expect(hook.result.current.document).toEqual(f.document);
    } finally {
      hook.unmount();
      useApp.setState({ userId, authGeneration });
    }
  });

  it("reopens the same mesh with the exact saved valid stroke and no new Undo entry", async () => {
    const f = fixture(); const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(hook.result.current.document).toEqual(f.document);
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.canUndo).toBe(false);
    await waitFor(() => expect(read()).toEqual(f.document));
    expect(db.writes.every(({ value }) => value === JSON.stringify(f.document))).toBe(true);
  });

  it("preserves a pending read until the actual current model is attached and ready", async () => {
    const f = fixture(); f.h.status = "loading"; f.root.removeFromParent();
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(hook.result.current.document).toEqual(f.document);
    expect(f.rendered()).toBe(0);
    f.h.status = "ready"; hook.rerender({ revisionKey: "r1" });
    expect(hook.result.current.document).toEqual(f.document);
    f.scene.add(f.root); f.h.captureSceneGeneration = 2;
    hook.rerender({ revisionKey: "r1" });
    await waitFor(() => expect(f.rendered()).toBe(1));
    expect(hook.result.current.document).toEqual(f.document);
  });

  it("preserves changed topology as recoverable data and omits an invalid ribbon", async () => {
    const f = fixture(); const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    f.mesh.geometry = new PlaneGeometry(1, 1, 2, 2);
    hook.rerender({ revisionKey: "r2" });
    await waitFor(() => expect(status(hook.result.current.document)).toBe("needs-reprojection"));
    expect(f.rendered()).toBe(0);
    expect(hook.result.current.document.layers[0]?.strokes[0]?.anchors).toEqual(f.document.layers[0]?.strokes[0]?.anchors);
    await waitFor(() => expect(status(read())).toBe("needs-reprojection"));
  });

  it("marks a removed mesh only after the ready model's scene is confirmed", async () => {
    const f = fixture(); f.mesh.removeFromParent(); f.h.status = "loading";
    const hook = f.start(); await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(status(hook.result.current.document)).toBe("valid");
    f.h.status = "ready"; hook.rerender({ revisionKey: "r1" });
    await waitFor(() => expect(status(hook.result.current.document)).toBe("needs-reprojection"));
    expect(f.rendered()).toBe(0);
    expect(hook.result.current.strokeCount).toBe(1);
  });

  it("validates imported ink against each live mesh instead of its model key", async () => {
    const f = fixture(); const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    act(() => { hook.result.current.clear(); });
    act(() => { expect(hook.result.current.importJson(JSON.stringify(f.document))).toBe(true); });
    await waitFor(() => expect(hook.result.current.document).toEqual(f.document));
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.canUndo).toBe(true);
  });

  it("repairs an older false mismatch without changing the stored anchors", async () => {
    const f = fixture();
    const old = { ...f.document, layers: f.document.layers.map((layer) => ({ ...layer, strokes: layer.strokes.map((stroke) => ({ ...stroke, status: "needs-reprojection" as const })) })) };
    db.rows.set(`${GUEST_INK_NAMESPACE}:model-a`, JSON.stringify(old));
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.document).toEqual(f.document));
    await waitFor(() => expect(read()).toEqual(f.document));
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.canUndo).toBe(false);
  });

  it("retains a confirmed mismatch and recovers only when its matching mesh returns", async () => {
    const f = fixture(); const originalGeometry = f.mesh.geometry;
    f.mesh.geometry = new PlaneGeometry(1, 1, 2, 2);
    const hook = f.start();
    await waitFor(() => expect(status(hook.result.current.document)).toBe("needs-reprojection"));
    expect(f.rendered()).toBe(0);
    const mismatched = hook.result.current.document;
    hook.rerender({ revisionKey: "pose-only" });
    expect(hook.result.current.document).toBe(mismatched);
    f.mesh.geometry = originalGeometry; f.h.captureSceneGeneration = 2;
    hook.rerender({ revisionKey: "pose-only" });
    await waitFor(() => expect(hook.result.current.document).toEqual(f.document));
    expect(f.rendered()).toBe(1);
  });

  it("restores when R3F attaches the ready model later without another host generation", async () => {
    const f = fixture(); f.root.removeFromParent();
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(f.rendered()).toBe(0);
    act(() => { f.scene.add(f.root); });
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.document).toEqual(f.document);
    expect(hook.result.current.canUndo).toBe(false);
    act(() => { f.root.removeFromParent(); });
    expect(f.rendered()).toBe(0);
    act(() => { f.scene.add(f.root); });
    expect(f.rendered()).toBe(1);
  });

  it("does not rebuild into a foreign scene or after its effect is disposed", async () => {
    const f = fixture(); f.root.removeFromParent(); const otherScene = new Scene();
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    act(() => { otherScene.add(f.root); });
    expect(f.rendered()).toBe(0);
    expect(hook.result.current.document).toEqual(f.document);
    hook.unmount();
    act(() => { f.scene.add(f.root); });
    expect(f.rendered()).toBe(0);
  });

  it("keeps one ribbon owner across StrictMode, revision changes and scene replacement", async () => {
    const f = fixture();
    const hook = renderHook(({ revisionKey }) => useCharacterSurfaceInkRuntime({ h: f.h, modelKey: "model-a", revisionKey }), { initialProps: { revisionKey: "r1" }, wrapper: StrictMode });
    await waitFor(() => expect(f.rendered()).toBe(1));
    const oldGroup = f.scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)!;
    hook.rerender({ revisionKey: "r2" });
    expect(oldGroup.parent).toBeNull();
    // PNG/PSD 부위별 격리를 위해 펜선 소유자는 실제 모델 하위에 한 개만 둔다.
    expect(f.root.children.filter((child) => child.name === CHARACTER_SURFACE_INK_GROUP_NAME)).toHaveLength(1);
    expect(f.scene.children.filter((child) => child.name === CHARACTER_SURFACE_INK_GROUP_NAME)).toHaveLength(0);
    const nextScene = new Scene();
    f.h.captureRef.current!.scene = nextScene;
    f.h.captureSceneGeneration = 2;
    hook.rerender({ revisionKey: "r2" });
    expect(f.rendered()).toBe(0);
    act(() => { nextScene.add(f.root); });
    expect(ribbons(nextScene)).toBe(1);
    hook.unmount();
    expect(nextScene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
    act(() => { f.scene.add(f.root); });
    expect(f.rendered()).toBe(0);
  });

  it("requests a demand-rendered frame after restore, ink history changes and cleanup", async () => {
    const f = fixture();
    const presentedRibbonCounts: number[] = [];
    f.h.texturePaintInvalidateRef = { current: () => presentedRibbonCounts.push(f.rendered()) };
    const hook = f.start();
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(presentedRibbonCounts.at(-1)).toBe(1);
    act(() => { hook.result.current.clear(); });
    expect(presentedRibbonCounts.at(-1)).toBe(0);
    act(() => { hook.result.current.undo(); });
    expect(presentedRibbonCounts.at(-1)).toBe(1);
    act(() => { hook.result.current.redo(); });
    expect(presentedRibbonCounts.at(-1)).toBe(0);
    act(() => { hook.result.current.undo(); });
    hook.unmount();
    expect(presentedRibbonCounts.at(-1)).toBe(0);
  });
});

describe("V3 authority가 소유하는 표면 펜선", () => {
  it("별도 저장소의 오래된 획을 읽지 않고 V3 복원과 preview/cancel의 실제 메시를 반영한다", async () => {
    const f = fixture("controlled-model");
    const empty = createEmptyCharacterSurfaceInkDocument();
    const onDocumentChange = vi.fn();
    const hook = renderHook(({ document, ready }) => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey: "v3", authoringDocument: document,
      authoringReady: ready, onDocumentChange,
    }), { initialProps: { document: empty, ready: false } });
    expect(f.rendered()).toBe(0);
    act(() => hook.result.current.setActive(true));
    expect(hook.result.current.active).toBe(false);
    hook.rerender({ document: f.document, ready: true });
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.document).toBe(f.document);
    hook.rerender({ document: empty, ready: true });
    expect(f.rendered()).toBe(0);
    hook.rerender({ document: f.document, ready: true });
    expect(f.rendered()).toBe(1);
    await act(async () => { await Promise.resolve(); });
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(db.writes.filter((write) => write.key === f.modelKey)).toHaveLength(0);
    expect(hook.result.current.canUndo).toBe(false);
  });

  it("편집과 undo/redo를 V3 callback으로 보내고 독립 history나 저장을 만들지 않는다", () => {
    const f = fixture("controlled-model"); const onDocumentChange = vi.fn((_document: CharacterSurfaceInkDocument) => true);
    const authoringUndo = vi.fn(); const authoringRedo = vi.fn();
    const hook = renderHook(() => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey: "v3", authoringDocument: f.document,
      onDocumentChange, authoringUndo, authoringRedo, authoringCanUndo: true, authoringCanRedo: true,
    }));
    act(() => hook.result.current.clear());
    // 비우기는 활성 레이어의 획만 지운다(레이어는 남는다).
    expect(onDocumentChange).toHaveBeenCalledWith(clearCharacterSurfaceInkLayer(f.document, "default"));
    expect(onDocumentChange.mock.calls[0]?.[0]?.layers.map((layer) => layer.strokes.length)).toEqual([0]);
    act(() => { hook.result.current.undo(); hook.result.current.redo(); });
    expect(authoringUndo).toHaveBeenCalledOnce(); expect(authoringRedo).toHaveBeenCalledOnce();
    expect(hook.result.current.canUndo).toBe(true); expect(hook.result.current.canRedo).toBe(true);
    expect(db.writes.filter((write) => write.key === f.modelKey)).toHaveLength(0);
  });

  it("inline V3 callback이 바뀌어도 pointer 입력 사이의 획을 끊지 않는다", () => {
    const f = fixture("controlled-model"); const changed = vi.fn((_document: CharacterSurfaceInkDocument) => true);
    const capture = f.h.captureRef.current;
    if (!capture) throw new Error("장면이 없습니다.");
    const camera = capture.camera as PerspectiveCamera;
    camera.position.z = 2; camera.updateMatrixWorld(); f.scene.updateMatrixWorld(true);
    if (!capture.gl) throw new Error("렌더러 대역 누락");
    const canvas = capture.gl.domElement;
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
    const hook = renderHook(() => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey: "v3", authoringDocument: f.document,
      onDocumentChange: (document) => changed(document),
    }));
    act(() => hook.result.current.setActive(true));
    for (const [type, x] of [["pointerdown", 45], ["pointermove", 55], ["pointerup", 55]] as const) {
      act(() => {
        const event = new MouseEvent(type, { button: 0, clientX: x, clientY: 50, bubbles: true, cancelable: true });
        Object.defineProperties(event, { pointerId: { value: 1 }, pressure: { value: 0.5 } });
        canvas.dispatchEvent(event);
      });
    }
    expect(changed).toHaveBeenCalledOnce();
    const edited = changed.mock.calls[0]?.[0];
    expect(edited?.layers[0]?.strokes).toHaveLength(2);
    expect(edited?.layers[0]?.strokes[1]?.anchors.length).toBeGreaterThanOrEqual(2);
  });

  it("헤어 염색과 그라데이션 드래그·확정·되돌리기는 같은 리본을 쓰고 커트와 원고가 바뀌면 다시 투영한다", () => {
    const f = fixture();
    const profile = { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, modelId: f.modelKey, status: "ready" as const, humanoid: true };
    const base = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
      documentId: "character:ink", model: { assetId: f.modelKey, assetVersion: "1", contentSha256: null, mode: "compatible" },
      compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
      recipe: { version: 2, slots: {}, accessories: [], handPose: {} },
      colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
    }));
    const owner = new CharacterAuthoringAuthority(planCharacterDocumentSteps({ ...base, surfaceInk: f.document }, profile, "both", [
      { kind: "forge-hair", hair: { style: "bob", replaceOriginal: true, length: 0.7, frontTint: "#884422" } },
    ]));
    const current = () => owner.getSnapshot().previewDocument ?? owner.getSnapshot().document;
    const initial = current();
    const hook = renderHook(({ id }) => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, storageKey: id,
      revisionKey: characterSurfaceInkProjectionKey({ ...current(), documentId: id }),
      authoringDocument: current().surfaceInk, authoringEditable: !owner.getSnapshot().previewDocument,
    }), { initialProps: { id: initial.documentId } });
    const group = () => f.scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME);
    const first = group();
    expect(f.rendered()).toBe(1);
    const edit = startCharacterPrecisionGesture(owner, "shaper.precision/hair", "끝 색 시작 위치",
      (source, step) => planCharacterDocumentSteps(source, profile, "both", [step], { hairTip: "#aa3355" }));
    if (!edit) throw new Error("헤어 편집을 시작하지 못했습니다.");
    for (const gradientPosition of [0.15, 0.5, 0.77]) {
      expect(edit.preview({ kind: "forge-hair", hair: { gradientPosition, gradientSoftness: 0.4, frontTint: "#ffcc55" } })).toBe(true);
      hook.rerender({ id: initial.documentId });
      expect(current().surfaceInk).toBe(initial.surfaceInk);
      expect(group()).toBe(first);
    }
    edit.commit();
    hook.rerender({ id: initial.documentId });
    expect(group()).toBe(first);
    expect(characterDocumentHair(current())).toMatchObject({ gradientPosition: 0.77, tipColor: "#aa3355" });
    expect(owner.getSnapshot().historyLength).toBe(1);
    expect(owner.undo()).toBe(true);
    hook.rerender({ id: initial.documentId });
    expect(characterDocumentHair(current())).toEqual(characterDocumentHair(initial));
    expect(group()).toBe(first);
    expect(owner.redo()).toBe(true);
    hook.rerender({ id: initial.documentId });
    expect(group()).toBe(first);

    const cut = startCharacterPrecisionGesture(owner, "shaper.precision/cut", "길이",
      (source, step) => planCharacterDocumentSteps(source, profile, "both", [step]));
    if (!cut) throw new Error("커트 편집을 시작하지 못했습니다.");
    const tintedKey = characterSurfaceInkProjectionKey(current());
    expect(cut.preview({ kind: "forge-hair", hair: { style: "bob" } })).toBe(true);
    expect(characterDocumentHair(current()).frontTint).toBeUndefined();
    expect(characterSurfaceInkProjectionKey(current())).not.toBe(tintedKey);
    expect(cut.preview({ kind: "forge-hair", hair: { length: 1.2, gradientPosition: 0.3 } })).toBe(true);
    hook.rerender({ id: initial.documentId });
    expect(current().surfaceInk).not.toBe(initial.surfaceInk);
    expect(current().surfaceInk.layers).toBe(initial.surfaceInk.layers);
    const changed = group();
    expect(changed).not.toBe(first);
    cut.cancel();
    hook.rerender({ id: initial.documentId });
    expect(group()).not.toBe(changed);
    const restored = group();
    hook.rerender({ id: "character:other" });
    expect(group()).not.toBe(restored);
    expect(f.rendered()).toBe(1);
    expect(db.writes).toHaveLength(0);
  });

  it("미리보기 도중 연결된 프리셋의 펜선은 편집 잠금이 풀릴 때 한 번만 확정한다", () => {
    const f = fixture();
    const topologyRevision = `preset-ink:${characterMeshConnectivitySignature(f.mesh)}`;
    const pending: CharacterSurfaceInkDocument = {
      version: 1,
      layers: f.document.layers.map(layer => ({ ...layer, strokes: layer.strokes.map(stroke => ({
        ...stroke, topologyRevision, status: "needs-reprojection" as const,
        anchors: stroke.anchors.map(anchor => ({ ...anchor, topologyRevision })),
      })) })),
    };
    const upgraded = vi.fn<(document: CharacterSurfaceInkDocument) => void>();
    const hook = renderHook(({ editable }) => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey: "preset", authoringDocument: pending,
      authoringEditable: editable, onPresetInkReconciled: upgraded,
    }), { initialProps: { editable: false } });
    expect(upgraded).not.toHaveBeenCalled();
    hook.rerender({ editable: true });
    hook.rerender({ editable: true });
    expect(upgraded).toHaveBeenCalledOnce();
    expect(upgraded.mock.calls[0]?.[0].layers[0]?.strokes[0]).toMatchObject({
      status: "valid", topologyRevision: characterSurfaceTopologyRevision(f.modelKey, f.mesh),
    });
    expect(status(pending)).toBe("needs-reprojection");
  });

  it("미리보기 중에는 실제 펜선 표시를 유지하고 편집만 차단한다", () => {
    const f = fixture("controlled-model"); const onDocumentChange = vi.fn();
    const hook = renderHook(() => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey: "preview", authoringDocument: f.document,
      authoringReady: true, authoringEditable: false, onDocumentChange,
    }));
    expect(f.rendered()).toBe(1);
    act(() => { hook.result.current.clear(); hook.result.current.setActive(true); });
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(hook.result.current.active).toBe(false);
    expect(hook.result.current.notice).toContain("미리보기를 적용하거나 취소");
    expect(hook.result.current.document).toBe(f.document);
  });

  it("topology 변경 preview에서는 원본 앵커를 보존하고 잘못된 메시를 제거한다", () => {
    const f = fixture("controlled-model"); const originalGeometry = f.mesh.geometry; const onDocumentChange = vi.fn();
    const hook = renderHook(({ revisionKey }) => useCharacterSurfaceInkRuntime({
      h: f.h, modelKey: f.modelKey, revisionKey, authoringDocument: f.document, onDocumentChange,
    }), { initialProps: { revisionKey: "v3" } });
    expect(f.rendered()).toBe(1);
    f.mesh.geometry = new PlaneGeometry(1, 1, 2, 2);
    hook.rerender({ revisionKey: "v3:preview" });
    expect(f.rendered()).toBe(0);
    expect(hook.result.current.document).toBe(f.document);
    expect(hook.result.current.notice).toContain("원본을 보존");
    f.mesh.geometry = originalGeometry;
    hook.rerender({ revisionKey: "v3:cancel" });
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.document.layers[0]?.strokes[0]?.anchors).toBe(f.document.layers[0]?.strokes[0]?.anchors);
    expect(onDocumentChange).not.toHaveBeenCalled(); expect(db.writes.filter((write) => write.key === f.modelKey)).toHaveLength(0);
  });

  it("separates local storage by storageKey while reconciling topology against modelKey", async () => {
    const f = fixture("shared-model");
    db.rows.delete(`${GUEST_INK_NAMESPACE}:${f.modelKey}`);
    db.rows.set(`${GUEST_INK_NAMESPACE}:doc:one`, JSON.stringify(f.document));
    const emptyDoc = createEmptyCharacterSurfaceInkDocument();
    const hook = renderHook(
      ({ storageKey }: { storageKey: string }) => useCharacterSurfaceInkRuntime({
        h: f.h, modelKey: f.modelKey, storageKey, revisionKey: "r1",
      }),
      { initialProps: { storageKey: "doc:one" } },
    );
    await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
    expect(f.rendered()).toBe(1);
    expect(hook.result.current.document).toEqual(f.document);

    hook.rerender({ storageKey: "doc:two" });
    await waitFor(() => expect(hook.result.current.document).toEqual(emptyDoc));
    expect(f.rendered()).toBe(0);
    expect(JSON.parse(db.rows.get(`${GUEST_INK_NAMESPACE}:doc:one`)!)).toEqual(f.document);
  });
});
