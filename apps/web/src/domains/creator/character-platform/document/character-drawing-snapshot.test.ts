import { STUDIO_VRM_DRAWING_MAX_BYTES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { isWorkVrmCutActorScene } from "@toonstudio/contracts/studio-work-vrm-cut-scene-shape";
import { describe, expect, it, vi } from "vitest";

import {
  createDefaultStudioVrmSceneDocument, parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument,
} from "../../contracts/studio-vrm-scene-document";
import { addCharacterGroomGroup, addCharacterGroomGuide } from "../groom/character-groom-edit";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { attachCharacterDrawing, readCharacterDrawing } from "./character-drawing-snapshot";
import { createCharacterPlacementSession } from "./character-placement-session";

import type { CharacterDocumentV3 } from "./character-document-document";

const author = fixtureDocument("hero");
const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "hero", name: "주연" } };
const options = { outline: "#174273", originalHair: { baseColor: "#102030", rimColor: "#102131" } };
const ko = (value: string) => value;
const draw = (document: CharacterDocumentV3) => attachCharacterDrawing(scene, document, "character:artist", options, ko);
const doc = {
  ...author, groom: addCharacterGroomGroup(author.groom, "앞머리"),
  look: { ...author.look, materialOverrides: [{ materialId: "material:hair", outlineWidth: 0.2 }] },
};

describe("원고가 소유하는 헤어와 3D 펜선", () => {
  it("저장·복제·재열기와 팀 원고 전달에서 가이드·가닥 색·개별 스킨 가중치까지 유지한다", () => {
    const linked = draw(doc);
    const raw = serializeStudioVrmSceneDocument(structuredClone(linked));
    if (!raw) throw new Error("그림이 있는 원고를 직렬화할 수 없어요.");
    const restored = parseStudioVrmSceneDocument(raw);
    expect(restored).toEqual(linked);
    expect(isWorkVrmCutActorScene(restored)).toBe(true);
    const drawing = restored?.characterDrawing;
    if (!drawing) throw new Error("컷에 그림이 없습니다.");
    expect(drawing).toMatchObject({ ...options, materials: doc.look.materialOverrides, hairBase: doc.look.colors.hairBase });
    expect(drawing.groom).not.toBe(doc.groom);
    expect(Object.isFrozen(drawing.ink[0].strokes[0].anchors[0])).toBe(true);
    expect(drawing.ink[0].strokes[0].anchors[0]).toHaveLength(21);
    expect(readCharacterDrawing(drawing)).toEqual({ groom: doc.groom, surfaceInk: doc.surfaceInk });
    const cleared = { ...author, surfaceInk: { ...author.surfaceInk, layers: [] } };
    const blank = attachCharacterDrawing(linked, cleared, "character:artist", options, ko);
    expect(blank.characterDrawing).toMatchObject({
      groom: { groups: [] }, ink: [], materials: [], outline: null, hairBase: null, originalHair: null,
    });
    expect(isWorkVrmCutActorScene(blank)).toBe(true);
    expect(serializeStudioVrmSceneDocument({ ...blank, characterDrawing: { ...blank.characterDrawing, outline: "#ffffff" } })).toBeNull();
  });

  it("비운 컷은 나중에 같은 원본에 펜선과 앞머리를 추가해도 비어 있고 연기를 바꿔도 새 그림을 덮지 않는다", async () => {
    const cleared = { ...author, surfaceInk: { ...author.surfaceInk, layers: [] } };
    const source = attachCharacterDrawing(draw(doc), cleared, author.documentId, options, ko);
    const serialized = serializeStudioVrmSceneDocument(source);
    if (!serialized) throw new Error("빈 컷을 저장하지 못했습니다.");
    const drawing = parseStudioVrmSceneDocument(serialized)?.characterDrawing;
    if (!drawing) throw new Error("빈 컷의 스냅샷이 없습니다.");
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const opened = createCharacterPlacementSession(doc, cleared, { save }, true, drawing);
    expect(opened.document.surfaceInk).toEqual(cleared.surfaceInk);
    expect(opened.document.groom).toEqual(cleared.groom);
    expect(createCharacterPlacementSession(doc, cleared, { save }, true).document.surfaceInk).toEqual(doc.surfaceInk);
    await opened.save({ ...opened.document, expression: { ...cleared.expression, weights: { sad: 1 } } });
    expect(save).not.toHaveBeenCalled();
  });

  it("개별 보관함에서 모델 키가 바뀌어도 첨부 파일의 식별자는 같은 해시로 유지한다", () => {
    const hash = "sha256:" + "a".repeat(64);
    const model = { source: "attachment" as const, name: "별", byteSize: 123, mime: "model/vrm" as const, hash };
    const linked = attachCharacterDrawing({ ...scene, model }, doc, undefined, options, ko);
    const drawing = linked.characterDrawing;
    if (!drawing) throw new Error("첨부형 캐릭터의 펜선이 없습니다.");
    expect(drawing.modelKey).toBe(hash);
    expect(JSON.stringify(drawing)).not.toContain("hero:");
    expect(isWorkVrmCutActorScene(linked)).toBe(true);
    expect(readCharacterDrawing(drawing, "hero")).toEqual({ groom: doc.groom, surfaceInk: doc.surfaceInk });
    const rebound = readCharacterDrawing(drawing, "local-b");
    expect(rebound.surfaceInk.layers[0].strokes[0].anchors[0].topologyRevision).toMatch(/^local-b:/);
    expect(rebound.groom.topologyRevision).toMatch(/^topology:local-b:/);
  });

  it("다른 모델·중복 ID·외부 참조·악성 숫자·순환 참조는 선을 빼고 저장하지 않고 컷 전체를 거절한다", () => {
    const linked = draw(doc);
    const drawing = linked.characterDrawing;
    if (!drawing) throw new Error("펜선이 없습니다.");
    const layer = drawing.ink[0];
    for (const changed of [
      { ...drawing, modelKey: "other" },
      { ...drawing, ink: [layer, layer] },
      { ...drawing, originalHair: { ...options.originalHair, url: "https://example.test/hair" } },
      { ...drawing, ink: [{ ...layer, strokes: [{ ...layer.strokes[0], anchors: [[1, 2], [3, 4]] }] }] },
      { ...drawing, materials: [{ materialId: "material:skin", opacity: 0 }] },
      { ...drawing, materials: [{ materialId: "material:hair", opacity: Number.NaN }] },
    ]) {
      const invalid = { ...linked, characterDrawing: changed };
      expect(serializeStudioVrmSceneDocument(invalid)).toBeNull();
      expect(isWorkVrmCutActorScene(invalid)).toBe(false);
    }
    const cyclic = structuredClone(drawing);
    Reflect.set(cyclic.ink[0], "strokes", [cyclic]);
    expect(serializeStudioVrmSceneDocument({ ...linked, characterDrawing: cyclic })).toBeNull();
    expect(serializeStudioVrmSceneDocument({ ...scene, characterDrawing: drawing })).toBeNull();
  });

  it("정밀 좌표를 반올림하지 않고 가닥 10개와 5획을 저장하고, 실제 바이트 한도를 넘으면 안내한다", () => {
    let groom = doc.groom;
    for (let i = 0; i < 9; i++) groom = addCharacterGroomGuide(groom, groom.groups[0].groupId);
    const layer = doc.surfaceInk.layers[0];
    const stroke = layer.strokes[0];
    const make = (count: number): CharacterDocumentV3 => ({
      ...doc, groom, surfaceInk: { ...doc.surfaceInk, layers: [{
        ...layer, strokes: Array.from({ length: 5 }, (_, i) => ({
          ...stroke, strokeId: "pen:" + i, anchors: Array.from({ length: count }, (_, j) => ({
            ...stroke.anchors[0], triangleIndex: j,
            barycentric: [0.23061293638710156, 0.060906167096147025, 0.7084808965167514] as const,
            localNormal: [-0.04092175354254784, 0.2162174718390112, 0.975487698280689] as const,
            skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const,
          })),
        })),
      }] },
    });
    const source = make(64);
    const drawing = draw(source).characterDrawing;
    if (!drawing) throw new Error("펜선이 없습니다.");
    expect(drawing.ink[0].strokes[0].anchors[0]).toHaveLength(10);
    expect(new TextEncoder().encode(JSON.stringify(drawing)).length).toBeLessThan(STUDIO_VRM_DRAWING_MAX_BYTES / 2);
    expect(readCharacterDrawing(drawing).surfaceInk).toEqual(source.surfaceInk);
    expect(() => draw(make(500))).toThrow(/가이드.*줄인 뒤/);
  });

  it("지난 컷에서 수정한 획과 가닥을 저장해도 최신 원본의 다른 획과 가닥은 사라지지 않는다", async () => {
    const group = doc.groom.groups[0], layer = doc.surfaceInk.layers[0];
    const recent = { ...layer.strokes[1], style: { ...layer.strokes[1].style, color: "#fedcba" } };
    const third = { ...layer.strokes[0], strokeId: "stroke:third" };
    const stored = {
      ...doc, groom: addCharacterGroomGuide(doc.groom, group.groupId),
      surfaceInk: { ...doc.surfaceInk, layers: [{ ...layer, strokes: [layer.strokes[0], recent, third] }] },
    };
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const opened = createCharacterPlacementSession(stored, author, { save }, true, draw(doc).characterDrawing);
    const updated = { ...layer.strokes[0], style: { ...layer.strokes[0].style, color: "#123456" } };
    const guide = { ...group.guides[0], points: group.guides[0].points.map(point => ({ ...point, twist: 0.6 })) };
    await opened.save({
      ...opened.document,
      groom: { ...doc.groom, groups: [{ ...group, guides: [guide] }] },
      surfaceInk: { ...doc.surfaceInk, layers: [{ ...layer, strokes: [updated, layer.strokes[1]] }] },
    });
    const result = save.mock.calls[0][0];
    expect(result.surfaceInk.layers[0].strokes).toEqual([updated, recent, third]);
    expect(result.groom.groups[0].guides).toEqual([guide, stored.groom.groups[0].guides[1]]);
    // 되돌린 뒤 다시 저장할 때도 해당 항목만 바꾼다.
    await opened.save(opened.document);
    expect(save.mock.calls[1][0].surfaceInk).toEqual(stored.surfaceInk);
    expect(save.mock.calls[1][0].groom).toEqual(stored.groom);
  });

  it("이전 컷과 원본에서 같은 획을 다르게 편집했다면 덮어쓰지 않는다", async () => {
    const recolor = (color: string) => ({
      ...doc, surfaceInk: { ...doc.surfaceInk, layers: doc.surfaceInk.layers.map(layer => ({
        ...layer, strokes: layer.strokes.map(stroke => ({ ...stroke, style: { ...stroke.style, color } })),
      })) },
    });
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const opened = createCharacterPlacementSession(recolor("#abcdef"), author, { save }, true, draw(doc).characterDrawing);
    await expect(opened.save(recolor("#123456"))).rejects.toThrow(/덮지 않았어요/u);
    await opened.save(opened.document);
    expect(save).not.toHaveBeenCalled();
  });

  it("과거 컷을 다시 열어 연기만 바꾸면 보관함의 최신 선을 덮지 않고, 선을 직접 바꾸면 저장한다", async () => {
    const stored = { ...author, surfaceInk: { ...author.surfaceInk, layers: [] } };
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const opened = createCharacterPlacementSession(stored, stored, { save }, true, draw(doc).characterDrawing);
    expect(opened.document.groom).toEqual(doc.groom);
    expect(opened.document.surfaceInk).toEqual(doc.surfaceInk);
    await opened.save({ ...opened.document, expression: { ...stored.expression, weights: { sad: 1 } } });
    expect(save).not.toHaveBeenCalled();
    const edited = { ...opened.document.surfaceInk, layers: opened.document.surfaceInk.layers.map(layer => ({ ...layer, opacity: 0.3 })) };
    await opened.save({ ...opened.document, surfaceInk: edited });
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ groom: stored.groom, surfaceInk: edited, look: stored.look }),
      { expectedStoredRevision: stored.revision });
  });
});
