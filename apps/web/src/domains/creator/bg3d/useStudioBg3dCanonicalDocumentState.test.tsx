// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";

function primitive(id: string): BgPrimitive {
  return {
    id,
    kind: "box",
    name: id,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#ffffff",
    visible: true,
    locked: false,
    parentId: null,
  };
}

describe("원고 배우에게 연결된 소품의 정본", () => {
  function setup() {
    const prop: BgCustomModelInstance = {
      id: "prop", modelId: "paper", parentId: null, position: [1, 0, 2], rotation: [0, 0.2, 0], scale: [2, 2, 2],
      tags: ["원화"],
    };
    const other = { ...prop, id: "another", tags: ["배경"] };
    const heldArtwork: StudioShared3dHeldArtwork = { propNodeId: prop.id, hash: `sha256:${"c".repeat(64)}`, side: "left" };
    const restore = new AbortController();
    const sceneRestoreAbortRef: { current: AbortController | null } = { current: restore };
    const host = { sharedCharacters: [{ heldArtwork }], setError: vi.fn(), sceneRestoreAbortRef };
    const { result } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, artworkHost: host,
    }));
    act(() => result.current.setCustomModels([prop, other]));
    const before = result.current.liveSceneRef.current;
    sceneRestoreAbortRef.current = null;
    return { result, before, prop, other, host, restore };
  }

  it("원화 소품의 위치·배율·부모·다른 손 결합을 바꾸는 복합 변경은 전부 거절한다", () => {
    const { result, before, prop, other, host } = setup();
    const blocked: BgCustomModelInstance[][] = [
      [other], [prop, { ...other, id: prop.id }], [other, { ...prop, modelId: "replacement" }],
      [other, { ...prop, position: [2, 0, 0] }], [other, { ...prop, rotation: [0, 1, 0] }],
      [other, { ...prop, scale: [1, 1, 1] }], [other, { ...prop, locked: true }], [other, { ...prop, visible: false }],
      [other, { ...prop, parentId: other.id }], [prop, { ...other, parentId: prop.id }],
      [prop, { ...other, linkedSourceId: prop.id }], [other, { ...prop, handGrip: { side: "left", before: [] } }],
    ];
    for (const customModels of blocked) {
      act(() => { result.current.replaceCanonicalDocumentState({ customModels, primitives: [primitive("discard")] }); });
      expect(result.current.liveSceneRef.current).toBe(before);
    }
    act(() => {
      result.current.setPrimitives([{ ...primitive("child"), parentId: prop.id }]);
      result.current.setSceneBaseDocument(current => ({ ...current, meta: { ...current.meta, hiddenTags: ["원화"] } }));
    });
    expect(host.setError).toHaveBeenCalledWith(expect.stringContaining("제자리로"));
    expect(result.current.liveSceneRef.current).toBe(before);
    expect(prop).toMatchObject({ parentId: null, position: [1, 0, 2], scale: [2, 2, 2] });
    expect(prop.handGrip).toBeUndefined();
  });

  it("다른 인스턴스, 카메라와 이력에서 되읽은 같은 배치는 허용하며 해제 즉시 이전 콜백도 다시 확인한다", () => {
    const { result, prop, other, host } = setup();
    const edit = result.current.setCustomModels;
    act(() => {
      edit([{ ...prop, position: [...prop.position] }, { ...other, position: [3, 0, 2] }]);
      result.current.setSceneBaseDocument(document => ({ ...document, camera: { ...document.camera, fovDegrees: 37 } }));
      edit(models => models.filter(model => model.id !== prop.id));
    });
    expect(result.current.customModels.map(model => model.position[0])).toEqual([1, 3]);
    expect(result.current.sceneBaseDocument.camera.fovDegrees).toBe(37);
    expect(host.setError).toHaveBeenCalledOnce();
    host.sharedCharacters.splice(0);
    act(() => edit(models => models.filter(model => model.id !== prop.id)));
    expect(result.current.customModels.map(model => model.id)).toEqual([other.id]);
  });

  it("다른 원고를 처음 복원할 때는 이전 장면의 같은 이름을 고정하지 않는다", () => {
    const { result, host, restore } = setup();
    host.sceneRestoreAbortRef.current = restore;
    act(() => result.current.setCustomModels([]));
    expect(result.current.customModels).toHaveLength(0);
    expect(host.setError).not.toHaveBeenCalled();
  });
});

describe("useStudioBg3dCanonicalDocumentState", () => {
  it("장면을 열 때만 원고를 읽고 편집 중에는 부모가 건넨 원본으로 돌아가지 않는다", () => {
    const read = vi.fn(() => DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT);
    const { result, rerender } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: () => read(),
    }));
    const current = result.current.sceneBaseDocument;
    act(() => { result.current.replaceCanonicalDocumentState({ primitives: [primitive("cup")] }); });
    rerender();
    expect(read).toHaveBeenCalledOnce();
    expect(result.current.liveSceneRef.current.document).toBe(current);
    expect(result.current.liveSceneRef.current.primitives.map(item => item.id)).toEqual(["cup"]);
  });

  it("publishes one synchronous revision for an atomic scene replacement", () => {
    const { result } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    }));
    const nextDocument = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      background: {
        ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background,
        color: "#123456",
      },
    };

    act(() => {
      result.current.replaceCanonicalDocumentState({
        primitives: [primitive("cube")],
        customModels: [],
        document: nextDocument,
      });
    });

    expect(result.current.canonicalRevision).toBe(1);
    expect(result.current.liveSceneRef.current).toMatchObject({
      revision: 1,
      primitives: [{ id: "cube" }],
      customModels: [],
      document: { background: { color: "#123456" } },
    });
    expect(result.current.primitives[0]?.id).toBe("cube");
    expect(result.current.sceneBaseDocument.background.color).toBe("#123456");
  });

  it("keeps transient no-op setter calls outside canonical history", () => {
    const { result } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    }));
    act(() => {
      result.current.setPrimitives((current) => current);
      result.current.setCustomModels((current) => current);
      result.current.setSceneBaseDocument((current) => current);
    });
    expect(result.current.canonicalRevision).toBe(0);
    expect(result.current.liveSceneRef.current.revision).toBe(0);
  });

  it("serializes consecutive functional updates against the live revision fence", () => {
    const { result } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    }));
    act(() => {
      result.current.setPrimitives((current) => [...current, primitive("a")]);
      result.current.setPrimitives((current) => [...current, primitive("b")]);
    });
    expect(result.current.liveSceneRef.current.primitives.map(({ id }) => id)).toEqual([
      "a",
      "b",
    ]);
    expect(result.current.canonicalRevision).toBe(2);
  });

  it("syncs a linked clone's appearance from its root on every commit", () => {
    const { result } = renderHook(() => useStudioBg3dCanonicalDocumentState({
      initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    }));
    const root = { ...primitive("root"), color: "#ff0000" };
    const clone = { ...primitive("clone"), color: "#00ff00", linkedSourceId: "root" };
    act(() => {
      result.current.replaceCanonicalDocumentState({ primitives: [root, clone] });
    });
    // The clone was born stale on purpose: the fence syncs it to the root immediately.
    expect(result.current.liveSceneRef.current.primitives[1]?.color).toBe("#ff0000");

    act(() => {
      result.current.replaceCanonicalDocumentState({
        primitives: [{ ...root, color: "#0000ff" }, clone],
      });
    });
    expect(result.current.liveSceneRef.current.primitives[1]?.color).toBe("#0000ff");
    // The clone keeps its own transform and link.
    expect(result.current.liveSceneRef.current.primitives[1]?.linkedSourceId).toBe("root");
  });
});
