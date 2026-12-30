import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import { attachCharacterDrawing } from "../document/character-drawing-snapshot";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { applyStudioCharacterCutRefresh, planStudioCharacterCutRefresh, resolveStudioCharacterCutCapture } from "./studio-character-linked-cut-refresh";

import type { El } from "../../studio-element-model";
import type { PageState } from "../../project/page-state";
import type { StudioVrmPoserInsertResult } from "../../scene-3d/studio-3d-insert-contract";

const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQMAAACQp+OdAAAAA1BMVEX/AAAZ4gk3AAAADklEQVR4AWMYBaOAAgAAAkAAAZJBeAIAAAAASUVORK5CYII=";
const green = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABAAQMAAACQp+OdAAAAA1BMVEUA/wA0XsCoAAAADklEQVR4AWMYBaOAAgAAAkAAAZJBeAIAAAAASUVORK5CYII=";
const source = createStudioVrmSceneDocument({ source: "bundled", id: "hero", name: "인물" });
const character = { documentId: "character:a", revision: 4 };
type Cut = Extract<El, { type: "image" }>;
function cut(index: number, id = character.documentId) {
  return {
    type: "image" as const, id: `cut-${index}`, src: red, x: index, y: 2, width: 81, height: 83, rotation: 7,
    vrmScene: { ...source, characterDocumentId: id, pose: { ...source.pose, yOffset: index * 0.05 },
      camera: { ...source.camera, fovDegrees: 30 + index },
      render: { ...source.render, width: 64, height: 64 } },
  } satisfies Cut;
}
function page(elements: El[]): PageState {
  return { id: "page-a", elements, bg: "#ffffff", bgGrad: null, canvasH: 1280 };
}
function render(original: ReturnType<typeof cut>): StudioVrmPoserInsertResult {
  return { pngDataUrl: green, width: 64, height: 64, displayWidth: 64, displayHeight: 64,
    scene: { ...original.vrmScene, appearance: { ...original.vrmScene.appearance, customColors: { hair: "#234567" } } } };
}

describe("연결된 컷의 래스터 일괄 갱신", () => {
  it("새로 그린 펜선과 헤어를 구도와 함께 유지하고, 선을 모두 지운 뒤 다시 갱신하면 이전 그림도 지운다", () => {
    const layer = cut(2);
    const initial = page([layer]);
    const doc = fixtureDocument("hero");
    const updated = render(layer);
    const scene = attachCharacterDrawing(updated.scene, { ...doc, groom: addCharacterGroomGroup(doc.groom, "잔머리") },
      character.documentId, { outline: "#123456", originalHair: null }, ko => ko);
    const commit = vi.fn((_elements: El[], _patch?: undefined, _pageId?: string) => true);
    const refresh = (current: PageState, output: StudioVrmPoserInsertResult) => applyStudioCharacterCutRefresh(
      current, planStudioCharacterCutRefresh(current, character.documentId, character.revision),
      new Map([[layer.id, output]]), commit, character);
    expect(refresh(initial, { ...updated, scene }).updated).toBe(1);
    const [first] = commit.mock.calls[0];
    expect(first[0]).toEqual({ ...layer, src: green, vrmScene: scene });
    expect(refresh(page(first), { ...updated, pngDataUrl: red }).updated).toBe(0);
    expect(commit).toHaveBeenCalledTimes(1);
    const blank = attachCharacterDrawing(updated.scene, { ...doc, surfaceInk: { ...doc.surfaceInk, layers: [] } },
      character.documentId, { outline: null, originalHair: null }, ko => ko);
    expect(refresh(page(first), { ...updated, pngDataUrl: red, scene: blank }).updated).toBe(1);
    expect(commit.mock.calls[1][0][0]).toEqual({ ...layer, vrmScene: blank });
  });

  it("의상·신발을 입힌 컷은 머리 가닥·색·재질·홍채와 소품이 일치할 때만 원고에 반영한다", () => {
    const layer = cut(1);
    const doc = fixtureDocument("hero");
    const original = attachCharacterDrawing({
      ...layer.vrmScene, props: [{ id: "glasses" }],
      appearance: { ...layer.vrmScene.appearance, customColors: { body: "#f3bb9a", hair: "#643a31", tops: "#eef3ca" },
        avatarForge: { version: 4, face: { headWidth: 1.01 }, hair: { style: "long" } },
        wardrobe: { top: "shirt" }, costume: { collar: "white" } },
    }, doc, character.documentId, { outline: null, originalHair: null, tone: { shadePos: 0.45 } }, ko => ko);
    const drawing = original.characterDrawing;
    if (!drawing) throw new Error("검증할 원고가 없어요.");
    const before = page([{ ...layer, vrmScene: original }]);
    const plan = planStudioCharacterCutRefresh(before, character.documentId, character.revision, "outfit");
    const [target] = plan.targets;
    if (!target) throw new Error("의상을 적용할 컷이 없어요.");
    const appearance = { ...original.appearance, customColors: { ...original.appearance.customColors, tops: "#b56645", bottoms: "#584e60" },
      wardrobe: { top: "jacket", shoes: "loafers" }, costume: { collar: "ivory" } };
    const output = { ...render(layer), scene: { ...structuredClone(original), appearance } };
    const checked = resolveStudioCharacterCutCapture(target, output);
    expect(checked?.scene).toEqual(output.scene);
    expect(checked?.scene.characterDrawing).toBe(drawing);
    expect(checked?.scene.props).toBe(original.props);
    expect(checked?.scene.camera).toBe(original.camera);
    expect(checked?.scene.appearance.avatarForge).toBe(original.appearance.avatarForge);
    for (const wrong of [
      { props: null }, { characterDrawing: { ...drawing, groom: addCharacterGroomGroup(drawing.groom, "옆머리") } },
      { characterDrawing: { ...drawing, irisColor: "#cca588" } },
      { characterDrawing: { ...drawing, hairBase: "#2b230a" } },
      { characterDrawing: { ...drawing, ink: [] } },
      { appearance: { ...appearance, customColors: { ...appearance.customColors, hair: "#c58876" } } },
      { appearance: { ...appearance, avatarForge: { version: 4, face: { headWidth: 1.01 }, hair: { style: "bob" } } } },
    ]) expect(resolveStudioCharacterCutCapture(target, { ...output, scene: { ...output.scene, ...wrong } })).toBeNull();
  });

  it("머리 모양·색·가닥만 바뀐 결과를 받되 옷·장식·눈·표정·펜선·카메라가 달라진 픽셀은 거절한다", () => {
    const layer = cut(1);
    const doc = fixtureDocument("hero");
    const scene = attachCharacterDrawing({
      ...layer.vrmScene, props: [{ id: "glasses" }],
      appearance: { ...layer.vrmScene.appearance, customColors: { body: "#fedcab", hair: "#442211" },
        avatarForge: { version: 4, face: { headWidth: 1.01 }, hair: { style: "long" } },
        wardrobe: { top: "shirt" }, costume: { collar: "white" } },
    }, doc, character.documentId, { outline: null, originalHair: null, tone: { shadePos: 0.45 } }, ko => ko);
    const drawing = scene.characterDrawing!;
    const before = page([{ ...layer, vrmScene: scene }]);
    const plan = planStudioCharacterCutRefresh(before, character.documentId, character.revision, "hair");
    const target = plan.targets[0]!;
    const appearance = { ...scene.appearance, customColors: { body: "#fedcab", hair: "#bb7733" },
      avatarForge: { version: 4, face: { headWidth: 1.01 }, hair: { style: "bob" } } };
    const characterDrawing = { ...drawing, hairBase: "#bb7733", groom: addCharacterGroomGroup(drawing.groom, "옆머리") };
    const output = { ...render(layer), scene: { ...scene, appearance, characterDrawing } };
    const checked = resolveStudioCharacterCutCapture(target, output);
    expect(checked?.scene).toEqual(output.scene);
    expect(checked?.scene.characterDrawing?.ink).toBe(drawing.ink);
    expect(checked?.scene.pose).toBe(scene.pose);
    expect(checked?.scene.props).toBe(scene.props);
    const rounded = { ...appearance, avatarForge: { ...appearance.avatarForge, face: { headWidth: 1.01000001 } } };
    expect(resolveStudioCharacterCutCapture(target, { ...output, scene: { ...output.scene, appearance: rounded } })?.scene)
      .toEqual(output.scene);
    const wrong: Partial<typeof scene>[] = [
      { props: null }, { expressions: { happy: 0.2 } }, { camera: { ...scene.camera, fovDegrees: 55 } },
      { pose: { ...scene.pose, yOffset: 0.4 } }, { appearance: { ...appearance, wardrobe: null } },
      { appearance: { ...appearance, costume: null } }, { appearance: { ...appearance, customColors: { body: "#111111" } } },
      { appearance: { ...appearance, avatarForge: { ...appearance.avatarForge, face: { headWidth: 1.1 } } } },
      { characterDrawing: { ...characterDrawing, irisColor: "#882200" } },
      { characterDrawing: { ...characterDrawing, ink: [] } },
      { characterDrawing: { ...characterDrawing, tone: { shadePos: 0.3 } } },
    ];
    for (const changed of wrong) {
      expect(resolveStudioCharacterCutCapture(target, { ...output, scene: { ...output.scene, ...changed } })).toBeNull();
    }
    const commit = vi.fn(() => true);
    expect(applyStudioCharacterCutRefresh(before, plan, new Map([[layer.id, output]]), commit, character))
      .toEqual({ updated: 1, skipped: 0 });
    expect(commit).toHaveBeenCalledExactlyOnceWith([{ ...layer, src: green, vrmScene: output.scene }], undefined, before.id);
  });

  it("같은 모델을 쓰는 두 캐릭터의 8개 컷에서 대상만 한 번에 갱신하고 구도와 편집을 보존한다", () => {
    const cuts = Array.from({ length: 8 }, (_, i) => cut(i, i % 2 ? "character:b" : character.documentId));
    const before = page(cuts);
    const plan = planStudioCharacterCutRefresh(before, character.documentId, character.revision);
    expect(plan.targets.map(item => item.elementId)).toEqual(["cut-0", "cut-2", "cut-4", "cut-6"]);
    const changed = page(cuts.map((c, i) => i === 2 ? { ...c, x: 450 } : c));
    const results = new Map(cuts.map(c => [c.id, render(c)]));
    const commit = vi.fn((_elements: El[], _patch?: undefined, _pageId?: string) => true);
    expect(applyStudioCharacterCutRefresh(changed, plan, results, commit, character)).toEqual({ updated: 3, skipped: 1 });
    expect(commit).toHaveBeenCalledTimes(1);
    const [updated, , pageId] = commit.mock.calls[0]!;
    expect(pageId).toBe(changed.id);
    updated.forEach((e, i) => {
      const c = cuts[i]!;
      if (i % 2 || i === 2) {
        expect(e).toBe(changed.elements[i]);
      } else {
        expect(e).toEqual({ ...c, src: green, vrmScene: { ...c.vrmScene, appearance: render(c).scene.appearance } });
      }
    });
    expect(before.elements.every(e => e.type === "image" && e.src === red)).toBe(true);
  });

  it("잠긴 그룹·보호 원본·중복 ID를 제외하고 캡처 중 바뀐 포즈나 다른 컷의 결과를 폐기한다", () => {
    const [a, b, c, d, e, f] = [cut(0), cut(1), cut(2), cut(3), cut(4), cut(5)] as const;
    const initial = page([a, b, { ...c, groupId: "locked" }, { ...d, src: "studio-opfs-cas:sealed" }, e, e, f,
      { ...cut(6), bg3dLtBundleId: "sealed-inline-pass" }]);
    initial.groups = [{ id: "locked", name: "확정 컷", locked: true }];
    const plan = planStudioCharacterCutRefresh(initial, character.documentId, character.revision);
    expect(plan.targets.map(item => item.elementId)).toEqual([a.id, b.id, f.id]);
    expect(plan.skipped).toBe(5);
    const latest = { ...initial, elements: initial.elements.map(item => item.id === a.id
      ? { ...a, vrmScene: { ...a.vrmScene, expressions: { happy: 0.6 } } }
      : item.id === f.id ? { ...f, locked: true } : item) };
    const results = new Map([[a.id, render(a)], [b.id, render(a)], [f.id, render(f)]]);
    const commit = vi.fn(() => true);
    expect(applyStudioCharacterCutRefresh(latest, plan, results, commit, character)).toEqual({ updated: 0, skipped: 8 });
    expect(commit).not.toHaveBeenCalled();
  });

  it("페이지·캐릭터 revision·PNG 크기가 달라지거나 승인된 커밋이 실패하면 갱신으로 세지 않는다", () => {
    const a = cut(0);
    const active = page([a]);
    const plan = planStudioCharacterCutRefresh(active, character.documentId, character.revision);
    const result = render(a);
    const results = new Map([[a.id, result]]);
    const commit = vi.fn(() => false);
    expect(applyStudioCharacterCutRefresh({ ...active, id: "another" }, plan, results, commit, character).updated).toBe(0);
    expect(applyStudioCharacterCutRefresh(active, plan, results, commit, { ...character, revision: 5 }).updated).toBe(0);
    expect(applyStudioCharacterCutRefresh(active, plan, results, commit, { ...character, documentId: "character:b" }).updated).toBe(0);
    expect(applyStudioCharacterCutRefresh(active, plan, new Map([[a.id, { ...result, width: 32 }]]), commit, character).updated).toBe(0);
    expect(commit).not.toHaveBeenCalled();
    expect(applyStudioCharacterCutRefresh(active, plan, results, commit, character)).toEqual({ updated: 0, skipped: 1 });
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
