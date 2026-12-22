import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { materializeStudioAuthoringFromCrdt, readStudioCrdtScopedRecords } from "@toonstudio/contracts/studio-crdt-authoring";
import { StudioWorkAssetDescriptorSchema, studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { studioBundleCreditFixture } from "../catalog/studio-bundle-source-credit.test-fixture";
import { StudioCrdtDocument } from "./studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages, studioCrdtElementToSceneElement, studioDrawElementToCrdtStroke, studioElementToCrdtSceneElement, studioPageToCrdtPage, type StudioCrdtCompatibleElement } from "./studio-crdt-page-bridge";

function fixture() {
  const source = new StudioCrdtDocument();
  const pages = ["page-1", "page-2"].map((id) => ({ id, bg: "#fff", bgGrad: null, canvasH: 1000, elements: [] as StudioCrdtCompatibleElement[] }));
  for (const page of pages) source.addPage(studioPageToCrdtPage(page));
  const baseline = { version: 1, title: "원본 제목", opaque: { originalBytes: "원본 토큰", future: [1, 2] }, pagesList: pages };
  const snapshot = () => { const doc = new Y.Doc(); Y.applyUpdate(doc, source.encodeStateAsUpdate()); return { baseline, doc }; };
  return { source, pages, baseline, snapshot };
}

function creditedAssetFixture() {
  const f = fixture(), credit = studioBundleCreditFixture();
  const descriptor = StudioWorkAssetDescriptorSchema.parse({ version: 1, element: {
    id: "credited-image", type: "image", x: 10, y: 20, width: 30, height: 40, rotation: 0, bundleSourceCredit: credit,
  } });
  const reference = { ...descriptor.element, src: studioWorkAssetSourceUri({ assetId: descriptor.element.id, elementType: descriptor.element.type }) };
  return { ...f, credit, reference, referenceSources: new Map([[reference.id, reference]]) };
}

describe("실제 Web CRDT와 공유 Authoring 투영", () => {
  it.each(["main-line", "tone"] as const)("두 클라이언트의 6패스 %s 필터 초기화를 투영하면서 CAS 원본과 출처를 보존한다", (role) => {
    const f = fixture(), receiver = new StudioCrdtDocument(), credit = studioBundleCreditFixture();
    const contentHash = "sha256:" + "a".repeat(64);
    const staleEffects = { blurFx: { type: "gaussian", strength: 25, radius: 5, angle: 0 }, blur: 12, grayscale: true };
    const image = {
      id: `reset-${role}`, type: "image", x: 10, y: 20, width: 30, height: 40, rotation: 0,
      src: role === "main-line" ? `studio-opfs-cas:${contentHash}` : `bg3d-lt-artifact://sha256/${"a".repeat(64)}`,
      bg3dLtBundleId: "bundle-1", bg3dLtRole: role, bg3dLtRenderMode: "separated",
      bg3dLtBundleReference: { kind: "bg3d-sixpass-bundle", bundleId: "bundle-1", renderRevisionId: "rev-1",
        manifestHash: contentHash, role, elementId: `reset-${role}` },
      contrast: 30, decodedWidth: 800, bundleSourceCredit: credit, ...staleEffects,
    };
    f.pages[0]!.elements.push(image);
    f.source.addSceneElement(studioElementToCrdtSceneElement("page-1", image));
    receiver.applyUpdate(f.source.encodeStateAsUpdate());
    const receivedBefore = receiver.getSceneElement(image.id);
    expect(receivedBefore?.payload.props).toMatchObject(staleEffects);
    const vector = receiver.encodeStateVector();
    f.source.patchSceneElement(image.id, { set: { contrast: -40 }, unset: [...Object.keys(staleEffects), "bundleSourceCredit"] });
    receiver.applyUpdate(f.source.encodeStateAsUpdate(vector));
    const record = receiver.getSceneElement(image.id);
    expect(record).toBeDefined();
    if (!record) throw new Error("수신한 6패스 요소가 없습니다.");
    expect(record.payload.props.contrast).toBe(-40);
    for (const key of Object.keys(staleEffects)) expect(record.payload.props).not.toHaveProperty(key);
    const projected = studioCrdtElementToSceneElement(record, image);
    const reconciled = reconcileStudioCrdtSceneGraphPages(f.pages, [], receiver.getSceneElements(), receiver.getPages(true), []);
    for (const candidate of [projected, reconciled.pages[0]!.elements[0]]) {
      for (const key of Object.keys(staleEffects)) expect(candidate).not.toHaveProperty(key);
      expect(candidate).toMatchObject({ src: image.src, contrast: -40, decodedWidth: 800,
        bg3dLtBundleReference: image.bg3dLtBundleReference, bundleSourceCredit: credit });
    }
    const republished = studioElementToCrdtSceneElement("page-1", projected);
    for (const key of Object.keys(staleEffects)) expect(republished.payload.props).not.toHaveProperty(key);
    expect(image).toMatchObject(staleEffects);
    receiver.destroy(); f.source.destroy();
  });
  it("원격 봉투의 유효한 위조 출처도 불변 descriptor의 출처를 덮지 못한다", () => {
    const f = creditedAssetFixture(), forged = studioBundleCreditFixture({ provider: "위조 봉투 제공자" });
    const remoteElement = { ...f.reference, x: 70, bundleSourceCredit: forged };
    const record = f.source.addSceneElement(studioElementToCrdtSceneElement("page-1", remoteElement));
    expect(record.payload.props.bundleSourceCredit).toEqual(forged);
    expect(studioCrdtElementToSceneElement(record, f.reference)).toMatchObject({ x: 70, bundleSourceCredit: f.credit });
    const input = { ...f.snapshot(), referenceSources: f.referenceSources };
    expect(materializeStudioAuthoringFromCrdt(input)).toMatchObject({ pagesList: [
      { id: "page-1", elements: [{ id: f.reference.id, x: 70, bundleSourceCredit: f.credit }] }, { id: "page-2", elements: [] },
    ] });
    expect(readStudioCrdtScopedRecords(input).find((entry) => entry.id === f.reference.id)?.value)
      .toMatchObject({ x: 70, bundleSourceCredit: f.credit });
    expect(f.reference.bundleSourceCredit).toEqual(f.credit);
    input.doc.destroy(); f.source.destroy();
  });
  it("원격 봉투가 출처를 명시 unset해도 불변 descriptor의 출처를 보존한다", () => {
    const f = creditedAssetFixture();
    const initial = f.source.addSceneElement(studioElementToCrdtSceneElement("page-1", f.reference));
    expect(initial.payload.props.bundleSourceCredit).toEqual(f.credit);
    const record = f.source.patchSceneElement(f.reference.id, { set: { x: 80 }, unset: ["bundleSourceCredit"] });
    expect(record.payload.props).not.toHaveProperty("bundleSourceCredit");
    expect(studioCrdtElementToSceneElement(record, f.reference)).toMatchObject({ x: 80, bundleSourceCredit: f.credit });
    const input = { ...f.snapshot(), referenceSources: f.referenceSources };
    expect(materializeStudioAuthoringFromCrdt(input)).toMatchObject({ pagesList: [
      { id: "page-1", elements: [{ id: f.reference.id, x: 80, bundleSourceCredit: f.credit }] }, { id: "page-2", elements: [] },
    ] });
    expect(readStudioCrdtScopedRecords(input).find((entry) => entry.id === f.reference.id)?.value)
      .toMatchObject({ x: 80, bundleSourceCredit: f.credit });
    expect(f.reference.bundleSourceCredit).toEqual(f.credit);
    input.doc.destroy(); f.source.destroy();
  });
  it("다른 페이지의 최신 획과 opaque 본문을 Web과 같은 결과로 보존한다", () => {
    const f = fixture(), image = { id: "opaque-image", type: "image", src: "opfs://원본", vrmScene: { futureOriginal: [1, 2, 3] } };
    f.pages[0]!.elements.push(image);
    f.source.addStroke(studioDrawElementToCrdtStroke("page-2", { id: "stroke-2", type: "draw", points: [10, 20, 30, 40], pressures: [0.3, 0.8], stroke: "#123456", strokeWidth: 7, frameClipId: "actual-frame" }));
    const expected = reconcileStudioCrdtSceneGraphPages(f.pages, f.source.getStrokes({ includeDeleted: true }), f.source.getSceneElements({ includeDeleted: true }), f.source.getPages(true), f.source.getLayerGroups({ includeDeleted: true }));
    const input = f.snapshot();
    expect(materializeStudioAuthoringFromCrdt(input)).toEqual({ ...f.baseline, pagesList: expected.pages });
    expect(readStudioCrdtScopedRecords(input).find((record) => record.id === "stroke-2")?.value.frameClipId).toBe("actual-frame");
    expect(f.pages[0]!.elements[0]).toBe(image);
    input.doc.destroy(); f.source.destroy();
  });
  it("다른 페이지 획의 비정규 젖은 종이 환경을 Web과 같은 정규값으로 투영한다", () => {
    const f = fixture(), canonical = { tiltXDeg: 25, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "dry" };
    const encoded = studioDrawElementToCrdtStroke("page-2", { id: "stroke-env", type: "draw", points: [10, 20, 30, 40], pressures: [0.3, 0.8], stroke: "#123456", strokeWidth: 7, brush: "watercolor--curtis-bake" });
    f.source.addStroke({ ...encoded, payload: { ...encoded.payload, extensions: { ...encoded.payload.extensions, wetPaperEnvironment: { tiltXDeg: 25.4, dryingMode: "dry", lightAzimuthDeg: 10 } } } });
    const expected = reconcileStudioCrdtSceneGraphPages(f.pages, f.source.getStrokes({ includeDeleted: true }), f.source.getSceneElements({ includeDeleted: true }), f.source.getPages(true), f.source.getLayerGroups({ includeDeleted: true }));
    const input = f.snapshot();
    expect(materializeStudioAuthoringFromCrdt(input)).toEqual({ ...f.baseline, pagesList: expected.pages });
    const webStroke = expected.pages.find((page) => page.id === "page-2")?.elements.find((element) => element.id === "stroke-env");
    expect(webStroke).toBeDefined();
    expect(Reflect.get(webStroke ?? {}, "wetPaperEnvironment")).toEqual(canonical);
    expect(readStudioCrdtScopedRecords(input).find((record) => record.id === "stroke-env")?.value.wetPaperEnvironment).toEqual(canonical);
    input.doc.destroy(); f.source.destroy();
  });
  it("다른 페이지의 브러시로 지운 획을 Web과 같은 지우개 획으로 투영한다", () => {
    const f = fixture(), marker = { version: 1, paintModel: "bounded-flow-v2" } as const;
    f.source.addStroke(studioDrawElementToCrdtStroke("page-2", { id: "stroke-erase", type: "draw", mode: "eraser", points: [10, 20, 30, 40], pressures: [0.3, 0.8], stroke: "#123456", strokeWidth: 7, brush: "watercolor", eraseWithBrush: marker }));
    const expected = reconcileStudioCrdtSceneGraphPages(f.pages, f.source.getStrokes({ includeDeleted: true }), f.source.getSceneElements({ includeDeleted: true }), f.source.getPages(true), f.source.getLayerGroups({ includeDeleted: true }));
    const input = f.snapshot();
    expect(materializeStudioAuthoringFromCrdt(input)).toEqual({ ...f.baseline, pagesList: expected.pages });
    expect(readStudioCrdtScopedRecords(input).find((record) => record.id === "stroke-erase")?.value).toMatchObject({ mode: "eraser", eraseWithBrush: marker });
    input.doc.destroy(); f.source.destroy();
  });
  it("삭제·동일 ID 복원을 새 객체로 바꾸지 않고 원래 좌표와 raw 이력을 남긴다", () => {
    const f = fixture();
    f.source.addStroke(studioDrawElementToCrdtStroke("page-1", { id: "same-stroke", type: "draw", points: [1, 2, 3, 4], stroke: "#000", strokeWidth: 2 }));
    f.source.deleteStroke("same-stroke");
    const deleted = f.snapshot(), record = readStudioCrdtScopedRecords(deleted).find((entry) => entry.id === "same-stroke");
    expect(record).toMatchObject({ kind: "stroke", id: "same-stroke", pageId: "page-1", deleted: true, value: { type: "draw", points: [1, 2, 3, 4] } });
    expect(record?.raw).toBeDefined(); deleted.doc.destroy();
    f.source.restoreStroke("same-stroke");
    const restored = f.snapshot(); expect(readStudioCrdtScopedRecords(restored).find((entry) => entry.id === "same-stroke")?.deleted).toBe(false);
    restored.doc.destroy(); f.source.destroy();
  });
  it("두 페이지의 같은 group ID를 composite raw identity로 구분한다", () => {
    const f = fixture();
    for (const page of f.pages) f.source.addLayerGroup({ id: "same-group", pageId: page.id, payload: { version: 1, props: { name: page.id } } });
    const input = f.snapshot(), groups = readStudioCrdtScopedRecords(input).filter((entry) => entry.kind === "group");
    expect(groups.map((entry) => [entry.pageId, entry.id, entry.value.name])).toEqual([["page-1", "same-group", "page-1"], ["page-2", "same-group", "page-2"]]);
    expect(groups[0]?.raw).not.toEqual(groups[1]?.raw);
    input.doc.destroy(); f.source.destroy();
  });
  it("본문 없는 활성 topology 참조는 손실 저장을 거절하고 tombstone은 미해결로 보존한다", () => {
    const f = fixture();
    f.source.addSceneElement({ id: "legacy-image", pageId: "page-1", layerId: "page-root", payload: { version: 1, type: "reference", props: { elementType: "image" } } });
    const active = f.snapshot(); expect(() => materializeStudioAuthoringFromCrdt(active)).toThrow("원본 본문"); active.doc.destroy();
    f.source.deleteSceneElement("legacy-image");
    const deleted = f.snapshot(); expect(readStudioCrdtScopedRecords(deleted)).toContainEqual(expect.objectContaining({ id: "legacy-image", deleted: true, unresolved: true, value: expect.objectContaining({ type: "image" }) }));
    deleted.doc.destroy(); f.source.destroy();
  });
});
