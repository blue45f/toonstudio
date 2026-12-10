import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Link } from "react-router-dom";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { USER_AI_SETTINGS_HREF } from "@/shared/ai/user-ai-types";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { creativeCandidateFitsBoard } from "./creative-generation";
import { creativeRecipeImageRoutes, runCreativeRecipeWithGeneration, validateCreativeRecipeModels } from "./creative-recipe-generation";
import { creativeRecipeResults, sameCreativeRecipeResultOwner, type CreativeRecipeResultOwner, type CreativeRecipeResultScope, type CreativeRecipeRetainedStep } from "./creative-recipe-results";
import type { CreativeScope } from "./creative-workspace-model";
import {
  CREATIVE_RECIPE_LIMITS, CreativeRecipeError, createCreativeRecipe, creativeRecipeRequestCount, executableCreativeRecipeNodes, parseCreativeRecipe,
  parseCreativeRecipeJson, preflightCreativeRecipe, serializeCreativeRecipe, toCreativeRasterOperation,
  type CreativeRecipe, type CreativeRecipeAsset, type CreativeRecipeErrorCode,
  type CreativeRecipeImage, type CreativeRecipeNode, type CreativeRecipeOperation,
} from "./creative-recipes";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
type Bilingual = (ko: string, en: string) => string;
type AddedKind = CreativeRecipeOperation["kind"] | "output" | "ai-image";
type AuthScope = ReturnType<typeof captureStudioComicAuthScope>;
type ResultOwner = CreativeRecipeResultOwner;
type RetainedStep = CreativeRecipeRetainedStep;

/** 완료한 결과에는 토큰을 저장하지 않는다. 게스트 결과는 해당 익명 인증 세대에서만 접근한다. */
function resultOwner(scope: Pick<AuthScope, "userId" | "authGeneration"> = captureStudioComicAuthScope()): ResultOwner {
  return scope.userId ? { kind: "account", id: scope.userId } : { kind: "guest", epoch: scope.authGeneration };
}
const sameResultOwner = sameCreativeRecipeResultOwner;
function resultOwnerIsCurrent(owner: ResultOwner): boolean { return sameResultOwner(owner, resultOwner()); }

export interface CreativeRecipeEditorProps {
  readonly assets: readonly CreativeRecipeAsset[];
  readonly onSave?: (asset: CreativeRecipeImage) => void | Promise<void>;
  readonly scope?: CreativeScope;
}
function errorText(code: CreativeRecipeErrorCode | "transform-failed", bt: Bilingual): string {
  const messages: Record<CreativeRecipeErrorCode | "transform-failed", readonly [string, string]> = {
    "invalid-template": ["120자 이내 이름과 올바른 JSON 템플릿을 확인해 주세요.", "Check the JSON template and its name (up to 120 characters)."],
    "invalid-node": ["지원하지 않는 단계나 추가 데이터가 있어요.", "A step contains an unsupported type or extra data."],
    "invalid-operation": ["변환 값이 범위를 벗어났어요. 크기는 4,096px·전체 4백만 픽셀 이내로 입력하세요.", "Check the transform values. Dimensions must fit 4,096 px and 4 megapixels."],
    "duplicate-node": ["같은 단계 ID가 두 번 들어 있어요.", "Two steps have the same ID."],
    "missing-input": ["모든 단계에 존재하는 입력을 연결해 주세요.", "Connect an existing input to every step."],
    "output-as-input": ["결과 단계는 다른 단계의 입력으로 연결할 수 없어요.", "An output step cannot feed another step."],
    "cycle": ["입력이 다시 자기 자신으로 돌아와요. 순환 연결을 바꿔 주세요.", "A connection loops back to itself. Change the cycle."],
    "input-count": ["원본 입력 단계는 정확히 하나여야 해요.", "Use exactly one source input step."],
    "missing-output": ["결과 단계를 하나 이상 추가해 주세요.", "Add at least one output step."],
    "invalid-asset": ["원본 이미지의 형식·크기·이름을 확인해 주세요.", "Check the source image format, dimensions and name."],
    "batch-limit": ["원본 이미지를 1~8개 선택해 주세요.", "Select 1–8 source images."],
    "budget": ["보존할 이미지가 너무 커요. 이전 결과를 저장·내려받은 뒤 비우거나 원본 수·단계 수·크기를 줄여 주세요.", "The retained images exceed the memory budget. Save or download and clear previous results, or reduce the image count, steps or dimensions."],
    "run-active": ["다른 작업공간에서 진행 중인 이미지 작업이 끝난 뒤 실행해 주세요.", "Wait for the image workflow in the other workspace to finish before running."],
    "invalid-result": ["변환 결과의 형식이나 크기가 예상과 달라 적용하지 않았어요.", "The output format or dimensions did not match and were not applied."],
    "transform-failed": ["이 단계에서 이미지를 변환하지 못했어요. 이전 결과는 남아 있어요.", "This step could not transform the image. Earlier results are retained."],
    "invalid-ai-node": ["AI 단계의 모델과 지시문을 확인해 주세요. 지시문은 4,000자 이내로 입력하세요.", "Check the AI step's model and prompt (up to 4,000 characters)."],
    "ai-request-limit": ["한 번에 AI 이미지 요청은 최대 8회예요. 원본이나 AI 단계 수를 줄여 주세요.", "A run supports up to 8 AI image requests. Reduce the sources or AI steps."],
    "ai-unavailable": ["선택한 AI 연결을 사용할 수 없어요. 설정에서 입력 참조를 지원하는 이미지 모델과 사용 조건을 확인하세요.", "The selected AI connection is unavailable. Check an image model that supports references and its usage settings."],
    "generation-failed": ["AI 이미지 요청을 완료하지 못했어요. 추가 AI 요청은 멈추고 받은 원본은 남겼어요.", "The AI image request could not complete. Further AI requests stopped; received originals are retained."],
    "observer-failed": ["진행 상태를 표시하지 못해 남은 작업을 멈췄어요. 받은 결과는 보존했어요.", "Progress could not be displayed, so remaining work stopped. Received results are retained."],
  };
  const message = messages[code]; return bt(message[0], message[1]);
}
function nodeTitle(node: CreativeRecipeNode, bt: Bilingual): string {
  if (node.kind === "input") return bt("원본", "Source");
  if (node.kind === "output") return bt("결과", "Output");
  if (node.kind === "ai-image") return bt("AI 이미지 · 입력 참조", "AI image · input reference");
  return operationTitle(node.operation.kind, bt);
}
function operationTitle(kind: AddedKind, bt: Bilingual): string {
  const labels: Record<AddedKind, readonly [string, string]> = {
    rotate: ["90° 회전", "Rotate 90°"], flip: ["뒤집기", "Flip"], resize: ["크기 변경", "Resize"],
    adjust: ["노출·대비·채도", "Exposure, contrast and saturation"], output: ["결과", "Output"], "ai-image": ["AI 이미지 · 입력 참조", "AI image · input reference"],
  };
  return bt(labels[kind][0], labels[kind][1]);
}
function defaultOperation(kind: CreativeRecipeOperation["kind"]): CreativeRecipeOperation {
  if (kind === "rotate") return { kind, direction: "clockwise" };
  if (kind === "flip") return { kind, axis: "horizontal" };
  if (kind === "resize") return { kind, width: 1024, height: 1024 };
  return { kind, exposure: 0, contrast: 1, saturation: 1 };
}
function safeFilename(name: string, extension: string): string {
  const clean = Array.from(name.replace(/\.[^.]+$/u, ""), (character) => character.charCodeAt(0) < 32 ? "-" : character).join("");
  return (clean.replace(/[\\/:*?"<>|]/gu, "-").slice(0, 100) || "image") + extension;
}
function download(href: string, filename: string): void {
  const link = document.createElement("a"); link.href = href; link.download = filename; document.body.append(link);
  try { link.click(); } finally { link.remove(); }
}
async function transformImage(image: CreativeRecipeImage, operation: CreativeRecipeOperation, signal?: AbortSignal): Promise<CreativeRecipeImage> {
  const raster = await import("./creative-raster");
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const source = await raster.decodeCreativeRaster(image.dataUrl);
  if (source.width !== image.width || source.height !== image.height) throw new CreativeRecipeError("invalid-asset");
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const result = raster.applyCreativeRasterOperation(source, toCreativeRasterOperation(operation));
  if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  return { ...image, ...raster.encodeCreativeRaster(result), name: image.name };
}

function OperationFields({ operation, onChange, disabled, bt }: {
  readonly operation: CreativeRecipeOperation; readonly onChange: (operation: CreativeRecipeOperation) => void;
  readonly disabled: boolean; readonly bt: Bilingual;
}) {
  if (operation.kind === "rotate") return <label className="grid gap-1 text-sm">{bt("회전 방향", "Rotation direction")}<select aria-label={bt("회전 방향", "Rotation direction")} className={FIELD} disabled={disabled} value={operation.direction} onChange={(event) => onChange({ ...operation, direction: event.target.value === "clockwise" ? "clockwise" : "counterclockwise" })}><option value="clockwise">{bt("오른쪽 90°", "Clockwise 90°")}</option><option value="counterclockwise">{bt("왼쪽 90°", "Counterclockwise 90°")}</option></select></label>;
  if (operation.kind === "flip") return <label className="grid gap-1 text-sm">{bt("뒤집기 방향", "Flip direction")}<select aria-label={bt("뒤집기 방향", "Flip direction")} className={FIELD} disabled={disabled} value={operation.axis} onChange={(event) => onChange({ ...operation, axis: event.target.value === "horizontal" ? "horizontal" : "vertical" })}><option value="horizontal">{bt("좌우", "Horizontal")}</option><option value="vertical">{bt("상하", "Vertical")}</option></select></label>;
  if (operation.kind === "resize") return <div className="grid grid-cols-2 gap-2">
    <label className="grid gap-1 text-sm">{bt("너비 (px)", "Width (px)")}<input type="number" className={FIELD} min={1} max={4096} step={1} disabled={disabled} value={operation.width} onChange={(event) => onChange({ ...operation, width: Number(event.target.value) })} /></label>
    <label className="grid gap-1 text-sm">{bt("높이 (px)", "Height (px)")}<input type="number" className={FIELD} min={1} max={4096} step={1} disabled={disabled} value={operation.height} onChange={(event) => onChange({ ...operation, height: Number(event.target.value) })} /></label>
  </div>;
  return <div className="grid gap-2 sm:grid-cols-3">
    <label className="grid gap-1 text-sm">{bt("노출 (EV)", "Exposure (EV)")}<input className={FIELD} type="number" min={-3} max={3} step={0.1} disabled={disabled} value={operation.exposure} onChange={(event) => onChange({ ...operation, exposure: Number(event.target.value) })} /></label>
    <label className="grid gap-1 text-sm">{bt("대비", "Contrast")}<input className={FIELD} type="number" min={0} max={2} step={0.1} disabled={disabled} value={operation.contrast} onChange={(event) => onChange({ ...operation, contrast: Number(event.target.value) })} /></label>
    <label className="grid gap-1 text-sm">{bt("채도", "Saturation")}<input className={FIELD} type="number" min={0} max={2} step={0.1} disabled={disabled} value={operation.saturation} onChange={(event) => onChange({ ...operation, saturation: Number(event.target.value) })} /></label>
  </div>;
}

export function CreativeRecipeEditor({ assets, onSave, scope }: CreativeRecipeEditorProps) {
  const bt = useBilingual("creative.recipeEditor");
  const ai = useUserAi();
  const routes = creativeRecipeImageRoutes(ai.configuration);
  const [owner, setOwner] = useState(resultOwner);
  const ownerRef = useRef(owner);
  const projectId = scope?.projectId ?? "local";
  const resultScope: CreativeRecipeResultScope = { owner, projectId };
  const scopeReady = !scope || scope.ownerId === (owner.kind === "account" ? owner.id : "local");
  useSyncExternalStore(creativeRecipeResults.subscribe, creativeRecipeResults.getVersion, creativeRecipeResults.getVersion);
  const steps = scopeReady ? creativeRecipeResults.read(resultScope) : [];
  const [recipe, setRecipe] = useState<CreativeRecipe>(() => ({ ...createCreativeRecipe(), name: bt("이미지 작업", "Image recipe") }));
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(() => assets.slice(0, 1).map((asset) => asset.id));
  const [addedKind, setAddedKind] = useState<AddedKind>("rotate");
  const [templateText, setTemplateText] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const sequence = useRef(0);
  const active = useRef<{ controller: AbortController; sources: readonly CreativeRecipeAsset[]; owner: AuthScope; projectId: string } | null>(null);
  const importSequence = useRef(0);
  const alive = useRef(true);
  const selected = assets.filter((asset) => selectedIds.includes(asset.id));
  useEffect(() => {
    alive.current = true;
    creativeRecipeResults.expireGuests(resultOwner());
    const unsubscribe = useApp.subscribe(() => {
      const pending = active.current;
      if (pending && !studioComicAuthScopeIsCurrent(pending.owner)) pending.controller.abort();
      const next = resultOwner();
      if (sameResultOwner(ownerRef.current, next)) return;
      ownerRef.current = next; setOwner(next); importSequence.current += 1;
      // 익명 세대가 끝난 결과는 다른 게스트로 이전하지 않고 해제한다. 계정 결과는 본인 재인증 후 복원한다.
      creativeRecipeResults.expireGuests(next);
      setError(""); setNotice(""); setProgress({ done: 0, total: 0 });
    });
    return () => { alive.current = false; unsubscribe(); active.current?.controller.abort(); active.current = null; importSequence.current += 1; };
  }, []);
  useEffect(() => {
    const pending = active.current;
    if (pending && (pending.projectId !== projectId || pending.sources.some((source) => !assets.some((asset) => asset.id === source.id && asset.dataUrl === source.dataUrl && asset.width === source.width && asset.height === source.height)))) pending.controller.abort();
    importSequence.current += 1;
  }, [assets, projectId]);

  let validation = ""; let plannedRequests = 0;
  try {
    const plannedSteps = executableCreativeRecipeNodes(recipe).length * selected.length;
    plannedRequests = creativeRecipeRequestCount(recipe, selected.length);
    parseCreativeRecipe(recipe);
    if (!scopeReady) throw new CreativeRecipeError("invalid-asset");
    const retained = busy ? 0 : creativeRecipeResults.capacity(resultScope, plannedSteps);
    if (selected.length > 0) preflightCreativeRecipe(recipe, selected, retained);
    try { validateCreativeRecipeModels(recipe, ai.configuration); } catch { throw new CreativeRecipeError("ai-unavailable"); }
  }
  catch (cause) { validation = errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt); }

  const updateRecipe = (next: CreativeRecipe) => { if (busy || active.current) return; importSequence.current += 1; setRecipe(next); setError(""); setNotice(""); };
  const replaceNode = (next: CreativeRecipeNode) => updateRecipe({ ...recipe, nodes: recipe.nodes.map((node) => node.id === next.id ? next : node) });
  const nextId = () => { let id: string; do { sequence.current += 1; id = "step-" + sequence.current; } while (recipe.nodes.some((node) => node.id === id)); return id; };
  const addNode = () => {
    if (busy || recipe.nodes.length >= CREATIVE_RECIPE_LIMITS.nodes) return;
    const firstOutput = recipe.nodes.find((node) => node.kind === "output");
    const input = firstOutput?.input ?? recipe.nodes.findLast((node) => node.kind !== "output")?.id ?? "source";
    const id = nextId();
    const added: CreativeRecipeNode = addedKind === "output" ? { id, kind: "output", input }
      : addedKind === "ai-image" ? { id, kind: "ai-image", input, routeId: routes[0]?.routeId ?? "", prompt: "" }
      : { id, kind: "transform", input, operation: defaultOperation(addedKind) };
    const outputIndex = recipe.nodes.findIndex((node) => node.kind === "output");
    const nodes = [...recipe.nodes]; nodes.splice(outputIndex < 0 ? nodes.length : outputIndex, 0, added);
    updateRecipe({ ...recipe, nodes: nodes.map((node) => added.kind !== "output" && node.id === firstOutput?.id && node.kind === "output" ? { ...node, input: added.id } : node) });
  };
  const removeNode = (removed: CreativeRecipeNode) => {
    if (removed.kind === "input") return;
    updateRecipe({ ...recipe, nodes: recipe.nodes.filter((node) => node.id !== removed.id).map((node) => node.kind !== "input" && node.input === removed.id ? { ...node, input: removed.input } : node) });
  };
  const moveNode = (index: number, offset: number) => {
    const nodes = [...recipe.nodes]; const target = index + offset; const current = nodes[index]; const other = nodes[target];
    if (!current || !other) return; nodes[index] = other; nodes[target] = current; updateRecipe({ ...recipe, nodes });
  };
  const start = async () => {
    if (active.current || saving || validation || !scopeReady || !resultOwnerIsCurrent(owner)) return;
    const authentication = captureStudioComicAuthScope();
    const resultSubject = resultOwner(authentication);
    try {
      const frozen = parseCreativeRecipe(recipe); const sources = selected.map((asset) => ({ ...asset }));
      const plannedSteps = executableCreativeRecipeNodes(frozen).length * sources.length;
      const lease = creativeRecipeResults.begin({ owner: resultSubject, projectId }, frozen.name, plannedSteps);
      const pending = { controller: new AbortController(), sources, owner: authentication, projectId }; active.current = pending;
      setBusy(true); setError(""); setNotice(""); setProgress({ done: 0, total: plannedSteps });
      try {
        const report = await runCreativeRecipeWithGeneration(frozen, sources, { transform: transformImage, signal: pending.controller.signal, ...lease.retention, onProgress: (step, done, total) => {
          // 화면이 제거되거나 다른 계정으로 바뀌어도 수신한 원본은 시작한 범위에 보존한다.
          lease.remember(step);
          if (alive.current && active.current === pending && studioComicAuthScopeIsCurrent(authentication)) setProgress({ done, total });
        } });
        if (alive.current && active.current === pending && resultOwnerIsCurrent(resultSubject)) {
          if (report.error) setError(errorText(report.error, bt));
          setNotice(report.cancelled ? bt("중단했어요. 이미 완료한 단계는 아래에서 저장할 수 있어요.", "Stopped. Completed steps can still be saved below.")
            : report.failed ? bt("일부 단계가 실패했어요. 성공한 결과는 그대로 남아 있어요.", "Some steps failed. Successful results are retained.")
              : bt("모든 이미지 작업을 마쳤어요.", "All image operations finished."));
        }
      } finally { lease.release(); if (active.current === pending) { active.current = null; if (alive.current) setBusy(false); } }
    } catch (cause) { if (alive.current && studioComicAuthScopeIsCurrent(authentication)) setError(errorText(cause instanceof CreativeRecipeError ? cause.code : plannedRequests ? "generation-failed" : "transform-failed", bt)); }
  };
  const exportTemplate = () => {
    try {
      const value = serializeCreativeRecipe(recipe); const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
      try { download(url, safeFilename(recipe.name, ".json")); } finally { setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      setNotice(bt("작업 순서·AI 지시문·모델 선택을 JSON으로 내보냈어요. 이미지와 API 키는 포함하지 않아요.", "Exported steps, AI prompts and model selections as JSON. Images and API keys are not included."));
    } catch (cause) { setError(errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt)); }
  };
  const applyTemplate = (text: string) => {
    try { const next = parseCreativeRecipeJson(text); updateRecipe(next); setTemplateText(text); setNotice(bt("템플릿을 불러왔어요. 원본 이미지를 선택해 실행하세요.", "Template loaded. Select source images and run it.")); }
    catch (cause) { setError(errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt)); }
  };
  const importFile = async (file: File | undefined) => {
    if (!file || busy) return;
    const ticket = ++importSequence.current;
    const scope = captureStudioComicAuthScope();
    if (file.size > CREATIVE_RECIPE_LIMITS.templateBytes) { setError(errorText("invalid-template", bt)); return; }
    try { const text = await file.text(); if (ticket === importSequence.current && !active.current && studioComicAuthScopeIsCurrent(scope)) applyTemplate(text); }
    catch { if (ticket === importSequence.current && studioComicAuthScopeIsCurrent(scope)) setError(bt("템플릿 파일을 읽지 못했어요.", "Could not read the template file.")); }
  };
  const saveResult = async (step: RetainedStep) => {
    const image = step.candidate ?? step.image;
    if (!image || !onSave || saving || busy || !scopeReady || step.projectId !== projectId || !creativeCandidateFitsBoard(image) || !resultOwnerIsCurrent(step.owner)) return;
    const saveScope = captureStudioComicAuthScope();
    const key = step.runId + ":" + step.assetId + ":" + step.nodeId;
    setSaving(key); setError("");
    const extension = image.dataUrl.startsWith("data:image/jpeg") ? ".jpg" : image.dataUrl.startsWith("data:image/webp") ? ".webp" : ".png";
    try { await onSave({ dataUrl: image.dataUrl, width: image.width, height: image.height, name: safeFilename(image.name, "-" + step.nodeId + extension),
      ...(image.prompt !== undefined ? { prompt: image.prompt } : {}), ...(image.provider !== undefined ? { provider: image.provider } : {}), ...(image.model !== undefined ? { model: image.model } : {}),
    }); if (alive.current && studioComicAuthScopeIsCurrent(saveScope)) setNotice(bt("결과를 작업실에 저장했어요.", "Saved the result to the workspace.")); }
    catch { if (alive.current && studioComicAuthScopeIsCurrent(saveScope)) setError(bt("결과를 저장하지 못했어요. 결과는 아래에 남아 있으니 다시 저장하거나 내려받으세요.", "Could not save. The result remains below; retry or download it.")); }
    finally { if (alive.current) setSaving(null); }
  };
  const resultCards = (results: readonly RetainedStep[]) => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {results.map((step) => { const image = step.candidate ?? step.image; return <article key={step.runId + ":" + step.assetId + ":" + step.nodeId} className="min-w-0 rounded-2xl border border-line bg-panel p-3">
      {image ? <>
        <img src={image.dataUrl} alt={image.name + " · " + step.nodeId} className="aspect-video w-full rounded-lg bg-card object-contain" loading="lazy" />
        <p className="mt-2 break-all text-sm font-semibold">{image.name}</p>
        <p className="text-xs text-fg-2">{step.runName} · {bt("실행", "Run")} {step.runId}</p>
        <p className="text-xs text-fg-2">{step.nodeId} · {image.width} × {image.height}</p>
        {step.candidate ? <><p className="break-all text-xs text-fg-2">{bt("요청 모델", "Requested model")}: {step.candidate.comparison?.routeLabel} · {step.candidate.comparison?.requestedModel}</p>
          <p className="break-all text-xs text-fg-2">{bt("응답 모델", "Returned model")}: {step.candidate.model || bt("정보 없음", "Unavailable")} · {step.candidate.provider}</p>
          {step.candidate.modelMetadataOmitted ? <p className="text-xs text-fg-2">{bt("응답 모델 ID가 길이 한도를 넘어 기록되지 않았어요. 원본 이미지는 유지했어요.", "The returned model ID exceeded the metadata limit and was omitted. The original image is retained.")}</p> : null}</> : null}
        {!creativeCandidateFitsBoard(image) ? <p className="text-xs text-fg-2">{bt("원본은 내려받을 수 있어요. 후속 변환과 작업실 저장은 4,096px·전체 4백만 픽셀 이내를 지원해요.", "Download the original. Further transforms and workspace storage support up to 4,096 px and 4 megapixels.")}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {onSave ? <button type="button" className={BUTTON} disabled={busy || saving !== null || !creativeCandidateFitsBoard(image)} onClick={() => void saveResult(step)}>{saving === step.runId + ":" + step.assetId + ":" + step.nodeId ? bt("저장 중", "Saving") : bt("작업실에 저장", "Save to workspace")}</button> : null}
          <button type="button" className={BUTTON} onClick={() => {
            if (!scopeReady || step.projectId !== projectId || !resultOwnerIsCurrent(step.owner)) return;
            const extension = image.dataUrl.startsWith("data:image/jpeg") ? ".jpg" : image.dataUrl.startsWith("data:image/webp") ? ".webp" : ".png";
            download(image.dataUrl, safeFilename(image.name, "-" + step.nodeId + extension));
          }}>{bt("내려받기", "Download")}</button>
          {step.candidate ? <button type="button" className={BUTTON} onClick={() => {
            if (!step.candidate || !scopeReady || step.projectId !== projectId || !resultOwnerIsCurrent(step.owner)) return;
            const { prompt, provider, model, modelMetadataOmitted, comparison } = step.candidate;
            const url = URL.createObjectURL(new Blob([JSON.stringify({ prompt, provider, model, modelMetadataOmitted, requestedModel: comparison?.requestedModel, routeLabel: comparison?.routeLabel, recipe: step.runName, node: step.nodeId }, null, 2)], { type: "application/json" }));
            try { download(url, "image-provenance.json"); } finally { setTimeout(() => URL.revokeObjectURL(url), 30_000); }
          }}>{bt("생성 정보 내려받기", "Download generation details")}</button> : null}
        </div>
      </> : <p>{bt("완료한 이미지가 없어요.", "No completed image.")}</p>}
    </article>; })}
  </div>;
  const visibleSteps = steps.filter((step) => resultOwnerIsCurrent(step.owner));
  const outputs = visibleSteps.filter((step) => step.nodeKind === "output" && step.status === "completed" && step.image);
  const intermediates = visibleSteps.filter((step) => step.nodeKind === "transform" && step.status === "completed" && step.image);
  const generated = visibleSteps.filter((step) => step.candidate);
  const failed = visibleSteps.filter((step) => step.status === "failed" || step.status === "blocked");

  return <section aria-label={bt("이미지 작업 그래프", "Image workflow graph")} className="grid min-w-0 gap-5 break-keep text-fg">
    <header><h2 className="text-xl font-bold">{bt("이미지 일괄 작업", "Image batch recipes")}</h2><p className="mt-1 text-sm text-fg-2">{bt("출력에 연결된 단계만 실행해요. 회전·뒤집기·크기·색보정은 기기에서 처리하고, AI 단계는 선택한 모델로 요청해요. 원본과 받은 결과는 유지됩니다.", "Only steps connected to an output run. Rotation, flipping, resizing and adjustments run on your device; AI steps request your selected model. Originals and received results are retained.")}</p></header>
    <fieldset disabled={busy || saving !== null} className="min-w-0 rounded-2xl border border-line p-4">
      <legend className="px-1 text-sm font-semibold">{bt("1. 원본 선택 (최대 8개)", "1. Select sources (up to 8)")}</legend>
      {assets.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{assets.map((asset) => <label key={asset.id} className="flex min-h-11 min-w-0 items-center gap-3 rounded-xl border border-line p-2">
        <input type="checkbox" className="size-5 shrink-0" checked={selectedIds.includes(asset.id)} disabled={!selectedIds.includes(asset.id) && selected.length >= 8}
          onChange={(event) => { const checked = event.target.checked; setSelectedIds((previous) => checked ? [...previous.filter((id) => id !== asset.id), asset.id] : previous.filter((id) => id !== asset.id)); }} />
        <span className="min-w-0 break-all text-sm">{asset.name}<span className="block text-xs text-fg-2">{asset.width} × {asset.height}</span></span>
      </label>)}</div> : <p className="text-sm text-fg-2">{bt("이미지를 생성하거나 불러오면 여기에서 선택할 수 있어요.", "Generate or import images to select them here.")}</p>}
    </fieldset>
    <fieldset disabled={busy || saving !== null} className="grid min-w-0 gap-3">
      <legend className="mb-3 text-sm font-semibold">{bt("2. 단계와 입력 연결", "2. Steps and input connections")}</legend>
      <label className="grid gap-1 text-sm">{bt("작업 이름", "Recipe name")}<input className={FIELD} maxLength={120} value={recipe.name} onChange={(event) => updateRecipe({ ...recipe, name: event.target.value })} /></label>
      <ol className="grid gap-3">
        {recipe.nodes.map((node, index) => <li key={node.id} className="grid min-w-0 gap-3 rounded-2xl border border-line bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{index + 1}. {nodeTitle(node, bt)} <span className="text-xs font-normal text-fg-2">({node.id})</span></h3>
            <div className="flex gap-1"><button type="button" className={BUTTON} disabled={index === 0} aria-label={bt("표시 순서 위로", "Move display order up") + " " + (index + 1)} onClick={() => moveNode(index, -1)}><ArrowUp size={18} aria-hidden="true" /></button><button type="button" className={BUTTON} disabled={index === recipe.nodes.length - 1} aria-label={bt("표시 순서 아래로", "Move display order down") + " " + (index + 1)} onClick={() => moveNode(index, 1)}><ArrowDown size={18} aria-hidden="true" /></button>
              {node.kind !== "input" ? <button type="button" className={BUTTON} aria-label={bt("단계 삭제", "Remove step") + " " + (index + 1)} onClick={() => removeNode(node)}>{bt("삭제", "Remove")}</button> : null}
            </div>
          </div>
          {node.kind !== "input" ? <label className="grid gap-1 text-sm">{bt("입력 연결", "Input connection")}<select aria-label={bt("입력 연결", "Input connection") + " " + (index + 1)} className={FIELD} value={node.input} onChange={(event) => replaceNode({ ...node, input: event.target.value })}>
            {recipe.nodes.filter((candidate) => candidate.kind !== "output" && candidate.id !== node.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{nodeTitle(candidate, bt)} ({candidate.id})</option>)}
          </select></label> : <p className="text-sm text-fg-2">{bt("위에서 선택한 각 이미지를 같은 작업 흐름에 넣어요.", "Each selected image enters this workflow separately.")}</p>}
          {node.kind === "transform" ? <OperationFields operation={node.operation} onChange={(operation) => replaceNode({ ...node, operation })} disabled={busy} bt={bt} /> : null}
          {node.kind === "ai-image" ? <div className="grid min-w-0 gap-3">
            <label className="grid gap-1 text-sm">{bt("AI 이미지 모델", "AI image model")}<select aria-label={bt("AI 이미지 모델", "AI image model") + " " + (index + 1)} className={FIELD} value={node.routeId} onChange={(event) => replaceNode({ ...node, routeId: event.target.value })}>
              {!routes.some((route) => route.routeId === node.routeId) ? <option value={node.routeId}>{bt("모델을 연결하거나 다시 선택하세요", "Connect or reselect a model")}</option> : null}
              {routes.map((route) => <option key={route.routeId} value={route.routeId}>{route.label} · {route.imageModel}</option>)}
            </select></label>
            <label className="grid gap-1 text-sm">{bt("AI 지시문", "AI prompt")}<textarea aria-label={bt("AI 지시문", "AI prompt") + " " + (index + 1)} className={FIELD + " min-h-24"} maxLength={CREATIVE_RECIPE_LIMITS.promptCharacters} value={node.prompt} onChange={(event) => replaceNode({ ...node, prompt: event.target.value })} /></label>
            <p className="text-xs leading-5 text-fg-2">{bt("입력 이미지 1장을 구도 참조로 전송해요. 이 모델로 1회 요청해 1,024px 정사각형 후보 1개를 받아요. 참조 지원이 확인된 모델만 표시합니다.", "Sends one input image as a composition reference. One request to this model produces one 1,024px square candidate. Only models with verified reference support are shown.")}</p>
            <Link className={BUTTON + " justify-self-start"} to={USER_AI_SETTINGS_HREF} aria-disabled={busy || saving !== null} tabIndex={busy || saving !== null ? -1 : undefined} onClick={(event) => { if (active.current || saving) event.preventDefault(); }}>{bt("AI 설정 열기", "Open AI settings")}</Link>
          </div> : null}
        </li>)}
      </ol>
      <div className="flex flex-wrap items-end gap-2"><label className="grid min-w-0 flex-1 gap-1 text-sm">{bt("추가할 단계", "Step to add")}<select aria-label={bt("추가할 단계", "Step to add")} className={FIELD} value={addedKind} onChange={(event) => {
        const value = event.target.value; if (value === "rotate" || value === "flip" || value === "resize" || value === "adjust" || value === "output" || value === "ai-image") setAddedKind(value);
      }}>{(["rotate", "flip", "resize", "adjust", "ai-image", "output"] as const).map((kind) => <option key={kind} value={kind}>{operationTitle(kind, bt)}</option>)}</select></label><button type="button" className={BUTTON} disabled={recipe.nodes.length >= CREATIVE_RECIPE_LIMITS.nodes} onClick={addNode}>{bt("단계 추가", "Add step")}</button></div>
    </fieldset>
    {validation ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm">{validation}</p> : null}
    {error ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm">{error}</p> : null}
    <p className="text-sm leading-6 text-fg-2" role="status">{plannedRequests
      ? bt(`예상 AI 요청: 최대 ${plannedRequests}회. 각 요청은 선택한 모델로 지시문과 입력 이미지를 보내며 비용이 발생할 수 있어요. 첫 실패·취소·설정 변경 이후 추가 AI 요청은 멈춰요.`, `Expected AI requests: up to ${plannedRequests}. Each sends your prompt and input image to the selected model and may incur a charge. Further AI requests stop after the first failure, cancellation or settings change.`)
      : bt("예상 AI 요청: 0회. 출력에 연결된 로컬 단계만 실행해요.", "Expected AI requests: 0. Only local steps connected to outputs run.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON + " bg-accent text-white"} disabled={busy || saving !== null || selected.length === 0 || Boolean(validation)} onClick={() => void start()}>{busy ? bt("작업 중", "Processing") : plannedRequests ? bt(`AI 포함 실행 · 최대 ${plannedRequests}회 요청`, `Run with AI · up to ${plannedRequests} requests`) : bt("선택 이미지 실행", "Run selected images")}</button>
      {busy ? <button type="button" className={BUTTON} onClick={() => active.current?.controller.abort()}>{bt("중단", "Stop")}</button> : null}
      {visibleSteps.length ? <button type="button" className={BUTTON} disabled={busy || saving !== null} onClick={() => {
        if (active.current || saving) return;
        const subject = resultOwner(); if (!sameResultOwner(owner, subject)) return;
        if (!scopeReady) return;
        creativeRecipeResults.clearInactive({ owner: subject, projectId }); setProgress({ done: 0, total: 0 });
        setNotice(bt("이 화면의 결과를 비웠어요. 작업실에 저장한 이미지는 유지됩니다.", "Cleared this screen's results. Images saved to the workspace remain."));
      }}>{bt("이 화면 결과 비우기", "Clear results on this screen")}</button> : null}
    </div>
    {progress.total > 0 ? <div className="grid gap-1"><progress className="w-full" aria-label={bt("작업 진행", "Workflow progress")} value={progress.done} max={progress.total} /><span className="text-xs text-fg-2">{progress.done} / {progress.total}</span></div> : null}
    {notice ? <p role="status" className="text-sm">{notice}</p> : null}
    {failed.length ? <ul className="grid gap-2 text-sm">{failed.map((step) => <li key={step.runId + ":" + step.assetId + ":" + step.nodeId} className="rounded-xl border border-line p-3"><strong>{step.runName} · {step.assetId} · {step.nodeId}</strong><p>{step.status === "blocked" ? bt("앞 단계 또는 앞선 AI 요청이 실패해 실행하지 않았어요.", "Skipped after an upstream step or earlier AI request failed.") : errorText(step.error ?? "transform-failed", bt)}</p></li>)}</ul> : null}
    {generated.length ? <section className="grid gap-3" aria-label={bt("받은 AI 원본", "Received AI originals")}><h3 className="font-semibold">{bt("받은 AI 원본", "Received AI originals")} ({generated.length})</h3><p className="text-sm text-fg-2">{bt("받은 원본과 생성 정보는 같은 탭에서 계정·프로젝트별로 잠시 보관해요. 돌아오면 복원되지만 새로고침·탭 종료 전에는 저장하거나 내려받아 주세요.", "Received originals and generation details are held temporarily for each account and project in this tab and restored when you return. Save or download them before reloading or closing the tab.")}</p>{owner.kind === "guest" ? <p className="text-sm text-fg-2">{bt("게스트 결과는 현재 익명 세션에서만 유지돼요. 로그인하거나 세션이 바뀌기 전에 내려받아 주세요.", "Guest results stay only within the current anonymous session. Download them before signing in or changing sessions.")}</p> : null}{resultCards(generated)}</section> : null}
    {outputs.length ? <section className="grid gap-3" aria-label={bt("완료한 결과", "Completed outputs")}><h3 className="font-semibold">{bt("완료한 결과", "Completed outputs")}</h3>{resultCards(outputs)}</section> : null}
    {intermediates.length ? <details className="rounded-2xl border border-line p-3"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{bt("완료한 중간 단계", "Completed intermediate steps")} ({intermediates.length})</summary>{resultCards(intermediates)}</details> : null}
    <details className="min-w-0 rounded-2xl border border-line p-4"><summary className="flex min-h-11 cursor-pointer items-center font-semibold">{bt("작업 템플릿 저장·불러오기", "Save or load a recipe template")}</summary>
      <div className="mt-3 grid gap-3"><button type="button" className={BUTTON} disabled={busy || Boolean(validation)} onClick={exportTemplate}>{bt("JSON 내려받기", "Download JSON")}</button>
        <label className="grid gap-1 text-sm">{bt("JSON 파일 불러오기", "Import JSON file")}<input className={FIELD} type="file" accept=".json,application/json" disabled={busy || saving !== null} onChange={(event) => { const file = event.target.files?.[0]; event.currentTarget.value = ""; void importFile(file); }} /></label>
        <label className="grid gap-1 text-sm">{bt("템플릿 JSON", "Template JSON")}<textarea className={FIELD + " min-h-36 font-mono"} maxLength={CREATIVE_RECIPE_LIMITS.templateCharacters} disabled={busy || saving !== null} value={templateText} onChange={(event) => { importSequence.current += 1; setTemplateText(event.target.value); }} /></label>
        <button type="button" className={BUTTON} disabled={busy || saving !== null || !templateText.trim()} onClick={() => applyTemplate(templateText)}>{bt("JSON 적용", "Apply JSON")}</button>
      </div>
    </details>
  </section>;
}

