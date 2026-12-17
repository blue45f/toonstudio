// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from "three";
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

const db = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => db.rows.get(`${namespace}:${key}`) ?? null,
    set: async (key: string, value: string) => { db.rows.set(`${namespace}:${key}`, value); },
  }) }),
}));

beforeAll(async () => { await characterSurfaceInkBvhLoader.load(); });
beforeEach(() => { db.rows.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const MODEL_KEY = "model-tools";

interface PointerInit {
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
  const h = { status: "ready", activeModelId: MODEL_KEY, vrm: { scene: root }, captureSceneGeneration: 1, captureRef: { current: { scene, camera, gl: { domElement: canvas } } } } as unknown as StudioVrmPoserHost;
  const ribbonMeshes = () => {
    const found: Mesh[] = [];
    scene.getObjectByName(CHARACTER_SURFACE_INK_GROUP_NAME)?.traverse((object) => {
      if (object instanceof Mesh && object.userData.toonstudioSurfaceInk === true) found.push(object);
    });
    return found;
  };
  const pointer = (type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", init: PointerInit) => {
    const event = new MouseEvent(type, { button: 0, clientX: init.x, clientY: init.y ?? 50, bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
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
  return { scene, root, mesh, canvas, h, stored, document, ribbonMeshes, pointer, drag };
}

type Fixture = ReturnType<typeof fixture>;

function controlled(f: Fixture, document: CharacterSurfaceInkDocument, outline: CharacterSurfaceInkOutlineSettings | null = null) {
  const onDocumentChange = vi.fn((_document: CharacterSurfaceInkDocument) => true);
  const hook = renderHook((props: { document: CharacterSurfaceInkDocument; outline: CharacterSurfaceInkOutlineSettings | null }) => useCharacterSurfaceInkRuntime({
    h: f.h, modelKey: MODEL_KEY, revisionKey: "v3", authoringDocument: props.document, onDocumentChange, outline: props.outline,
  }), { initialProps: { document, outline } });
  return { hook, onDocumentChange };
}

async function uncontrolled(f: Fixture) {
  db.rows.set(`${CHARACTER_SURFACE_INK_SQLITE_NAMESPACE}:${MODEL_KEY}`, JSON.stringify(f.document));
  const hook = renderHook(() => useCharacterSurfaceInkRuntime({ h: f.h, modelKey: MODEL_KEY, revisionKey: "r1" }));
  await waitFor(() => expect(hook.result.current.strokeCount).toBe(1));
  return hook;
}

const strokesOf = (document: CharacterSurfaceInkDocument | undefined, layerIndex = 0) => document?.layers[layerIndex]?.strokes ?? [];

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
