import { STUDIO_VRM_DRAWING_MAX_BYTES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { isWorkVrmCutActorScene } from "@toonstudio/contracts/studio-work-vrm-cut-scene-shape";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_CHARACTER_EYE_HIGHLIGHT, editCharacterEyeHighlight } from "../../contracts/character-document/character-eye-highlight";
import {
  createDefaultStudioVrmSceneDocument, parseStudioVrmSceneDocument, serializeStudioVrmSceneDocument,
} from "../../contracts/studio-vrm-scene-document";
import { addCharacterGroomGroup, addCharacterGroomGuide } from "../groom/character-groom-edit";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { captureCharacterTone, DEFAULT_TOON_MATERIAL_SETTINGS } from "../sculpt-workspace/character-toon-material-uniforms";
import { attachCharacterDrawing, readCharacterDrawing } from "./character-drawing-snapshot";
import { createCharacterPlacementSession } from "./character-placement-session";

import type { CharacterDocumentV3 } from "./character-document-document";

const author = fixtureDocument("hero");
const scene = { ...createDefaultStudioVrmSceneDocument(), model: { source: "bundled" as const, id: "hero", name: "주연" } };
const options = { outline: "#174273", originalHair: { baseColor: "#102030", rimColor: "#102131" } };
const ko = (value: string) => value;
const draw = (document: CharacterDocumentV3) => attachCharacterDrawing(scene, document, "character:artist", options, ko);
function withIris(iris: string | null): CharacterDocumentV3 {
  return { ...author, look: { ...author.look, colors: { ...author.look.colors, iris } } };
}
const doc = {
  ...author, groom: addCharacterGroomGroup(author.groom, "앞머리"),
  look: { ...author.look, materialOverrides: [{ materialId: "material:hair", outlineWidth: 0.2 }] },
};

describe("원고가 소유하는 헤어와 3D 펜선", () => {
  it("펜선과 가이드가 없어도 원고와 팀 컷이 선택한 톤을 보존하고 기본값은 중복 기록하지 않는다", () => {
    const plain = { ...author, surfaceInk: { ...author.surfaceInk, layers: [] } };
    const custom = {
      outlineScale: 2.2, disableHairInline: false, outlinePressure: false, shadePos: 0,
      outlineColorHex: "#65430a", rimColorHex: "#e3a421", shadeColorHex: "#bf7755", rLightWidth: 1,
    };
    for (const patch of [{}, custom, { ...custom, shaderMode: "modeling" as const, outlineScale: 0 }]) {
      const tone = captureCharacterTone({ ...DEFAULT_TOON_MATERIAL_SETTINGS, ...patch });
      expect(tone).toEqual(patch);
      const linked = attachCharacterDrawing(scene, plain, "character:artist", { ...options, tone }, ko);
      const raw = serializeStudioVrmSceneDocument(linked);
      if (!raw) throw new Error("재질만 조절한 컷이 저장되지 않았어요.");
      const copy = parseStudioVrmSceneDocument(raw);
      expect(isWorkVrmCutActorScene(copy)).toBe(true);
      expect(copy?.characterDrawing).toMatchObject({ tone, outline: null, ink: [], groom: { groups: [] } });
      expect(linked.characterDrawing?.tone).not.toBe(tone);
      expect(Object.isFrozen(copy?.characterDrawing?.tone)).toBe(true);
    }
  });

  it("세 배역의 홍채색을 원고와 팀 컷에 따로 보존하고, 색을 지운 컷에는 이후의 원본 색이 섞이지 않는다", () => {
    const stored = withIris("#7d8ea1");
    for (const irisColor of ["#34596a", "#6a4a34", "#503628", null]) {
      const source = { ...withIris(irisColor), surfaceInk: { ...author.surfaceInk, layers: [] } };
      const linked = attachCharacterDrawing(draw(stored), source, author.documentId, options, ko);
      const raw = serializeStudioVrmSceneDocument(linked);
      if (!raw) throw new Error("홍채색을 담은 컷을 저장하지 못했어요.");
      const copy = parseStudioVrmSceneDocument(raw);
      expect(isWorkVrmCutActorScene(copy)).toBe(true);
      expect(copy?.characterDrawing).toMatchObject({ irisColor, ink: [], groom: { groups: [] } });
      expect(copy?.appearance.customColors).toEqual(scene.appearance.customColors);
      const opened = createCharacterPlacementSession(stored, author, { save: vi.fn() }, true, copy?.characterDrawing);
      expect(opened.document.look.colors.iris).toBe(irisColor);
      expect(draw(opened.document).characterDrawing?.irisColor).toBe(irisColor);
      expect(stored.look.colors.iris).toBe("#7d8ea1");
    }
    const drawing = draw(author).characterDrawing;
    if (!drawing) throw new Error("원고의 그림이 없습니다.");
    const { irisColor: _omitted, ...withoutIris } = drawing;
    expect(isWorkVrmCutActorScene({ ...draw(author), characterDrawing: withoutIris })).toBe(true);
    const existing = createCharacterPlacementSession(stored, author, { save: vi.fn() }, true, withoutIris);
    expect(existing.document.look.colors.iris).toBe("#7d8ea1");
  });

  it("연기만 바꾸면 보관함의 홍채색을 유지하고, 같은 눈을 다르게 편집하면 무단으로 덮지 않는다", async () => {
    const saved = withIris("#6a4a34");
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const past = createCharacterPlacementSession(saved, author, { save }, true, draw(withIris("#34596a")).characterDrawing);
    await past.save({ ...past.document, expression: { ...past.document.expression, weights: { happy: 1 } } });
    await expect(past.save(withIris("#503628"))).rejects.toThrow(/홍채색.*덮지 않았어요/u);
    expect(save).not.toHaveBeenCalled();
    const current = createCharacterPlacementSession(saved, author, { save }, true, draw(saved).characterDrawing);
    await current.save(withIris(null));
    await current.save(withIris("#503628"));
    expect(save.mock.calls.map(([document]) => document.look.colors.iris)).toEqual([null, "#503628"]);
  });

  it("눈 하이라이트만 있는 컷도 두 눈의 모양과 위치, 꺼 둔 상태를 원고·팀 컷에서 보존한다", () => {
    const eye = editCharacterEyeHighlight(DEFAULT_CHARACTER_EYE_HIGHLIGHT, {
      look: { mode: "light", mirror: true, hideModelHighlight: true },
      spot: { shape: "heart-glint", rotation: 34, size: 1.5, opacity: 0.6, offsetY: -0.2 },
    });
    for (const eyeHighlight of [DEFAULT_CHARACTER_EYE_HIGHLIGHT, eye, { ...eye, enabled: false }]) {
      const source = { ...author, look: { ...author.look, eyeHighlight }, surfaceInk: { ...author.surfaceInk, layers: [] } };
      const scene = draw(source);
      const raw = serializeStudioVrmSceneDocument(scene);
      if (!raw) throw new Error("눈 하이라이트가 있는 컷을 직렬화하지 못했어요.");
      const copy = parseStudioVrmSceneDocument(raw);
      expect(isWorkVrmCutActorScene(copy)).toBe(true);
      expect(copy?.characterDrawing).toMatchObject({ eyeHighlight, ink: [], groom: { groups: [] } });
      expect(scene.characterDrawing?.eyeHighlight?.right).not.toBe(scene.characterDrawing?.eyeHighlight?.left);
      const opened = createCharacterPlacementSession(author, author, { save: vi.fn() }, false, copy?.characterDrawing);
      expect(opened.document.look.eyeHighlight).toEqual(eyeHighlight);
    }
  });

  it("과거 컷에서 연기만 바꿔도 원본 눈빛을 지우지 않으며 서로 다르게 고친 눈빛은 덮지 않는다", async () => {
    const eye = DEFAULT_CHARACTER_EYE_HIGHLIGHT;
    const stored = { ...author, look: { ...author.look, eyeHighlight: eye } };
    const save = vi.fn(async (document: CharacterDocumentV3) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const past = createCharacterPlacementSession(stored, author, { save }, true, draw(author).characterDrawing);
    expect(past.document.look.eyeHighlight).toBeUndefined();
    await past.save({ ...past.document, expression: { ...past.document.expression, weights: { happy: 1 } } });
    const updated = { ...stored, look: { ...stored.look, eyeHighlight: { ...eye, mode: "world" as const } } };
    await expect(past.save(updated)).rejects.toThrow(/눈 하이라이트.*덮지 않았어요/u);
    expect(save).not.toHaveBeenCalled();
    const current = createCharacterPlacementSession(stored, author, { save }, true, draw(stored).characterDrawing);
    await current.save(updated);
    await current.save(current.document);
    expect(save.mock.calls.map(([document]) => document.look.eyeHighlight)).toEqual([updated.look.eyeHighlight, eye]);
  });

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
    const eyes = DEFAULT_CHARACTER_EYE_HIGHLIGHT;
    for (const changed of [
      ...[
        null, [], { outlineScale: 2.21 }, { outlineScale: -1 }, { shadePos: 1.01 }, { shadeWidth: "1" },
        { rLightPos: -1 }, { rLightWidth: Number.NaN }, { outlinePressure: 0 }, { disableHairInline: "true" },
        { shaderMode: "custom" }, { shadeColorHex: "#abc" }, { rimColorHex: "#123456FF" },
        { outlineColorHex: "https://example.test/palette" }, { texture: "external" },
      ].map(tone => ({ ...drawing, tone })),
      ...["#abc", "#123456ff", "blue", "https://example.test/eye", 123, { color: "#34596a" }]
        .map(irisColor => ({ ...drawing, irisColor })),
      ...[
        null, { ...eyes, mode: "custom" }, { ...eyes, enabled: 1 }, { ...eyes, linked: null },
        { ...eyes, hideModelHighlight: "true" }, { ...eyes, mirror: 1 }, { ...eyes, left: null },
        ...[{ shape: "custom" }, { flip: 1 }, { size: 3.01 }, { opacity: -0.1 },
          { offsetX: 1.1 }, { offsetY: Number.NaN }, { rotation: -181 }, { src: "https://example.test/eye" }]
          .map(patch => ({ ...eyes, right: { ...eyes.right, ...patch } })),
      ].map(eyeHighlight => ({ ...drawing, eyeHighlight })),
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
      { expectedStoredRevision: stored.revision, expectedStoredDocument: stored });
  });
});
