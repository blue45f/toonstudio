import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { MOTION_OPERATIONS } from "./motion-production-contract";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import { MotionWorkflowExecutionPanel } from "./motion-workflow-execution-panel";
import {
  MOTION_WORKFLOW_EXPORT_FORMATS, MOTION_WORKFLOW_LIMITS, MotionWorkflowValidationError,
  importMotionWorkflow, motionWorkflowInputPorts, motionWorkflowOutputType, parseMotionWorkflow,
  planMotionWorkflowExecution, serializeMotionWorkflow, validateMotionWorkflow,
  type MotionWorkflowDocument, type MotionWorkflowExecutionPlan, type MotionWorkflowNode,
} from "./motion-workflow";
import {
  MOTION_WORKFLOW_NODE_KINDS, canPrepareMotionWorkflowNode, changedMotionWorkflowNodes,
  createMotionWorkflow, createMotionWorkflowNode, loadMotionWorkflowDefinition,
  prepareMotionWorkflowNode, type MotionWorkflowRequest,
} from "./motion-workflow-editor";
import { motionWorkflowRepository, type MotionWorkflowRepository } from "./motion-workflow-storage";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const KINDS = {
  prompt: ["장면 설명", "Prompt"], image: ["이미지 원본", "Image source"], video: ["영상 원본", "Video source"],
  audio: ["음성 원본", "Audio source"], generate: ["생성", "Generate"], edit: ["편집", "Edit"], export: ["내보내기", "Export"],
} as const;
const PORTS = {
  prompt: ["장면 설명", "Prompt"], image: ["참조 이미지", "Reference image"], video: ["참조 영상", "Reference video"],
  audio: ["음성", "Audio"], source: ["원본", "Source"], mask: ["마스크", "Mask"],
} as const;
const MEDIA = [["image", "이미지", "Image"], ["video", "영상", "Video"], ["audio", "음성", "Audio"]] as const;
interface Props {
  readonly ownerId: string;
  readonly projectId: string;
  readonly onPrepare: (request: MotionWorkflowRequest) => void;
  readonly repository?: MotionWorkflowRepository;
  readonly onGenerated?: (original: IncomingGeneratedVideo) => void;
}

function downloadWorkflow(graph: MotionWorkflowDocument) {
  const raw = serializeMotionWorkflow(graph);
  const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = graph.id + ".json"; document.body.append(anchor);
  try { anchor.click(); }
  finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** 계정·작품이 바뀌면 선택·미저장 초안·진행 중 가져오기도 함께 분리한다. */
export function MotionWorkflowPanel(props: Props) {
  return <MotionWorkflowSession key={JSON.stringify([props.ownerId, props.projectId])} {...props} />;
}
function MotionWorkflowSession({ ownerId, projectId, onPrepare, onGenerated, repository = motionWorkflowRepository }: Props) {
  const t = useBilingual("studio.motion.workflow"); const id = useId();
  const [initial] = useState(createMotionWorkflow);
  const [graph, setGraph] = useState(initial);
  const [dirty, setDirty] = useState(true);
  const [selectedId, setSelectedId] = useState(initial.nodes[0]?.id ?? "");
  const [targetId, setTargetId] = useState(initial.nodes.at(-1)?.id ?? "");
  const [newKind, setNewKind] = useState<MotionWorkflowNode["kind"]>("image");
  const [reviewIds, setReviewIds] = useState<readonly string[]>([]);
  const [plan, setPlan] = useState<MotionWorkflowExecutionPlan | null>(null);
  const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [storageError, setStorageError] = useState("");
  const [pending, setPending] = useState<"load" | "save" | "import" | null>("load");
  const [storageReady, setStorageReady] = useState(false);
  const pendingTask = useRef<typeof pending>("load");
  const mounted = useRef(true); const readVersion = useRef(0);
  const editVersion = useRef(0); const revision = useRef<string | null>(null);
  const lifetime = useRef<AbortController | null>(null); const localize = useRef(t);
  const reading = pending === "load" || pending === "import"; const busy = pending !== null;
  useEffect(() => { localize.current = t; }, [t]);
  const current = useCallback((version: number, signal: AbortSignal) =>
    mounted.current && !signal.aborted && version === readVersion.current, []);
  const finish = useCallback((version: number, signal: AbortSignal) => {
    if (current(version, signal)) { pendingTask.current = null; setPending(null); }
  }, [current]);
  const replaceDraft = useCallback((next: MotionWorkflowDocument, saved: boolean) => {
    editVersion.current += 1;
    setGraph(next); setDirty(!saved); setPlan(null); setReviewIds([]);
    setSelectedId(next.nodes[0]?.id ?? ""); setTargetId(next.nodes.at(-1)?.id ?? ""); setError("");
  }, []);
  const readStored = useCallback(async (version: number, signal: AbortSignal, draftVersion: number) => {
    try {
      const saved = await repository.load({ ownerId, projectId }, signal);
      if (!current(version, signal)) return;
      revision.current = saved?.revision ?? null; setStorageReady(true); setStorageError("");
      if (editVersion.current !== draftVersion) {
        setNotice(localize.current("저장본을 확인했으며 읽는 동안 수정한 초안은 유지했어요.", "Checked the saved version and kept the draft edited during loading."));
      } else if (saved) {
        replaceDraft(saved.value, true);
        setNotice(localize.current("이 계정과 작품에 저장한 흐름을 불러왔어요.", "Loaded the workflow saved for this account and project."));
      } else {
        setDirty(true); setError("");
        setNotice(localize.current("이 계정과 작품에 저장한 흐름이 아직 없어요.", "This account and project have no saved workflow yet."));
      }
    } catch {
      if (!current(version, signal)) return;
      setStorageReady(false); setDirty(true);
      setStorageError(localize.current("저장된 흐름을 읽지 못했어요. 기존 저장값은 그대로입니다. 초안은 JSON으로 보관할 수 있으며, 저장 공간을 확인한 뒤 다시 불러오세요.", "Could not read the saved workflow. The stored value is untouched. Export the draft as JSON, then check storage and reload."));
    } finally { finish(version, signal); }
  }, [current, finish, ownerId, projectId, replaceDraft, repository]);
  useEffect(() => {
    const controller = new AbortController(); lifetime.current = controller; mounted.current = true;
    const version = ++readVersion.current;
    pendingTask.current = "load"; setPending("load"); setStorageReady(false);
    void readStored(version, controller.signal, editVersion.current);
    return () => { mounted.current = false; controller.abort(); readVersion.current += 1; };
  }, [readStored]);
  const validation = validateMotionWorkflow(graph);
  const order = validation.ok ? validation.order : graph.nodes.map((node) => node.id);
  const selected = graph.nodes.find((node) => node.id === selectedId) ?? graph.nodes[0];
  const target = graph.nodes.find((node) => node.id === targetId) ?? graph.nodes.at(-1);
  const report = (cause: unknown) => setError(cause instanceof Error
    ? t(cause.message, "Check the workflow, its required connections and browser storage, then try again.")
    : t("작업을 마치지 못했어요. 흐름을 확인한 뒤 다시 시도해 주세요.", "Could not complete the action. Check the workflow and try again."));
  const change = (next: MotionWorkflowDocument, changed: readonly string[]) => {
    editVersion.current += 1;
    const affected = new Set([...changedMotionWorkflowNodes(graph, changed), ...changedMotionWorkflowNodes(next, changed)]);
    setReviewIds((previous) => [...new Set([...previous, ...affected])].filter((nodeId) => next.nodes.some((node) => node.id === nodeId)));
    if (plan?.steps.some((step) => affected.has(step.node.id))) {
      setPlan(null);
      setNotice(t("입력이 바뀌어 선택 경로를 다시 계획해야 해요. 워크벤치에 이미 준비한 입력도 다시 확인해 주세요.", "The inputs changed. Plan the selected path again and review any inputs already prepared in the workbench."));
    } else setNotice("");
    setGraph(next); setDirty(true); setError("");
  };
  const begin = (kind: "load" | "save" | "import") => {
    const signal = lifetime.current?.signal;
    if (pendingTask.current || !signal || signal.aborted) return null;
    pendingTask.current = kind; setPending(kind); setError(""); setNotice("");
    return { version: ++readVersion.current, signal, draftVersion: editVersion.current };
  };
  // 단계 준비 시점의 저장 버전을 고정한다. 같은 내용의 재저장이나 계정 전환도 다시 확인해야 한다.
  const captureStored = () => {
    const signal = lifetime.current?.signal;
    const version = readVersion.current;
    const edits = editVersion.current;
    const expected = revision.current;
    if (!signal || !expected || !storageReady || dirty || pendingTask.current) {
      throw new Error("현재 흐름을 저장한 뒤 실행할 단계를 준비해 주세요.");
    }
    const unchanged = () => current(version, signal) && !pendingTask.current
      && edits === editVersion.current && expected === revision.current;
    return async () => {
      if (!unchanged()) return null;
      const saved = await repository.load({ ownerId, projectId }, signal);
      return unchanged() && saved?.revision === expected ? saved.value : null;
    };
  };
  const save = async () => {
    if (!storageReady) return;
    const task = begin("save"); if (!task) return;
    try {
      const saved = await repository.save({ ownerId, projectId }, graph, revision.current, task.signal);
      if (!current(task.version, task.signal)) return;
      revision.current = saved.revision; setError("");
      const unchanged = task.draftVersion === editVersion.current;
      setDirty(!unchanged);
      setNotice(unchanged ? t("현재 흐름을 이 기기의 계정·작품별 저장 공간에 보관했어요.", "Saved this workflow on this device for the current account and project.")
        : t("저장을 시작한 흐름을 보관했어요. 그 뒤에 편집한 내용은 아직 저장하지 않았어요.", "Saved the workflow from when saving began. Later edits are still unsaved."));
    } catch (cause) { if (current(task.version, task.signal)) report(cause); }
    finally { finish(task.version, task.signal); }
  };
  const reload = async () => {
    const task = begin("load"); if (!task) return;
    setStorageReady(false);
    try {
      const { retryFailedStudioLocalDatabaseOpen } = await import("../workspace/local-database-runtime");
      if (!current(task.version, task.signal)) return;
      await retryFailedStudioLocalDatabaseOpen();
      if (!current(task.version, task.signal)) return;
      await readStored(task.version, task.signal, task.draftVersion);
    } catch (cause) { if (current(task.version, task.signal)) report(cause); }
    finally { finish(task.version, task.signal); }
  };
  const importLegacy = () => {
    if (pendingTask.current) return;
    setError(""); setNotice("");
    try {
      const saved = loadMotionWorkflowDefinition(window.localStorage, ownerId, projectId);
      if (!saved) { setNotice(t("가져올 이전 기기 저장본이 없어요.", "There is no previous device save to import.")); return; }
      replaceDraft(saved, false);
      setNotice(t("이전 기기 저장본을 초안으로 가져왔어요. 원본은 그대로이며 현재 흐름 저장을 눌러 보관할 수 있어요.", "Imported the previous device save as a draft. The original is untouched. Save the current workflow to keep it."));
    } catch (cause) { report(cause); }
  };
  const importFile = async (file: File) => {
    const task = begin("import"); if (!task) return;
    try {
      if (file.size > MOTION_WORKFLOW_LIMITS.documentBytes) throw new Error("워크플로 파일은 512KiB 이하여야 해요.");
      const next = importMotionWorkflow(await file.text());
      if (!current(task.version, task.signal) || task.draftVersion !== editVersion.current) return;
      replaceDraft(next, false);
      setNotice(t("JSON 흐름을 가져왔어요. 이 계정과 작품에 보관하려면 저장을 눌러 주세요.", "Imported the workflow JSON. Save to keep it for this account and project."));
    } catch (cause) { if (current(task.version, task.signal)) report(cause); }
    finally { finish(task.version, task.signal); }
  };
  const preview = () => {
    if (!target) return;
    try {
      const next = planMotionWorkflowExecution({ graph, targetNodeIds: [target.id], userInitiated: true });
      setPlan(next); setError(""); setReviewIds((previous) => previous.filter((nodeId) => !next.steps.some((step) => step.node.id === nodeId)));
      setNotice(t("작업 순서를 확인했어요. 생성과 파일 내보내기는 아직 실행하지 않았어요.", "The sequence is ready for review. Generation and file export have not run."));
    } catch (cause) { setPlan(null); report(cause); }
  };
  const prepare = (nodeId: string) => {
    try {
      const request = prepareMotionWorkflowNode(graph, nodeId);
      onPrepare({ ...request, id: "prepare-" + crypto.randomUUID() });
      setError(""); setNotice(t("방식과 지시를 워크벤치에 전달했어요. 원본·설정·비용을 확인한 뒤 직접 생성하세요.", "Sent the operation and prompt to the workbench. Review sources, settings and cost before generating."));
    } catch (cause) { report(cause); }
  };
  return <section aria-label={t("제작 흐름", "Production workflow")} aria-busy={busy} className="min-w-0 space-y-5 rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6">
    <header className="space-y-2"><h2 className="text-xl font-bold">{t("제작 흐름", "Production workflow")}</h2><p className="text-sm leading-6 text-fg-2">{t("장면 설명과 원본, 생성·편집·내보내기를 연결해 작업 순서를 설계합니다.", "Connect prompts, sources, generation, editing and export to plan your sequence.")}</p>
      <p className="text-sm leading-6 text-fg-2">{t("워크벤치에서 한 단계씩 실행하거나 글로 영상 만들기와 편집을 연결한 2~4단계를 저장한 뒤 연속 실행할 수 있어요.", "Run one step in the workbench or save a sequence of two to four steps from text generation to video edits and review it before running.")}</p></header>
    <div className="space-y-3 rounded-2xl border border-line bg-card p-3">
      <label htmlFor={id + "-title"} className="block text-sm font-semibold">{t("흐름 제목", "Workflow title")}<input id={id + "-title"} className={FIELD + " mt-1"} value={graph.title} maxLength={120} disabled={reading} onChange={(event) => change({ ...graph, title: event.target.value }, [])} /></label>
      <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy || !storageReady || !validation.ok} onClick={() => void save()}>{t("현재 흐름 저장", "Save current workflow")}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => void reload()}>{t("저장한 흐름 다시 불러오기", "Reload saved workflow")}</button>
        <button type="button" className={BUTTON} disabled={busy} onClick={importLegacy}>{t("이전 기기 저장본 가져오기", "Import previous device save")}</button>
        <button type="button" className={BUTTON} disabled={reading || !validation.ok} onClick={() => { try { downloadWorkflow(graph); setError(""); setNotice(t("흐름 설계 JSON을 내보냈어요. 미디어 파일 내보내기와는 별개입니다.", "Exported the workflow definition as JSON. This does not export media files.")); } catch (cause) { report(cause); } }}>{t("흐름 JSON 내보내기", "Export workflow JSON")}</button></div>
      <label htmlFor={id + "-import"} className="block text-sm">{t("흐름 JSON 가져오기 · 512KiB 이하", "Import workflow JSON · up to 512 KiB")}<input id={id + "-import"} className={FIELD + " mt-1"} type="file" accept=".json,application/json" disabled={busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void importFile(file); }} /></label>
      <p className="text-xs leading-5 text-fg-2">{t("설계만 저장하며 API 키와 미디어 파일은 포함하지 않아요. 저장은 이 기기에만 적용됩니다. 다시 불러오거나 가져오면 현재 초안이 바뀝니다.", "Only the definition is saved, without API keys or media files. Storage stays on this device. Reloading or importing replaces the current draft.")}</p>
      <p className="text-sm font-medium">{dirty ? t("저장하지 않은 변경이 있어요.", "There are unsaved changes.") : t("현재 흐름을 저장했어요.", "The current workflow is saved.")}</p>
    </div>
    <div className="grid min-w-0 gap-2 sm:grid-cols-[1fr_auto]"><label htmlFor={id + "-new-kind"} className="min-w-0 text-sm">{t("추가할 단계", "Step to add")}<select id={id + "-new-kind"} className={FIELD + " mt-1"} value={newKind} disabled={reading} onChange={(event) => { const kind = MOTION_WORKFLOW_NODE_KINDS.find((entry) => entry === event.target.value); if (kind) setNewKind(kind); }}>{MOTION_WORKFLOW_NODE_KINDS.map((kind) => <option key={kind} value={kind}>{t(KINDS[kind][0], KINDS[kind][1])}</option>)}</select></label>
      <button type="button" className={BUTTON + " self-end"} disabled={reading || graph.nodes.length >= MOTION_WORKFLOW_LIMITS.nodes} onClick={() => { const node = createMotionWorkflowNode(newKind); change({ ...graph, nodes: [...graph.nodes, node] }, [node.id]); setSelectedId(node.id); }}>{t("단계 추가", "Add step")}</button></div>
    <ol aria-label={t("흐름 단계", "Workflow steps")} className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">{order.map((nodeId, index) => {
      const node = graph.nodes.find((entry) => entry.id === nodeId);
      if (!node) return null;
      const incoming = graph.edges.filter((edge) => edge.to === nodeId);
      return <li key={nodeId} className={"min-w-0 rounded-2xl border bg-card p-3 " + (selected?.id === nodeId ? "border-accent" : "border-line")}>
        <button type="button" className={BUTTON + " w-full flex-col gap-1 text-left"} aria-pressed={selected?.id === nodeId} disabled={reading} onClick={() => setSelectedId(nodeId)}><span className="w-full text-xs text-fg-2">{index + 1} · {t(KINDS[node.kind][0], KINDS[node.kind][1])}</span><span className="w-full break-words">{node.label || t("이름 없는 단계", "Untitled step")}</span></button>
        <p className="mt-2 text-xs text-fg-2">{reviewIds.includes(nodeId) ? t("변경됨 · 검토 필요", "Changed · review needed") : plan?.steps.some((step) => step.node.id === nodeId) ? t("선택한 계획에 포함", "Included in the selected plan") : t("설계 단계", "Definition step")}</p>
        {incoming.length > 0 ? <ul className="mt-2 space-y-1 text-xs leading-5 text-fg-2">{incoming.map((edge) => <li key={edge.id} className="break-words"><span aria-hidden="true">↳ </span>{t(PORTS[edge.input][0], PORTS[edge.input][1])}: {graph.nodes.find((entry) => entry.id === edge.from)?.label ?? edge.from}</li>)}</ul> : <p className="mt-2 text-xs leading-5 text-fg-2">{motionWorkflowInputPorts(node).length ? t("아직 연결된 입력이 없어요.", "No inputs connected yet.") : t("흐름의 시작 원본이에요.", "A source for this workflow.")}</p>}
      </li>;
    })}</ol>
    {selected && <WorkflowNodeEditor node={selected} disabled={reading} canRemove={graph.nodes.length > 1} onChange={(node) => change({ ...graph, nodes: graph.nodes.map((entry) => entry.id === node.id ? node : entry) }, [node.id])} onRemove={() => {
      change({ ...graph, nodes: graph.nodes.filter((node) => node.id !== selected.id), edges: graph.edges.filter((edge) => edge.from !== selected.id && edge.to !== selected.id) }, [selected.id]);
    }} />}
    <WorkflowConnections graph={graph} disabled={reading} onChange={change} onError={report} />
    {!validation.ok && <div role="alert" className="rounded-2xl border border-line bg-card p-3 text-sm"><p className="font-semibold">{t("흐름을 저장하거나 계획하기 전에 확인해 주세요.", "Check these items before saving or planning.")}</p><ul className="mt-2 list-inside list-disc space-y-1">{validation.issues.map((issue, index) => <li key={index}>{issue.nodeId ? (graph.nodes.find((node) => node.id === issue.nodeId)?.label ?? issue.nodeId) + ": " : ""}{t(issue.message, "Check this step and its connections.")}</li>)}</ul></div>}
    <div className="space-y-3 rounded-2xl border border-line p-3"><div className="grid min-w-0 gap-2 sm:grid-cols-[1fr_auto]"><label htmlFor={id + "-target"} className="min-w-0 text-sm">{t("계획할 마지막 단계", "Last step to plan")}<select id={id + "-target"} className={FIELD + " mt-1"} value={target?.id ?? ""} disabled={reading} onChange={(event) => { setTargetId(event.target.value); setPlan(null); }}>{graph.nodes.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}</select></label><button type="button" className={BUTTON + " self-end"} disabled={reading || !validation.ok || !target} onClick={preview}>{t("선택 경로 계획", "Plan selected path")}</button></div>
      {plan && <><h3 className="text-sm font-semibold">{t("선택 경로의 작업 순서", "Selected sequence")}</h3><ol aria-label={t("계획한 작업 순서", "Planned sequence")} className="space-y-2">{plan.steps.map((step, index) => <li key={step.node.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-card p-3"><span className="min-w-0 break-words text-sm">{index + 1}. {step.node.label} · {t(KINDS[step.node.kind][0], KINDS[step.node.kind][1])}</span>
        {(step.node.kind === "generate" || step.node.kind === "edit") && <button type="button" className={BUTTON} aria-label={step.node.label + " · " + t("워크벤치에 준비", "Prepare in workbench")} disabled={reading || !canPrepareMotionWorkflowNode(step.node)} onClick={() => prepare(step.node.id)}>{canPrepareMotionWorkflowNode(step.node) ? t("워크벤치에 준비", "Prepare in workbench") : t("준비 미지원 · 설계만 보관", "Preparation unavailable · definition only")}</button>}
        {step.node.kind === "export" && <span className="text-xs text-fg-2">{t("계획한 내보내기 형식", "Planned export format")} · {step.node.format.toUpperCase()}</span>}
      </li>)}</ol></>}
      <p className="text-xs leading-5 text-fg-2">{t("준비는 방식과 지시만 옮깁니다. 원본 자산 ID는 연결 메모이며, 실제 파일과 생성 결과는 워크벤치에서 직접 선택하세요.", "Preparation copies only the operation and prompt. Asset IDs are references; choose actual files and generation results in the workbench.")}</p>
    </div>
    <MotionWorkflowExecutionPanel graph={graph} dirty={dirty} busy={busy} captureStored={captureStored}
      plan={plan} selected={selected} onPrepare={onPrepare} onGenerated={onGenerated} onSourceSelected={(nodeId, assetId) => {
      change({ ...graph, nodes: graph.nodes.map((node) => node.id === nodeId && node.kind === "video" ? { ...node, assetId } : node) }, [nodeId]);
    }} />
    {(error || storageError) && <p role="alert" className="break-words rounded-xl border border-line bg-card p-3 text-sm">{error || storageError}</p>}
    <p role="status" aria-live="polite" className="min-h-6 text-sm leading-6 text-fg-2">{pending === "load" ? t("저장한 흐름을 읽고 검증하고 있어요.", "Reading and validating the saved workflow.")
      : pending === "save" ? t("현재 흐름의 저장 결과를 확인하고 있어요.", "Saving the workflow and verifying the result.")
      : pending === "import" ? t("흐름 파일을 읽고 검증하고 있어요.", "Reading and validating the workflow file.") : notice}</p>
  </section>;
}

function WorkflowNodeEditor({ node, disabled, canRemove, onChange, onRemove }: {
  readonly node: MotionWorkflowNode; readonly disabled: boolean; readonly canRemove: boolean;
  readonly onChange: (node: MotionWorkflowNode) => void; readonly onRemove: () => void;
}) {
  const t = useBilingual("studio.motion.workflow.node"); const id = useId();
  const operationNode = node.kind === "generate" || node.kind === "edit" ? node : null;
  const available = operationNode ? MOTION_OPERATIONS.filter((entry) => entry.result === operationNode.media) : [];
  return <fieldset className="min-w-0 space-y-3 rounded-2xl border border-line p-3" disabled={disabled}><legend className="px-2 text-sm font-semibold">{t("선택한 단계 편집", "Edit selected step")}</legend>
    <label htmlFor={id + "-label"} className="block text-sm">{t("단계 이름", "Step name")}<input id={id + "-label"} className={FIELD + " mt-1"} value={node.label} maxLength={120} onChange={(event) => onChange({ ...node, label: event.target.value })} /></label>
    {node.kind === "prompt" && <label htmlFor={id + "-prompt"} className="block text-sm">{t("장면과 움직임 지시", "Scene and motion instructions")}<textarea id={id + "-prompt"} className={FIELD + " mt-1 min-h-28"} value={node.text} maxLength={5000} onChange={(event) => onChange({ ...node, text: event.target.value })} /></label>}
    {(node.kind === "image" || node.kind === "video" || node.kind === "audio") && <div className="text-sm"><label htmlFor={id + "-asset"} className="block">{t("원본 자산 ID", "Source asset ID")}<input id={id + "-asset"} aria-describedby={id + "-asset-help"} className={FIELD + " mt-1"} value={node.assetId} maxLength={240} placeholder="asset:scene-source" onChange={(event) => onChange({ ...node, assetId: event.target.value })} /></label><p id={id + "-asset-help"} className="mt-1 text-xs leading-5 text-fg-2">{t("파일 주소 대신 보관한 원본의 식별자를 적어 주세요. 이 입력은 파일을 업로드하지 않습니다.", "Use the saved source identifier, not a file URL. This field does not upload a file.")}</p></div>}
    {(node.kind === "generate" || node.kind === "edit" || node.kind === "export") && <label htmlFor={id + "-media"} className="block text-sm">{t("결과 미디어", "Output media")}<select id={id + "-media"} className={FIELD + " mt-1"} value={node.media} onChange={(event) => {
      const media = MEDIA.find(([value]) => value === event.target.value)?.[0];
      if (!media) return;
      if (node.kind === "export") onChange({ ...node, media, format: media === "image" ? "png" : media === "audio" ? "wav" : "mp4" });
      else onChange({ ...node, media });
    }}>{MEDIA.map(([value, ko, en]) => <option key={value} value={value}>{t(ko, en)}</option>)}</select></label>}
    {operationNode && <><label htmlFor={id + "-operation"} className="block text-sm">{t("단계의 제작 방식", "Step operation")}<select id={id + "-operation"} className={FIELD + " mt-1"} value={operationNode.operation} onChange={(event) => onChange({ ...operationNode, operation: event.target.value })}>
      {!available.some((entry) => entry.id === operationNode.operation) && <option value={operationNode.operation}>{operationNode.operation} · {t("준비 미지원", "Preparation unavailable")}</option>}
      {available.map((entry) => <option key={entry.id} value={entry.id}>{t(entry.ko, entry.en)}</option>)}
    </select></label>{!canPrepareMotionWorkflowNode(operationNode) && <p className="text-xs leading-5 text-fg-2">{t("이 방식과 미디어의 조합은 흐름 설계만 보관할 수 있어요. 워크벤치에 준비하려면 지원되는 조합을 선택해 주세요.", "This operation and media combination can only be saved as a definition. Choose a supported combination to prepare it in the workbench.")}</p>}</>}
    {node.kind === "export" && <div className="text-sm"><label htmlFor={id + "-format"} className="block">{t("계획한 내보내기 형식", "Planned export format")}<select id={id + "-format"} aria-describedby={id + "-format-help"} className={FIELD + " mt-1"} value={node.format} onChange={(event) => { const format = MOTION_WORKFLOW_EXPORT_FORMATS[node.media].find((value) => value === event.target.value); if (format) onChange({ ...node, format }); }}>{MOTION_WORKFLOW_EXPORT_FORMATS[node.media].map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}</select></label><p id={id + "-format-help"} className="mt-1 text-xs leading-5 text-fg-2">{t("흐름에는 형식만 기록해요. 파일 변환과 내보내기를 자동 실행하지 않습니다.", "The workflow records the format only. It does not automatically convert or export files.")}</p></div>}
    <button type="button" className={BUTTON} disabled={!canRemove} onClick={onRemove}>{t("선택한 단계와 연결 제거", "Remove selected step and connections")}</button>
  </fieldset>;
}

function WorkflowConnections({ graph, disabled, onChange, onError }: {
  readonly graph: MotionWorkflowDocument; readonly disabled: boolean;
  readonly onChange: (graph: MotionWorkflowDocument, changed: readonly string[]) => void;
  readonly onError: (cause: unknown) => void;
}) {
  const t = useBilingual("studio.motion.workflow.connections"); const id = useId();
  const [fromId, setFromId] = useState(""); const [toId, setToId] = useState(""); const [input, setInput] = useState("");
  const sources = graph.nodes.filter((node) => motionWorkflowOutputType(node) !== null);
  const targets = graph.nodes.filter((node) => motionWorkflowInputPorts(node).length > 0);
  const from = sources.find((node) => node.id === fromId) ?? sources[0];
  const to = targets.find((node) => node.id === toId) ?? targets[0];
  const ports = to ? motionWorkflowInputPorts(to) : [];
  const port = ports.find((entry) => entry.name === input) ?? ports[0];
  const add = () => {
    if (!from || !to || !port) return;
    try {
      const next = parseMotionWorkflow({ ...graph, edges: [...graph.edges, { id: "edge-" + crypto.randomUUID(), from: from.id, to: to.id, input: port.name }] });
      onChange(next, [to.id]);
    } catch (cause) {
      onError(cause instanceof MotionWorkflowValidationError ? cause : new Error("연결할 단계를 확인해 주세요."));
    }
  };
  return <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-2xl border border-line p-3"><legend className="px-2 text-sm font-semibold">{t("단계 연결", "Connect steps")}</legend>
    <div className="grid min-w-0 gap-3 lg:grid-cols-3"><label htmlFor={id + "-from"} className="min-w-0 text-sm">{t("보낼 단계", "From step")}<select id={id + "-from"} className={FIELD + " mt-1"} value={from?.id ?? ""} onChange={(event) => setFromId(event.target.value)}>{sources.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}</select></label>
      <label htmlFor={id + "-to"} className="min-w-0 text-sm">{t("받을 단계", "To step")}<select id={id + "-to"} className={FIELD + " mt-1"} value={to?.id ?? ""} onChange={(event) => setToId(event.target.value)}>{targets.map((node) => <option key={node.id} value={node.id}>{node.label || node.id}</option>)}</select></label>
      <label htmlFor={id + "-input"} className="min-w-0 text-sm">{t("받을 입력", "Input port")}<select id={id + "-input"} className={FIELD + " mt-1"} value={port?.name ?? ""} onChange={(event) => setInput(event.target.value)}>{ports.map((entry) => <option key={entry.name} value={entry.name}>{t(PORTS[entry.name][0], PORTS[entry.name][1])} · {entry.minimum > 0 ? t("필수", "Required") : t("선택", "Optional")}</option>)}</select></label></div>
    <button type="button" className={BUTTON} disabled={!from || !to || !port || graph.edges.length >= MOTION_WORKFLOW_LIMITS.edges} onClick={add}>{t("연결 추가", "Add connection")}</button>
    {graph.edges.length ? <ul aria-label={t("흐름 연결 목록", "Workflow connections")} className="space-y-2">{graph.edges.map((edge) => {
      const source = graph.nodes.find((node) => node.id === edge.from)?.label ?? edge.from;
      const target = graph.nodes.find((node) => node.id === edge.to)?.label ?? edge.to;
      return <li key={edge.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-card p-2"><span className="min-w-0 break-words text-sm">{source}<span aria-hidden="true"> → </span><span className="sr-only">{t("에서", " to ")}</span>{target} · {t(PORTS[edge.input][0], PORTS[edge.input][1])}</span><button type="button" className={BUTTON} aria-label={t("연결 제거", "Remove connection") + ": " + source + " → " + target + " · " + t(PORTS[edge.input][0], PORTS[edge.input][1])} onClick={() => onChange({ ...graph, edges: graph.edges.filter((entry) => entry.id !== edge.id) }, [edge.to])}>{t("연결 제거", "Remove connection")}</button></li>;
    })}</ul> : <p className="text-sm text-fg-2">{t("아직 연결이 없어요. 보낼 단계와 받을 입력을 선택해 주세요.", "No connections yet. Select a source step and input port.")}</p>}
  </fieldset>;
}
