import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { studioAuthoringDocumentReaders } from "@toonstudio/contracts/studio-authoring-reader";
import { materializeStudioAuthoringFromCrdt, readStudioCrdtScopedRecords } from "@toonstudio/contracts/studio-crdt-authoring";
import { parseStudioProceduralSvgSource, studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { loadStudioCrdtDocumentInTransaction, type DrizzleStudioCrdtTransaction, type StudioCrdtHydrationState } from "./studio-crdt.repository";
import { hydrateStudioScopedCrdtDocument } from "./studio-scoped-crdt-authority";
import { loadStudioScopedRestAuthority } from "./studio-scoped-write-rest";

vi.mock("./studio-crdt.repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-crdt.repository")>(), loadStudioCrdtDocumentInTransaction: vi.fn(),
}));

const READERS = ["procedural-svg.v1", "authoring-geometry.v1"];
const page = { id: "page-a", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
const baseline = { version: 2, pagesList: [page, { ...page, id: "page-keep" }] };
// 자체 생성 원본은 외부 자산 조회 없이 실제 Yjs 권위를 구성한다.
const transaction = {} as DrizzleStudioCrdtTransaction;
const source = parseStudioProceduralSvgSource({ version: 1, generatorVersion: 1, kind: "bubble", params: {
  shapeType: "Ellipse", emotionType: "General", width: 240, height: 140, numPoints: 24,
  sharpness: 2, radiusVariance: 0.15, angleVariance: 0.1, normalSpacing: 6, innerRatio: 0.78,
  normalLength: 18, lengthVariance: 0.12, taperWidth: 2, numCurves: 14, convexity: 0.85,
  exponent: 4, hasTail: true, tailThickness: 30, tailTipOffset: [-24, 92],
} });
if (!source) throw new Error("유효한 벡터 원본이 필요합니다.");

function durable(feature: "canvas" | "vector" | "frame" | "legacy", deleted = true): StudioCrdtHydrationState {
  const doc = new Y.Doc();
  try {
    const currentPage = doc.getMap<unknown>("studio-page:page-a");
    doc.getMap<boolean>("studio-pages").set("page-a", true);
    for (const [key, value] of Object.entries({ id: "page-a", payloadVersion: 1, deleted: false,
      "prop:bg": "#ffffff", "prop:bgGrad": null, "prop:canvasH": 1080 })) currentPage.set(key, value);
    const pageOrder = new Y.Map<unknown>(); pageOrder.set("pageId", "page-a"); pageOrder.set("active", true);
    doc.getArray<Y.Map<unknown>>("page-order").push([pageOrder]);
    const snapshot = Y.encodeStateAsUpdate(doc), vector = Y.encodeStateVector(doc);
    if (feature === "canvas") { currentPage.set("prop:canvasW", 1920); currentPage.set("deleted", deleted); }
    if (feature === "vector" || feature === "frame") {
      const scene = doc.getMap<unknown>("scene-element:shape-a");
      doc.getMap<boolean>("scene-elements").set("shape-a", true);
      for (const [key, value] of Object.entries({ id: "shape-a", pageId: "page-a", layerId: "page-root", payloadVersion: 1,
        type: feature === "vector" ? "reference" : "frame", deleted })) scene.set(key, value);
      for (const [key, value] of Object.entries({ x: 20, y: 30, width: 240, height: 140, ...(feature === "vector"
        ? { rotation: 0, elementType: "image", src: "procedural-svg://shape-a", proceduralSvg: source }
        : { points: [0, 0, 240, 0, 120, 140], editableFrame: { version: 1, vertices: [
          { x: 0, y: 0, cornerRadius: 8 }, { x: 240, y: 0, cornerRadius: 8 }, { x: 120, y: 140, cornerRadius: 8 },
        ] } }) })) scene.set(`prop:${key}`, value);
      const order = new Y.Map<unknown>();
      for (const [key, value] of Object.entries({ elementId: "shape-a", pageId: "page-a", layerId: "page-root", kind: "scene", active: true })) order.set(key, value);
      doc.getArray<Y.Map<unknown>>("stroke-order").push([order]);
    }
    return {
      snapshot: { workId: "work-a", snapshot, compactedSequence: 1n, updatedAt: new Date(0) },
      updates: [{ workId: "work-a", sequence: 2n, updateId: "authoring-update", actorUserId: "actor-a", payload: Y.encodeStateAsUpdate(doc, vector), createdAt: new Date(1) }],
    };
  } finally { doc.destroy(); }
}
afterEach(() => { vi.clearAllMocks(); });

describe("제한 편집 REST의 삭제 이력 reader 보호", () => {
  it.each(["canvas", "vector", "frame"] as const)("삭제된 %s가 JSON에 없어도 durable 권위에서 구 reader를 거절한다", async (feature) => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable(feature));
    const required = feature === "vector" ? "procedural-svg.v1" : "authoring-geometry.v1";
    await expect(loadStudioScopedRestAuthority(transaction, "work-a", baseline, []))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: [required] } });
    const document = await loadStudioScopedRestAuthority(transaction, "work-a", baseline, READERS);
    expect(studioAuthoringDocumentReaders(document)).toEqual([]);
    expect(loadStudioCrdtDocumentInTransaction).toHaveBeenCalledTimes(2);
  });
  it.each(["canvas", "vector", "frame"] as const)("활성 %s도 그 기능의 capability가 없으면 거절한다", async (feature) => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable(feature, false));
    const required = feature === "vector" ? "procedural-svg.v1" : "authoring-geometry.v1";
    const unrelated = READERS.filter((reader) => reader !== required);
    await expect(loadStudioScopedRestAuthority(transaction, "work-a", baseline, unrelated))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required" } });
    const document = await loadStudioScopedRestAuthority(transaction, "work-a", baseline, [required]);
    expect(studioAuthoringDocumentReaders(document)).toContain(required);
    if (feature === "vector") {
      if (!source) throw new Error("유효한 벡터 원본이 필요합니다.");
      expect(document).toMatchObject({ pagesList: expect.arrayContaining([expect.objectContaining({ id: "page-a", elements: [
        expect.objectContaining({ id: "shape-a", type: "image", proceduralSvg: source, src: studioProceduralSvgRenderUri(source) }),
      ] })]) });
    }
  });
  it.each([false, true])("baseline 없는 생성 원본의 deleted=%s 이력을 해석 가능한 벡터로 복원한다", (deleted) => {
    const doc = hydrateStudioScopedCrdtDocument(durable("vector", deleted));
    try {
      if (!source) throw new Error("유효한 벡터 원본이 필요합니다.");
      const record = readStudioCrdtScopedRecords({ baseline, doc }).find((entry) => entry.id === "shape-a");
      expect(record).toMatchObject({ kind: "element", id: "shape-a", deleted,
        value: { type: "image", src: studioProceduralSvgRenderUri(source), proceduralSvg: source } });
      expect(record).not.toHaveProperty("unresolved");
    } finally { doc.destroy(); }
  });
  it("일반 업로드 자산에는 기존 원본 본문·승인 검사를 그대로 적용한다", () => {
    const doc = hydrateStudioScopedCrdtDocument(durable("vector", false));
    try {
      const scene = doc.getMap<unknown>("scene-element:shape-a");
      scene.delete("prop:proceduralSvg"); scene.set("prop:src", "work-asset://image/shape-a");
      expect(() => materializeStudioAuthoringFromCrdt({ baseline, doc })).toThrow("원본 본문");
      const unapproved = { ...baseline, pagesList: [{ ...page, elements: [{ id: "shape-a", type: "image", src: "https://example.invalid/image.png" }] }] };
      expect(() => materializeStudioAuthoringFromCrdt({ baseline: unapproved, doc })).toThrow("승인된 원본");
    } finally { doc.destroy(); }
  });
  it.each(["identity", "source"] as const)("생성 벡터의 %s 검증이 실패하면 원본 없는 참조를 허용하지 않는다", (field) => {
    const doc = hydrateStudioScopedCrdtDocument(durable("vector", false));
    try {
      const scene = doc.getMap<unknown>("scene-element:shape-a");
      if (field === "identity") scene.set("prop:src", "procedural-svg://other-element");
      else scene.set("prop:proceduralSvg", { ...source, generatorVersion: 99 });
      expect(() => materializeStudioAuthoringFromCrdt({ baseline, doc })).toThrow("원본 본문");
    } finally { doc.destroy(); }
  });
  it("일반 원고는 capability 없이 기존 권위를 반환한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("legacy"));
    const document = await loadStudioScopedRestAuthority(transaction, "work-a", baseline, []);
    expect(studioAuthoringDocumentReaders(document)).toEqual([]);
  });
});
