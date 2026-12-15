import { isNormalLightingCelSettings, isNormalLightingSettings, isStudioNormalLightingDocument } from "@toonstudio/contracts/studio-normal-lighting";
import { parseStudioWorkAssetDescriptor, parseStudioWorkAssetStructuredEditValue, serializeStudioWorkAssetDescriptorCanonical, studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { describe, expect, it } from "vitest";

import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { studioCrdtElementToSceneElement, studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { createNormalLightingCelPreset, createNormalLightingCelSettings } from "./studio-normal-cel-settings";
import { DEFAULT_NORMAL_LIGHTING, normalLightingRecipe } from "./studio-normal-lighting";
import { createNormalLightingHistory, updateNormalLightingHistory } from "./studio-normal-lighting-history";
import type { NormalLightingSettings, StudioNormalLightingDocument } from "@toonstudio/contracts/studio-normal-lighting";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2u5xkAAAAASUVORK5CYII=";
function document(settings: NormalLightingSettings): StudioNormalLightingDocument {
  return { kind: "studio-normal-lighting", version: 1, settings, sourceLayerId: "original", normalLayerId: "normal", outputLayerIds: [], output: "bake" };
}
function image(id: string) {
  return { id, type: "image" as const, src: PNG, x: 0, y: 0, width: 1, height: 1, rotation: 0 };
}
function descriptor(settings: NormalLightingSettings) {
  return { version: 1 as const, element: { id: "art", type: "image" as const, x: 0, y: 0, width: 1, height: 1, rotation: 0, normalLighting: document(settings) } };
}
function project(settings: NormalLightingSettings) {
  return { version: 2 as const, title: "셀 명암", pagesList: [{ id: "page", bg: "#fff", bgGrad: null, canvasH: 900,
    elements: [image("original"), image("normal"), { ...image("art"), normalLighting: document(settings) }] }] };
}

describe("셀 명암 설정과 저장·기록 계약", () => {
  it("옛 문서는 cel을 생성하지 않고 직렬화하며 꺼진 설정도 기존 조명 recipe를 바꾸지 않는다", () => {
    const old = document(DEFAULT_NORMAL_LIGHTING);
    const restored = parseStudioWorkAssetStructuredEditValue("normalLighting", old);
    expect(restored).toEqual(old); expect(restored).not.toBe(old);
    const parsed = parseStudioWorkAssetDescriptor(descriptor(DEFAULT_NORMAL_LIGHTING), { assetId: "art", elementType: "image" });
    expect(serializeStudioWorkAssetDescriptorCanonical(parsed)).not.toContain('"cel"');
    const raw = normalLightingRecipe(DEFAULT_NORMAL_LIGHTING, 1, 1, false);
    expect(normalLightingRecipe({ ...DEFAULT_NORMAL_LIGHTING, cel: createNormalLightingCelSettings() }, 1, 1, false)).toEqual(raw);
  });
  it("명시 셀 설정만 JSON·자산·자동복구에 값을 잃거나 공유하지 않고 보존한다", () => {
    const cel = { ...createNormalLightingCelSettings(true), gamma: 1.4, gain: 1.2, cleanup: 3 };
    const settings = { ...DEFAULT_NORMAL_LIGHTING, cel }, value = document(settings);
    expect(isStudioNormalLightingDocument(value)).toBe(true);
    const parsed = parseStudioWorkAssetStructuredEditValue("normalLighting", value);
    expect(parsed).toEqual(value);
    const asset = parseStudioWorkAssetDescriptor(descriptor(settings), { assetId: "art", elementType: "image" });
    expect(asset.element.normalLighting).toEqual(value);
    const source = project(settings), serialized = serializeStudioProjectFile(source);
    expect(parseStudioProjectFile(JSON.parse(serialized)).pagesList[0]?.elements).toEqual(source.pagesList[0]?.elements);
    expect(parseStudioAutosave(serializeStudioAutosave({ ...source, savedAt: "2026-12-09T00:00:00.000Z" }))?.pagesList[0]?.elements).toEqual(source.pagesList[0]?.elements);
    cel.gamma = 2;
    expect(parsed).toMatchObject({ settings: { cel: { gamma: 1.4 } } });
    expect(asset.element.normalLighting).toMatchObject({ settings: { cel: { gamma: 1.4 } } });
  });
  it.each([
    { enabled: "true" }, { shadowThreshold: -0.01 }, { shadowThreshold: 0.72 }, { highlightThreshold: 1.01 },
    { highlightThreshold: 0.1 }, { smoothness: 0.51 }, { cleanup: 1.5 }, { cleanup: 9 },
    { shadowColor: "#fff" }, { highlightColor: "red" }, { gamma: 0 }, { gamma: 4.01 },
    { gain: Number.NaN }, { gain: 4.01 }, { mix: -0.1 }, { mix: 1.01 }, { unexpected: true }, { pixels: [0, 0, 0, 255] },
  ])("손상되거나 확장된 셀 설정은 모든 공유 저장 경계에서 거절한다: %j", patch => {
    const cel = { ...createNormalLightingCelSettings(true), ...patch };
    const settings = { ...DEFAULT_NORMAL_LIGHTING, cel };
    expect(isNormalLightingCelSettings(cel)).toBe(false);
    expect(isNormalLightingSettings(settings)).toBe(false);
    expect(() => parseStudioWorkAssetStructuredEditValue("normalLighting", { ...document(DEFAULT_NORMAL_LIGHTING), settings })).toThrow();
  });
  it("명시 undefined·필수 항목 누락을 부재와 혼동하지 않고 기존 광원 수 제한을 유지한다", () => {
    const { mix: _mix, ...missing } = createNormalLightingCelSettings(true);
    expect(isNormalLightingCelSettings(missing)).toBe(false);
    expect(isNormalLightingSettings({ ...DEFAULT_NORMAL_LIGHTING, cel: undefined })).toBe(false);
    expect(isNormalLightingSettings({ ...DEFAULT_NORMAL_LIGHTING, cel: null })).toBe(false);
    expect(isNormalLightingSettings({ ...DEFAULT_NORMAL_LIGHTING, lights: Array.from({ length: 9 }, (_, index) => ({ ...DEFAULT_NORMAL_LIGHTING.lights[0], id: String(index) })) })).toBe(false);
  });
  it("실제 CRDT 전송은 cel을 보존하고 알 수 없는 중첩 설정은 정본 수신 전 거절한다", () => {
    const settings = { ...DEFAULT_NORMAL_LIGHTING, cel: createNormalLightingCelSettings(true) };
    const asset = parseStudioWorkAssetDescriptor(descriptor(settings), { assetId: "art", elementType: "image" });
    const source = { ...asset.element, src: studioWorkAssetSourceUri({ assetId: "art", elementType: "image" }) };
    const local = new StudioCrdtDocument(), peer = new StudioCrdtDocument();
    try {
      local.addSceneElement(studioElementToCrdtSceneElement("page", source));
      peer.applyUpdate(local.encodeStateAsUpdate());
      const record = peer.getSceneElement("art");
      if (!record) throw new Error("셀 명암 요소를 수신하지 못했어요.");
      expect(record.payload.props.normalLighting).toEqual(document(settings));
      expect(studioCrdtElementToSceneElement(record, source)).toMatchObject({ normalLighting: document(settings) });
      const bad = { ...source, normalLighting: { ...document(settings), settings: { ...settings, cel: { ...settings.cel, privatePixels: "data" } } } };
      expect(() => studioElementToCrdtSceneElement("page", bad)).toThrow();
      expect(peer.getSceneElement("art")).toEqual(record);
    } finally { local.destroy(); peer.destroy(); }
  });
  it("셀 세부 값은 복제된 초안의 한 번 undo·redo이며 옛 콜백은 새 기록에 들어오지 못한다", () => {
    const cel = { ...createNormalLightingCelSettings(true) };
    let history = createNormalLightingHistory(["work", "page", "art"], { ...DEFAULT_NORMAL_LIGHTING, cel });
    const generation = history.generation;
    cel.gamma = 2;
    expect(history.edits.present.cel?.gamma).toBe(1);
    history = updateNormalLightingHistory(history, { kind: "change", generation, settings: { ...DEFAULT_NORMAL_LIGHTING, cel } });
    expect(history.edits.present.cel?.gamma).toBe(2);
    cel.gamma = 3;
    expect(history.edits.present.cel?.gamma).toBe(2);
    history = updateNormalLightingHistory(history, { kind: "undo", generation });
    expect(history.edits.present.cel?.gamma).toBe(1);
    history = updateNormalLightingHistory(history, { kind: "redo", generation });
    expect(history.edits.present.cel?.gamma).toBe(2);
    expect(updateNormalLightingHistory(history, { kind: "change", generation: Symbol("old"), settings: DEFAULT_NORMAL_LIGHTING })).toBe(history);
    const absent = createNormalLightingHistory(["other"], DEFAULT_NORMAL_LIGHTING);
    expect(absent.edits.present).not.toHaveProperty("cel");
  });
  it("8방향 프리셋은 광원과 톤을 하나로 바꾸고 노멀 방향·원본 설정을 보존한다", () => {
    const source: NormalLightingSettings = { ...DEFAULT_NORMAL_LIGHTING, convention: "directx" }, before = structuredClone(source);
    const positions = new Set<string>();
    for (const direction of [0, 1, 2, 3, 4, 5, 6, 7] as const) {
      const preset = createNormalLightingCelPreset(source, direction);
      expect(isNormalLightingSettings(preset)).toBe(true);
      expect(preset).toMatchObject({ convention: "directx", cel: { enabled: true } });
      expect(preset.lights).toHaveLength(1); expect(preset.lights[0]?.kind).toBe("point");
      positions.add(JSON.stringify([preset.lights[0]?.x, preset.lights[0]?.y]));
      const prior = createNormalLightingHistory(["preset"], source);
      const changed = updateNormalLightingHistory(prior, { kind: "change", generation: prior.generation, settings: preset });
      expect(updateNormalLightingHistory(changed, { kind: "undo", generation: changed.generation }).edits.present).toEqual(source);
    }
    expect(positions.size).toBe(8);
    expect(createNormalLightingCelPreset(source, 0).cel).not.toEqual(createNormalLightingCelPreset(source, 4).cel);
    expect(source).toEqual(before);
  });
});
