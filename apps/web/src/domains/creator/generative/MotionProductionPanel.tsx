import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import type { IncomingGeneratedVideo } from "./GeneratedClipEditor";
import type { IncomingBoardImage } from "./creative-workspace/creative-board-handoff";
import { MOTION_OPERATIONS, buildMotionPayload, initialMotionFields, motionMusicCaptions, motionOperation, motionScope, prepareMotionUpload, supportsMotionMultiClip, type MotionField, type MotionJob, type MotionOperation } from "./motion-production-contract";
import { motionFileData, readMotionCatalog, submitMotionRequest, uploadMotionInput, type MotionCatalog, type MotionCatalogItem } from "./motion-production-client";
import { MOTION_AUDIO_VERIFICATION_ERROR, withMotionSubmissionLock } from "./motion-production-manager";
import { MotionSavedMusicPicker } from "./MotionSavedMusicPicker";
import { MotionProductionRuntimeProvider } from "./motion-production-runtime";
import { useMotionProductionRuntime, useOptionalMotionProductionRuntime } from "./motion-production-context";
import { MotionJobRow } from "./motion-production-job-row";
import { downloadMotionOriginal } from "./motion-production-original";
import type { MotionWorkflowRequest } from "./motion-workflow-editor";
import { MotionDirectorAssistantCard } from "./MotionDirectorAssistantCard";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const UPLOAD_FIELDS = new Set(["img_id", "first_frame_img", "last_frame_img", "video_media_id", "audio_media_id", "img_ids", "img_references", "image_references", "style_img_references", "video_references"]);
interface MusicPreview {
  readonly data: string; readonly filename: string;
}
interface Props {
  readonly ownerId: string; readonly projectId: string; readonly image: string | null;
  readonly onGenerated: (value: IncomingGeneratedVideo) => void;
  readonly onBoard?: (value: IncomingBoardImage) => void;
  readonly boardPending?: boolean;
  readonly workflowRequest?: MotionWorkflowRequest;
}
/** 계정·작품 전환은 키와 입력 상태도 함께 분리한다. */
export function MotionProductionPanel(props: Props) {
  const runtime = useOptionalMotionProductionRuntime();
  if (runtime?.ownerId === props.ownerId && runtime.projectId === props.projectId) return <MotionProductionSession key={JSON.stringify([props.ownerId, props.projectId])} {...props} />;
  return <MotionProductionRuntimeProvider ownerId={props.ownerId} projectId={props.projectId}><MotionProductionSession {...props} /></MotionProductionRuntimeProvider>;
}
function MotionProductionSession({ ownerId, projectId, image, onGenerated, onBoard, boardPending, workflowRequest }: Props) {
  const t = useBilingual("studio.motion.production"); const id = useId();
  const [keyDraft, setKeyDraft] = useState("");
  const runtime = useMotionProductionRuntime();
  const { apiKey, setApiKey, scope, manager, state } = runtime;
  const [workflowExecution, setWorkflowExecution] = useState<MotionWorkflowRequest["execution"]>();
  const [operation, setOperation] = useState<MotionOperation>("text-to-video");
  const [fields, setFields] = useState<Record<string, string>>(() => initialMotionFields("text-to-video"));
  const [confirmed, setConfirmed] = useState(false); const [localError, setLocalError] = useState("");
  const [notice, setNotice] = useState(""); const [localBusy, setLocalBusy] = useState(false);
  const [utilityResult, setUtilityResult] = useState(""); const [uploadTarget, setUploadTarget] = useState("");
  const [musicPreviews, setMusicPreviews] = useState<Record<string, MusicPreview>>({});
  const captions = useMemo(() => motionMusicCaptions(fields.lyric_text ?? "", fields.lyric_timestamp ?? ""), [fields.lyric_text, fields.lyric_timestamp]);
  const [catalog, setCatalog] = useState<"templates" | "speakers" | "restyles" | "balance">("templates");
  const [catalogResult, setCatalogResult] = useState<MotionCatalog | null>(null);
  const activeScope = useRef(scope); activeScope.current = scope;
  const mounted = useRef(true); const localQuery = useRef<AbortController | null>(null);
  const localInFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; localQuery.current?.abort(); }; }, []);
  const busy = state.busy || localBusy;
  const consumedWorkflow = useRef<string | null>(null);
  useEffect(() => {
    if (!workflowRequest || busy || consumedWorkflow.current === workflowRequest.id) return;
    consumedWorkflow.current = workflowRequest.id;
    const selected = MOTION_OPERATIONS.find((item) => item.id === workflowRequest.operation && item.result !== "data");
    if (!selected) { setLocalError(t("이 흐름의 제작 방식을 아직 지원하지 않아요.", "This workflow operation is not supported.")); return; }
    const defaults = initialMotionFields(selected.id);
    const promptField = ["prompt", "restyle_prompt", "sound_effect_content", "lip_sync_tts_content"].map((name) => selected.fields.find((field) => field.name === name)).find((field) => field !== undefined);
    if (promptField) defaults[promptField.name] = workflowRequest.prompt.slice(0, promptField.maxLength ?? 5000);
    setOperation(selected.id); setFields({ ...defaults, ...workflowRequest.execution?.fields }); setWorkflowExecution(workflowRequest.execution); setConfirmed(false); setUploadTarget(""); setUtilityResult(""); setMusicPreviews({}); setLocalError("");
    setNotice(t("선택한 흐름의 입력을 준비했어요. 원본과 비용을 확인한 뒤 실행하세요.", "Workflow inputs are ready. Review the sources and cost before running."));
  }, [workflowRequest, busy, t]);
  const activeOperation = useRef(operation); activeOperation.current = operation;
  const definition = motionOperation(operation);
  const musicVideo = operation === "vibe-mv";
  const usingVideoReference = operation === "reference-to-video" && Boolean(fields.video_references?.trim());
  const generatedSource = definition.fields.some((field) => field.name === "source_video_id");
  const locked = (name: string) => Boolean(workflowExecution?.lockedFields.includes(name))
    || (usingVideoReference && ["duration", "reference_mode"].includes(name))
    || (musicVideo && name === "mv_style" && Boolean(fields.style_img_references?.trim()))
    || (name === "video_media_id" && Boolean(workflowExecution?.lockedFields.includes("source_video_id")));
  const required = (field: MotionField) => field.required || field.name === "video_media_id" && !fields.source_video_id?.trim()
    || operation === "reference-to-video" && field.name === "image_references" && !usingVideoReference
    || operation === "video-template" && field.name === "img_id" && !fields.img_ids?.trim();
  const targets = definition.fields.filter((field) => UPLOAD_FIELDS.has(field.name) && !locked(field.name));
  const chosenTarget = targets.some((field) => field.name === uploadTarget) ? uploadTarget : targets[0]?.name ?? "";
  const activeTarget = useRef(chosenTarget); activeTarget.current = chosenTarget;
  const uploadKind = ["video_media_id", "video_references"].includes(chosenTarget) ? "video" : chosenTarget === "audio_media_id" ? "audio" : "image";
  const current = (startedScope: string | null) => mounted.current && startedScope !== null && activeScope.current === startedScope && getAuthUserId() === ownerId && runtime.current();
  const change = (name: string, value: string, preview?: MusicPreview) => {
    setFields((previous) => {
      const next = { ...previous, [name]: value };
      if (name === "video_references") {
        if (value.trim()) { next.reference_mode = "omni"; next.duration = "0"; }
        else if (previous.duration === "0") next.duration = initialMotionFields(operation).duration ?? "";
      }
      if (name === "style_img_references" && value.trim()) next.mv_style = "Custom";
      if (name === "model" && !supportsMotionMultiClip(operation, value)) next.generate_multi_clip_switch = "";
      return next;
    });
    if (musicVideo && UPLOAD_FIELDS.has(name)) setMusicPreviews((previous) => {
      const next = { ...previous };
      if (preview) next[name] = preview;
      else delete next[name];
      return next;
    });
    setConfirmed(false); setLocalError(""); setNotice("");
  };
  const select = (next: MotionOperation) => { setWorkflowExecution(undefined); setOperation(next); setFields(initialMotionFields(next)); setConfirmed(false); setUploadTarget(""); setUtilityResult(""); setMusicPreviews({}); setNotice(""); setLocalError(""); };
  const resetInputs = () => { select(operation); setCatalogResult(null); };
  const connect = () => {
    try { motionScope(ownerId, projectId, keyDraft); if (apiKey && apiKey !== keyDraft.trim()) resetInputs(); setApiKey(keyDraft.trim()); setKeyDraft(""); setLocalError(""); setConfirmed(false); }
    catch { setLocalError(t("로그인한 계정의 API 키를 확인해 주세요.", "Check the API key for your signed-in account.")); }
  };
  const upload = async (file: File | null, prepared = false) => {
    if (!scope || !chosenTarget || busy || localQuery.current || !current(scope) || operation !== activeOperation.current || chosenTarget !== activeTarget.current) return;
    const startedScope = scope; const selectedOperation = operation; const target = chosenTarget;
    let receive: (id: string) => string;
    try { receive = prepareMotionUpload(operation, target, fields[target] ?? ""); }
    catch { setLocalError(t("목록 형식이나 개수를 확인해 주세요. 가득 찬 목록은 기존 원본을 지운 뒤 추가하세요.", "Check the list format and limit. Remove an existing source if the list is full.")); return; }
    const controller = new AbortController(); localQuery.current = controller; setLocalBusy(true); setLocalError(""); setNotice(""); setConfirmed(false);
    try {
      const data = prepared ? image : file ? await motionFileData(file, controller.signal) : null;
      if (!data) throw new Error("원본이 없어요.");
      if (!current(startedScope) || controller.signal.aborted) return;
      const filename = prepared ? (data.startsWith("data:image/jpeg") ? "source.jpg" : data.startsWith("data:image/webp") ? "source.webp" : "source.png") : file?.name ?? "source";
      const result = await uploadMotionInput(uploadKind, data, filename, apiKey, controller.signal);
      if (!current(startedScope) || selectedOperation !== activeOperation.current || controller.signal.aborted) return;
      try {
        change(target, receive(result.id), musicVideo ? { data, filename } : undefined);
        setNotice(t("업로드한 원본 ID를 입력했어요.", "The uploaded source ID is ready."));
      } catch { setLocalError(t("원본 ID를 숫자로 정확하게 입력할 수 없어요. 기존 목록을 유지했어요.", "The source ID cannot be represented exactly. The previous list is unchanged.")); }
    } catch { if (current(startedScope)) setLocalError(t("원본을 업로드하지 못했어요. 파일 형식·8MiB 한도·API 키를 확인해 주세요.", "Upload failed. Check the format, 8 MiB limit and API key.")); }
    finally { if (current(startedScope)) setLocalBusy(false); if (localQuery.current === controller) localQuery.current = null; }
  };
  const run = async () => {
    if (!scope || !manager || busy || localInFlight.current || !current(scope) || operation !== "verify-audio" && !confirmed) return;
    setLocalError(""); setNotice("");
    let payload: Record<string, unknown>;
    try { payload = buildMotionPayload(operation, fields); }
    catch {
      setLocalError(musicVideo ? t("음악 ID와 이미지 설정을 확인해 주세요. 단어별 가사 시간은 겹치지 않게 0~360초 안에서 입력하세요.", "Check the music ID and images. Timed words must be in order without overlap between 0 and 360 seconds.")
        : operation === "real-estate-agent" ? t("사진 5장, 웹 주소 없는 매물 소개, 영어 화자 ID가 필요해요.", "Add five photos, a description without URLs and an English speaker ID.")
          : t("필수 입력과 값의 형식을 확인해 주세요. 아직 요청을 보내지 않았어요.", "Check the required inputs and format. No request was sent."));
      return;
    }
    try {
      if (definition.result !== "data") { await manager.start({ operation, payload, costConfirmed: confirmed, beforeSubmit: workflowExecution?.beforeSubmit }); if (current(scope)) setConfirmed(false); return; }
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
      : catalogResult.kind === "speakers" ? (operation === "avatar" || operation === "real-estate-agent" ? operation : "lip-sync") : "restyle";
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
    } else if (catalogResult.kind === "speakers") { values.lip_sync_tts_speaker_id = item.id; if (next !== "real-estate-agent") values.audio_media_id = ""; }
    else { values.restyle_id = item.id; values.restyle_prompt = ""; }
    setWorkflowExecution(undefined); setOperation(next); setFields(values); setConfirmed(false); setUploadTarget(""); setUtilityResult(""); setMusicPreviews({}); setLocalError("");
    setNotice(t("선택한 항목을 입력했어요. 원본과 나머지 설정을 확인해 주세요.", "The selected item is ready. Review the source and remaining settings."));
  };
  const boardTarget = useRef({ onBoard, boardPending }); boardTarget.current = { onBoard, boardPending };
  const handleOriginal = async (job: MotionJob, destination: "download" | "editor" | "board") => {
    if (!manager || busy || !current(scope) || job.scope !== scope) return;
    const startedScope = scope; setLocalBusy(true); setLocalError("");
    try {
      const original = await manager.original(job.id);
      if (!current(startedScope)) return;
      if (!original || original.id !== job.id || !original.blob.type.startsWith(job.kind + "/")) throw new Error("원본이 저장 기록과 달라요.");
      if (destination === "board" && job.kind === "image") {
        // 원본을 읽는 사이 다른 도구에서 먼저 보낸 이미지를 덮어쓰지 않는다.
        const target = boardTarget.current;
        if (target.boardPending || !target.onBoard) {
          setLocalError(t("먼저 보낸 이미지를 창작 보드에서 확인해 주세요.", "Review the pending image in the creative board first."));
          return;
        }
        target.onBoard({ id: crypto.randomUUID(), blob: original.blob, name: original.name,
          provider: original.provenance?.provider ?? "PixVerse",
          ...(original.provenance?.model ? { model: original.provenance.model } : {}) });
      } else if (destination === "download") {
        downloadMotionOriginal(original.blob, original.name);
      } else if (job.kind === "video") {
        onGenerated(original);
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
    {workflowExecution && <div role="status" className="space-y-2 rounded-2xl border border-line bg-card p-3 text-sm"><p>{t("흐름에 연결된 단계", "Linked workflow step")}: {workflowExecution.label}</p><p className="text-fg-2">{t("지시와 원본은 저장한 흐름에 고정돼 있어요. 추가 설정과 비용을 확인한 뒤 실행하세요. 흐름이 바뀌면 다시 준비해야 해요.", "Prompt and source are bound to the saved workflow. Review the remaining settings and cost. Prepare again if the workflow changes.")}</p><button type="button" className={BUTTON} disabled={busy} onClick={() => { setWorkflowExecution(undefined); setConfirmed(false); }}>{t("흐름 연결을 풀고 직접 제작", "Unlink and create manually")}</button></div>}
    <div role="group" aria-label={t("제작 방식", "Production operation")} className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {MOTION_OPERATIONS.map((item) => <button type="button" key={item.id} aria-pressed={operation === item.id} disabled={busy}
        onClick={() => select(item.id)} className={BUTTON + " gap-1 aria-pressed:border-accent aria-pressed:bg-accent/10"}>
        {operation === item.id && <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 16 16" fill="none">
          <path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>}
        {t(item.ko, item.en)}
      </button>)}
    </div>
    {operation !== "real-estate-agent" && definition.fields.some((f) => ["prompt", "restyle_prompt", "sound_effect_content"].includes(f.name)) ? (
      <MotionDirectorAssistantCard
        operation={operation}
        hasStartAndEndKeyframes={Boolean(fields.first_frame_img?.trim() && fields.last_frame_img?.trim())}
        busy={busy || Boolean(workflowExecution)}
        onApplyCompiledPrompt={(compiled) => {
          const target = ["prompt", "restyle_prompt", "sound_effect_content"].find((name) =>
            definition.fields.some((f) => f.name === name),
          );
          if (target && !workflowExecution?.lockedFields.includes(target)) change(target, compiled);
        }}
      />
    ) : null}
    {musicVideo && <p className="text-sm leading-6 text-fg-2">{t("음악을 먼저 연결하세요. 필요하면 인물과 스타일 이미지를 한 장씩 추가할 수 있어요. 생성 전에 음악을 검증하고 음악 길이에 따라 비용이 청구될 수 있어요.", "Connect music first. You can add one character image and one style image. Audio is verified before generation. Charges can vary by track length.")}</p>}
    {operation === "real-estate-agent" && <p className="text-sm leading-6 text-fg-2">{t("Pro 수동 투어 사용 권한을 확인하세요. 매물 사진 5장으로 9:16 세로 영상(720p)을 만듭니다. 자동 아바타와 미국 영어 음성, 입 모양 동기화, 배경 음악, 자막이 적용돼요.", "Check that your account supports Pro manual tours. Five photos produce a 9:16 video at 720p with an automatic avatar, US English narration, lip sync, music and captions.")}</p>}
    {generatedSource && <p className="text-sm text-fg-2">{t("두 종류의 영상 ID 중 하나만 입력하세요.", "Enter either the uploaded video ID or the generated video ID.")}</p>}
    {["lip-sync", "avatar"].includes(operation) && <p className="text-sm text-fg-2">{t("음성 ID 또는 TTS 화자와 대사 중 한 방식을 사용하세요.", "Use either an audio ID or a TTS speaker and dialogue.")}</p>}
    {targets.length > 0 && <fieldset className="min-w-0 space-y-3 rounded-2xl border border-line p-3"><legend className="px-2 text-sm font-semibold">{t("원본 연결", "Connect source")}</legend>
      <label htmlFor={id + "-upload-target"} className="block text-sm">{t("업로드할 입력", "Upload destination")}<select id={id + "-upload-target"} className={FIELD + " mt-1"} value={chosenTarget} disabled={busy} onChange={(event) => setUploadTarget(event.target.value)}>{targets.map((field) => <option key={field.name} value={field.name}>{t(field.ko, field.en)}</option>)}</select></label>
      <label htmlFor={id + "-file"} className="block text-sm">{t("원본 파일 · 8MiB 이하", "Source file · up to 8 MiB")}<input id={id + "-file"} className={FIELD + " mt-1"} type="file" accept={uploadKind === "image" ? "image/png,image/jpeg,image/webp" : uploadKind === "video" ? "video/mp4,video/quicktime,video/webm" : "audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a,audio/aac,audio/x-aac"} disabled={!apiKey || busy} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void upload(file); event.currentTarget.value = ""; }} /></label>
      {image && uploadKind === "image" && <button type="button" className={BUTTON} disabled={!apiKey || busy} onClick={() => void upload(null, true)}>{t("위에서 준비한 이미지 사용", "Use image prepared above")}</button>}
      {chosenTarget === "audio_media_id" && <MotionSavedMusicPicker key={JSON.stringify([scope, operation])} projectId={projectId} disabled={!apiKey || busy} onUpload={upload} />}
      {musicVideo && <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {targets.map((target) => {
          const preview = musicPreviews[target.name]; if (!preview) return null;
          const isAudio = target.name === "audio_media_id";
          const label = isAudio ? t("음악 미리 듣기", "Music preview") : t(target.ko, target.en);
          return <figure key={target.name} className={"min-w-0 space-y-2 rounded-xl bg-card p-3" + (isAudio ? " sm:col-span-2" : "")}>
            {isAudio ? <>
              <audio controls preload="metadata" aria-label={label} className="w-full" src={preview.data}>
                <track key={captions.src} kind="captions" label={t("가사", "Lyrics")} srcLang="und" src={captions.src} default />
              </audio>
              {captions.text && <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-sm">{captions.text}</p>}
            </>
              : <img src={preview.data} alt={label} className="h-36 w-full rounded-lg object-contain" />}
            <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-all">{label} · {preview.filename}</span>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => change(target.name, "")}>{label} {t("연결 해제", "Remove")}</button>
            </figcaption>
          </figure>;
        })}
      </div>}
    </fieldset>}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">{definition.fields.map((field) => {
      if (field.name === "generate_multi_clip_switch" && !supportsMotionMultiClip(operation, fields.model)) return null;
      const controlId = id + "-" + field.name;
      const common = { id: controlId, "aria-describedby": field.hint ? controlId + "-hint" : undefined, disabled: busy || locked(field.name) };
      const value = fields[field.name] ?? "";
      const label = t(field.ko, field.en);
      const multiline = field.type === "json" || field.type === "text" && /prompt|content|lyric_text/u.test(field.name);
      const input = <>
        <label htmlFor={controlId} className={field.type === "boolean" ? "inline-flex min-h-11 items-center" : "block"}>{label}{required(field) ? " *" : ""}</label>
        {field.type === "boolean" ? <input {...common} className="ml-3 h-5 w-5 align-middle" type="checkbox" checked={value === "true"} onChange={(event) => change(field.name, String(event.target.checked))} />
          : field.type === "select" ? <select {...common} className={FIELD} value={value} onChange={(event) => change(field.name, event.target.value)}>
            {!field.required && <option value="">{t("자동", "Automatic")}</option>}
            {field.choices?.map((choice) => <option key={choice} value={choice}>{choice}</option>)}</select>
            : multiline ? <textarea {...common} className={FIELD + " min-h-24"} value={value} maxLength={field.maxLength ?? (field.type === "json" ? 12_000 : 5000)} onChange={(event) => change(field.name, event.target.value)} />
              : <input {...common} className={FIELD} inputMode={field.type === "number" ? "numeric" : "text"} value={value} maxLength={field.type === "number" ? 16 : 1000} onChange={(event) => change(field.name, event.target.value)} />}
        {field.hint && <span id={controlId + "-hint"} className="block text-xs leading-5">{t(field.hint[0], field.hint[1])}</span>}
      </>;
      if (musicVideo && field.type === "json") return <details key={field.name} className={"min-w-0 rounded-xl border border-line p-3 text-sm text-fg-2" + (field.name === "lyric_timestamp" ? " sm:col-span-2" : "")}>
        <summary className="min-h-11 cursor-pointer py-2">{label} · {value ? t("입력됨", "Added") : t("직접 입력", "Enter manually")}</summary>
        {field.name !== "lyric_timestamp" && <p className="mb-2 break-all text-xs">{t('한 장만 입력하세요. 예시 [{"img_id":12,"ref_name":"주인공"}]', 'Enter one image. Example [{"img_id":12,"ref_name":"Lead"}]')}</p>}
        {input}
      </details>;
      return <div key={field.name} className={"min-h-11 min-w-0 space-y-1 text-sm text-fg-2" + (multiline ? " sm:col-span-2" : "")}>{input}</div>;
    })}</div>
    {operation !== "verify-audio" && <label className="flex min-h-11 items-center gap-3 text-sm"><input className="h-5 w-5 shrink-0" type="checkbox" checked={confirmed} disabled={!apiKey || busy} onChange={(event) => setConfirmed(event.target.checked)} />{t("선택한 생성 비용이 내 PixVerse API 계정에 청구될 수 있음을 확인했어요.", "I confirm this generation may be billed to my PixVerse API account.")}</label>}
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={!scope || !state.ready || busy || operation !== "verify-audio" && !confirmed} onClick={() => void run()}>{definition.result === "data" ? t("입력 확인 실행", "Check input") : t("이 설정으로 한 번 생성", "Generate once with these settings")}</button>
      <button type="button" className={BUTTON} disabled={!manager || busy} onClick={() => void manager?.initialize()}>{t("작업 기록 다시 읽기", "Reload job records")}</button>
      {busy && <button type="button" className={BUTTON} onClick={() => { manager?.stopWaiting(); localQuery.current?.abort(); setNotice(t("조회·전송 대기를 중단합니다. 이미 접수한 생성은 공급자에서 계속될 수 있어요.", "Stops waiting. Generation already accepted by the provider may continue.")); }}>{t("기다림 중단", "Stop waiting")}</button>}</div>
    {(state.error || localError) && <p role="alert" className="break-words rounded-xl border border-line bg-card p-3 text-sm">{localError || (state.error === MOTION_AUDIO_VERIFICATION_ERROR
      ? t(state.error, "Audio verification failed before video submission. Check the audio file and its ID in your account.")
      : t(state.error, "Could not finish this action. An accepted request will not be submitted again. Check saved records and recover the provider task ID if needed."))}</p>}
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
    <ol className="min-w-0 space-y-3">{manager && [...state.jobs].reverse().map((job) => <MotionJobRow key={job.id} job={job} manager={manager} busy={busy}
      handleOriginal={(save) => void handleOriginal(job, save ? "download" : "editor")}
      boardPending={boardPending} sendToBoard={onBoard ? () => void handleOriginal(job, "board") : undefined} />)}</ol>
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
