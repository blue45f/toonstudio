import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { RegionRectBounds, WorkbenchDocumentState, WorkbenchLayer } from "../generative/layered-stage-canvas-engine";

import type { IllustrationGenerationResult } from "./illustration-generation";
import type { IllustrationFalQueryResult, IllustrationFalRecoveryScope } from "./illustration-fal-recovery";
import { subscribeIllustrationFalReceipts } from "./illustration-fal-receipts";
import { createIllustrationFalScopeGuard, type IllustrationFalScopeGuard } from "./illustration-fal-queue";
import { assertRegisteredIllustrationTrainedModel, currentIllustrationTrainedModelScope, loadIllustrationTrainedModels,
  subscribeIllustrationTrainedModels, validateIllustrationTrainedModel, type IllustrationTrainedModel } from "./illustration-trained-models";
import { extractIllustrationInk, retainIllustrationHistory } from "./illustration-result-assets";
import { decodeIllustrationImage, encodeIllustrationPng, throwIfIllustrationAborted } from "./illustration-raster";
import { getIllustrationTool, type IllustrationToolId, type IllustrationToolOptions } from "./illustration-tool-catalog";
import { inspectIllustrationResultImage, prepareIllustrationLayers, type IllustrationRenderedResult } from "./illustration-workbench-bridge";

export interface IllustrationExecutionInput {
  readonly trainedModel?: IllustrationTrainedModel | null;
  readonly tool: IllustrationToolId;
  readonly options: IllustrationToolOptions;
  readonly sourceDataUrl?: string;
  readonly secondaryDataUrl?: string;
  readonly additionalDataUrls?: readonly string[];
}

interface IllustrationTarget {
  readonly actorId?: string | null;
  readonly accountScope?: string;
  readonly trainedModel?: IllustrationTrainedModel;
  readonly recoveredReceipt?: true;
  readonly assertReceiptCurrent?: () => void;
  readonly document: WorkbenchDocumentState;
  readonly identity: string;
  readonly revision: number;
  readonly region: RegionRectBounds;
}

interface IllustrationRequest extends IllustrationExecutionInput {
  readonly operationId: string;
  readonly target: IllustrationTarget;
}

export interface IllustrationPreview {
  readonly id: string;
  readonly label: string;
  readonly sourceDataUrl?: string;
  readonly target: IllustrationTarget;
  readonly result: IllustrationRenderedResult;
}

export interface IllustrationRunnerProps {
  readonly actorId?: string | null;
  readonly document: WorkbenchDocumentState;
  readonly documentIdentity: string;
  readonly revision: number;
  readonly region: RegionRectBounds;
  readonly onApply: (expectedDocument: WorkbenchDocumentState, layers: readonly WorkbenchLayer[]) => void;
}

function isLocalTool(tool: IllustrationToolId): tool is "shading" | "remove-background" | "separate-layers" | "upscale" {
  return tool === "shading" || tool === "remove-background" || tool === "separate-layers" || tool === "upscale";
}

interface IllustrationRegistrySnapshot {
  readonly actorId: IllustrationRunnerProps["actorId"];
  readonly accountScope: string | null;
  readonly models: readonly IllustrationTrainedModel[];
}

function readRegistrySnapshot(actorId: IllustrationRunnerProps["actorId"]): IllustrationRegistrySnapshot {
  return { actorId, accountScope: currentIllustrationTrainedModelScope(actorId), models: loadIllustrationTrainedModels(actorId) };
}

function scopeMatches(target: IllustrationTarget, registry: IllustrationRegistrySnapshot): boolean {
  return target.accountScope === undefined || target.actorId === registry.actorId && target.accountScope === registry.accountScope;
}

function assertTargetModel(target: IllustrationTarget): void {
  target.assertReceiptCurrent?.();
  if (target.trainedModel) assertRegisteredIllustrationTrainedModel(target.trainedModel);
}

function modelMatches(target: IllustrationTarget, registry: IllustrationRegistrySnapshot): boolean {
  const model = target.trainedModel;
  if (!model) return true;
  try { validateIllustrationTrainedModel(model); }
  catch { return false; }
  const registered = registry.models.find((entry) => entry.id === model.id);
  return model.actorId === registry.actorId && model.accountScope === registry.accountScope
    && registered?.accountScope === model.accountScope && registered.loraFileUrl === model.loraFileUrl
    && registered.triggerWord === model.triggerWord;
}

function targetScope(target: IllustrationTarget, signal: AbortSignal): IllustrationFalScopeGuard | null {
  return target.accountScope === undefined ? null : createIllustrationFalScopeGuard({
    actorId: target.actorId ?? "", accountScope: target.accountScope, signal,
  });
}

async function execute(request: IllustrationRequest, signal: AbortSignal, scope: IllustrationFalScopeGuard | null): Promise<IllustrationRenderedResult> {
  const { tool, options, sourceDataUrl } = request;
  if (isLocalTool(tool)) {
    if (!sourceDataUrl) throw new Error("먼저 원본 이미지를 선택해 주세요.");
    const { runLocalIllustrationOperation } = await import("./illustration-local-operations");
    throwIfIllustrationAborted(signal);
    return runLocalIllustrationOperation({ tool, options, sourceDataUrl, signal });
  }
  throwIfIllustrationAborted(signal);
  let generated: IllustrationGenerationResult;
  if (request.trainedModel) {
    if (request.trainedModel.actorId !== request.target.actorId) throw new Error("현재 계정의 학습 모델을 다시 선택해 주세요.");
    const { runIllustrationTrainedGeneration } = await import("./illustration-trained-generation");
    scope?.assertCurrent();
    throwIfIllustrationAborted(signal);
    generated = await runIllustrationTrainedGeneration({ ...request, model: request.trainedModel, signal });
  } else {
    const { runIllustrationGeneration } = await import("./illustration-generation");
    throwIfIllustrationAborted(signal);
    generated = await runIllustrationGeneration({ ...request, signal });
  }
  throwIfIllustrationAborted(signal);
  const image = inspectIllustrationResultImage(generated.dataUrl);
  if (image.width !== generated.width || image.height !== generated.height) throw new Error("생성 이미지의 실제 크기가 응답과 달라요.");
  const bitmap = await createImageBitmap(new Blob([image.bytes], { type: image.contentType }));
  try {
    throwIfIllustrationAborted(signal);
    if (bitmap.width !== image.width || bitmap.height !== image.height) throw new Error("생성 이미지를 올바르게 읽지 못했어요.");
  } finally { bitmap.close(); }
  if (tool === "flat-color") {
    const { separateIllustrationColorResult } = await import("./illustration-color-layers");
    throwIfIllustrationAborted(signal);
    return separateIllustrationColorResult(generated, signal);
  }
  let dataUrl = generated.dataUrl;
  if (options.transparentOutput && ["lineart", "inking", "photo-lineart"].includes(tool)) {
    const raster = await decodeIllustrationImage(dataUrl, signal);
    dataUrl = encodeIllustrationPng(extractIllustrationInk(raster));
  }
  throwIfIllustrationAborted(signal);
  return {
    layers: [{ name: getIllustrationTool(tool).label.ko, dataUrl, width: generated.width, height: generated.height, blendMode: "normal" }],
    model: generated.model, previewDataUrl: dataUrl,
  };
}

/** 요청·미리보기·적용을 분리한다. 결과는 시작 당시 원고에만 명시적으로 적용한다. */
export function useIllustrationToolRunner(input: IllustrationRunnerProps) {
  const latest = useRef(input);
  const mounted = useRef(false);
  const active = useRef<AbortController | null>(null);
  const activeTrainedGeneration = useRef(false);
  const activeRecovery = useRef(false);
  const trackedScope = useRef<string | null>(null);
  const [lastRequest, setLastRequest] = useState<IllustrationRequest | null>(null);
  const [phase, setPhase] = useState<"idle" | "running" | "recovering" | "applying">("idle");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<IllustrationPreview | null>(null);
  const [applied, setApplied] = useState(false);
  const [history, setHistory] = useState<readonly IllustrationPreview[]>([]);
  const [registry, setRegistry] = useState(() => readRegistrySnapshot(input.actorId));

  useLayoutEffect(() => { latest.current = input; });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current?.abort(); active.current = null; };
  }, []);

  const cancel = useCallback(() => {
    if (active.current && activeTrainedGeneration.current) setError("결과 대기를 중단했어요. 접수된 fal 작업과 과금은 취소되지 않아요. 같은 요청을 다시 확인할 수 있어요.");
    active.current?.abort(); active.current = null; activeTrainedGeneration.current = false; activeRecovery.current = false;
    setPhase("idle");
  }, []);
  useLayoutEffect(() => { cancel(); }, [input.documentIdentity, input.revision, input.actorId, cancel]);
  useLayoutEffect(() => { if (activeRecovery.current) cancel(); }, [input.document,
    input.region.kind, input.region.x, input.region.y, input.region.width, input.region.height, cancel]);
  useLayoutEffect(() => { trackedScope.current = null; setLastRequest(null); setPreview(null); setHistory([]); setError(null); }, [input.actorId]);
  useLayoutEffect(() => {
    let observed = currentIllustrationTrainedModelScope(input.actorId);
    const refresh = () => {
      const snapshot = readRegistrySnapshot(input.actorId);
      setRegistry(snapshot);
      const next = snapshot.accountScope;
      if (observed === next) return;
      observed = next;
      setHistory((old) => old.filter((item) => item.target.accountScope === undefined));
      if (trackedScope.current === null || trackedScope.current === next) return;
      if (activeTrainedGeneration.current) {
        active.current?.abort(); active.current = null; activeTrainedGeneration.current = false; activeRecovery.current = false; setPhase("idle");
      }
      setPreview((current) => current?.target.accountScope === undefined ? current : null);
      setApplied(false);
      setError("계정 또는 fal 키가 바뀌어 이전 학습 결과의 대기·적용을 중단했어요. 현재 계정의 학습 모델을 다시 선택해 주세요. 접수 기록은 보존했어요.");
    };
    const unsubscribe = subscribeIllustrationTrainedModels(input.actorId, refresh);
    refresh();
    return unsubscribe;
  }, [input.actorId]);

  useLayoutEffect(() => {
    if (!preview?.target.assertReceiptCurrent) return;
    const verify = () => {
      try { preview.target.assertReceiptCurrent?.(); }
      catch (cause) {
        if (phase === "applying" && activeRecovery.current) cancel();
        setPreview((current) => current === preview ? null : current);
        setHistory((items) => items.filter((item) => item !== preview));
        setApplied(false);
        setError(cause instanceof Error ? cause.message : "접수 기록이 바뀌었어요. 결과를 다시 조회해 주세요.");
      }
    };
    const unsubscribe = subscribeIllustrationFalReceipts(input.actorId, verify);
    verify();
    return unsubscribe;
  }, [input.actorId, preview, phase, cancel]);

  const matches = (target: IllustrationTarget, current = latest.current) => target.actorId === current.actorId && target.identity === current.documentIdentity
    && target.revision === current.revision && target.document === current.document
    && (!target.recoveredReceipt || target.region.kind === current.region.kind && target.region.x === current.region.x
      && target.region.y === current.region.y && target.region.width === current.region.width && target.region.height === current.region.height);
  const remember = (next: IllustrationPreview) => {
    setPreview(next); setApplied(false);
    setHistory((old) => retainIllustrationHistory([next, ...old.filter((item) => item.id !== next.id)]));
  };

  const runRequest = async (request: IllustrationRequest) => {
    if (!mounted.current || active.current || !matches(request.target)) return;
    const controller = new AbortController(); active.current = controller;
    activeTrainedGeneration.current = request.target.accountScope !== undefined;
    trackedScope.current = request.target.accountScope ?? null;
    setLastRequest(request);
    setError(null); setPreview(null); setApplied(false); setPhase("running");
    let scope: IllustrationFalScopeGuard | null = null;
    try {
      scope = targetScope(request.target, controller.signal);
      const result = await execute(request, scope?.signal ?? controller.signal, scope);
      scope?.assertCurrent();
      throwIfIllustrationAborted(controller.signal);
      if (!mounted.current || active.current !== controller || !matches(request.target)) return;
      remember({ id: request.operationId, label: getIllustrationTool(request.tool).label.ko,
        sourceDataUrl: request.sourceDataUrl, target: request.target, result });
    } catch (cause) {
      if (mounted.current && active.current === controller && !controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "이미지 처리를 완료하지 못했어요.");
      }
    } finally {
      scope?.dispose();
      if (mounted.current && active.current === controller) { active.current = null; activeTrainedGeneration.current = false; setPhase("idle"); }
    }
  };

  const run = (request: IllustrationExecutionInput) => {
    const trainedModel = request.trainedModel ? Object.freeze({ ...request.trainedModel }) : null;
    const targetModel = trainedModel && !isLocalTool(request.tool) ? trainedModel : undefined;
    return runRequest({
      ...request, trainedModel,
      options: { ...request.options }, additionalDataUrls: request.additionalDataUrls ? [...request.additionalDataUrls] : [],
      operationId: crypto.randomUUID(),
      target: { actorId: input.actorId, accountScope: targetModel?.accountScope, trainedModel: targetModel,
        document: input.document, identity: input.documentIdentity, revision: input.revision, region: { ...input.region } },
    });
  };

  /** 접수 당시 입력을 추정하지 않고 GET 시점의 현재 원고에만 명시적으로 적용할 미리보기를 만든다. */
  const recover = async (connection: IllustrationFalRecoveryScope, operationId: string, label = "복구한 fal 생성 결과"): Promise<IllustrationFalQueryResult | undefined> => {
    if (!mounted.current || active.current) return;
    const current = latest.current;
    if (connection.actorId !== current.actorId) throw new Error("현재 계정의 fal 요청을 다시 선택해 주세요.");
    throwIfIllustrationAborted(connection.signal);
    const target: IllustrationTarget = { actorId: current.actorId, accountScope: connection.accountScope, recoveredReceipt: true,
      document: current.document, identity: current.documentIdentity, revision: current.revision, region: { ...current.region } };
    const controller = new AbortController();
    active.current = controller; activeTrainedGeneration.current = true; activeRecovery.current = true;
    trackedScope.current = connection.accountScope;
    setLastRequest(null); setPreview(null); setApplied(false); setError(null); setPhase("recovering");
    const onAbort = () => { controller.abort(); if (active.current === controller) cancel(); };
    connection.signal?.addEventListener("abort", onAbort, { once: true });
    let scope: IllustrationFalScopeGuard | null = null;
    try {
      scope = targetScope(target, controller.signal);
      const { queryIllustrationFalReceipt } = await import("./illustration-fal-recovery");
      scope?.assertCurrent();
      throwIfIllustrationAborted(controller.signal);
      const outcome = await queryIllustrationFalReceipt({ ...connection, signal: scope?.signal ?? controller.signal }, operationId);
      scope?.assertCurrent();
      throwIfIllustrationAborted(controller.signal);
      if (!mounted.current || active.current !== controller || !matches(target)) return;
      if (outcome.state === "completed") {
        outcome.assertReceiptCurrent();
        const image = outcome.result;
        remember({ id: operationId, label, target: { ...target, assertReceiptCurrent: outcome.assertReceiptCurrent },
          result: { model: image.model, previewDataUrl: image.dataUrl, note: label,
          layers: [{ name: label, dataUrl: image.dataUrl, width: image.width, height: image.height, blendMode: "normal" }] } });
      }
      return outcome;
    } catch (cause) {
      if (mounted.current && active.current === controller && !controller.signal.aborted) throw cause;
      return undefined;
    } finally {
      connection.signal?.removeEventListener("abort", onAbort);
      scope?.dispose();
      if (mounted.current && active.current === controller) {
        active.current = null; activeTrainedGeneration.current = false; activeRecovery.current = false; setPhase("idle");
      }
    }
  };

  const apply = async () => {
    if (!preview || applied || active.current || !matches(preview.target)) return;
    const controller = new AbortController(); active.current = controller;
    activeTrainedGeneration.current = preview.target.accountScope !== undefined;
    activeRecovery.current = Boolean(preview.target.recoveredReceipt);
    setPhase("applying"); setError(null);
    let scope: IllustrationFalScopeGuard | null = null;
    try {
      scope = targetScope(preview.target, controller.signal);
      assertTargetModel(preview.target);
      const layers = await prepareIllustrationLayers(preview.target.document, preview.result, preview.target.region, preview.label, scope?.signal ?? controller.signal);
      scope?.assertCurrent();
      assertTargetModel(preview.target);
      throwIfIllustrationAborted(controller.signal);
      if (!mounted.current || active.current !== controller || !matches(preview.target)) return;
      latest.current.onApply(preview.target.document, layers);
      setApplied(true);
    } catch (cause) {
      if (mounted.current && active.current === controller && !controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "결과를 원고에 적용하지 못했어요.");
      }
    } finally {
      scope?.dispose();
      if (mounted.current && active.current === controller) { active.current = null; activeTrainedGeneration.current = false; activeRecovery.current = false; setPhase("idle"); }
    }
  };

  return {
    phase, busy: phase !== "idle", error, setError, preview, history,
    applied: applied && preview?.target.actorId === input.actorId && preview?.target.identity === input.documentIdentity && input.revision === preview.target.revision + 1 && scopeMatches(preview.target, registry),
    stale: Boolean(preview && (!matches(preview.target, input) || !scopeMatches(preview.target, registry) || !modelMatches(preview.target, registry))),
    canRetry: Boolean(lastRequest && matches(lastRequest.target, input) && scopeMatches(lastRequest.target, registry) && modelMatches(lastRequest.target, registry)),
    run, recover, apply, cancel,
    retry: () => lastRequest ? runRequest(lastRequest) : Promise.resolve(),
    reset: () => { cancel(); trackedScope.current = null; setLastRequest(null); setPreview(null); setError(null); setApplied(false); },
    present: (result: IllustrationRenderedResult, label: string, expectedDocument: WorkbenchDocumentState) => {
      if (!mounted.current || active.current) return;
      if (latest.current.document !== expectedDocument) { setError("결과를 만드는 동안 원고가 바뀌었어요. 최신 원고에서 다시 시작해 주세요."); return; }
      trackedScope.current = null;
      remember({ id: crypto.randomUUID(), label, result, target: { actorId: latest.current.actorId, document: expectedDocument,
        identity: latest.current.documentIdentity, revision: latest.current.revision, region: { ...latest.current.region } } });
    },
  };
}
