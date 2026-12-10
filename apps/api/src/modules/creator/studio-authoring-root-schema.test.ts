import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { parseStudioProceduralSvgSource, studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { hasValidStudioCrdtRootSchema } from "./studio-crdt-root-schema";
import { assertStudioAuthoringReader, studioAuthoringCrdtRequiredReaders } from "./studio-authoring-reader";

const source = parseStudioProceduralSvgSource({ version: 1, generatorVersion: 1, kind: "bubble", params: {
  shapeType: "Ellipse", emotionType: "General", width: 240, height: 140, numPoints: 24,
  sharpness: 2, radiusVariance: 0.15, angleVariance: 0.1, normalSpacing: 6, innerRatio: 0.78,
  normalLength: 18, lengthVariance: 0.12, taperWidth: 2, numCurves: 14, convexity: 0.85,
  exponent: 4, hasTail: true, tailThickness: 30, tailTipOffset: [-24, 92],
} });
if (!source) throw new Error("유효한 벡터 원본이 필요합니다.");
function document(kind: "reference" | "frame" = "reference") {
  const doc = new Y.Doc(), scene = doc.getMap<unknown>("scene-element:shape-a"), page = doc.getMap<unknown>("studio-page:page-a");
  doc.getMap<boolean>("scene-elements").set("shape-a", true);
  for (const [key, value] of Object.entries({ id: "shape-a", pageId: "page-a", layerId: "page-root", payloadVersion: 1, type: kind, deleted: false })) scene.set(key, value);
  for (const [key, value] of Object.entries({ x: 20, y: 30, width: 240, height: 140,
    ...(kind === "reference" ? { rotation: 0, elementType: "image", src: "procedural-svg://shape-a", proceduralSvg: source }
      : { points: [0, 0, 240, 0, 220, 140, 20, 130, 0, 90], editableFrame: { version: 1, vertices: [
        { x: 0, y: 0, cornerRadius: 8 }, { x: 240, y: 0, cornerRadius: 8 }, { x: 220, y: 140, cornerRadius: 8 },
        { x: 20, y: 130, cornerRadius: 8 }, { x: 0, y: 90, cornerRadius: 8 }] } }),
  })) scene.set(`prop:${key}`, value);
  const order = new Y.Map<unknown>();
  for (const [key, value] of Object.entries({ elementId: "shape-a", pageId: "page-a", layerId: "page-root", kind: "scene", active: true })) order.set(key, value);
  doc.getArray<Y.Map<unknown>>("stroke-order").push([order]);
  doc.getMap<boolean>("studio-pages").set("page-a", true);
  for (const [key, value] of Object.entries({ id: "page-a", payloadVersion: 1, deleted: false, "prop:bg": "#ffffff", "prop:bgGrad": null, "prop:canvasH": 1080, "prop:canvasW": 1920 })) page.set(key, value);
  const pageOrder = new Y.Map<unknown>(); pageOrder.set("pageId", "page-a"); pageOrder.set("active", true);
  doc.getArray<Y.Map<unknown>>("page-order").push([pageOrder]);
  return { doc, scene, page };
}

describe("서버의 벡터 원본·자유형 컷·대지 admission", () => {
  it("문서 ID에 결박된 생성 원본과 1920폭 페이지를 수락한다", () => {
    const { doc } = document();
    try { expect(hasValidStudioCrdtRootSchema(doc)).toBe(true); expect(studioAuthoringCrdtRequiredReaders(doc)).toEqual(["procedural-svg.v1", "authoring-geometry.v1"]); }
    finally { doc.destroy(); }
  });
  it.each(["procedural-svg://someone-else", "data:image/svg+xml,<svg/>", "https://example.invalid/image.svg"])("원본과 결박되지 않은 src %s를 거절한다", (src) => {
    const { doc, scene } = document();
    try { scene.set("prop:src", src); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false); }
    finally { doc.destroy(); }
  });
  it("잘못된 생성기와 원본이 없는 예약 URI를 거절한다", () => {
    const { doc, scene } = document();
    try {
      scene.set("prop:proceduralSvg", { ...source, generatorVersion: 2 }); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
      scene.delete("prop:proceduralSvg"); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
    } finally { doc.destroy(); }
  });
  it("실제 다각형 프레임과 재편집 정점을 수락하되 홀수·과다 좌표와 손상된 원본을 거절한다", () => {
    const { doc, scene } = document("frame");
    try {
      expect(hasValidStudioCrdtRootSchema(doc)).toBe(true);
      scene.delete("prop:points"); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
      scene.set("prop:points", [0, 0, 40, 0, 40]); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
      scene.set("prop:points", Array.from({ length: 514 }, (_, index) => index)); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
      scene.set("prop:points", [0, 0, 240, 0, 220, 140]); scene.set("prop:editableFrame", { version: 2, vertices: [] }); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false);
    } finally { doc.destroy(); }
  });
  it.each([0, -100, 4001, 1920.5, Number.NaN, Number.POSITIVE_INFINITY])("범위를 벗어난 대지 폭 %s를 거절한다", (width) => {
    const { doc, page } = document();
    try { page.set("prop:canvasW", width); expect(hasValidStudioCrdtRootSchema(doc)).toBe(false); }
    finally { doc.destroy(); }
  });
  it("REST 저장에서도 구 reader의 덮어쓰기를 거절하고 새 reader의 원본 일치를 확인한다", () => {
    const sourceCopy = source;
    if (!sourceCopy) throw new Error("원본이 없습니다.");
    const image = { id: "shape-a", type: "image", proceduralSvg: sourceCopy, src: studioProceduralSvgRenderUri(sourceCopy) };
    const value = { pagesList: [{ canvasW: 1920, elements: [image] }] };
    expect(() => assertStudioAuthoringReader(value, [])).toThrow();
    expect(() => assertStudioAuthoringReader(value, ["procedural-svg.v1", "authoring-geometry.v1"])).not.toThrow();
    expect(() => assertStudioAuthoringReader({ pagesList: [{ elements: [{ ...image, src: "blob:stale" }] }] }, ["procedural-svg.v1"])).toThrow("일치하지");
  });
});
