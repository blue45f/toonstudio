import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  CREATIVE_RECIPE_LIMITS, CreativeRecipeError, createCreativeRecipe, parseCreativeRecipe,
  parseCreativeRecipeJson, preflightCreativeRecipe, runCreativeRecipe, serializeCreativeRecipe, toCreativeRasterOperation,
  type CreativeRecipe, type CreativeRecipeAsset, type CreativeRecipeErrorCode,
  type CreativeRecipeImage, type CreativeRecipeNode, type CreativeRecipeOperation, type CreativeRecipeStep,
} from "./creative-recipes";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
type Bilingual = (ko: string, en: string) => string;
type AddedKind = CreativeRecipeOperation["kind"] | "output";

export interface CreativeRecipeEditorProps {
  readonly assets: readonly CreativeRecipeAsset[];
  readonly onSave?: (asset: CreativeRecipeImage) => void | Promise<void>;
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
    "budget": ["보존할 이미지가 너무 커요. 원본 수·단계 수·크기를 줄여 주세요.", "The retained images exceed the memory budget. Reduce the image count, steps or dimensions."],
    "invalid-result": ["변환 결과의 형식이나 크기가 예상과 달라 적용하지 않았어요.", "The output format or dimensions did not match and were not applied."],
    "transform-failed": ["이 단계에서 이미지를 변환하지 못했어요. 이전 결과는 남아 있어요.", "This step could not transform the image. Earlier results are retained."],
  };
  const message = messages[code]; return bt(message[0], message[1]);
}
function nodeTitle(node: CreativeRecipeNode, bt: Bilingual): string {
  if (node.kind === "input") return bt("원본", "Source");
  if (node.kind === "output") return bt("결과", "Output");
  return operationTitle(node.operation.kind, bt);
}
function operationTitle(kind: AddedKind, bt: Bilingual): string {
  const labels: Record<AddedKind, readonly [string, string]> = {
    rotate: ["90° 회전", "Rotate 90°"], flip: ["뒤집기", "Flip"], resize: ["크기 변경", "Resize"],
    adjust: ["노출·대비·채도", "Exposure, contrast and saturation"], output: ["결과", "Output"],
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
  return { ...raster.encodeCreativeRaster(result), name: image.name };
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

export function CreativeRecipeEditor({ assets, onSave }: CreativeRecipeEditorProps) {
  const bt = useBilingual("creative.recipeEditor");
  const [recipe, setRecipe] = useState<CreativeRecipe>(() => ({ ...createCreativeRecipe(), name: bt("이미지 작업", "Image recipe") }));
  const [selectedIds, setSelectedIds] = useState<readonly string[]>(() => assets.slice(0, 1).map((asset) => asset.id));
  const [addedKind, setAddedKind] = useState<AddedKind>("rotate");
  const [templateText, setTemplateText] = useState("");
  const [steps, setSteps] = useState<readonly CreativeRecipeStep[]>([]);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [runName, setRunName] = useState("");
  const sequence = useRef(0);
  const active = useRef<{ controller: AbortController; sources: readonly CreativeRecipeAsset[] } | null>(null);
  const importSequence = useRef(0);
  const alive = useRef(true);
  const selected = assets.filter((asset) => selectedIds.includes(asset.id));
  useEffect(() => { alive.current = true; return () => { alive.current = false; active.current?.controller.abort(); active.current = null; importSequence.current += 1; }; }, []);
  useEffect(() => {
    const pending = active.current;
    if (pending && pending.sources.some((source) => !assets.some((asset) => asset.id === source.id && asset.dataUrl === source.dataUrl && asset.width === source.width && asset.height === source.height))) pending.controller.abort();
  }, [assets]);

  let validation = "";
  try { parseCreativeRecipe(recipe); if (selected.length > 0) preflightCreativeRecipe(recipe, selected); }
  catch (cause) { validation = errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt); }

  const updateRecipe = (next: CreativeRecipe) => { if (busy) return; importSequence.current += 1; setRecipe(next); setError(""); setNotice(""); };
  const replaceNode = (next: CreativeRecipeNode) => updateRecipe({ ...recipe, nodes: recipe.nodes.map((node) => node.id === next.id ? next : node) });
  const nextId = () => { let id: string; do { sequence.current += 1; id = "step-" + sequence.current; } while (recipe.nodes.some((node) => node.id === id)); return id; };
  const addNode = () => {
    if (busy || recipe.nodes.length >= CREATIVE_RECIPE_LIMITS.nodes) return;
    const firstOutput = recipe.nodes.find((node) => node.kind === "output");
    const input = firstOutput?.input ?? recipe.nodes.findLast((node) => node.kind !== "output")?.id ?? "source";
    const id = nextId();
    const added: CreativeRecipeNode = addedKind === "output" ? { id, kind: "output", input }
      : { id, kind: "transform", input, operation: defaultOperation(addedKind) };
    const outputIndex = recipe.nodes.findIndex((node) => node.kind === "output");
    const nodes = [...recipe.nodes]; nodes.splice(outputIndex < 0 ? nodes.length : outputIndex, 0, added);
    updateRecipe({ ...recipe, nodes: nodes.map((node) => added.kind === "transform" && node.id === firstOutput?.id && node.kind === "output" ? { ...node, input: added.id } : node) });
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
    if (active.current || saving) return;
    try {
      const frozen = parseCreativeRecipe(recipe); const sources = selected.map((asset) => ({ ...asset }));
      preflightCreativeRecipe(frozen, sources);
      const pending = { controller: new AbortController(), sources }; active.current = pending;
      setBusy(true); setError(""); setNotice(""); setSteps([]); setRunName(frozen.name); setProgress({ done: 0, total: frozen.nodes.length * sources.length });
      try {
        const report = await runCreativeRecipe(frozen, sources, { transform: transformImage, signal: pending.controller.signal, onProgress: (step, done, total) => {
          if (active.current !== pending) return; setSteps((previous) => [...previous, step]); setProgress({ done, total });
        } });
        if (active.current === pending) setNotice(report.cancelled ? bt("중단했어요. 이미 완료한 단계는 아래에서 저장할 수 있어요.", "Stopped. Completed steps can still be saved below.")
          : report.failed ? bt("일부 단계가 실패했어요. 성공한 결과는 그대로 남아 있어요.", "Some steps failed. Successful results are retained.")
            : bt("모든 이미지 작업을 마쳤어요.", "All image operations finished."));
      } finally { if (active.current === pending) { active.current = null; setBusy(false); } }
    } catch (cause) { setError(errorText(cause instanceof CreativeRecipeError ? cause.code : "transform-failed", bt)); }
  };
  const exportTemplate = () => {
    try {
      const value = serializeCreativeRecipe(recipe); const url = URL.createObjectURL(new Blob([value], { type: "application/json" }));
      try { download(url, safeFilename(recipe.name, ".json")); } finally { setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      setNotice(bt("작업 순서를 JSON으로 내보냈어요. 원본 이미지는 포함하지 않아요.", "Exported the recipe as JSON. Source images are not included."));
    } catch (cause) { setError(errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt)); }
  };
  const applyTemplate = (text: string) => {
    try { const next = parseCreativeRecipeJson(text); updateRecipe(next); setTemplateText(text); setNotice(bt("템플릿을 불러왔어요. 원본 이미지를 선택해 실행하세요.", "Template loaded. Select source images and run it.")); }
    catch (cause) { setError(errorText(cause instanceof CreativeRecipeError ? cause.code : "invalid-template", bt)); }
  };
  const importFile = async (file: File | undefined) => {
    if (!file || busy) return;
    const ticket = ++importSequence.current;
    if (file.size > CREATIVE_RECIPE_LIMITS.templateCharacters) { setError(errorText("invalid-template", bt)); return; }
    try { const text = await file.text(); if (ticket === importSequence.current && !active.current) applyTemplate(text); }
    catch { if (ticket === importSequence.current) setError(bt("템플릿 파일을 읽지 못했어요.", "Could not read the template file.")); }
  };
  const saveResult = async (step: CreativeRecipeStep) => {
    if (!step.image || !onSave || saving || busy) return;
    const key = step.assetId + ":" + step.nodeId;
    setSaving(key); setError("");
    const extension = step.image.dataUrl.startsWith("data:image/jpeg") ? ".jpg" : step.image.dataUrl.startsWith("data:image/webp") ? ".webp" : ".png";
    try { await onSave({ ...step.image, name: safeFilename(step.image.name, "-" + step.nodeId + extension) }); if (alive.current) setNotice(bt("결과를 작업실에 저장했어요.", "Saved the result to the workspace.")); }
    catch { if (alive.current) setError(bt("결과를 저장하지 못했어요. 결과는 아래에 남아 있으니 다시 저장하거나 내려받으세요.", "Could not save. The result remains below; retry or download it.")); }
    finally { if (alive.current) setSaving(null); }
  };
  const resultCards = (results: readonly CreativeRecipeStep[]) => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {results.map((step) => <article key={step.assetId + ":" + step.nodeId} className="min-w-0 rounded-2xl border border-line bg-panel p-3">
      {step.image ? <>
        <img src={step.image.dataUrl} alt={step.image.name + " · " + step.nodeId} className="aspect-video w-full rounded-lg bg-card object-contain" />
        <p className="mt-2 break-all text-sm font-semibold">{step.image.name}</p>
        <p className="text-xs text-fg-2">{step.nodeId} · {step.image.width} × {step.image.height}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {onSave ? <button type="button" className={BUTTON} disabled={busy || saving !== null} onClick={() => void saveResult(step)}>{saving === step.assetId + ":" + step.nodeId ? bt("저장 중", "Saving") : bt("작업실에 저장", "Save to workspace")}</button> : null}
          <button type="button" className={BUTTON} onClick={() => {
            if (!step.image) return; const extension = step.image.dataUrl.startsWith("data:image/jpeg") ? ".jpg" : step.image.dataUrl.startsWith("data:image/webp") ? ".webp" : ".png";
            download(step.image.dataUrl, safeFilename(step.image.name, "-" + step.nodeId + extension));
          }}>{bt("내려받기", "Download")}</button>
        </div>
      </> : <p>{bt("완료한 이미지가 없어요.", "No completed image.")}</p>}
    </article>)}
  </div>;
  const outputs = steps.filter((step) => step.nodeKind === "output" && step.status === "completed" && step.image);
  const intermediates = steps.filter((step) => step.nodeKind === "transform" && step.status === "completed" && step.image);
  const failed = steps.filter((step) => step.status === "failed" || step.status === "blocked");

  return <section aria-label={bt("이미지 작업 그래프", "Image workflow graph")} className="grid min-w-0 gap-5 break-keep text-fg">
    <header><h2 className="text-xl font-bold">{bt("이미지 일괄 작업", "Image batch recipes")}</h2><p className="mt-1 text-sm text-fg-2">{bt("연결한 순서대로 기기에서 실행해요. 원본은 유지되고 완료한 결과를 골라 저장할 수 있어요.", "Run connected steps on your device. Originals are preserved; save the results you choose.")}</p></header>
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
        </li>)}
      </ol>
      <div className="flex flex-wrap items-end gap-2"><label className="grid min-w-0 flex-1 gap-1 text-sm">{bt("추가할 단계", "Step to add")}<select aria-label={bt("추가할 단계", "Step to add")} className={FIELD} value={addedKind} onChange={(event) => {
        const value = event.target.value; if (value === "rotate" || value === "flip" || value === "resize" || value === "adjust" || value === "output") setAddedKind(value);
      }}>{(["rotate", "flip", "resize", "adjust", "output"] as const).map((kind) => <option key={kind} value={kind}>{operationTitle(kind, bt)}</option>)}</select></label><button type="button" className={BUTTON} disabled={recipe.nodes.length >= CREATIVE_RECIPE_LIMITS.nodes} onClick={addNode}>{bt("단계 추가", "Add step")}</button></div>
    </fieldset>
    {validation ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm">{validation}</p> : null}
    {error ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm">{error}</p> : null}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON + " bg-accent text-white"} disabled={busy || saving !== null || selected.length === 0 || Boolean(validation)} onClick={() => void start()}>{busy ? bt("작업 중", "Processing") : bt("선택 이미지 실행", "Run selected images")}</button>
      {busy ? <button type="button" className={BUTTON} onClick={() => active.current?.controller.abort()}>{bt("중단", "Stop")}</button> : null}
    </div>
    {progress.total > 0 ? <div className="grid gap-1"><progress className="w-full" aria-label={bt("작업 진행", "Workflow progress")} value={progress.done} max={progress.total} /><span className="text-xs text-fg-2">{progress.done} / {progress.total}</span></div> : null}
    {notice ? <p role="status" className="text-sm">{notice}</p> : null}
    {failed.length ? <ul className="grid gap-2 text-sm">{failed.map((step) => <li key={step.assetId + ":" + step.nodeId} className="rounded-xl border border-line p-3"><strong>{step.assetId} · {step.nodeId}</strong><p>{step.status === "blocked" ? bt("앞 단계가 실패해 실행하지 않았어요.", "Skipped because an upstream step failed.") : errorText(step.error ?? "transform-failed", bt)}</p></li>)}</ul> : null}
    {outputs.length ? <section className="grid gap-3" aria-label={bt("완료한 결과", "Completed outputs")}><h3 className="font-semibold">{runName} · {bt("결과", "Outputs")}</h3>{resultCards(outputs)}</section> : null}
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

