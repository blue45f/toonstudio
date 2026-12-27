import { describe, expect, it, vi } from "vitest";
import { assertStudioAuthoringDocument, STUDIO_PRINT_GUIDE_CAPABILITY } from "@toonstudio/contracts/studio-authoring-reader";
import { parseStudioProceduralSvgRenderUri, studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { createDefaultStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { createDefaultEdProceduralBubbleParams } from "../lettering/studio-smart-editor-magic-suite";
import { buildSmartEditorBubbleAsset } from "../lettering/studio-smart-editor-insertion";
import { StudioCrdtDocument } from "./studio-crdt-document";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";
import { publishStudioCrdtSceneGraphDiff } from "./studio-crdt-scene-publisher";
import { reconcileStudioCrdtSceneGraphPages, studioCrdtElementToSceneElement } from "./studio-crdt-page-bridge";
import { applyStudioCrdtBg3dReaderUpdate, studioCrdtBg3dReaderMetadata, studioCrdtPeerSyncResponse } from "./studio-crdt-bg3d-reader-fence";
import { STUDIO_CRDT_PROTOCOL_VERSION } from "./studio-crdt-protocol";
import type { ImageEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

const CAPS = ["procedural-svg.v1", "authoring-geometry.v1"];
function pages(width = 1920, bubbleWidth = 240) {
  const asset = buildSmartEditorBubbleAsset({ ...createDefaultEdProceduralBubbleParams(), width: bubbleWidth });
  if (!asset.proceduralSvg) throw new Error("원본이 없습니다.");
  const image: ImageEl = { id: "editable-bubble", type: "image", x: 120, y: 80, width: 320, height: 200,
    rotation: 12, flipped: true, src: studioProceduralSvgRenderUri(asset.proceduralSvg), proceduralSvg: asset.proceduralSvg };
  return [{ id: "page-a", bg: "#ffffff", bgGrad: null, canvasW: width, canvasH: 1080, elements: [image] }];
}
function apply(source: StudioCrdtDocument, target: StudioCrdtDocument): void {
  const bytes = source.encodeStateAsUpdate(target.encodeStateVector());
  applyStudioCrdtBg3dReaderUpdate(target, bytes, studioCrdtBg3dReaderMetadata(source), "work-a", false,
    { isActive: () => true, apply: () => target.applyUpdate(bytes) });
}
function restorePages(document: StudioCrdtDocument): PageState[] {
  const baseline: PageState[] = [];
  return reconcileStudioCrdtSceneGraphPages(baseline, [], document.getSceneElements(), document.getPages()).pages;
}

describe("편집 원본과 가로 대지의 실제 CRDT 전달", () => {
  it("참조 파일이 없는 새 참여자도 SVG 원본과 1920×1080 페이지를 복원한다", () => {
    const author = new StudioCrdtDocument(), peer = new StudioCrdtDocument();
    try {
      const original = pages();
      publishStudioCrdtSceneGraphDiff(author, [], original);
      apply(author, peer);
      const restored = restorePages(peer);
      expect(restored[0]).toMatchObject({ canvasW: 1920, canvasH: 1080 });
      expect(restored[0]?.elements).toEqual(original[0]?.elements);
      expect(() => assertStudioAuthoringDocument({ pagesList: restored })).not.toThrow();
      const record = peer.getSceneElements()[0];
      if (!record) throw new Error("전달된 원본이 없습니다.");
      expect(record.payload.props.src).toBe("procedural-svg://editable-bubble");
      expect(studioCrdtElementToSceneElement(record)).toEqual(original[0]?.elements[0]);
    } finally { author.destroy(); peer.destroy(); }
  });
  it("원본 수정과 undo에 해당하는 역변경을 전달하고 삭제 이력에도 reader 요구를 보존한다", () => {
    const author = new StudioCrdtDocument(), peer = new StudioCrdtDocument();
    try {
      const first = pages(), edited = pages(1080, 360);
      publishStudioCrdtSceneGraphDiff(author, [], first); apply(author, peer);
      publishStudioCrdtSceneGraphDiff(author, first, edited); apply(author, peer);
      let result = restorePages(peer);
      expect(result[0]).toMatchObject({ canvasW: 1080 });
      const changed = result[0]?.elements[0];
      expect(changed && "src" in changed ? parseStudioProceduralSvgRenderUri(changed.src) : null).toMatchObject({ params: { width: 360 } });
      publishStudioCrdtSceneGraphDiff(author, edited, first); apply(author, peer);
      result = restorePages(peer);
      expect(result[0]?.elements).toEqual(first[0]?.elements);
      publishStudioCrdtSceneGraphDiff(author, first, first.map((page) => ({ ...page, elements: [] }))); apply(author, peer);
      expect(peer.getSceneElements()).toHaveLength(0);
      expect(studioCrdtBg3dReaderMetadata(peer).requiredReaderCapabilities).toEqual(CAPS);
    } finally { author.destroy(); peer.destroy(); }
  });
  it("지원하지 않는 peer에게 본문을 보내지 않고 요구 메타가 없는 수신을 적용 전에 거절한다", () => {
    const author = new StudioCrdtDocument(), peer = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(author, [], pages());
      const meta = studioCrdtBg3dReaderMetadata(author);
      expect(meta.requiredReaderCapabilities).toEqual(CAPS); expect(meta).not.toHaveProperty("artifactScope");
      expect(studioCrdtPeerSyncResponse({ document: author, workId: "work-a", transferId: "transfer", sequence: 1,
        request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "old-reader", stateVector: "AA==", readerCapabilities: ["bg3d-sixpass-bundle.v1"] } })).toBeNull();
      const applyUpdate = vi.fn(() => peer.applyUpdate(author.encodeStateAsUpdate()));
      expect(() => applyStudioCrdtBg3dReaderUpdate(peer, author.encodeStateAsUpdate(), {}, "work-a", true,
        { isActive: () => true, apply: applyUpdate })).toThrow(/최신 편집기/);
      expect(applyUpdate).not.toHaveBeenCalled(); expect(peer.getPages()).toEqual([]);
    } finally { author.destroy(); peer.destroy(); }
  });
  it("합성 폴더를 새로 건 증분은 요구 메타가 있어야 적용한다", () => {
    const author = new StudioCrdtDocument(), peer = new StudioCrdtDocument();
    const grouped = (extra: object) => [{ id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [], groups: [{ id: "cast", name: "인물", ...extra }] }];
    const compositePath = [{ id: "sheet", blendMode: "multiply" }];
    try {
      publishStudioCrdtSceneGraphDiff(author, [], grouped({})); apply(author, peer);
      expect(studioCrdtBg3dReaderMetadata(peer)).not.toHaveProperty("requiredReaderCapabilities");
      publishStudioCrdtSceneGraphDiff(author, grouped({}), grouped({ compositePath }));
      const bytes = author.encodeStateAsUpdate(peer.encodeStateVector()), applyUpdate = vi.fn(() => peer.applyUpdate(bytes));
      const receive = (meta: ReturnType<typeof studioCrdtBg3dReaderMetadata>) =>
        applyStudioCrdtBg3dReaderUpdate(peer, bytes, meta, "work-a", false, { isActive: () => true, apply: applyUpdate });
      expect(() => receive({})).toThrow(/최신 편집기/);
      expect(applyUpdate).not.toHaveBeenCalled();
      receive(studioCrdtBg3dReaderMetadata(author));
      expect(peer.getLayerGroup("page-a", "cast")?.payload.props).toMatchObject({ compositePath });
    } finally { author.destroy(); peer.destroy(); }
  });
  it("부모보다 먼저 도착한 원본 변경도 복원과 중계에서 요구 capability를 유지한다", () => {
    const author = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const before = pages(); publishStudioCrdtSceneGraphDiff(author, [], before);
      const parent = author.encodeStateAsUpdate(), vector = author.encodeStateVector();
      publishStudioCrdtSceneGraphDiff(author, before, pages(1920, 360));
      const child = author.encodeStateAsUpdate(vector), meta = studioCrdtBg3dReaderMetadata(author);
      applyStudioCrdtBg3dReaderUpdate(receiver, child, meta, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) });
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).not.toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual(CAPS);
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, parent, {}, "work-a", true,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toThrow();
      applyStudioCrdtBg3dReaderUpdate(receiver, parent, meta, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) });
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).toBeNull();
      expect(receiver.getSceneElements()[0]?.payload.props.proceduralSvg).toMatchObject({ params: { width: 360 } });
    } finally { author.destroy(); receiver.destroy(); }
  });
});


describe("인쇄 안내선 및 타원 자의 요구 메타 누락", () => {
  const plain: PageState = { id: "page-a", bg: "#fff", bgGrad: null, canvasH: 1080, elements: [] };
  const before = [plain];
  const viewport = { canvasWidth: 720, canvasHeight: 1080 };
  const assist = createDefaultStudioDrawingAssistDocument(viewport);
  const ruler = { ...createStudioAdvancedRulerOfType("concentric", { ...viewport, id: "ruler", name: "자" }), ellipse: { ratio: 0.5, angleDeg: 25 } };
  const cases = [
    { printFrames: [{ trim: { x: 20, y: 20, width: 680, height: 980 }, bleed: 10, inner: null }] },
    { drawingAssist: { ...assist, advanced: { ...assist.advanced, rulers: [ruler] } } },
  ] satisfies Partial<PageState>[];
  it.each(cases)("보존된 기능이 없는 peer의 새로운 변경도 메타 없이는 적용하지 않는다", extra => {
    const author = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(author, [], before); apply(author, receiver);
      publishStudioCrdtSceneGraphDiff(author, before, [{ ...plain, ...extra }]);
      const bytes = author.encodeStateAsUpdate(receiver.encodeStateVector());
      const meta = studioCrdtBg3dReaderMetadata(author);
      expect(meta.requiredReaderCapabilities).toEqual([STUDIO_PRINT_GUIDE_CAPABILITY]);
      const applyUpdate = vi.fn(() => receiver.applyUpdate(bytes));
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, bytes, {}, "work-a", true,
        { isActive: () => true, apply: applyUpdate })).toThrow("최신 편집기");
      expect(applyUpdate).not.toHaveBeenCalled();
      applyStudioCrdtBg3dReaderUpdate(receiver, bytes, meta, "work-a", true, { isActive: () => true, apply: applyUpdate });
      expect(restorePages(receiver)[0]).toMatchObject(extra);
    } finally { author.destroy(); receiver.destroy(); }
  });
  it.each(cases)("부모 없이 먼저 도착한 변경과 구 peer 동기화를 막는다", extra => {
    const author = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const next = [{ ...plain, ...extra }];
      publishStudioCrdtSceneGraphDiff(author, [], before);
      publishStudioCrdtSceneGraphDiff(author, before, next);
      const parent = author.encodeStateAsUpdate(), vector = author.encodeStateVector();
      const changedRuler = { ...ruler, ellipse: { ratio: 0.6, angleDeg: 25 } };
      const changed: PageState[] = [{ ...plain, ...extra, ...(extra.printFrames
        ? { printFrames: [{ ...extra.printFrames[0]!, bleed: 12 }] }
        : { drawingAssist: { ...assist, advanced: { ...assist.advanced, rulers: [changedRuler] } } }) }];
      publishStudioCrdtSceneGraphDiff(author, next, changed);
      const child = author.encodeStateAsUpdate(vector), meta = studioCrdtBg3dReaderMetadata(author);
      expect(studioCrdtPeerSyncResponse({ document: author, workId: "work-a", transferId: "transfer", sequence: 1,
        request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "old-reader", stateVector: "AA==", readerCapabilities: CAPS } })).toBeNull();
      const applyChild = vi.fn(() => receiver.applyUpdate(child));
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, child, {}, "work-a", true,
        { isActive: () => true, apply: applyChild })).toThrow("최신 편집기");
      expect(applyChild).not.toHaveBeenCalled();
      applyStudioCrdtBg3dReaderUpdate(receiver, child, meta, "work-a", false,
        { isActive: () => true, apply: applyChild });
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).not.toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([STUDIO_PRINT_GUIDE_CAPABILITY]);
      const applyParent = vi.fn(() => receiver.applyUpdate(parent));
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, parent, {}, "work-a", true,
        { isActive: () => true, apply: applyParent })).toThrow();
      expect(applyParent).not.toHaveBeenCalled();
      applyStudioCrdtBg3dReaderUpdate(receiver, parent, meta, "work-a", false,
        { isActive: () => true, apply: applyParent });
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).toBeNull();
      expect(restorePages(receiver)[0]).toMatchObject(changed[0]!);
    } finally { author.destroy(); receiver.destroy(); }
  });
  it("저장본만의 안내선 초기화 표식도 요구 메타가 필요하다", () => {
    const author = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(author, [], before); apply(author, receiver);
      const oldSaved = [{ ...plain, ...cases[0] }];
      publishStudioCrdtSceneGraphDiff(author, oldSaved, before);
      const bytes = author.encodeStateAsUpdate(receiver.encodeStateVector());
      const meta = studioCrdtBg3dReaderMetadata(author);
      expect(meta.requiredReaderCapabilities).toEqual([STUDIO_PRINT_GUIDE_CAPABILITY]);
      const applyUpdate = vi.fn(() => receiver.applyUpdate(bytes));
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, bytes, {}, "work-a", true,
        { isActive: () => true, apply: applyUpdate })).toThrow("최신 편집기");
      expect(applyUpdate).not.toHaveBeenCalled();
      applyStudioCrdtBg3dReaderUpdate(receiver, bytes, meta, "work-a", true, { isActive: () => true, apply: applyUpdate });
      expect(receiver.getPages()[0]?.unsetProps).toContain("printFrames");
    } finally { author.destroy(); receiver.destroy(); }
  });

  it("일반 원형 자는 기존 reader 본문 경로와 호환한다", () => {
    const author = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(author, [], before); apply(author, receiver);
      const circular = createStudioAdvancedRulerOfType("concentric", { ...viewport, id: "circle", name: "원형 자" });
      const drawingAssist = { ...assist, advanced: { ...assist.advanced, rulers: [circular] } };
      publishStudioCrdtSceneGraphDiff(author, before, [{ ...plain, drawingAssist }]);
      expect(studioCrdtBg3dReaderMetadata(author).requiredReaderCapabilities).toBeUndefined();
      apply(author, receiver);
      expect(restorePages(receiver)[0]?.drawingAssist?.advanced.rulers[0]).toMatchObject({ id: "circle", type: "concentric" });
    } finally { author.destroy(); receiver.destroy(); }
  });

  it("로컬 전용 인쇄 안내선이 있어도 메타 없는 평문 권위 서버 동기화는 허용하고 새 안내선 수신은 거부한다", () => {
    const localDoc = new StudioCrdtDocument(), serverPlainDoc = new StudioCrdtDocument(), serverGuideDoc = new StudioCrdtDocument();
    try {
      publishStudioCrdtSceneGraphDiff(localDoc, [], [{ ...plain, ...cases[0] }]);
      publishStudioCrdtSceneGraphDiff(serverPlainDoc, [], [{ id: "page-server", bg: "#fff", bgGrad: null, canvasH: 1080, elements: [] }]);
      const plainBytes = serverPlainDoc.encodeStateAsUpdate();
      expect(applyStudioCrdtBg3dReaderUpdate(localDoc, plainBytes, {}, "work-a", true,
        { isActive: () => true, apply: () => localDoc.applyUpdate(plainBytes) })).toBeNull();

      publishStudioCrdtSceneGraphDiff(serverGuideDoc, [], [{ id: "page-server-guide", bg: "#fff", bgGrad: null, canvasH: 1080, ...cases[0], elements: [] }]);
      const guideBytes = serverGuideDoc.encodeStateAsUpdate();
      expect(() => applyStudioCrdtBg3dReaderUpdate(localDoc, guideBytes, {}, "work-a", true,
        { isActive: () => true, apply: () => localDoc.applyUpdate(guideBytes) })).toThrow("최신 편집기");
    } finally { localDoc.destroy(); serverPlainDoc.destroy(); serverGuideDoc.destroy(); }
  });

});
