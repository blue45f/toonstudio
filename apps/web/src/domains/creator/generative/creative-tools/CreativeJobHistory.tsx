import { Clock, Download, RefreshCw, Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { CreativeArtifactGallery } from "./CreativeArtifactGallery";
import type { CreativeLayersHandoff } from "./CreativeLayerTransferActions";
import { CREATIVE_BUTTON, CREATIVE_FIELD } from "./CreativeToolOptions";
import type { createCreativeJobManager } from "./creative-job-manager";
import { creativeModel } from "./creative-provider";
import type { CreativeArtifact } from "./creative-provider-schema";

type Manager = ReturnType<typeof createCreativeJobManager>;
type Snapshot = ReturnType<Manager["getSnapshot"]>;
type Job = Snapshot["jobs"][number];
const STATE_LABELS: Record<Job["state"], readonly [string, string]> = {
  prepared: ["원본 준비", "Prepared"], "submission-unknown": ["접수 확인 필요", "Check submission"],
  queued: ["대기", "Queued"], running: ["생성 중", "Generating"], "cancel-requested": ["취소 확인 중", "Cancellation requested"],
  cancelled: ["취소됨", "Cancelled"], completed: ["결과 저장됨", "Saved"], failed: ["확인 필요", "Failed"],
};

interface Props {
  readonly manager: Manager;
  readonly snapshot: Snapshot;
  readonly onReuse: (artifact: CreativeArtifact) => void;
  readonly onVideo: (artifact: CreativeArtifact, originId: string) => void;
  readonly onLayer: (artifact: CreativeArtifact, stage: "lineart" | "coloring") => void;
  readonly onLayers?: CreativeLayersHandoff | undefined;
  readonly transferKey?: string | undefined;
}

export function CreativeJobHistory({ manager, snapshot, onReuse, onVideo, onLayer, onLayers, transferKey }: Props) {
  const bt = useBilingual("studio.creative.history");
  const [selected, setSelected] = useState<string | null>(null);
  const [artifacts, setArtifacts] = useState<readonly CreativeArtifact[]>([]);
  const [loadedJob, setLoadedJob] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current += 1; }, [manager]);
  const job = snapshot.jobs.find((item) => item.id === selected) ?? snapshot.jobs[0] ?? null;
  const active = job && ["prepared", "submission-unknown", "queued", "running", "cancel-requested"].includes(job.state);

  async function loadArtifacts(item: Job) {
    const revision = ++generation.current; setLoading(true); setError("");
    try {
      const next = await manager.getArtifacts(item.id);
      if (generation.current === revision) { setArtifacts(next); setLoadedJob(item.id); }
    } catch (cause) { if (generation.current === revision) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (generation.current === revision) setLoading(false); }
  }

  async function removeJob(item: Job) {
    const removed = await manager.remove(item.id);
    if (removed) { generation.current += 1; setSelected(null); setArtifacts([]); setLoadedJob(null); setDeleteTarget(null); setLoading(false); }
  }

  return <section aria-label={bt("제작 작업과 결과", "Creative jobs and results")} className="min-w-0 space-y-4 rounded-3xl border border-line bg-card p-4 sm:p-5">
    <h2 className="flex items-center gap-2 text-lg font-bold text-fg"><Clock size={19} aria-hidden="true" />{bt("작업과 결과", "Jobs and results")}</h2>
    {!snapshot.ready ? <p role="status" className="text-sm text-fg-2">{bt("저장된 작업을 읽는 중…", "Loading saved jobs…")}</p>
      : !job ? <p className="rounded-2xl border border-dashed border-line p-6 text-sm leading-6 text-fg-2">{bt("완료된 이미지와 영상이 여기에 모여요. 생성 작업과 원본은 이 브라우저에 저장돼요.", "Completed images and videos appear here. Jobs and source files are saved in this browser.")}</p> : <>
        <label className="grid gap-1.5 text-xs font-semibold text-fg-2">{bt("저장된 작업 선택", "Select a saved job")}
          <select className={CREATIVE_FIELD} value={job.id} onChange={(event) => { generation.current += 1; setSelected(event.target.value); setArtifacts([]); setLoadedJob(null); setRequestId(""); setError(""); setLoading(false); setDeleteTarget(null); }}>
            {snapshot.jobs.map((item) => <option key={item.id} value={item.id}>{bt(...STATE_LABELS[item.state])} · {item.prompt.slice(0, 42) || creativeModel(item.operation).label} · {new Date(item.createdAt).toLocaleString()}</option>)}
          </select>
        </label>
        <p role="status" className="rounded-xl bg-panel p-3 text-sm font-semibold text-fg">{bt(...STATE_LABELS[job.state])}</p>
        {job.error ? <p role="alert" className="text-sm leading-6 text-fg [overflow-wrap:anywhere]">{job.error}</p> : null}
        <p className="text-xs leading-5 text-fg-3">{creativeModel(job.operation).label} · {job.artifactCount}{bt("개 결과", " outputs")}</p>
        <div className="flex flex-wrap gap-2">
          {job.providerRequestId && active ? <button type="button" className={CREATIVE_BUTTON} disabled={snapshot.busy} onClick={() => void manager.refresh(job.id)}><RefreshCw size={15} aria-hidden="true" />{bt("상태 확인", "Check status")}</button> : null}
          {active && job.state !== "cancel-requested" ? <button type="button" className={CREATIVE_BUTTON} onClick={() => void manager.cancel(job.id)}><Square size={15} aria-hidden="true" />{bt("취소 요청", "Request cancellation")}</button> : null}
          {job.state === "completed" ? <button type="button" className={CREATIVE_BUTTON} disabled={loading} onClick={() => void loadArtifacts(job)}><Download size={15} aria-hidden="true" />{loading ? bt("불러오는 중…", "Loading…") : bt("저장된 결과 열기", "Open saved outputs")}</button> : null}
          {!active ? <button type="button" className={CREATIVE_BUTTON} disabled={snapshot.busy} onClick={() => setDeleteTarget(job.id)}><Trash2 size={15} aria-hidden="true" />{bt("작업 지우기", "Delete job")}</button> : null}
        </div>
        {(job.state === "submission-unknown" || job.state === "cancel-requested") && !job.providerRequestId ? <form className="grid gap-2 rounded-xl border border-line bg-panel p-3" onSubmit={(event) => { event.preventDefault(); void manager.recover(job.id, requestId.trim()); }}>
          <p className="text-xs leading-5 text-fg-2">{bt("공급자가 접수했는지 확인되지 않았어요. 중복 결제를 피하도록 자동 재제출하지 않아요. Fal 기록의 요청 ID를 연결하면 이어서 확인할 수 있어요.", "Submission is uncertain. Nothing is resubmitted automatically. Enter the request ID from your Fal history to recover the existing job.")}</p>
          <a href="https://fal.ai/dashboard/requests" target="_blank" rel="noreferrer" className="min-h-11 py-2 text-xs text-accent underline">{bt("Fal 요청 기록", "Fal request history")}</a>
          <label className="grid gap-1 text-xs text-fg-2">{bt("기존 요청 ID", "Existing request ID")}<input className={CREATIVE_FIELD} value={requestId} maxLength={160} onChange={(event) => setRequestId(event.target.value)} /></label>
          <button type="submit" className={CREATIVE_BUTTON} disabled={snapshot.busy || !requestId.trim()}>{bt("기존 작업 연결", "Recover existing job")}</button>
        </form> : null}
        {deleteTarget === job.id ? <div className="grid gap-2 rounded-xl border border-line p-3" role="group" aria-label={bt("작업 삭제 확인", "Confirm job deletion")}>
          <p className="text-xs leading-5 text-fg-2">{bt("이 브라우저의 원본·결과·작업 기록을 지워요. 필요한 파일을 다운로드했는지 확인해 주세요.", "This deletes the job, sources and outputs from this browser. Download any files you need first.")}</p>
          <div className="flex gap-2"><button type="button" className={CREATIVE_BUTTON} onClick={() => void removeJob(job)} disabled={snapshot.busy}>{bt("파일과 기록 지우기", "Delete files and record")}</button><button type="button" className={CREATIVE_BUTTON} onClick={() => setDeleteTarget(null)}>{bt("돌아가기", "Keep job")}</button></div>
        </div> : null}
        {loadedJob === job.id ? <CreativeArtifactGallery artifacts={artifacts} originId={job.providerRequestId ?? job.id} onReuse={onReuse} onVideo={onVideo} onLayer={onLayer} onLayers={onLayers} transferKey={transferKey} /> : null}
      </>}
    {error ? <p role="alert" className="text-sm text-fg">{error}</p> : null}
  </section>;
}
