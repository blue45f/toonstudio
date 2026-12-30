/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { Euler, Quaternion } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { createDefaultStudioVrmSceneDocument, parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { createRestingHand } from "../../vrm/studio-vrm-hand-poses";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { projectCharacterFingerAuthoringEdits, projectCharacterHostFingerBones, withCharacterCutPresetHands } from "../runtime/character-finger-authoring-projection";
import { resolveCharacterPosePresetDocument } from "../runtime/character-pose-preset-document";
import { planCharacterPoseAuthoringInput } from "../runtime/character-pose-authoring-input";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { createCharacterPlacementSession } from "../document/character-placement-session";
import { CharacterSaveConflict } from "./CharacterSaveConflict";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterDocumentV3SaveReceipt } from "../document/character-document-repository";
import type { StudioAsyncKeyValueStore } from "../../workspace/local-database";

function document(documentId = "character:persistence-a", revision = 1): CharacterDocumentV3 {
  const recipe = createEmptyCharacterRecipe();
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId,
    revision,
    model: {
      assetId: "hero", assetVersion: "1", contentSha256: null, mode: "canonical",
      topologyFamily: "toon-standard", topologyRevision: "topology:v1",
      rigRevision: "rig:v1", morphRevision: "morph:v1", rendererRevision: "renderer:v1",
    },
    compatibility: {
      grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "manifest:v1",
    },
    recipe: projectCharacterRecipeV1(recipe),
    colors: recipe.colors,
    now: "2026-09-27T00:00:00.000Z",
  }));
}

function fixture() {
  const rows = new Map<string, string>();
  const store: StudioAsyncKeyValueStore = {
    get: async (key) => rows.get(key) ?? null,
    set: async (key, value) => { rows.set(key, value); },
    delete: async (key) => { rows.delete(key); },
  };
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => store });
  return { rows, repository };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 작업이 초기화되지 않았습니다."); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function flush() {
  await act(async () => { await Promise.resolve(); });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("캐릭터 저작 문서 저장 수명주기", () => {
  it("같은 원본의 다른 컷을 연 직후 이전 복원이 끝나도 새 컷의 헤어만 남긴다", async () => {
    const { repository } = fixture();
    const base = document();
    const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "hero", name: "주연" } };
    const make = (name: string) => attachCharacterDrawing(scene, { ...base, groom: addCharacterGroomGroup(base.groom, name) },
      base.documentId, { originalHair: null, outline: null }, ko => ko);
    const pending = deferred<CharacterDocumentV3>();
    vi.spyOn(repository, "load").mockReturnValueOnce(pending.promise).mockResolvedValue(base);
    const save = vi.spyOn(repository, "save");
    const { result, rerender } = renderHook((placementScene: ReturnType<typeof make>) =>
      useCharacterAuthoringAuthority(base, "fp:cut", { repository, placementScene, synchronizeProjection: false }),
    { initialProps: make("앞머리") });
    rerender(make("옆머리"));
    await flush();
    expect(result.current.hydrated).toBe(true);
    expect(result.current.snapshot.document.groom.groups[0].name).toBe("옆머리");
    const authority = result.current.authority;
    pending.resolve(base);
    await flush();
    expect(result.current.authority).toBe(authority);
    expect(result.current.snapshot.document.groom.groups[0].name).toBe("옆머리");
    expect(save).not.toHaveBeenCalled();
  });

  it("현재 모델에 맞지 않는 가이드로는 편집과 원본 저장을 열지 않는다", async () => {
    const { repository } = fixture();
    const base = document();
    const original = addCharacterGroomGroup(base.groom, "앞머리");
    const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "hero", name: "주연" } };
    const placementScene = attachCharacterDrawing(scene,
      { ...base, groom: { ...original, topologyRevision: "topology:different" } },
      base.documentId, { originalHair: null, outline: null }, ko => ko);
    const save = vi.spyOn(repository, "save");
    const { result } = renderHook(() => useCharacterAuthoringAuthority(base, "fp:cut", { repository, placementScene }));
    await flush();
    expect(result.current.hydrated).toBe(false);
    expect(result.current.persistenceStatus).toBe("error");
    expect(result.current.persistenceError).toBeTruthy();
    expect(await result.current.saveNow()).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("저장소는 열렸지만 컷과 뼈대가 다르면 오류를 알리고 맞는 원본 복원 후 다시 시도한다", async () => {
    const { repository } = fixture();
    const base = document();
    const draft = addCharacterGroomGroup(base.groom, "앞머리");
    const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "hero", name: "주연" } };
    const placementScene = attachCharacterDrawing(scene, { ...base, groom: draft },
      base.documentId, { originalHair: null, outline: null }, ko => ko);
    const incompatible = {
      ...base, topology: { ...base.topology, revision: "topology:different" },
      groom: { ...base.groom, topologyRevision: "topology:different" },
    };
    vi.spyOn(repository, "load").mockResolvedValueOnce(incompatible).mockResolvedValue(base);
    const save = vi.spyOn(repository, "save");
    const { result } = renderHook(() => useCharacterAuthoringAuthority(base, "fp:cut", { repository, placementScene }));
    await flush();
    expect(result.current).toMatchObject({ hydrated: false, persistenceStatus: "error" });
    expect(result.current.persistenceError).toBeTruthy();
    expect(await result.current.saveNow()).toBe(false);
    act(() => result.current.retryRestore());
    await flush();
    expect(result.current).toMatchObject({ hydrated: true, persistenceStatus: "ready", persistenceError: null });
    expect(result.current.snapshot.document.groom).toEqual(draft);
    expect(save).not.toHaveBeenCalled();
  });

  it("아직 준비 중인 뷰포트 대신 저장된 컷의 XYZ 관절·위치·표정으로 편집을 시작한다", async () => {
    const { repository } = fixture();
    const original = document();
    await repository.save(original);
    const base = createDefaultStudioVrmSceneDocument();
    const saved = { ...base, characterDocumentId: original.documentId, expressions: { happy: 0.4 }, pose: {
      ...base.pose, bodyRotationY: 0.25, yOffset: 0.31, translations: { ...base.pose.translations, root: [0.2, 0, -0.4] as const },
      bones: { rightHand: { rotation: [0.37, -0.28, 0.51] as const } },
      fingerOverrides: { rightIndexProximal: [0, 0, 0.45] as const },
    } };
    const view = renderHook(() => useCharacterAuthoringAuthority(original, "cold", {
      repository, autosave: false, synchronizeProjection: false, placementScene: saved, modelBaseYaw: 1.1,
    }));
    await flush();
    const hydrated = view.result.current.snapshot.document;
    expect(hydrated.pose.bones.rightHand).toEqual(new Quaternion().setFromEuler(new Euler(.37, -.28, .51, "XYZ")).toArray());
    expect(hydrated.pose.bones.rightIndexProximal).toBeUndefined();
    expect(hydrated.pose.root.position).toEqual([.2, .31, -.4]);
    expect(hydrated.pose.root.rotation).toEqual(new Quaternion().setFromEuler(new Euler(0, 1.35, 0)).toArray());
    expect(hydrated.expression.weights).toEqual({ happy: .4 });
    expect((await repository.load(original.documentId))?.pose).toEqual(original.pose);
  });

  it.each(["0", "1"] as const)("VRM %s의 브이 컷을 다시 열어 엄지척을 해도 직접 고친 왼손과 원본은 보존한다", async version => {
    const { repository } = fixture();
    const model = createAuthoringPoseVrm(version);
    const base = document();
    const original = { ...base, pose: resolveCharacterPosePresetDocument(model, "xp_double_v", base.pose) };
    await repository.save(original);
    // VRM 0의 회전축 변환에서 생긴 -0은 저장하면 0으로 읽힌다. 저장된 원본끼리 비교한다.
    const stored = await repository.load(base.documentId);
    if (!stored) throw new Error("저장된 원본이 필요합니다.");
    const pose = planCharacterPoseAuthoringInput({
      source: model, previous: original.pose, kind: "manual", bones: {}, fingers: { leftIndexDistal: [0, 0, 0.38] },
    });
    const edited = { ...base, pose };
    const scene = createDefaultStudioVrmSceneDocument();
    const captured = withCharacterCutPresetHands({
      ...scene, model: { source: "bundled", id: "hero", name: "주연" },
      pose: { ...scene.pose, fingerOverrides: projectCharacterFingerAuthoringEdits(model, pose, {}) },
    }, edited, true);
    const linked = attachCharacterDrawing(captured, edited, base.documentId, { originalHair: null, outline: null }, ko => ko);
    const encoded = serializeStudioVrmSceneDocument(linked);
    const cut = encoded && parseStudioVrmSceneDocument(encoded);
    if (!cut) throw new Error("손 모양을 저장한 컷이 필요합니다.");
    expect(cut.presetHands).toEqual(["right"]);
    expect(cut.presetSelection).toBeUndefined();
    const view = renderHook(() => useCharacterAuthoringAuthority(original, "fp:cut", {
      repository, placementScene: cut, synchronizeProjection: false,
      projectPlacementFingers: (fingers, hands) => projectCharacterHostFingerBones(model, fingers, { presetHands: hands }),
    }));
    await flush();
    expect(view.result.current.hydrated).toBe(true);
    const opened = view.result.current.snapshot.document.pose;
    expect(opened.presetHands).toEqual(["right"]);
    expect(opened.bones.leftIndexDistal).toBeUndefined();
    expect(opened.bones.rightIndexIntermediate).toBeDefined();
    const cutFingers = cut.pose.fingerOverrides;
    const locked = resolveCharacterPosePresetDocument(model, "xp_thumbs_up", opened, false, {
      cutFingers, lockedBones: ["rightIndexProximal"],
    });
    expect(locked.bones.rightIndexIntermediate).toEqual(opened.bones.rightIndexIntermediate);
    const thumb = resolveCharacterPosePresetDocument(model, "xp_thumbs_up", locked, false, { cutFingers });
    expect(thumb.bones.rightIndexIntermediate).not.toEqual(opened.bones.rightIndexIntermediate);
    expect(projectCharacterFingerAuthoringEdits(model, thumb, cutFingers).leftIndexDistal).toEqual(cutFingers.leftIndexDistal);
    act(() => {
      const current = view.result.current.snapshot.document;
      view.result.current.dispatch({
        commandId: "cut/thumbs-up", label: "이 컷에서 엄지척", source: "user",
        expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "set-pose", pose: thumb }],
      });
    });
    expect(view.result.current.snapshot.document.pose.bones.rightIndexIntermediate).toEqual(thumb.bones.rightIndexIntermediate);
    await act(async () => { expect(await view.result.current.saveNow()).toBe(true); });
    view.unmount();
    expect((await repository.load(base.documentId))?.pose).toEqual(stored.pose);
  });

  it("같은 손 각도라도 기존 컷에 자동 표시가 없으면 늦게 복원된 다른 컷의 출처를 따르지 않는다", async () => {
    const { repository } = fixture();
    const model = createAuthoringPoseVrm();
    const base = document();
    const scene = createDefaultStudioVrmSceneDocument();
    const fingerOverrides = { ...createRestingHand("left"), ...createRestingHand("right") };
    const cut = { ...scene, characterDocumentId: base.documentId, pose: { ...scene.pose, fingerOverrides } };
    const fresh = withCharacterCutPresetHands(cut, base, true);
    expect(fresh.presetHands).toEqual(["left", "right"]);
    expect(withCharacterCutPresetHands(fresh, base, false)).toEqual(cut);
    const pending = deferred<CharacterDocumentV3>();
    const previous = { ...base, pose: { ...base.pose, presetHands: fresh.presetHands } };
    vi.spyOn(repository, "load").mockReturnValueOnce(pending.promise).mockResolvedValue(previous);
    const view = renderHook((placementScene: typeof fresh) => useCharacterAuthoringAuthority(previous, "fp:cut", {
      repository, placementScene, synchronizeProjection: false,
      projectPlacementFingers: (fingers, hands) => projectCharacterHostFingerBones(model, fingers, { presetHands: hands }),
    }), { initialProps: fresh });
    view.rerender(cut);
    await flush();
    expect(view.result.current.hydrated).toBe(true);
    pending.resolve(previous);
    await flush();
    const manual = view.result.current.snapshot.document.pose;
    expect(manual.presetHands).toBeUndefined();
    const held = resolveCharacterPosePresetDocument(model, "xp_double_v", manual, false, { cutFingers: fingerOverrides });
    expect(held.bones.leftIndexDistal).toBeUndefined();
    expect(held.bones.rightIndexDistal).toBeUndefined();
    view.rerender(fresh);
    await flush();
    const automatic = view.result.current.snapshot.document.pose;
    expect(automatic.presetHands).toEqual(["left", "right"]);
    expect(automatic.bones.leftIndexDistal).toBeDefined();
    expect(automatic.bones.rightIndexDistal).toBeDefined();
  });

  it("같은 VRM을 쓰는 두 캐릭터의 8컷에서 외형은 6컷에만, 오른손 편집은 한 컷에만 반영한다", async () => {
    const { repository } = fixture();
    const base = document();
    const part = (entryId: string) => ({ entryId, entryVersion: "1", providerId: "studio", catalogRevision: "v1" });
    const character = {
      ...base,
      recipe: { ...base.recipe, slots: { hair: part("hair:bob") }, accessories: [part("accessory:glasses")] },
    };
    await repository.save(character);
    const other = { ...character, documentId: "character:another" };
    await repository.save(other);
    const makeCut = (x: number, characterId: string): CharacterDocumentV3 => ({
      ...base, documentId: characterId,
      pose: { ...base.pose, root: { ...base.pose.root, position: [x, 0, 0] } },
      expression: { ...base.expression, weights: { happy: x / 10 } },
      recipe: { ...base.recipe, slots: { pose: part("pose:seated") }, handPose: { left: part("hand-pose:wave") } },
      camera: { activeShotId: "camera:cut", shots: { "camera:cut": {
        id: "camera:cut", name: "컷", position: [0, 0, x], target: [0, 0, 0], projection: "perspective",
      } } },
    });
    const open = (cut: CharacterDocumentV3) => renderHook(() => useCharacterAuthoringAuthority(cut, "fp:cut", {
      repository, autosave: false, synchronizeProjection: false, placementScene: { characterDocumentId: cut.documentId },
    }));
    const cuts = [character, character, character, other, character, character, other, character]
      .map((owner, index) => makeCut(index + 1, owner.documentId));
    const original = cuts.slice();
    const editedIndex = 2;
    const cutA = cuts[editedIndex];
    const first = open(cutA);
    await flush();
    expect(first.result.current.snapshot.document.recipe.slots).toEqual({ hair: part("hair:bob"), pose: part("pose:seated") });
    const presented = first.result.current.snapshot.document;
    expect(presented.pose).toEqual(cutA.pose);
    expect(presented.expression).toEqual(cutA.expression);
    expect(presented.camera).toEqual(cutA.camera);
    expect(presented.recipe.handPose).toEqual(cutA.recipe.handPose);
    const fingerCurl = [Math.sin(0.25), 0, 0, Math.cos(0.25)] as const;
    const edited: CharacterDocumentV3 = {
      ...presented,
      pose: { ...presented.pose, bones: { ...presented.pose.bones, rightIndexProximal: fingerCurl } },
      recipe: {
        ...presented.recipe, slots: { ...presented.recipe.slots, hair: part("hair:ponytail") },
        accessories: [part("accessory:sunglasses")], handPose: { ...presented.recipe.handPose, right: part("hand-pose:fist") },
      },
    };
    await act(async () => {
      expect(await first.result.current.importJson(serializeCharacterDocumentV3(edited))).toBe(true);
    });
    cuts[editedIndex] = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(first.result.current.snapshot.document)));
    first.unmount();
    const saved = await repository.load(base.documentId);
    expect(saved?.pose).toEqual(base.pose);
    expect(saved?.expression).toEqual(base.expression);
    expect(saved?.camera).toEqual(base.camera);
    expect(saved?.recipe.handPose).toEqual(base.recipe.handPose);
    expect(saved?.recipe.slots.pose).toBeUndefined();
    expect((await repository.load(other.documentId))?.recipe).toEqual(other.recipe);

    for (const [index, cut] of cuts.entries()) {
      const hook = open(cut);
      await flush();
      const reopened = hook.result.current.snapshot.document;
      const target = original[index].documentId === character.documentId;
      expect(reopened.documentId).toBe(original[index].documentId);
      expect(reopened.model.assetId).toBe(character.model.assetId);
      expect(reopened.recipe.slots.hair).toEqual(part(target ? "hair:ponytail" : "hair:bob"));
      expect(reopened.recipe.accessories).toEqual([part(target ? "accessory:sunglasses" : "accessory:glasses")]);
      expect(reopened.recipe.handPose).toEqual(index === editedIndex ? edited.recipe.handPose : original[index].recipe.handPose);
      expect(reopened.pose).toEqual(index === editedIndex ? edited.pose : original[index].pose);
      expect(reopened.expression).toEqual(original[index].expression);
      expect(reopened.camera).toEqual(original[index].camera);
      hook.unmount();
    }
  });

  it("같은 모델이라도 다른 캐릭터 연결이나 다른 편집 세션의 변경을 덮어쓰지 않는다", async () => {
    const { repository } = fixture();
    const base = document();
    const another = { ...base, documentId: "character:another" };
    expect(() => createCharacterPlacementSession(base, another, repository, true)).toThrow();
    const first = createCharacterPlacementSession(base, base, repository, false);
    const stale = createCharacterPlacementSession(base, base, repository, false);
    await first.save(base);
    const recolored = { ...base, look: { ...base.look, colors: { skin: "#123456" } } };
    await expect(stale.save(recolored)).rejects.toMatchObject({ code: "revision-conflict" });
    expect((await repository.load(base.documentId))?.look).toEqual(base.look);
    await first.save(recolored);
    const second = createCharacterPlacementSession(base, base, repository, true);
    await expect(second.save({ ...base, look: { ...base.look, colors: { hairBase: "#abcdef" } } }))
      .rejects.toMatchObject({ code: "revision-conflict" });
    expect((await repository.load(base.documentId))?.look).toEqual(recolored.look);
  });

  it("취소된 자동저장 타이머를 저장 완료로 간주하지 않는다", async () => {
    const f = fixture();
    const source = document();
    const hook = renderHook(({ autosave }) => useCharacterAuthoringAuthority(source, "fp:a", {
      repository: f.repository, autosave,
    }), { initialProps: { autosave: true } });
    await flush();
    expect(hook.result.current.hydrated).toBe(true);
    hook.rerender({ autosave: false });
    hook.rerender({ autosave: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(f.rows.has(source.documentId)).toBe(true);
    expect(hook.result.current.persistenceStatus).toBe("saved");
  });

  it("같은 revision을 가진 다른 캐릭터도 각각 자동저장한다", async () => {
    const f = fixture();
    const first = document();
    const second = document("character:persistence-b");
    const hook = renderHook(({ source }) => useCharacterAuthoringAuthority(source, "fp:a", {
      repository: f.repository,
    }), { initialProps: { source: first } });
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(f.rows.has(first.documentId)).toBe(true);
    hook.rerender({ source: second });
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(f.rows.has(second.documentId)).toBe(true);
  });

  it("복원 전 저장 요청으로 기존 데이터를 덮어쓰지 않는다", async () => {
    const f = fixture();
    const load = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(f.repository, "load").mockReturnValueOnce(load.promise);
    const save = vi.spyOn(f.repository, "save");
    const hook = renderHook(() => useCharacterAuthoringAuthority(document(), "fp:a", {
      repository: f.repository, autosave: false,
    }));
    let requested: Promise<boolean> = Promise.resolve(true);
    act(() => { requested = hook.result.current.saveNow(); });
    expect(save).not.toHaveBeenCalled();
    await act(async () => { load.resolve(null); await requested; });
    expect(await requested).toBe(false);
  });

  it("이전 캐릭터의 늦은 저장 완료가 새 캐릭터의 복원 상태를 바꾸지 않는다", async () => {
    const f = fixture();
    const first = document();
    const second = document("character:persistence-b");
    const hook = renderHook(({ source }) => useCharacterAuthoringAuthority(source, "fp:a", {
      repository: f.repository, autosave: false,
    }), { initialProps: { source: first } });
    await flush();
    const save = deferred<CharacterDocumentV3SaveReceipt>();
    const load = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(f.repository, "save").mockReturnValueOnce(save.promise);
    let pending: Promise<boolean> = Promise.resolve(true);
    act(() => { pending = hook.result.current.saveNow(); });
    vi.spyOn(f.repository, "load").mockReturnValueOnce(load.promise);
    hook.rerender({ source: second });
    await act(async () => {
      save.resolve({ status: "saved", documentId: first.documentId, revision: 2, byteLength: 100 });
      await pending;
    });
    expect(hook.result.current.hydrated).toBe(false);
    expect(hook.result.current.persistenceStatus).toBe("loading");
    expect(await pending).toBe(false);
    await act(async () => { load.resolve(null); });
  });

  it("복원 실패 후 기본 문서를 자동저장해 원본을 잃지 않으면서 세션 편집을 열어 둔다", async () => {
    const f = fixture();
    vi.spyOn(f.repository, "load").mockRejectedValueOnce(new Error("저장소 복원 실패"));
    const save = vi.spyOn(f.repository, "save");
    const hook = renderHook(() => useCharacterAuthoringAuthority(document(), "fp:a", {
      repository: f.repository,
    }));
    await flush();
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(hook.result.current.persistenceStatus).toBe("error");
    expect(hook.result.current.hydrated).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("프리셋 전환 중 저장소 복원이 지연되면 타임아웃 후 세션 편집으로 잠금을 해제하고 원본을 덮어쓰지 않는다", async () => {
    const f = fixture();
    const pendingLoad = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(f.repository, "load").mockReturnValueOnce(pendingLoad.promise);
    const save = vi.spyOn(f.repository, "save");
    const hook = renderHook(() => useCharacterAuthoringAuthority(document("character:seoyeon"), "fp:seoyeon", {
      repository: f.repository,
    }));
    expect(hook.result.current.hydrated).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    await flush();
    expect(hook.result.current.hydrated).toBe(true);
    expect(hook.result.current.persistenceStatus).toBe("ready");
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(save).not.toHaveBeenCalled();
  });

  it("연결된 컷은 늦게 읽은 캐릭터 원본을 복원한 뒤 편집 내용을 같은 원본에 저장한다", async () => {
    const { repository } = fixture();
    const source = document();
    const stored = { ...source, revision: 5, look: { ...source.look, colors: { ...source.look.colors, skin: "#efbca4" } } };
    await repository.save(stored);
    const pendingLoad = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(repository, "load").mockReturnValueOnce(pendingLoad.promise);
    const hook = renderHook(() => useCharacterAuthoringAuthority(source, "fp:cut", {
      repository, autosave: false, synchronizeProjection: false, placementScene: { characterDocumentId: source.documentId },
    }));

    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    expect(hook.result.current.hydrated).toBe(false);
    await act(async () => { expect(await hook.result.current.saveNow()).toBe(false); });
    await act(async () => { pendingLoad.resolve(stored); });
    expect(hook.result.current.hydrated).toBe(true);
    expect(hook.result.current.snapshot.document.look.colors.skin).toBe("#efbca4");
    act(() => {
      const current = hook.result.current.snapshot.document;
      hook.result.current.dispatch({
        commandId: "test/linked-iris", label: "연결된 캐릭터 눈 색 변경", source: "user",
        expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "set-color", target: "iris", color: "#2255dd" }],
      });
    });
    await act(async () => { expect(await hook.result.current.saveNow()).toBe(true); });
    expect((await repository.load(stored.documentId))?.look.colors).toMatchObject({ skin: "#efbca4", iris: "#2255dd" });
  });

  it("다른 스튜디오 탭이 OPFS SQLite 잠금을 보유 중일 때 저장소를 덮어쓰지 않고 세션 메모리 편집을 활성화한다", async () => {
    const f = fixture();
    vi.spyOn(f.repository, "load").mockRejectedValueOnce(
      new Error("studio local sqlite unavailable: DedicatedWorker ownership lock failed: Studio OPFS SQLite is already owned by another page"),
    );
    const save = vi.spyOn(f.repository, "save");
    const hook = renderHook(() => useCharacterAuthoringAuthority(document(), "fp:a", {
      repository: f.repository,
    }));
    await flush();
    await flush();
    expect(hook.result.current.hydrated).toBe(true);
    expect(hook.result.current.persistenceStatus).toBe("ready");
    expect(hook.result.current.persistenceError).toBe(
      "다른 Studio 탭이 로컬 저장소를 사용 중이라 이 탭 변경은 세션에만 유지돼요.",
    );
    expect(hook.result.current.persistenceError).not.toMatch(/DedicatedWorker|OPFS|SQLite/iu);
    act(() => {
      const current = hook.result.current.snapshot.document;
      const receipt = hook.result.current.dispatch({
        commandId: "test/session-only-iris",
        label: "세션 눈 색 변경",
        source: "user",
        expectedDocumentId: current.documentId,
        expectedRevision: current.revision,
        operations: [{ kind: "set-color", target: "iris", color: "#2255dd" }],
      });
      expect(receipt.status).toBe("applied");
    });
    expect(hook.result.current.snapshot.document.look.colors.iris).toBe("#2255dd");
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(save).not.toHaveBeenCalled();
  });

  it.each(["없음", "확정", "미리보기"])("늦게 읽은 원본을 복원할 때 세션의 편집을 보존한다 (편집 %s)", async (edit) => {
    const f = fixture();
    const source = document();
    const stored = { ...source, look: { ...source.look, colors: { ...source.look.colors, iris: "#226644" } } };
    await f.repository.save(stored);
    const pending = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(f.repository, "load").mockReturnValueOnce(pending.promise);
    const hook = renderHook(() => useCharacterAuthoringAuthority(source, "fp:a", {
      repository: f.repository, autosave: false, synchronizeProjection: false,
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(2600); });
    expect(hook.result.current.hydrated).toBe(true);
    if (edit !== "없음") {
      const current = hook.result.current.snapshot.document;
      const apply = edit === "확정" ? hook.result.current.dispatch : hook.result.current.beginPreview;
      act(() => { apply({
        commandId: "test/iris", label: "세션 눈 색 변경", source: "user",
        expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "set-color", target: "iris", color: "#882233" }],
      }); });
    }
    await act(async () => { pending.resolve(stored); });
    const { document: committed, previewDocument } = hook.result.current.snapshot;
    expect((previewDocument ?? committed).look.colors.iris).toBe(edit === "없음" ? "#226644" : "#882233");
    expect(Boolean(previewDocument)).toBe(edit === "미리보기");
    await act(async () => { expect(await hook.result.current.saveNow()).toBe(edit === "없음"); });
    expect((await f.repository.load(source.documentId))?.look.colors.iris).toBe("#226644");
  });

  it("과거 백업 복원은 새 revision으로 확정하고 실행 취소할 수 있다", async () => {
    const f = fixture();
    const source = document("character:persistence-a", 10);
    const hook = renderHook(() => useCharacterAuthoringAuthority(source, "fp:a", {
      repository: f.repository, autosave: false,
    }));
    await flush();
    act(() => {
      const current = hook.result.current.snapshot.document;
      hook.result.current.dispatch({
        commandId: "test/iris", label: "눈 색 변경", source: "user",
        expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "set-color", target: "iris", color: "#3366ff" }],
      });
    });
    await act(async () => { await hook.result.current.saveNow(); });
    const beforeRevision = hook.result.current.snapshot.document.revision;
    let restored = false;
    await act(async () => {
      restored = await hook.result.current.importJson(serializeCharacterDocumentV3(document()));
    });
    expect(restored).toBe(true);
    expect(hook.result.current.snapshot.document.revision).toBeGreaterThan(beforeRevision);
    expect(hook.result.current.snapshot.document.look.colors.iris).toBeNull();
    act(() => { hook.result.current.undo(); });
    expect(hook.result.current.snapshot.document.look.colors.iris).toBe("#3366ff");
  });

  it("미리보기 동안 보류한 호환 상태는 취소 후 다시 동기화한다", async () => {
    const f = fixture();
    const source = document();
    const hook = renderHook(({ fingerprint }) => useCharacterAuthoringAuthority(fingerprint === "fp:b"
      ? { ...source, look: { ...source.look, colors: { ...source.look.colors, skin: "#123456" } } }
      : source, fingerprint, {
      repository: f.repository, autosave: false,
    }), { initialProps: { fingerprint: "fp:a" } });
    await flush();
    act(() => {
      const current = hook.result.current.snapshot.document;
      hook.result.current.beginPreview({
        commandId: "test/preview", label: "눈 색 미리보기", source: "user",
        expectedDocumentId: current.documentId, expectedRevision: current.revision,
        operations: [{ kind: "set-color", target: "iris", color: "#3366ff" }],
      });
    });
    hook.rerender({ fingerprint: "fp:b" });
    act(() => { hook.result.current.cancelPreview(); });
    await flush();
    expect(hook.result.current.snapshot.document.sourceReceipts).toContainEqual(
      expect.objectContaining({ kind: "compatibility-projection", sourceFingerprint: "fp:b" }),
    );
    expect(hook.result.current.snapshot.document.look.colors.skin).toBe("#123456");
  });

  it("복원한 색과 포즈를 오래된 projection으로 덮어쓰지 않고 실제 변경 필드만 받는다", async () => {
    const f = fixture();
    const source = document();
    const stored = { ...source, revision: 9,
      look: { ...source.look, colors: { ...source.look.colors, iris: "#3366ff" } },
      pose: { ...source.pose, bones: { head: [0, 0.2, 0, Math.sqrt(0.96)] as const } },
    };
    await f.repository.save(stored);
    const hook = renderHook(({ projection, fingerprint }) => useCharacterAuthoringAuthority(projection, fingerprint, {
      repository: f.repository, autosave: false,
    }), { initialProps: { projection: source, fingerprint: "fp:a" } });
    await flush();
    expect(hook.result.current.snapshot.document.look.colors.iris).toBe("#3366ff");
    expect(hook.result.current.snapshot.document.pose.bones).toEqual(stored.pose.bones);
    expect(hook.result.current.snapshot.canUndo).toBe(false);
    hook.rerender({ projection: { ...source, look: { ...source.look, colors: { ...source.look.colors, skin: "#123456" } } }, fingerprint: "fp:b" });
    await flush();
    expect(hook.result.current.snapshot.document.look.colors).toMatchObject({ iris: "#3366ff", skin: "#123456" });
    expect(hook.result.current.snapshot.document.pose.bones).toEqual(stored.pose.bones);
    act(() => { hook.result.current.undo(); });
    expect(hook.result.current.snapshot.document.look.colors.skin).toBeNull();
    expect(hook.result.current.snapshot.document.look.colors.iris).toBe("#3366ff");
  });

  it("런타임 복원의 중간 projection은 저장하거나 undo에 넣지 않는다", async () => {
    const f = fixture();
    const source = document();
    const hook = renderHook(({ projection, fingerprint }) => useCharacterAuthoringAuthority(projection, fingerprint, {
      repository: f.repository, autosave: false,
    }), { initialProps: { projection: source, fingerprint: "fp:a" } });
    await flush();
    const before = hook.result.current.snapshot.document;
    act(() => { hook.result.current.setRuntimeSyncPending("host", true); });
    hook.rerender({ projection: { ...source, look: { ...source.look, colors: { ...source.look.colors, skin: "#123456" } } }, fingerprint: "fp:b" });
    await flush();
    expect(hook.result.current.snapshot.document).toBe(before);
    act(() => { hook.result.current.setRuntimeSyncPending("host", false); });
    hook.rerender({ projection: { ...source, look: { ...source.look, colors: { ...source.look.colors, skin: "#123456" } } }, fingerprint: "fp:b" });
    expect(hook.result.current.snapshot.document).toBe(before);
    expect(hook.result.current.snapshot.canUndo).toBe(false);
  });
});

function editIris(authoring: ReturnType<typeof useCharacterAuthoringAuthority>, color = "#882233") {
  const current = authoring.snapshot.document;
  act(() => {
    const result = authoring.dispatch({
      commandId: "test/iris-" + current.revision, label: "눈 색 변경", source: "user",
      expectedDocumentId: current.documentId, expectedRevision: current.revision,
      operations: [{ kind: "set-color", target: "iris", color }],
    });
    expect(result.status).toBe("applied");
  });
}

describe("현재 편집을 잃지 않는 캐릭터 저장", () => {
  it("수동으로 저장하는 동안 예약된 자동저장이 도착해도 컷 적용 요청까지 한 결과를 받는다", async () => {
    const { repository } = fixture();
    const base = document();
    await repository.save(base);
    const wait = deferred<void>();
    const write = repository.save.bind(repository);
    const saving = vi.spyOn(repository, "save").mockImplementation(async (...args) => {
      await wait.promise;
      return write(...args);
    });
    const hook = renderHook(() => useCharacterAuthoringAuthority(base, "fp:edit", { repository }));
    await flush();
    editIris(hook.result.current);
    let placed = Promise.resolve(false);
    act(() => { placed = hook.result.current.saveNow(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(saving).toHaveBeenCalledOnce();
    await act(async () => {
      wait.resolve();
      expect(await placed).toBe(true);
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(saving).toHaveBeenCalledOnce();
    expect(hook.result.current.persistenceStatus).toBe("saved");
    expect((await repository.load(base.documentId))?.look.colors.iris).toBe("#882233");
  });

  it("실패한 자동저장을 반복하지 않고 명시적 재시도에서 가장 최근 편집만 확정한다", async () => {
    const { repository } = fixture();
    const saved = vi.spyOn(repository, "save").mockRejectedValueOnce(new Error("저장소 응답 없음"));
    const reopen = vi.spyOn(repository, "retryStorage").mockResolvedValue(true);
    const base = document();
    const hook = renderHook(() => useCharacterAuthoringAuthority(base, "fp:edit", { repository }));
    await flush();
    await act(async () => { await vi.advanceTimersByTimeAsync(160); });
    expect(hook.result.current.persistenceStatus).toBe("error");
    expect(hook.result.current.restoreRequired).toBe(false);
    editIris(hook.result.current);
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(saved).toHaveBeenCalledOnce();
    expect(reopen).not.toHaveBeenCalled();
    await act(async () => { expect(await hook.result.current.saveNow()).toBe(true); });
    expect(reopen).toHaveBeenCalledOnce();
    expect(saved).toHaveBeenCalledTimes(2);
    expect((await repository.load(base.documentId))?.look.colors.iris).toBe("#882233");
  });

  it("임시 편집이 남아 있으면 원본 복원 재시도로 덮어쓰지 않는다", async () => {
    const { repository } = fixture();
    const read = vi.spyOn(repository, "load").mockRejectedValueOnce(new Error("원본 열기 실패"));
    const source = document();
    const hook = renderHook(() => useCharacterAuthoringAuthority(source, "fp:a", { repository }));
    await flush();
    expect(hook.result.current.restoreRequired).toBe(true);
    editIris(hook.result.current);
    act(() => hook.result.current.retryRestore());
    await flush();
    expect(read).toHaveBeenCalledOnce();
    expect(hook.result.current.snapshot.document.look.colors.iris).toBe("#882233");
    expect(hook.result.current.persistenceError).toContain("임시 편집");
  });

  it("두 컷이 충돌해도 편집 파일을 보관하고 확인한 원본만 다시 열 수 있다", async () => {
    const { repository } = fixture();
    const base = document();
    await repository.save(base);
    const open = () => renderHook(() => useCharacterAuthoringAuthority(base, "fp:edit", { repository, autosave: false }));
    const first = open();
    const other = open();
    await flush();
    editIris(first.result.current);
    editIris(other.result.current, "#557733");
    await act(async () => {
      expect(await first.result.current.saveNow()).toBe(true);
      expect(await other.result.current.saveNow()).toBe(false);
    });
    expect(other.result.current.openLatest).toBeTypeOf("function");
    expect(other.result.current.snapshot.document.look.colors.iris).toBe("#557733");
    expect((await repository.load(base.documentId))?.look.colors.iris).toBe("#882233");
    const download = vi.fn(() => true).mockReturnValueOnce(false);
    const ui = render(<CharacterSaveConflict authoring={other.result.current} download={download} />);
    fireEvent.click(ui.getByRole("button", { name: "내 편집 파일 받기" }));
    expect(download).toHaveBeenCalledWith(other.result.current.exportJson());
    expect(ui.getByText(/다운로드 설정을 확인/)).toBeTruthy();
    expect(ui.queryByText(/새 이름으로 저장/)).toBeNull();
    expect(ui.queryByRole("status")).toBeNull();
    fireEvent.click(ui.getByRole("button", { name: "내 편집 파일 받기" }));
    expect(ui.queryByText(/다운로드 설정을 확인/)).toBeNull();
    fireEvent.click(ui.getByRole("button", { name: "최신 원본 열기" }));
    fireEvent.click(ui.getByRole("button", { name: "계속 편집" }));
    const expected = other.result.current.snapshot.document;
    const pending = deferred<CharacterDocumentV3 | null>();
    vi.spyOn(repository, "load").mockReturnValueOnce(pending.promise);
    const openLatest = other.result.current.openLatest;
    if (!openLatest) throw new Error("충돌한 원본을 열 수 없어요.");
    let read = Promise.resolve(true);
    act(() => { read = openLatest(expected); });
    editIris(other.result.current, "#223344");
    await act(async () => {
      pending.resolve(first.result.current.snapshot.document);
      expect(await read).toBe(false);
    });
    expect(other.result.current.snapshot.document.look.colors.iris).toBe("#223344");
    ui.rerender(<CharacterSaveConflict authoring={other.result.current} download={download} />);
    fireEvent.click(ui.getByRole("button", { name: "최신 원본 열기" }));
    fireEvent.click(ui.getByRole("button", { name: "최신 원본으로 교체" }));
    await flush();
    expect(other.result.current.openLatest).toBeUndefined();
    expect(other.result.current.snapshot.document.look.colors.iris).toBe("#882233");
    editIris(other.result.current, "#badada");
    await act(async () => { expect(await other.result.current.saveNow()).toBe(true); });
    expect((await repository.load(base.documentId))?.look.colors.iris).toBe("#badada");
  });
});
