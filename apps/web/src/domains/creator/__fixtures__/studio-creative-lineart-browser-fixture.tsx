/** 명시적 브라우저 검증 전용 진입점. 앱 라우트에 등록하거나 원고 저장의 증거로 사용하지 않는다. */
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { exportPageToSvg } from "../export/studio-svg-export";
import { traceCreativeLineart, type CreativeLineartTrace } from "../generative/creative-tools/creative-lineart-trace";
import { StudioCreativeLineartHandoffHost } from "../studio-cuttoon-editor/StudioCreativeLineartHandoffHost";
import { studioLineartPageBinding, type StudioLineartEditor } from "../studio-cuttoon-editor/studio-creative-lineart-append";
import { studioEditorInstanceKey } from "../workspace/editor-scope";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import type { StudioImageTraceWorkerResponseMessage } from "../workspace/image-trace-worker-protocol";
import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { beginNodeDrag, pointAt, updateNodeDragMove, withPointMoved } from "../workspace/node-edit";
import type { PageState } from "../project/page-state";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";

const OWNER = "creative-lineart-browser-visual-owner";
const NAME = "브라우저 선화 결과 · 원본 이미지와 편집 가능한 점을 확인하는 고립 화면.png";
const MENUBAR_HEIGHT = 76;
let prepared: { blob: Blob; trace: CreativeLineartTrace } | null = null;
let mounted: { root: Root; node: HTMLElement; id: string; restore: () => void; commits: () => number } | null = null;

function svgFacts(svg: string) {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const paths = [...document.querySelectorAll("path")].map((path) => path.getAttribute("d") ?? "");
  return { parseErrors: document.querySelectorAll("parsererror").length, paths,
    rasterImages: document.querySelectorAll("image").length,
    finitePaths: paths.every((path) => path.trim().length > 0 && !/\b(?:NaN|Infinity)\b/u.test(path)) };
}

/** 작은 실제 PNG를 기본 trace 진입점에 전달한다. 엔진·Worker 응답·윤곽 결과를 대체하지 않는다. */
export async function prepareStudioCreativeLineartBrowserFixture() {
  if (mounted) throw new Error("선화 화면 검증을 먼저 정리해 주세요.");
  prepared = null;
  const canvas = document.createElement("canvas"); canvas.width = 96; canvas.height = 72;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("검증 PNG의 실제 Canvas를 만들지 못했어요.");
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000000"; context.fillRect(12, 12, 24, 44); context.fillRect(52, 20, 28, 36);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value
    ? resolve(value) : reject(new Error("검증 PNG를 인코딩하지 못했어요.")), "image/png"));
  const pixels = { black: [...context.getImageData(20, 20, 1, 1).data], white: [...context.getImageData(4, 4, 1, 1).data] };
  const worker = { created: 0, ready: 0, success: 0, failures: 0, urls: [] as string[],
    gridWidth: 0, gridHeight: 0, layerCount: 0, protocolVersions: [] as number[] };
  const NativeWorker = window.Worker;
  if (typeof NativeWorker !== "function") throw new Error("실제 브라우저 Worker가 필요해요.");
  // 실제 native Worker 생성/전송은 그대로 둔다. 기본 경로의 ready/success만 별도 listener로 관찰한다.
  class ObservedWorker extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      if (options?.name !== "toonstudio-image-trace") return;
      worker.created += 1; worker.urls.push(String(url));
      this.addEventListener("message", (event: MessageEvent<StudioImageTraceWorkerResponseMessage>) => {
        const response = event.data; worker.protocolVersions.push(response.version);
        if (response.type === "studio-image-trace/ready") worker.ready += 1;
        if (response.type === "studio-image-trace/failure") worker.failures += 1;
        if (response.type === "studio-image-trace/success") {
          worker.success += 1; worker.gridWidth = response.grid.width; worker.gridHeight = response.grid.height;
          worker.layerCount = response.layers.length;
        }
      });
    }
  }
  let trace: CreativeLineartTrace;
  window.Worker = ObservedWorker;
  try { trace = await traceCreativeLineart(blob, NAME, new AbortController().signal); }
  finally { window.Worker = NativeWorker; }
  const first = trace.elements[0];
  if (!first) throw new Error("실제 트레이싱 결과가 비어 있어요.");
  const originalPoints = JSON.stringify(trace.elements.map((element) => element.points));
  const pointIndex = 1; const point = pointAt(first.points, pointIndex);
  if (!point) throw new Error("이동할 실제 선화 점이 없어요.");
  const session = beginNodeDrag(first.points, first.pressures, pointIndex, "move", point);
  if (!session) throw new Error("기존 점 편집 세션을 시작하지 못했어요.");
  const next = updateNodeDragMove(session, { x: point.x + (point.x > 48 ? -7 : 7), y: point.y + (point.y > 36 ? -5 : 5) });
  const edited = trace.elements.map((element, index) => index === 0
    ? { ...element, points: withPointMoved(element.points, pointIndex, next.x, next.y) } : element);
  const originalExport = exportPageToSvg({ width: trace.width, height: trace.height, elements: trace.elements });
  const editedExport = exportPageToSvg({ width: trace.width, height: trace.height, elements: edited });
  const geometry = {
    pieces: trace.elements.length, points: trace.elements.reduce((sum, element) => sum + element.points.length / 2, 0),
    editableDrawElements: trace.elements.every((element) => element.type === "draw" && element.kind === "freehand" && element.points.length >= 6 && element.points.length % 2 === 0),
    finiteCoordinates: trace.elements.every((element) => element.points.every(Number.isFinite)),
    finiteEditedCoordinates: edited.every((element) => element.points.every(Number.isFinite)),
    originalUnchanged: originalPoints === JSON.stringify(trace.elements.map((element) => element.points)),
    movedPoint: { index: pointIndex, before: point, after: pointAt(edited[0]?.points ?? [], pointIndex) },
  };
  prepared = { blob, trace };
  return { worker, geometry, pixels, width: trace.width, height: trace.height,
    sampledWidth: trace.sampledWidth, sampledHeight: trace.sampledHeight,
    selectionEntryPoint: "studio-opencv-selection.maskToPathIR (default runtime)",
    traceSvg: svgFacts(trace.svg), originalSvg: svgFacts(originalExport.svg), editedSvg: svgFacts(editedExport.svg),
    originalExport: { elementCount: originalExport.elementCount, skipped: originalExport.skipped },
    editedExport: { elementCount: editedExport.elementCount, skipped: editedExport.skipped },
    sourcePng: canvas.toDataURL("image/png"), tracedSvg: trace.svg, originalExportSvg: originalExport.svg, editedExportSvg: editedExport.svg };
}

/** 실제 수신 Host의 시각·키보드 검사만 한다. 이 편집기는 원고 commit/save를 승인하지 않는다. */
export function mountStudioCreativeLineartBrowserFixture() {
  if (!prepared || mounted) throw new Error("완료된 실제 트레이싱 한 건으로 화면 검증을 시작해 주세요.");
  const application = document.getElementById("root");
  if (!application) throw new Error("고립 화면 뒤에 보존할 앱 루트를 찾지 못했어요.");
  const route = parseStudioWorkspaceRoute({ pathname: "/studio/work/browser-lineart-work/canvas" });
  if (!route.valid) throw new Error("선화 검증의 원고 주소를 해석하지 못했어요.");
  const room: StudioDocumentLayoutRuntime = { documentKey: studioEditorInstanceKey({ authScopeKey: OWNER, workId: route.workId, remixId: null }),
    projectId: route.projectId, documentId: route.documentId, draftId: route.draftId, documentWorkspace: "draw", draftSessionEpoch: 0,
    instantWorkId: "browser-lineart-instant", liveRoomParam: null, liveInviteRoleParam: null, remixId: route.remixSourceWorkId, workId: route.workId };
  const page: PageState = { id: "browser-lineart-page", elements: [], canvasH: 600, bg: "#ffffff", bgGrad: null };
  let commitAttempts = 0;
  const editor: StudioLineartEditor = { studioAuthUserId: OWNER, studioRoute: route, workId: room.workId, title: "화면 검증용 원고 · 저장하지 않음",
    currentPageId: page.id, currentPageIdRef: { current: page.id }, pagesHistoryRef: { current: [[page]] }, pagesHiRef: { current: 0 }, pagesHi: 0,
    importWorkspaceReady: true, collaborationDocumentLocked: false, pageEditLocked: false, masterEditMode: false,
    captureStudioMutationTicket: () => ({ authScopeKey: OWNER, workId: room.workId, accessGeneration: 1, documentGeneration: 1 }),
    canApplyStudioMutation: () => true, commit: () => { commitAttempts += 1; return false; }, setSelectedId: () => {}, setTool: () => {} };
  const binding = studioLineartPageBinding(editor, room);
  if (!binding) throw new Error("실제 라우트에 맞는 선화 수신 범위를 만들지 못했어요.");
  const pending = studioLineartHandoffs.prepare({ ownerId: OWNER, sourceProjectId: "browser-lineart-source", blob: prepared.blob, name: NAME });
  const lease = studioLineartHandoffs.claim(pending.id, OWNER, binding);
  if (!lease) { studioLineartHandoffs.discard(pending.id, OWNER); throw new Error("검증용 전달의 결과 보관 권한을 얻지 못했어요."); }
  studioLineartHandoffs.retain(lease, prepared.trace); studioLineartHandoffs.release(lease);
  const display = application.style.getPropertyValue("display"); const priority = application.style.getPropertyPriority("display");
  const inert = application.inert;
  const node = document.createElement("div"); node.dataset.studioCreativeLineartBrowserFixture = "true";
  node.style.setProperty("--studio-immersive-menubar-block", `${MENUBAR_HEIGHT}px`);
  const restore = () => {
    if (display) application.style.setProperty("display", display, priority); else application.style.removeProperty("display");
    application.inert = inert;
  };
  try {
    application.style.setProperty("display", "none", "important"); application.inert = true;
    document.body.append(node);
    const root = createRoot(node);
    mounted = { root, node, id: pending.id, restore, commits: () => commitAttempts };
    flushSync(() => root.render(<div className="fixed inset-0 z-[120] overflow-hidden bg-panel text-fg">
      <header data-lineart-fixture-menubar="true" className="absolute inset-x-0 top-0 grid content-center gap-1 border-b border-line px-3"
        style={{ height: MENUBAR_HEIGHT }}>
        <h1 className="text-base font-semibold">선화 수신 화면 검증</h1>
        <p className="text-xs text-fg-2">실제 수신 컴포넌트 · 원고 저장을 수행하지 않는 고립 화면</p>
      </header>
      <StudioDocumentLayoutContext.Provider value={room}>
        <StudioCreativeLineartHandoffHost id={pending.id} editor={editor} />
      </StudioDocumentLayoutContext.Provider>
    </div>));
  } catch (error) {
    if (mounted) unmountStudioCreativeLineartBrowserFixture();
    else {
      try { studioLineartHandoffs.discard(pending.id, OWNER); node.remove(); }
      finally { prepared = null; restore(); }
    }
    throw error;
  }
  return { screenFixtureOnly: true, manuscriptPersistenceTested: false, menuHeight: MENUBAR_HEIGHT };
}

export function readStudioCreativeLineartBrowserFixture() {
  return { mounted: mounted !== null, commitAttempts: mounted?.commits() ?? 0,
    applied: mounted ? studioLineartHandoffs.get(mounted.id, OWNER)?.applied ?? false : false };
}

export function unmountStudioCreativeLineartBrowserFixture() {
  const active = mounted; mounted = null; prepared = null;
  if (active) {
    try { flushSync(() => active.root.unmount()); }
    finally {
      try { studioLineartHandoffs.discard(active.id, OWNER); active.node.remove(); }
      finally { active.restore(); }
    }
  }
}
