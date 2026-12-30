// @vitest-environment jsdom

import { poserTestHost, type PoserTestPorts } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bone, Group, Vector3 } from "three";

import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { createCharacterPartPreset } from "../presets/character-part-preset";
import { CHARACTER_PART_PRESET_SQLITE_NAMESPACE, createCharacterPartPresetStore } from "../presets/character-part-preset-store";
import { createEmptyCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";
import { CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, loadCharacterSurfaceInkDocument, saveCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink-storage";
import { useCharacterSurfaceInkRuntime } from "../surface-ink/use-character-surface-ink-runtime";

import { CharacterPlatformWorkbench } from "./CharacterPlatformWorkbench";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";

import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";

const database = vi.hoisted(() => ({
  rows: new Map<string, string>(),
  get: vi.fn<(namespace: string, key: string) => Promise<string | null>>(),
  set: vi.fn<(namespace: string, key: string, value: string) => Promise<void>>(),
  delete: vi.fn<(namespace: string, key: string) => Promise<void>>(),
}));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    async kvCompareAndSet(namespace: string, key: string, expected: string | null, next: string | null) {
      const row = rowKey(namespace, key);
      if ((database.rows.get(row) ?? null) !== expected) return false;
      if (next === null) database.rows.delete(row);
      else database.rows.set(row, next);
      return true;
    },
    asAsyncKeyValueStore: (namespace: string) => ({
      get: (key: string) => database.get(namespace, key),
      set: (key: string, value: string) => database.set(namespace, key, value),
      delete: (key: string) => database.delete(namespace, key),
    }),
  }),
}));

const MANIFEST_NAMESPACE = "studio-character-canonical-manifests-v12";
const GUEST_INK_NAMESPACE = CHARACTER_SURFACE_INK_SQLITE_NAMESPACE + "/null";
const { userId, authGeneration } = useApp.getState();
function changeAccount(next: string | null) {
  act(() => { useApp.setState(state => ({ userId: next, authGeneration: state.authGeneration + 1 })); });
}
const rowKey = (namespace: string, key: string) => `${namespace}\u0000${key}`;
const readRow = async (namespace: string, key: string) => database.rows.get(rowKey(namespace, key)) ?? null;
const writeRow = async (namespace: string, key: string, value: string) => { database.rows.set(rowKey(namespace, key), value); };

beforeEach(() => {
  database.rows.clear();
  database.get.mockReset().mockImplementation(readRow);
  database.set.mockReset().mockImplementation(writeRow);
  database.delete.mockReset().mockImplementation(async (namespace, key) => { database.rows.delete(rowKey(namespace, key)); });
});
afterEach(async () => {
  cleanup();
  await act(async () => {});
  vi.restoreAllMocks();
  if (useApp.getState().authGeneration !== authGeneration) useApp.setState({ userId, authGeneration });
  useI18n.getState().setLang("ko");
});

function host(modelId = "model-a") {
  return { activeModelId: modelId, status: "empty", captureRef: { current: null } } as unknown as StudioVrmPoserHost;
}
function useWorkbench(modelId: string) {
  const h = host(modelId);
  return useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h));
}
function manifest(modelId: string) {
  return {
    schemaVersion: 2,
    identity: { assetId: modelId, version: "1", topologyFamily: "toon-standard", topologyRevision: "t1", rigRevision: "r1", morphRevision: "m1", rendererRevision: "r1" },
    runtime: { format: "vrm-1.0", modelFile: "model.vrm", unitScale: 1, upAxis: "Y", forwardAxis: "-Z" },
    semantics: { nodes: {}, materials: {}, renderIds: {} }, morphs: {},
    fitting: { bodyMeasurements: {}, sockets: [], colliders: [] },
    exports: { supportedPasses: ["beauty"], psdLayerMap: {} },
    quality: { reportFile: "quality.json", minimumScore: 90, acceptedAt: "2026-09-08", acceptedBy: "test", goldenPoseIds: [], goldenCameraIds: [] },
    provenance: { creatorId: "test", sourceLicense: "original", commercialUse: true, redistribution: true, contentSha256: "a".repeat(64) },
  };
}
function ink(name: string, modelKey = name): CharacterSurfaceInkDocument {
  const anchor = { meshAssetId: "face", topologyRevision: modelKey, primitiveIndex: 0, triangleIndex: 0,
    barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
    skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
  return { version: 1, layers: [{ layerId: name, name, visible: true, locked: false, opacity: 1, blendMode: "normal", strokes: [{
    strokeId: `stroke-${name}`, meshAssetId: "face", topologyRevision: modelKey, status: "valid",
    anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }],
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
  }] }] };
}

function Workbench() {
  const h = host();
  const binding = useCharacterShaperBinding(h);
  return <CharacterPlatformWorkbench h={h} binding={{ ...binding, recipe: { ...binding.recipe, slots: { ...binding.recipe.slots, eyes: "eyes:round" } } }} />;
}

describe("character SQLite persistence", () => {
  it("settles empty-model hydration when the host facade is recreated on every render", async () => {
    let renders = 0;
    const hook = renderHook(() => {
      renders += 1;
      // Bound an effect-loop regression before it exhausts the worker heap.
      if (renders > 20) throw new Error("character workbench hydration did not settle");
      return useWorkbench("model-a");
    });
    await act(async () => {});
    const reads = database.get.mock.calls.length;
    hook.rerender();
    await act(async () => {});
    expect(database.get.mock.calls.length).toBe(reads);
    expect(hook.result.current.canonicalManifest).toBeNull();
    expect(hook.result.current.canonicalParts.selections).toEqual({});
    expect(renders).toBeLessThanOrEqual(20);
  });

  it("serializes overlapping preset saves and deletes and reopens through the product SQLite factory", async () => {
    const browserRead = vi.spyOn(Storage.prototype, "getItem");
    const browserWrite = vi.spyOn(Storage.prototype, "setItem");
    const hook = renderHook(() => useWorkbench("model-a"));
    await act(async () => {});
    const preset = createCharacterPartPreset({ presetId: "preset-a", name: "Original", kind: "slot", scope: "personal", document: hook.result.current.document, slot: "eyes" });
    const store = createCharacterPartPresetStore();
    const gate = Promise.withResolvers<void>();
    database.set.mockImplementationOnce(async (namespace, key, value) => { await gate.promise; await writeRow(namespace, key, value); });
    const saved = store.save(preset);
    const edited = store.save({ ...preset, name: "Edited" });
    const removed = store.remove(preset.presetId);
    await waitFor(() => expect(database.set).toHaveBeenCalled());
    expect(store.getSnapshot().presets).toHaveLength(0);
    gate.resolve();
    expect((await saved).presets[0]?.name).toBe("Original");
    expect((await edited).presets[0]).toMatchObject({ name: "Edited", version: 2 });
    expect((await removed).presets).toHaveLength(0);
    const reopened = createCharacterPartPresetStore();
    await reopened.refresh();
    expect(reopened.list()).toEqual([]);
    expect(database.get).toHaveBeenCalledWith(CHARACTER_PART_PRESET_SQLITE_NAMESPACE, "library-v1");
    expect(browserRead).not.toHaveBeenCalled();
    expect(browserWrite).not.toHaveBeenCalled();
  });

  it("retains the durable preset on write failure and allows retry without clearing it", async () => {
    const hook = renderHook(() => useWorkbench("model-a"));
    await act(async () => {});
    const preset = createCharacterPartPreset({ presetId: "preset-a", name: "Original", kind: "slot", scope: "personal", document: hook.result.current.document, slot: "eyes" });
    const store = createCharacterPartPresetStore();
    await store.save(preset);
    database.set.mockRejectedValueOnce(new Error("OPFS quota"));
    expect(await store.save({ ...preset, name: "Edited" })).toMatchObject({ status: "error", message: "OPFS quota" });
    expect(store.list()[0]?.name).toBe("Original");
    expect(JSON.parse((await readRow(CHARACTER_PART_PRESET_SQLITE_NAMESPACE, "library-v1"))!)[0].name).toBe("Original");
    expect((await store.save({ ...preset, name: "Retried" })).presets[0]?.name).toBe("Retried");
  });

  it("preserves ink save order, then reloads the latest acknowledged document without browser KV", async () => {
    const gate = Promise.withResolvers<void>();
    database.set.mockImplementationOnce(async (namespace, key, value) => { await gate.promise; await writeRow(namespace, key, value); });
    const first = saveCharacterSurfaceInkDocument("ink-a", ink("first"));
    const second = saveCharacterSurfaceInkDocument("ink-a", ink("second"));
    const loaded = loadCharacterSurfaceInkDocument("ink-a");
    await waitFor(() => expect(database.set).toHaveBeenCalledTimes(1));
    gate.resolve();
    await Promise.all([first, second]);
    expect(await loaded).toEqual(ink("second"));
    database.set.mockRejectedValueOnce(new Error("SQLite unavailable"));
    await expect(saveCharacterSurfaceInkDocument("ink-a", ink("failed"))).rejects.toThrow("SQLite unavailable");
    expect(await loadCharacterSurfaceInkDocument("ink-a")).toEqual(ink("second"));
  });

  it("소유자 없는 공용 펜선은 건드리지 않고 같은 문서를 게스트와 계정별로 분리한다", async () => {
    const key = "character-shaper:shared";
    const original = JSON.stringify(ink("공용"));
    await writeRow(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key, original);
    const empty = createEmptyCharacterSurfaceInkDocument();
    expect(await loadCharacterSurfaceInkDocument(key)).toEqual(empty);
    await saveCharacterSurfaceInkDocument(key, ink("게스트"));
    changeAccount("null");
    expect(await loadCharacterSurfaceInkDocument(key)).toEqual(empty);
    await saveCharacterSurfaceInkDocument(key, ink("첫 작가"));
    changeAccount("writer-b");
    expect(await loadCharacterSurfaceInkDocument(key)).toEqual(empty);
    await saveCharacterSurfaceInkDocument(key, ink("둘째 작가"));
    changeAccount("null");
    expect(await loadCharacterSurfaceInkDocument(key)).toEqual(ink("첫 작가"));
    changeAccount(null);
    expect(await loadCharacterSurfaceInkDocument(key)).toEqual(ink("게스트"));
    expect(await readRow(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key)).toBe(original);
    expect(database.get).not.toHaveBeenCalledWith(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key);
    expect(database.delete).not.toHaveBeenCalled();
  });

  it.each(["writer-a", "writer-b"])("계정 세대가 바뀌면 뒤늦은 읽기와 예약된 쓰기를 취소한다 (%s)", async next => {
    changeAccount("writer-a");
    const first = ink("원본");
    await saveCharacterSurfaceInkDocument("same", first);
    database.set.mockClear();
    const gate = Promise.withResolvers<string | null>();
    database.get.mockImplementationOnce(() => gate.promise);
    const read = loadCharacterSurfaceInkDocument("same");
    const save = saveCharacterSurfaceInkDocument("same", ink("만료"));
    await waitFor(() => expect(database.get).toHaveBeenCalledOnce());
    changeAccount(next);
    if (next !== "writer-a") {
      // 첫 계정이 대기 중이어도 다른 계정은 자기 문서를 열 수 있다.
      expect(await loadCharacterSurfaceInkDocument("same")).toEqual(createEmptyCharacterSurfaceInkDocument());
    }
    gate.resolve(JSON.stringify(first));
    await Promise.all([read, save].map(task => expect(task).rejects.toMatchObject({ name: "AbortError" })));
    expect(database.set).not.toHaveBeenCalled();
    changeAccount("writer-a");
    expect(await loadCharacterSurfaceInkDocument("same")).toEqual(first);
  });

  it("이미 시작한 쓰기의 늦은 완료는 새 계정에서 승인하거나 새 행에 쓰지 않는다", async () => {
    changeAccount("writer-a");
    const gate = Promise.withResolvers<void>();
    database.set.mockImplementationOnce(async (namespace, key, value) => {
      await gate.promise;
      await writeRow(namespace, key, value);
    });
    const previous = saveCharacterSurfaceInkDocument("same", ink("첫 작가"));
    await waitFor(() => expect(database.set).toHaveBeenCalledOnce());
    changeAccount("writer-b");
    await saveCharacterSurfaceInkDocument("same", ink("둘째 작가"));
    gate.resolve();
    await expect(previous).rejects.toMatchObject({ name: "AbortError" });
    expect(await loadCharacterSurfaceInkDocument("same")).toEqual(ink("둘째 작가"));
  });

  it("계정이 바뀐 즉시 펜선과 실행 취소 이력을 가리고 이전 편집기의 요청도 무시한다", async () => {
    const modelKey = "model-a";
    changeAccount("writer-a");
    await saveCharacterSurfaceInkDocument(modelKey, ink("첫 작가"));
    const hook = renderHook(() => useCharacterSurfaceInkRuntime({ h: host(), modelKey, revisionKey: "r1" }));
    await waitFor(() => expect(hook.result.current.editable).toBe(true));
    act(() => {
      hook.result.current.setActive(true);
      expect(hook.result.current.importJson(JSON.stringify(ink("첫 작가 수정")))).toBe(true);
    });
    const previous = hook.result.current;
    expect(previous.canUndo).toBe(true);
    expect(await loadCharacterSurfaceInkDocument(modelKey)).toEqual(ink("첫 작가 수정"));
    const gate = Promise.withResolvers<string | null>();
    database.get.mockImplementationOnce(() => gate.promise);
    changeAccount("writer-b");
    expect(hook.result.current.editable).toBe(false);
    expect(hook.result.current.active).toBe(false);
    expect(hook.result.current.canUndo).toBe(false);
    expect(hook.result.current.document).toEqual(createEmptyCharacterSurfaceInkDocument());
    await act(async () => { gate.resolve(JSON.stringify(ink("둘째 작가"))); });
    await waitFor(() => expect(hook.result.current.editable).toBe(true));
    act(() => {
      previous.undo();
      previous.setActive(true);
      expect(previous.importJson(JSON.stringify(ink("오래된 파일")))).toBe(false);
    });
    expect(hook.result.current.active).toBe(false);
    expect(JSON.parse(previous.exportJson())).toEqual(createEmptyCharacterSurfaceInkDocument());
    expect(hook.result.current.document).toEqual(ink("둘째 작가"));
    expect(await loadCharacterSurfaceInkDocument(modelKey)).toEqual(ink("둘째 작가"));
    changeAccount("writer-a");
    await waitFor(() => expect(hook.result.current.document).toEqual(ink("첫 작가 수정")));
    expect(hook.result.current.canUndo).toBe(false);
  });

  it.each(["strokes", "layers", "coordinates"] as const)("rejects unreloadable ink %s before replacing its durable row", async (kind) => {
    const previous = ink("preserved");
    await saveCharacterSurfaceInkDocument("bounded", previous);
    const layer = previous.layers[0]!;
    const stroke = layer.strokes[0]!;
    const candidate: CharacterSurfaceInkDocument = kind === "layers"
      ? { ...previous, layers: Array.from({ length: 33 }, (_, i) => ({ ...layer, layerId: String(i), strokes: [] })) }
      : { ...previous, layers: [{ ...layer, strokes: kind === "strokes"
        ? Array.from({ length: 2_001 }, (_, i) => ({ ...stroke, strokeId: String(i), anchors: [] }))
        : [{ ...stroke, anchors: [{ ...stroke.anchors[0]!, barycentric: [Number.NaN, 0, 0] }, stroke.anchors[1]!] }] }] };
    await expect(saveCharacterSurfaceInkDocument("bounded", candidate)).rejects.toThrow("3D 펜선");
    expect(database.set).toHaveBeenCalledTimes(1);
    expect(await loadCharacterSurfaceInkDocument("bounded")).toEqual(previous);
    await saveCharacterSurfaceInkDocument("bounded", ink("repaired"));
    expect(await loadCharacterSurfaceInkDocument("bounded")).toEqual(ink("repaired"));
  });

  it("saves and reloads ink at the existing 2000 stroke limit", async () => {
    const previous = ink("limit");
    const layer = previous.layers[0]!;
    const candidate = { ...previous, layers: [{ ...layer, strokes: Array.from({ length: 2_000 }, (_, i) => ({ ...layer.strokes[0]!, strokeId: String(i) })) }] };
    await saveCharacterSurfaceInkDocument("at-limit", candidate);
    expect(await loadCharacterSurfaceInkDocument("at-limit")).toEqual(candidate);
  });

  it("never saves the initial empty ink over delayed hydration and discards an old model read", async () => {
    const oldRead = Promise.withResolvers<string | null>();
    database.get.mockImplementation((namespace, key) => key === "model-a" ? oldRead.promise : readRow(namespace, key));
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "model-b"), JSON.stringify(ink("B", "model-b")));
    const hook = renderHook(({ modelKey }) => useCharacterSurfaceInkRuntime({ h: host(modelKey), modelKey, revisionKey: "r1" }), { initialProps: { modelKey: "model-a" } });
    await act(async () => {});
    expect(database.set).not.toHaveBeenCalled();
    hook.rerender({ modelKey: "model-b" });
    await waitFor(() => expect(hook.result.current.document).toEqual(ink("B", "model-b")));
    await act(async () => { oldRead.resolve(JSON.stringify(ink("A", "model-a"))); });
    expect(hook.result.current.document).toEqual(ink("B", "model-b"));
    expect(database.set.mock.calls.every(([, key, value]) => key === "model-b" && value === JSON.stringify(ink("B", "model-b")))).toBe(true);
  });

  it("keeps corrupt ink intact and reports the failed hydration instead of autosaving an empty document", async () => {
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "corrupt"), "{broken");
    const hook = renderHook(() => useCharacterSurfaceInkRuntime({ h: host("corrupt"), modelKey: "corrupt", revisionKey: "r1" }));
    await waitFor(() => expect(hook.result.current.notice).toBeTruthy());
    expect(database.set).not.toHaveBeenCalled();
    let accepted = true;
    act(() => { accepted = hook.result.current.importJson(JSON.stringify(createEmptyCharacterSurfaceInkDocument())); });
    expect(accepted).toBe(false);
    expect(await readRow(GUEST_INK_NAMESPACE, "corrupt")).toBe("{broken");
  });

  it("separates uncontrolled surface ink persistence by documentId or storageKey while falling back to modelKey", async () => {
    const docAInk = ink("doc-a", "shared-model");
    const docBInk = ink("doc-b", "shared-model");
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "doc:a"), JSON.stringify(docAInk));
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "doc:b"), JSON.stringify(docBInk));

    const hook = renderHook(
      ({ documentId, storageKey }: { documentId?: string; storageKey?: string }) =>
        useCharacterSurfaceInkRuntime({ h: host("shared-model"), modelKey: "shared-model", documentId, storageKey, revisionKey: "r1" }),
      { initialProps: { documentId: "doc:a" } as { documentId?: string; storageKey?: string } },
    );
    await waitFor(() => expect(hook.result.current.document).toEqual(docAInk));
    hook.rerender({ documentId: "doc:b" });
    await waitFor(() => expect(hook.result.current.document).toEqual(docBInk));
    expect(await readRow(GUEST_INK_NAMESPACE, "doc:a")).toBe(JSON.stringify(docAInk));
    expect(await readRow(GUEST_INK_NAMESPACE, "shared-model")).toBeNull();

    hook.rerender({ documentId: undefined, storageKey: undefined });
    await waitFor(() => expect(hook.result.current.document).toEqual(createEmptyCharacterSurfaceInkDocument()));
    await waitFor(() => expect(database.set).toHaveBeenCalledWith(
      GUEST_INK_NAMESPACE,
      "shared-model",
      JSON.stringify(createEmptyCharacterSurfaceInkDocument()),
    ));
    expect(await readRow(GUEST_INK_NAMESPACE, "doc:b")).toBe(JSON.stringify(docBInk));
  });

  it("isolates workbench surface ink initialization by documentId on the same model", async () => {
    const inkA = ink("doc-a", "shared-model");
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "doc:a"), JSON.stringify(inkA));
    database.rows.set(rowKey(GUEST_INK_NAMESPACE, "shared-model"), JSON.stringify(ink("legacy", "shared-model")));

    const hookA = renderHook(() => {
      const h = host("shared-model");
      return useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h), { documentId: "doc:a" });
    });
    await waitFor(() => expect(hookA.result.current.authoring.hydrated).toBe(true));
    expect(hookA.result.current.documentV3.surfaceInk).toEqual(inkA);

    const hookB = renderHook(() => {
      const h = host("shared-model");
      return useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h), { documentId: "doc:b" });
    });
    await waitFor(() => expect(hookB.result.current.authoring.hydrated).toBe(true));
    expect(hookB.result.current.documentV3.surfaceInk).toEqual(createEmptyCharacterSurfaceInkDocument());
  });

  it("같은 모델의 계정을 바꿀 때 새 문서만 내 펜선에서 시작하고 기존 문서는 저장된 획을 지킨다", async () => {
    const modelKey = "shared-model";
    const key = "character-shaper:" + modelKey;
    const unknown = JSON.stringify(ink("소유자 미확인", modelKey));
    await writeRow(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key, unknown);
    changeAccount("writer-a");
    const draft = ink("첫 작가 별도 저장", modelKey);
    await saveCharacterSurfaceInkDocument(key, draft);
    const hook = renderHook(() => {
      const h = host(modelKey);
      return useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h), { readOnlyCapture: true });
    });
    await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
    expect(hook.result.current.documentV3.documentId).toBe(key);
    expect(hook.result.current.surfaceInk.document).toEqual(draft);
    const canonical = ink("원본에 저장한 수정본", modelKey);
    await getCharacterDocumentV3Repository().save({ ...hook.result.current.documentV3, surfaceInk: canonical });

    changeAccount("writer-b");
    expect(hook.result.current.surfaceInk.document).toEqual(createEmptyCharacterSurfaceInkDocument());
    await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
    expect(hook.result.current.documentV3.surfaceInk).toEqual(createEmptyCharacterSurfaceInkDocument());
    expect(database.get).not.toHaveBeenCalledWith(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key);
    expect(await readRow(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE, key)).toBe(unknown);

    database.get.mockClear();
    changeAccount("writer-a");
    await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
    expect(hook.result.current.documentV3.surfaceInk).toEqual(canonical);
    expect(hook.result.current.surfaceInk.document).toEqual(canonical);
    expect(database.get.mock.calls.some(([namespace]) => namespace.startsWith(CHARACTER_SURFACE_INK_SQLITE_NAMESPACE))).toBe(false);
  });

  it("discards a late manifest read on model change and serializes import then removal", async () => {
    const oldRead = Promise.withResolvers<string | null>();
    database.get.mockImplementation((namespace, key) => namespace === MANIFEST_NAMESPACE && key === "model-a" ? oldRead.promise : readRow(namespace, key));
    database.rows.set(rowKey(MANIFEST_NAMESPACE, "model-b"), JSON.stringify(manifest("model-b")));
    const hook = renderHook(({ modelId }) => useWorkbench(modelId), { initialProps: { modelId: "model-a" } });
    await act(async () => {});
    hook.rerender({ modelId: "model-b" });
    await act(async () => { oldRead.resolve(JSON.stringify(manifest("model-a"))); });
    await waitFor(() => expect(hook.result.current.canonicalManifest?.identity.assetId).toBe("model-b"));
    const gate = Promise.withResolvers<void>();
    database.set.mockImplementation(async (namespace, key, value) => { if (namespace === MANIFEST_NAMESPACE) await gate.promise; await writeRow(namespace, key, value); });
    let imported!: Promise<boolean>;
    let removed!: Promise<void>;
    act(() => {
      imported = hook.result.current.importCanonicalManifest(JSON.stringify(manifest("model-b")));
      removed = hook.result.current.removeCanonicalManifest();
    });
    await act(async () => { gate.resolve(); await Promise.all([imported, removed]); });
    expect(hook.result.current.canonicalManifest).toBeNull();
    expect(await readRow(MANIFEST_NAMESPACE, "model-b")).toBeNull();
  });

  it("keeps a successful queued import visible when the following delete fails", async () => {
    const initial = manifest("model-a");
    database.rows.set(rowKey(MANIFEST_NAMESPACE, "model-a"), JSON.stringify(initial));
    const hook = renderHook(() => useWorkbench("model-a"));
    await waitFor(() => expect(hook.result.current.canonicalManifest).not.toBeNull());
    const updated = { ...initial, identity: { ...initial.identity, version: "2" } };
    const gate = Promise.withResolvers<void>();
    database.set.mockImplementation(async (namespace, key, value) => {
      if (namespace === MANIFEST_NAMESPACE) await gate.promise;
      await writeRow(namespace, key, value);
    });
    database.delete.mockRejectedValueOnce(new Error("delete blocked"));
    let imported!: Promise<boolean>;
    let removed!: Promise<void>;
    act(() => {
      imported = hook.result.current.importCanonicalManifest(JSON.stringify(updated));
      removed = hook.result.current.removeCanonicalManifest();
    });
    await act(async () => { gate.resolve(); await Promise.all([imported, removed]); });
    expect(hook.result.current.canonicalManifest?.identity.version).toBe("2");
    expect(hook.result.current.notice).toBe("delete blocked");
    expect(JSON.parse((await readRow(MANIFEST_NAMESPACE, "model-a"))!).identity.version).toBe("2");
  });

  it("retains the connected manifest and exposes a failed delete rather than announcing success", async () => {
    database.rows.set(rowKey(MANIFEST_NAMESPACE, "model-a"), JSON.stringify(manifest("model-a")));
    const hook = renderHook(() => useWorkbench("model-a"));
    await waitFor(() => expect(hook.result.current.canonicalManifest).not.toBeNull());
    database.delete.mockRejectedValueOnce(new Error("OPFS denied"));
    await act(async () => { await hook.result.current.removeCanonicalManifest(); });
    expect(hook.result.current.canonicalManifest?.identity.assetId).toBe("model-a");
    expect(hook.result.current.notice).toBe("OPFS denied");
  });

  it("retains the preset name until durable success and keeps the draft after failure", async () => {
    render(<Workbench />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" }));
    fireEvent.click(screen.getByRole("tab", { name: /프리셋/u }));
    const name = screen.getByRole("textbox", { name: "이름" }) as HTMLInputElement;
    const button = screen.getByRole("button", { name: "현재 파츠 저장" }) as HTMLButtonElement;
    fireEvent.change(name, { target: { value: "My preset" } });
    const failedWrite = Promise.withResolvers<void>();
    database.set.mockImplementation(async (namespace, key, value) => {
      if (namespace === CHARACTER_PART_PRESET_SQLITE_NAMESPACE) await failedWrite.promise;
      await writeRow(namespace, key, value);
    });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(name.value).toBe("My preset");
    await act(async () => { failedWrite.reject(new Error("OPFS quota")); });
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(name.value).toBe("My preset");
    expect(screen.getByRole("status").textContent).toBe("OPFS quota");
    database.set.mockImplementation(writeRow);
    fireEvent.click(button);
    await waitFor(() => expect(name.value).toBe(""));
    expect(screen.getByRole("status").textContent).toContain("저장했어요");
  });
});

describe("workbench document and pose actions", () => {
  function readyWorkbench(overrides: PoserTestPorts = {}) {
    const h = poserTestHost({ ...host(), ...overrides });
    return renderHook(() => {
      const binding = useCharacterShaperBinding(h);
      return useCharacterPlatformWorkbench(h, {
        ...binding,
        recipe: { ...binding.recipe, slots: { ...binding.recipe.slots, eyes: "eyes:round" } },
      });
    });
  }
  it("exports only the connected model manifest and leaves it intact on invalid replacement", async () => {
    const hook = readyWorkbench(); await act(async () => {});
    expect(hook.result.current.exportCanonicalManifest()).toBeNull();
    await act(async () => expect(await hook.result.current.importCanonicalManifest(JSON.stringify(manifest("model-a")))).toBe(true));
    expect(JSON.parse(hook.result.current.exportCanonicalManifest()!)).toMatchObject({ identity: { assetId: "model-a" } });
    const saved = await readRow(MANIFEST_NAMESPACE, "model-a");
    for (const input of ["not JSON", JSON.stringify(manifest("another-model"))]) {
      await act(async () => expect(await hook.result.current.importCanonicalManifest(input)).toBe(false));
      expect(hook.result.current.canonicalError).toBeTruthy();
      expect(await readRow(MANIFEST_NAMESPACE, "model-a")).toBe(saved);
      expect(JSON.parse(hook.result.current.exportCanonicalManifest()!)).toEqual(JSON.parse(saved!));
    }
    await act(async () => hook.result.current.removeCanonicalManifest());
    expect(hook.result.current.exportCanonicalManifest()).toBeNull();
    expect(hook.result.current.canonicalError).toBeNull();
  });
  it("reports corrupt and wrong-model hydration without promoting either as canonical", async () => {
    for (const raw of ["broken", JSON.stringify(manifest("wrong-model"))]) {
      database.rows.set(rowKey(MANIFEST_NAMESPACE, "model-a"), raw);
      const hook = readyWorkbench();
      await waitFor(() => expect(hook.result.current.canonicalError).toBeTruthy());
      expect(hook.result.current.canonicalManifest).toBeNull();
      expect(await readRow(MANIFEST_NAMESPACE, "model-a")).toBe(raw);
      hook.unmount();
    }
  });
  it("exports, imports and removes only acknowledged presets and explains rejected input", async () => {
    const hook = readyWorkbench(); await act(async () => {});
    await act(async () => expect(await hook.result.current.saveSlotPreset("eyes", "Round eyes")).toBe(true));
    const exported = JSON.parse(hook.result.current.exportPresets()) as ReturnType<typeof createCharacterPartPreset>[];
    expect(exported).toHaveLength(1); expect(exported[0].name).toBe("Round eyes");
    await act(async () => hook.result.current.removePreset(exported[0].presetId));
    expect(JSON.parse(hook.result.current.exportPresets())).toEqual([]);
    await act(async () => expect(await hook.result.current.importPresets(JSON.stringify(exported))).toBe(1));
    expect(JSON.parse(hook.result.current.exportPresets())).toEqual(exported);
    expect(hook.result.current.notice).toContain("1개");
    for (const input of ["not JSON", "{}", JSON.stringify(Array(501).fill(exported[0])), "[{}]"]) {
      await act(async () => expect(await hook.result.current.importPresets(input)).toBe(0));
      expect(hook.result.current.notice).toBeTruthy();
      expect(JSON.parse(hook.result.current.exportPresets())).toEqual(exported);
    }
    database.set.mockRejectedValueOnce(new Error("Preset write denied"));
    await act(async () => expect(await hook.result.current.saveSlotPreset("eyes", "Rejected")).toBe(false));
    expect(hook.result.current.notice).toContain("Preset write denied");
    database.set.mockRejectedValueOnce(new Error("Import write denied"));
    await act(async () => expect(await hook.result.current.importPresets(JSON.stringify(exported))).toBe(0));
    expect(hook.result.current.notice).toContain("Import write denied");
  });
  it("opens the preset tab with localized launcher and tab names", async () => {
    useI18n.getState().setLang("en");
    render(<Workbench />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Open character details" }));
    fireEvent.click(screen.getByRole("tab", { name: "Presets" }));
    expect(screen.getByRole("heading", { name: "Save part preset" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Name" })).toBeTruthy();
  });
  it("reports preset persistence results in English and keeps user names and driver errors intact", async () => {
    useI18n.getState().setLang("en");
    const hook = readyWorkbench();
    await act(async () => {});
    await act(async () => expect(await hook.result.current.saveSlotPreset("eyes", "내 눈")).toBe(true));
    expect(hook.result.current.notice).toBe("Saved preset 내 눈.");
    const exported = hook.result.current.exportPresets();
    await act(async () => expect(await hook.result.current.importPresets(exported)).toBe(1));
    expect(hook.result.current.notice).toBe("Imported 1 preset.");
    await act(async () => expect(await hook.result.current.importPresets("{}")).toBe(0));
    expect(hook.result.current.notice).toBe("The preset list format is invalid.");
    database.set.mockRejectedValueOnce(new Error("Private driver error"));
    await act(async () => expect(await hook.result.current.saveSlotPreset("eyes", "Rejected")).toBe(false));
    expect(hook.result.current.notice).toBe("Private driver error");
  });
  it("passes the current document to the atomic preset commit and preserves its rejection reason", async () => {
    const commitPreset = vi.fn().mockReturnValue({ ok: false, reason: "Unsupported camera" });
    const h = host();
    const hook = renderHook(() => {
      const binding = useCharacterShaperBinding(h);
      return useCharacterPlatformWorkbench(h, { ...binding, commitPreset });
    });
    await act(async () => {});
    const preset = createCharacterPartPreset({ presetId: "preset", name: "Atomic", kind: "slot", scope: "personal", document: hook.result.current.document, slot: "eyes" });
    act(() => expect(hook.result.current.applyPreset(preset)).toBe(false));
    expect(commitPreset).toHaveBeenCalledWith(preset, hook.result.current.document);
    expect(hook.result.current.notice).toBe("Unsupported camera");
    commitPreset.mockReturnValueOnce({ ok: false });
    act(() => expect(hook.result.current.applyPreset(preset)).toBe(false));
    expect(hook.result.current.notice).toContain("적용하지 못했어요");
    commitPreset.mockReturnValueOnce({ ok: true });
    act(() => expect(hook.result.current.applyPreset(preset)).toBe(true));
    expect(hook.result.current.notice).toContain("Atomic 프리셋을 적용했어요");
  });
  it("does not report old-model import or preset save completion in a new scope", async () => {
    const hook = renderHook(({ id }) => {
      const h = host(id); const binding = useCharacterShaperBinding(h);
      return useCharacterPlatformWorkbench(h, { ...binding, recipe: { ...binding.recipe, slots: { ...binding.recipe.slots, eyes: "eyes:round" } } });
    }, { initialProps: { id: "model-a" } });
    await act(async () => {});
    const pending = Promise.withResolvers<void>(); let savingEntered = false;
    database.set.mockImplementation(async (namespace, key, value) => {
      if (namespace === CHARACTER_PART_PRESET_SQLITE_NAMESPACE) { savingEntered = true; await pending.promise; }
      await writeRow(namespace, key, value);
    });
    let saving: Promise<boolean>; act(() => { saving = hook.result.current.saveSlotPreset("eyes", "Old model"); });
    await waitFor(() => expect(savingEntered).toBe(true));
    hook.rerender({ id: "model-b" }); await act(async () => { pending.resolve(); expect(await saving!).toBe(false); });
    expect(hook.result.current.notice).toBeNull();
    const exported = hook.result.current.exportPresets(); const next = Promise.withResolvers<void>(); let importingEntered = false;
    database.set.mockImplementation(async (namespace, key, value) => {
      if (namespace === CHARACTER_PART_PRESET_SQLITE_NAMESPACE) { importingEntered = true; await next.promise; }
      await writeRow(namespace, key, value);
    });
    let importing: Promise<number>; act(() => { importing = hook.result.current.importPresets(exported); });
    await waitFor(() => expect(importingEntered).toBe(true));
    hook.unmount(); await act(async () => { next.resolve(); expect(await importing!).toBe(0); });
  });
  it("rejects empty or unavailable pose edits without calling the host", async () => {
    const apply = vi.fn();
    const hook = readyWorkbench({ customBones: { invalid: [1, 2], nonfinite: [0, Number.NaN, 0] }, handlePhotoPoseApply: apply });
    await act(async () => {}); act(() => expect(hook.result.current.stabilizeCurrentPose()).toBe(false));
    expect(apply).not.toHaveBeenCalled();
    expect(hook.result.current.poseRuntime.supported).toBe(false);
    expect(hook.result.current.poseRuntime.message).toContain("지원하는 캐릭터");
    hook.unmount(); const noHandler = readyWorkbench({ customBones: { spine: [0.1, 0.2, 0.3] } });
    await act(async () => {}); act(() => expect(noHandler.result.current.stabilizeCurrentPose()).toBe(false));
  });
  it("stabilizes selected pose regions with finite Euler output and actual foot-contact data", async () => {
    const apply = vi.fn();
    const scene = new Group(); scene.position.y = -0.02;
    const nodes = new Map<string, Bone>();
    const add = (name: string, parent: Group | Bone, position: readonly [number, number, number]) => {
      const node = new Bone(); node.position.set(...position); nodes.set(name, node); parent.add(node); return node;
    };
    const hips = add("hips", scene, [0, 2, 0]);
    add("spine", hips, [0, 0.3, 0]).rotation.set(0.1, 0.2, 0.3, "XYZ");
    const arm = add("leftUpperArm", hips, [0.2, 0.4, 0]); arm.rotation.set(0.1, 0.2, 0, "YXZ");
    const elbow = add("leftLowerArm", arm, [0.6, 0, 0]); add("leftHand", elbow, [0.6, 0, 0]);
    for (const [side, x] of [["left", 0.15], ["right", -0.15]] as const) {
      const upper = add(`${side}UpperLeg`, hips, [x, 0, 0]);
      const lower = add(`${side}LowerLeg`, upper, [0, -1, 0]); add(`${side}Foot`, lower, [0, -1, 0]);
    }
    scene.updateMatrixWorld(true);
    const armBefore = arm.quaternion.clone();
    const h = poserTestHost({ ...host(), status: "ready", customBones: { spine: { rotation: [0.1, 0.2, 0.3] }, leftUpperArm: { rotation: [0.1, 0.2, 0] } }, customYOffset: -0.02,
      bodyRotation: 0, poseTranslations: { version: 1, root: [0, 0, 0], hips: [0, 0, 0], spine: [0, 0, 0] }, handlePhotoPoseApply: apply,
      vrm: { scene, humanoid: { getNormalizedBoneNode: (name: string) => nodes.get(name) ?? null, update: () => {} } },
      setCustomBones: (value: StudioVrmPoserHost["customBones"]) => { h.customBones = value; }, setCustomYOffset: (value: number) => { h.customYOffset = value; },
      setPoseTranslations: (value: StudioVrmPoserHost["poseTranslations"]) => { h.poseTranslations = value; }, setBodyRotation: (value: number) => { h.bodyRotation = value; },
    });
    const hook = renderHook(() => useCharacterPlatformWorkbench(h, useCharacterShaperBinding(h))); await act(async () => {});
    act(() => hook.result.current.setSelectedPoseRegions(["torso"]));
    expect(hook.result.current.selectedPoseRegions).toEqual(["torso"]);
    act(() => expect(hook.result.current.stabilizeCurrentPose()).toBe(true));
    expect(apply).not.toHaveBeenCalled();
    expect(hook.result.current.poseRuntime.previewing).toBe(true);
    const pose = hook.result.current.authoring.snapshot.previewDocument?.pose;
    expect(pose?.contacts).toHaveLength(2);
    expect(pose?.contacts.find((contact) => contact.bone === "leftFoot")?.target[1]).toBeCloseTo(-0.02);
    expect(nodes.get("leftFoot")?.getWorldPosition(new Vector3()).y).toBeCloseTo(-0.02);
    expect(arm.quaternion.angleTo(armBefore)).toBeLessThan(1e-7);
    const values: unknown = h.customBones;
    if (!values || typeof values !== "object") throw new Error("포즈 출력 누락");
    for (const entry of Object.values(values)) {
      if (!entry || typeof entry !== "object" || !("rotation" in entry) || !Array.isArray(entry.rotation)) throw new Error("회전 출력 누락");
      expect(entry.rotation).toHaveLength(3); expect(entry.rotation.every(Number.isFinite)).toBe(true);
    }
    expect(hook.result.current.authoring.snapshot.historyLength).toBe(0);
    act(() => hook.result.current.poseRuntime.apply());
    expect(hook.result.current.authoring.snapshot.historyLength).toBe(1);
  });

  it("projects canonical manifest topology metadata into document and saved presets while rejecting mismatched model version or hash", async () => {
    const validSha = "a".repeat(64);
    const matchedHost = poserTestHost({
      ...host("model-meta"),
      status: "ready",
      vrm: { scene: new Group(), meta: { metaVersion: "1", version: "1" } },
      libraryEntries: [{ id: "model-meta", name: "메타 모델", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0, contentHash: `sha256:${validSha}` }],
    });
    const wrongVersion = manifest("model-meta");
    wrongVersion.identity.version = "2";
    const wrongHash = manifest("model-meta");
    wrongHash.provenance.contentSha256 = "b".repeat(64);
    const mismatchedDigestStored = poserTestHost({
      ...host("model-meta"),
      status: "ready",
      vrm: { scene: new Group(), meta: { metaVersion: "1", version: "1" } },
      libraryEntries: [{ id: "model-meta", name: "메타 모델", source: "sqlite-opfs", thumbnail: null, createdAt: 0, updatedAt: 0, contentHash: `sha256:${"c".repeat(64)}` }],
    });

    const hook = renderHook(
      ({ currentHost }: { readonly currentHost: StudioVrmPoserHost }) =>
        useCharacterPlatformWorkbench(currentHost, useCharacterShaperBinding(currentHost)),
      { initialProps: { currentHost: matchedHost } },
    );
    await act(async () => {});

    let importedWrongVersion = true;
    await act(async () => { importedWrongVersion = await hook.result.current.importCanonicalManifest(JSON.stringify(wrongVersion)); });
    expect(importedWrongVersion).toBe(false);
    expect(hook.result.current.canonicalError).toContain("버전");
    expect(hook.result.current.canonicalManifest).toBeNull();

    let importedWrongHash = true;
    await act(async () => { importedWrongHash = await hook.result.current.importCanonicalManifest(JSON.stringify(wrongHash)); });
    expect(importedWrongHash).toBe(false);
    expect(hook.result.current.canonicalError).toContain("SHA-256");
    expect(hook.result.current.canonicalManifest).toBeNull();

    let importedValid = false;
    await act(async () => { importedValid = await hook.result.current.importCanonicalManifest(JSON.stringify(manifest("model-meta"))); });
    expect(importedValid).toBe(true);
    expect(hook.result.current.document.model.topologyFamily).toBe("toon-standard");
    expect(hook.result.current.document.model.topologyRevision).toBe("t1");
    expect(hook.result.current.document.model.rigRevision).toBe("r1");
    expect(hook.result.current.document.model.morphRevision).toBe("m1");
    expect(hook.result.current.document.model.rendererRevision).toBe("r1");
    expect(hook.result.current.documentV3.topology.family).toBe("toon-standard");

    let savedPreset = false;
    await act(async () => { savedPreset = await hook.result.current.saveSlotPreset("eyes", "표준 눈 프리셋"); });
    expect(savedPreset).toBe(true);
    const saved = hook.result.current.presets.find((item) => item.name === "표준 눈 프리셋");
    expect(saved?.compatibility.topologyFamilies).toEqual(["toon-standard"]);

    // 저장소에 저장된 매니페스트라도 로드된 모델의 해시와 다르면 canonical 모드를 열지 않는다.
    hook.rerender({ currentHost: mismatchedDigestStored });
    await waitFor(() => expect(hook.result.current.canonicalError).toContain("SHA-256"));
    expect(hook.result.current.canonicalManifest).toBeNull();
  });
});
