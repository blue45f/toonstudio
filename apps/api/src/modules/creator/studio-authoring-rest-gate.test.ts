import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { assertStudioAuthoringReader, studioAuthoringCrdtRequiredReaders } from "./studio-authoring-reader";
import { parseStudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import { loadStudioCrdtDocumentInTransaction, type DrizzleStudioCrdtTransaction, type StudioCrdtHydrationState } from "./studio-crdt.repository";
import { assertStudioLegacyPigmentArchiveRestDocumentInTransaction } from "./studio-legacy-pigment-archive-rest-gate";

vi.mock("./studio-crdt.repository", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-crdt.repository")>(),
  loadStudioCrdtDocumentInTransaction: vi.fn(),
}));

const READERS = ["procedural-svg.v1", "authoring-geometry.v1", "print-guide.v1", "studio-crdt-page-grade-v1"];
const REQUIRED = {
  canvas: "authoring-geometry.v1", frame: "authoring-geometry.v1", vector: "procedural-svg.v1", print: "print-guide.v1", grade: "studio-crdt-page-grade-v1",
} as const;
const legacy = { version: 2, pagesList: [{ id: "page-a", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 }] };
// baseline을 명시 전달하므로 이 경로는 transaction의 SQL 메서드를 사용하지 않는다.
const transaction = {} as DrizzleStudioCrdtTransaction;
const source = parseStudioProceduralSvgSource({ version: 1, generatorVersion: 1, kind: "bubble", params: {
  shapeType: "Ellipse", emotionType: "General", width: 240, height: 140, numPoints: 24,
  sharpness: 2, radiusVariance: 0.15, angleVariance: 0.1, normalSpacing: 6, innerRatio: 0.78,
  normalLength: 18, lengthVariance: 0.12, taperWidth: 2, numCurves: 14, convexity: 0.85,
  exponent: 4, hasTail: true, tailThickness: 30, tailTipOffset: [-24, 92],
} });
if (!source) throw new Error("유효한 벡터 원본이 필요합니다.");

const printFrames = [{ trim: { x: 20, y: 20, width: 680, height: 980 }, bleed: 10, inner: null }];
type Feature = keyof typeof REQUIRED | "legacy";
function durable(feature: Feature, deleted = false, suffix = false): StudioCrdtHydrationState {
  const doc = new Y.Doc();
  try {
    const page = doc.getMap<unknown>("studio-page:page-a");
    doc.getMap<boolean>("studio-pages").set("page-a", true);
    for (const [key, value] of Object.entries({ id: "page-a", payloadVersion: 1, deleted: false,
      "prop:bg": "#ffffff", "prop:bgGrad": null, "prop:canvasH": 1080 })) page.set(key, value);
    const pageOrder = new Y.Map<unknown>(); pageOrder.set("pageId", "page-a"); pageOrder.set("active", true);
    doc.getArray<Y.Map<unknown>>("page-order").push([pageOrder]);
    const baseline = Y.encodeStateAsUpdate(doc), vector = Y.encodeStateVector(doc);
    if (feature === "print") { page.set("prop:printFrames", printFrames); page.set("deleted", deleted); }
    if (feature === "canvas") { page.set("prop:canvasW", 1920); page.set("deleted", deleted); }
    if (feature === "grade") { page.set("prop:grade", { brightness: 1.2, contrast: 1, saturation: 1, hue: 0, sepia: 0, grayscale: 0, vignette: 0 }); page.set("deleted", deleted); }
    if (feature === "vector" || feature === "frame") {
      const scene = doc.getMap<unknown>("scene-element:shape-a");
      doc.getMap<boolean>("scene-elements").set("shape-a", true);
      for (const [key, value] of Object.entries({ id: "shape-a", pageId: "page-a", layerId: "page-root", payloadVersion: 1,
        type: feature === "vector" ? "reference" : "frame", deleted })) scene.set(key, value);
      const props = { x: 20, y: 30, width: 240, height: 140, ...(feature === "vector"
        ? { rotation: 0, elementType: "image", src: "procedural-svg://shape-a", proceduralSvg: source }
        : { points: [0, 0, 240, 0, 120, 140], editableFrame: { version: 1, vertices: [
          { x: 0, y: 0, cornerRadius: 8 }, { x: 240, y: 0, cornerRadius: 8 }, { x: 120, y: 140, cornerRadius: 8 },
        ] } }) };
      for (const [key, value] of Object.entries(props)) scene.set(`prop:${key}`, value);
      const order = new Y.Map<unknown>();
      for (const [key, value] of Object.entries({ elementId: "shape-a", pageId: "page-a", layerId: "page-root", kind: "scene", active: true })) order.set(key, value);
      doc.getArray<Y.Map<unknown>>("stroke-order").push([order]);
    }
    return {
      snapshot: { workId: "work-a", snapshot: suffix ? baseline : Y.encodeStateAsUpdate(doc), compactedSequence: 1n, updatedAt: new Date(0) },
      updates: suffix ? [{ workId: "work-a", sequence: 2n, updateId: "authoring-update", actorUserId: "actor-a", payload: Y.encodeStateAsUpdate(doc, vector), createdAt: new Date(1) }] : [],
    };
  } finally { doc.destroy(); }
}
afterEach(() => { vi.clearAllMocks(); });

describe("REST 저장에서 아직 JSON에 반영되지 않은 편집 원본 보호", () => {
  it.each([
    ["canvas", false, false], ["vector", false, false], ["frame", false, false], ["print", false, false], ["grade", false, false],
    ["canvas", true, false], ["vector", true, false], ["frame", true, false], ["print", true, false], ["grade", true, false],
    ["canvas", false, true], ["vector", false, true], ["frame", false, true], ["print", false, true], ["grade", false, true],
  ] as const)("CRDT %s deleted=%s suffix=%s만 새 형식이어도 구 reader를 거절한다", async (feature, deleted, suffix) => {
    const stored = durable(feature, deleted, suffix);
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(stored);
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", legacy, null, []))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: [REQUIRED[feature]] } });
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", legacy, null, READERS))
      .resolves.toBeUndefined();
    expect(loadStudioCrdtDocumentInTransaction).toHaveBeenCalledTimes(2);
  });
  it("이전 JSON으로 버전을 복원할 때도 CRDT의 새 reader 요구를 검사한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("canvas", false, true));
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", legacy, legacy, [], true))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required" } });
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", legacy, legacy, READERS, true))
      .resolves.toBeUndefined();
  });
  it.each(["baseline", "candidate"] as const)("CRDT가 이전 형식이어도 %s의 기존 reader 검사를 유지한다", async (side) => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("legacy"));
    const modern = { ...legacy, pagesList: [{ ...legacy.pagesList[0], canvasW: 1920 }] };
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a",
      side === "candidate" ? modern : legacy, side === "baseline" ? modern : legacy, []))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required" } });
  });
  it("새 reader도 손상된 후보 대지와 원본을 저장하지 못한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("legacy"));
    const invalidWidth = { ...legacy, pagesList: [{ ...legacy.pagesList[0], canvasW: 5000 }] };
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", invalidWidth, legacy, READERS))
      .rejects.toThrow("대지 너비");
    const invalidSource = { ...legacy, pagesList: [{ ...legacy.pagesList[0], elements: [{ id: "bad", type: "image", proceduralSvg: source, src: "blob:lost-source" }] }] };
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", invalidSource, legacy, READERS))
      .rejects.toThrow("편집 원본");
  });
  it.each([
    { printFrames },
    { drawingAssist: { advanced: { rulers: [{ type: "concentric", ellipse: { ratio: 0.5, angleDeg: 25 } }] } } },
  ])("REST 원고에 새 인쇄 안내선이나 타원 자가 있으면 구 reader를 차단한다", async (feature) => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("legacy"));
    const modern = { ...legacy, pagesList: [{ ...legacy.pagesList[0], ...feature }] };
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", modern, legacy, READERS.filter((reader) => reader !== "print-guide.v1")))
      .rejects.toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: ["print-guide.v1"] } });
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", modern, legacy, READERS)).resolves.toBeUndefined();
  });
  it("새 편집 필드가 없는 기존 원고는 추가 capability 없이 저장한다", async () => {
    vi.mocked(loadStudioCrdtDocumentInTransaction).mockResolvedValue(durable("legacy"));
    await expect(assertStudioLegacyPigmentArchiveRestDocumentInTransaction(transaction, "work-a", legacy, legacy, []))
      .resolves.toBeUndefined();
  });
});

describe("JSON 원고의 글자 상자 reader 보호", () => {
  const reader = "studio-crdt-text-box-v1";
  it.each([
    { type: "text", textBackgroundEnabled: true },
    { type: "text", textBackgroundColor: "#ffffff" },
    { type: "text", textBackgroundAlpha: 0 },
    { type: "text", textBackgroundPaddingPx: 6 },
    { type: "text", textHorizontalRatio: 150 },
    { type: "bubble", textVerticalRatio: 50 },
    { type: "text", dynamicText: true },
    { type: "text", dynamicText: false },
    { type: "bubble", dynamicText: true },
    { type: "bubble", dynamicText: false },
  ])("구형 reader는 CRDT가 없는 원고의 $type 새 속성을 읽지 못한다", (element) => {
    const document = { ...legacy, pagesList: [{ ...legacy.pagesList[0], elements: [element] }] };
    try {
      assertStudioAuthoringReader(document, []);
      expect.unreachable("구형 reader로 새 글자 속성이 전달됐습니다.");
    } catch (error) {
      expect(error).toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: [reader] } });
    }
    expect(() => assertStudioAuthoringReader(document, [reader])).not.toThrow();
  });
  it("글자 상자 없는 기존 문서는 구 reader로 읽는다", () => {
    expect(() => assertStudioAuthoringReader({ pagesList: [{ elements: [{ type: "text", text: "대사" }] }] }, [])).not.toThrow();
  });
});

describe("글자 상자와 인쇄 안내선의 혼합 reader 보호", () => {
  const text = "studio-crdt-text-box-v1";
  const guide = "print-guide.v1";
  const ellipse = { advanced: { rulers: [{ type: "concentric", ellipse: { ratio: 0.5, angleDeg: 25 } }] } };

  it.each([{ printFrames }, { drawingAssist: ellipse }])("두 기능을 요구하는 JSON은 한 기능만 지원하는 reader에 전달하지 않는다", (feature) => {
    const document = { pagesList: [{ ...feature, elements: [{ type: "text", text: "대사", dynamicText: false }] }] };
    for (const capabilities of [[], [text], [guide]]) {
      try {
        assertStudioAuthoringReader(document, capabilities);
        expect.unreachable("새 기능을 모두 지원하지 않는 reader에 원고를 전달했습니다.");
      } catch (error) {
        expect(error).toMatchObject({ response: { code: "studio_authoring_reader_upgrade_required", requiredReaderCapabilities: [text, guide] } });
      }
    }
    expect(() => assertStudioAuthoringReader(document, [text, guide])).not.toThrow();
  });

  it("공동 편집 CRDT에서는 두 기능을 모두 유지한다", () => {
    const doc = new Y.Doc();
    try {
      doc.getMap("studio-page:p").set("prop:printFrames", printFrames);
      doc.getMap("scene-element:t").set("prop:dynamicText", false);
      expect(studioAuthoringCrdtRequiredReaders(doc)).toEqual([text, guide]);
    } finally {
      doc.destroy();
    }
  });
});
