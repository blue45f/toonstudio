import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { IncomingGeneratedVideo } from "../generative/GeneratedClipEditor";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope, subscribeStudioLoraConnection } from "../ai/studio-lora-job-scope";
import type { LipSyncAudio, LipSyncRaster } from "./lip-sync-model";
import { NEURAL_LIP_SYNC_DOCS } from "./neural-lip-sync-input";
import { createNeuralLipSyncManager, type NeuralLipSyncSnapshot } from "./neural-lip-sync-manager";
import type { NeuralLipSyncJob } from "./neural-lip-sync-repository";
import { useLipSyncBlobUrl } from "./use-lip-sync-editor";

const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const EMPTY: NeuralLipSyncSnapshot = { jobs: [], busy: false, ready: false, error: "", unsavedReceipts: [] };
const getEmpty = () => EMPTY;
const noSubscribe = () => () => undefined;
const getKey = () => loadStudioFalApiKey();
const getIdentity = () => JSON.stringify([getAuthUserId() ?? "local", getAuthSessionRevision()]);
const LABELS = { prepared: ["미접수 준비 기록", "Prepared"], "submission-unknown": ["접수 확인 필요", "Submission uncertain"], queued: ["대기 중", "Queued"], running: ["생성 중", "Generating"], "cancel-requested": ["취소 요청됨", "Cancellation requested"], cancelled: ["취소 확인됨", "Cancellation confirmed"], failed: ["실패 확인됨", "Failure confirmed"], completed: ["원본 저장 완료", "Original saved"] } as const;
type Manager = ReturnType<typeof createNeuralLipSyncManager>;

export function NeuralLipSyncPanel({ projectId, image, audio, readOnly = false, onGenerated }: {
  readonly projectId: string; readonly image: LipSyncRaster | null; readonly audio: LipSyncAudio | null; readonly readOnly?: boolean;
  readonly onGenerated?: (value: IncomingGeneratedVideo) => void;
}) {
  const t = useBilingual("studio.lipSync.neuralUi"); const field = useId();
  const apiKey = useSyncExternalStore(subscribeStudioLoraConnection, getKey, () => "");
  const identity = useSyncExternalStore(subscribeStudioLoraConnection, getIdentity, () => "");
  const scope = apiKey ? JSON.stringify([getAuthUserId() ?? "local", projectId, studioLoraAccountScope(apiKey)]) : null;
  const latest = useRef({ scope, identity, readOnly, image, audio }); latest.current = { scope, identity, readOnly, image, audio };
  const manager = useMemo(() => scope ? createNeuralLipSyncManager({ scope, apiKey,
    isCurrent: () => !readOnly && latest.current.scope === scope && latest.current.identity === identity && !latest.current.readOnly && getIdentity() === identity && getKey() === apiKey,
    prepare: async (input, signal) => {
      const { prepareNeuralLipSyncInput } = await import("./neural-lip-sync-input");
      const sameInput = () => latest.current.image === input.image && latest.current.audio === input.audio;
      if (!sameInput()) throw new DOMException("Input changed", "AbortError");
      const prepared = await prepareNeuralLipSyncInput(input, signal);
      if (!sameInput()) throw new DOMException("Input changed", "AbortError");
      return prepared;
    } }) : null, [scope, apiKey, identity, readOnly]);
  const state = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? getEmpty, getEmpty);
  const [prompt, setPrompt] = useState("");
  const [consent, setConsent] = useState<{ scope: string | null; identity: string; image: LipSyncRaster | null; audio: LipSyncAudio | null; prompt: string } | null>(null);
  const confirmed = Boolean(consent && consent.scope === scope && consent.identity === identity && consent.image === image && consent.audio === audio && consent.prompt === prompt);
  const [output, setOutput] = useState<{ scope: string; identity: string; jobId: string; blob: Blob; name: string } | null>(null);
  const visibleOutput = output && output.scope === scope && output.identity === identity && state.jobs.some((job) => job.id === output.jobId && job.state === "completed") ? output : null;
  const url = useLipSyncBlobUrl(visibleOutput?.blob ?? null); const player = useRef<HTMLVideoElement>(null);
  const disabled = readOnly || state.busy;
  useEffect(() => { void manager?.initialize(); return () => manager?.dispose(); }, [manager]);
  useEffect(() => { const video = player.current; return () => video?.pause(); }, [url]);
  useEffect(() => {
    if (!manager || readOnly || state.busy || !state.ready) return;
    const job = state.jobs.find((entry) => entry.providerRequestId && ["queued", "running", "cancel-requested"].includes(entry.state));
    if (!job) return;
    const timer = setTimeout(() => { void manager.refresh(job.id); }, 15_000); return () => clearTimeout(timer);
  }, [manager, readOnly, state]);
  const open = async (id: string, addToEditor = false) => {
    if (!manager || !scope || readOnly) return;
    const result = await manager.original(id);
    if (result && latest.current.scope === scope && getIdentity() === identity && !latest.current.readOnly) {
      setOutput({ ...result, scope, identity, jobId: id });
      if (addToEditor) onGenerated?.({ id, ...result });
    }
  };
  return <section data-testid="neural-lip-sync-panel" aria-label={t("음성 기반 AI 립싱크", "Audio-driven AI lip sync")} className="grid min-w-0 gap-3 rounded-2xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h4 className="text-base font-bold">{t("음성 기반 AI 립싱크", "Audio-driven AI lip sync")}</h4>
    <p className="text-sm leading-6 text-fg-2">{t("선택한 기준 그림과 음성을 Kling Avatar v2에 보내 말하는 영상을 만듭니다. 입모양 PNG는 필요하지 않아요. 20초·24MiB 이하 음성과 8MiB 이하 이미지를 사용하며, 실제 지원 여부와 결과는 공급자 응답으로 확인합니다.", "Send the selected artwork and audio to Kling Avatar v2 to create a speaking video. Mouth PNGs are not required. Use audio up to 20 seconds/24 MiB and an image up to 8 MiB. Availability and results are confirmed by the provider.")}</p>
    {!apiKey && <p role="status" className="text-sm text-fg-2">{t("통합 AI 설정에서 본인의 fal 키를 연결해 주세요.", "Connect your fal key in AI settings.")} <a href="/settings/ai" className="inline-flex min-h-11 items-center underline">{t("API 키 설정", "API key settings")}</a></p>}
    {readOnly && <p role="status" className="text-sm text-fg-2">{t("현재 원고를 읽거나 입력을 처리하고 있어요. 편집이 준비되면 사용할 수 있어요.", "The document or inputs are being processed. This becomes available when editing is ready.")}</p>}
    <p className="text-sm text-fg-2">{image ? t(`기준 그림 ${image.width}×${image.height}`, `Artwork ${image.width}×${image.height}`) : t("위에서 기준 그림을 선택해 주세요.", "Select the reference artwork above.")} · {audio ? `${audio.name} · ${audio.durationSec.toFixed(2)}s` : t("위에서 음성 파일을 선택해 주세요.", "Select an audio file above.")}</p>
    <label htmlFor={field} className="grid min-w-0 gap-1 text-sm">{t("표정·동작 설명 (선택)", "Expression and movement (optional)")}<textarea id={field} rows={3} maxLength={2000} value={prompt} disabled={disabled} className={FIELD} onChange={(event) => setPrompt(event.currentTarget.value)} /></label>
    <p className="text-sm leading-6 text-fg-2">{t("본인의 fal 계정에 생성 비용이 청구될 수 있어요. 취소 요청은 환불을 보장하지 않습니다. 입력 원본과 접수 기록을 먼저 보관하고, 완료 영상의 실제 음성·파일 해시를 확인한 뒤 이 기기에 저장해요.", "Generation may be billed to your fal account. Requesting cancellation does not guarantee a refund. Original inputs and the submission record are saved first; the completed video is checked for actual audio and file integrity before being stored on this device.")} <a href={NEURAL_LIP_SYNC_DOCS} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">{t("모델·요금 안내", "Model and pricing details")}</a></p>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0" checked={confirmed} disabled={disabled || !apiKey} onChange={(event) => setConsent(event.currentTarget.checked ? { scope, identity, image, audio, prompt } : null)} />{t("선택한 그림·음성의 AI 립싱크 생성 비용을 확인했어요.", "I confirm the generation cost for this artwork and audio.")}</label>
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={disabled || !state.ready || !image || !audio || audio.durationSec > 20 || !confirmed} onClick={() => { if (manager && image && audio) { void manager.start({ image, audio, prompt, costConfirmed: confirmed }, () => latest.current.image === image && latest.current.audio === audio); setConsent(null); } }}>{t("AI 립싱크 생성 요청", "Generate AI lip sync")}</button>{state.busy && <button type="button" className={BUTTON} onClick={() => manager?.stopWaiting()}>{t("현재 대기 중단", "Stop waiting")}</button>}</div>
    {state.error && <p role="alert" className="break-words text-sm">{state.error}</p>}
    {apiKey && !state.ready && !state.busy && <button type="button" className={BUTTON} disabled={readOnly} onClick={() => void manager?.initialize()}>{t("접수 기록 저장·읽기 재시도", "Retry saving and reading receipts")}</button>}
    {state.unsavedReceipts.length > 0 && <div role="alert" className="grid min-w-0 gap-2 rounded-xl border border-line p-3"><p className="text-sm">{t("아래 접수 ID가 아직 기기에 저장되지 않았어요. 탭을 닫기 전에 기록하거나 저장을 재시도해 주세요.", "These request IDs are not yet saved to this device. Record them or retry saving before closing the tab.")}</p>{state.unsavedReceipts.map((receipt) => <p key={receipt.id} className="break-all text-sm">{receipt.requestId}</p>)}<button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager?.initialize()}>{t("접수 기록 저장 재시도", "Retry saving receipts")}</button></div>}
    <p role="status" aria-live="polite" className="text-sm text-fg-2">{state.busy ? t("원본과 공급자 응답을 확인하고 있어요…", "Checking originals and the provider response…") : state.ready && !state.jobs.length ? t("저장한 AI 립싱크 작업이 없어요.", "There are no saved AI lip sync jobs.") : t("저장한 원본은 이 계정·프로젝트에서 다시 열 수 있어요.", "Saved originals can be reopened in this account and project.")}</p>
    <ol className="grid min-w-0 gap-3">{manager && [...state.jobs].reverse().map((job) => <NeuralJobRow key={job.id} job={job} manager={manager} disabled={disabled} onOpen={() => void open(job.id)} onAdd={onGenerated ? () => void open(job.id, true) : undefined} />)}</ol>
    {url && visibleOutput && <div className="grid min-w-0 gap-2"><video ref={player} controls playsInline src={url} className="max-h-96 w-full rounded-xl" aria-label={t("완료 AI 립싱크 영상", "Completed AI lip sync video")}><track kind="captions" label={t("대사 자막 없음", "No dialogue captions")} /></video><a className={`${BUTTON} inline-flex items-center justify-center`} href={url} download={visibleOutput.name} onClick={(event) => { if (readOnly || getIdentity() !== identity || getKey() !== apiKey) event.preventDefault(); }}>{t("AI 립싱크 원본 다운로드", "Download original AI lip sync")}</a></div>}
  </section>;
}
function NeuralJobRow({ job, manager, disabled, onOpen, onAdd }: { readonly job: NeuralLipSyncJob; readonly manager: Manager; readonly disabled: boolean; readonly onOpen: () => void; readonly onAdd?: () => void }) {
  const t = useBilingual("studio.lipSync.neuralJob"); const id = useId(); const [recovery, setRecovery] = useState(""); const label = LABELS[job.state];
  const terminal = ["completed", "failed", "cancelled"].includes(job.state);
  return <li className="grid min-w-0 gap-2 rounded-xl border border-line bg-card p-3">
    <h5 className="break-words text-sm font-semibold">{job.audioName} · {job.durationSec.toFixed(2)}s · {t(label[0], label[1])}</h5>
    <p className="break-words text-sm text-fg-2">{job.prompt === "." ? t("기본 동작", "Default movement") : job.prompt}</p>
    {job.providerRequestId && <p className="text-xs text-fg-2">{t("요청 ID", "Request ID")}: <span className="break-all">{job.providerRequestId}</span></p>}
    <div className="flex flex-wrap gap-2">
      {job.providerRequestId && !terminal && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.refresh(job.id)}>{t("작업 상태 조회", "Check job status")}</button>}
      {job.state === "completed" && <button type="button" className={BUTTON} disabled={disabled} onClick={onOpen}>{t("저장한 영상 열기", "Open saved video")}</button>}
      {job.state === "completed" && onAdd && <button type="button" className={BUTTON} disabled={disabled} onClick={onAdd}>{t("프로젝트 영상 편집에 추가", "Add to project video editor")}</button>}
      {!terminal && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.cancel(job.id)}>{job.state === "prepared" ? t("미접수 준비 취소", "Cancel unsubmitted preparation") : t("공급자 취소 요청", "Request provider cancellation")}</button>}
    </div>
    {!job.providerRequestId && job.state === "submission-unknown" && <div className="grid min-w-0 gap-2"><label htmlFor={id} className="grid min-w-0 gap-1 text-sm">{t("같은 그림·음성의 Kling Avatar 요청 ID", "Kling Avatar request ID for this artwork and audio")}<input id={id} className={FIELD} maxLength={128} value={recovery} disabled={disabled} onChange={(event) => setRecovery(event.currentTarget.value)} /></label><button type="button" className={BUTTON} disabled={disabled || !recovery.trim()} onClick={() => void manager.recover(job.id, recovery.trim())}>{t("요청 ID로 복구", "Recover by request ID")}</button></div>}
    {terminal && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm underline">{t("이 기기의 기록·보관 참조 정리", "Remove this device's record and retention references")}</summary><p className="my-2 text-sm text-fg-2">{t("다운로드한 파일과 공급자 기록은 유지합니다. 이 기기에서는 이 목록을 통해 원본을 다시 열 수 없어요.", "Downloaded files and provider records are retained. The original will no longer be available through this list on this device.")}</p><button type="button" className={BUTTON} disabled={disabled} onClick={() => void manager.remove(job.id)}>{t("이 기록 정리", "Remove this record")}</button></details>}
  </li>;
}
