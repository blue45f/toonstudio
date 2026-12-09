import { materializeStudioAuthoringFromCrdt, readStudioCrdtScopedRecords } from "@toonstudio/contracts/studio-crdt-authoring";
import { studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import { planStudioAutoColorResultBundle } from "../../../../../../apps/web/src/domains/creator/export/studio-auto-color-result-plan";
import { createAutoColorPairFixture, createAutoColorBackgroundFixture } from "../../../../../../apps/web/src/domains/creator/fill/studio-auto-color-layer-pair-test-fixture";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { studioCrdtElementToSceneElement, studioPageToCrdtPage, studioElementToCrdtSceneElement } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { validateStudioCrdtSceneElementPayload, type StudioCrdtJsonObject } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-schema";

import type { ImageEl } from "../../../../../../apps/web/src/domains/creator/studio-element-model";

const page = { id: "page", bg: "#fff", bgGrad: null, canvasH: 900, elements: [] };
const invalidRelationPatches: readonly (StudioCrdtJsonObject | null)[] = [
  null, { version: 99 }, { role: "source" }, { sourceLayerId: "color-result-1" }, { extra: true },
];
function fixture(originals = createAutoColorPairFixture()) {
  const elements = originals.map(element => ({ ...element, src: studioWorkAssetSourceUri({ assetId: element.id, elementType: "image" }) }));
  const sources = elements.map(({ autoColorLayerPair: _pair, ...source }) => source);
  const local = new StudioCrdtDocument(); local.addPage(studioPageToCrdtPage(page));
  const inputs = elements.map(element => studioElementToCrdtSceneElement(page.id, element));
  for (const input of inputs) local.addSceneElement(input);
  const wire = local.encodeStateAsUpdate(), server = new Y.Doc(); Y.applyUpdate(server, wire);
  const remote = new StudioCrdtDocument(wire);
  return { local, remote, server, inputs, elements, sources, baseline: { version: 2, title: "채색 협업", pagesList: [{ ...page, elements: sources }] },
    dispose() { local.destroy(); remote.destroy(); server.destroy(); } };
}

describe("자동채색 관계의 실제 협업 저장 왕복", () => {
  it("Web → Yjs → 서버 → Web·Authoring에 두 출력의 동일 tuple을 보존한다", () => {
    const f = fixture();
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      const restored: ImageEl[] = [];
      for (const image of f.elements) {
        const record = f.remote.getSceneElement(image.id);
        if (!record) throw new Error("원격 이미지 없음");
        const projected = studioCrdtElementToSceneElement(record, f.sources.find(source => source.id === image.id));
        expect(projected).toEqual(image);
        expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find(row => row.id === image.id)?.value).toEqual(image);
        restored.push(projected as ImageEl);
      }
      expect(planStudioAutoColorResultBundle(restored, "color-result-2").slots).toHaveLength(3);
      expect(materializeStudioAuthoringFromCrdt({ baseline: f.baseline, doc: f.server })).toMatchObject({ pagesList: [{ elements: expect.arrayContaining(f.elements) }] });
    } finally { f.dispose(); }
  });
  it("독립 배경을 포함한 세 결과도 Web → 서버 → 복구에서 엄격한 네 ID 관계로 왕복한다", () => {
    const f = fixture(createAutoColorBackgroundFixture());
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      const restored: ImageEl[] = [];
      for (const image of f.elements) {
        const record = f.remote.getSceneElement(image.id);
        if (!record) throw new Error("원격 이미지 없음");
        const projected = studioCrdtElementToSceneElement(record, f.sources.find(source => source.id === image.id));
        expect(projected).toEqual(image);
        // 복구 객체 전 필드를 위에서 비교했으므로 동일한 정본 이미지를 묶음 검사에 사용한다.
        restored.push(image);
        expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find(row => row.id === image.id)?.value).toEqual(image);
      }
      expect(planStudioAutoColorResultBundle(restored, "color-result-3").slots).toHaveLength(4);
      expect(materializeStudioAuthoringFromCrdt({ baseline: f.baseline, doc: f.server })).toMatchObject({ pagesList: [{ elements: expect.arrayContaining(f.elements) }] });
      const background = f.elements.find(image => image.autoColorLayerPair?.role === "background");
      if (!background?.autoColorLayerPair) throw new Error("배경 관계 없음");
      f.server.getMap("scene-element:color-result-3").set("prop:autoColorLayerPair", {
        ...background.autoColorLayerPair, backgroundLayerId: "color-result-1",
      });
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });
  it("관계 제거를 협업으로 보존하고 삭제된 상대를 이름으로 복원하지 않는다", () => {
    const f = fixture();
    try {
      f.local.patchSceneElement("color-result-1", { unset: ["autoColorLayerPair"] });
      const wire = f.local.encodeStateAsUpdate(); f.remote.applyUpdate(wire); Y.applyUpdate(f.server, wire);
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).find(row => row.id === "color-result-1")?.value).not.toHaveProperty("autoColorLayerPair");
    } finally { f.dispose(); }
  });
  it.each(invalidRelationPatches)("잘못된 관계 %j는 Web·서버 양쪽에서 거절한다", patch => {
    const f = fixture();
    try {
      const input = f.inputs[1]!, original = f.elements[1]!.autoColorLayerPair!;
      const invalid = patch === null ? null : { ...original, ...patch };
      expect(() => validateStudioCrdtSceneElementPayload({ ...input.payload, props: { ...input.payload.props, autoColorLayerPair: invalid } })).toThrow();
      f.server.getMap("scene-element:color-result-1").set("prop:autoColorLayerPair", invalid);
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });
  it("형식이 맞아도 자기 역할 ID가 다른 복사본은 송신과 서버 admission에서 거절한다", () => {
    const f = fixture();
    try {
      const image = f.elements[1]!;
      expect(() => studioElementToCrdtSceneElement("page", { ...image, id: "stale-copy" })).toThrow("자동채색");
      f.server.getMap("scene-element:color-result-1").set("prop:autoColorLayerPair", { ...image.autoColorLayerPair, role: "lineart" });
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(false);
    } finally { f.dispose(); }
  });
  it("과거 이미지에는 새 관계를 만들지 않는다", () => {
    const originals = createAutoColorPairFixture().map(({ autoColorLayerPair: _pair, ...image }) => image);
    const f = fixture(originals);
    try {
      expect(hasValidStudioCrdtRootSchema(f.server)).toBe(true);
      expect(readStudioCrdtScopedRecords({ baseline: f.baseline, doc: f.server }).every(row => !Object.hasOwn(row.value, "autoColorLayerPair"))).toBe(true);
    } finally { f.dispose(); }
  });
});
