import { materializeStudioAuthoringFromCrdt, readStudioCrdtScopedRecords } from "@toonstudio/contracts/studio-crdt-authoring";
import { studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { studioCrdtElementToSceneElement, studioPageToCrdtPage, studioElementToCrdtSceneElement } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { validateStudioCrdtSceneElementPayload } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-schema";
import { DEFAULT_NORMAL_LIGHTING } from "../../../../../../apps/web/src/domains/creator/shading/studio-normal-lighting";
import { planStudioShadingCommit } from "../../../../../../apps/web/src/domains/creator/shading/studio-shading-layer-commit-plan";

import type { ImageEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2u5xkAAAAASUVORK5CYII=";
const target: ImageEl = { id: "art", type: "image", src: PNG, x: 10, y: 15, width: 100, height: 100, rotation: 12 };
const page = { id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 320, elements: [] };
function fixture(originals: readonly ImageEl[]) {
  const elements = originals.map((element) => ({ ...element, src: studioWorkAssetSourceUri({ assetId: element.id, elementType: "image" }) }));
  const sources = elements.map(({ normalLighting: _settings, normalLightingAttachment: _attachment, ...source }) => source);
  const local = new StudioCrdtDocument();
  local.addPage(studioPageToCrdtPage(page));
  const inputs = elements.map((element) => studioElementToCrdtSceneElement(page.id, element));
  for (const input of inputs) local.addSceneElement(input);
  const wire = local.encodeStateAsUpdate(), server = new Y.Doc();
  Y.applyUpdate(server, wire);
  const remote = new StudioCrdtDocument(wire);
  return { local, remote, server, inputs, elements, sources, baseline: { version: 1, title: "조명 협업", pagesList: [{ ...page, elements: sources }] },
    dispose() { local.destroy(); remote.destroy(); server.destroy(); } };
}
function lit(kind: "bake" | "layers", settings = DEFAULT_NORMAL_LIGHTING): ImageEl[] {
  const base = { targetId: target.id, expectedSrc: PNG,
    normalLighting: { settings, normalSrc: PNG, sourceSrc: PNG, expectedSource: null, expectedNormal: null } };
  let nextId = 0;
  const request = kind === "bake" ? { ...base, kind, bakedSrc: PNG, backupName: "원본" }
    : { ...base, kind, shadow: { dataUrl: PNG, blendMode: "multiply" as const, name: "그림자" }, light: { dataUrl: PNG, name: "빛" } };
  const planned = planStudioShadingCommit([target], request, { masterEditMode: false, groups: [], newId: () => "light-" + ++nextId });
  if (!planned.ok) throw new Error(planned.reason);
  return planned.elements.map((element) => { if (element.type !== "image") throw new Error("not image"); return element; });
}

describe("노멀맵 조명의 실제 협업 저장 왕복", () => {
  it.each(["bake", "layers"] as const)("%s 결과·숨긴 참조·설정이 Web → Yjs → 서버 → Web·Authoring에 보존된다", (kind) => {
    const elements = lit(kind), f = fixture(elements);
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      for (const element of f.elements) {
        const remote = f.remote.getSceneElement(element.id);
        if (!remote) throw new Error("missing remote image");
        expect(studioCrdtElementToSceneElement(remote, f.sources.find((source) => source.id === element.id))).toEqual(element);
        expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find((row) => row.id === element.id)?.value).toEqual(element);
      }
      expect(materializeStudioAuthoringFromCrdt({ baseline: f.baseline, doc: f.server })).toMatchObject({ pagesList: [{ elements: expect.arrayContaining(f.elements) }] });
    } finally { f.dispose(); }
  });
  it("저장한 설정을 해제하면 다음 협업 원고에 다시 나타나지 않는다", () => {
    const f = fixture(lit("bake"));
    try {
      f.local.patchSceneElement(target.id, { unset: ["normalLighting"] });
      const wire = f.local.encodeStateAsUpdate(); f.remote.applyUpdate(wire); Y.applyUpdate(f.server, wire);
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      expect(f.remote.getSceneElement(target.id)?.payload.props).not.toHaveProperty("normalLighting");
      expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find((row) => row.id === target.id)?.value).not.toHaveProperty("normalLighting");
    } finally { f.dispose(); }
  });
  it("그림 조명 설정을 VRM 참조로 바꾸어 보내면 Web·서버가 거절한다", () => {
    const f = fixture(lit("layers"));
    try {
      const input = f.inputs.find((entry) => entry.id === target.id);
      if (!input) throw new Error("missing target");
      expect(() => validateStudioCrdtSceneElementPayload({ ...input.payload, props: { ...input.payload.props, elementType: "vrm" } })).toThrow();
      f.server.getMap(`scene-element:${target.id}`).set("prop:elementType", "vrm");
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });
  it("기존 이미지에는 새 설정·참조 속성을 만들지 않는다", () => {
    const f = fixture([target]);
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      const remote = f.remote.getSceneElement(target.id);
      if (!remote) throw new Error("missing image");
      expect(studioCrdtElementToSceneElement(remote, f.sources[0])).toEqual(f.elements[0]);
    } finally { f.dispose(); }
  });
  it.each([
    ["normalLighting", null], ["normalLighting", { version: 99 }],
    ["normalLightingAttachment", { ownerId: "art", role: "unknown" }],
    ["normalLightingAttachment", { ownerId: "", role: "source" }],
  ])("잘못된 %s 데이터는 Web·서버 경계에서 거절한다", (key, value) => {
    const f = fixture([target]);
    try {
      expect(() => validateStudioCrdtSceneElementPayload({ ...f.inputs[0].payload, props: { ...f.inputs[0].payload.props, [String(key)]: value } })).toThrow();
      f.server.getMap(`scene-element:${target.id}`).set(`prop:${String(key)}`, value);
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });
  it.each(["bake", "layers"] as const)("%s 후면광·림광·뒤쪽 위치가 실제 서버 협업과 원고 복구에 보존된다", (kind) => {
    const settings = { ...DEFAULT_NORMAL_LIGHTING, lights: DEFAULT_NORMAL_LIGHTING.lights.map((light) => ({ ...light, elevation: -35, height: -100, backlightStrength: 0.8, rimStrength: 0.6, rimPower: 5 })) };
    const f = fixture(lit(kind, settings));
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      const restored = f.remote.getSceneElement(target.id);
      if (!restored) throw new Error("missing lighting image");
      expect(studioCrdtElementToSceneElement(restored, f.sources.find((source) => source.id === target.id))).toMatchObject({ normalLighting: { settings } });
      expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find((row) => row.id === target.id)?.value).toMatchObject({ normalLighting: { settings } });
      expect(materializeStudioAuthoringFromCrdt({ baseline: f.baseline, doc: f.server })).toMatchObject({ pagesList: [{ elements: expect.arrayContaining([expect.objectContaining({ id: target.id, normalLighting: expect.objectContaining({ settings }) })]) }] });
    } finally { f.dispose(); }
  });
  it("범위를 벗어난 림광은 Web·서버 협업 경계가 함께 거절한다", () => {
    const f = fixture(lit("bake"));
    try {
      const input = f.inputs.find((entry) => entry.id === target.id), owner = f.elements.find((entry) => entry.id === target.id);
      if (!input || !owner?.normalLighting) throw new Error("missing lighting");
      const invalid = { ...owner.normalLighting, settings: { ...DEFAULT_NORMAL_LIGHTING, lights: DEFAULT_NORMAL_LIGHTING.lights.map((light) => ({ ...light, rimStrength: 3 })) } };
      expect(() => validateStudioCrdtSceneElementPayload({ ...input.payload, props: { ...input.payload.props, normalLighting: invalid } })).toThrow();
      f.server.getMap(`scene-element:${target.id}`).set("prop:normalLighting", invalid);
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });

});
