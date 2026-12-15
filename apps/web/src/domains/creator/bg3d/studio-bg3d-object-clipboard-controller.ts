/** 복사 실패·세션 교체·비동기 원본 변경은 현재 정본과 undo에 아무것도 기록하지 않는다. */
import * as THREE from "three";
import { createStudioBg3dObjectClipboardDocument, parseStudioBg3dObjectClipboard,
  serializeStudioBg3dObjectClipboard, strictStudioBg3dClipboardDocument } from "./studio-bg3d-object-clipboard-codec";
import { prepareStudioBg3dClipboardAssets, publishStudioBg3dClipboardAttachments,
  readStudioBg3dClipboardScene, verifyStudioBg3dClipboardSources } from "./studio-bg3d-object-clipboard-assets";
import { transformStudioBg3dObjectClipboard } from "./studio-bg3d-object-clipboard-plan";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { planStudioBg3dSceneEntityRemoval } from "./studio-bg3d-scene-removal";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { assertStudioBg3dTemplateHydration } from "./studio-bg3d-measurement-template";
import { combineStudioBg3dAbortSignals, studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, type StudioBg3dObjectClipboardHost, type StudioBg3dObjectClipboardState,
  type StudioBg3dObjectClipboardActions, type StudioBg3dObjectClipboardPreview } from "./studio-bg3d-object-clipboard-ports";
import type { StudioBg3dPlacementMatrix, StudioBg3dSmartPlacementPort } from "./studio-bg3d-smart-placement-types";

const IDENTITY: StudioBg3dPlacementMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
interface NativeClipboard { writeText(text: string): Promise<void>; readText(): Promise<string> }
interface Dependencies {
  clipboard(): NativeClipboard | null;
  createId(): string;
  prepare: typeof prepareStudioBg3dClipboardAssets;
  verify: typeof verifyStudioBg3dClipboardSources;
}

export function createStudioBg3dObjectClipboardController(
  readHost: () => StudioBg3dObjectClipboardHost,
  publish: (state: StudioBg3dObjectClipboardState) => void,
  dependencies: Partial<Dependencies> = {},
): StudioBg3dObjectClipboardActions {
  const ports: Dependencies = { clipboard: () => globalThis.navigator?.clipboard ?? null,
    createId: () => `clip-${globalThis.crypto.randomUUID()}`, prepare: prepareStudioBg3dClipboardAssets,
    verify: verifyStudioBg3dClipboardSources, ...dependencies };
  let state = EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD, disposed = false, generation = 0;
  let abort: AbortController | null = null, placementId: string | null = null;
  let placementOwner: StudioBg3dSmartPlacementPort | null = null;
  let releaseAssets: (() => void) | null = null;
  const update = (patch: Partial<StudioBg3dObjectClipboardState>) => { state = { ...state, ...patch }; if (!disposed) publish(state); };
  const failure = (cause: unknown) => update({ busy: false, error: cause instanceof Error ? cause.message : "배경 오브젝트 클립보드 작업을 마치지 못했어요.", message: null });
  const available = (ownedPlacementId = placementId ?? undefined) => !disposed && readHost().open && readHost().isAvailable(ownedPlacementId);
  const cancel = () => {
    generation += 1; abort?.abort(); abort = null;
    releaseAssets?.(); releaseAssets = null;
    const owner = placementOwner; placementId = null; placementOwner = null;
    owner?.cancel();
    update({ busy: false, preview: null, message: null });
  };

  const copySnapshot = () => {
    const host = readHost(), session = host.session.current;
    if (!session || !host.isSessionCurrent(session) || !available() || state.busy || state.preview) {
      throw new Error("진행 중인 배경 작업을 마친 뒤 복사해 주세요.");
    }
    const scene = readStudioBg3dClipboardScene(host);
    const copied = createStudioBg3dObjectClipboardDocument({ document: scene.document, selectedIds: host.selectedIds, sources: scene.sources });
    return { ...copied, scene, session, text: serializeStudioBg3dObjectClipboard(copied.document) };
  };
  const cut = (copy: ReturnType<typeof copySnapshot>) => {
    const host = readHost();
    if (!available() || host.session.current !== copy.session || !host.isSessionCurrent(copy.session)
      || host.live.current.revision !== copy.scene.live.revision) throw new Error("복사 중 장면이 바뀌어 원본은 자르지 않았어요.");
    const nodes = new Map(copy.scene.document.nodes.map((node) => [node.id, node]));
    for (const id of copy.nodeIds) {
      const visited = new Set<string>(); let current = nodes.get(id);
      while (current) {
        if (current.locked || visited.has(current.id)) throw new Error("오브젝트 또는 부모가 잠겨 있어 원본을 자르지 않았어요.");
        visited.add(current.id); current = current.parentId ? nodes.get(current.parentId) : undefined;
      }
    }
    const before = { ...copy.scene.live, document: copy.scene.document };
    const plan = (host.planRemoval ?? planStudioBg3dSceneEntityRemoval)({ snapshot: before, entityIds: copy.nodeIds });
    if (!plan.ok) throw new Error("원본 계층을 안전하게 분리할 수 없어 자르지 않았어요.");
    const next = plan.snapshot, document = strictStudioBg3dClipboardDocument(next.document);
    host.commitHistory(next.primitives, next.customModels, document, createStudioBg3dHistorySnapshot(before),
      { commandId: "studio.bg3d.clipboard.cut", label: "배경 오브젝트 잘라내기", source: "menu" });
    host.replace({ primitives: next.primitives, customModels: next.customModels, document }); host.select(new Set()); host.notify();
  };

  const copy = async (remove = false) => {
    let token = generation, started = false;
    try {
      const snapshot = copySnapshot(), clipboard = ports.clipboard();
      if (!clipboard) throw new Error("이 브라우저에서는 클립보드 버튼을 사용할 수 없어요. 뷰포트를 선택한 뒤 Ctrl/Cmd+C 또는 X를 사용해 주세요.");
      token = ++generation; started = true; update({ busy: true, error: null, message: null });
      await clipboard.writeText(snapshot.text);
      if (disposed || generation !== token) return;
      if (readHost().session.current !== snapshot.session) { update({ busy: false }); return; }
      if (remove) cut(snapshot);
      update({ busy: false, message: `${snapshot.nodeIds.size}개 오브젝트를 ${remove ? "잘랐어요" : "복사했어요"}. 다른 프로젝트 창에서도 붙여넣을 수 있어요.` });
    } catch (cause) { if (!disposed && generation === token) {
      if (started) failure(cause); else update({ error: cause instanceof Error ? cause.message : "선택한 오브젝트를 복사하지 못했어요." });
    } }
  };

  const paste = async (text?: string) => {
    if (!available() || state.busy || state.preview) { update({ error: "진행 중인 배치를 마친 뒤 붙여넣어 주세요." }); return; }
    const host = readHost(), session = host.session.current, token = ++generation;
    if (!session || !host.isSessionCurrent(session)) return;
    const operation = new AbortController(); abort = operation;
    let expectedRevision = host.live.current.revision;
    const backend = host.materialBackend, originalCache = host.cache;
    let cacheCurrent: (() => boolean) | null = null;
    // 확정 뒤 UI 소유권을 해제해도 배치 컨트롤러의 마지막 검사는 같은 요청 ID를 사용한다.
    let requestPlacementId: string | undefined;
    const current = () => !disposed && !operation.signal.aborted && generation === token && available(requestPlacementId)
      && readHost().session.current === session && readHost().isSessionCurrent(session)
      && readHost().live.current.revision === expectedRevision && readHost().materialBackend === backend && readHost().cache === originalCache
      && (cacheCurrent?.() ?? true);
    update({ busy: true, error: null, message: null });
    try {
      const clipboard = text === undefined ? ports.clipboard() : null;
      if (text === undefined && !clipboard) throw new Error("이 브라우저에서는 클립보드 읽기를 사용할 수 없어요. 뷰포트에서 Ctrl/Cmd+V를 사용해 주세요.");
      const content = text ?? await clipboard?.readText() ?? "";
      const source = parseStudioBg3dObjectClipboard(content);
      if (!source) throw new Error("클립보드에 툰스튜디오 배경 오브젝트가 없어요.");
      if (!current()) throw new Error("클립보드를 읽는 동안 장면이 바뀌었어요.");
      let prepared = await ports.prepare({ host: readHost(), source, createId: ports.createId, signal: operation.signal, isCurrent: current });
      cacheCurrent = prepared.cacheLease.current;
      if (!current()) { prepared.cacheLease.dispose(); throw new Error("모델을 준비하는 동안 장면이 바뀌었어요."); }
      releaseAssets = prepared.cacheLease.dispose;
      const id = ports.createId(); placementId = id; requestPlacementId = id;
      let ready = false, previewGeneration = 0;
      const preview = (worldDelta: StudioBg3dPlacementMatrix): StudioBg3dObjectClipboardPreview => {
        const stamp = previewGeneration;
        return { id: `${id}-${stamp}`, document: prepared.incoming, primitives: prepared.primitives, models: prepared.models,
          sources: prepared.sources, attachmentHashes: prepared.attachmentHashes, cache: prepared.cache, backend,
          bounds: prepared.bounds, worldDelta,
          ready(value, error) { if (placementId === id && current() && stamp === previewGeneration) {
            ready = value; if (error) update({ error });
          } } };
      };
      update({ busy: false, preview: preview(IDENTITY), message: "면 위에서 위치를 확인한 뒤 클릭해 배치하세요. Ctrl+클릭하면 반복 배치해요. Esc로 취소해요." });
      const smart = readHost().smartPlacement;
      const started = smart?.begin({ placementId: id, label: "붙여넣기", sourceKind: "clipboard", bounds: prepared.bounds,
        repeatable: true, isCurrent: current,
        preview(transform) { if (placementId === id && current()) update({ preview: preview(transform.worldDelta) }); },
        async commit(transform, options) {
          if (placementId !== id || !current() || !ready || options.signal.aborted) return false;
          update({ busy: true, error: null });
          try {
            const result = await studioBg3dModalOperationCoordinator.runSceneMutation(session, async (lease) => {
              lease.throwIfRevoked();
              const combined = combineStudioBg3dAbortSignals([lease.signal, options.signal, operation.signal]);
              try { await ports.verify(prepared.incoming, combined.signal); } finally { combined.dispose(); }
              lease.throwIfRevoked();
              if (!current() || options.signal.aborted) throw new Error("확정 전에 원본이나 장면이 바뀌었어요.");
              const incoming = transformStudioBg3dObjectClipboard(prepared.incoming, new THREE.Matrix4().fromArray(transform.worldDelta));
              const document = strictStudioBg3dClipboardDocument({ ...prepared.combined,
                nodes: [...prepared.before.document.nodes, ...incoming.nodes] });
              const hydrated = hydrateStudioBg3dDocumentToRuntime({ document: incoming, storageModelIdByAttachmentId: prepared.storageIds });
              assertStudioBg3dTemplateHydration(incoming, hydrated);
              return { document, hydrated };
            }, ({ document, hydrated }) => {
              if (!current() || options.signal.aborted) throw new Error("붙여넣기를 취소해 장면을 변경하지 않았어요.");
              const h = readHost(), live = h.live.current;
              const primitives = [...live.primitives, ...hydrated.primitives], customModels = [...live.customModels, ...hydrated.customModels];
              prepared.cacheLease.install();
              h.commitHistory(primitives, customModels, document, createStudioBg3dHistorySnapshot({ ...live, document: prepared.before.document }),
                { commandId: "studio.bg3d.clipboard.paste", label: "배경 오브젝트 붙여넣기", source: "menu" });
              publishStudioBg3dClipboardAttachments(h, prepared.attachments, prepared.storageIds);
              h.replace({ primitives, customModels, document }); prepared.cacheLease.retain(); releaseAssets = null;
              expectedRevision = h.live.current.revision;
              h.select(new Set(prepared.nodeIds)); h.notify();
            });
            if (result.status !== "committed") { if (generation === token) cancel(); return false; }
            if (options.repeat && current() && !options.signal.aborted) {
              ready = false; previewGeneration += 1;
              try {
                prepared = await ports.prepare({ host: readHost(), source, createId: ports.createId, signal: operation.signal, isCurrent: current });
                cacheCurrent = prepared.cacheLease.current;
                if (!current()) { prepared.cacheLease.dispose(); throw new Error("반복 배치를 준비하는 동안 장면이 바뀌었어요."); }
                releaseAssets = prepared.cacheLease.dispose; update({ busy: false, preview: preview(transform.worldDelta) });
              } catch (cause) { if (generation === token && !disposed) { cancel(); failure(cause); } }
            } else {
              placementId = null; placementOwner = null; abort = null; update({ busy: false, preview: null, message: "배경 오브젝트를 붙여넣었어요." });
            }
            return true;
          } catch (cause) {
            if (generation === token && !disposed) { cancel(); failure(cause); }
            return false;
          }
        },
        cancel() { if (placementId === id) { placementId = null; placementOwner = null; operation.abort(); releaseAssets?.(); releaseAssets = null; update({ busy: false, preview: null, message: null }); } },
      });
      if (!started || !smart) { placementId = null; throw new Error("현재 화면에서 붙여넣기 배치를 시작할 수 없어요."); }
      placementOwner = smart;
    } catch (cause) {
      if (generation === token && !disposed) { cancel(); failure(cause); }
    }
  };

  return { copy, paste, cancel,
    async duplicate() { try { await paste(copySnapshot().text); } catch (cause) { update({ error: cause instanceof Error ? cause.message : "선택한 오브젝트를 복제하지 못했어요." }); } },
    writeEvent(event, remove) {
      try {
        if (!event.clipboardData) throw new Error("브라우저가 클립보드 쓰기를 허용하지 않았어요.");
        const snapshot = copySnapshot(); event.clipboardData.setData("text/plain", snapshot.text);
        event.preventDefault(); event.stopPropagation();
        if (remove) cut(snapshot);
        update({ error: null, message: `${snapshot.nodeIds.size}개 오브젝트를 ${remove ? "잘랐어요" : "복사했어요"}.` });
      } catch (cause) { update({ error: cause instanceof Error ? cause.message : "브라우저 클립보드에 복사하지 못했어요." }); }
    },
    dispose() { if (disposed) return; cancel(); disposed = true; },
  };
}
