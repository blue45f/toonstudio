import { STUDIO_AUTHORING_READER_CAPABILITIES, studioAuthoringCrdtReaders, studioDrawingAssistRequiresPrintGuide } from "@toonstudio/contracts/studio-authoring-reader";
import { isStudioPrintFrames } from "@toonstudio/contracts/studio-print-frame";
import { studioCrdtLetteringReader } from "@toonstudio/contracts/studio-crdt-lettering";
import { STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY, STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";
import { hasStudioPreservedDrawReaderCrdt as hasPreservedReader, STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY, STUDIO_PRESERVED_DRAW_METADATA_STROKE_VERSION } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import * as Y from "yjs";
import { studioBg3dSixPassWorkReceiptsCover } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-work-receipts";
import { asStudioCrdtDocumentHost } from "./studio-crdt-document-host";
import { decodeStudioCrdtSyncChunks, decodeStudioCrdtStateVector, encodeStudioCrdtSyncChunks, encodeStudioCrdtStateVector,
  STUDIO_CRDT_PROTOCOL_VERSION, type StudioCrdtSyncRequest, type StudioCrdtSyncResponse } from "./studio-crdt-protocol";
import { STUDIO_CRDT_READER_CAPABILITIES, assertStudioCrdtSupportedReaders, requiresStudioBg3dBundleReader,
  supportsStudioCrdtReaders, type StudioCrdtReaderMetadata } from "./studio-crdt-reader-capability";
import type { StudioCrdtDocument } from "./studio-crdt-document";

const ROOT = "studio-bg3d-bundle-revisions-v1";
interface PendingReaderRequirement { readonly required: readonly string[]; readonly applying: boolean }
const receivedPendingReaders = new WeakMap<Y.Doc, PendingReaderRequirement>();
function pendingReaderRequirements(doc: Y.Doc): readonly string[] {
  const remembered = receivedPendingReaders.get(doc);
  if (doc.store.pendingStructs === null && doc.store.pendingDs === null) {
    if (!remembered?.applying) receivedPendingReaders.delete(doc);
    return [];
  }
  return remembered?.required ?? [];
}
function hasStudioPreservedDrawReaderCrdt(doc: Y.Doc): boolean {
  return hasPreservedReader(doc, (update) => Y.decodeUpdateV2(update).structs.flatMap((item) =>
    item instanceof Y.Item ? [{ key: item.parentSub, values: item.content.getContent() }] : []));
}
function authoringReaders(doc: Y.Doc, merged?: Y.Doc): string[] {
  return studioAuthoringCrdtReaders(doc, (update) => Y.decodeUpdateV2(update).structs.flatMap((item) => {
    if (!(item instanceof Y.Item)) return [];
    // 덮어쓰기 증분은 부모 키를 생략한다. 병합으로 풀린 수신 항목만 같은 ID로 찾아 키를 복원한다.
    const key = item.parentSub ?? (merged && item.id.clock < Y.getState(merged.store, item.id.client)
      ? Y.getItem(merged.store, item.id).parentSub ?? null : null);
    return [{ key, values: item.content.getContent() }];
  }));
}
function registry(document: StudioCrdtDocument) { return asStudioCrdtDocumentHost(document).doc.getMap<string>(ROOT); }
export function studioCrdtBg3dBundleArtifactScope(document: StudioCrdtDocument, workId: string): "origin" | "work" {
  const hashes = [...registry(document).values()].map((raw) => {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || !("manifestHash" in value) || typeof value.manifestHash !== "string") throw new Error("6패스 참조가 손상됐어요.");
    return value.manifestHash;
  });
  return hashes.length && studioBg3dSixPassWorkReceiptsCover(workId, hashes) ? "work" : "origin";
}
export function studioCrdtBg3dReaderMetadata(document: StudioCrdtDocument, scope?: () => "origin" | "work"): StudioCrdtReaderMetadata {
  const revisions = registry(document);
  const doc = asStudioCrdtDocumentHost(document).doc;
  const pending = pendingReaderRequirements(doc);
  const bg3d = revisions.size > 0 || pending.includes(STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY);
  const workCut = pending.includes(STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY) || [...revisions.values()].some(raw => JSON.parse(raw).version === 2);
  const required: string[] = bg3d || workCut ? [STUDIO_BG3D_SIX_PASS_BUNDLE_CAPABILITY] : [];
  if (workCut) required.push(STUDIO_BG3D_SIX_PASS_VRM_BUNDLE_CAPABILITY);
  if (hasStudioPreservedDrawReaderCrdt(doc) || pending.includes(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY)) required.push(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY);
  const authoring = authoringReaders(doc);
  for (const capability of STUDIO_AUTHORING_READER_CAPABILITIES) {
    if (authoring.includes(capability) || pending.includes(capability)) required.push(capability);
  }
  return required.length ? { readerCapabilities: STUDIO_CRDT_READER_CAPABILITIES, requiredReaderCapabilities: required,
    ...(bg3d || workCut ? { artifactScope: workCut ? "work" : scope?.() ?? "origin" } : {}) } : {};
}
export function studioCrdtPeerSyncResponse(input: { document: StudioCrdtDocument; request: StudioCrdtSyncRequest;
  workId: string; transferId: string; sequence: number; scope?: () => "origin" | "work" }): StudioCrdtSyncResponse | null {
  const meta = studioCrdtBg3dReaderMetadata(input.document, input.scope);
  if (!supportsStudioCrdtReaders(input.request, meta.requiredReaderCapabilities ?? [])) return null;
  const diff = input.document.encodeStateAsUpdate(decodeStudioCrdtStateVector(input.request.stateVector));
  const chunks = encodeStudioCrdtSyncChunks(diff);
  return { protocolVersion: STUDIO_CRDT_PROTOCOL_VERSION, workId: input.workId, requestId: input.request.requestId,
    transferId: input.transferId, chunks, chunkCount: chunks.length, totalBytes: diff.byteLength,
    serverStateVector: encodeStudioCrdtStateVector(input.document.encodeStateVector()), serverSequence: String(input.sequence), ...meta };
}
interface StudioCrdtBg3dAdmissionApplication {
  isActive: () => boolean;
  apply: () => boolean | void;
}

/** 일반 획은 동기 적용한다. 6패스는 최신 shadow 검증과 실제 적용 사이에 비동기 틈을 두지 않는다. */
export function applyStudioCrdtBg3dReaderUpdate(document: StudioCrdtDocument, bytes: Uint8Array,
  meta: StudioCrdtReaderMetadata, workId: string, authoritative: boolean,
  application: StudioCrdtBg3dAdmissionApplication): Promise<void> | null {
  if (!application.isActive()) return null;
  assertStudioCrdtSupportedReaders(meta);
  const host = asStudioCrdtDocumentHost(document);
  const requiresPreserved = meta.requiredReaderCapabilities?.includes(STUDIO_LEGACY_PIGMENT_PRESERVATION_CAPABILITY) === true;
  const assertPendingReaders = () => {
    const required = pendingReaderRequirements(host.doc);
    if (!authoritative && !supportsStudioCrdtReaders(meta, required)) throw new Error("원고에 보존된 편집 정보를 지원하는 reader 동기화가 필요해요.");
  };
  assertPendingReaders();
  const applyWithReaderRequirements = () => {
    if (!application.isActive()) return;
    assertPendingReaders();
    const retained = pendingReaderRequirements(host.doc), previous = receivedPendingReaders.get(host.doc);
    const required = [...new Set([...retained, ...(meta.requiredReaderCapabilities ?? [])])];
    if (!required.length) { application.apply(); return; }
    const pendingStructs = host.doc.store.pendingStructs?.update, pendingDs = host.doc.store.pendingDs;
    const incoming = { required, applying: true };
    // Yjs update 구독자가 apply 안에서 재전파해도 검증한 요구 메타를 잃지 않는다.
    receivedPendingReaders.set(host.doc, incoming);
    try {
      const applied = application.apply();
      if (receivedPendingReaders.get(host.doc) === incoming) {
        if (applied === false) { if (previous) receivedPendingReaders.set(host.doc, previous); else receivedPendingReaders.delete(host.doc); }
        else if (host.doc.store.pendingStructs !== null || host.doc.store.pendingDs !== null) receivedPendingReaders.set(host.doc, { required, applying: false });
        else receivedPendingReaders.delete(host.doc);
      }
    } catch (error) {
      if (receivedPendingReaders.get(host.doc) === incoming) {
        // 관측자 예외는 이미 반영된 Yjs pending을 되돌리지 않는다. 중복 merge도 배열 참조는 교체한다.
        const pendingChanged = host.doc.store.pendingStructs?.update !== pendingStructs || host.doc.store.pendingDs !== pendingDs;
        if (pendingChanged && (host.doc.store.pendingStructs !== null || host.doc.store.pendingDs !== null)) receivedPendingReaders.set(host.doc, { required, applying: false });
        else if (previous) receivedPendingReaders.set(host.doc, previous); else receivedPendingReaders.delete(host.doc);
      }
      throw error;
    }
  };
  let incomingSnapshot: { readonly preserved: boolean; readonly authoring: ReadonlySet<string> } | null = null;
  const readIncoming = (candidate: Y.Doc) => {
    if (incomingSnapshot) return incomingSnapshot;
    const incomingDoc = new Y.Doc();
    try {
      Y.applyUpdate(incomingDoc, bytes);
      const snapshot = {
        preserved: hasStudioPreservedDrawReaderCrdt(incomingDoc),
        authoring: new Set(authoringReaders(incomingDoc, candidate)),
      };
      // 비동기 검증을 다시 시도할 때 새로 들어온 부모가 증분의 키를 풀 수 있다.
      if (!incomingDoc.store.pendingStructs) incomingSnapshot = snapshot;
      return snapshot;
    } finally { incomingDoc.destroy(); }
  };
  const readHostBaseline = (candidate: Y.Doc) => {
    const allowLocalOnly = authoritative && host.doc.store.pendingStructs === null && host.doc.store.pendingDs === null;
    if (!allowLocalOnly) return null;
    return {
      hostPreserved: hasStudioPreservedDrawReaderCrdt(host.doc),
      hostAuthoring: new Set(authoringReaders(host.doc)),
      incoming: readIncoming(candidate),
    };
  };
  const assertPreservedReader = (candidate: Y.Doc, baseline: ReturnType<typeof readHostBaseline>) => {
    const candidateHasPreserved = hasStudioPreservedDrawReaderCrdt(candidate);
    const relevantPreserved = baseline && baseline.hostPreserved ? baseline.incoming.preserved : candidateHasPreserved;
    if ((requiresPreserved || relevantPreserved)
      && (!requiresPreserved || !authoritative && !supportsStudioCrdtReaders(meta, meta.requiredReaderCapabilities ?? []))) {
      throw new Error("획의 보존된 편집 정보를 지원하는 reader 동기화가 필요해요.");
    }
  };
  const assertAuthoringReaders = (candidate: Y.Doc, baseline: ReturnType<typeof readHostBaseline>) => {
    const candidateRequired = authoringReaders(candidate);
    const required = baseline
      ? candidateRequired.filter((capability) => !baseline.hostAuthoring.has(capability) || baseline.incoming.authoring.has(capability))
      : candidateRequired;
    if (required.some((capability) => !meta.requiredReaderCapabilities?.includes(capability))
      || !authoritative && !supportsStudioCrdtReaders(meta, required)) {
      throw new Error("이 원고의 편집 정보를 모두 지원하는 최신 편집기로 동기화해 주세요.");
    }
  };
  const incomingItems = Y.decodeUpdate(bytes).structs;
  const candidateAuthoring = authoringReaders(host.doc).length > 0 || host.doc.store.pendingStructs !== null
    || STUDIO_AUTHORING_READER_CAPABILITIES.some((capability) => meta.requiredReaderCapabilities?.includes(capability))
    || incomingItems.some((item) => item instanceof Y.Item && (
      /^(?:base|prop):(?:proceduralSvg|canvasW|editableFrame|points|compositePath|grade|printFrames)$/.test(item.parentSub ?? "")
      || item.parentSub === "unset:compositePath" || item.parentSub === "unset:grade" || item.parentSub === "unset:printFrames" || item.parentSub === "fillRule"
      || (item.parentSub === "base:drawingAssist" || item.parentSub === "prop:drawingAssist" || item.parentSub === null)
        && item.content.getContent().some(studioDrawingAssistRequiresPrintGuide)
      || item.parentSub === null && item.content.getContent().some(value => value === "evenodd" || isStudioPrintFrames(value))
      || studioCrdtLetteringReader(item.parentSub) !== null
      || item.parentSub === null && item.content.getContent().some((value) => value !== null
        && typeof value === "object" && ("generatorVersion" in value || "vertices" in value))));
  // 부모 key가 생략된 Yjs 증분과 아직 causal하게 풀리지 않은 기록도 최신 원본을 합친 뒤 판정한다.
  const candidatePreserved = requiresPreserved || hasStudioPreservedDrawReaderCrdt(host.doc) || host.doc.store.pendingStructs !== null
    || incomingItems.some((item) => item instanceof Y.Item
      && (item.parentSub === "payloadVersion" || item.parentSub === null)
      && item.content.getContent().includes(STUDIO_PRESERVED_DRAW_METADATA_STROKE_VERSION));
  if (candidatePreserved || candidateAuthoring) {
    const shadow = new Y.Doc();
    try {
      Y.applyUpdate(shadow, Y.encodeStateAsUpdate(host.doc)); Y.applyUpdate(shadow, bytes);
      const baseline = readHostBaseline(shadow);
      assertPreservedReader(shadow, baseline);
      assertAuthoringReaders(shadow, baseline);
    } finally { shadow.destroy(); }
  }
  const candidateFeature = registry(document).size > 0 || requiresStudioBg3dBundleReader(meta)
    || new TextDecoder().decode(bytes).includes(ROOT) || new TextDecoder().decode(bytes).includes("bg3dLtBundleReference");
  if (!candidateFeature) { applyWithReaderRequirements(); return null; }
  if (!requiresStudioBg3dBundleReader(meta)) throw new Error("6패스 문서는 구 reader의 동기화와 변경을 받을 수 없어요.");
  const scope = meta.artifactScope ?? (authoritative ? "work" : null);
  if (!scope || (scope === "origin" && authoritative)) throw new Error("6패스 본문의 기기·작품 권위 범위를 확인하지 못했어요.");
  return (async () => {
    const [{ StudioCrdtDocument: Candidate }, { hydrateStudioBg3dSixPassFrontier }] = await Promise.all([
      import("./studio-crdt-document"), import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-hydration"),
    ]);
    if (!application.isActive()) return;
    let revision = 0;
    // state vector가 증가하지 않는 Yjs 삭제도 재검증 사유에 포함한다.
    const invalidate = () => { revision += 1; };
    host.doc.on("update", invalidate);
    try {
      while (application.isActive()) {
        const before = revision;
        const immutable = new Map(registry(document).entries());
        const shadow = new Candidate(document.encodeStateAsUpdate());
        try {
          try {
            shadow.applyUpdate(bytes);
            const baseline = readHostBaseline(asStudioCrdtDocumentHost(shadow).doc);
            assertPreservedReader(asStudioCrdtDocumentHost(shadow).doc, baseline);
            assertAuthoringReaders(asStudioCrdtDocumentHost(shadow).doc, baseline);
            const retained = registry(shadow);
            for (const [key, value] of immutable) if (retained.get(key) !== value) throw new Error("봉인된 6패스 revision을 지우거나 교체할 수 없어요.");
            await hydrateStudioBg3dSixPassFrontier({ pages: shadow.getPages(true), sceneElements: shadow.getSceneElements({ includeDeleted: true }),
              strokes: shadow.getStrokes({ includeDeleted: true }), layerGroups: shadow.getLayerGroups({ includeDeleted: true }) }, scope === "work" ? workId : null);
          } catch (error) {
            if (!application.isActive()) return;
            if (revision !== before) continue;
            throw error;
          }
          if (!application.isActive()) return;
          if (revision !== before) continue;
          applyWithReaderRequirements();
          return;
        } finally { shadow.destroy(); }
      }
    } finally { host.doc.off("update", invalidate); }
  })();
}
export function applyStudioCrdtBg3dSyncResponse(document: StudioCrdtDocument, response: StudioCrdtSyncResponse,
  workId: string, authoritative: boolean, application: StudioCrdtBg3dAdmissionApplication): Promise<void> | null {
  return applyStudioCrdtBg3dReaderUpdate(document, decodeStudioCrdtSyncChunks(response.chunks, response.totalBytes), response, workId, authoritative, application);
}

export function studioCrdtBg3dPublishedRequest<T extends object>(document: StudioCrdtDocument, request: T,
  scope?: () => "origin" | "work"): T & StudioCrdtReaderMetadata {
  const meta = studioCrdtBg3dReaderMetadata(document, scope);
  return meta.requiredReaderCapabilities?.length ? { ...request, ...meta } : request;
}
