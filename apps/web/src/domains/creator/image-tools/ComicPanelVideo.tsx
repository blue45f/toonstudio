import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isShareCancellation } from "@/shared/lib/share";
import { changeKeeper, keeperKey, readKeeper, shareableVideo, subscribeKeeper } from "./comic-video-keeper";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { loadStudioFalApiKey } from "../ai/studio-lora-fal";
import { studioLoraAccountScope } from "../ai/studio-lora-job-scope";
import { generatedVideoEngine, type GeneratedVideoProviderJob } from "../generative/generated-video-provider";
import { createGeneratedVideoProviderManager, type GeneratedVideoProviderSnapshot } from "../generative/generated-video-provider-manager";
import { ComicVideoDirections } from "./ComicVideoDirections";

interface Props {
  readonly source: { dataUrl: string; width: number; height: number } | null;
  readonly disabled: boolean;
  readonly ownerId: string;
  readonly projectId: string;
  readonly apiKey: string;
}

type Manager = ReturnType<typeof createGeneratedVideoProviderManager>;
type Original = NonNullable<Awaited<ReturnType<Manager["original"]>>>;
const idle: GeneratedVideoProviderSnapshot = { jobs: [], busy: false, ready: false, error: "" };
const empty = () => idle;
const noSubscribe = () => () => undefined;
const button = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const field = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent";
const labels = {
  prepared: ["접수 준비 중", "Prepared"], "submission-unknown": ["접수 확인 필요", "Submission uncertain"],
  queued: ["대기 중", "Queued"], running: ["생성 중", "Generating"], "cancel-requested": ["취소 요청됨", "Cancellation requested"],
  cancelled: ["취소 완료", "Cancelled"], completed: ["원본 저장 완료", "Original saved"], failed: ["작업 실패", "Failed"],
} as const;
const pending = (job: GeneratedVideoProviderJob) => ["queued", "running", "cancel-requested"].includes(job.state);
const uncertain = (job: GeneratedVideoProviderJob) => job.state === "submission-unknown" || job.state === "prepared";

function VideoPreview({ original, current }: { readonly original: Original; readonly current: () => boolean }) {
  const bt = useBilingual("studio.comic.panelVideo");
  const [url, setUrl] = useState("");
  useEffect(() => {
    const href = URL.createObjectURL(original.blob);
    setUrl(href);
    return () => URL.revokeObjectURL(href);
  }, [original.blob]);
  return url ? <div className="grid min-w-0 gap-2">
    <video controls playsInline muted preload="metadata" src={url} aria-label={bt("생성한 영상", "Generated video")}
      className="max-h-96 w-full rounded-lg bg-black object-contain" />
    <a className={button + " inline-flex items-center justify-center"} href={url} download={original.name} onClick={e => { if (!current()) e.preventDefault(); }}>
      {bt("영상 원본 다운로드", "Download original video")}
    </a>
  </div> : null;
}

function KeeperActions({ original, current, disabled, id, group, chosen }: {
  original: Original; current: () => boolean; disabled: boolean; id: string; group: string; chosen: string | null;
}) {
  const bt = useBilingual("studio.comic.panelVideo");
  const selected = chosen === id;
  const file = useMemo(() => selected ? shareableVideo(original.blob) : null, [original.blob, selected]);
  const sharing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  function choose() {
    if (disabled || sharing.current || !current()) return;
    setNotice(changeKeeper(group, chosen, selected ? null : id) ? ""
      : bt("대표 영상 선택을 저장하지 못했어요. 기기 저장 설정과 다른 창의 선택을 확인해 주세요.",
        "Could not save your pick. Check device storage and selections in other tabs."));
  }
  async function share() {
    if (!file || disabled || sharing.current || !current() || readKeeper(group) !== id) return;
    sharing.current = true;
    setBusy(true);
    setNotice("");
    try {
      await navigator.share({ files: [file] });
      if (current()) setNotice(bt("선택한 앱에서 영상 파일을 확인하세요.", "Check the video in the app you chose."));
    } catch (error) {
      if (current()) setNotice(isShareCancellation(error)
        ? bt("공유를 취소했어요.", "Sharing cancelled.")
        : bt("공유를 열지 못했어요. 원본을 내려받아 보세요.", "Could not open sharing. Download the original instead."));
    } finally {
      sharing.current = false;
      setBusy(false);
    }
  }
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={selected} className={button} disabled={disabled || busy} onClick={choose}>
        {selected ? bt("대표 영상 해제", "Clear pick") : bt("이 그림의 대표 영상으로 선택", "Pick for this image")}
      </button>
      {file && <button type="button" className={button} disabled={disabled || busy} onClick={() => void share()}>
        {bt("영상 파일 공유", "Share video file")}
      </button>}
    </div>
    <p className="text-fg-2">{selected && !file
      ? bt("이 기기에서는 원본을 내려받아 공유하세요.", "Download the original to share it on this device.")
      : bt("선택은 이 기기에만 저장되며 작품에 공개되지 않아요.", "Your pick stays on this device and is not published.")}</p>
    <p role="status">{notice}</p>
  </div>;
}

function VideoTake({ job, manager, disabled, current }: {
  readonly current: () => boolean;
  readonly job: GeneratedVideoProviderJob;
  readonly manager: Manager;
  readonly disabled: boolean;
}) {
  const bt = useBilingual("studio.comic.panelVideo");
  const [requestId, setRequestId] = useState("");
  const [original, setOriginal] = useState<Original | null>(null);
  const label = labels[job.state];
  const group = useMemo(() => keeperKey(job), [job]);
  const chosen = useSyncExternalStore(subscribeKeeper, () => readKeeper(group), () => null);
  return <li className="grid min-w-0 gap-2 rounded-xl border border-line p-3">
    <strong>{generatedVideoEngine(job.engine).label} · {job.durationSec}s · {bt(label[0], label[1])}</strong>
    {chosen === job.id && <strong className="text-accent">{bt("대표 영상", "Selected take")}</strong>}
    <p className="whitespace-pre-wrap text-sm text-fg-2">{job.prompt}</p>
    {job.providerRequestId && <p className="text-xs text-fg-2">{bt("요청 ID", "Request ID")} · {job.providerRequestId}</p>}
    {original && current() && <>
      <VideoPreview original={original} current={current} />
      {group && <KeeperActions original={original} current={current} disabled={disabled} id={job.id} group={group} chosen={chosen} />}
    </>}
    <div className="flex flex-wrap gap-2">
      {job.state === "completed" && <button className={button} type="button" disabled={disabled}
        onClick={async () => setOriginal(original ? null : await manager.original(job.id))}>
        {original ? bt("미리보기 닫기", "Close preview") : bt("영상을 보고 내려받기", "Preview and download")}
      </button>}
      {pending(job) && <>
        <button className={button} type="button" disabled={disabled}
          onClick={() => void manager.refresh(job.id)}>{bt("상태 조회", "Check status")}</button>
        {job.state !== "cancel-requested" && <button className={button} type="button" disabled={disabled}
          onClick={() => void manager.cancel(job.id)}>{bt("공급자에 취소 요청", "Request cancellation")}</button>}
      </>}
    </div>
    {uncertain(job) && <fieldset disabled={disabled} className="grid min-w-0 gap-2">
      <p>{bt("다시 접수하지 않습니다. fal 작업 내역에서 이 영상의 요청 ID를 찾아 입력하세요.",
        "No automatic resubmission. Enter the request ID for this video from your fal history.")}</p>
      <label>{bt("복구할 요청 ID", "Request ID for recovery")}
        <input className={field} value={requestId} maxLength={128} autoComplete="off" onChange={event => setRequestId(event.target.value)} />
      </label>
      <button className={button} type="button" disabled={!/^[A-Za-z0-9_-]{1,128}$/u.test(requestId.trim())}
        onClick={() => void manager.recover(job.id, job.engine, requestId.trim())}>{bt("요청 ID로 복구", "Recover by request ID")}</button>
      {job.state === "prepared" && <button className={button} type="button"
        onClick={() => void manager.closePrepared(job.id)}>{bt("미접수 준비 기록 닫기", "Close unsubmitted preparation")}</button>}
    </fieldset>}
  </li>;
}

export default function ComicPanelVideo({ source, disabled, ownerId, projectId, apiKey }: Props) {
  const bt = useBilingual("studio.comic.panelVideo");
  const [auth] = useState(captureStudioComicAuthScope);
  const [manager, setManager] = useState<Manager | null>(null);
  const snapshot = useSyncExternalStore(manager?.subscribe ?? noSubscribe, manager?.getSnapshot ?? empty, empty);
  const [engine, setEngine] = useState<"kling" | "seedance">("kling");
  const [prompt, setPrompt] = useState("");
  const [approvedImage, setApprovedImage] = useState<Props["source"]>(null);
  const confirmed = Boolean(source && approvedImage === source);
  const fallback = bt("원본 구도와 인물의 외형을 유지하며 카메라가 천천히 다가갑니다.",
    "Slowly push in while keeping the original composition and character appearance.");
  const aspect = source && source.height > source.width ? "9:16" : "16:9";
  const connected = Boolean(apiKey) && (auth.userId ?? "local") === ownerId;
  const locked = disabled || snapshot.busy;
  const unresolved = snapshot.jobs.some(job => uncertain(job) || pending(job));
  const ready = connected && manager && source && snapshot.ready && !locked && !unresolved;
  const changeDirection = (value: string) => { setPrompt(value); setApprovedImage(null); };

  // 기존 작업 원장과 접수 잠금을 쓰되, 원고 전용 기록을 다른 영상 편집기와 분리한다.
  useEffect(() => {
    if (!connected) return;
    const scope = JSON.stringify(["comic-panel", auth.userId, projectId, studioLoraAccountScope(apiKey, ownerId)]);
    const next = createGeneratedVideoProviderManager({
      scope, apiKey,
      isCurrent: () => studioComicAuthScopeIsCurrent(auth) && loadStudioFalApiKey() === apiKey,
    });
    setManager(next);
    void next.initialize();
    return () => next.dispose();
  }, [apiKey, auth, connected, ownerId, projectId]);

  // 재진입 시에는 접수 번호가 있는 작업의 상태만 조회한다. 새 유료 요청은 클릭 시에만 보낸다.
  useEffect(() => {
    if (!manager || !snapshot.ready || snapshot.busy || snapshot.error) return;
    const job = snapshot.jobs.find(item => pending(item) && item.providerRequestId);
    if (!job) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void manager.refresh(job.id);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [manager, snapshot]);

  function submit() {
    setApprovedImage(null);
    if (!ready || !manager || !source || !confirmed || !studioComicAuthScopeIsCurrent(auth) || loadStudioFalApiKey() !== apiKey) return;
    void manager.start({
      engine, image: source.dataUrl, prompt: prompt.trim() || fallback, durationSec: 5,
      generateAudio: false, aspect, resolution: engine === "kling" ? "provider-default" : "720p", costConfirmed: confirmed,
    });
  }

  return <section className="grid min-w-0 gap-3 text-sm" aria-label={bt("한 컷 영상", "Single-panel video")}>
    {!source && <p role="status">{bt("위에서 원본을 올리거나 원고의 컷을 선택하세요.", "Upload a source image or select a panel above.")}</p>}
    <ComicVideoDirections disabled={locked} prompt={prompt} onChange={changeDirection} />
    <label className="grid min-w-0 gap-1">{bt("연출 지시 (선택)", "Direction (optional)")}
      <textarea className={field} rows={3} disabled={locked} value={prompt} maxLength={2000}
        placeholder={fallback} onChange={event => changeDirection(event.target.value)} />
    </label>
    {!prompt.trim() && <p className="text-xs text-fg-2">{bt("입력란이 비면 표시된 기본 연출 지시를 보냅니다.", "Leave the field empty to use the default direction shown above.")}</p>}
    <label className="grid min-w-0 gap-1">{bt("영상 모델", "Video model")}
      <select className={field} value={engine} disabled={locked} onChange={event => {
        setEngine(event.target.value === "seedance" ? "seedance" : "kling"); setApprovedImage(null);
      }}>
        <option value="kling">{generatedVideoEngine("kling").label} · {bt("원본 비율", "Source ratio")}</option>
        <option value="seedance">{generatedVideoEngine("seedance").label} · 720p · {aspect}</option>
      </select>
    </label>
    <p className="text-fg-2">{bt("5초 무음 영상 한 편을 만듭니다. 원본과 작업 기록은 이 기기에 저장합니다. 요청을 취소해도 요금이 발생할 수 있습니다.",
      "Create one silent 5-second clip. Originals and job history stay on this device. Cancelled jobs may still incur charges.")}{" "}
      <a className="inline-flex min-h-11 items-center underline" href={generatedVideoEngine(engine).docs} target="_blank" rel="noreferrer">
        {bt("공급자 요금과 조건", "Provider pricing and terms")}
      </a>
    </p>
    {!connected && <a href="/settings/ai" className={button}>{bt("개인 fal 키 연결하기", "Connect your fal key")}</a>}
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" className="size-5 shrink-0" disabled={!ready} checked={confirmed} onChange={event => setApprovedImage(event.target.checked ? source : null)} />
      {bt("원본 이미지와 연출 지시를 fal에 전송하고 내 계정으로 결제하는 데 동의합니다.",
        "I agree to send the source image and direction to fal and pay through my account.")}
    </label>
    <button type="button" className={button} disabled={!ready || !confirmed} onClick={submit}>
      {bt("5초 영상 생성", "Generate 5-second video")}
    </button>
    {snapshot.error && <p role="alert">{snapshot.error}</p>}
    {manager && <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{bt("이 원고의 한 컷 영상 기록", "Single-panel videos for this manuscript")}</h4>
        <button className={button} type="button" disabled={locked} onClick={() => void manager.initialize()}>
          {bt("기록 다시 읽기", "Reload history")}
        </button>
      </div>
      <p role="status" aria-live="polite">
        {snapshot.busy ? bt("작업을 처리하고 있습니다.", "Processing job.")
          : !snapshot.ready && !snapshot.error ? bt("기록을 읽고 있습니다.", "Loading history.")
          : unresolved ? bt("진행 중인 작업이나 접수 여부를 확인한 뒤 새 영상을 만들 수 있습니다.", "Resolve pending or uncertain jobs before creating another video.")
          : snapshot.ready && !snapshot.jobs.length ? bt("저장된 영상이 없습니다.", "No saved videos.") : ""}
      </p>
      <ol className="grid min-w-0 gap-2">
        {[...snapshot.jobs].reverse().map(job => <VideoTake key={job.id} job={job} manager={manager} disabled={locked}
          current={() => studioComicAuthScopeIsCurrent(auth) && loadStudioFalApiKey() === apiKey} />)}
      </ol>
    </div>}
  </section>;
}
