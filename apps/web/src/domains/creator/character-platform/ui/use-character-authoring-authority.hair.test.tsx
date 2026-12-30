/** @vitest-environment jsdom */
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";

import type { CharacterDocumentV3 } from "../document/character-document-document";

const documentId = "character:hero";
const slot = (entryId: string) => ({ entryId, entryVersion: "1", providerId: "toonstudio", catalogRevision: "catalog:1" });

function fixture() {
  const storage = new Map<string, string>();
  const repository = new CharacterDocumentV3Repository({
    storeFactory: async () => ({
      get: async key => storage.get(key) ?? null,
      set: async (key, value) => { storage.set(key, value); },
      delete: async key => { storage.delete(key); },
    }),
  });
  const base = fixtureDocument("hero");
  const cut: CharacterDocumentV3 = {
    ...base, documentId,
    recipe: { ...base.recipe, slots: { hair: slot("hair:long"), top: slot("top:tshirt") },
      accessories: [slot("accessory:glasses")] },
    look: { ...base.look, colors: { ...base.look.colors, iris: "#524633", top: "#efbb32" } },
  };
  const saved: CharacterDocumentV3 = {
    ...base, documentId, revision: 21,
    recipe: { ...base.recipe, slots: { hair: { ...slot("hair:bob"), overrides: { "hair.length": 0.7 } },
      top: slot("top:blazer") } },
    groom: addCharacterGroomGroup(base.groom, "앞머리"),
    look: { ...base.look, colors: { ...base.look.colors, hairBase: "#703518", hairTip: "#523512", iris: "#835011", top: "#229988" },
      materialOverrides: [{ materialId: "material:hair", outlineWidth: 0.5 }] },
    surfaceInk: { ...base.surfaceInk, layers: [] },
  };
  const original = createStudioVrmSceneDocument({ source: "bundled", id: "hero", name: "주인공" });
  const scene = attachCharacterDrawing({
    ...original, expressions: { happy: 0.62 },
    pose: { ...original.pose, yOffset: 0.12, bodyRotationY: 0.3, bones: { head: { rotation: [0.5, 0, 0] } } },
  }, cut, documentId, { outline: null, originalHair: null }, ko => ko);
  // 호스트 투영에는 컷에 따로 저장한 펜선과 눈 색이 아직 없다.
  const projection = { ...cut, surfaceInk: saved.surfaceInk, look: { ...cut.look, colors: { ...cut.look.colors, iris: null } } };
  return { cut, scene, saved, repository, projection };
}

afterEach(cleanup);

describe("연결 컷의 부위별 갱신", () => {
  it("옷만 입혔다가 머리로 범위를 바꾸면 같은 컷의 원래 옷을 복원하고 원본은 쓰지 않는다", async () => {
    const { repository, scene, saved, projection, cut } = fixture();
    await repository.save(saved);
    const save = vi.spyOn(repository, "save");
    const prepareOutfit = vi.fn((_: CharacterDocumentV3, source: CharacterDocumentV3) => source);
    const { result, rerender } = renderHook((outfit: boolean) => useCharacterAuthoringAuthority(
      projection, "cut", { repository, placementScene: scene,
        capturePart: outfit ? { part: "outfit", prepareOutfit } : { part: "hair" } },
    ), { initialProps: true });
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    const dressed = result.current.snapshot.document;
    expect(prepareOutfit).toHaveBeenCalledOnce();
    expect(dressed.recipe.slots).toEqual({ ...cut.recipe.slots, top: saved.recipe.slots.top });
    expect(dressed.recipe.accessories).toEqual(cut.recipe.accessories);
    expect(dressed.groom).toEqual(cut.groom);
    expect(dressed.look.colors).toMatchObject({ top: "#229988", iris: "#524633" });
    expect(dressed.surfaceInk).toEqual(cut.surfaceInk);
    expect(dressed.expression.weights).toEqual(scene.expressions);
    expect(await result.current.saveNow()).toBe(false);
    rerender(false);
    await waitFor(() => expect(result.current.snapshot.document.recipe.slots.hair).toEqual(saved.recipe.slots.hair));
    expect(result.current.snapshot.document.recipe.slots.top).toEqual(cut.recipe.slots.top);
    expect(prepareOutfit).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  it("현재 모델과 겹쳐 입은 옷을 대조할 수 없으면 원본 외형으로 대체하지 않는다", async () => {
    const { repository, scene, saved, projection } = fixture();
    await repository.save(saved);
    const { result } = renderHook(() => useCharacterAuthoringAuthority(
      projection, "cut", { repository, placementScene: scene,
        capturePart: { part: "outfit", prepareOutfit: () => { throw new Error("의상 구성이 달라요."); } } },
    ));
    await waitFor(() => expect(result.current.persistenceStatus).toBe("error"));
    expect(result.current.hydrated).toBe(false);
    expect(await result.current.saveNow()).toBe(false);
  });

  it("원본의 커트·색·가닥 재질만 입히고 컷의 옷·장식·펜선·홍채·연기를 보존하며 원본에 저장하지 않는다", async () => {
    const { repository, scene, saved, projection, cut } = fixture();
    await repository.save(saved);
    const save = vi.spyOn(repository, "save");
    const { result, rerender } = renderHook((fingerprint: string) => useCharacterAuthoringAuthority(
      projection, fingerprint, { repository, placementScene: scene, capturePart: { part: "hair" } },
    ), { initialProps: "cut" });
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    const actual = result.current.snapshot.document;
    expect(actual.revision).toBe(saved.revision);
    expect(actual.recipe.slots).toEqual({ ...cut.recipe.slots, hair: saved.recipe.slots.hair });
    expect(actual.recipe.accessories).toEqual(cut.recipe.accessories);
    expect(actual.groom).toEqual(saved.groom);
    expect(actual.look.materialOverrides).toEqual(saved.look.materialOverrides);
    expect(actual.look.colors).toMatchObject({ hairBase: "#703518", hairTip: "#523512", top: "#efbb32", iris: "#524633" });
    expect(actual.surfaceInk).toEqual(cut.surfaceInk);
    expect(actual.pose.root.position[1]).toBeCloseTo(0.12);
    expect(actual.pose.bones.head?.[0]).toBeCloseTo(Math.sin(0.25));
    expect(actual.expression.weights).toEqual(scene.expressions);
    rerender("hair-restored");
    expect(result.current.snapshot.document).toBe(actual);
    expect(await result.current.saveNow()).toBe(false);
    expect(await result.current.importJson(result.current.exportJson())).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it("같은 캐릭터라도 찍을 컷이 바뀌면 해당 컷의 표정과 자세를 다시 읽는다", async () => {
    const { repository, scene, saved, projection } = fixture();
    await repository.save(saved);
    const { result, rerender } = renderHook((placementScene: typeof scene) => useCharacterAuthoringAuthority(
      projection, "cut", { repository, placementScene, capturePart: { part: "hair" } },
    ), { initialProps: scene });
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    const first = result.current.authority;
    rerender({ ...scene, expressions: { angry: 0.8 }, pose: { ...scene.pose, yOffset: 0.37 } });
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    expect(result.current.authority).not.toBe(first);
    expect(result.current.snapshot.document.expression.weights).toEqual({ angry: 0.8 });
    expect(result.current.snapshot.document.pose.root.position[1]).toBeCloseTo(0.37);
  });

  it.each(["원본 누락", "다른 캐릭터", "다른 모델", "잠근 가닥"])("%s 상태에서는 기본값으로 대신 찍지 않는다", async reason => {
    const { repository, scene, saved, projection, cut } = fixture();
    if (reason !== "원본 누락") await repository.save(reason === "다른 모델"
      ? { ...fixtureDocument("other"), documentId } : saved);
    const groom = addCharacterGroomGroup(cut.groom, "고정한 머리");
    const placementScene = reason === "잠근 가닥"
      ? attachCharacterDrawing(scene, { ...cut, groom: { ...groom, groups: groom.groups.map(group => ({ ...group, locked: true })) } },
        documentId, { outline: null, originalHair: null }, ko => ko)
      : reason === "다른 캐릭터" ? { ...scene, characterDocumentId: "character:other" } : scene;
    const { result } = renderHook(() => useCharacterAuthoringAuthority(
      projection, "cut", { repository, placementScene, capturePart: { part: "hair" } },
    ));
    await waitFor(() => expect(result.current.persistenceStatus).toBe("error"));
    expect(result.current.hydrated).toBe(false);
    expect(result.current.persistenceError).toBeTruthy();
    expect(await result.current.saveNow()).toBe(false);
  });
});
