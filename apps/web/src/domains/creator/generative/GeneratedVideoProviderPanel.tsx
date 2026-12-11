import type { StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import { createGeneratedVideoProviderManager, type GeneratedVideoProviderSnapshot } from "./generated-video-provider-manager";
import { GENERATED_VIDEO_ENGINES, generatedVideoEngine, type GeneratedVideoEngineId, type GeneratedVideoProviderJob, type GeneratedVideoResolution } from "./generated-video-provider";

import { GeneratedVideoStorySources } from "./GeneratedVideoStorySources";
import { GeneratedVideoBatchControls } from "./GeneratedVideoBatchControls";
import { generatedVideoBatchItems, type GeneratedVideoStorySource } from "./generated-video-batch";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const EMPTY: GeneratedVideoProviderSnapshot = { jobs: [], busy: false, ready: false, error: "" };
const noSubscribe = () => () => undefined;
const getEmpty = () => EMPTY;
const getKey = () => loadStudioFalApiKey();
const STATE_LABELS = {
  prepared: ["접수 준비 기록", "Prepared"], "submission-unknown": ["접수 확인 필요", "Submission uncertain"],
  queued: ["대기 중", "Queued"], running: ["생성 중", "Generating"], "cancel-requested": ["취소 요청됨", "Cancellation requested"],
  cancelled: ["취소 완료", "Cancelled"], completed: ["원본 저장 완료", "Original saved"], failed: ["접수 실패", "Submission failed"],
} as const;
type Manager = ReturnType<typeof createGeneratedVideoProviderManager>;

export function GeneratedVideoProviderPanel({ ownerId, projectId, image, onGenerated, onProjectChange, shots, onClearShots, imageDirection }: {
  readonly shots?: readonly GeneratedVideoStorySource[];
  readonly onClearShots?: () => void;
  readonly imageDirection?: string;
  readonly ownerId: string; readonly projectId: string; readonly image: string | null;
  readonly onGenerated: (value: { id: string; blob: Blob; name: string; provenance?: StudioMediaProvenance }) => void;
  readonly onProjectChange?: (projectId: string) => void;
}) {
  const t = useBilingual("studio.generative.providerUi"); const id = useId();
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, getKey, () => "");
  const scope = apiKey ? JSON.stringify([ownerId, projectId, studioLoraAccountScope(apiKey, ownerId)]) : null;
  const activeScope = useRef(scope); activeScope.current = scope;
  const manager = useMemo(() => scope ? createGeneratedVideoProviderManager({ scope, apiKey, isCurrent: () => activeScope.current === scope && getKey() === apiKey }) : null, [scope, apiKey]);
  const state = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? getEmpty, getEmpty);
  const [engine, setEngine] = useState<GeneratedVideoEngineId>("veo"); const selected = generatedVideoEngine(engine);
  const [resolution, setResolution] = useState<GeneratedVideoResolution>("720p");
  const [storySources, setSources] = useState<readonly GeneratedVideoStorySource[]>([]); const inputRevision = useRef(0);
  const [localError, setLocalError] = useState("");
  const [duration, setDuration] = useState(6); const [aspect, setAspect] = useState<"16:9" | "9:16">("16:9");
  const sources = shots ?? storySources;
  const [prompt, setPrompt] = useState(imageDirection ?? ""); const [batchPrompt, setBatchPrompt] = useState(""); const [audio, setAudio] = useState(false); const [confirmed, setConfirmed] = useState(false);
  const selectSources = useCallback((next: readonly GeneratedVideoStorySource[]) => { inputRevision.current += 1; setSources(next); setConfirmed(false); setLocalError(""); }, []);
  const inputChanged = () => { inputRevision.current += 1; setConfirmed(false); setLocalError(""); };
  const lastDirection = useRef(imageDirection);
  useLayoutEffect(() => {
    const previous = lastDirection.current;
    lastDirection.current = imageDirection;
    setPrompt((value) => imageDirection ?? (value === previous ? "" : value));
  }, [imageDirection, image]);
  // 준비한 장면을 교체한 뒤에는 새 입력으로 비용을 다시 확인한다.
  useLayoutEffect(() => {
    inputRevision.current += 1;
    setConfirmed(false);
    setLocalError("");
    setBatchPrompt("");
  }, [image, imageDirection, shots, scope]);
  useEffect(() => { void manager?.initialize(); return () => manager?.dispose(); }, [manager]);
  useEffect(() => {
    if (!manager || state.busy || !state.ready) return;
    const job = state.jobs.filter((entry) => entry.providerRequestId && ["queued", "running", "cancel-requested"].includes(entry.state))
      .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))[0];
    if (!job) return;
    const timer = setTimeout(() => { void manager.refresh(job.id); }, 15_000); return () => clearTimeout(timer);
  }, [manager, state]);
  const configured = Boolean(apiKey); const disabled = state.busy;
  const addOriginal = async (jobId: string) => {
    const currentManager = manager; if (!currentManager) return;
    const result = await currentManager.original(jobId);
    if (result && activeScope.current === scope && getKey() === apiKey) onGenerated({ id: jobId, ...result });
  };
  const startSelected = () => {
    if (!manager) return;
    const revision = inputRevision.current;
    try {
      const items = generatedVideoBatchItems(sources, { engine, durationSec: duration, resolution, generateAudio: audio, aspect, prompt: shots ? batchPrompt : prompt, costConfirmed: confirmed });
      void manager.startBatch(items, () => revision === inputRevision.current && activeScope.current === scope && getKey() === apiKey);
      setConfirmed(false); setLocalError("");
    } catch (cause) { setLocalError(cause instanceof Error ? cause.message : t("일괄 생성 입력을 확인해 주세요.", "Check the batch generation inputs.")); }
  };
  return <section data-testid="generated-video-provider-panel" aria-label={t("영상 엔진으로 생성", "Generate with a video engine")} className="min-w-0 space-y-4 rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6">
    <h2 className="text-xl font-bold">{t("영상 엔진으로 생성", "Generate with a video engine")}</h2>
    <p className="text-sm leading-6 text-fg-2">{t("위에서 준비한 이미지를 Veo·Kling·Seedance로 움직입니다. 본인의 fal API 키로 선택한 엔진에 한 번 접수하며, 완료 원본과 작업 기록을 이 기기에 저장합니다.", "Animate the image prepared above with Veo, Kling or Seedance. Submit once to your selected engine using your fal API key. The completed original and job record are saved on this device.")}</p>
    {!configured && <p role="status" className="text-sm text-fg-2">{t("통합 AI 설정에서 본인의 fal 키를 연결해 주세요.", "Connect your fal API key in AI settings.")} <a className="inline-flex min-h-11 items-center underline" href="/settings/ai">{t("API 키 설정", "API key settings")}</a></p>}
    {configured && !state.ready && !state.error && <p role="status">{t("저장한 작업 기록을 읽고 있어요.", "Reading saved job records.")}</p>}
    {(state.error || localError) && <div role="alert" className="space-y-2 rounded-xl border border-line bg-card p-3"><p className="break-words text-sm">{localError || state.error}</p><button type="button" className={BUTTON} disabled={disabled} onClick={() => { setLocalError(""); void manager?.initialize(); }}>{t("작업 기록 다시 읽기", "Retry reading job records")}</button></div>}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-engine`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("영상 엔진", "Video engine")}</span><select id={`${id}-engine`} className={FIELD} disabled={disabled} value={engine} onChange={(event) => { const next = GENERATED_VIDEO_ENGINES.find((item) => item.id === event.target.value); if (next) { setEngine(next.id); setDuration(next.defaultDuration); setResolution(next.id === "kling" ? "provider-default" : "720p"); inputChanged(); } }}>{GENERATED_VIDEO_ENGINES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <label htmlFor={`${id}-duration`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("생성 길이", "Generated duration")}</span><select id={`${id}-duration`} className={FIELD} disabled={disabled} value={duration} onChange={(event) => { setDuration(Number(event.target.value)); inputChanged(); }}>{selected.durations.map((seconds) => <option key={seconds} value={seconds}>{seconds}s</option>)}</select></label>
      <label htmlFor={`${id}-aspect`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("화면 비율", "Aspect ratio")}</span><select id={`${id}-aspect`} className={FIELD} disabled={disabled || engine === "kling"} value={aspect} onChange={(event) => { setAspect(event.target.value === "9:16" ? "9:16" : "16:9"); inputChanged(); }}><option value="16:9">16:9</option><option value="9:16">9:16</option></select></label>
      <label htmlFor={`${id}-resolution`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("공급자 생성 해상도", "Provider generation resolution")}</span><select id={`${id}-resolution`} className={FIELD} disabled={disabled} value={resolution} onChange={(event) => {
        const next = selected.resolutions.find((value) => value === event.target.value); if (next) { setResolution(next); inputChanged(); }
      }}>{selected.resolutions.map((value) => <option key={value} value={value}>{value === "provider-default" ? t("공급자 기본 · 해상도 지정 미지원", "Provider default · no resolution parameter") : value}</option>)}</select></label>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={audio} disabled={disabled} onChange={(event) => { setAudio(event.target.checked); inputChanged(); }} />{t("생성 영상에 소리 포함", "Generate native audio")}</label>
    </div>
    {engine === "kling" && <p className="text-sm leading-6 text-fg-2">{t("Kling은 입력 이미지 비율을 사용합니다. 생성 음성은 중국어·영어를 지원하며 다른 언어는 공급자에서 영어로 바뀔 수 있어요.", "Kling uses the input image's aspect ratio. Native speech supports Chinese and English; the provider may translate other languages into English.")}</p>}
    {shots ? <section aria-label={t("준비한 샷", "Prepared shots")} className="space-y-3 rounded-xl border border-line bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{t("샷 구성에서 가져온 장면", "Scenes from the shot plan")} · {shots.length}</h3>
        <button type="button" className={BUTTON} disabled={disabled} onClick={onClearShots}>{t("샷 선택 해제", "Clear prepared shots")}</button>
      </div>
      <p className="text-sm text-fg-2">{t("가져온 시점의 이미지와 지시를 사용해요. 구성을 바꿨다면 다시 가져오세요.", "This is a snapshot. Prepare the shots again after changing the plan.")}</p>
      <ol className="grid gap-2 sm:grid-cols-2">
        {shots.map((shot) => <li key={shot.cutId} className="min-w-0 rounded-lg border border-line p-2">
          <img src={shot.image} alt={shot.label} className="h-28 w-full rounded object-contain" />
          <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{shot.label} · {t("연출 지시 보기", "View direction")}</summary>
            <p className="whitespace-pre-wrap text-xs leading-5 [overflow-wrap:anywhere]">{shot.prompt}</p>
          </details>
        </li>)}
      </ol>
    </section> : <GeneratedVideoStorySources ownerId={ownerId} projectId={projectId} disabled={disabled} onSelection={selectSources} onProjectChange={onProjectChange} />}
    <label htmlFor={`${id}-prompt`} className="block space-y-1 text-sm text-fg-2"><span>{shots ? t("모든 장면에 덧붙일 설명", "Additional direction for all shots") : t("움직임·카메라·대사 설명", "Motion, camera and dialogue")}</span><textarea id={`${id}-prompt`} className={`${FIELD} min-h-28`} maxLength={2000} disabled={disabled} value={shots ? batchPrompt : prompt} onChange={(event) => { if (shots) setBatchPrompt(event.target.value); else setPrompt(event.target.value); inputChanged(); }} /></label>
    <p className="text-sm leading-6 text-fg-2">{t("공급자 요청은 본인 계정에 과금될 수 있으며, 생성 중 취소해도 환불을 보장하지 않습니다. 키는 현재 브라우저 세션의 기존 키 설정을 사용합니다. 실제 가격·사용 가능 지역은 공급자에서 확인해 주세요.", "Provider requests may be billed to your account, and cancellation does not guarantee a refund. This uses the key from your existing browser session settings. Check current prices and regional availability with the provider.")} <a href={selected.docs} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">{t("선택한 엔진 안내", "Selected engine details")}</a></p>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" disabled={disabled || !configured} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />{t("선택한 영상 생성 비용이 내 fal 계정에 청구될 수 있음을 확인했어요.", "I confirm this video generation may be billed to my fal account.")}</label>
    <p className="text-sm leading-6 text-fg-2">{t(`일괄 선택 ${sources.length}컷 · 요청 최대 ${sources.length}건 · 각 ${duration}초 · ${engine === "kling" ? "공급자 기본 해상도" : resolution}. 다른 계정·작품·키로는 이 기록을 재개하지 않습니다.`,
      `Batch selection: ${sources.length} cuts · up to ${sources.length} requests · ${duration}s each · ${engine === "kling" ? "provider-default resolution" : resolution}. These records cannot be resumed under another account, project or key.`)}</p>
    {!image && !sources.length && <p className="text-sm text-fg-2">{t("위의 이미지 입력에서 생성할 원본을 먼저 준비해 주세요.", "Prepare the source image in the image input above first.")}</p>}
    <div className="flex flex-wrap gap-2">
      {!shots && <button type="button" className={BUTTON} disabled={disabled || !state.ready || !configured || !image || !prompt.trim() || !confirmed} onClick={() => { if (image && manager) { void manager.start({ engine, image, prompt, durationSec: duration, generateAudio: audio, aspect, resolution, costConfirmed: confirmed }); setConfirmed(false); } }}>{t("선택한 엔진으로 생성", "Generate with selected engine")}</button>}
      <button type="button" className={BUTTON} disabled={disabled || !state.ready || !configured || !sources.length || !confirmed} onClick={startSelected}>{t(`선택한 ${sources.length}컷 일괄 생성`, `Generate ${sources.length} selected cuts`)}</button>
      {state.busy && <button type="button" className={BUTTON} onClick={() => manager?.stopWaiting()}>{t("현재 대기 중단", "Stop waiting")}</button>}
    </div>
    <p role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{state.busy ? t("공급자 응답과 원본 저장을 확인하고 있어요.", "Checking the provider response and saving the original.") : t("진행 상태는 공급자 응답으로 확인하며, 완료 영상은 ‘편집에 추가’로 가져옵니다.", "Progress comes from the provider. Use ‘Add to editor’ to import a completed video.")}</p>
    {state.ready && !state.jobs.length && <p className="text-sm text-fg-2">{t("이 프로젝트에 저장한 영상 생성 작업이 없어요.", "This project has no saved video jobs.")}</p>}
    {manager && <GeneratedVideoBatchControls state={state} manager={manager} />}
    <ol className="min-w-0 space-y-3">{manager && [...state.jobs].reverse().map((job) => <VideoJobRow key={job.id} job={job} disabled={disabled} manager={manager} onAdd={() => void addOriginal(job.id)} />)}</ol>
  </section>;
}

function VideoJobRow({ job, disabled, manager, onAdd }: { readonly job: GeneratedVideoProviderJob; readonly disabled: boolean; readonly manager: Manager; readonly onAdd: () => void }) {
  const t = useBilingual("studio.generative.videoJobUi"); const field = useId(); const [recoverId, setRecoverId] = useState(""); const label = STATE_LABELS[job.state];
  return <li className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3">
    <h3 className="break-words text-sm font-semibold">{generatedVideoEngine(job.engine).label} · {job.durationSec}s · {t(label[0], label[1])}</h3>
    {job.batch && <p className="break-words text-sm font-semibold">{job.batch.index + 1} / {job.batch.total} · {job.batch.sourceLabel}</p>}
    {job.resolution && <p className="text-sm text-fg-2">{job.resolution === "provider-default" ? t("공급자 기본 해상도", "Provider-default resolution") : job.resolution}</p>}
    <p className="break-words text-sm text-fg-2">{job.prompt}</p>
    {job.providerRequestId && <p className="break-keep text-xs text-fg-2">{t("요청 ID", "Request ID")}: <span className="break-all">{job.providerRequestId}</span></p>}
    <div className="flex flex-wrap gap-2">
      {job.providerRequestId && job.state !== "cancelled" && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.refresh(job.id)}>{t("작업 상태 조회", "Check job status")}</button>}
      {job.state === "completed" && <button type="button" className={BUTTON} disabled={disabled} onClick={onAdd}>{t("편집에 추가", "Add to editor")}</button>}
      {job.providerRequestId && ["queued", "running", "cancel-requested"].includes(job.state) && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.cancel(job.id)}>{t("공급자에 취소 요청", "Request provider cancellation")}</button>}
    </div>
    {!job.providerRequestId && (job.state === "submission-unknown" || (job.state === "prepared" && !job.batch)) && <div className="min-w-0 space-y-2">
      <p className="text-sm leading-6 text-fg-2">{t("같은 작업을 다시 접수하지 않습니다. fal 작업 내역에서 이 엔진의 요청 ID를 확인해 복구해 주세요.", "This job will not be resubmitted. Recover it with this engine's request ID from your fal history.")}</p>
      <label htmlFor={field} className="block space-y-1 text-sm text-fg-2"><span>{t("복구할 공급자 요청 ID", "Provider request ID to recover")}</span><input id={field} className={FIELD} value={recoverId} maxLength={128} disabled={disabled} onChange={(event) => setRecoverId(event.target.value)} /></label>
      <button type="button" className={BUTTON} disabled={disabled || !recoverId.trim()} onClick={() => void manager.recover(job.id, job.engine, recoverId.trim())}>{t("요청 ID로 복구", "Recover by request ID")}</button>
      {job.state === "prepared" && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.closePrepared(job.id)}>{t("아직 접수하지 않은 준비 기록 닫기", "Close preparation that was not submitted")}</button>}
    </div>}
  </li>;
}
