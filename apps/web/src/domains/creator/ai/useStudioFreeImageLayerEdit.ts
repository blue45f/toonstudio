/**
 * 그림 레이어 AI 지우기·채우기·넓히기 대화 상자의 상태와 동작(REA 8회차).
 *
 * - 열 때 표시 가능한 원본을 엔진 입력으로 준비하고(스냅숏), 캔버스 픽셀 선택이 있으면 그 영역을 마스크로 미리 칠한다.
 * - 기기에서 지우기는 대화 상자에 묶는다(닫으면 취소, 다시 해도 비용이 없다). AI 요청은 세션 저장소에 맡겨 대화 상자를
 *   닫아도 계속되고, 결과는 같은 대상의 대화 상자가 열려 있으면 자동 반영, 아니면 다음에 열 때 고르게 한다.
 * - 반영은 다음 프레임 뒤 최신 모델(ref)로 대상 키·대상 검사·요청 때 src를 다시 확인한 뒤 commit 한 번으로 한다.
 *   그림이 바뀌었으면 덮어쓰지 않고, 지우기·채우기 결과는 새 레이어로 넣을 수 있게 남긴다. 넓히기 프레임은 반영할 때의
 *   요소로 다시 계산한다. 그 사이 대화 상자가 닫히거나 기기 지우기가 취소되면 반영하지 않는다.
 * - AI 버튼은 로그인하지 않았거나, 이 대상에 반영하지 않은 결과가 있거나, 장수·잠시 쉼 같은 서버 사정이 있으면 잠근다.
 * 무거운 실행부는 사용 시점에 import()로 불러온다.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { studioCanvasDecodedPixelLimit } from "../canvas/studio-canvas-image-io";
import { CANVAS_W } from "../studio-assets";
import { uid } from "../workspace/studio-id";
import {
  getStudioServerAiStatus,
  readStudioServerFreeImageQuota,
  useStudioServerFreeImageQuota,
  useStudioServerFreeImageStatus,
} from "../workspace/server-ai-client";
import { studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import { isSelectionUsable } from "../studio-selection-tools";

import {
  planStudioFreeLayerEditCommit,
  planStudioFreeLayerEditNewLayer,
  planStudioFreeLayerExpandPadding,
  studioFreeLayerExpandPresets,
  type StudioFreeLayerExpandPlan,
  type StudioFreeLayerExpandRequest,
} from "./studio-free-image-layer-edit-plan";
import type { StudioFreeLayerEditMode } from "./studio-free-image-layer-edit-request";
import { DEFAULT_FREE_IMAGE_RELIGHT } from "./studio-free-image-relight-settings";
import { planStudioFreeImageRelightInsertion } from "./studio-free-image-relight-insertion";
import {
  cancelStudioFreeLayerEditEntry,
  claimStudioFreeLayerEditAutoApply,
  findStudioFreeLayerEditEntry,
  getStudioFreeLayerEditSessionSnapshot,
  markStudioFreeLayerEditEntryStale,
  registerStudioFreeLayerEditOpenTarget,
  removeStudioFreeLayerEditEntry,
  setStudioFreeLayerEditKeepBackup,
  setStudioFreeLayerEditRightsConfirmed,
  settleStudioFreeLayerEditEntry,
  startStudioFreeLayerEditEntry,
  studioFreeLayerEditAiRunning,
  subscribeStudioFreeLayerEditSession,
  type StudioFreeLayerEditEntry,
  type StudioFreeLayerEditRequestRecord,
} from "./studio-free-image-layer-edit-session";
import {
  inspectStudioFreeLayerEditTarget,
  studioFreeLayerEditBackupRequired,
  studioFreeLayerEditPixelLimit,
  type StudioFreeLayerEditTargetCode,
} from "./studio-free-image-layer-edit-target";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";
import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { translateNow } from "@/shared/lib/i18n";

type ImageLayer = Extract<El, { type: "image" }>;

/** 대화 상자가 문구로 옮길 알림. */
export type StudioFreeLayerEditNotice =
  | { readonly kind: "applied" | "cancelled" | "refused" | "stale" | "deviceFailed" | "emptyMask" | "promptRequired" | "rightsRequired" }
  | { readonly kind: "target"; readonly code: StudioFreeLayerEditTargetCode; readonly values?: Readonly<Record<string, number>> }
  | { readonly kind: "server"; readonly text: string };

export type StudioFreeLayerEditSnapshot =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly dataUrl: string; readonly width: number; readonly height: number; readonly prefilledMask: string | null }
  | { readonly status: "failed"; readonly code: StudioFreeLayerEditTargetCode; readonly values?: Readonly<Record<string, number>> };

/** AI 버튼을 잠그는 이유. */
export type StudioFreeLayerEditAiLock =
  | "unavailable"
  | "signedOut"
  | "pendingResult"
  | "exhausted"
  | "coolingDown"
  | "busyElsewhere";

/** 대화 상자를 연 모델에서 대상 키를 만든다(작업 문서·마스터 편집·페이지·요소). 그림이 없으면 null. */
export function studioFreeLayerEditTargetKey(
  model: Pick<StudioInspectorAsideModel, "studioRoute" | "masterEditMode" | "currentPageId" | "selected">,
): string | null {
  if (model.selected?.type !== "image") return null;
  return JSON.stringify([
    model.studioRoute ? studioWorkspaceDocumentIdentity(model.studioRoute) : null,
    model.masterEditMode,
    model.currentPageId,
    model.selected.id,
  ]);
}

const nextFrame = () => new Promise<void>((resolve) => {
  if (typeof globalThis.requestAnimationFrame === "function") globalThis.requestAnimationFrame(() => resolve());
  else globalThis.setTimeout(resolve, 0);
});

function targetContext(model: StudioInspectorAsideModel, mode: StudioFreeLayerEditMode, keepBackup: boolean) {
  return {
    mode,
    masterEditMode: model.masterEditMode,
    groups: model.groups,
    reviewLocked: model.activeSurfaceReviewLocked,
    collaborationLocked: model.collaborationDocumentLocked,
    keepBackup,
  };
}

export function useStudioFreeImageLayerEdit(model: StudioInspectorAsideModel, initialMode: StudioFreeLayerEditMode) {
  const modelRef = useRef(model);
  useLayoutEffect(() => {
    modelRef.current = model;
  });
  const [mode, setMode] = useState(initialMode);
  const [prompt, setPrompt] = useState("");
  const [relightSettings, setRelightSettings] = useState(DEFAULT_FREE_IMAGE_RELIGHT);
  const [expandRequest, setExpandRequest] = useState<StudioFreeLayerExpandRequest>({
    kind: "sides",
    sides: { top: false, bottom: false, left: false, right: false },
    ratio: 0.5,
  });
  const [snapshot, setSnapshot] = useState<StudioFreeLayerEditSnapshot>({ status: "loading" });
  const [mask, setMask] = useState("");
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [notice, setNotice] = useState<StudioFreeLayerEditNotice | null>(null);
  const [pixelLimit] = useState(() => studioFreeLayerEditPixelLimit(studioCanvasDecodedPixelLimit()));
  const deviceRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const snapshotScopeRef = useRef<{ key: string | null; src: string } | null>(null);
  const relightBasisRef = useRef<{ entryId: number; elements: readonly El[]; targetKey: string } | null>(null);
  const statusRequestedRef = useRef(false);
  const session = useSyncExternalStore(subscribeStudioFreeLayerEditSession, getStudioFreeLayerEditSessionSnapshot, getStudioFreeLayerEditSessionSnapshot);
  const serverStatus = useStudioServerFreeImageStatus();
  const quota = useStudioServerFreeImageQuota();
  const signedIn = useSession().status === "authenticated";

  const selected = model.selected?.type === "image" ? model.selected : null;
  const targetKey = studioFreeLayerEditTargetKey(model);
  const readable = model.selectedReadableImageSource;
  const entry = targetKey ? findStudioFreeLayerEditEntry(targetKey, session) : undefined;
  const backupForced = selected ? studioFreeLayerEditBackupRequired(selected) : false;
  const keepBackup = mode === "relight" || session.keepBackup || backupForced;
  const references = serverStatus?.configured && serverStatus.references?.configured ? serverStatus.references : null;
  // 서버는 로그인하지 않은 요청을 그림을 받은 뒤에 거절하므로, 보내기 전에 여기서 막는다.
  const aiLock: StudioFreeLayerEditAiLock | null = !references
    ? "unavailable"
    : !signedIn
      ? "signedOut"
      : entry?.status === "ready"
        ? "pendingResult"
        : quota?.userRemaining === 0
          ? "exhausted"
          : quota?.coolingDownUntil !== undefined
            ? "coolingDown"
            : studioFreeLayerEditAiRunning(session) && entry?.status !== "running"
              ? "busyElsewhere"
              : null;
  const natural = snapshot.status === "ready" ? { width: snapshot.width, height: snapshot.height } : undefined;
  const blocked = inspectStudioFreeLayerEditTarget(model.selected, {
    ...targetContext(model, mode, keepBackup),
    ...(natural ? { natural, pixelLimit } : {}),
  });
  const frameElement = selected?.frameClipId
    ? model.elements.find((el): el is Extract<El, { type: "frame" }> => el.id === selected.frameClipId && el.type === "frame")
    : undefined;
  const frame = frameElement ? { x: frameElement.x, y: frameElement.y, width: frameElement.width, height: frameElement.height } : null;
  const presets = selected ? studioFreeLayerExpandPresets(selected, frame, CANVAS_W) : { frame: false, page: false, sides: false };
  const expandPlan: StudioFreeLayerExpandPlan | null = selected && natural
    ? planStudioFreeLayerExpandPadding(selected, natural, expandRequest, { frame, pageWidth: CANVAS_W, pixelLimit })
    : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      deviceRef.current?.abort();
      const relight = relightBasisRef.current;
      if (relight) {
        cancelStudioFreeLayerEditEntry(relight.entryId);
        removeStudioFreeLayerEditEntry(relight.entryId);
        relightBasisRef.current = null;
      }
    };
  }, []);

  useEffect(() => (targetKey ? registerStudioFreeLayerEditOpenTarget(targetKey) : undefined), [targetKey]);

  // 상태를 아직 받지 못했으면 열 때 한 번 받는다(무료 이미지 AI 준비 판정).
  useEffect(() => {
    if (serverStatus || statusRequestedRef.current) return;
    statusRequestedRef.current = true;
    void getStudioServerAiStatus().catch(() => undefined);
  }, [serverStatus]);

  // 원고 교체·다른 페이지·되돌리기 뒤에는 이전 조명 결과를 새 원고에 넣지 않는다.
  useLayoutEffect(() => {
    const basis = relightBasisRef.current;
    if (!basis || (model.elements === basis.elements && targetKey === basis.targetKey)) return;
    cancelStudioFreeLayerEditEntry(basis.entryId);
    removeStudioFreeLayerEditEntry(basis.entryId);
    relightBasisRef.current = null;
    setNotice({ kind: "stale" });
  }, [model.elements, targetKey]);

  const selectedId = selected?.id ?? null;
  useEffect(() => {
    if (!readable || !selectedId) return;
    const controller = new AbortController();
    const snapshotScope = { key: targetKey, src: readable };
    snapshotScopeRef.current = null;
    setSnapshot({ status: "loading" });
    void (async () => {
      try {
        const runtime = await import("./studio-free-image-layer-edit");
        const result = await runtime.snapshotStudioFreeLayerSource(readable, { signal: controller.signal, maxPixels: pixelLimit });
        if (controller.signal.aborted) return;
        if (!result.ok) {
          if (result.code !== "cancelled") {
            setSnapshot(result.code === "tooLarge"
              ? { status: "failed", code: "tooLarge", values: { pixels: result.pixels, limit: result.limit } }
              : { status: "failed", code: "unreadable" });
          }
          return;
        }
        // 캔버스 선택이 있으면 그 영역을 미리 칠해 둔다(호스트 채우기와 같은 마스크 계산).
        const current = modelRef.current;
        const element = current.selected?.type === "image" && current.selected.id === selectedId ? current.selected : null;
        const prefilledMask = element && isSelectionUsable(current.pixelSel) && current.pixelSel
          ? runtime.rasterizeStudioFreeLayerSelectionMask(current.pixelSel, element, result)
          : null;
        snapshotScopeRef.current = snapshotScope;
        setSnapshot({ status: "ready", dataUrl: result.dataUrl, width: result.width, height: result.height, prefilledMask });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ status: "failed", code: "unreadable" });
      }
    })();
    return () => controller.abort();
  }, [readable, selectedId, pixelLimit, targetKey]);

  /** 결과를 같은 레이어에 반영한다(다음 프레임 뒤 최신 모델로 다시 확인). signal은 기기 지우기의 취소 신호다. */
  async function applyResult(
    request: StudioFreeLayerEditRequestRecord,
    result: { readonly src: string; readonly provenance?: StudioAiGeneratedAssetProvenance },
    entryId?: number,
    signal?: AbortSignal,
  ): Promise<void> {
    await nextFrame();
    // 그 사이 닫혔으면 반영하지 않는다(AI 결과는 세션에 남아 다음에 열 때 고른다).
    if (!mountedRef.current) return;
    if (signal?.aborted) {
      setNotice({ kind: "cancelled" });
      return;
    }
    const current = modelRef.current;
    const element = current.selected;
    // 다른 대상을 보고 있으면 결과를 그대로 보관한다(같은 대상으로 돌아와 열면 다시 고를 수 있다).
    if (studioFreeLayerEditTargetKey(current) !== request.targetKey || element?.type !== "image") return;
    const keep = getStudioFreeLayerEditSessionSnapshot().keepBackup || studioFreeLayerEditBackupRequired(element);
    const plan = planStudioFreeLayerEditCommit({
      elements: current.elements,
      groups: current.groups,
      targetId: element.id,
      expectedSrc: request.expectedSrc,
      nextSrc: result.src,
      ...(request.expand ? { expand: request.expand } : {}),
      ...(result.provenance ? { provenance: result.provenance } : {}),
      keepBackup: keep,
      backupName: translateNow("studio.freeImageLayerEdit.backup.layerName", "AI 편집 전 원본"),
    });
    if (!plan.ok) {
      if (plan.reason === "changed" || plan.reason === "missing") {
        if (entryId !== undefined) markStudioFreeLayerEditEntryStale(entryId);
        setNotice({ kind: "stale" });
      } else setNotice({ kind: "target", code: plan.reason });
      return;
    }
    const reason = inspectStudioFreeLayerEditTarget(element, targetContext(current, request.mode, keep));
    if (reason) {
      setNotice({ kind: "target", code: reason });
      return;
    }
    if (!current.commit(plan.elements)) {
      setNotice({ kind: "refused" });
      return;
    }
    if (entryId !== undefined) removeStudioFreeLayerEditEntry(entryId);
    // 반영 뒤 ⌘Z가 선택 이력이 아니라 문서 이력으로 가게 선택 이력을 새로 만든다(넓히기는 선택이 어긋나 비운다).
    current.resetPixelSelectionState(request.mode === "expand" ? null : current.pixelSel);
    setNotice({ kind: "applied" });
  }

  const settledEntry = useEffectEvent((settled: StudioFreeLayerEditEntry) => {
    if (settled.status === "failed") {
      // 실패는 이 대화 상자에서 한 번 알리고 지운다(다음 요청은 새로 시작한다).
      removeStudioFreeLayerEditEntry(settled.id);
      if (relightBasisRef.current?.entryId === settled.id) relightBasisRef.current = null;
      setNotice({ kind: "server", text: settled.error ?? "" });
      return;
    }
    const claimed = settled.autoApply ? claimStudioFreeLayerEditAutoApply(settled.id) : null;
    if (claimed?.result) void applyResult(claimed.request, claimed.result, claimed.id);
  });
  useEffect(() => {
    if (entry && entry.status !== "running") settledEntry(entry);
  }, [entry]);

  function requestRecord(element: ImageLayer, key: string, recordMode: StudioFreeLayerEditMode): StudioFreeLayerEditRequestRecord {
    return { targetKey: key, elementId: element.id, expectedSrc: element.src, element, mode: recordMode };
  }

  /** 실행 전 공통 검사. 통과하면 지금 대상과 키를 돌려준다. */
  function preflight(runMode: StudioFreeLayerEditMode): { readonly element: ImageLayer; readonly key: string; readonly dataUrl: string } | null {
    const current = modelRef.current;
    const element = current.selected?.type === "image" ? current.selected : null;
    const key = studioFreeLayerEditTargetKey(current);
    if (!element || !key || snapshot.status !== "ready") return null;
    if (runMode === "relight" && (snapshotScopeRef.current?.key !== key
      || snapshotScopeRef.current.src !== current.selectedReadableImageSource)) return null;
    const reason = inspectStudioFreeLayerEditTarget(element, {
      ...targetContext(current, runMode, keepBackup),
      natural: { width: snapshot.width, height: snapshot.height },
      pixelLimit,
    });
    if (reason) {
      setNotice({ kind: "target", code: reason });
      return null;
    }
    if ((runMode === "remove" || runMode === "fill") && !mask) {
      setNotice({ kind: "emptyMask" });
      return null;
    }
    return { element, key, dataUrl: snapshot.dataUrl };
  }

  async function eraseOnDevice(): Promise<void> {
    if (deviceBusy || entry?.status === "running") return;
    const ready = preflight("remove");
    if (!ready) return;
    const controller = new AbortController();
    deviceRef.current = controller;
    setDeviceBusy(true);
    setNotice(null);
    try {
      const runtime = await import("./studio-free-image-layer-edit");
      const result = await runtime.eraseStudioFreeLayerOnDevice({ sourceDataUrl: ready.dataUrl, maskDataUrl: mask, signal: controller.signal });
      if (controller.signal.aborted) {
        if (mountedRef.current) setNotice({ kind: "cancelled" });
        return;
      }
      if (!result.ok) {
        setNotice(result.code === "emptyMask" ? { kind: "emptyMask" } : result.code === "unreadable" ? { kind: "target", code: "unreadable" } : { kind: "deviceFailed" });
        return;
      }
      await applyResult(requestRecord(ready.element, ready.key, "remove"), { src: result.src }, undefined, controller.signal);
    } catch {
      if (mountedRef.current) setNotice({ kind: "deviceFailed" });
    } finally {
      if (deviceRef.current === controller) deviceRef.current = null;
      if (mountedRef.current) setDeviceBusy(false);
    }
  }

  async function runAi(runMode: StudioFreeLayerEditMode): Promise<void> {
    if (deviceBusy || aiLock || !references) return;
    if (!session.rightsConfirmed) {
      setNotice({ kind: "rightsRequired" });
      return;
    }
    if (runMode === "fill" && !prompt.trim()) {
      setNotice({ kind: "promptRequired" });
      return;
    }
    const ready = preflight(runMode);
    if (!ready || !natural) return;
    let record = requestRecord(ready.element, ready.key, runMode);
    if (runMode === "expand") {
      if (!expandPlan?.ok) return;
      record = { ...record, expand: { padding: expandPlan.padding, natural } };
    }
    // 다른 AI 요청이 진행 중이면 열지 않는다(aiLock이 이유를 보인다).
    const started = startStudioFreeLayerEditEntry(record);
    if (!started) return;
    setNotice(null);
    const { entry: running, signal } = started;
    if (runMode === "relight") relightBasisRef.current = { entryId: running.id, elements: modelRef.current.elements, targetKey: ready.key };
    try {
      const runtime = await import("./studio-free-image-layer-edit");
      const common = {
        sourceDataUrl: ready.dataUrl,
        elementId: ready.element.id,
        referenceMaxEdge: references.maxEdge,
        referenceModel: references.model,
        signal,
      };
      const result = runMode === "relight"
        ? await (await import("./studio-free-image-relight")).relightStudioFreeLayerWithFreeImage({ ...common, settings: relightSettings })
        : record.expand
          ? await runtime.expandStudioFreeLayerWithFreeImage({ ...common, padding: record.expand.padding, pixelLimit })
          : await runtime.editStudioFreeLayerWithFreeImage({ ...common, mode: runMode === "fill" ? "fill" : "remove", maskDataUrl: mask, prompt });
      if (signal.aborted) {
        removeStudioFreeLayerEditEntry(running.id);
        if (mountedRef.current) setNotice({ kind: "cancelled" });
        return;
      }
      if (!result.ok) {
        // 서비스 전체 한도와 제공자 속도 제한은 같은 오류라 "UTC 자정 이후" 대신 잠시 뒤 다시 하라고 알린다.
        const coolingDown = result.code === "free_exhausted" && readStudioServerFreeImageQuota()?.coolingDownUntil !== undefined;
        settleStudioFreeLayerEditEntry(running.id, {
          error: coolingDown
            ? translateNow("studio.freeImageLayerEdit.quota.coolingDown", "무료 이미지 AI 요청이 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요. 기기에서 지우기는 계속 쓸 수 있어요.")
            : result.error,
        });
        return;
      }
      settleStudioFreeLayerEditEntry(running.id, { result: { src: result.data.src, provenance: result.data.provenance } });
    } catch {
      settleStudioFreeLayerEditEntry(running.id, { error: translateNow("studio.freeImageLayerEdit.error.unreadable", "그림 픽셀을 읽지 못했어요. 다른 사이트에서 가져온 그림일 수 있으니 그림 파일을 다시 올려 주세요.") });
    }
  }

  function applyAsNewLayer(pending: StudioFreeLayerEditEntry): void {
    const current = modelRef.current;
    if (!pending.result || pending.request.mode === "expand") return;
    if (studioFreeLayerEditTargetKey(current) !== pending.request.targetKey) return;
    // 새 레이어도 문서를 고치므로 마스터 편집·검토 잠금·공동 작업 잠금을 다시 본다(그룹 잠금은 계획이 그룹 밖에 넣는다).
    const lock = current.masterEditMode
      ? "masterEdit"
      : current.activeSurfaceReviewLocked
        ? "reviewLocked"
        : current.collaborationDocumentLocked
          ? "collabLocked"
          : null;
    if (lock) {
      setNotice({ kind: "target", code: lock });
      return;
    }
    const id = uid();
    if (pending.request.mode === "relight") {
      const basis = relightBasisRef.current;
      if (!basis || basis.entryId !== pending.id || current.elements !== basis.elements) {
        setNotice({ kind: "stale" });
        return;
      }
      const reason = inspectStudioFreeLayerEditTarget(current.selected, targetContext(current, "relight", true));
      if (reason) { setNotice({ kind: "target", code: reason }); return; }
      const plan = planStudioFreeImageRelightInsertion({
        elements: current.elements, groups: current.groups, snapshot: pending.request.element, id,
        src: pending.result.src, provenance: pending.result.provenance,
        name: translateNow("studio.aiRelighting.layerName", "AI 조명 보정"),
      });
      if (!plan.ok) {
        setNotice(plan.reason === "changed" ? { kind: "stale" } : { kind: "target", code: plan.reason });
        return;
      }
      if (!current.commit(plan.elements)) { setNotice({ kind: "refused" }); return; }
      relightBasisRef.current = null;
      removeStudioFreeLayerEditEntry(pending.id);
      current.setSelectedId(id);
      current.resetPixelSelectionState(null);
      setNotice({ kind: "applied" });
      return;
    }
    const elements = planStudioFreeLayerEditNewLayer({
      elements: current.elements,
      groups: current.groups,
      targetId: pending.request.elementId,
      snapshot: pending.request.element,
      src: pending.result.src,
      id,
      name: translateNow("studio.freeImageLayerEdit.result.layerName", "AI 편집 결과"),
      provenance: pending.result.provenance,
    });
    if (!current.commit(elements)) {
      setNotice({ kind: "refused" });
      return;
    }
    removeStudioFreeLayerEditEntry(pending.id);
    current.setSelectedId(id);
    setNotice({ kind: "applied" });
  }

  function cancel(): void {
    deviceRef.current?.abort();
    if (entry?.status === "running") cancelStudioFreeLayerEditEntry(entry.id);
  }

  function changeMode(next: StudioFreeLayerEditMode): void {
    setMode(next);
    setNotice(null);
  }

  return {
    mode,
    changeMode,
    prompt,
    setPrompt,
    relightSettings,
    setRelightSettings,
    expandRequest,
    setExpandRequest,
    expandPlan,
    presets,
    snapshot,
    mask,
    setMask,
    selected,
    blocked,
    entry,
    deviceBusy,
    aiRunning: entry?.status === "running",
    aiLock,
    references,
    serverStatus,
    quota,
    rightsConfirmed: session.rightsConfirmed,
    setRightsConfirmed: setStudioFreeLayerEditRightsConfirmed,
    keepBackup,
    backupForced,
    setKeepBackup: setStudioFreeLayerEditKeepBackup,
    notice,
    eraseOnDevice,
    runAi,
    applyEntry: (pending: StudioFreeLayerEditEntry) => {
      if (pending.request.mode === "relight") applyAsNewLayer(pending);
      else if (pending.result) void applyResult(pending.request, pending.result, pending.id);
    },
    applyAsNewLayer,
    discard: (pending: StudioFreeLayerEditEntry) => {
      removeStudioFreeLayerEditEntry(pending.id);
      if (relightBasisRef.current?.entryId === pending.id) relightBasisRef.current = null;
      setNotice(null);
    },
    cancel,
    undo: () => {
      model.undoDocument?.();
      setNotice(null);
    },
    canUndo: Boolean(model.canUndoDocument && model.undoDocument),
  };
}

export type StudioFreeImageLayerEditState = ReturnType<typeof useStudioFreeImageLayerEdit>;
