import { Suspense, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { IllustrationTrainedModelSelector } from "./IllustrationTrainedModelSelector";
import {
  currentIllustrationTrainedModelScope, illustrationTrainedCapabilityProblem, loadIllustrationTrainedModels,
  loadIllustrationTrainedSelectionState, subscribeIllustrationTrainedModels,
} from "./illustration-trained-models";

import { IllustrationCaptionControl } from "./IllustrationCaptionControl";
import { IllustrationFalRequestsPanel } from "./IllustrationFalRequestsPanel";
import { IllustrationResultPreview } from "./IllustrationResultPreview";
import { IllustrationToolControls } from "./IllustrationToolControls";
import { readIllustrationFile } from "./illustration-result-assets";
import { assertIllustrationDimensions, inspectIllustrationDataUrl } from "./illustration-raster";
import { captureIllustrationSource } from "./illustration-workbench-bridge";
import {
  DEFAULT_ILLUSTRATION_OPTIONS, getIllustrationTool, ILLUSTRATION_TOOLS, isIllustrationToolId,
  type IllustrationToolId, type IllustrationToolOptions,
} from "./illustration-tool-catalog";
import { useIllustrationToolRunner, type IllustrationRunnerProps } from "./use-illustration-tool-runner";
import { useIllustrationShadingPreview } from "./use-illustration-shading-preview";

const TrainingPanel = lazyRetry(
  () =>
    import("../ai/StudioAiLoraTrainingPanel").then((module) => ({ default: module.StudioAiLoraTrainingPanel })),
  "IllustrationToolsTrainingPanel",
);
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45";

interface Props extends IllustrationRunnerProps {
  readonly actorId: string | null;
  readonly locked: boolean;
  readonly generationDisabledReason: string | null;
  readonly referenceDisabledReason: string | null;
  readonly onBusyChange: (busy: boolean) => void;
}

function loadFavorites(key: string): readonly IllustrationToolId[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter(isIllustrationToolId) : [];
  } catch { return []; }
}

// 계정·키·원장은 구독 시점에 함께 읽고 렌더에서는 이 상태만 사용한다.
function readTrainedRegistry(actorId: Props["actorId"]) {
  return {
    actorId,
    accountScope: currentIllustrationTrainedModelScope(actorId),
    currentActor: Boolean(actorId && actorId === getAuthUserId()),
    hasKey: Boolean(loadStudioFalApiKey().trim()),
    models: loadIllustrationTrainedModels(actorId),
  };
}

export function IllustrationToolsPanel(props: Props) {
  return <IllustrationToolsWorkspace key={JSON.stringify(props.actorId)} {...props} />;
}

function IllustrationToolsWorkspace(props: Props) {
  const { onBusyChange } = props;
  const bt = useBilingual("IllustrationToolsPanel");
  const uid = useId();
  const runner = useIllustrationToolRunner(props);
  const [toolId, setToolId] = useState<IllustrationToolId>("assistant");
  const [trainedSelection, setTrainedSelection] = useState(() => loadIllustrationTrainedSelectionState(props.actorId));
  const trainedModel = trainedSelection.model;
  const [trainedRegistry, setTrainedRegistry] = useState(() => readTrainedRegistry(props.actorId));
  useEffect(() => {
    const refresh = () => setTrainedRegistry(readTrainedRegistry(props.actorId));
    const unsubscribe = subscribeIllustrationTrainedModels(props.actorId, refresh);
    refresh();
    return unsubscribe;
  }, [props.actorId]);
  const [options, setOptions] = useState<IllustrationToolOptions>(DEFAULT_ILLUSTRATION_OPTIONS);
  const [sourceMode, setSourceMode] = useState<"current" | "upload" | "none">("current");
  const [source, setSource] = useState<string | undefined>();
  const [secondary, setSecondary] = useState<string | undefined>();
  const [additional, setAdditional] = useState<readonly string[]>([]);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [captioning, setCaptioning] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [autoShading, setAutoShading] = useState(false);
  const [showTraining, setShowTraining] = useState(false);
  const [trainingSource, setTrainingSource] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const favoriteKey = "toonstudio:illustration:favorites:" + (props.actorId ?? "guest");
  const [favorites, setFavorites] = useState(() => loadFavorites(favoriteKey));
  const sourceInput = useRef<HTMLInputElement | null>(null);
  const secondaryInput = useRef<HTMLInputElement | null>(null);
  const additionalInput = useRef<HTMLInputElement | null>(null);
  const upload = useRef<AbortController | null>(null);
  const tool = getIllustrationTool(toolId);
  const busy = runner.busy || uploading || captioning || requesting;
  const locked = props.locked || busy;
  const hasSource = tool.source !== "none" && sourceMode !== "none";
  const referenceCount = Number(hasSource) + Number(tool.secondary === "required" && Boolean(secondary)) + (toolId === "assistant" ? additional.length : 0);
  const currentActor = trainedRegistry.actorId === props.actorId && trainedRegistry.currentActor;
  const accountScope = currentActor ? trainedRegistry.accountScope : null;
  const trainedModels = currentActor ? trainedRegistry.models : [];
  const hasKey = currentActor && trainedRegistry.hasKey;
  const registeredModel = !trainedModel || trainedModel.accountScope === accountScope && trainedModels.some((model) => model.id === trainedModel.id
    && model.accountScope === trainedModel.accountScope && model.loraFileUrl === trainedModel.loraFileUrl && model.triggerWord === trainedModel.triggerWord);
  const trainedProblem = trainedSelection.requiresReselection
    ? bt("저장된 학습 모델 선택을 확인할 수 없어요. 사용할 모델 또는 기본 모델을 직접 선택해 주세요.", "The saved trained model selection could not be verified. Explicitly choose an available model or the default model.")
    : trainedModel ? (!currentActor || trainedModel.actorId !== props.actorId
    ? bt("현재 계정의 학습 모델을 다시 선택해 주세요.", "Select a trained model for this account.")
    : !hasKey ? bt("내 AI 키 설정에서 fal 키를 등록해 주세요.", "Add a fal key in your AI key settings.")
      : !registeredModel ? bt("선택한 모델의 기록이나 fal 키가 바뀌었어요. 사용할 모델 또는 기본 모델을 직접 선택해 주세요.", "The selected model's record or fal key changed. Explicitly choose an available model or the default model.")
        : illustrationTrainedCapabilityProblem(referenceCount)) : null;
  const disabledReason = tool.execution === "local" ? null : trainedModel || trainedSelection.requiresReselection ? trainedProblem
    : props.generationDisabledReason ?? (referenceCount > 0 ? props.referenceDisabledReason : null);
  const inputProblem = tool.source === "required" && (!hasSource || sourceMode === "upload" && !source)
    ? bt("원본 이미지를 선택해 주세요.", "Select a source image.")
    : tool.secondary === "required" && !secondary ? bt("두 번째 참고 이미지를 선택해 주세요.", "Select the second reference image.")
      : referenceCount > 4 ? bt("원본을 포함해 참고 이미지는 네 장까지 사용할 수 있어요.", "Use up to four references, including the source.")
        : tool.promptRequired && !options.prompt.trim() ? bt("그림 설명을 입력해 주세요.", "Enter drawing instructions.") : null;

  useLayoutEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { upload.current?.abort(); onBusyChange(false); }, [onBusyChange]);
  useLayoutEffect(() => {
    upload.current?.abort(); upload.current = null; setUploading(false);
  }, [props.documentIdentity, props.revision]);

  const getSource = (): string | undefined => {
    if (tool.source === "none" || sourceMode === "none") return undefined;
    if (sourceMode === "upload") return source;
    assertIllustrationDimensions(props.region.width, props.region.height);
    return captureIllustrationSource(props.document, props.region).dataUrl;
  };
  const resetInputs = () => { runner.reset(); setSourceVersion((value) => value + 1); setNotice(null); };
  const changeTool = (next: IllustrationToolId) => {
    resetInputs(); setToolId(next); setSecondary(undefined); setAutoShading(false);
    if (getIllustrationTool(next).source === "required" && sourceMode === "none") setSourceMode("current");
  };
  const run = () => {
    if (locked || disabledReason || inputProblem) return;
    try {
      void runner.run({ tool: toolId, options, trainedModel: tool.execution === "generation" ? trainedModel : null, sourceDataUrl: getSource(),
        secondaryDataUrl: tool.secondary === "required" ? secondary : undefined,
        additionalDataUrls: toolId === "assistant" ? additional : [] });
    } catch (cause) { runner.setError(cause instanceof Error ? cause.message : bt("원본을 읽지 못했어요.", "Could not read the source.")); }
  };
  const cancelAutoShadingPreview = useIllustrationShadingPreview({
    enabled: autoShading && toolId === "shading", blocked: locked || Boolean(disabledReason || inputProblem),
    options, sourceMode, sourceDataUrl: source, sourceVersion, documentIdentity: props.documentIdentity,
    documentRevision: props.revision, region: props.region, onRun: run,
  });

  const importImages = async (files: readonly File[], role: "source" | "secondary" | "additional") => {
    if (locked || files.length === 0) return;
    resetInputs();
    const controller = new AbortController(); upload.current = controller;
    setUploading(true);
    try {
      if (role === "additional" && additional.length + files.length > 4) throw new Error(bt("추가 참고 이미지는 네 장까지 담을 수 있어요.", "Add up to four extra references."));
      const retained = [role !== "source" ? source : undefined, role !== "secondary" ? secondary : undefined, ...additional];
      const retainedBytes = retained.reduce((total, image) => total + (image ? (image.length - image.indexOf(",") - 1) * 3 / 4 : 0), 0);
      if (retainedBytes + files.reduce((total, file) => total + file.size, 0) > 32 * 1024 * 1024) {
        throw new Error(bt("참고 이미지 전체 크기는 32MiB까지 사용할 수 있어요. 기존 참고를 줄여 주세요.", "References must total at most 32 MiB. Remove an existing reference first."));
      }
      const images: string[] = [];
      for (const file of files) images.push(await readIllustrationFile(file, controller.signal));
      if (controller.signal.aborted || upload.current !== controller) return;
      if (role === "source") { setSource(images[0]); setSourceMode("upload"); }
      else if (role === "secondary") setSecondary(images[0]);
      else setAdditional((old) => [...old, ...images]);
    } catch (cause) {
      if (!controller.signal.aborted) runner.setError(cause instanceof Error ? cause.message : bt("이미지를 읽지 못했어요.", "Could not read the image."));
    } finally {
      if (upload.current === controller) { upload.current = null; setUploading(false); }
    }
  };
  const continueFromResult = (dataUrl: string) => {
    try {
      inspectIllustrationDataUrl(dataUrl);
      resetInputs(); setSource(dataUrl); setSourceMode("upload");
      if (tool.source === "none") setToolId("image-edit");
      setNotice(bt("이 결과를 다음 작업의 원본으로 선택했어요.", "This result is the source for your next operation."));
    } catch (cause) { runner.setError(cause instanceof Error ? cause.message : bt("원본으로 사용할 수 없어요.", "Could not use this result as a source.")); }
  };
  const favorite = () => {
    const next = favorites.includes(toolId) ? favorites.filter((id) => id !== toolId) : [...favorites, toolId];
    setFavorites(next);
    try { localStorage.setItem(favoriteKey, JSON.stringify(next)); }
    catch { setNotice(bt("즐겨찾기는 이번 작업 동안 유지돼요. 기기 저장 공간을 확인해 주세요.", "Favorites are kept for this session. Check device storage.")); }
  };

  return <section aria-labelledby={uid + "-heading"} data-illustration-tools="true" className="mt-4 min-w-0 space-y-4 rounded-2xl border border-line bg-card p-4 [word-break:keep-all]">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 id={uid + "-heading"} className="text-lg font-bold text-fg">{bt("작화 도구", "Illustration tools")}</h3>
        <p className="mt-1 text-xs leading-5 text-fg-2">{bt("그림을 준비하고 결과를 확인한 뒤 원고에 적용하세요.", "Prepare an image, review the result, then apply it to your artwork.")}</p>
      </div>
      <Link to="/studio/easy-comic" className={BUTTON}>{bt("만화 구성으로", "Open comic composer")}</Link>
    </header>
    <div className="flex min-w-0 flex-wrap gap-2">
      <label className="min-w-0 flex-1 text-xs text-fg-2">
        <span className="mb-1 block">{bt("사용할 작화 도구", "Illustration tool")}</span>
        <select value={toolId} disabled={locked} onChange={(event) => { if (isIllustrationToolId(event.target.value)) changeTool(event.target.value); }}
          className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-panel px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent">
          {ILLUSTRATION_TOOLS.map((entry) => <option key={entry.id} value={entry.id}>{bt(entry.label.ko, entry.label.en)}</option>)}
        </select>
      </label>
      <button type="button" className={BUTTON + " self-end"} aria-pressed={favorites.includes(toolId)} onClick={favorite}
        aria-label={bt("현재 도구 즐겨찾기", "Favorite this tool")}><Star size={16} aria-hidden="true" fill={favorites.includes(toolId) ? "currentColor" : "none"} /></button>
    </div>
    {favorites.length > 0 ? <div className="flex flex-wrap gap-2" aria-label={bt("즐겨찾는 도구", "Favorite tools")}>
      {favorites.map((id) => <button key={id} type="button" disabled={locked} className={BUTTON} onClick={() => changeTool(id)}>{bt(getIllustrationTool(id).label.ko, getIllustrationTool(id).label.en)}</button>)}
    </div> : null}
    <p className="text-sm leading-6 text-fg-2">{bt(tool.description.ko, tool.description.en)}</p>
    {tool.execution === "generation" ? <IllustrationTrainedModelSelector actorId={props.actorId} value={trainedModel} disabled={locked}
      referenceCount={referenceCount} requiresReselection={trainedSelection.requiresReselection}
      onChange={(model) => { runner.reset(); setTrainedSelection({ model, requiresReselection: false }); }} /> : null}
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-3">
        {tool.source !== "none" ? <fieldset disabled={locked} className="min-w-0 space-y-2 rounded-xl border border-line p-3">
          <legend className="px-1 text-xs font-semibold text-fg">{bt("원본 이미지", "Source image")}</legend>
          <input ref={sourceInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={bt("원본 이미지 올리기", "Upload source image")}
            onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importImages(files.slice(0, 1), "source"); }} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} aria-pressed={sourceMode === "current"} onClick={() => { resetInputs(); setSourceMode("current"); }}>{bt("현재 선택 영역", "Selected artwork region")}</button>
            <button type="button" className={BUTTON} aria-pressed={sourceMode === "upload"} onClick={() => sourceInput.current?.click()}>{bt("이미지 올리기", "Upload image")}</button>
            {tool.source === "optional" ? <button type="button" className={BUTTON} aria-pressed={sourceMode === "none"} onClick={() => { resetInputs(); setSource(undefined); setSourceMode("none"); }}>{bt("원본 없이", "Without source")}</button> : hasSource ? <button type="button" className={BUTTON} onClick={() => { resetInputs(); setSource(undefined); setSourceMode("none"); }}>{bt("원본 이미지 해제", "Clear source image")}</button> : null}
          </div>
          {sourceMode === "current" ? <p className="text-xs text-fg-2">{props.region.width}×{props.region.height}px · {bt("실행할 때 현재 원고를 읽어요.", "The current artwork is captured when you run the tool.")}</p> : null}
          {sourceMode === "upload" && source ? <img src={source} alt={bt("선택한 원본", "Selected source")} className="max-h-40 w-full rounded-lg bg-white object-contain" /> : null}
          <p className="text-xs leading-5 text-fg-2">{bt("PNG·JPEG·WebP / 한 장 16MiB·약 4백만 픽셀까지", "PNG, JPEG or WebP / up to 16 MiB and 4 million pixels per source")}</p>
        </fieldset> : null}
        {tool.secondary === "required" ? <fieldset disabled={locked} className="space-y-2 rounded-xl border border-line p-3">
          <legend className="px-1 text-xs font-semibold text-fg">{tool.secondaryLabel ? bt(tool.secondaryLabel.ko, tool.secondaryLabel.en) : bt("두 번째 참고", "Second reference")}</legend>
          <input ref={secondaryInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={bt("두 번째 참고 이미지 올리기", "Upload second reference")}
            onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importImages(files.slice(0, 1), "secondary"); }} />
          <button type="button" className={BUTTON} onClick={() => secondaryInput.current?.click()}>{bt("참고 이미지 선택", "Choose reference")}</button>
          {secondary ? <img src={secondary} alt={bt("두 번째 참고 이미지", "Second reference image")} className="max-h-40 w-full rounded-lg bg-white object-contain" /> : null}
        </fieldset> : null}
        {toolId === "assistant" ? <fieldset disabled={locked} className="space-y-2 rounded-xl border border-line p-3">
          <legend className="px-1 text-xs font-semibold text-fg">{bt("추가 참고 이미지", "Additional references")} ({additional.length}/4)</legend>
          <input ref={additionalInput} type="file" multiple accept="image/png,image/jpeg,image/webp" hidden aria-label={bt("추가 참고 이미지 올리기", "Upload additional references")}
            onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ""; void importImages(files, "additional"); }} />
          <button type="button" className={BUTTON} disabled={additional.length >= 4} onClick={() => additionalInput.current?.click()}>{bt("참고 추가", "Add reference")}</button>
          <div className="grid grid-cols-2 gap-2">
            {additional.map((image, index) => <div key={index} className="min-w-0">
              <img src={image} alt={bt("추가 참고", "Additional reference") + " " + (index + 1)} className="h-24 w-full rounded-lg bg-white object-contain" />
              <button type="button" className={BUTTON + " mt-1 w-full"} onClick={() => { resetInputs(); setAdditional((old) => old.filter((_, offset) => offset !== index)); }}>{bt("제거", "Remove")} {index + 1}</button>
            </div>)}
          </div>
        </fieldset> : null}
        <IllustrationToolControls tool={tool} options={options} disabled={locked} onChange={(next) => { runner.reset(); setOptions(next); }} />
        {tool.controls.includes("prompt") && hasSource ? <IllustrationCaptionControl key={props.documentIdentity + ":" + props.revision + ":" + toolId + ":" + sourceVersion}
          disabled={props.locked || runner.busy || uploading || !props.actorId} getSource={getSource} onBusyChange={setCaptioning}
          onCaption={(prompt) => { runner.reset(); setOptions((old) => ({ ...old, prompt })); }} /> : null}
        {toolId === "shading" ? <label className="flex min-h-11 items-center gap-3 text-xs text-fg-2">
          <input type="checkbox" checked={autoShading} disabled={props.locked} onChange={(event) => setAutoShading(event.target.checked)} className="size-5 accent-accent" />
          {bt("빛 설정을 바꾸면 미리보기 갱신", "Update preview when light settings change")}</label> : null}
        <p className="text-xs leading-5 text-fg-2">{bt(tool.executionNote.ko, tool.executionNote.en)}</p>
        {disabledReason || inputProblem ? <p role="status" className="text-xs leading-5 text-fg-2">{disabledReason ?? inputProblem}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON + " border-accent bg-accent-soft text-fg"} disabled={locked || Boolean(disabledReason || inputProblem)} onClick={() => { cancelAutoShadingPreview(); run(); }}>
            {runner.phase === "running" ? bt("처리 중…", "Processing…") : bt("작화 실행", "Run illustration tool")}</button>
          {runner.busy && runner.phase !== "recovering" ? <button type="button" className={BUTTON} onClick={() => { cancelAutoShadingPreview(); runner.cancel(); }}>{bt("작화 처리 취소", "Cancel illustration operation")}</button> : null}
          {runner.error && runner.canRetry ? <button type="button" className={BUTTON} disabled={locked || Boolean(disabledReason)} onClick={() => void runner.retry()}>{bt("같은 요청 다시 확인", "Retry the same request")}</button> : null}
        </div>
        {uploading ? <p role="status" className="text-xs text-fg-2">{bt("이미지 읽는 중…", "Reading image…")}</p> : null}
        {runner.error ? <p role="alert" className="rounded-xl border border-bad/40 p-3 text-xs text-fg">{runner.error}</p> : null}
        {notice ? <p role="status" className="text-xs text-fg-2">{notice}</p> : null}
      </div>
      <div className="min-w-0 space-y-3">
        {runner.preview ? <IllustrationResultPreview preview={runner.preview} busy={locked} stale={runner.stale} applied={runner.applied}
          onApply={() => void runner.apply()} onUseSource={continueFromResult} onError={runner.setError} />
          : <p className="flex min-h-40 items-center justify-center rounded-2xl border border-dashed border-line p-5 text-center text-sm leading-6 text-fg-2">{bt("실행한 결과가 여기에 표시돼요. 확인 후 원고에 적용할 수 있어요.", "Your result appears here. Review it before applying it to the artwork.")}</p>}
        {runner.history.length > 0 ? <section aria-label={bt("이번 작업 결과", "Session results")} className="space-y-2">
          <h4 className="text-xs font-semibold text-fg-2">{bt("최근 결과 · 이 결과로 계속", "Recent results · continue from one")}</h4>
          <div className="grid grid-cols-2 gap-2">
            {runner.history.map((entry) => {
              const image = entry.result.previewDataUrl ?? entry.result.layers[0]?.dataUrl;
              return image ? <button key={entry.id} type="button" className={BUTTON + " flex-col p-2"} disabled={locked} onClick={() => continueFromResult(image)}>
                <img src={image} alt={entry.label} className="h-24 w-full rounded-lg bg-white object-contain" /><span>{entry.label}</span>
              </button> : null;
            })}
          </div>
        </section> : null}
      </div>
    </div>
    <IllustrationFalRequestsPanel actorId={props.actorId} document={props.document} documentIdentity={props.documentIdentity}
      revision={props.revision} region={props.region} locked={locked} onBusyChange={setRequesting}
      onRecover={(scope, operationId, label) => { cancelAutoShadingPreview(); return runner.recover(scope, operationId, label); }} />
    <div className="border-t border-line pt-3">
      <button type="button" className={BUTTON} disabled={locked || !currentActor} aria-expanded={showTraining && currentActor} onClick={() => {
        if (showTraining) { setShowTraining(false); return; }
        try { setTrainingSource(getSource() ?? null); setShowTraining(true); }
        catch (cause) { runner.setError(cause instanceof Error ? cause.message : bt("학습 참고를 준비하지 못했어요.", "Could not prepare the training reference.")); }
      }}>{bt("내 그림으로 모델 학습", "Train a model with my drawings")}</button>
      {showTraining && currentActor ? <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("학습 도구 여는 중…", "Opening training tools…")}</p>}>
        <TrainingPanel key={JSON.stringify([props.documentIdentity, props.actorId, accountScope])} selectedImageSrc={trainingSource} trainingOnly />
      </Suspense> : null}
    </div>
  </section>;
}
