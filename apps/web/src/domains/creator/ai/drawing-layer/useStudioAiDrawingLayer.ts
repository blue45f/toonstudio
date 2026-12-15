import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { isEffectivelyHidden, isEffectivelyLocked } from "../../layer/layers";
import { uid } from "../../workspace/studio-id";
import { studioWorkspaceDocumentIdentity } from "../../project/workspace-route";
import { getStudioServerAiStatus, useStudioServerFreeImageQuota, useStudioServerFreeImageStatus } from "../../workspace/server-ai-client";
import { getStudioAiCanvasCapture } from "../assist/assist-canvas-ai-capture";
import { getStudioFreeLayerEditSessionSnapshot, studioFreeLayerEditAiRunning, subscribeStudioFreeLayerEditSession } from "../studio-free-image-layer-edit-session";
import { planStudioAiDrawingLayer } from "./studio-ai-drawing-layer-plan";
import { studioAiDrawingText, type StudioAiDrawingCopyKey } from "./studio-ai-drawing-layer-i18n";

import type { StudioAiCanvasCapture } from "../assist/assist-canvas-ai-capture";
import type { StudioAiDrawingLayerResult } from "./studio-ai-drawing-layer-runtime";
import type { StudioAiDrawingLayerMode, StudioAiDrawingLayerScope, StudioAiLineartStyle, StudioAiShadowDirection } from "./studio-ai-drawing-layer-types";
import type { StudioEditorMutationTicket } from "../../workspace/editor-scope";
import type { StudioInspectorAsideModel } from "../../useStudioInspectorAsideModel";

import { useSession } from "@/domains/auth/public/session/auth-session-store";

export type StudioAiDrawingLayerModel = Pick<StudioInspectorAsideModel,
  "studioRoute" | "currentPageId" | "elements" | "groups" | "selected" | "masterEditMode"
  | "activeSurfaceReviewLocked" | "collaborationDocumentLocked" | "localHiddenElementIds"
  | "soloLayerId" | "canvasH" | "pageGrade" | "webtoonTheme" | "commit" | "setSelectedId"
  | "resetPixelSelectionState" | "captureStudioMutationTicket" | "canApplyStudioMutation">;

type Prepared = {
  readonly capture: StudioAiCanvasCapture;
  readonly ticket: StudioEditorMutationTicket;
  readonly key: string;
  readonly elements: StudioAiDrawingLayerModel["elements"];
};
type Result = Extract<StudioAiDrawingLayerResult, { ok: true }>;
type Notice = { readonly key: StudioAiDrawingCopyKey } | { readonly message: string };

function sourceKey(model: StudioAiDrawingLayerModel, mode: StudioAiDrawingLayerMode, scope: StudioAiDrawingLayerScope, lineartStyle: StudioAiLineartStyle): string {
  return JSON.stringify([
    model.studioRoute ? studioWorkspaceDocumentIdentity(model.studioRoute) : null,
    model.currentPageId, model.masterEditMode, mode, scope, mode === "lineart" ? lineartStyle : null,
    scope === "selected" ? model.selected?.id ?? null : null,
    model.canvasH, model.pageGrade, model.webtoonTheme, model.soloLayerId,
    [...model.localHiddenElementIds].sort(), model.groups.map(({ id, hidden, locked }) => [id, hidden, locked]),
  ]);
}

function targetIssue(model: StudioAiDrawingLayerModel, scope: StudioAiDrawingLayerScope): StudioAiDrawingCopyKey | null {
  if (model.masterEditMode || model.activeSurfaceReviewLocked || model.collaborationDocumentLocked) return "locked";
  if (scope === "selected") {
    const selected = model.selected;
    if (selected?.type !== "image" || model.localHiddenElementIds.has(selected.id)
      || isEffectivelyHidden(selected, model.groups)) return "selectedRequired";
    if (isEffectivelyLocked(selected, model.groups)) return "locked";
  }
  return null;
}

/** 입력 준비·생성·수동 삽입의 수명은 현재 열린 대화 상자만 소유한다. */
export function useStudioAiDrawingLayer(model: StudioAiDrawingLayerModel, initialMode: StudioAiDrawingLayerMode) {
  const [mode, setMode] = useState(initialMode);
  const [lineartStyle, setLineartStyle] = useState<StudioAiLineartStyle>("basic");
  const activeLineartStyle = mode === "lineart" ? lineartStyle : "basic";
  const [scope, setScope] = useState<StudioAiDrawingLayerScope>(model.selected?.type === "image" ? "selected" : "visible");
  const [direction, setDirection] = useState<StudioAiShadowDirection>("top-left");
  const [rights, setRights] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [running, setRunning] = useState(false);
  const [source, setSource] = useState<Prepared | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refresh, setRefresh] = useState(0);
  const modelRef = useRef(model);
  const stateRef = useRef({ mode, scope, lineartStyle: activeLineartStyle });
  const sourceRef = useRef<Prepared | null>(null);
  const resultRef = useRef<Result | null>(null);
  const mountedRef = useRef(true);
  const prepareRef = useRef<AbortController | null>(null);
  const generateRef = useRef<AbortController | null>(null);
  const status = useStudioServerFreeImageStatus();
  const quota = useStudioServerFreeImageQuota();
  const signedIn = useSession().status === "authenticated";
  const session = useSyncExternalStore(subscribeStudioFreeLayerEditSession, getStudioFreeLayerEditSessionSnapshot, getStudioFreeLayerEditSessionSnapshot);
  const otherRunning = studioFreeLayerEditAiRunning(session);
  const references = status?.configured && status.references?.configured ? status.references : null;

  const isCurrent = (prepared: Prepared) => {
    const current = modelRef.current;
    return current.canApplyStudioMutation(prepared.ticket)
      && prepared.elements === current.elements && prepared.key === sourceKey(current, stateRef.current.mode, stateRef.current.scope, stateRef.current.lineartStyle)
      && targetIssue(current, stateRef.current.scope) === null && prepared.capture.isCurrent();
  };

  useLayoutEffect(() => {
    modelRef.current = model;
    stateRef.current = { mode, scope, lineartStyle: activeLineartStyle };
    const current = sourceRef.current;
    if (current && !isCurrent(current)) {
      prepareRef.current?.abort();
      generateRef.current?.abort();
      sourceRef.current = null;
      resultRef.current = null;
      setSource(null);
      setResult(null);
      setRights(false);
      setNotice({ key: "changed" });
    }
  }, [model, mode, scope, activeLineartStyle]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      prepareRef.current?.abort();
      generateRef.current?.abort();
      sourceRef.current = null;
      resultRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (!status) void getStudioServerAiStatus().catch(() => undefined);
  }, [status]);
  useEffect(() => { if (!signedIn) generateRef.current?.abort(); }, [signedIn]);

  async function prepare(): Promise<void> {
    prepareRef.current?.abort();
    generateRef.current?.abort();
    const controller = new AbortController();
    prepareRef.current = controller;
    sourceRef.current = null;
    resultRef.current = null;
    setSource(null); setResult(null); setRights(false); setNotice(null); setPreparing(true);
    const current = modelRef.current;
    const selected = current.selected;
    const basis = { key: sourceKey(current, mode, scope, activeLineartStyle), elements: current.elements, ticket: current.captureStudioMutationTicket() };
    const owns = () => mountedRef.current && prepareRef.current === controller && !controller.signal.aborted
      && modelRef.current.canApplyStudioMutation(basis.ticket)
      && basis.elements === modelRef.current.elements && basis.key === sourceKey(modelRef.current, stateRef.current.mode, stateRef.current.scope, stateRef.current.lineartStyle);
    try {
      const issue = targetIssue(current, scope);
      if (issue) { setNotice({ key: issue }); return; }
      if (!current.canApplyStudioMutation(basis.ticket)) { setNotice({ key: "locked" }); return; }
      const capture = getStudioAiCanvasCapture();
      if (!capture) { setNotice({ key: "unavailable" }); return; }
      if (scope === "selected" && selected?.type !== "image") { setNotice({ key: "selectedRequired" }); return; }
      const captured = await capture({
        pageId: current.currentPageId, elements: current.elements,
        excludedIds: new Set(current.localHiddenElementIds),
        scope: scope === "selected" && selected?.type === "image" ? { imageId: selected.id } : "visible",
        background: mode === "lineart" ? "white" : "transparent",
        frameTheme: current.webtoonTheme, maxEdge: 1024, signal: controller.signal,
      });
      if (!owns() || !captured.isCurrent()) {
        if (mountedRef.current && prepareRef.current === controller && !controller.signal.aborted) setNotice({ key: "changed" });
        return;
      }
      const prepared = { ...basis, capture: captured };
      sourceRef.current = prepared;
      setSource(prepared);
    } catch (error) {
      if (!owns()) {
        if (mountedRef.current && prepareRef.current === controller && !controller.signal.aborted) setNotice({ key: "changed" });
        return;
      }
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      setNotice({ key: code === "empty" ? "empty" : code === "changed" ? "changed" : code === "unsupported" ? "unsupported" : code === "unavailable" ? "unavailable" : "invalid" });
    } finally {
      if (mountedRef.current && prepareRef.current === controller) setPreparing(false);
    }
  }
  const prepareEvent = useEffectEvent(() => { void prepare(); });
  useEffect(() => {
    let active = true;
    // StrictMode에서 같은 커밋의 첫 effect가 캡처 잠금을 잡기 전에 정리할 수 있게 한다.
    queueMicrotask(() => { if (active) prepareEvent(); });
    return () => { active = false; };
  }, [mode, scope, activeLineartStyle, refresh]);

  const lock: StudioAiDrawingCopyKey | null = targetIssue(model, scope) ?? (!references ? "unavailable"
    : !signedIn ? "signedOut" : otherRunning ? "busy"
      : quota?.userRemaining === 0 || quota?.coolingDownUntil !== undefined ? "quota" : null);

  async function generate(): Promise<void> {
    const prepared = sourceRef.current;
    if (generateRef.current || preparing || !prepared || !references || lock) return;
    if (!rights) { setNotice({ key: "rightsRequired" }); return; }
    if (!isCurrent(prepared)) { setNotice({ key: "changed" }); return; }
    const controller = new AbortController();
    generateRef.current = controller;
    resultRef.current = null; setResult(null); setRunning(true); setNotice(null);
    const current = () => mountedRef.current && generateRef.current === controller && !controller.signal.aborted && isCurrent(prepared);
    try {
      const runtime = await import("./studio-ai-drawing-layer-runtime");
      if (!current()) return;
      const generated = await runtime.generateStudioAiDrawingLayer({
        sourceDataUrl: prepared.capture.dataUrl, mode, direction, lineartStyle: activeLineartStyle,
        referenceMaxEdge: references.maxEdge, referenceModel: references.model, signal: controller.signal,
      });
      if (!current()) return;
      if (!generated.ok) { setNotice(generated.reason === "provider" && generated.message ? { message: generated.message } : { key: generated.reason === "provider" ? "invalid" : generated.reason }); return; }
      resultRef.current = generated;
      setResult(generated);
    } catch {
      if (current()) setNotice({ key: "invalid" });
    } finally {
      if (generateRef.current === controller) generateRef.current = null;
      if (mountedRef.current) setRunning(false);
    }
  }

  function apply(): void {
    const prepared = sourceRef.current;
    const pending = resultRef.current;
    if (!prepared || !pending || !isCurrent(prepared)) { setNotice({ key: "changed" }); return; }
    const current = modelRef.current;
    const id = uid();
    const plan = planStudioAiDrawingLayer({
      elements: current.elements, expectedElements: prepared.elements, id, src: pending.src,
      width: prepared.capture.documentWidth, height: prepared.capture.documentHeight,
      name: studioAiDrawingText(stateRef.current.mode), provenance: pending.provenance,
    });
    if (!plan || !isCurrent(prepared)) { setNotice({ key: "changed" }); return; }
    if (!current.commit(plan, undefined, current.currentPageId)) { setNotice({ key: "refused" }); return; }
    sourceRef.current = null; resultRef.current = null; setSource(null); setResult(null);
    current.setSelectedId(id); current.resetPixelSelectionState(null);
    setNotice({ key: "applied" });
  }
  function cancel(): void {
    prepareRef.current?.abort(); generateRef.current?.abort();
    setNotice({ key: "cancelled" });
  }
  return {
    mode, setMode, scope, setScope, lineartStyle, setLineartStyle, direction, setDirection, rights, setRights,
    preparing, running, source, result, notice, lock, status, applyBlocked: targetIssue(model, scope) !== null,
    prepare: () => setRefresh((value) => value + 1), generate, apply, cancel,
    discard: () => { resultRef.current = null; setResult(null); setNotice(null); },
  };
}
