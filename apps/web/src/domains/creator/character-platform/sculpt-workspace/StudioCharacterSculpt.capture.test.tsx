// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { createDefaultStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../../workspace/local-database-ownership";
import { CharacterAssetLibraryControls, type CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";

const fixture = (() => {
  const modelId = "test-model";
  const assets = ["A", "B"].map((name, index) => ({
    name, modelId, documentId: `character:00000000-0000-4000-8000-00000000000${index + 1}`,
  }));
  const saveNow = vi.fn<() => Promise<boolean>>(() => Promise.resolve(true));
  const storage = { error: null as string | null };
  const authorities = new Map(assets.map((asset) => {
    const authority = new CharacterAuthoringAuthority({ ...fixtureDocument(modelId), documentId: asset.documentId });
    return [asset.documentId, {
      hydrated: true, saveNow, authority, snapshot: authority.getSnapshot(),
      get persistenceError() { return storage.error; },
    }] as const;
  }));
  const host = {
    setError: vi.fn(), canUndo: false, activeModelId: modelId, libraryEntries: [{ id: modelId, name: "기본 모델", source: "sample" }],
    initialScene: undefined as StudioVrmPoserProps["initialScene"], vrmPropItems: [] as PropInstance[],
    selectedVrmPropUid: null as string | null, resetFullStateHistory: vi.fn(),
    setVrmPropItems(items: PropInstance[]) { this.vrmPropItems = items; },
    setSelectedVrmPropUid(uid: string | null) { this.selectedVrmPropUid = uid; },
  };
  const binding = { profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, modelId, modelName: "기본 모델" } };
  return { modelId, assets, saveNow, storage, authorities, host, binding, workbench: vi.fn(), capture: vi.fn<(props: StudioVrmPoserProps) => void>() };
})();

// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../vrm/useStudioVrmPoserController", () => ({
  useStudioVrmPoserController: (props: StudioVrmPoserProps) => {
    fixture.capture(props);
    fixture.host.initialScene = props.initialScene;
    return fixture.host;
  },
}));
vi.mock("./useCharacterSculptBinding", () => ({ useCharacterShaperBinding: () => fixture.binding }));
vi.mock("../ui/use-character-platform-workbench", () => ({
  useCharacterPlatformWorkbench: (_host: unknown, _binding: unknown, options: { documentId: string }) => {
    fixture.workbench(options);
    return { authoring: fixture.authorities.get(options.documentId), binding: fixture.binding };
  },
}));
vi.mock("../ui/use-character-authoring-inputs", () => ({ useCharacterAuthoringInputs: (h: unknown) => h }));
vi.mock("../ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: () => null }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../document/character-document-repository", () => ({
  getCharacterDocumentV3Repository: () => ({
    load: async (id: string) => fixture.authorities.get(id)?.authority.getSnapshot().document ?? null,
  }),
}));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: () => ({
    get: async (key: string) => key === "characters" ? JSON.stringify(fixture.assets) : null,
  }) }),
}));
vi.mock("./StudioCharacterSculptDialog", () => ({
  StudioCharacterShaperDialog: ({ assets, h }: { assets: CharacterAssetLibraryActions; h: { onClose: () => void } }) =>
    <><CharacterAssetLibraryControls assets={assets} disabled={false} query="" />
      <button type="button" onClick={h.onClose}>작업실 닫기</button></>,
}));

afterEach(() => {
  cleanup(); fixture.storage.error = null; fixture.host.canUndo = false;
  fixture.host.vrmPropItems = []; fixture.host.selectedVrmPropUid = null;
  fixture.host.resetFullStateHistory.mockClear();
  vi.restoreAllMocks();
});

it("같은 모델의 원고를 바꿔도 다른 인물의 양손과 고급 편집 이력이 따라오지 않는다", async () => {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("캐릭터 두 개가 필요합니다.");
  const pencil = createPropInstance("pencil", "left-pencil");
  const phone = createPropInstance("smartphone", "right-phone");
  if (!pencil || !phone) throw new Error("기본 손 소품을 찾을 수 없습니다.");
  pencil.bone = "leftHand";
  phone.bone = "rightHand";
  const host = fixture.host;
  host.vrmPropItems = [pencil, phone];
  host.selectedVrmPropUid = pencil.uid;
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: first.documentId,
  };
  const workbench = (initialScene: typeof scene) =>
    <StudioCharacterShaper open initialScene={initialScene} onInsert={() => true} onClose={() => undefined} />;
  const view = render(workbench(scene));
  const choose = async (name: string) => {
    const button = await screen.findByRole("button", { name });
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));
  };
  fixture.saveNow.mockResolvedValueOnce(false);
  const target = await screen.findByRole("button", { name: second.name });
  await act(async () => { fireEvent.click(target); });
  expect(host.vrmPropItems).toEqual([pencil, phone]);
  expect(host.resetFullStateHistory).not.toHaveBeenCalled();
  await choose(second.name);
  expect(host.vrmPropItems).toEqual([]);
  expect(host.selectedVrmPropUid).toBeNull();
  expect(host.resetFullStateHistory).toHaveBeenCalledTimes(1);
  const book = createPropInstance("book", "second-book");
  if (!book) throw new Error("책 소품을 찾을 수 없습니다.");
  host.vrmPropItems = [book];
  host.selectedVrmPropUid = book.uid;
  view.rerender(workbench(scene));
  await choose(first.name);
  expect(host.vrmPropItems).toEqual([pencil, phone]);
  expect(host.selectedVrmPropUid).toBe(pencil.uid);
  expect(host.resetFullStateHistory).toHaveBeenCalledTimes(2);
  await choose(second.name);
  expect(host.vrmPropItems).toEqual([book]);
  expect(host.selectedVrmPropUid).toBe(book.uid);
  // 다른 컷에서 같은 캐릭터를 고를 때 이전 컷의 소품이 새로 생겨서는 안 된다.
  host.vrmPropItems = [];
  host.selectedVrmPropUid = null;
  view.rerender(workbench({ ...scene }));
  await choose(second.name);
  expect(host.vrmPropItems).toEqual([]);
  expect(host.selectedVrmPropUid).toBeNull();
});

it("같은 모델의 A 저장·B 선택 중에 도착하는 캡처를 거절하고 B의 새 캡처만 배치한다", async () => {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("캐릭터 두 개가 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: first.documentId,
  };
  const pending = Promise.withResolvers<boolean>();
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  const cut = (pngDataUrl: string) => ({
    pngDataUrl, scene, width: 32, height: 32, displayWidth: 32, displayHeight: 32,
  });
  render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={() => undefined} />);
  const selectB = await screen.findByRole("button", { name: second.name });
  const selectA = screen.getByRole("button", { name: first.name });
  expect(selectA.getAttribute("aria-pressed")).toBe("true");
  expect(selectB.getAttribute("aria-pressed")).toBe("false");
  const captureA = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!captureA) throw new Error("A 캡처 콜백 누락");
  fixture.saveNow.mockReturnValueOnce(pending.promise);
  fireEvent.click(selectB);
  expect(selectB).toHaveProperty("disabled", true);
  expect(selectA.getAttribute("aria-pressed")).toBe("true");
  expect(await captureA(cut("data:image/png;base64,QQ=="))).toBe(false);
  await act(async () => { pending.resolve(true); });
  await waitFor(() => expect(selectB.getAttribute("aria-pressed")).toBe("true"));
  expect(selectB).toHaveProperty("disabled", false);
  expect(selectA.getAttribute("aria-pressed")).toBe("false");
  expect(await captureA(cut("data:image/png;base64,QQ=="))).toBe(false);
  expect(place).not.toHaveBeenCalled();

  const captureB = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!captureB) throw new Error("B 캡처 콜백 누락");
  const result = cut("data:image/png;base64,Qg==");
  expect(await captureB(result)).toBe(true);
  expect(place).toHaveBeenCalledTimes(1);
  expect(place).toHaveBeenCalledWith({ ...result, scene: { ...scene, characterDocumentId: second.documentId,
    characterDrawing: expect.objectContaining({
      version: 1, modelKey: fixture.modelId, ink: [expect.objectContaining({ layerId: "ink:main", strokes: [
        expect.objectContaining({ strokeId: "stroke:a" }), expect.objectContaining({ strokeId: "stroke:b" }),
      ] })],
    }),
  } });
});

it("컷을 다시 확정할 때 이전 표시 대신 현재 전신 포즈를 따르는 손만 원고에 넘긴다", async () => {
  const asset = fixture.assets[0];
  const authority = fixture.authorities.get(asset.documentId)?.authority;
  if (!authority) throw new Error("캐릭터 자산이 필요합니다.");
  const before = authority.getSnapshot().document;
  const base = createDefaultStudioVrmSceneDocument();
  const scene = {
    ...base, characterDocumentId: asset.documentId, presetHands: ["left", "right"] as const,
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    pose: { ...base.pose, fingerOverrides: { leftIndexDistal: [0, 0, -0.23] as const, rightIndexDistal: [0, 0, 0.31] as const } },
  };
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  try {
    authority.replaceDocument({ ...before, pose: { ...before.pose, presetHands: ["right"] } });
    render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={vi.fn()} />);
    await screen.findByRole("button", { name: asset.name });
    const insert = fixture.capture.mock.lastCall?.[0].onInsert;
    if (!insert) throw new Error("캡처 콜백이 필요합니다.");
    expect(await insert({ scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 })).toBe(true);
    const delivered = place.mock.lastCall?.[0].scene;
    expect(delivered?.presetHands).toEqual(["right"]);
    expect(delivered?.pose.fingerOverrides).toEqual(scene.pose.fingerOverrides);
    expect(scene.presetHands).toEqual(["left", "right"]);
  } finally {
    authority.replaceDocument(before);
  }
});

it("같은 컷에서 저장소가 잠기면 원본 저장을 안내하고 원고를 갱신하지 않는다", async () => {
  const asset = fixture.assets[0];
  if (!asset) throw new Error("캐릭터 자산이 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: asset.documentId,
  };
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  fixture.storage.error = STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT;
  render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={() => undefined} />);
  await screen.findByRole("button", { name: asset.name });
  const insert = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!insert) throw new Error("캡처 콜백이 필요합니다.");
  fixture.saveNow.mockResolvedValueOnce(false);
  await expect(insert({ scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 }))
    .rejects.toThrow("캐릭터 원본을 저장하지 못해");
  expect(place).not.toHaveBeenCalled();
});

it("다시 연 컷의 펜선 외곽선 색을 작업실과 다음 배치에서 함께 유지한다", async () => {
  const asset = fixture.assets[0];
  const base = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
  };
  const outline = "#452267";
  const scene = attachCharacterDrawing(base, fixtureDocument(fixture.modelId), asset.documentId,
    { originalHair: null, outline }, ko => ko);
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={vi.fn()} />);
  await screen.findByRole("button", { name: asset.name });
  expect(fixture.workbench).toHaveBeenLastCalledWith(expect.objectContaining({ surfaceInkOutline: outline }));
  const insert = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!insert) throw new Error("캡처 콜백이 필요합니다.");
  expect(await insert({ scene: base, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 })).toBe(true);
  expect(place.mock.calls[0][0].scene.characterDrawing?.outline).toBe(outline);
});

it("같은 모델로 만든 두 컷을 오가면 각 컷의 툰 재질로 다시 시작하고 다른 컷의 값은 남지 않는다", async () => {
  const asset = fixture.assets[0];
  const base = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
  };
  const empty = fixtureDocument(fixture.modelId);
  const cut = (tone: { outlineScale?: number; outlineColorHex?: string; disableHairInline?: boolean }) =>
    attachCharacterDrawing(base, { ...empty, surfaceInk: { ...empty.surfaceInk, layers: [] } }, asset.documentId,
      { originalHair: null, outline: null, tone }, ko => ko);
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  const custom = { outlineScale: 2.2, outlineColorHex: "#884411", disableHairInline: false };
  const first = cut(custom), second = cut({});
  const editor = (scene: typeof first) =>
    <StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={vi.fn()} />;
  const view = render(editor(first));
  await screen.findByRole("button", { name: asset.name });
  for (const scene of [first, second, first]) {
    view.rerender(editor(scene));
    expect(fixture.workbench).toHaveBeenLastCalledWith(expect.objectContaining({
      surfaceInkOutline: scene === first ? custom.outlineColorHex : null,
    }));
    const insert = fixture.capture.mock.lastCall?.[0].onInsert;
    if (!insert) throw new Error("캡처 콜백이 필요합니다.");
    expect(await insert({ scene: base, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 })).toBe(true);
    expect(place.mock.lastCall?.[0].scene.characterDrawing?.tone).toEqual(scene === first ? custom : {});
  }
});

it("표면점이 너무 많은 획은 저장소와 원고를 바꾸기 전에 조정 방법을 안내한다", async () => {
  const asset = fixture.assets[0];
  const authority = fixture.authorities.get(asset.documentId)?.authority;
  if (!authority) throw new Error("캐릭터 자산이 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(), characterDocumentId: asset.documentId,
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
  };
  const source = authority.getSnapshot().document;
  const layer = source.surfaceInk.layers[0];
  const stroke = layer.strokes[0];
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  try {
    authority.replaceDocument({ ...source, surfaceInk: { ...source.surfaceInk, layers: [{
      ...layer, strokes: [{ ...stroke, anchors: Array.from({ length: 1025 }, () => stroke.anchors[0]) }],
    }] } });
    render(<StudioCharacterShaper open initialScene={scene} onInsert={place} onClose={vi.fn()} />);
    await screen.findByRole("button", { name: asset.name });
    const insert = fixture.capture.mock.lastCall?.[0].onInsert;
    if (!insert) throw new Error("캡처 콜백이 필요합니다.");
    fixture.saveNow.mockClear();
    await expect(insert({ scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 })).rejects.toThrow(/획을 나누거나/);
    expect(fixture.saveNow).not.toHaveBeenCalled();
    expect(place).not.toHaveBeenCalled();
  } finally {
    authority.replaceDocument(source);
  }
});

it("원래 장면에서 허용하지 않는 캡처는 캐릭터 문서 저장 전부터 거절한다", async () => {
  const asset = fixture.assets[0];
  if (!asset) throw new Error("캐릭터 자산이 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: asset.documentId,
  };
  const place = vi.fn<StudioVrmPoserProps["onInsert"]>(() => true);
  const check = vi.fn(() => "원래 캐릭터나 장면이 달라졌어요.");
  render(<StudioCharacterShaper open initialScene={scene} stageReturn={{ check }} onInsert={place} onClose={vi.fn()} />);
  await screen.findByRole("button", { name: asset.name });
  const insert = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!insert) throw new Error("캡처 콜백이 필요합니다.");
  fixture.saveNow.mockClear();
  await expect(insert({ scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 }))
    .rejects.toThrow("원래 캐릭터나 장면");
  expect(check).toHaveBeenCalledWith({ ...scene, characterDrawing: expect.objectContaining({ modelKey: fixture.modelId }) }, asset.documentId);
  expect(fixture.saveNow).not.toHaveBeenCalled();
  expect(place).not.toHaveBeenCalled();
});

it("장면 편집 도중 자동저장과 다른 자산 열기를 막고 미저장 작업은 확인 후 닫는다", async () => {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("원본과 교체 후보가 필요합니다.");
  const scene = {
    ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" },
    characterDocumentId: first.documentId,
  };
  const close = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  fixture.host.canUndo = true;
  fixture.saveNow.mockClear();
  render(<StudioCharacterShaper open initialScene={scene} stageReturn={{ check: () => null }} onInsert={() => true} onClose={close} />);
  const other = await screen.findByRole("button", { name: second.name });
  expect(fixture.workbench).toHaveBeenLastCalledWith(expect.objectContaining({ documentId: first.documentId, readOnlyCapture: true }));
  fireEvent.click(other);
  expect(fixture.host.setError).toHaveBeenCalledWith(expect.stringContaining("선택한 원본"));
  expect(screen.getByRole("button", { name: first.name }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByText("작업실 닫기"));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("저장하지 않은 변경"));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("작업실 닫기"));
  expect(close).toHaveBeenCalledTimes(1);
  expect(fixture.saveNow).not.toHaveBeenCalled();
});
