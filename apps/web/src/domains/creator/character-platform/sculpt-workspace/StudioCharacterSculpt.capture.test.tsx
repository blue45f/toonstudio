// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Group } from "three";
import { afterEach, expect, it, vi } from "vitest";
import { useApp } from "@/shared/lib/store";

import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { createDefaultStudioVrmSceneDocument } from "../../contracts/studio-vrm-scene-document";
import { STUDIO_LOCAL_DATABASE_OWNERSHIP_BUSY_SESSION_HINT } from "../../workspace/local-database-ownership";
import { CharacterAssetLibraryControls, type CharacterAssetLibraryActions } from "./CharacterAssetLibraryControls";
import { CHARACTER_SHAPER_EMPTY_SNAPSHOT } from "./character-binding-defaults";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import type { CharacterOutputHost } from "./character-sculpt-ui-contract";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";

const fixture = (() => {
  const modelId = "test-model";
  const assets = ["A", "B"].map((name, index) => ({
    name, modelId, documentId: `character:00000000-0000-4000-8000-00000000000${index + 1}`,
  }));
  const saveNow = vi.fn<() => Promise<boolean>>(() => Promise.resolve(true));
  const storage = { error: null as string | null, removed: false, conflict: false };
  const authorities = new Map(assets.map((asset) => {
    const authority = new CharacterAuthoringAuthority({ ...fixtureDocument(modelId), documentId: asset.documentId });
    return [asset.documentId, {
      hydrated: true, saveNow, authority, get snapshot() { return authority.getSnapshot(); },
      dispatch: authority.dispatch.bind(authority), persistenceStatus: "ready",
      get openLatest() { return storage.conflict ? async () => false : undefined; },
      get persistenceError() { return storage.error; },
    }] as const;
  }));
  const load = vi.fn(async (id: string) => authorities.get(id)?.authority.getSnapshot().document ?? null);
  const runtime = { ready: false, vrm: { scene: new Group() } };
  const host = {
    get status() { return runtime.ready ? "ready" : undefined; },
    get vrm() { return runtime.ready ? runtime.vrm : null; },
    setCustomColors: vi.fn(), handleAvatarForgeChange: vi.fn(),
    setError: vi.fn(), canUndo: false, activeModelId: modelId, libraryEntries: [{ id: modelId, name: "기본 모델", source: "sample" }],
    initialScene: undefined as StudioVrmPoserProps["initialScene"], vrmPropItems: [] as PropInstance[],
    selectedVrmPropUid: null as string | null, resetFullStateHistory: vi.fn(),
    setVrmPropItems(items: PropInstance[]) { this.vrmPropItems = items; },
    setSelectedVrmPropUid(uid: string | null) { this.selectedVrmPropUid = uid; },
  };
  const binding = { snapshot: CHARACTER_SHAPER_EMPTY_SNAPSHOT, recipe: createEmptyCharacterRecipe(),
    profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, modelId, modelName: "기본 모델" },
    evaluate: () => ({ status: "available", missing: [], reason: null }) };
  return { modelId, assets, saveNow, storage, authorities, host, binding, load, runtime, workbench: vi.fn(), capture: vi.fn<(props: StudioVrmPoserProps) => void>() };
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
    return { authoring: fixture.authorities.get(options.documentId), binding: fixture.binding,
      hostRuntime: { error: null, pending: false }, groom: { supported: true, status: "ready" } };
  },
}));
vi.mock("../ui/use-character-authoring-inputs", () => ({ useCharacterAuthoringInputs: (h: unknown) => h }));
vi.mock("../ui/CharacterPlatformWorkbench", () => ({ CharacterPlatformWorkbench: () => null }));
vi.mock("../thumbnail/character-runtime-thumbnail-store", () => ({ CharacterRuntimeThumbnailRecorder: () => null }));
vi.mock("../document/character-document-repository", () => ({
  getCharacterDocumentV3Repository: () => ({ load: fixture.load }),
}));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: () => ({
    get: async (key: string) => key === "characters"
      ? JSON.stringify(fixture.storage.removed ? fixture.assets.slice(0, 1) : fixture.assets) : null,
  }) }),
}));
vi.mock("./StudioCharacterSculptDialog", () => ({
  StudioCharacterShaperDialog: ({ assets, h }: {
    assets: CharacterAssetLibraryActions; h: Pick<CharacterOutputHost, "onClose" | "stageEditFocus" | "returningToStage">;
  }) =>
    <><CharacterAssetLibraryControls assets={assets} disabled={false} query="" />
      <button type="button" data-stage-focus={h.returningToStage ? h.stageEditFocus : undefined}
        onClick={h.onClose}>작업실 닫기</button></>,
}));

afterEach(() => {
  cleanup(); fixture.storage.error = null; fixture.host.canUndo = false;
  fixture.runtime.ready = false; fixture.storage.removed = false; fixture.storage.conflict = false;
  fixture.load.mockReset();
  fixture.host.vrmPropItems = []; fixture.host.selectedVrmPropUid = null;
  fixture.host.resetFullStateHistory.mockClear();
  vi.restoreAllMocks();
});

async function startHairImport() {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("두 원고가 필요합니다.");
  const target = fixture.authorities.get(first.documentId)?.authority;
  const other = fixture.authorities.get(second.documentId)?.authority;
  if (!target || !other) throw new Error("캐릭터 문서가 필요합니다.");
  const before = target.getSnapshot().document;
  const original = other.getSnapshot().document;
  const slot = { entryId: "hair:bob", entryVersion: "1", providerId: "studio", catalogRevision: "catalog" };
  target.replaceDocument({ ...before, deformation: { layers: [] } });
  other.replaceDocument({ ...original, recipe: { ...original.recipe, slots: { hair: slot } },
    look: { ...original.look, colors: { ...original.look.colors, hairBase: "#c68543", skin: "#e0b08e" } } });
  const source = other.getSnapshot().document;
  const prior = target.getSnapshot().document;
  fixture.runtime.ready = true;
  fixture.saveNow.mockClear();
  const scene = { ...createDefaultStudioVrmSceneDocument(),
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" }, characterDocumentId: first.documentId };
  render(<StudioCharacterShaper open initialScene={scene} stageReturn={{ check: () => null }} onInsert={() => true} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "머리만" }));
  expect(screen.getByRole("button", { name: "A · 머리만" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "B · 머리만" }));
  return { target, prior, source, other, restore: () => { target.replaceDocument(before); other.replaceDocument(original); } };
}

it("장면으로 돌아갈 때도 다른 원고의 머리만 읽어 현재 원고에 반영하고 원본을 전환하거나 저장하지 않는다", async () => {
  const { target, prior, source, other, restore } = await startHairImport();
  try {
    await screen.findByText("머리 모양과 색을 적용했어요.");
    const applied = target.getSnapshot().document;
    expect(applied.documentId).toBe(prior.documentId);
    expect(applied.recipe.slots.hair).toEqual(source.recipe.slots.hair);
    expect(applied.look.colors.hairBase).toBe("#c68543");
    expect(applied.look.colors.skin).toBe(prior.look.colors.skin);
    expect(applied.pose).toEqual(prior.pose);
    expect(applied.expression).toEqual(prior.expression);
    expect(other.getSnapshot().document).toBe(source);
    expect(fixture.host.resetFullStateHistory).not.toHaveBeenCalled();
    expect(fixture.saveNow).not.toHaveBeenCalled();
    expect(target.undo()).toBe(true);
    expect(target.getSnapshot().document.recipe).toEqual(prior.recipe);
  } finally { restore(); }
});

it.each(["취소", "목록 삭제", "계정 변경", "편집 변경"])("%s 뒤 도착한 원고는 적용하지 않는다", async reason => {
  let release: () => void = () => { throw new Error("요청 대기 실패"); };
  const pending = new Promise<void>(resolve => { release = resolve; });
  fixture.load.mockImplementationOnce(async id => {
    await pending;
    return fixture.authorities.get(id)?.authority.getSnapshot().document ?? null;
  });
  const { target, prior, restore } = await startHairImport();
  try {
    await waitFor(() => expect(fixture.load).toHaveBeenCalledOnce());
    if (reason === "취소") fireEvent.click(screen.getByRole("button", { name: "가져오기 취소" }));
    if (reason === "목록 삭제") fixture.storage.removed = true;
    if (reason === "편집 변경") target.replaceDocument({ ...prior, revision: prior.revision + 1 });
    if (reason === "계정 변경") {
      const state = useApp.getState();
      vi.spyOn(useApp, "getState").mockReturnValue({ ...state, authGeneration: state.authGeneration + 1 });
    }
    const expected = target.getSnapshot().document;
    await act(async () => { release(); await pending; });
    await waitFor(() => expect(screen.queryByRole("button", { name: "가져오기 취소" })).toBeNull());
    expect(target.getSnapshot().document).toBe(expected);
    expect(target.getSnapshot().historyLength).toBe(0);
    expect(fixture.saveNow).not.toHaveBeenCalled();
  } finally { release(); restore(); }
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
    .rejects.toThrow(new Error("원래 캐릭터나 장면이 달라졌어요."));
  expect(check).toHaveBeenCalledWith({ ...scene, characterDrawing: expect.objectContaining({ modelKey: fixture.modelId }) }, asset.documentId);
  expect(fixture.saveNow).not.toHaveBeenCalled();
  expect(place).not.toHaveBeenCalled();
});

it.each(["기본", "손"])("장면의 %s 편집 도중 자동저장과 다른 자산 열기를 막고 미저장 작업은 확인 후 닫는다", async mode => {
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
  const focus = mode === "손" ? "hand-pose" : undefined;
  render(<StudioCharacterShaper open initialScene={scene} stageReturn={{ check: () => null, focus }} onInsert={() => true} onClose={close} />);
  const other = await screen.findByRole("button", { name: second.name });
  expect(screen.getByText("작업실 닫기").getAttribute("data-stage-focus")).toBe(focus ?? null);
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

function savingCut(deliver: StudioVrmPoserProps["onInsert"] = () => true, check?: () => string | null) {
  const [first, second] = fixture.assets;
  if (!first || !second) throw new Error("두 캐릭터가 필요합니다.");
  const authority = fixture.authorities.get(first.documentId)?.authority;
  if (!authority) throw new Error("첫 캐릭터 원고가 필요합니다.");
  const scene = { ...createDefaultStudioVrmSceneDocument(), characterDocumentId: first.documentId,
    model: { source: "bundled" as const, id: fixture.modelId, name: "기본 모델" } };
  const result = { scene, pngDataUrl: "data:image/png;base64,QQ==", width: 32, height: 32 };
  const place = vi.fn(deliver);
  const close = vi.fn();
  const editor = (initialScene = scene, src = "old") => <StudioCharacterShaper open initialScene={initialScene}
    initialDataUrl={src} onInsert={place} onClose={close} stageReturn={check ? { check } : undefined} />;
  fixture.saveNow.mockClear();
  const view = render(editor());
  const insert = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!insert) throw new Error("촬영 요청이 필요합니다.");
  return { authority, insert, result, place, close, switchActor: () => view.rerender(editor({ ...scene, characterDocumentId: second.documentId })),
    reflectPatch: () => view.rerender(editor({ ...scene })),
    switchImage: () => view.rerender(editor(scene, "new")), refreshView: () => view.rerender(editor()) };
}

it("변경이 없는 연결 컷은 저장과 확인 없이 즉시 닫는다", async () => {
  const { close } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  fireEvent.click(screen.getByText("작업실 닫기"));
  expect(close).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  expect(fixture.saveNow).not.toHaveBeenCalled();
});

it("원본을 저장하는 동안 중복 닫기를 무시하고 컷에 반영하지 않은 변경을 별도로 확인한다", async () => {
  fixture.host.canUndo = true;
  const { close } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const pending = Promise.withResolvers<boolean>();
  fixture.saveNow.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByText("작업실 닫기"));
  fireEvent.click(screen.getByText("작업실 닫기"));
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  expect(confirm).not.toHaveBeenCalled();
  await act(async () => { pending.resolve(true); });
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("컷에 반영하지 않은 변경"));
  expect(close).not.toHaveBeenCalled();
});

it.each(["저장 거절", "저장 예외", "원본 충돌"])("%s 상태에서는 명시적으로 폐기를 선택한 뒤에만 닫는다", async reason => {
  fixture.host.canUndo = true;
  fixture.storage.conflict = reason === "원본 충돌";
  const { close, place } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  if (reason === "저장 거절") fixture.saveNow.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
  if (reason === "저장 예외") fixture.saveNow.mockRejectedValueOnce(new Error("저장 실패")).mockRejectedValueOnce(new Error("저장 실패"));
  const request = () => act(async () => { fireEvent.click(screen.getByText("작업실 닫기")); });
  await request();
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("저장하지 않은 변경"));
  expect(close).not.toHaveBeenCalled();
  await request();
  expect(close).toHaveBeenCalledOnce();
  expect(place).not.toHaveBeenCalled();
  expect(fixture.saveNow).toHaveBeenCalledTimes(reason === "원본 충돌" ? 0 : 2);
});

it.each(["새 배역", "새 편집", "계정 변경"])("닫기 요청보다 늦은 저장 응답이 %s 화면을 닫지 않는다", async changed => {
  fixture.host.canUndo = true;
  const { close, authority, switchActor } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const pending = Promise.withResolvers<boolean>();
  fixture.saveNow.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByText("작업실 닫기"));
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  const original = authority.getSnapshot().document;
  try {
    if (changed === "새 배역") switchActor();
    if (changed === "새 편집") authority.replaceDocument({ ...original, revision: original.revision + 1 });
    if (changed === "계정 변경") {
      const account = useApp.getState();
      vi.spyOn(useApp, "getState").mockReturnValue({ ...account, authGeneration: account.authGeneration + 1 });
    }
    await act(async () => { pending.resolve(true); });
    expect(close).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  } finally {
    authority.replaceDocument(original);
  }
});

it("카메라만 움직인 컷을 닫기 전에 원고에 반영하지 않은 구도를 확인한다", async () => {
  fixture.runtime.ready = true;
  const camera = createDefaultStudioVrmSceneDocument().camera;
  Object.assign(fixture.host, { viewportApiRef: { current: { readCamera: () => ({ ...camera, fovDegrees: camera.fovDegrees + 5 }) } } });
  try {
    const { close } = savingCut();
    await screen.findByRole("button", { name: "A" });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByText("작업실 닫기"));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("컷에 반영하지 않은 변경"));
    expect(close).not.toHaveBeenCalled();
    expect(fixture.saveNow).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(fixture.host, "viewportApiRef");
  }
});

it("장면이 수락한 컷의 자동 닫기에서는 저장이나 폐기 확인을 반복하지 않는다", async () => {
  fixture.host.canUndo = true;
  const { close, insert, result } = savingCut(() => true, () => null);
  await screen.findByRole("button", { name: "A" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const runtime = fixture.capture.mock.lastCall?.[0];
  expect(await insert(result)).toBe(true);
  runtime?.onClose();
  expect(close).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  expect(fixture.saveNow).toHaveBeenCalledOnce();
});

it("캐릭터 저장 대기 중 동시 요청을 막고 저장 실패 뒤에만 같은 PNG를 다시 반영한다", async () => {
  const { insert, result, place } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const saving = Promise.withResolvers<boolean>();
  fixture.saveNow.mockReturnValueOnce(saving.promise);
  const first = insert(result);
  expect(await insert({ ...result })).toBe(false);
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  saving.resolve(false);
  expect(await first).toBe(false);
  expect(place).not.toHaveBeenCalled();
  expect(await insert(result)).toBe(true);
  expect(await insert(result)).toBe(false);
  expect(fixture.saveNow).toHaveBeenCalledTimes(2);
  expect(place).toHaveBeenCalledOnce();
});

it("촬영 저장을 먼저 시작하고 곧바로 다른 배역을 선택해도 이전 이미지를 넘기지 않는다", async () => {
  const { insert, result, place } = savingCut();
  const next = await screen.findByRole("button", { name: "B" });
  const saving = Promise.withResolvers<boolean>();
  const switching = Promise.withResolvers<boolean>();
  fixture.saveNow.mockReturnValueOnce(saving.promise).mockReturnValueOnce(switching.promise);
  const insertion = insert(result);
  fireEvent.click(next);
  expect(fixture.saveNow).toHaveBeenCalledTimes(2);
  saving.resolve(true);
  expect(await insertion).toBe(false);
  expect(place).not.toHaveBeenCalled();
  await act(async () => { switching.resolve(true); });
  await waitFor(() => expect(next.getAttribute("aria-pressed")).toBe("true"));
});

it.each(["수정본", "동일한 수정 번호", "계정", "배역", "같은 컷의 PNG"])("저장 중 %s 변경 뒤에는 새 선택에 이전 이미지를 넘기지 않는다", async changed => {
  const { insert, result, place, authority, switchActor, switchImage } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const original = authority.getSnapshot().document;
  const saving = Promise.withResolvers<boolean>();
  fixture.saveNow.mockReturnValueOnce(saving.promise);
  const insertion = insert(result);
  try {
    expect(fixture.saveNow).toHaveBeenCalledOnce();
    if (changed === "수정본") authority.replaceDocument({ ...original, revision: original.revision + 1 });
    if (changed === "동일한 수정 번호") authority.replaceDocument({ ...original });
    if (changed === "배역") switchActor();
    if (changed === "같은 컷의 PNG") switchImage();
    if (changed === "계정") {
      const account = useApp.getState();
      vi.spyOn(useApp, "getState").mockReturnValue({ ...account, authGeneration: account.authGeneration + 1 });
    }
    const current = authority.getSnapshot().document;
    saving.resolve(true);
    expect(await insertion).toBe(false);
    expect(place).not.toHaveBeenCalled();
    expect(authority.getSnapshot().document).toBe(current);
  } finally {
    saving.resolve(false);
    authority.replaceDocument(original);
  }
});

it.each(["장면이 잠겼어요.", "원래 캐릭터나 장면이 달라졌어요."])("저장 후 다시 검사해 원본 보존과 배치 실패 이유를 함께 알린다 — %s", async issue => {
  const check = vi.fn<() => string | null>().mockReturnValueOnce(null).mockReturnValue(issue);
  const { insert, result, place } = savingCut(() => true, check);
  await screen.findByRole("button", { name: "A" });
  await expect(insert(result)).rejects.toThrow(new Error(`캐릭터 원본은 저장했지만 컷에 반영하지 못했어요. ${issue}`));
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(check).toHaveBeenCalledTimes(2);
  expect(place).not.toHaveBeenCalled();
});

it("원고가 배치를 거절하면 원본 저장과 구분해 알리고 재시도에서 승인한 컷은 한 번만 반영한다", async () => {
  const { insert, result, place } = savingCut(() => true, () => null);
  await screen.findByRole("button", { name: "A" });
  place.mockReturnValueOnce(false);
  await expect(insert(result)).rejects.toThrow(/원본은 저장했지만 컷에 반영하지 못했어요.*편집 권한/);
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(place).toHaveBeenCalledOnce();
  expect(await insert(result)).toBe(true);
  expect(await insert(result)).toBe(false);
  expect(place).toHaveBeenCalledTimes(2);
});

it("원본 저장 뒤 배치 결과를 받지 못하면 중복 삽입을 권하지 않고 원고 확인을 안내한다", async () => {
  const { insert, result, place } = savingCut(async () => { throw new Error("배치 응답 누락"); });
  await screen.findByRole("button", { name: "A" });
  await expect(insert(result)).rejects.toThrow(/원본을 저장했어요.*컷에 반영됐는지 확인/);
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(place).toHaveBeenCalledOnce();
});

it("원고가 교체를 승인하고 다음 렌더에 갱신된 컷을 돌려주면 저장 완료로 처리한다", async () => {
  const { insert, result, place, reflectPatch } = savingCut();
  await screen.findByRole("button", { name: "A" });
  const reflected = vi.fn(reflectPatch);
  place.mockImplementationOnce(() => {
    queueMicrotask(reflected);
    return true;
  });
  expect(await insert(result)).toBe(true);
  expect(reflected).toHaveBeenCalledOnce();
  const current = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!current) throw new Error("갱신된 컷이 필요합니다.");
  expect(await current(result)).toBe(false);
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(place).toHaveBeenCalledOnce();
});

it("늦게 온 원고 거절은 다음 배역에 이전 캐릭터의 저장 안내를 띄우지 않는다", async () => {
  const applying = Promise.withResolvers<boolean>();
  const { insert, result, place, switchActor } = savingCut(() => applying.promise);
  await screen.findByRole("button", { name: "A" });
  const insertion = insert(result);
  await waitFor(() => expect(place).toHaveBeenCalledOnce());
  switchActor();
  applying.resolve(false);
  expect(await insertion).toBe(false);
  expect(fixture.saveNow).toHaveBeenCalledOnce();
  expect(place).toHaveBeenCalledOnce();
});

it("배치 승인을 기다리다 배역을 바꾸면 새 화면을 닫거나 이미 승인한 컷을 중복 배치하지 않는다", async () => {
  const applying = Promise.withResolvers<boolean>();
  const { insert, result, place, switchActor } = savingCut(() => applying.promise);
  await screen.findByRole("button", { name: "A" });
  const insertion = insert(result);
  await waitFor(() => expect(place).toHaveBeenCalledOnce());
  switchActor();
  applying.resolve(true);
  expect(await insertion).toBe(false);
  const current = fixture.capture.mock.lastCall?.[0].onInsert;
  if (!current) throw new Error("새 배역의 촬영 요청이 필요합니다.");
  expect(await current(result)).toBe(false);
  expect(place).toHaveBeenCalledOnce();
  expect(fixture.saveNow).toHaveBeenCalledOnce();
});

it("촬영 중 렌더가 갱신되어도 촬영을 시작한 원고와 작업 번호를 유지한다", async () => {
  const request = { current: 1 };
  Object.assign(fixture.host, { isCapturing: true, captureRequestRef: request });
  try {
    const { insert, result, place, refreshView } = savingCut();
    await screen.findByRole("button", { name: "A" });
    request.current++;
    refreshView();
    expect(await insert(result)).toBe(false);
    expect(fixture.saveNow).not.toHaveBeenCalled();
    expect(place).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(fixture.host, "isCapturing");
    Reflect.deleteProperty(fixture.host, "captureRequestRef");
  }
});
