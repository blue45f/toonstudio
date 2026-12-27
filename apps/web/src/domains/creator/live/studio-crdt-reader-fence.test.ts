import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBg3dBundleProjectFixture, createBg3dBundleTestAuthority } from "../bg3d/studio-bg3d-bundle-project.test-fixture";
import * as product from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-product-authority";
import * as line from "../workspace/linked-3d-pass-product-authority";
import { StudioCrdtDocument } from "./studio-crdt-document";
import { StudioCrdtRoomBinding } from "./studio-crdt-room-binding";
import { FakeRoom } from "./studio-crdt-room-binding.test-support";
import { publishStudioCrdtSceneGraphDiff, publishStudioCrdtDrawGraphDiff } from "./studio-crdt-scene-publisher";
import { StudioMemoryBroadcastHub, StudioBroadcastChannelTransport } from "./studio-live-collaboration-transport";
import { StudioCrdtLocalReaderFence } from "./studio-crdt-local-reader-fence";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";
import { applyStudioCrdtBg3dReaderUpdate, applyStudioCrdtBg3dSyncResponse, studioCrdtBg3dReaderMetadata, studioCrdtPeerSyncResponse, studioCrdtBg3dPublishedRequest } from "./studio-crdt-bg3d-reader-fence";
import { createStudioCrdtLocalWireMessage, encodeStudioCrdtUpdate, parseStudioCrdtLocalWireMessage, STUDIO_CRDT_PROTOCOL_VERSION,
  type StudioCrdtTransportMessage } from "./studio-crdt-protocol";
import type { StudioLiveRoom } from "./studio-live-collaboration-room";
import { createStudioScopedWriteFixture } from "../team-collab/studio-scoped-write.test-fixture";

const CAP = "bg3d-sixpass-bundle.v1";
const meta = { readerCapabilities: [CAP], requiredReaderCapabilities: [CAP], artifactScope: "origin" as const };
const update = { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", updateId: "00000000-0000-4000-8000-000000000004", serverSequence: "0", update: "AAA=" };
const message = { kind: "update" as const, workId: "work-a", senderSessionId: "alice", targetSessionId: null, payload: update };

describe("archive 없는 v7 보존 획 reader 경계", () => {
  const preserved = "legacy-pigment-preservation.v1";
  function pages(preserve: boolean) {
    return [{ id: "page-a", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [{ id: "draw-a", type: "draw" as const,
      points: [0, 0, 7, 8], stroke: "#000000", strokeWidth: 2,
      ...(preserve ? { colorizeMaskEnabled: false } : {}) }] }];
  }
  it("raw v7과 삭제 이력의 요구 capability를 광고하고 구 peer의 sync를 본문 없이 거부한다", () => {
    const source = new StudioCrdtDocument();
    try {
      publishStudioCrdtDrawGraphDiff(source, [], pages(true));
      for (const deleted of [false, true]) {
        if (deleted) source.deleteStroke("draw-a");
        const metadata = studioCrdtBg3dReaderMetadata(source);
        expect(metadata.requiredReaderCapabilities).toEqual([preserved]); expect(metadata).not.toHaveProperty("artifactScope");
        const input = { document: source, workId: "work-a", transferId: "transfer", sequence: 1,
          request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "sync-a", stateVector: "AA==", readerCapabilities: [CAP] } };
        expect(studioCrdtPeerSyncResponse(input)).toBeNull();
        expect(studioCrdtPeerSyncResponse({ ...input, request: { ...input.request, readerCapabilities: [CAP, preserved] } }))
          .toMatchObject({ requiredReaderCapabilities: [preserved] });
      }
    } finally { source.destroy(); }
  });
  it("부모 key가 생략된 v1→v7 증분도 실제 적용 전에 요구 메타를 확인한다", () => {
    const source = new StudioCrdtDocument(), target = new StudioCrdtDocument();
    try {
      publishStudioCrdtDrawGraphDiff(source, [], pages(false)); target.applyUpdate(source.encodeStateAsUpdate());
      const vector = target.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, pages(false), pages(true));
      expect(source.getStroke("draw-a")?.payload.version).toBe(7);
      const bytes = source.encodeStateAsUpdate(vector), apply = vi.fn(() => target.applyUpdate(bytes));
      expect(() => applyStudioCrdtBg3dReaderUpdate(target, bytes, {}, "work-a", false, { isActive: () => true, apply })).toThrow(/reader/);
      expect(apply).not.toHaveBeenCalled(); expect(target.getStroke("draw-a")?.payload.version).toBe(1);
      expect(applyStudioCrdtBg3dReaderUpdate(target, bytes, studioCrdtBg3dReaderMetadata(source), "work-a", false,
        { isActive: () => true, apply })).toBeNull();
      expect(target.getStroke("draw-a")?.payload).toMatchObject({ version: 7, extensions: { colorizeMaskEnabled: false } });
    } finally { source.destroy(); target.destroy(); }
  });
  it("일반 좌표값 7은 v7 요구로 오인하지 않고 기존 동기 적용을 유지한다", () => {
    const source = new StudioCrdtDocument(), target = new StudioCrdtDocument();
    try {
      publishStudioCrdtDrawGraphDiff(source, [], pages(false)); const bytes = source.encodeStateAsUpdate();
      expect(applyStudioCrdtBg3dReaderUpdate(target, bytes, {}, "work-a", false,
        { isActive: () => true, apply: () => target.applyUpdate(bytes) })).toBeNull();
      expect(target.getStroke("draw-a")?.payload.version).toBe(1);
    } finally { source.destroy(); target.destroy(); }
  });
  it.each([false, true])("sender 광고 없는 요구 계약은 authoritative=%s일 때 서버 응답으로만 받는다", (authoritative) => {
    const source = new StudioCrdtDocument(), target = new StudioCrdtDocument();
    try {
      publishStudioCrdtDrawGraphDiff(source, [], pages(true)); const bytes = source.encodeStateAsUpdate();
      const apply = () => applyStudioCrdtBg3dReaderUpdate(target, bytes, { requiredReaderCapabilities: [preserved] }, "work-a", authoritative,
        { isActive: () => true, apply: () => target.applyUpdate(bytes) });
      if (authoritative) { expect(apply()).toBeNull(); expect(target.getStroke("draw-a")?.payload.version).toBe(7); }
      else { expect(apply).toThrow(/reader/); expect(target.getStrokes()).toEqual([]); }
    } finally { source.destroy(); target.destroy(); }
  });
  it("로컬 봉투도 BG3D만 지원하는 광고와 요구 메타 없는 구 update를 거부한다", () => {
    const fence = new StudioCrdtLocalReaderFence("work-a", "alice", () => {});
    const metadata = { readerCapabilities: [CAP, preserved], requiredReaderCapabilities: [preserved] };
    expect(fence.decorate({ ...message, payload: { ...update, ...metadata } })).toMatchObject(metadata);
    const request = createStudioCrdtLocalWireMessage({ kind: "sync-request", workId: "work-a", senderSessionId: "old", targetSessionId: null,
      payload: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "sync-old", stateVector: "AA==" } });
    fence.receiveAdvertisement({ brand: "toonspectrum:studio-crdt-readers:v1", workId: "work-a", senderSessionId: "old", readerCapabilities: [CAP] });
    expect(fence.accept(request)).toBeNull();
    expect(fence.accept(createStudioCrdtLocalWireMessage({ ...message, senderSessionId: "old" }))).toBeNull();
  });
  it("부모보다 먼저 받은 v7도 수신 전에 검사하고 sender metadata·peer sync에서 구 광고를 차단한다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument(), relay = new StudioCrdtDocument();
    try {
      publishStudioCrdtDrawGraphDiff(source, [], pages(false)); const parent = source.encodeStateAsUpdate(), vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, pages(false), pages(true)); const child = source.encodeStateAsUpdate(vector);
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, child, {}, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toThrow(/reader/);
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).toBeNull();
      // 저장 복구 등으로 이미 존재하는 pending 원본도 송신 시 요구 메타를 잃지 않는다.
      relay.applyUpdate(child); expect(asStudioCrdtDocumentHost(relay).doc.store.pendingStructs).not.toBeNull();
      const metadata = studioCrdtBg3dReaderMetadata(relay);
      expect(metadata.requiredReaderCapabilities).toEqual([preserved]);
      expect(studioCrdtBg3dPublishedRequest(relay, update)).toMatchObject({ requiredReaderCapabilities: [preserved] });
      const request = { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "pending-sync", stateVector: "AA==", readerCapabilities: [CAP] };
      expect(studioCrdtPeerSyncResponse({ document: relay, request, workId: "work-a", transferId: "pending", sequence: 1 })).toBeNull();
      expect(studioCrdtPeerSyncResponse({ document: relay, request: { ...request, readerCapabilities: [CAP, preserved] }, workId: "work-a", transferId: "pending", sequence: 1 }))
        .toMatchObject({ requiredReaderCapabilities: [preserved] });
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, { requiredReaderCapabilities: [preserved] }, "work-a", true,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, parent, {}, "work-a", true,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toThrow(/reader/);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, parent, { requiredReaderCapabilities: [preserved] }, "work-a", true,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toBeNull();
      expect(receiver.getStroke("draw-a")?.payload).toMatchObject({ version: 7, extensions: { colorizeMaskEnabled: false } });
    } finally { source.destroy(); receiver.destroy(); relay.destroy(); }
  });
  it("일반 v1 pending의 좌표·JSON 숫자 7은 old peer와 교환하고 부모 도착 뒤 정상 해석한다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const before = pages(false); publishStudioCrdtDrawGraphDiff(source, [], before);
      const parent = source.encodeStateAsUpdate(), vector = source.encodeStateVector();
      const after = before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element,
        strokeWidth: 7, shapeParams: { ordinaryValue: 7 } })) }));
      publishStudioCrdtDrawGraphDiff(source, before, after); const child = source.encodeStateAsUpdate(vector);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, {}, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toBeNull();
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).not.toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      expect(studioCrdtPeerSyncResponse({ document: receiver,
        request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "plain-sync", stateVector: "AA==", readerCapabilities: [CAP] },
        workId: "work-a", transferId: "plain", sequence: 1 })).not.toBeNull();
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, parent, {}, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toBeNull();
      expect(receiver.getStroke("draw-a")?.payload).toMatchObject({ version: 1, strokeWidth: 7, shapeParams: { ordinaryValue: 7 } });
    } finally { source.destroy(); receiver.destroy(); }
  });
  it("색상뿐인 pending도 검증해 받은 요구를 apply 중 재전파·현대 peer 전달·후속 입장에 유지한다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument(), forward = new StudioCrdtDocument(), old = new StudioCrdtDocument();
    try {
      const before = pages(true); publishStudioCrdtDrawGraphDiff(source, [], before); const vector = source.encodeStateVector();
      const after = before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) }));
      publishStudioCrdtDrawGraphDiff(source, before, after); const child = source.encodeStateAsUpdate(vector);
      const metadata = studioCrdtBg3dReaderMetadata(source);
      let duringApply: ReturnType<typeof studioCrdtBg3dReaderMetadata> | undefined;
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false, { isActive: () => true, apply: () => {
        receiver.applyUpdate(child); duringApply = studioCrdtBg3dReaderMetadata(receiver);
      } })).toBeNull();
      expect(asStudioCrdtDocumentHost(receiver).doc.store.pendingStructs).not.toBeNull();
      expect(duringApply?.requiredReaderCapabilities).toEqual([preserved]);
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
      const request = { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "color-sync", stateVector: "AA==", readerCapabilities: [CAP] };
      expect(studioCrdtPeerSyncResponse({ document: receiver, request, workId: "work-a", transferId: "color", sequence: 1 })).toBeNull();
      const response = studioCrdtPeerSyncResponse({ document: receiver, request: { ...request, readerCapabilities: [CAP, preserved] }, workId: "work-a", transferId: "color", sequence: 1 });
      if (!response) throw new Error("현대 reader의 전달 응답이 없습니다.");
      expect(applyStudioCrdtBg3dSyncResponse(forward, response, "work-a", false,
        { isActive: () => true, apply: () => forward.applySyncResponse(response) })).toBeNull();
      expect(studioCrdtBg3dReaderMetadata(forward).requiredReaderCapabilities).toEqual([preserved]);
      asStudioCrdtDocumentHost(old).doc.getMap("metadata").set("normal", true); const oldUpdate = old.encodeStateAsUpdate();
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, oldUpdate, { readerCapabilities: [CAP] }, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(oldUpdate) })).toThrow(/reader/);
      expect(asStudioCrdtDocumentHost(receiver).doc.getMap("metadata").get("normal")).toBeUndefined();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
    } finally { source.destroy(); receiver.destroy(); forward.destroy(); old.destroy(); }
  });
  it("거절·실패·obsolete apply는 받은 요구를 문서에 남기지 않는다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const before = pages(true); publishStudioCrdtDrawGraphDiff(source, [], before); const vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      const child = source.encodeStateAsUpdate(vector), metadata = studioCrdtBg3dReaderMetadata(source);
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, child, { requiredReaderCapabilities: ["future-reader.v2"] }, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toThrow();
      expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false,
        { isActive: () => true, apply: () => { throw new Error("apply 실패 대조"); } })).toThrow("apply 실패 대조");
      expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      let checks = 0; const apply = vi.fn(() => receiver.applyUpdate(child));
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false,
        { isActive: () => ++checks === 1, apply })).toBeNull();
      expect(apply).not.toHaveBeenCalled(); expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
    } finally { source.destroy(); receiver.destroy(); }
  });
  it.each([false, true])("관측자 예외 뒤 실제 반영된 색상 pending은 중복=%s라도 요구를 유지한다", (duplicate) => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    const doc = asStudioCrdtDocumentHost(receiver).doc;
    const failObserver = () => { throw new Error("수신 관측자 실패 대조"); };
    try {
      const before = pages(true); publishStudioCrdtDrawGraphDiff(source, [], before);
      const parent = source.encodeStateAsUpdate(), vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page,
        elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      const child = source.encodeStateAsUpdate(vector), metadata = studioCrdtBg3dReaderMetadata(source);
      if (duplicate) receiver.applyUpdate(child);
      const previousPending = doc.store.pendingStructs?.update, snapshot = receiver.encodeStateAsUpdate(), stateVector = receiver.encodeStateVector();
      expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      doc.on("afterTransaction", failObserver);
      try {
        expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false,
          { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toThrow("수신 관측자 실패 대조");
      } finally { doc.off("afterTransaction", failObserver); }
      expect(doc.store.pendingStructs).not.toBeNull();
      expect(doc.store.pendingStructs?.update).not.toBe(previousPending);
      expect(receiver.encodeStateVector()).toEqual(stateVector);
      if (duplicate) expect(receiver.encodeStateAsUpdate()).toEqual(snapshot);
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
      const request = { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "observer-sync", stateVector: "AA==", readerCapabilities: [CAP] };
      expect(studioCrdtPeerSyncResponse({ document: receiver, request, workId: "work-a", transferId: "observer", sequence: 1 })).toBeNull();
      expect(studioCrdtPeerSyncResponse({ document: receiver, request: { ...request, readerCapabilities: [CAP, preserved] },
        workId: "work-a", transferId: "observer", sequence: 1 })).toMatchObject({ requiredReaderCapabilities: [preserved] });
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, parent, metadata, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toBeNull();
      expect(doc.store.pendingStructs).toBeNull();
      expect(receiver.getStroke("draw-a")?.payload).toMatchObject({ version: 7, stroke: "#abcdef", extensions: { colorizeMaskEnabled: false } });
    } finally { doc.off("afterTransaction", failObserver); source.destroy(); receiver.destroy(); }
  });
  it("적용 전 예외는 기존 정상 pending의 바이트와 요구 없는 상태를 유지한다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument(), preservedSource = new StudioCrdtDocument();
    try {
      const before = pages(false); publishStudioCrdtDrawGraphDiff(source, [], before); const vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page,
        elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      receiver.applyUpdate(source.encodeStateAsUpdate(vector));
      const doc = asStudioCrdtDocumentHost(receiver).doc, pending = doc.store.pendingStructs?.update;
      const snapshot = receiver.encodeStateAsUpdate();
      expect(pending).toBeDefined(); expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      publishStudioCrdtDrawGraphDiff(preservedSource, [], pages(true));
      expect(() => applyStudioCrdtBg3dReaderUpdate(receiver, preservedSource.encodeStateAsUpdate(), studioCrdtBg3dReaderMetadata(preservedSource), "work-a", false,
        { isActive: () => true, apply: () => { throw new Error("본문 적용 전 실패 대조"); } })).toThrow("본문 적용 전 실패 대조");
      expect(doc.store.pendingStructs?.update).toBe(pending); expect(receiver.encodeStateAsUpdate()).toEqual(snapshot);
      expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      expect(studioCrdtPeerSyncResponse({ document: receiver, workId: "work-a", transferId: "unchanged", sequence: 1,
        request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "unchanged-sync", stateVector: "AA==", readerCapabilities: [CAP] } })).not.toBeNull();
    } finally { source.destroy(); receiver.destroy(); preservedSource.destroy(); }
  });
  it("과잉 요구로 받은 정상 v6 pending이 풀리면 기억을 해제해 old peer를 영구 차단하지 않는다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const before = pages(false).map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element,
        brushEnginePrograms: { version: 1 as const, oil: { bristlePhysics: false, bristleLoadDynamics: false, impastoRelief: false } } })) }));
      publishStudioCrdtDrawGraphDiff(source, [], before); const parent = source.encodeStateAsUpdate(), vector = source.encodeStateVector();
      expect(source.getStroke("draw-a")?.payload.version).toBe(6);
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      const child = source.encodeStateAsUpdate(vector);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, { readerCapabilities: [CAP, preserved], requiredReaderCapabilities: [preserved] }, "work-a", false,
        { isActive: () => true, apply: () => receiver.applyUpdate(child) })).toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, parent, {}, "work-a", true,
        { isActive: () => true, apply: () => receiver.applyUpdate(parent) })).toBeNull();
      expect(receiver.getStroke("draw-a")?.payload.version).toBe(6); expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      expect(studioCrdtPeerSyncResponse({ document: receiver,
        request: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "v6-sync", stateVector: "AA==", readerCapabilities: [CAP] },
        workId: "work-a", transferId: "v6", sequence: 1 })).not.toBeNull();
    } finally { source.destroy(); receiver.destroy(); }
  });
  it("apply가 false로 본문 생략을 알리면 기존 정상 pending에 새 요구를 남기지 않는다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument(), preservedSource = new StudioCrdtDocument();
    try {
      const before = pages(false).map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element,
        brushEnginePrograms: { version: 1 as const, oil: { bristlePhysics: false, bristleLoadDynamics: false, impastoRelief: false } } })) }));
      publishStudioCrdtDrawGraphDiff(source, [], before); const vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      receiver.applyUpdate(source.encodeStateAsUpdate(vector));
      const doc = asStudioCrdtDocumentHost(receiver).doc;
      expect(doc.store.pendingStructs).not.toBeNull(); expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
      const pending = doc.store.pendingStructs?.update.slice(), snapshot = receiver.encodeStateAsUpdate();
      publishStudioCrdtDrawGraphDiff(preservedSource, [], pages(true));
      const apply = vi.fn(() => false);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, preservedSource.encodeStateAsUpdate(), studioCrdtBg3dReaderMetadata(preservedSource), "work-a", false,
        { isActive: () => true, apply })).toBeNull();
      expect(apply).toHaveBeenCalledOnce(); expect(receiver.encodeStateAsUpdate()).toEqual(snapshot);
      expect(doc.store.pendingStructs?.update).toEqual(pending); expect(studioCrdtBg3dReaderMetadata(receiver)).toEqual({});
    } finally { source.destroy(); receiver.destroy(); preservedSource.destroy(); }
  });
  it("실제 중복 적용은 state vector가 같아도 정당한 pending 요구를 유지한다", () => {
    const source = new StudioCrdtDocument(), receiver = new StudioCrdtDocument();
    try {
      const before = pages(true); publishStudioCrdtDrawGraphDiff(source, [], before); const vector = source.encodeStateVector();
      publishStudioCrdtDrawGraphDiff(source, before, before.map((page) => ({ ...page, elements: page.elements.map((element) => ({ ...element, stroke: "#abcdef" })) })));
      const child = source.encodeStateAsUpdate(vector), metadata = studioCrdtBg3dReaderMetadata(source);
      const apply = () => { receiver.applyUpdate(child); return true; };
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false, { isActive: () => true, apply })).toBeNull();
      const state = receiver.encodeStateAsUpdate(), stateVector = receiver.encodeStateVector();
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false, { isActive: () => true, apply })).toBeNull();
      expect(receiver.encodeStateAsUpdate()).toEqual(state); expect(receiver.encodeStateVector()).toEqual(stateVector);
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
      expect(applyStudioCrdtBg3dReaderUpdate(receiver, child, metadata, "work-a", false,
        { isActive: () => true, apply: () => false })).toBeNull();
      expect(studioCrdtBg3dReaderMetadata(receiver).requiredReaderCapabilities).toEqual([preserved]);
    } finally { source.destroy(); receiver.destroy(); }
  });
});

describe("구 reader와 신규 6패스 reader 경계", () => {
  it("일반 v8 메시지 키는 유지하고 새 기능 봉투는 구 exact-key reader가 거절한다", () => {
    const fence = new StudioCrdtLocalReaderFence("work-a", "alice", () => {});
    expect(fence.decorate(message)).toEqual(createStudioCrdtLocalWireMessage(message));
    const feature = fence.decorate({ ...message, payload: { ...update, ...meta } });
    expect(parseStudioCrdtLocalWireMessage(feature)).not.toBeNull();
    const oldKeys = ["brand", "kind", "payload", "protocolVersion", "senderSessionId", "targetSessionId", "workId"].sort();
    expect(Object.keys(feature).sort()).not.toEqual(oldKeys);
    expect(feature).toMatchObject(meta);
    expect(fence.decorate(message)).toMatchObject(meta);
  });
  it("retained 문서는 old update·sync를 거부하고 별도 reader 광고를 한 새 peer의 sync만 허용한다", () => {
    const fence = new StudioCrdtLocalReaderFence("work-a", "alice", () => {});
    fence.decorate({ ...message, payload: { ...update, ...meta } });
    expect(fence.accept(createStudioCrdtLocalWireMessage({ ...message, senderSessionId: "old-peer" }))).toBeNull();
    const request = createStudioCrdtLocalWireMessage({ kind: "sync-request", workId: "work-a", senderSessionId: "new-peer", targetSessionId: null,
      payload: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "sync-1", stateVector: "AA==" } });
    expect(fence.accept(request)).toBeNull();
    expect(fence.receiveAdvertisement({ brand: "toonspectrum:studio-crdt-readers:v1", workId: "work-a", senderSessionId: "new-peer", readerCapabilities: [CAP] })).toBe(true);
    expect(fence.accept(request)).toMatchObject({ payload: { readerCapabilities: [CAP] } });
  });
});

describe("실제 binding의 native 본문 입장 전 CRDT 교체 차단", () => {
  beforeEach(() => vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() }))));
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  async function setup(missing: boolean, scoped?: ReturnType<typeof createStudioScopedWriteFixture>) {
    const f = await createBg3dBundleProjectFixture(missing), source = new StudioCrdtDocument(), target = new StudioCrdtDocument(), empty = new StudioCrdtDocument();
    publishStudioCrdtSceneGraphDiff(source, [], f.project.pagesList);
    vi.spyOn(product, "acquireStudioBg3dSixPassBundleProductAuthority").mockResolvedValue(missing ? createBg3dBundleTestAuthority() : f.authority);
    vi.spyOn(product, "runStudioBg3dSixPassBundleMutationExclusive").mockImplementation(async <T>(_scope: string, task: () => Promise<T>) => await task());
    vi.spyOn(line, "acquireStudioLinked3dPassProductAuthority").mockResolvedValue(f.authority);
    const room = new FakeRoom(empty, "local"), statuses: { state: string }[] = [];
    if (scoped) room.workId = scoped.authority.workId;
    const binding = new StudioCrdtRoomBinding({ document: target, room: room as unknown as StudioLiveRoom, canEdit: false,
      scopedWrite: scoped?.authority, onStatus: (status) => statuses.push(status) });
    await binding.start();
    const send = (metadata: typeof meta | Record<string, never>) => {
      const event: StudioCrdtTransportMessage = { type: "update", senderSessionId: "peer", update: { ...update,
        workId: room.workId, update: encodeStudioCrdtUpdate(source.encodeStateAsUpdate()), ...metadata } };
      for (const listener of room.crdtListeners) listener(event);
    };
    return { f, source, target, empty, binding, statuses, send, close: () => { binding.close(); source.destroy(); target.destroy(); empty.destroy(); } };
  }
  it("새 native 영수증 없는 feature 업데이트와 marker 없는 old 업데이트는 실제 Y 문서에 들어가지 않는다", async () => {
    const f = await setup(true);
    try {
      f.send({}); await vi.waitFor(() => expect(f.statuses.at(-1)?.state).toBe("error")); expect(f.target.getSceneElements()).toEqual([]);
      f.send(meta); await vi.waitFor(() => expect(f.statuses.filter((entry) => entry.state === "error")).toHaveLength(2));
      expect(f.target.getSceneElements()).toEqual([]); expect(f.target.getPages()).toEqual([]);
    } finally { f.close(); }
  });
  it("7본문·manifest native 입장이 끝난 후 실제 Y 문서에 여섯 역할을 한 번 적용한다", async () => {
    const f = await setup(false);
    try {
      f.send(meta); expect(f.target.getSceneElements()).toEqual([]);
      await vi.waitFor(() => expect(f.target.getSceneElements()).toHaveLength(6));
      expect(f.target.getPages()[0].bg3dLtBundleReferences?.active["bundle-1"]).toBe("rev-1");
      expect(f.statuses.filter((entry) => entry.state === "error")).toEqual([]);
    } finally { f.close(); }
  });
  it("native 본문 입장 뒤에만 현재 room의 여섯 역할·그룹을 권한의 실재 ID로 조회한다", async () => {
    const scoped = createStudioScopedWriteFixture(); scoped.choose();
    const f = await setup(false, scoped);
    const page = f.f.project.pagesList[0];
    try {
      for (const element of page.elements) expect(scoped.authority.hasCurrentLiveEntity("element", element.id)).toBe(false);
      f.send(meta);
      await vi.waitFor(() => expect(f.target.getSceneElements()).toHaveLength(6));
      for (const element of page.elements) {
        expect(scoped.authority.hasCurrentLiveEntity("element", element.id)).toBe(true);
        expect(scoped.authority.hasCurrentLiveEntity("element", element.id, "target-2")).toBe(false);
      }
      expect(scoped.authority.hasCurrentLiveEntity("group", f.f.manifest.groupId)).toBe(true);
      f.binding.close();
      for (const element of page.elements) expect(scoped.authority.hasCurrentLiveEntity("element", element.id)).toBe(false);
      expect(f.statuses.filter((entry) => entry.state === "error")).toEqual([]);
    } finally { f.close(); }
  });
});


describe("실제 BroadcastChannel transport의 reader 협상", () => {
  it("구peer sync는 응답하지 않고 새 빈 탭의 광고 후 origin snapshot을 전달한다", async () => {
    const hub = new StudioMemoryBroadcastHub();
    const make = (sessionId: string) => new StudioBroadcastChannelTransport("reader-room", hub.create,
      { workId: "work-a", participant: { sessionId, displayName: sessionId, role: "editor" } }, { syncTimeoutMs: 100 });
    const a = make("alice"), b = make("bob"); await a.connect(); await b.connect();
    const requests: string[] = [];
    a.subscribeCrdt((event) => { if (event.type === "sync-request") {
      requests.push(event.senderSessionId);
      a.respondCrdtSync({ protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: event.request.requestId,
        transferId: "00000000-0000-4000-8000-000000000022", chunks: ["AAA="], chunkCount: 1, totalBytes: 2,
        serverStateVector: "AA==", serverSequence: "0", ...meta }, event.senderSessionId);
    } });
    try {
      await a.publishCrdtUpdate({ protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", updateId: update.updateId,
        clientSequence: 1, update: update.update, ...meta });
      const old = hub.create("reader-room");
      old.postMessage(createStudioCrdtLocalWireMessage({ workId: "work-a", senderSessionId: "old-peer", targetSessionId: null, kind: "sync-request",
        payload: { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "old-sync", stateVector: "AA==" } }));
      expect(requests).toEqual([]);
      const result = await b.requestCrdtSync({ protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: "work-a", requestId: "new-sync", stateVector: "AA==" });
      expect(requests).toEqual(["bob"]); expect(result).toMatchObject(meta); old.close();
    } finally { a.close(); b.close(); }
  });
});

describe("로컬 전용 v7/작성 기능이 있는 문서의 권위 서버 동기화", () => {
  it("로컬 전용 v7 보존 획이 있고 pending이 없으면 메타 없는 권위 서버 동기화를 허용하고 동료 동기화는 거부한다", () => {
    const localDoc = new StudioCrdtDocument(), serverDoc = new StudioCrdtDocument();
    try {
      const localPages = [{
        id: "page-local", bg: "#ffffff", bgGrad: null, canvasH: 1080,
        elements: [{ id: "draw-local-v7", type: "draw" as const, points: [0, 0, 10, 10], stroke: "#111111", strokeWidth: 2, colorizeMaskEnabled: false }],
      }];
      const serverPages = [{
        id: "page-server", bg: "#ffffff", bgGrad: null, canvasH: 1080,
        elements: [{ id: "draw-server-v1", type: "draw" as const, points: [1, 1, 8, 8], stroke: "#222222", strokeWidth: 2 }],
      }];
      publishStudioCrdtDrawGraphDiff(localDoc, [], localPages);
      publishStudioCrdtDrawGraphDiff(serverDoc, [], serverPages);
      const serverBytes = serverDoc.encodeStateAsUpdate();
      expect(asStudioCrdtDocumentHost(localDoc).doc.store.pendingStructs).toBeNull();
      expect(() => applyStudioCrdtBg3dReaderUpdate(localDoc, serverBytes, {}, "work-a", false,
        { isActive: () => true, apply: () => localDoc.applyUpdate(serverBytes) })).toThrow(/reader/);
      expect(applyStudioCrdtBg3dReaderUpdate(localDoc, serverBytes, {}, "work-a", true,
        { isActive: () => true, apply: () => localDoc.applyUpdate(serverBytes) })).toBeNull();
      expect(localDoc.getStroke("draw-local-v7")?.payload).toMatchObject({ version: 7, extensions: { colorizeMaskEnabled: false } });
      expect(localDoc.getStroke("draw-server-v1")?.payload).toMatchObject({ version: 1 });
    } finally { localDoc.destroy(); serverDoc.destroy(); }
  });
});
