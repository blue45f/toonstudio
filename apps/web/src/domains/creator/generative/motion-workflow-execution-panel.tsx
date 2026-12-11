import { useEffect, useId, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import { MotionWorkflowChain } from "./motion-workflow-chain-panel";
import { MotionJobRow } from "./motion-production-job-row";
import { downloadMotionOriginal } from "./motion-production-original";
import { useOptionalMotionProductionRuntime, type MotionProductionRuntime } from "./motion-production-context";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";
import { motionWorkflowExportSource, motionWorkflowJobForNode, motionWorkflowPathFingerprint, motionWorkflowSourceAssetId,
  prepareMotionWorkflowExecution, supportsMotionWorkflowExecution, type MotionWorkflowExecutionState } from "./motion-workflow-execution";
import { MotionWorkflowExport } from "./motion-workflow-export";
import { createMotionWorkflowSubmission, verifyMotionWorkflowPreparation } from "./motion-workflow-submission";
import type { MotionWorkflowDocument, MotionWorkflowExecutionPlan, MotionWorkflowNode } from "./motion-workflow";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
interface Props {
  readonly graph: MotionWorkflowDocument; readonly dirty: boolean;
  readonly busy: boolean;
  readonly captureStored: () => () => Promise<MotionWorkflowDocument | null>;
  readonly plan: MotionWorkflowExecutionPlan | null; readonly selected?: MotionWorkflowNode;
  readonly onPrepare: (request: MotionWorkflowRequest) => void;
  readonly onGenerated?: (original: IncomingGeneratedVideo) => void;
  readonly onSourceSelected: (nodeId: string, assetId: string) => void;
}
export function MotionWorkflowExecutionPanel(props: Props) {
  const runtime = useOptionalMotionProductionRuntime();
  return runtime ? <ExecutionSession key={JSON.stringify([runtime.scope, runtime.connectionRevision])} {...props} runtime={runtime} /> : null;
}
function ExecutionSession({ graph, dirty, busy: saving, captureStored, plan, selected, onPrepare, onGenerated, onSourceSelected, runtime }: Props & { readonly runtime: MotionProductionRuntime }) {
  const t = useBilingual("studio.motion.workflow.execution"); const id = useId();
  const draft = useRef({ graph, dirty, saving }); draft.current = { graph, dirty, saving };
  const mounted = useRef(true); const inFlight = useRef(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && runtime.current();
  const blocked = busy || saving || runtime.state.busy;
  const state: MotionWorkflowExecutionState | null = runtime.scope && runtime.referencesReady
    ? { scope: runtime.scope, jobs: runtime.state.jobs, references: runtime.references } : null;
  const report = (cause: unknown) => { if (current()) setError(cause instanceof Error
    ? t(cause.message, "Check the saved workflow, source originals and current account, then prepare this step again.")
    : t("실행 연결을 확인하지 못했어요. 기존 작업 기록을 다시 읽어 주세요.", "Could not verify the execution link. Reload the job records.")); };
  const runLocal = async (run: () => Promise<void>) => {
    if (inFlight.current || blocked || !current()) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try { await run(); } catch (cause) { report(cause); }
    finally { inFlight.current = false; if (current()) setBusy(false); }
  };
  const prepare = (nodeId: string) => runLocal(async () => {
    if (!runtime.scope || !runtime.manager || draft.current.dirty) throw new Error("현재 흐름을 저장한 뒤 실행할 단계를 준비해 주세요.");
    const stored = captureStored();
    const latest = await runtime.readWorkflowState();
    if (!current()) return;
    const preparation = prepareMotionWorkflowExecution(draft.current.graph, nodeId, latest);
    const boundary = { scope: runtime.scope, preparation, current, draft: () => draft.current,
      stored,
      readState: runtime.readWorkflowState, original: runtime.manager.original, bind: runtime.bindWorkflowReference };
    await verifyMotionWorkflowPreparation(boundary);
    if (!current() || runtime.manager.getSnapshot().busy) return;
    onPrepare({ id: "execute-" + crypto.randomUUID(), operation: preparation.operation, prompt: preparation.prompt,
      execution: { label: draft.current.graph.nodes.find((node) => node.id === nodeId)?.label ?? nodeId,
        fields: preparation.fields, lockedFields: preparation.lockedFields, beforeSubmit: createMotionWorkflowSubmission(boundary) } });
    setNotice(t("원본과 실행 연결을 확인했어요. 워크벤치에서 설정·비용을 확인하고 이 단계만 실행하세요.", "Sources and the execution link are verified. Review settings and cost in the workbench, then run this step."));
  });
  const selectStoredSource = (jobId: string) => runLocal(async () => {
    if (!runtime.manager || selected?.kind !== "video") return;
    const captured = draft.current.graph; const nodeId = selected.id;
    const latest = await runtime.readWorkflowState();
    const job = latest.jobs.find((entry) => entry.id === jobId && entry.scope === runtime.scope && entry.kind === "video" && entry.state === "completed");
    if (!job) throw new Error("같은 제작 계정에 보관한 영상 원본을 선택해 주세요.");
    const original = await runtime.manager.original(job.id);
    if (!current() || draft.current.saving || draft.current.graph !== captured) return;
    if (!original) throw new Error("선택한 원본을 확인하지 못했어요.");
    onSourceSelected(nodeId, motionWorkflowSourceAssetId(job.id));
    setNotice(job.recovered ? t("복구한 원본을 직접 선택했어요. 원래 생성 입력과의 일치는 미확인입니다. 흐름을 저장해 주세요.", "You selected a recovered original. Its original generation inputs are unverified. Save the workflow.")
      : t("검증한 원본을 영상 단계에 연결했어요. 흐름을 저장해 주세요.", "Linked the verified original to the video step. Save the workflow."));
  });
  const original = (nodeId: string, jobId: string, save: boolean, exporting = false) => runLocal(async () => {
    if (!runtime.manager) return;
    const captured = draft.current.graph; const path = motionWorkflowPathFingerprint(captured, nodeId);
    const latest = await runtime.readWorkflowState();
    const job = exporting ? motionWorkflowExportSource(captured, nodeId, latest).job : motionWorkflowJobForNode(captured, nodeId, latest);
    if (!current() || latest.scope !== runtime.scope || job?.id !== jobId) throw new Error("현재 흐름의 원본이 바뀌었어요. 실행 기록을 다시 확인해 주세요.");
    const value = await runtime.manager.original(job.id);
    if (!current() || motionWorkflowPathFingerprint(draft.current.graph, nodeId) !== path) return;
    const after = await runtime.readWorkflowState();
    const stillLinked = exporting ? motionWorkflowExportSource(draft.current.graph, nodeId, after).job : motionWorkflowJobForNode(draft.current.graph, nodeId, after);
    if (!current() || after.scope !== runtime.scope || !value || value.id !== jobId || stillLinked?.id !== jobId
      || stillLinked.artifact?.hash !== job.artifact?.hash || motionWorkflowPathFingerprint(draft.current.graph, nodeId) !== path) throw new Error("현재 흐름에 연결된 원본을 확인하지 못했어요.");
    if (save || !onGenerated) downloadMotionOriginal(value.blob, value.name); else onGenerated(value);
    setNotice(save ? t("보관한 원본 파일을 내보냈어요. 형식 변환은 하지 않았어요.", "Exported the stored original without format conversion.") : t("검증한 원본을 영상 편집기에 전달했어요.", "Sent the verified original to the video editor."));
  });
  const storedVideos = runtime.state.jobs.filter((job) => job.scope === runtime.scope && job.kind === "video" && job.state === "completed" && job.artifact);
  return <section aria-label={t("흐름 실행과 복구", "Workflow execution and recovery")} className="min-w-0 space-y-3 rounded-2xl border border-line p-3">
    <h3 className="text-sm font-semibold">{t("단계 실행 기록", "Step execution records")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("글로 영상을 만들고 저장한 영상에 연장·화면 확장·선명화·화풍 변경·효과음을 적용할 수 있어요. 생성과 편집은 단계마다 비용을 확인한 뒤 실행합니다. 다시 열어도 기존 작업을 재접수하지 않아요.", "Generate video from text, then extend, expand, upscale, restyle or add sound effects to saved videos. Review the cost of each generation or edit. Reopening never resubmits existing jobs.")}</p>
    {!runtime.scope ? <p role="status" className="text-sm">{t("바로 제작 탭에서 본인의 생성 계정을 연결하면 저장한 실행 기록을 읽을 수 있어요.", "Connect your generation account in Create now to read saved execution records.")}</p>
      : <button type="button" className={BUTTON} disabled={blocked} onClick={() => void runtime.refresh()}>{t("실행 기록 다시 읽기", "Reload execution records")}</button>}
    {runtime.referencesError && <p role="alert" className="text-sm">{t(runtime.referencesError, "Could not read execution links. Existing records are preserved. Reload to try again.")}</p>}
    {runtime.state.error && <p role="alert" className="text-sm">{t(runtime.state.error, "The job could not be confirmed. Keep the existing records and recover by task ID.")}</p>}
    {runtime.scope && !runtime.referencesReady && !runtime.referencesError && <p role="status" className="text-sm">{t("실행 연결을 읽고 있어요.", "Reading execution links.")}</p>}
    {selected?.kind === "video" && <label htmlFor={id + "-source"} className="block text-sm">{t("이 영상 단계에 보관 원본 선택", "Choose a stored original for this video step")}<select id={id + "-source"} className={FIELD + " mt-1"} disabled={blocked || !runtime.scope || !storedVideos.length} value={storedVideos.some((job) => motionWorkflowSourceAssetId(job.id) === selected.assetId) ? selected.assetId.slice(11) : ""} onChange={(event) => { if (event.target.value) void selectStoredSource(event.target.value); }}><option value="">{t("검증한 영상 원본 선택", "Select a verified video original")}</option>{storedVideos.map((job) => <option key={job.id} value={job.id}>{job.providerId} · {job.operation}{job.recovered ? " · " + t("수동 복구 원본", "Recovered original") : ""}</option>)}</select></label>}
    {dirty && <p className="text-sm text-fg-2">{t("실행 연결을 준비하려면 현재 흐름을 먼저 저장해 주세요.", "Save the workflow before preparing a linked execution.")}</p>}
    {plan && !dirty && !saving && runtime.scope && runtime.manager && plan.targetNodeIds[0]
      && plan.submissionNodeIds.length >= 2 && plan.submissionNodeIds.length <= 4 && (
      <MotionWorkflowChain key={plan.targetNodeIds[0]} graph={graph} target={plan.targetNodeIds[0]}
        scope={runtime.scope} manager={runtime.manager} runtime={runtime} captureStored={captureStored}
        disabled={blocked || !state || !runtime.state.ready} runLocal={runLocal} />
    )}
    {plan && <div className="space-y-3">{plan.steps.filter((step) => step.node.kind === "generate" || step.node.kind === "edit" || step.node.kind === "export").map((step) => {
      const job = state ? motionWorkflowJobForNode(graph, step.node.id, state) : null;
      let exportSource: ReturnType<typeof motionWorkflowExportSource> | null = null;
      if (state && step.node.kind === "export") { try { exportSource = motionWorkflowExportSource(graph, step.node.id, state); } catch { exportSource = null; } }
      return <div key={step.node.id} className="min-w-0 space-y-2 rounded-xl bg-card p-3"><h4 className="text-sm font-semibold">{step.node.label}</h4>
        {supportsMotionWorkflowExecution(step.node) && <button type="button" className={BUTTON} aria-label={step.node.label + " · " + t("저장한 흐름으로 실행 준비", "Prepare linked execution")} disabled={blocked || dirty || !state || !runtime.state.ready} onClick={() => void prepare(step.node.id)}>{t("저장한 흐름으로 실행 준비", "Prepare linked execution")}</button>}
        {(step.node.kind === "generate" || step.node.kind === "edit") && !supportsMotionWorkflowExecution(step.node) && <p className="text-sm text-fg-2">{t("이 조합은 원본 자동 연결을 지원하지 않아요. 위의 워크벤치 준비에서 입력을 직접 확인해 주세요.", "Automatic source binding is unavailable for this combination. Prepare it manually in the workbench above.")}</p>}
        {job && runtime.manager && <ul><MotionJobRow job={job} manager={runtime.manager} busy={blocked} allowEditor={Boolean(onGenerated)} handleOriginal={(save) => { void original(step.node.id, job.id, save); }} /></ul>}
        {job?.recovered && <p className="text-sm text-fg-2">{t("수동 ID 복구는 생성 입력 일치의 증거가 아니에요. 다음 단계에 사용하려면 보관 영상 원본 단계에서 직접 선택하세요.", "Manual ID recovery does not verify generation inputs. Select this stored original in a video source step before using it downstream.")}</p>}
        {!job && step.node.kind !== "export" && <p className="text-xs text-fg-2">{t("현재 경로와 원본에 일치하는 실행 기록이 없어요. 이전 작업은 바로 제작 탭에 보존돼 있어요.", "No execution matches the current path and sources. Previous jobs remain in Create now.")}</p>}
        {step.node.kind === "export" && (exportSource ? <><p className="text-sm text-fg-2">{exportSource.formatMatches ? t("보관한 원본 형식이 계획과 일치해요.", "The original format matches the plan.") : t("계획한 형식이 보관 원본과 달라요. 변환하려면 흐름을 저장하고 출력 설정을 확인해 주세요.", "The planned format differs from the stored original. Save the workflow and review output settings to convert.")}</p>
          {!exportSource.formatMatches && <MotionWorkflowExport key={JSON.stringify([graph.id, exportSource.job.id, exportSource.job.artifact?.hash, exportSource.requestedFormat])}
            source={exportSource} nodeId={step.node.id} runtime={runtime} draft={() => draft.current} captureStored={captureStored}
            blocked={blocked || dirty} runLocal={runLocal} onNotice={setNotice} />}
          <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={blocked} onClick={() => { if (exportSource) void original(step.node.id, exportSource.job.id, true, true); }}>{t("검증 원본 내려받기", "Download verified original")}</button>{onGenerated && <button type="button" className={BUTTON} disabled={blocked} onClick={() => { if (exportSource) void original(step.node.id, exportSource.job.id, false, true); }}>{t("영상 편집기로 전달", "Send to video editor")}</button>}</div></> : <p className="text-sm text-fg-2">{t("앞 단계의 원본 저장을 끝내면 실제 파일을 내보낼 수 있어요.", "Finish storing the upstream original before exporting its file.")}</p>)}
      </div>;
    })}</div>}
    {error && <p role="alert" className="break-words text-sm">{error}</p>}
    <p role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{busy ? t("저장한 입력과 원본을 처리하고 있어요.", "Processing stored inputs and originals.") : notice}</p>
  </section>;
}
