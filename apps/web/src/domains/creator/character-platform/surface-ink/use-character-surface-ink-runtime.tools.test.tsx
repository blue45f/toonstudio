// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from "three";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink";

import { characterSurfaceInkBvhLoader } from "./character-surface-ink-bvh";
import { updateCharacterSurfaceInkLayer } from "./character-surface-ink-layers";
import { CHARACTER_SURFACE_INK_SQLITE_NAMESPACE } from "./character-surface-ink-storage";
import { CHARACTER_SURFACE_INK_GROUP_NAME, characterSurfaceObjectPath, characterSurfaceTopologyRevision } from "./character-surface-ink-three-mesh";
import { useCharacterSurfaceInkRuntime } from "./use-character-surface-ink-runtime";

import type { CharacterSurfaceInkOutlineSettings } from "./character-surface-ink-outline-color";
import type {
  CharacterSurfaceInkDocument,
  CharacterSurfaceInkStroke,
} from "../../contracts/character-document/character-surface-ink-schema";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const GUEST_INK_NAMESPACE = CHARACTER_SURFACE_INK_SQLITE_NAMESPACE + "/null";
const db = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => db.rows.get(`${namespace}:${key}`) ?? null,
    set: async (key: string, value: string) => { db.rows.set(`${namespace}:${key}`, value); },
  }) }),
}));

/** 시험이 「BVH 런타임을 아직 불러오는 중」을 흉내 낼 수 있게 진짜 로더를 감싼다(기본은 그대로 통과). */
const bvhGate = vi.hoisted(() => ({ hidePeek: false, wait: null as Promise<void> | null }));
vi.mock("./character-surface-ink-bvh", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./character-surface-ink-bvh")>();
  const loader = actual.characterSurfaceInkBvhLoader;
  return {
    ...actual,
    characterSurfaceInkBvhLoader: Object.freeze({
      load: async () => {
        const runtime = await loader.load();
        if (bvhGate.wait) await bvhGate.wait;
        return runtime;
      },
      peek: () => (bvhGate.hidePeek ? null : loader.peek()),
    }),
  };
});

beforeAll(async () => { await characterSurfaceInkBvhLoader.load(); });
beforeEach(() => { db.rows.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); bvhGate.hidePeek = false; bvhGate.wait = null; });

const MODEL_KEY = "model-tools";

interface PointerInit {
  /** 손가락 · 펜의 식별자. 기본 1. */
  readonly id?: number;
  readonly x: number;
  readonly y?: number;
  readonly time?: number;
  readonly pointerType?: string;
  readonly pressure?: number;
}

function fixture() {
  const scene = new Scene();
  const root = new Group(); root.name = "character";
  const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial()); mesh.name = "face";
  root.add(mesh); scene.add(root);
  const meshAssetId = characterSurfaceObjectPath(mesh);
  const topologyRevision = characterSurfaceTopologyRevision(MODEL_KEY, mesh);
  const anchor = { meshAssetId, topologyRevision, primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
  // 왼쪽 가장자리(x = −0.5)를 따라 위에서 아래로 그은 획.
  const stored: CharacterSurfaceInkStroke = {
    strokeId: "stored-ink", meshAssetId, topologyRevision, anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }], status: "valid",
    style: { color: "#171717", widthMode: "surface", baseWidth: 0.008, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0.35, surfaceOffset: 0.0008, cap: "round", join: "round", frontFacesOnly: true },
  };
  const document = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", stored);
  const camera = new PerspectiveCamera();
  camera.position.z = 2;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  const canvas = window.document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  /** 뷰포트 다시 그리기 요청(부를 때마다 한 프레임). */
  const invalidate = vi.fn();
  const h = { status: "ready", activeModelId: MODEL_KEY, vrm: { scene: root }, captureSceneGeneration: 1, captureRef: { current: { scene, camera, gl: { domElement: canvas } } }, texturePaintInvalidateRef: { current: invalidate } } as unknown as StudioVrmPoserHost;
  const ribbonMeshes = () => {
    const found: Mesh[] = [];
    scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)?.traverse((object) => {
      if (object instanceof Mesh && object.userData.toonstudioSurfaceInk === true) found.push(object);
    });
    return found;
  };
  const pointer = (type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture", init: PointerInit) => {
    const event = new MouseEvent(type, { button: 0, clientX: init.x, clientY: init.y ?? 50, bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      pointerId: { value: init.id ?? 1 },
      pressure: { value: init.pressure ?? 0.5 },
      ...(init.pointerType ? { pointerType: { value: init.pointerType } } : {}),
      ...(init.time === undefined ? {} : { timeStamp: { value: init.time } }),
    });
    canvas.dispatchEvent(event);
  };
  /** 누르기 → 끌기 → 떼기. 점 사이 16 ms. */
  const drag = (xs: readonly number[], init: Omit<PointerInit, "x" | "time"> = {}) => act(() => {
    xs.forEach((x, index) => {
      const type = index === 0 ? "pointerdown" : index === xs.length - 1 ? "pointerup" : "pointermove";
      pointer(type, { ...init, x, time: 1_000 + index * 16 });
    });
  });
  return { scene, root, mesh, canvas, h, invalidate, anchor, stored, document, ribbonMeshes, pointer, drag };
}

type Fixture = ReturnType<typeof fixture>;

function controlled(f: Fixture, document: CharacterSurfaceInkDocument, outline: CharacterSurfaceInkOutlineSettings | null = null) {
  const onDocumentChange = vi.fn((_document: CharacterSurfaceInkDocument) => true);
  const undo = vi.fn(), redo = vi.fn();
  const hook = renderHook((props: { document: CharacterSurfaceInkDocument; outline: CharacterSurfaceInkOutlineSettings | null }) => useCharacterSurfaceInkRuntime({
    h: f.h, modelKey: MODEL_KEY, revisionKey: "v3", authoringDocument: props.document, onDocumentChange, outline: props.outline,
    authoringUndo: undo, authoringRedo: redo,
  }), { initialProps: { document, outline } });
  return { hook, onDocumentChange, undo, redo };
}

async function uncontrolled(f: Fixture) {
  db.rows.set(`${GUEST_INK_NAMESPACE}:${MODEL_KEY}`, JSON.stringify(f.document));
  const hook = renderHook(() => useCharacterSurfaceInkRuntime({ h: f.h, modelKey: MODEL_KEY, revisionKey: "r1" }));
  await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
  return hook;
}

const strokesOf = (document: CharacterSurfaceInkDocument | undefined, layerIndex = 0) => document?.layers[layerIndex]?.strokes ?? [];

describe("빈 펜선 문서", () => {
  it("첫 획 전에는 장면을 찾지 않고, 마지막 획을 지우면 해제한 뒤 복원할 때 다시 연결한다", () => {
    const f = fixture();
    const sceneScan = vi.spyOn(f.scene, "traverse");
    const modelScan = vi.spyOn(f.root, "traverse");
    const lookup = vi.spyOn(f.scene, "getObjectById");
    const empty = createEmptyCharacterSurfaceInkDocument();
    const { hook } = controlled(f, empty);
    hook.rerender({ document: createEmptyCharacterSurfaceInkDocument(), outline: { outlineColorHex: "#ff0000" } });
    expect(lookup).not.toHaveBeenCalled();
    expect(sceneScan).not.toHaveBeenCalled();
    expect(modelScan).not.toHaveBeenCalled();
    expect(f.invalidate).not.toHaveBeenCalled();
    expect(f.root.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();

    hook.rerender({ document: f.document, outline: null });
    const first = f.ribbonMeshes()[0];
    if (!first) throw new Error("첫 획을 그리지 못했어요.");
    const dispose = vi.spyOn(first.geometry, "dispose");
    sceneScan.mockClear();
    hook.rerender({ document: empty, outline: null });
    expect(dispose).toHaveBeenCalledOnce();
    expect(sceneScan).not.toHaveBeenCalled();
    expect(f.root.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
    hook.rerender({ document: f.document, outline: null });
    expect(f.ribbonMeshes()).toHaveLength(1);
    hook.unmount();
    expect(f.root.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
  });

  it("첫 획 전에도 외곽선 따라가기를 선택하면 모델의 현재 외곽선 견본을 보여 준다", () => {
    const f = fixture();
    Object.assign(f.mesh.material, { isMToonMaterial: true, outlineColorFactor: new Color("#712dd2") });
    const { hook } = controlled(f, createEmptyCharacterSurfaceInkDocument());
    act(() => hook.result.current.selectBrushStyle("contour"));
    expect(hook.result.current.outlineColor).toBe("#712dd2");
    expect(f.root.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)).toBeUndefined();
  });
});

describe("3D 펜선 입력 중 이력 이동", () => {
  it("첫 실행 취소는 진행 중인 펜만 떼고 뒤따른 캡처 해제와 포인터 종료는 아무것도 저장하지 않는다", () => {
    const f = fixture();
    const release = vi.fn();
    Object.assign(f.canvas, { releasePointerCapture: release });
    const { hook, onDocumentChange, undo } = controlled(f, f.document);
    act(() => hook.result.current.setActive(true));
    expect(hook.result.current.canUndo).toBe(false);
    act(() => { f.pointer("pointerdown", { x: 40 }); f.pointer("pointermove", { x: 50 }); });
    expect(hook.result.current.canUndo).toBe(true);
    act(() => hook.result.current.undo());
    expect(release).toHaveBeenCalledWith(1);
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.notice).toContain("3D 펜선을 취소했어요");
    act(() => { f.pointer("lostpointercapture", { x: 50 }); f.pointer("pointerup", { x: 51 }); });
    expect(undo).not.toHaveBeenCalled();
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(hook.result.current.strokeCount).toBe(1);
    act(() => hook.result.current.undo());
    expect(undo).toHaveBeenCalledOnce();
  });

  it("다시 실행으로 지우개 미리보기부터 복원하고 이전에 취소한 획은 다음 다시 실행에 남긴다", async () => {
    const f = fixture();
    const hook = await uncontrolled(f);
    act(() => hook.result.current.setActive(true));
    f.drag([40, 45, 50]);
    expect(hook.result.current.strokeCount).toBe(2);
    act(() => hook.result.current.undo());
    expect(hook.result.current.canRedo).toBe(true);
    act(() => hook.result.current.setTool("eraser"));
    act(() => f.pointer("pointerdown", { x: 24 }));
    expect(f.ribbonMeshes().map(item => item.visible)).toEqual([false]);
    act(() => hook.result.current.redo());
    expect(f.ribbonMeshes().map(item => item.visible)).toEqual([true]);
    act(() => f.pointer("pointerup", { x: 24 }));
    expect(hook.result.current.strokeCount).toBe(1);
    expect(hook.result.current.canRedo).toBe(true);
    act(() => hook.result.current.redo());
    expect(hook.result.current.strokeCount).toBe(2);
  });

  it("대칭 계산 도중 다시 실행으로 취소한 획은 새로 그린 뒤에도 뒤늦게 저장되지 않는다", async () => {
    const f = fixture();
    const { hook, onDocumentChange, redo } = controlled(f, f.document);
    let open = () => {};
    bvhGate.wait = new Promise<void>(resolve => { open = () => resolve(); });
    bvhGate.hidePeek = true;
    act(() => { hook.result.current.setSymmetry(true); hook.result.current.setActive(true); });
    f.drag([60, 63, 66, 70]);
    act(() => hook.result.current.redo());
    expect(hook.result.current.inProgress).toBe(false);
    expect(redo).not.toHaveBeenCalled();
    act(() => hook.result.current.setSymmetry(false));
    f.drag([40, 45, 50]);
    await act(async () => { open(); await bvhGate.wait; });
    expect(onDocumentChange).toHaveBeenCalledOnce();
    expect(strokesOf(onDocumentChange.mock.calls[0]?.[0])).toHaveLength(2);
  });

  it("늦게 준비된 대칭 획 중 가장 최근 것만 취소하고 앞선 획의 색과 대칭 쌍은 유지한다", async () => {
    const f = fixture();
    const { hook, onDocumentChange, undo } = controlled(f, f.document);
    let open = () => {};
    bvhGate.wait = new Promise<void>(resolve => { open = () => resolve(); });
    bvhGate.hidePeek = true;
    act(() => { hook.result.current.setSymmetry(true); hook.result.current.setActive(true); });
    f.drag([60, 63, 66, 70]);
    act(() => hook.result.current.setStyle({ color: "#dd0044" }));
    f.drag([56, 60, 64, 68]);
    act(() => hook.result.current.undo());
    expect(hook.result.current.inProgress).toBe(true);
    await act(async () => { open(); await bvhGate.wait; });
    expect(undo).not.toHaveBeenCalled();
    expect(onDocumentChange).toHaveBeenCalledOnce();
    const strokes = strokesOf(onDocumentChange.mock.calls[0]?.[0]);
    expect(strokes).toHaveLength(3);
    expect(strokes[1].style.color).toBe("#171717");
    expect(strokes[1].pairId).toBeTruthy();
    expect(strokes[2].pairId).toBe(strokes[1].pairId);
    expect(hook.result.current.inProgress).toBe(false);
  });

  it("같은 모델의 다른 원고로 바뀐 뒤에는 눌러 둔 펜과 대칭 계산 결과를 새 레이어에 넣지 않는다", async () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    let open = () => {};
    bvhGate.wait = new Promise<void>(resolve => { open = () => resolve(); });
    bvhGate.hidePeek = true;
    act(() => { hook.result.current.setSymmetry(true); hook.result.current.setActive(true); });
    f.drag([60, 63, 66, 70]);
    act(() => { f.pointer("pointerdown", { x: 40 }); f.pointer("pointermove", { x: 50 }); });
    hook.rerender({ document: createEmptyCharacterSurfaceInkDocument(), outline: null });
    act(() => f.pointer("pointerup", { x: 51 }));
    await act(async () => { open(); await bvhGate.wait; });
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(hook.result.current.strokeCount).toBe(0);
    expect(hook.result.current.inProgress).toBe(false);
  });
});

describe("3D 펜선 지우개", () => {
  it("문지르는 동안은 리본만 숨기고, 뗄 때 한 번만 커밋한다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24 }); f.pointer("pointermove", { x: 25, y: 52 }); });
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(f.ribbonMeshes().filter((ribbon) => ribbon.visible)).toHaveLength(0);
    act(() => { f.pointer("pointerup", { x: 25, y: 52 }); });
    expect(onDocumentChange).toHaveBeenCalledOnce();
    expect(strokesOf(onDocumentChange.mock.calls[0]?.[0])).toHaveLength(0);
    expect(hook.result.current.notice).toContain("펜선 1개를 지웠어요");
  });

  it("지우개 한 번은 되돌리기 한 단계다", async () => {
    const f = fixture();
    const hook = await uncontrolled(f);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    f.drag([24, 25, 26]);
    expect(hook.result.current.strokeCount).toBe(0);
    expect(hook.result.current.canUndo).toBe(true);
    act(() => hook.result.current.undo());
    expect(hook.result.current.strokeCount).toBe(1);
    expect(hook.result.current.canUndo).toBe(false);
  });

  it("취소하면 숨긴 리본을 되돌리고 커밋하지 않는다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24 }); f.pointer("pointercancel", { x: 24 }); });
    expect(onDocumentChange).not.toHaveBeenCalled();
    expect(f.ribbonMeshes().every((ribbon) => ribbon.visible)).toBe(true);
    expect(hook.result.current.notice).toContain("지우기를 취소했어요");
  });

  it("포인터 캡처를 잃으면 취소로 끝내고 숨긴 리본을 되돌린 뒤 다음 지우기를 받는다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24 }); f.pointer("pointermove", { x: 25, y: 52 }); });
    expect(f.ribbonMeshes().filter((ribbon) => ribbon.visible)).toHaveLength(0);
    // 떼기 없이 캡처만 잃었다(다른 요소가 캡처를 가져가거나 창이 포커스를 잃는 등).
    act(() => { f.pointer("lostpointercapture", { x: 25, y: 52 }); });
    expect(f.ribbonMeshes().every((ribbon) => ribbon.visible)).toBe(true);
    expect(hook.result.current.notice).toContain("지우기를 취소했어요");
    expect(onDocumentChange).not.toHaveBeenCalled();
    f.drag([24, 25, 26]);
    expect(onDocumentChange).toHaveBeenCalledOnce();
  });

  it("문지르는 동안 펜으로 바꾸면 숨긴 리본을 바로 되돌리고, 떼도 지우지 않는다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24 }); f.pointer("pointermove", { x: 25, y: 52 }); });
    expect(f.ribbonMeshes().filter((ribbon) => ribbon.visible)).toHaveLength(0);
    act(() => hook.result.current.setTool("pen"));
    expect(f.ribbonMeshes().every((ribbon) => ribbon.visible)).toBe(true);
    expect(hook.result.current.notice).toContain("지우기를 취소했어요");
    act(() => { f.pointer("pointerup", { x: 25, y: 52 }); });
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  it("문지르다 둘째 손가락이 닿으면 숨긴 리본을 바로 되돌리고, 떼도 지우지 않는다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24, pointerType: "touch" }); f.pointer("pointermove", { x: 25, y: 52, pointerType: "touch" }); });
    expect(f.ribbonMeshes().filter((ribbon) => ribbon.visible)).toHaveLength(0);
    act(() => { f.pointer("pointerdown", { id: 2, x: 60, pointerType: "touch" }); });
    expect(f.ribbonMeshes().every((ribbon) => ribbon.visible)).toBe(true);
    expect(hook.result.current.notice).toBe("손가락이 하나 더 닿아 지우기를 취소했어요.");
    act(() => { f.pointer("pointerup", { x: 25, y: 52, pointerType: "touch" }); f.pointer("pointerup", { id: 2, x: 60, pointerType: "touch" }); });
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  it("이미 숨긴 획 위를 계속 문지르면 뷰포트를 다시 그리지 않는다", () => {
    const f = fixture();
    // 왼쪽 가장자리를 따라 위 → 가운데 → 아래로 그은 두 구간짜리 획.
    const long = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", {
      ...f.stored,
      strokeId: "long-ink",
      anchors: [f.anchor, { ...f.anchor, barycentric: [0.5, 0.5, 0] }, { ...f.anchor, barycentric: [0, 1, 0] }],
    });
    const { hook, onDocumentChange } = controlled(f, long);
    act(() => { hook.result.current.setTool("eraser"); hook.result.current.setEraseMode("partial"); hook.result.current.setActive(true); });
    act(() => { f.pointer("pointerdown", { x: 24, y: 30 }); });
    expect(f.ribbonMeshes().filter((ribbon) => ribbon.visible)).toHaveLength(0);
    const frames = f.invalidate.mock.calls.length;
    // 아래 구간도 새로 맞지만 이미 숨긴 리본이라 미리보기는 그대로다.
    act(() => { f.pointer("pointermove", { x: 24, y: 70 }); });
    expect(f.invalidate.mock.calls.length).toBe(frames);
    act(() => { f.pointer("pointerup", { x: 24, y: 70 }); });
    expect(onDocumentChange).toHaveBeenCalledOnce();
    // 「지나간 부분만」인데 획이 통째로 사라졌다 — 끌기가 아래 구간도 맞혔다는 뜻이다.
    expect(strokesOf(onDocumentChange.mock.calls[0]?.[0])).toHaveLength(0);
  });
});

describe("3D 펜선 도구 바꾸기 · 대칭 준비", () => {
  it("그리는 동안 지우개로 바꾸면 그리던 획을 저장하지 않는다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => hook.result.current.setActive(true));
    act(() => {
      f.pointer("pointerdown", { x: 40, time: 1_000 });
      f.pointer("pointermove", { x: 45, time: 1_016 });
      f.pointer("pointermove", { x: 50, time: 1_032 });
    });
    act(() => hook.result.current.setTool("eraser"));
    expect(hook.result.current.notice).toContain("3D 펜선을 취소했어요");
    act(() => { f.pointer("pointerup", { x: 55, time: 1_048 }); });
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  it("좌우 대칭을 준비하는 동안 그리기를 끝내면 획을 저장하지 않았다고 알린다", async () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    let open: () => void = () => {};
    bvhGate.wait = new Promise<void>((resolve) => { open = () => resolve(); });
    bvhGate.hidePeek = true;
    act(() => { hook.result.current.setSymmetry(true); hook.result.current.setActive(true); });
    f.drag([60, 63, 66, 70]);
    expect(hook.result.current.notice).toContain("좌우 대칭을 준비하는 중이에요");
    act(() => hook.result.current.setActive(false));
    await act(async () => { open(); await Promise.resolve(); });
    await waitFor(() => expect(hook.result.current.notice).toContain("3D 펜선을 취소했어요"));
    expect(onDocumentChange).not.toHaveBeenCalled();
  });
});

describe("3D 펜선 좌우 대칭", () => {
  it("대칭 획을 원본과 같은 짝 식별자로 한 번에 커밋한다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setSymmetry(true); hook.result.current.setActive(true); });
    f.drag([60, 63, 66, 70]);
    expect(onDocumentChange).toHaveBeenCalledOnce();
    const strokes = strokesOf(onDocumentChange.mock.calls[0]?.[0]);
    expect(strokes).toHaveLength(3);
    const [source, mirror] = strokes.slice(1);
    expect(source?.pairId).toBeTruthy();
    expect(mirror?.pairId).toBe(source?.pairId);
    expect(mirror?.strokeId).not.toBe(source?.strokeId);
    expect(mirror?.status).toBe("valid");
    expect(mirror?.anchors).toHaveLength(source?.anchors.length ?? -1);
    expect(hook.result.current.notice).toContain("좌우 대칭으로 저장했어요");
  });

  it("대칭이 꺼져 있으면 짝 식별자 없이 한 획만 저장한다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => hook.result.current.setActive(true));
    f.drag([60, 63, 66, 70]);
    const strokes = strokesOf(onDocumentChange.mock.calls[0]?.[0]);
    expect(strokes).toHaveLength(2);
    expect(strokes[1]?.pairId).toBeUndefined();
  });
});

describe("3D 펜선 레이어 잠금 · 숨김", () => {
  it("잠긴 활성 레이어에는 그리지도 지우지도 비우지도 않는다", () => {
    const f = fixture();
    const locked = updateCharacterSurfaceInkLayer(f.document, "default", { locked: true });
    const { hook, onDocumentChange } = controlled(f, locked);
    act(() => hook.result.current.setActive(true));
    f.drag([40, 45, 50]);
    expect(hook.result.current.notice).toContain("잠긴 레이어에는 그릴 수 없어요");
    act(() => hook.result.current.setTool("eraser"));
    f.drag([24, 25]);
    expect(hook.result.current.notice).toContain("잠긴 레이어에서는 지울 수 없어요");
    act(() => hook.result.current.clear());
    expect(hook.result.current.notice).toContain("잠긴 레이어는 비울 수 없어요");
    expect(onDocumentChange).not.toHaveBeenCalled();
  });

  it("숨긴 활성 레이어에는 그리지 않는다", () => {
    const f = fixture();
    const hidden = updateCharacterSurfaceInkLayer(f.document, "default", { visible: false });
    const { hook, onDocumentChange } = controlled(f, hidden);
    act(() => hook.result.current.setActive(true));
    f.drag([40, 45, 50]);
    expect(hook.result.current.notice).toContain("숨긴 레이어에는 그릴 수 없어요");
    expect(onDocumentChange).not.toHaveBeenCalled();
  });
});

describe("3D 펜선 레이어 동작", () => {
  it("비우기는 활성 레이어의 획만 지운다", () => {
    const f = fixture();
    const second = addCharacterSurfaceInkStroke(f.document, "layer:top", { ...f.stored, strokeId: "top-ink" });
    const { hook, onDocumentChange } = controlled(f, second);
    expect(hook.result.current.activeLayerId).toBe("layer:top");
    act(() => hook.result.current.clear());
    expect(onDocumentChange).toHaveBeenCalledOnce();
    const cleared = onDocumentChange.mock.calls[0]?.[0];
    expect(cleared?.layers.map((layer) => [layer.layerId, layer.strokes.length])).toEqual([["default", 1], ["layer:top", 0]]);
  });

  it("불투명도는 끄는 동안 재질만 바꾸고 놓을 때 한 번 커밋한다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    const material = f.ribbonMeshes()[0]?.material;
    if (!(material instanceof MeshBasicMaterial)) throw new Error("리본 재질이 없어요.");
    act(() => { hook.result.current.previewLayerOpacity("default", 0.6); hook.result.current.previewLayerOpacity("default", 0.4); });
    expect(material.opacity).toBeCloseTo(0.4);
    expect(onDocumentChange).not.toHaveBeenCalled();
    act(() => hook.result.current.setLayerOpacity("default", 0.4));
    expect(onDocumentChange).toHaveBeenCalledOnce();
    expect(onDocumentChange.mock.calls[0]?.[0]?.layers[0]?.opacity).toBe(0.4);
  });

  it("새 레이어를 만들면 그 레이어에 그리고, 동작마다 되돌리기 한 단계다", async () => {
    const f = fixture();
    const hook = await uncontrolled(f);
    act(() => { expect(hook.result.current.addLayer()).toBe(true); });
    const added = hook.result.current.activeLayerId;
    expect(hook.result.current.layers.map((layer) => layer.layerId)).toEqual([added, "default"]);
    act(() => hook.result.current.setActive(true));
    f.drag([40, 45, 50, 55]);
    expect(hook.result.current.layers[0]?.strokeCount).toBe(1);
    act(() => { expect(hook.result.current.removeLayer(added, false)).toBe(false); });
    expect(hook.result.current.notice).toContain("한 번 더 눌러");
    act(() => { expect(hook.result.current.removeLayer(added, true)).toBe(true); });
    expect(hook.result.current.layers.map((layer) => layer.layerId)).toEqual(["default"]);
    act(() => hook.result.current.undo());
    expect(hook.result.current.layers[0]?.strokeCount).toBe(1);
    act(() => hook.result.current.undo());
    expect(hook.result.current.layers[0]?.strokeCount).toBe(0);
    act(() => hook.result.current.undo());
    expect(hook.result.current.layers.map((layer) => layer.layerId)).toEqual(["default"]);
  });
});

describe("3D 펜선 가상 필압", () => {
  it("마우스는 속도로 필압을 만들고 양끝을 줄인다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => hook.result.current.setActive(true));
    f.drag([30, 35, 40, 45, 50, 55, 60, 65, 70]);
    const anchors = strokesOf(onDocumentChange.mock.calls[0]?.[0])[1]?.anchors ?? [];
    expect(anchors.length).toBeGreaterThanOrEqual(5);
    const pressures = anchors.map((anchor) => anchor.pressure);
    const middle = pressures[Math.floor(pressures.length / 2)] ?? 0;
    expect(pressures.every((pressure) => pressure !== 0.5)).toBe(true);
    expect(pressures[0]).toBeLessThan(middle);
    expect(pressures.at(-1)).toBeLessThan(middle);
  });

  it("필압을 주는 펜은 실제 값을 그대로 쓴다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => hook.result.current.setActive(true));
    f.drag([30, 35, 40, 45, 50, 55], { pointerType: "pen", pressure: 0.8 });
    const anchors = strokesOf(onDocumentChange.mock.calls[0]?.[0])[1]?.anchors ?? [];
    expect(anchors.length).toBeGreaterThanOrEqual(3);
    expect(anchors.every((anchor) => anchor.pressure === 0.8)).toBe(true);
  });

  it("마우스 필압 흉내를 끄면 포인터 값을 그대로 쓴다", () => {
    const f = fixture();
    const { hook, onDocumentChange } = controlled(f, f.document);
    act(() => { hook.result.current.setPressureMode("off"); hook.result.current.setActive(true); });
    f.drag([30, 35, 40, 45, 50]);
    const anchors = strokesOf(onDocumentChange.mock.calls[0]?.[0])[1]?.anchors ?? [];
    expect(anchors.every((anchor) => anchor.pressure === 0.5)).toBe(true);
  });
});

describe("3D 펜선 색 출처 · 붓 모양", () => {
  it("외곽선 색 따라가기를 백업 · 불러오기 뒤에도 유지한다", async () => {
    const f = fixture();
    const hook = await uncontrolled(f);
    act(() => { hook.result.current.setStyle({ colorSource: "outline" }); hook.result.current.setActive(true); });
    f.drag([40, 45, 50, 55]);
    const exported = hook.result.current.exportJson();
    expect(exported).toContain("\"colorSource\": \"outline\"");
    act(() => hook.result.current.clear());
    expect(hook.result.current.strokeCount).toBe(0);
    act(() => { expect(hook.result.current.importJson(exported)).toBe(true); });
    expect(strokesOf(hook.result.current.document)[1]?.style.colorSource).toBe("outline");
  });

  it("세션 외곽선 색이 바뀌면 리본 색을 제자리에서 바꾼다", () => {
    const f = fixture();
    const outlined = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", { ...f.stored, style: { ...f.stored.style, colorSource: "outline" } });
    const { hook } = controlled(f, outlined, { outlineColorHex: "#ff0000", shaderMode: "toon" });
    const ribbon = f.ribbonMeshes()[0];
    const material = ribbon?.material;
    if (!(material instanceof MeshBasicMaterial)) throw new Error("리본 재질이 없어요.");
    expect(material.color.getHexString()).toBe("ff0000");
    expect(hook.result.current.outlineColor).toBe("#ff0000");
    hook.rerender({ document: outlined, outline: { outlineColorHex: "#00ff00", shaderMode: "toon" } });
    expect(f.ribbonMeshes()[0]).toBe(ribbon);
    expect(material.color.getHexString()).toBe("00ff00");
    expect(hook.result.current.outlineColor).toBe("#00ff00");
  });

  it("붓 모양을 고르면 스타일을 바꾸고, 굵기를 직접 바꾸면 선택을 푼다", () => {
    const f = fixture();
    const { hook } = controlled(f, f.document);
    act(() => hook.result.current.selectBrushStyle("contour"));
    expect(hook.result.current.brushStyleId).toBe("contour");
    expect(hook.result.current.style.colorSource).toBe("outline");
    expect(hook.result.current.style.baseWidth).toBe(0.012);
    act(() => hook.result.current.setStyle({ color: "#ff00ff" }));
    expect(hook.result.current.brushStyleId).toBe("contour");
    act(() => hook.result.current.setStyle({ baseWidth: 0.02 }));
    expect(hook.result.current.brushStyleId).toBeNull();
  });
});
