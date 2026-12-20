// @vitest-environment jsdom
import { Blob as NodeBlob, Buffer } from "node:buffer";
import { webcrypto } from "node:crypto";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { StudioBg3dMaterialImage } from "../contracts/studio-bg3d-material-editing";
import { createStudioBg3dEditableThreeClone, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { useStudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";
import { useStudioBg3dModelSurfaceMaterials } from "./useStudioBg3dModelSurfaceMaterials";
import * as alphaShadows from "./studio-bg3d-alpha-shadows";
import * as images from "./studio-bg3d-material-images";
import { MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";

const disposals: (() => void)[] = [];
beforeEach(() => { vi.stubGlobal("ArrayBuffer", Buffer.alloc(0).buffer.constructor); vi.stubGlobal("Blob", NodeBlob); vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { cleanup(); for (const dispose of disposals.splice(0).reverse()) dispose(); disposeSceneGlbFixtures(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function fixture() {
  const f = await createSceneGlbFixture(), first = f.models[0];
  if (!first || !f.entry) throw new Error("실제 GLB 모델 필요");
  const second: BgCustomModelInstance = { ...first, id: "second-model", name: "둘째 모델", position: [6, 0, 0] };
  const models = [first, second];
  const document = adaptStudioBg3dRuntimeToDocument({ primitives: [], customModels: models, baseDocument: f.runtime.current.document, attachmentByStorageModelId: f.attachments }).document;
  const live: { current: StudioBg3dCanonicalDocumentSnapshot } = { current: { revision: 1, primitives: [], customModels: models, document } };
  const commit = vi.fn<StudioBg3dMaterialEditorContext["commitHistory"]>();
  const context: StudioBg3dMaterialEditorContext = { live, cache: f.cache, attachments: f.attachments, selectedIds: new Set(models.map((model) => model.id)),
    ready: true, materialBackend: "webgl", cacheRevision: 0, sessionKey: "session-1", isBlocked: () => false, isCurrent: () => true,
    selectEntity: vi.fn(), commitHistory: commit, markPending: vi.fn(), replace(mutation) {
      live.current = { revision: live.current.revision + 1, primitives: [...(mutation.primitives ?? live.current.primitives)],
        customModels: [...(mutation.customModels ?? live.current.customModels)], document: normalizeStudioBg3dSceneDocument(mutation.document ?? live.current.document) };
      return live.current;
    } };
  const clone = await createStudioBg3dEditableThreeClone(f.entry.root); disposals.push(clone.dispose);
  const owner = new THREE.Group(); owner.userData.studioBg3dEntityId = second.id; owner.add(clone.root);
  const meshes: THREE.Mesh[] = []; clone.root.traverse((object) => { if (object instanceof THREE.Mesh) meshes.push(object); });
  const surface = meshes[0]; if (!surface) throw new Error("클릭 표면 없음");
  const view = renderHook(({ value }: { value: StudioBg3dMaterialEditorContext }) => useStudioBg3dMaterialEditor(value), { initialProps: { value: context } });
  return { ...f, live, context, commit, surface, second, clone, sourceRoot: f.entry.root, ...view };
}
describe("실제 재질 편집 호스트", () => {
  it("카메라만 연속 저장해도 모든 모델의 재질·그림자와 준비 상태를 유지한다", async () => {
    const f = await fixture();
    const first = f.live.current.customModels[0];
    if (!first) throw new Error("첫째 모델 없음");
    const secondClone = await createStudioBg3dEditableThreeClone(f.sourceRoot); disposals.push(secondClone.dispose);
    const firstApply = vi.spyOn(f.clone, "applyMaterialOverride"), secondApply = vi.spyOn(secondClone, "applyMaterialOverride");
    const shadows = vi.spyOn(alphaShadows, "installStudioBg3dAlphaShadows");
    const statuses: string[] = [];
    const initial = f.result.current.rendering;
    const view = renderHook(({ rendering }) => {
      const one = useStudioBg3dModelSurfaceMaterials({ clone: f.clone, sourceRoot: f.sourceRoot, instance: first, rendering });
      const two = useStudioBg3dModelSurfaceMaterials({ clone: secondClone, sourceRoot: f.sourceRoot, instance: f.second, rendering });
      statuses.push(one, two);
      return [one, two];
    }, { initialProps: { rendering: initial } });
    expect(view.result.current).toEqual(["ready", "ready"]);
    statuses.length = 0; firstApply.mockClear(); secondApply.mockClear(); shadows.mockClear();
    for (let i = 0; i < 10; i++) {
      const document = f.live.current.document;
      f.context.replace({ document: { ...document, camera: { ...document.camera, fovDegrees: 35 + i } } });
      f.rerender({ value: f.context });
      view.rerender({ rendering: f.result.current.rendering });
    }
    expect(f.result.current.revision).toBe(11);
    expect({ material: firstApply.mock.calls.length + secondApply.mock.calls.length,
      shadows: shadows.mock.calls.length, pending: statuses.filter(s => s === "pending").length,
    }).toEqual({ material: 0, shadows: 0, pending: 0 });
    expect(f.result.current.rendering).toBe(initial);
  });
  it("같은 원본과 설정은 재사용하되 해시가 같아도 캐시 객체가 바뀌면 즉시 교체한다", async () => {
    const f = await fixture();
    const initial = f.result.current.rendering;
    const pair = [...f.cache][0]; if (!pair) throw new Error("원본 캐시 없음");
    f.rerender({ value: { ...f.context, cacheRevision: 1 } });
    expect(f.result.current.rendering).toBe(initial);
    const root = f.sourceRoot.clone();
    f.cache.set(pair[0], { ...pair[1], root });
    f.rerender({ value: { ...f.context, cacheRevision: 2 } });
    const next = f.result.current.rendering;
    expect(next.sources).not.toBe(initial.sources);
    expect(next.sources.get(pair[1].record.contentHash)).toBe(root);
    expect(next.attachmentHashes).toBe(initial.attachmentHashes);
    f.cache.set(pair[0], pair[1]);
  });

  it("재질 이미지는 카메라 저장 중 유지하고 즉시 실행 취소하거나 다시 열 때 해제된 이미지를 쓰지 않는다", async () => {
    const f = await fixture();
    const definition = f.result.current.selected?.definition;
    if (!definition) throw new Error("재질이 없습니다.");
    const initial = f.live.current;
    const requests: Array<(value: images.StudioBg3dMaterialImageResources) => void> = [];
    const loader = vi.spyOn(images, "loadStudioBg3dMaterialImages").mockImplementation(
      () => new Promise<images.StudioBg3dMaterialImageResources>(resolve => { requests.push(resolve); }),
    );
    const finish = async (index: number) => {
      const resolve = requests[index]; if (!resolve) throw new Error("재질 이미지 요청이 없습니다.");
      const texture = new THREE.Texture(), dispose = vi.fn(() => texture.dispose());
      await act(async () => { resolve({ textures: new Map([[MATERIAL_TEST_PNG.dataUrl, texture]]), dispose }); });
      return { texture, dispose };
    };
    const image = { ...definition, image: MATERIAL_TEST_PNG };
    const open = (offsetX: number) => {
      f.context.replace({ document: { ...initial.document,
        materialEditing: { version: 1, definitions: [{ ...image, uv: { ...image.uv, offsetX } }] } } });
      f.rerender({ value: f.context });
    };
    open(0);
    const pending = f.result.current.rendering;
    expect(pending.status).toBe("pending");
    const document = f.live.current.document;
    f.context.replace({ document: { ...document, camera: { ...document.camera, fovDegrees: 59 } } });
    f.rerender({ value: f.context });
    expect(f.result.current.rendering).toBe(pending);
    const first = await finish(0);
    const ready = f.result.current.rendering;
    expect(ready.status).toBe("ready");
    f.context.replace({ document: { ...document, camera: { ...document.camera, fovDegrees: 51 } } });
    f.rerender({ value: f.context });
    expect(f.result.current.rendering).toBe(ready);
    expect(loader).toHaveBeenCalledOnce();
    expect(first.dispose).not.toHaveBeenCalled();
    const undo = f.live.current;
    open(0.5);
    expect(first.dispose).toHaveBeenCalledOnce();
    f.live.current = { ...undo, revision: f.live.current.revision + 1 };
    f.rerender({ value: f.context });
    expect(f.result.current.rendering.status).toBe("pending");
    expect(f.result.current.rendering.images.size).toBe(0);
    const stale = await finish(1);
    expect(stale.dispose).toHaveBeenCalledOnce();
    const restored = await finish(2);
    expect(f.result.current.rendering.images.get(MATERIAL_TEST_PNG.dataUrl)).toBe(restored.texture);
    const reopened = { ...f.context, sessionKey: "session-2" };
    f.rerender({ value: reopened });
    expect(restored.dispose).toHaveBeenCalledOnce();
    expect(f.result.current.rendering.status).toBe("pending");
    const current = await finish(3);
    f.live.current = { ...initial, revision: f.live.current.revision + 1 };
    f.rerender({ value: reopened });
    expect(current.dispose).toHaveBeenCalledOnce();
    expect(f.result.current.rendering.editing).toBeUndefined();
    expect(f.result.current.rendering.status).toBe("ready");
    expect(f.result.current.rendering.images.size).toBe(0);
  });
  it("추출 후 전체 선택 적용은 모든 실제 모델 슬롯을 한 번의 history 명령으로 연결한다", async () => {
    const f = await fixture();
    act(() => f.result.current.makeUnique()); act(() => f.result.current.extractSelected());
    f.commit.mockClear();
    act(() => f.result.current.paintSelection());
    expect(f.commit).toHaveBeenCalledOnce();
    expect(f.commit.mock.calls[0]?.[4].commandId).toBe("studio.bg3d.material.paint-selection");
    expect(f.live.current.customModels.every(model => model.materialSlots?.every(slot => slot.materialId === "local:1"))).toBe(true);
    expect(f.result.current.error).toBeNull();
  });
  it("고유화→목록 추출→화면 칠하기를 실제 canonical binding과 한 명령씩 연결한다", async () => {
    const f = await fixture();
    expect(f.result.current.disabled).toBe(false);
    act(() => f.result.current.makeUnique());
    expect(f.result.current.selected?.definition.id).toBe("local:1");
    act(() => f.result.current.extractSelected());
    expect(f.result.current.canPaint).toBe(true);
    act(() => f.result.current.setMode("paint"));
    act(() => expect(f.result.current.pickSurface(f.second.id, { object: f.surface, face: { materialIndex: 0 } })).toBe(true));
    expect(f.live.current.customModels.find((model) => model.id === f.second.id)?.materialSlots?.[0]?.materialId).toBe("local:1");
    expect(f.commit).toHaveBeenCalledTimes(2);
    expect(f.result.current.sharedObjectCount).toBe(2);
    expect(f.result.current.receipt).toContain("적용");
  });
  it("다른 편집 세션에서는 이전 추출 재질과 칠하기 모드를 재사용하지 않는다", async () => {
    const f = await fixture();
    act(() => f.result.current.extractSelected()); act(() => f.result.current.setMode("paint"));
    expect(f.result.current.mode).toBe("paint");
    f.rerender({ value: { ...f.context, sessionKey: "session-2" } });
    expect(f.result.current.canPaint).toBe(false); expect(f.result.current.mode).toBe("none");
    expect(f.result.current.pickSurface(f.second.id, { object: f.surface, face: { materialIndex: 0 } })).toBe(false);
    expect(f.commit).not.toHaveBeenCalled();
  });
  it("이미지 해독 중 revision이 바뀌면 초안만 종료하고 정본·히스토리는 변경하지 않는다", async () => {
    const f = await fixture(), definition = f.result.current.selected?.definition;
    if (!definition) throw new Error("편집할 재질 없음");
    let resolve: (image: StudioBg3dMaterialImage) => void = () => undefined;
    const decoded = new Promise<StudioBg3dMaterialImage>((complete) => { resolve = complete; });
    const decode = vi.spyOn(images, "readStudioBg3dMaterialImageFile").mockReturnValue(decoded);
    let pending: Promise<boolean> | undefined;
    act(() => { pending = f.result.current.apply(definition, new File(["image"], "material.png", { type: "image/png" })); });
    expect(f.result.current.busy).toBe(true); expect(decode).toHaveBeenCalledOnce();
    f.live.current = { ...f.live.current, revision: 2 };
    f.rerender({ value: f.context });
    const operation = pending; if (!operation) throw new Error("진행 중 작업 없음");
    await act(async () => { resolve(MATERIAL_TEST_PNG); expect(await operation).toBe(false); });
    expect(f.result.current.busy).toBe(false); expect(f.result.current.error).toContain("장면이 바뀌었어요");
    expect(f.live.current.document.materialEditing).toBeUndefined(); expect(f.commit).not.toHaveBeenCalled();
  });
  it("같은 캐시 Map에 뒤늦게 원본이 들어오면 ref tick으로 목록과 렌더 원본을 다시 읽는다", async () => {
    const f = await fixture(), pair = [...f.cache][0]; if (!pair) throw new Error("원본 캐시 없음");
    f.cache.delete(pair[0]); f.rerender({ value: { ...f.context, cacheRevision: 1 } });
    expect(f.result.current.disabled).toBe(true); expect(f.result.current.rows).toHaveLength(0);
    f.cache.set(pair[0], pair[1]); f.rerender({ value: { ...f.context, cacheRevision: 2 } });
    expect(f.result.current.disabled).toBe(false); expect(f.result.current.rows.length).toBeGreaterThan(0);
    expect(f.result.current.rendering.sources.size).toBe(1);
  });
});
