import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import { MOTION_OPERATIONS, buildMotionPayload, initialMotionFields, motionOperation, motionScope, motionResourceIdSchema, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { motionFileData, readMotionCatalog, submitMotionRequest, uploadMotionInput, type MotionCatalog, type MotionCatalogItem } from "./motion-production-client";
import { createMotionProductionManager, withMotionSubmissionLock, type MotionProductionManager, type MotionProductionSnapshot } from "./motion-production-manager";
import { MotionDirectorAssistantCard } from "./MotionDirectorAssistantCard";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const EMPTY: MotionProductionSnapshot = { ready: false, busy: false, jobs: [], error: "" };
const noSubscribe = () => () => undefined;
const getEmpty = () => EMPTY;
const STATES = {
  "submission-unknown": ["접수 확인 필요", "Submission uncertain"], rejected: ["접수 거절", "Request rejected"],
  queued: ["대기 중", "Queued"], running: ["생성 중", "Generating"], ready: ["공급자 생성 완료 · 원본 받기 필요", "Provider finished · retrieve original"],
  completed: ["원본 저장 완료", "Original saved"], failed: ["생성 실패", "Generation failed"], blocked: ["공급자에서 제한됨", "Restricted by provider"],
} as const;
const UPLOAD_FIELDS = new Set(["img_id", "first_frame_img", "last_frame_img", "video_media_id", "audio_media_id", "img_ids", "image_references"]);
interface Props {
  readonly ownerId: string; readonly projectId: string; readonly image: string | null;
  readonly onGenerated: (value: IncomingGeneratedVideo) => void;
  readonly workflowRequest?: { readonly id: string; readonly operation: string; readonly prompt: string };
}
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
  anchor.href = url; anchor.download = name; document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}
/** 계정·작품 전환은 키와 입력 상태도 함께 분리한다. */
export function MotionProductionPanel(props: Props) {
  return <MotionProductionSession key={JSON.stringify([props.ownerId, props.projectId])} {...props} />;
}
function MotionProductionSession({ ownerId, projectId, image, onGenerated, workflowRequest }: Props) {
  const t = useBilingual("studio.motion.production"); const id = useId();
  const [keyDraft, setKeyDraft] = useState(""); const [apiKey, setApiKey] = useState("");
  const [operation, setOperation] = useState<MotionOperation>("text-to-video");
  const [fields, setFields] = useState<Record<string, string>>(() => initialMotionFields("text-to-video"));
  const [confirmed, setConfirmed] = useState(false); const [localError, setLocalError] = useState("");
  const [notice, setNotice] = useState(""); const [localBusy, setLocalBusy] = useState(false);
  const [utilityResult, setUtilityResult] = useState(""); const [uploadTarget, setUploadTarget] = useState("");
  const [catalog, setCatalog] = useState<"templates" | "speakers" | "restyles" | "balance">("templates");
  const [catalogResult, setCatalogResult] = useState<MotionCatalog | null>(null);
  const scope = useMemo(() => { try { return apiKey ? motionScope(ownerId, projectId, apiKey) : null; } catch { return null; } }, [ownerId, projectId, apiKey]);
  const activeScope = useRef(scope); activeScope.current = scope;
  const mounted = useRef(true); const localQuery = useRef<AbortController | null>(null);
  const localInFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; localQuery.current?.abort(); }; }, []);
  const manager = useMemo(() => scope ? createMotionProductionManager({ ownerId, scope, apiKey, isCurrent: () => mounted.current && activeScope.current === scope }) : null, [ownerId, scope, apiKey]);
  const state = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? getEmpty, getEmpty);
  const busy = state.busy || localBusy;
  useEffect(() => { void manager?.initialize(); return () => manager?.dispose(); }, [manager]);
  const consumedWorkflow = useRef<string | null>(null);
  useEffect(() => {
    if (!workflowRequest || busy || consumedWorkflow.current === workflowRequest.id) return;
    consumedWorkflow.current = workflowRequest.id;
    const selected = MOTION_OPERATIONS.find((item) => item.id === workflowRequest.operation && item.result !== "data");
    if (!selected) { setLocalError(t("이 흐름의 제작 방식을 아직 지원하지 않아요.", "This workflow operation is not supported.")); return; }
    const defaults = initialMotionFields(selected.id);
    const promptField = ["prompt", "restyle_prompt", "sound_effect_content", "lip_sync_tts_content"].map((name) => selected.fields.find((field) => field.name === name)).find((field) => field !== undefined);
    if (promptField) defaults[promptField.name] = workflowRequest.prompt.slice(0, promptField.maxLength ?? 5000);
    setOperation(selected.id); setFields(defaults); setConfirmed(false); setUploadTarget(""); setUtilityResult("");
    setNotice(t("선택한 흐름의 입력을 준비했어요. 원본과 비용을 확인한 뒤 실행하세요.", "Workflow inputs are ready. Review the sources and cost before running."));
  }, [workflowRequest, busy, t]);
  const activeOperation = useRef(operation); activeOperation.current = operation;
  const definition = motionOperation(operation);
  const targets = definition.fields.filter((field) => UPLOAD_FIELDS.has(field.name));
  const chosenTarget = targets.some((field) => field.name === uploadTarget) ? uploadTarget : targets[0]?.name ?? "";
  const uploadKind = chosenTarget === "video_media_id" ? "video" : chosenTarget === "audio_media_id" ? "audio" : "image";
  const current = (startedScope: string | null) => mounted.current && startedScope !== null && activeScope.current === startedScope && getAuthUserId() === ownerId;
  const change = (name: string, value: string) => { setFields((previous) => ({ ...previous, [name]: value })); setConfirmed(false); setLocalError(""); };
  const select = (next: MotionOperation) => { setOperation(next); setFields(initialMotionFields(next)); setConfirmed(false); setUploadTarget(""); setUtilityResult(""); setLocalError(""); };
  const resetInputs = () => { setFields(initialMotionFields(operation)); setUploadTarget(""); setUtilityResult(""); setCatalogResult(null); setNotice(""); setConfirmed(false); setLocalError(""); };
  const connect = () => {
    try { motionScope(ownerId, projectId, keyDraft); if (apiKey && apiKey !== keyDraft.trim()) resetInputs(); setApiKey(keyDraft.trim()); setKeyDraft(""); setLocalError(""); setConfirmed(false); }
    catch { setLocalError(t("로그인한 계정의 API 키를 확인해 주세요.", "Check the API key for your signed-in account.")); }
  };
  const receiveUpload = (target: string, uploadId: string) => {
    if (target === "image_references" && BigInt(uploadId) > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("참조 이미지 ID가 지원하는 숫자 범위를 넘었어요.");
    const value = target === "img_ids" ? JSON.stringify([uploadId]) : target === "image_references" ? JSON.stringify([{ img_id: Number(uploadId) }]) : uploadId;
    change(target, value); setNotice(t("업로드한 원본 ID를 입력했어요.", "The uploaded source ID is ready."));
  };
  const upload = async (file: File | null, prepared = false) => {
    if (!scope || !chosenTarget || busy || !current(scope)) return;
    const startedScope = scope; const selectedOperation = operation; const target = chosenTarget;
    const controller = new AbortController(); localQuery.current = controller; setLocalBusy(true); setLocalError("");
    try {
      const data = prepared ? image : file ? await motionFileData(file, controller.signal) : null;
      if (!data) throw new Error("원본이 없어요.");
      if (!current(startedScope)) return;
      const result = await uploadMotionInput(uploadKind, data, prepared ? (data.startsWith("data:image/jpeg") ? "source.jpg" : data.startsWith("data:image/webp") ? "source.webp" : "source.png") : file?.name ?? "source", apiKey, controller.signal);
      if (current(startedScope) && selectedOperation === activeOperation.current) receiveUpload(target, result.id);
    } catch { if (current(startedScope)) setLocalError(t("원본을 업로드하지 못했어요. 파일 형식·8MiB 한도·API 키를 확인해 주세요.", "Upload failed. Check the format, 8 MiB limit and API key.")); }
    finally { if (current(startedScope)) setLocalBusy(false); if (localQuery.current === controller) localQuery.current = null; }
  };
  const run = async () => {
    if (!scope || !manager || busy || localInFlight.current || !current(scope) || operation !== "verify-audio" && !confirmed) return;
    setLocalError(""); setNotice("");
    try {
      const payload = buildMotionPayload(operation, fields);
      if (definition.result !== "data") { await manager.start({ operation, payload, costConfirmed: confirmed }); if (current(scope)) setConfirmed(false); return; }
      const startedScope = scope; const startedOperation = operation; const controller = new AbortController(); localQuery.current = controller; localInFlight.current = true; setLocalBusy(true);
      try {
        const execute = () => {
          if (!current(startedScope) || controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
          return submitMotionRequest(operation, payload, apiKey, controller.signal, confirmed);
        };
        const response = operation === "select-mask" ? await withMotionSubmissionLock(startedScope, execute) : await execute();
        if (current(startedScope) && activeOperation.current === startedOperation) {
          if (response.kind !== "data") throw new Error("입력 확인 결과가 아니에요.");
          setUtilityResult((JSON.stringify(response.data, null, 2) ?? "").slice(0, 24_000));
        }
      } finally { localInFlight.current = false; if (current(startedScope)) { setLocalBusy(false); setConfirmed(false); } if (localQuery.current === controller) localQuery.current = null; }
    } catch { if (current(scope)) setLocalError(operation === "select-mask"
      ? t("영역 찾기 접수를 확인하지 못했어요. 비용이 발생했을 수 있으니 공급자 기록을 확인해 주세요. 같은 요청을 자동으로 다시 보내지 않습니다.", "Mask submission could not be confirmed and may have been billed. Check the provider records. The request is never automatically resubmitted.")
      : t("필수 입력과 값의 형식을 확인해 주세요. 같은 요청을 자동으로 다시 보내지 않습니다.", "Check the required inputs and format. The request is never automatically resubmitted.")); }
  };
  const loadCatalog = async (page = 1) => {
    if (!scope || busy || !current(scope)) return;
    const startedScope = scope; const controller = new AbortController(); localQuery.current = controller; setLocalBusy(true);
    try { const result = await readMotionCatalog(catalog, apiKey, controller.signal, page); if (current(startedScope)) setCatalogResult(result); }
    catch { if (current(startedScope)) setLocalError(t("목록을 읽지 못했어요. API 키와 계정 사용 상태를 확인해 주세요.", "Could not read the catalog. Check the key and account availability.")); }
    finally { if (current(startedScope)) setLocalBusy(false); if (localQuery.current === controller) localQuery.current = null; }
  };
  const chooseCatalogItem = (item: MotionCatalogItem) => {
    if (!catalogResult || busy) return;
    const next: MotionOperation = catalogResult.kind === "templates" ? (operation === "image-template" ? operation : "video-template")
      : catalogResult.kind === "speakers" ? (operation === "avatar" ? operation : "lip-sync") : "restyle";
    const values = { ...initialMotionFields(next), ...(next === operation ? fields : {}) };
    if (catalogResult.kind === "templates") {
      values.template_id = item.id;
      if (next === "video-template") {
        values.prompt = item.prompt ?? "";
        const allowed = motionOperation(next).fields.find((field) => field.name === "quality")?.choices ?? [];
        const supported = item.qualities?.find((quality) => allowed.includes(quality));
        if (supported) values.quality = supported;
        if (item.durations?.[0] !== undefined) values.duration = String(item.durations[0]);
      }
    } else if (catalogResult.kind === "speakers") { values.lip_sync_tts_speaker_id = item.id; values.audio_media_id = ""; }
    else { values.restyle_id = item.id; values.restyle_prompt = ""; }
    setOperation(next); setFields(values); setConfirmed(false); setUploadTarget(""); setUtilityResult(""); setLocalError("");
    setNotice(t("선택한 항목을 입력했어요. 원본과 나머지 설정을 확인해 주세요.", "The selected item is ready. Review the source and remaining settings."));
  };
  const handleOriginal = async (job: MotionJob, save: boolean) => {
    if (!manager || busy) return;
    const startedScope = scope; setLocalBusy(true);
    try {
      const original = await manager.original(job.id);
      if (original && current(startedScope)) {
        if (save || job.kind === "image") download(original.blob, original.name);
        else onGenerated(original);
      }
    } catch { if (current(startedScope)) setLocalError(t("저장 원본을 읽지 못했어요. 작업 기록을 다시 확인해 주세요.", "Could not read the saved original. Check the job record.")); }
    finally { if (current(startedScope)) setLocalBusy(false); }
  };
  return <section data-testid="motion-production-panel" className="min-w-0 space-y-5 rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6" aria-label={t("영상 제작 워크벤치", "Motion production workbench")}>
    <header><h2 className="text-xl font-bold">{t("영상 제작 워크벤치", "Motion production workbench")}</h2><p className="mt-2 text-sm leading-6 text-fg-2">{t("장면을 만들고, 움직임과 소리를 다듬어 편집으로 이어갑니다.", "Create a scene, refine motion and sound, then continue in the editor.")}</p></header>
    <details className="rounded-2xl border border-line bg-card p-3" open={!apiKey}>
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t("내 생성 계정 연결", "Connect my generation account")}</summary>
      <p className="text-sm leading-6 text-fg-2">{t("PixVerse API 키를 이 화면이 열린 동안만 사용합니다. 웹 구독과 API 잔액은 다를 수 있어요.", "Your PixVerse API key is held only while this screen remains open. Web subscriptions and API balances may differ.")}</p>
      {ownerId === "local" && <p role="status" className="mt-2 text-sm">{t("생성을 시작하려면 툰스튜디오에 로그인해 주세요.", "Sign in to ToonStudio before generating.")}</p>}
      <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[1fr_auto_auto]"><label htmlFor={id + "-key"} className="min-w-0"><span className="mb-1 block text-sm">{t("API 키", "API key")}</span><input id={id + "-key"} className={FIELD} type="password" autoComplete="off" spellCheck={false} value={keyDraft} maxLength={512} disabled={busy} onChange={(event) => setKeyDraft(event.target.value)} /></label>
        <button type="button" className={BUTTON + " self-end"} disabled={busy || ownerId === "local" || !keyDraft.trim()} onClick={connect}>{t("키 사용", "Use key")}</button>
        <button type="button" className={BUTTON + " self-end"} disabled={busy || !apiKey} onClick={() => { setApiKey(""); setKeyDraft(""); resetInputs(); }}>{t("연결 해제", "Disconnect")}</button></div>
    </details>
    <div role="group" aria-label={t("제작 방식", "Production operation")} className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">{MOTION_OPERATIONS.map((item) => <button type="button" key={item.id} aria-pressed={operation === item.id} disabled={busy} onClick={() => select(item.id)} className={BUTTON + (operation === item.id ? " border-accent bg-accent/10" : "")}>{t(item.ko, item.en)}</button>)}</div>
    {definition.fields.some((f) => ["prompt", "restyle_prompt", "sound_effect_content"].includes(f.name)) ? (
      <MotionDirectorAssistantCard
        operation={operation}
        hasStartAndEndKeyframes={Boolean(fields.first_frame_img?.trim() && fields.last_frame_img?.trim())}
        busy={busy}
        onApplyCompiledPrompt={(compiled) => {
          const target = ["prompt", "restyle_prompt", "sound_effect_content"].find((name) =>
            definition.fields.some((f) => f.name === name),
          );
          if (target) change(target, compiled);
        }}
      />
    ) : null}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">{definition.fields.map((field) => <div key={field.name} className={"min-h-11 min-w-0 space-y-1 text-sm text-fg-2" + (field.type === "text" && field.name.includes("prompt") || field.type === "json" ? " sm:col-span-2" : "")}>
      <label htmlFor={id + "-" + field.name} className={field.type === "boolean" ? "inline-flex min-h-11 items-center" : "block"}>{t(field.ko, field.en)}{field.required ? " *" : ""}</label>
      {field.type === "boolean" ? <input id={id + "-" + field.name} aria-describedby={field.hint ? id + "-" + field.name + "-hint" : undefined} className="ml-3 h-5 w-5 align-middle" type="checkbox" checked={fields[field.name] === "true"} disabled={busy} onChange={(event) => change(field.name, String(event.target.checked))} />
        : field.type === "select" ? <select id={id + "-" + field.name} aria-describedby={field.hint ? id + "-" + field.name + "-hint" : undefined} className={FIELD} value={fields[field.name] ?? ""} disabled={busy} onChange={(event) => change(field.name, event.target.value)}>{field.choices?.map((choice) => <option key={choice} value={choice}>{choice}</option>)}</select>
          : field.type === "json" || field.type === "text" && /prompt|content/u.test(field.name) ? <textarea id={id + "-" + field.name} aria-describedby={field.hint ? id + "-" + field.name + "-hint" : undefined} className={FIELD + " min-h-24"} value={fields[field.name] ?? ""} maxLength={field.type === "json" ? 12_000 : field.maxLength ?? 5000} disabled={busy} onChange={(event) => change(field.name, event.target.value)} />
            : <input id={id + "-" + field.name} aria-describedby={field.hint ? id + "-" + field.name + "-hint" : undefined} className={FIELD} inputMode={field.type === "number" ? "numeric" : "text"} value={fields[field.name] ?? ""} maxLength={field.type === "number" ? 16 : 1000} disabled={busy} onChange={(event) => change(field.name, event.target.value)} />}
      {field.hint && <span id={id + "-" + field.name + "-hint"} className="block text-xs leading-5">{t(field.hint[0], field.hint[1])}</span>}
    </div>)}</div>
    {["extend", "expand", "upscale"].includes(operation) && <p className="text-sm text-fg-2">{t("두 종류의 영상 ID 중 하나만 입력하세요.", "Enter either the uploaded video ID or the generated video ID.")}</p>}
    {["lip-sync", "avatar"].includes(operation) && <p className="text-sm text-fg-2">{t("음성 ID 또는 TTS 화자와 대사 중 한 방식을 사용하세요.", "Use either an audio ID or a TTS speaker and dialogue.")}</p>}
    {targets.length > 0 && <fieldset className="min-w-0 space-y-3 rounded-2xl border border-line p-3"><legend className="px-2 text-sm font-semibold">{t("원본 연결", "Connect source")}</legend>
      <label htmlFor={id + "-upload-target"} className="block text-sm">{t("업로드할 입력", "Upload destination")}<select id={id + "-upload-target"} className={FIELD + " mt-1"} value={chosenTarget} disabled={busy} onChange={(event) => setUploadTarget(event.target.value)}>{targets.map((field) => <option key={field.name} value={field.name}>{t(field.ko, field.en)}</option>)}</select></label>
      <label htmlFor={id + "-file"} className="block text-sm">{t("원본 파일 · 8MiB 이하", "Source file · up to 8 MiB")}<input id={id + "-file"} className={FIELD + " mt-1"} type="file" accept={uploadKind === "image" ? "image/png,image/jpeg,image/webp" : uploadKind === "video" ? "video/mp4,video/webm" : "audio/mpeg,audio/wav,audio/x-wav,audio/mp4"} disabled={!apiKey || busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void upload(file); event.currentTarget.value = ""; }} /></label>
      {image && uploadKind === "image" && <button type="button" className={BUTTON} disabled={!apiKey || busy} onClick={() => void upload(null, true)}>{t("위에서 준비한 이미지 사용", "Use image prepared above")}</button>}
    </fieldset>}
    {operation !== "verify-audio" && <label className="flex min-h-11 items-center gap-3 text-sm"><input className="h-5 w-5 shrink-0" type="checkbox" checked={confirmed} disabled={!apiKey || busy} onChange={(event) => setConfirmed(event.target.checked)} />{t("선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요.", "I confirm this generation may be billed to my PixVerse API account.")}</label>}
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={!scope || !state.ready || busy || operation !== "verify-audio" && !confirmed} onClick={() => void run()}>{definition.result === "data" ? t("입력 확인 실행", "Check input") : t("이 설정으로 한 번 생성", "Generate once with these settings")}</button>
      <button type="button" className={BUTTON} disabled={!manager || busy} onClick={() => void manager?.initialize()}>{t("작업 기록 다시 읽기", "Reload job records")}</button>
      {busy && <button type="button" className={BUTTON} onClick={() => { manager?.stopWaiting(); localQuery.current?.abort(); setNotice(t("조회·전송 대기를 중단합니다. 이미 접수한 생성은 공급자에서 계속될 수 있어요.", "Stops waiting. Generation already accepted by the provider may continue.")); }}>{t("기다림 중단", "Stop waiting")}</button>}</div>
    {(state.error || localError) && <p role="alert" className="break-words rounded-xl border border-line bg-card p-3 text-sm">{localError || t(state.error, "Could not finish this action. An accepted request will not be submitted again. Check saved records and recover the provider task ID if needed.")}</p>}
    <p role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{busy ? t("요청과 원본 저장을 확인하고 있어요.", "Checking the request and original storage.") : notice || (apiKey && !state.ready ? t("저장 기록을 불러오고 있어요.", "Loading saved records.") : "")}</p>
    {utilityResult && <pre aria-label={t("입력 확인 결과", "Input check result")} className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-card p-3 text-xs">{utilityResult}</pre>}
    <details className="rounded-2xl border border-line p-3">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t("템플릿·화자·잔액 확인", "Templates, speakers and balance")}</summary>
      <div className="mt-2 flex flex-wrap gap-2">
        <label htmlFor={id + "-catalog"} className="min-w-0 flex-1"><span className="sr-only">{t("조회할 목록", "Catalog to read")}</span>
          <select id={id + "-catalog"} className={FIELD} value={catalog} disabled={busy} onChange={(event) => { const next = event.target.value; if (next === "templates" || next === "speakers" || next === "restyles" || next === "balance") { setCatalog(next); setCatalogResult(null); } }}>
            <option value="templates">{t("효과 템플릿", "Effect templates")}</option><option value="speakers">{t("TTS 화자", "TTS speakers")}</option><option value="restyles">{t("영상 화풍", "Video styles")}</option><option value="balance">{t("내 API 잔액", "My API balance")}</option>
          </select>
        </label>
        <button type="button" className={BUTTON} disabled={!apiKey || busy} onClick={() => void loadCatalog()}>{t("목록 조회", "Read catalog")}</button>
      </div>
      {catalogResult && <div className="mt-3 space-y-3">
        {catalogResult.kind === "balance" ? <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-card p-3"><dt className="text-sm text-fg-2">{t("월간 크레딧", "Monthly credits")}</dt><dd className="mt-1 text-xl font-semibold">{catalogResult.monthlyCredits ?? "—"}</dd></div>
          <div className="rounded-xl bg-card p-3"><dt className="text-sm text-fg-2">{t("추가 크레딧", "Package credits")}</dt><dd className="mt-1 text-xl font-semibold">{catalogResult.packageCredits ?? "—"}</dd></div>
        </dl> : catalogResult.items.length ? <ul className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {catalogResult.items.map((item) => <MotionCatalogCard key={item.id} item={item} busy={busy} onChoose={() => chooseCatalogItem(item)} />)}
        </ul> : <p className="text-sm text-fg-2">{t("사용할 수 있는 항목이 없어요.", "No items are available.")}</p>}
        {catalogResult.kind !== "balance" && <nav aria-label={t("목록 페이지", "Catalog pages")} className="flex flex-wrap items-center gap-2">
          <button type="button" className={BUTTON} disabled={busy || catalogResult.page <= 1} onClick={() => void loadCatalog(catalogResult.page - 1)}>{t("이전 목록", "Previous page")}</button>
          <span className="text-sm text-fg-2">{catalogResult.page}{t(" 페이지", " page")}{catalogResult.total !== undefined ? " · " + catalogResult.total + t("개 항목", " items") : ""}</span>
          <button type="button" className={BUTTON} disabled={busy || catalogResult.nextPage === undefined} onClick={() => { if (catalogResult.nextPage !== undefined) void loadCatalog(catalogResult.nextPage); }}>{t("다음 목록", "Next page")}</button>
        </nav>}
        <details className="rounded-xl border border-line p-3"><summary className="min-h-11 cursor-pointer py-2 text-sm">{t("목록 상세 정보", "Catalog details")}</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{catalogResult.details}</pre></details>
      </div>}
    </details>
    {state.ready && !state.jobs.length && <p className="text-sm text-fg-2">{t("이 작품에 저장된 제작 작업이 없어요.", "This project has no saved production jobs.")}</p>}
    <ol className="min-w-0 space-y-3">{manager && [...state.jobs].reverse().map((job) => <MotionJobRow key={job.id} job={job} manager={manager} busy={busy} handleOriginal={(save) => void handleOriginal(job, save)} />)}</ol>
  </section>;
}
function MotionCatalogCard({ item, busy, onChoose }: { readonly item: MotionCatalogItem; readonly busy: boolean; readonly onChoose: () => void }) {
  const t = useBilingual("studio.motion.catalog"); const [failed, setFailed] = useState(false);
  return <li className="min-w-0 overflow-hidden rounded-2xl border border-line bg-card">
    {!failed && item.thumbnail ? <img src={item.thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full object-cover" onError={() => setFailed(true)} />
      : !failed && item.preview ? <video src={item.preview} controls playsInline muted preload="none" className="aspect-video w-full bg-black object-contain" onError={() => setFailed(true)} aria-label={t("효과 미리보기", "Effect preview")} />
        : <div aria-hidden="true" className="flex aspect-video items-center justify-center bg-accent/10 text-3xl">{item.id.slice(0, 2)}</div>}
    <div className="space-y-2 p-3"><p className="break-words text-sm font-semibold">{item.name}</p><p className="break-all text-xs text-fg-2">{item.id}</p>
      <button type="button" className={BUTTON + " w-full"} disabled={busy} onClick={onChoose}>{t("이 항목 사용", "Use this item")}</button></div>
  </li>;
}
function MotionJobRow({ job, manager, busy, handleOriginal }: { readonly job: MotionJob; readonly manager: MotionProductionManager; readonly busy: boolean; readonly handleOriginal: (save: boolean) => void }) {
  const t = useBilingual("studio.motion.job"); const id = useId(); const [recoverId, setRecoverId] = useState("");
  const operation = motionOperation(job.operation); const label = STATES[job.state];
  return <li className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3">
    <h3 className="text-sm font-semibold">{t(operation.ko, operation.en)} · {t(label[0], label[1])}</h3>
    {typeof job.payload.prompt === "string" && <p className="break-words text-sm text-fg-2">{job.payload.prompt}</p>}
    {job.providerId && <p className="break-all text-xs text-fg-2">{t("작업 ID", "Task ID")}: {job.providerId}</p>}
    <div className="flex flex-wrap gap-2">{job.providerId && !["completed", "failed", "blocked"].includes(job.state) && <button type="button" className={BUTTON} disabled={busy} onClick={() => void manager.refresh(job.id)}>{t("진행 상태 확인", "Check progress")}</button>}
      {job.state === "ready" && <button type="button" className={BUTTON} disabled={busy} onClick={() => void manager.collect(job.id)}>{t("원본 받아 보관", "Retrieve and store original")}</button>}
      {job.state === "completed" && <><button type="button" className={BUTTON} disabled={busy} onClick={() => handleOriginal(true)}>{t("원본 다운로드", "Download original")}</button>{job.kind === "video" && <button type="button" className={BUTTON} disabled={busy} onClick={() => handleOriginal(false)}>{t("영상 편집에 추가", "Add to video editor")}</button>}</>}</div>
    {job.state === "submission-unknown" && !job.providerId && <div className="min-w-0 space-y-2"><p className="text-sm leading-6 text-fg-2">{t("같은 요청을 자동으로 다시 보내지 않습니다. 공급자 계정에서 접수 여부와 이 입력의 작업 ID를 확인한 뒤 복구하세요.", "This request is never automatically resubmitted. Confirm acceptance and the matching task ID in your provider account before recovery.")}</p><label htmlFor={id} className="block text-sm">{t("복구할 작업 ID", "Task ID to recover")}<input id={id} className={FIELD + " mt-1"} value={recoverId} inputMode="numeric" maxLength={20} disabled={busy} onChange={(event) => setRecoverId(event.target.value)} /></label><button type="button" className={BUTTON} disabled={busy || !motionResourceIdSchema.safeParse(recoverId).success} onClick={() => void manager.recover(job.id, recoverId)}>{t("ID로 기록 복구", "Recover record by ID")}</button></div>}
  </li>;
}

