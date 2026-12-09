import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import {
  GENERATED_VIDEO_LIMITS, canJoinGeneratedVideoClips, defaultGeneratedVideoEdit,
  generatedVideoDuration, joinGeneratedVideoClips, splitGeneratedVideoClip,
  validateGeneratedVideoSequence, type EditableGeneratedClip, type GeneratedVideoEdit,
} from "./generated-video-edit";
import { GeneratedClipAudioEditor } from "./GeneratedClipAudioEditor";
import { GeneratedClipCaptionEditor } from "./GeneratedClipCaptionEditor";
import { GeneratedVideoOutputPreview } from "./GeneratedVideoOutputPreview";
import { generatedVideoAudioPcmBudget, generatedVideoAudioSourcePcmBytes, validateGeneratedVideoAudioTracks, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";

export interface IncomingGeneratedVideo {
  readonly id: string;
  readonly blob: Blob;
  readonly name: string;
}

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function downloadVideo(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename;
  document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}

export function GeneratedClipEditor({ incoming, onExportProgress }: { readonly incoming?: IncomingGeneratedVideo; readonly onExportProgress?: (value: number | null) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const work = useRef<AbortController | null>(null);
  const seenIncoming = useRef<string | null>(null);
  const [clips, setClips] = useState<readonly EditableGeneratedClip[]>([]);
  const [loading, setLoading] = useState<"import" | "export" | "audio-import" | "audio-mix" | null>(null);
  const [audioTracks, setAudioTracks] = useState<readonly GeneratedVideoAudioTrack[]>([]);
  const [includeAudio, setIncludeAudio] = useState(false);
  const [audioPreview, setAudioPreview] = useState<Blob | null>(null);
  const [captions, setCaptions] = useState<readonly GeneratedVideoCaption[]>([]);
  const [output, setOutput] = useState<{ blob: Blob; format: "webm" | "mp4"; hasAudio: boolean; captions: readonly GeneratedVideoCaption[] } | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const busy = loading !== null;
  const totalSec = clips.reduce((sum, clip) => sum + generatedVideoDuration(clip.edit), 0);
  const outputSec = Math.round(Math.ceil(totalSec * 24 - 0.000001) * 1_000_000 / 24) / 1_000_000;
  let audioValidation = "";
  if (audioTracks.length) {
    try { validateGeneratedVideoAudioTracks(audioTracks, outputSec); }
    catch (cause) { audioValidation = cause instanceof Error ? cause.message : t("studio.videoEdit.audioInvalid", "오디오 배치를 확인해 주세요."); }
  }
  useLayoutEffect(() => () => { work.current?.abort(); work.current = null; }, []);

  const importSources = useCallback(async (sources: readonly { blob: Blob; name: string }[]) => {
    if (!sources.length) return;
    if (clips.length + sources.length > GENERATED_VIDEO_LIMITS.maxClips) { setError(t("studio.videoEdit.maxClips", "영상 편집은 최대 8개 구간을 지원해요.")); return; }
    work.current?.abort();
    const controller = new AbortController(); work.current = controller;
    setLoading("import"); setError(""); setNotice("");
    try {
      const { probeGeneratedVideo } = await import("./generated-video-media");
      const added: EditableGeneratedClip[] = [];
      for (const source of sources) {
        const metadata = await probeGeneratedVideo(source.blob, controller.signal);
        if (work.current !== controller || controller.signal.aborted) return;
        added.push({ id: crypto.randomUUID(), blob: source.blob, name: source.name, caption: "", source: metadata, edit: defaultGeneratedVideoEdit(metadata.durationSec) });
      }
      const next = [...clips, ...added]; validateGeneratedVideoSequence(next);
      if (work.current !== controller || controller.signal.aborted) return;
      setClips(next);
      setAudioPreview(null); setOutput(null);
      setNotice(t("studio.videoEdit.imported", "원본 영상을 가져왔어요. 편집해도 원본 파일은 바뀌지 않아요."));
    } catch (cause) {
      if (work.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.videoEdit.importFailed", "영상 원본을 읽지 못했어요."));
    } finally {
      if (work.current === controller) { work.current = null; setLoading(null); }
    }
  }, [clips, t]);

  useEffect(() => {
    if (!incoming || loading || incoming.id === seenIncoming.current) return;
    seenIncoming.current = incoming.id;
    void importSources([incoming]);
  }, [incoming, loading, importSources]);

  const replaceClips = (next: readonly EditableGeneratedClip[]) => {
    if (busy) return;
    try { if (next.length) validateGeneratedVideoSequence(next); setClips(next); setAudioPreview(null); setOutput(null); setError(""); setNotice(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.editFailed", "편집 값을 확인해 주세요.")); }
  };

  const editClip = (id: string, patch: Partial<Pick<EditableGeneratedClip, "caption" | "edit">>) => replaceClips(clips.map((clip) => clip.id === id ? { ...clip, ...patch } : clip));
  const move = (index: number, offset: number) => {
    const target = index + offset; const first = clips[index]; const second = clips[target];
    if (!first || !second) return;
    const next = [...clips]; next[index] = second; next[target] = first; replaceClips(next);
  };
  const split = (index: number, at: number) => {
    try {
      const clip = clips[index]; if (!clip) return;
      const pieces = splitGeneratedVideoClip(clip, at, crypto.randomUUID());
      replaceClips([...clips.slice(0, index), ...pieces, ...clips.slice(index + 1)]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.splitFailed", "구간을 나누지 못했어요.")); }
  };
  const join = (index: number) => {
    try {
      const first = clips[index]; const second = clips[index + 1]; if (!first || !second) return;
      replaceClips([...clips.slice(0, index), joinGeneratedVideoClips(first, second), ...clips.slice(index + 2)]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.joinFailed", "구간을 합치지 못했어요.")); }
  };

  const importAudio = async (files: readonly File[]) => {
    if (busy || !files.length) return;
    if (audioTracks.length + files.length > 4) { setError(t("studio.videoEdit.maxAudio", "대사·효과음은 최대 4개까지 배치할 수 있어요.")); return; }
    if (!outputSec) { setError(t("studio.videoEdit.videoFirst", "영상 파일을 먼저 가져와 주세요.")); return; }
    const controller = new AbortController(); work.current = controller;
    setLoading("audio-import"); setError(""); setNotice("");
    try {
      const { readGeneratedVideoAudio } = await import("./generated-video-audio");
      const next = [...audioTracks];
      for (const file of files) {
        next.push(await readGeneratedVideoAudio(file, controller.signal));
        if (work.current !== controller || controller.signal.aborted) return;
        generatedVideoAudioPcmBudget(generatedVideoAudioSourcePcmBytes(next), outputSec);
      }
      if (work.current !== controller || controller.signal.aborted) return;
      setAudioTracks(next); setAudioPreview(null); setOutput(null);
      setNotice(t("studio.videoEdit.audioImported", "오디오 원본을 가져왔어요. 시간 범위와 음량을 조절한 뒤 ‘첨부 오디오 포함’을 켜 주세요."));
    } catch (cause) {
      if (work.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.videoEdit.audioImportFailed", "오디오 파일을 읽지 못했어요. 이전 원본은 그대로 있어요."));
    } finally { if (work.current === controller) { work.current = null; setLoading(null); } }
  };
  const changeAudio = (next: readonly GeneratedVideoAudioTrack[]) => {
    if (busy) return;
    try {
      // 제거는 다른 미완성 배치가 있어도 가능해야 원본 메모리를 해제할 수 있다.
      if (next.length >= audioTracks.length) {
        for (const track of next) if (!audioTracks.includes(track)) validateGeneratedVideoAudioTracks([track], outputSec);
        generatedVideoAudioPcmBudget(generatedVideoAudioSourcePcmBytes(next), outputSec);
      }
      setAudioTracks(next); setAudioPreview(null); setOutput(null); setError(""); setNotice("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.audioInvalid", "오디오 배치를 확인해 주세요.")); }
  };
  const previewAudio = async () => {
    if (busy || !audioTracks.length) return;
    const controller = new AbortController(); work.current = controller;
    setLoading("audio-mix"); setError(""); setNotice(""); setAudioPreview(null);
    try {
      const { mixGeneratedVideoAudio, generatedVideoAudioWave } = await import("./generated-video-audio");
      const mix = await mixGeneratedVideoAudio(audioTracks, outputSec, controller.signal);
      if (work.current !== controller || controller.signal.aborted) return;
      setAudioPreview(generatedVideoAudioWave(mix));
      setNotice(mix.clippedSampleCount > 0 ? t("studio.videoEdit.clippedAudio", "겹친 오디오가 최대 음량을 넘어 일부 표본이 포화됐어요. 음량을 낮춰 다시 혼합할 수 있어요.") : t("studio.videoEdit.mixReady", "현재 배치와 음량의 혼합 오디오를 준비했어요."));
    } catch (cause) {
      if (work.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.videoEdit.mixFailed", "혼합 오디오를 만들지 못했어요."));
    } finally { if (work.current === controller) { work.current = null; setLoading(null); } }
  };
  const changeCaptions = (next: readonly GeneratedVideoCaption[]) => {
    if (busy) return;
    try {
      if (next.length >= captions.length && next.length) {
        for (const cue of next) if (!captions.includes(cue)) validateGeneratedVideoCaptions([cue], outputSec);
        validateGeneratedVideoCaptions(next, Math.max(outputSec, ...next.map((cue) => cue.endSec)));
      }
      setCaptions(next); setOutput(null); setError(""); setNotice("");
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.captionInvalid", "전체 자막의 시간을 확인해 주세요.")); }
  };
  const exportVideo = async (format: "webm" | "mp4") => {
    if (busy || !clips.length) return;
    const controller = new AbortController(); work.current = controller;
    setLoading("export"); setProgress(0); onExportProgress?.(0); setError(""); setNotice("");
    try {
      const { exportGeneratedClips } = await import("./generated-video-export");
      if (work.current !== controller || controller.signal.aborted) return;
      let clipped = 0;
      const blob = await exportGeneratedClips(clips, controller.signal, (value) => {
        if (work.current === controller && !controller.signal.aborted) { setProgress(value); onExportProgress?.(value); }
      }, { format, includeAudio, audioTracks, captions, onAudioMixed: (count) => { clipped = count; } });
      if (work.current !== controller || controller.signal.aborted) return;
      downloadVideo(blob, `toonstudio-edited-video.${format}`);
      setOutput({ blob, format, hasAudio: includeAudio, captions });
      setNotice(`${t("studio.videoEdit.downloadStarted", "편집 영상 다운로드를 시작했어요.")} ${format.toUpperCase()} · ${includeAudio ? t("studio.videoEdit.withAudio", "첨부 오디오 포함") : t("studio.videoEdit.silent", "무음")}${clipped ? ` · ${t("studio.videoEdit.clippedAudio", "겹친 오디오가 최대 음량을 넘어 일부 표본이 포화됐어요. 음량을 낮춰 다시 혼합할 수 있어요.")}` : ""}`);
    } catch (cause) {
      if (work.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.videoEdit.exportFailed", "영상 파일을 출력하지 못했어요. 원본은 그대로 있어요."));
    } finally {
      if (work.current === controller) { work.current = null; setLoading(null); onExportProgress?.(null); }
    }
  };
  const cancel = () => { work.current?.abort(); work.current = null; setLoading(null); onExportProgress?.(null); setNotice(t("studio.videoEdit.canceled", "작업을 취소했어요. 원본과 편집 구간은 그대로 있어요.")); };

  return (
    <section data-testid="generated-clip-editor" aria-label={t("studio.videoEdit.title", "영상 편집")} className="min-w-0 space-y-4 rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6">
      <h2 className="text-xl font-bold">{t("studio.videoEdit.title", "영상 편집")}</h2>
      <p className="text-sm leading-6 text-fg-2">{t("studio.videoEdit.intro", "MP4·WebM 원본을 가져와 자르고 나누고 순서를 바꿉니다. 파일당 최대 30초·64 MiB, 최대 8개 구간, 편집 후 전체 길이 4분까지 지원해요.")}</p>
      <p className="text-sm leading-6 text-fg-2">{t("studio.videoEdit.outputNotice", "출력은 832×480·24fps WebM 또는 지원 브라우저의 H.264 MP4입니다. 길이는 1/24초 단위로 올림하며 원본 비율은 여백으로 보존합니다. 기본은 무음이며 별도 오디오를 붙일 수 있어요. 역재생·속도·페이드는 영상에만 적용됩니다. 출력 중에는 탭을 열어 두세요. 편집 내용은 현재 탭에만 있어요.")}</p>
      <input ref={input} type="file" accept="video/mp4,video/webm,.mp4,.webm" multiple hidden aria-label={t("studio.videoEdit.fileInput", "편집할 영상 파일")} onChange={(event) => {
        const files = Array.from(event.target.files ?? []); event.target.value = "";
        void importSources(files.map((file) => ({ blob: file, name: file.name })));
      }} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy || clips.length >= 8} onClick={() => input.current?.click()}>{t("studio.videoEdit.import", "영상 파일 가져오기")}</button>
        <button type="button" className={BUTTON} disabled={busy || !clips.length} onClick={() => void exportVideo("webm")}>{t("studio.videoEdit.export", "편집 영상 WebM 내보내기")}</button>
        <button type="button" className={BUTTON} disabled={busy || !clips.length} onClick={() => void exportVideo("mp4")}>{t("studio.videoEdit.exportMp4", "편집 영상 MP4 내보내기")}</button>
        {busy && <button type="button" className={BUTTON} onClick={cancel}>{t("studio.videoEdit.cancel", "영상 작업 취소")}</button>}
      </div>
      <p className="text-sm text-fg-2">{clips.length}{t("studio.videoEdit.segmentCount", "개 구간")} · {outputSec.toFixed(3)}{t("studio.videoEdit.seconds", "초")}</p>
      <div role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{loading === "import" ? t("studio.videoEdit.reading", "원본의 실제 길이와 프레임을 읽고 있어요.") : loading === "export" ? `${t("studio.videoEdit.exporting", "실제 프레임·오디오 출력 중")} ${Math.round(progress * 100)}%` : loading === "audio-import" ? t("studio.videoEdit.readingAudio", "실제 오디오를 해독하고 있어요.") : loading === "audio-mix" ? t("studio.videoEdit.mixingAudio", "배치한 오디오를 혼합하고 있어요.") : notice}</div>
      {error && <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm text-fg">{error}</p>}
      {!clips.length && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">{t("studio.videoEdit.empty", "생성 서버에 연결하지 않아도 기기의 영상 파일을 가져와 편집할 수 있어요.")}</p>}
      <GeneratedClipAudioEditor tracks={audioTracks} captions={captions} busy={busy} includeAudio={includeAudio} canPreview={!!clips.length && !!audioTracks.length && !audioValidation} preview={audioPreview} validationMessage={audioValidation} onImport={(files) => void importAudio(files)} onChange={changeAudio} onToggleAudio={() => { setIncludeAudio(!includeAudio); setOutput(null); }} onPreview={() => void previewAudio()} />
      <GeneratedClipCaptionEditor cues={captions} durationSec={outputSec} busy={busy} onChange={changeCaptions} />
      {output && <GeneratedVideoOutputPreview output={output} />}
      <ol className="min-w-0 space-y-4">
        {clips.map((clip, index) => {
          const next = clips[index + 1];
          return <GeneratedClipRow key={`${clip.id}:${clip.edit.startSec}:${clip.edit.endSec}:${clip.edit.speed}`} clip={clip} index={index} busy={busy} canMoveDown={index < clips.length - 1} canSplit={clips.length < 8} canJoin={next ? canJoinGeneratedVideoClips(clip, next) : false}
            onEdit={(patch) => editClip(clip.id, patch)} onMove={(offset) => move(index, offset)} onSplit={(at) => split(index, at)} onJoin={() => join(index)} onRemove={() => replaceClips(clips.filter((entry) => entry.id !== clip.id))} />;
        })}
      </ol>
      {clips.length > 1 && <p className="text-sm text-fg-2">{t("studio.videoEdit.joinRule", "합치기는 같은 원본의 연속 구간이고 속도·방향·자막이 같은 경우에만 가능합니다.")}</p>}
    </section>
  );
}

function GeneratedClipRow({ clip, index, busy, canMoveDown, canSplit, canJoin, onEdit, onMove, onSplit, onJoin, onRemove }: {
  readonly clip: EditableGeneratedClip; readonly index: number; readonly busy: boolean;
  readonly canMoveDown: boolean; readonly canSplit: boolean; readonly canJoin: boolean;
  readonly onEdit: (patch: Partial<Pick<EditableGeneratedClip, "caption" | "edit">>) => void;
  readonly onMove: (offset: number) => void; readonly onSplit: (at: number) => void;
  readonly onJoin: () => void; readonly onRemove: () => void;
}) {
  const t = useT(); const id = useId();
  const [url, setUrl] = useState("");
  const [start, setStart] = useState(String(clip.edit.startSec));
  const [end, setEnd] = useState(String(clip.edit.endSec));
  const [speed, setSpeed] = useState(String(clip.edit.speed));
  const [splitAt, setSplitAt] = useState((generatedVideoDuration(clip.edit) / 2).toFixed(2));
  useEffect(() => { const next = URL.createObjectURL(clip.blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [clip.blob]);
  const apply = () => {
    const duration = (Number(end) - Number(start)) / Number(speed);
    const edit: GeneratedVideoEdit = { ...clip.edit, startSec: Number(start), endSec: Number(end), speed: Number(speed), fadeInSec: Math.min(clip.edit.fadeInSec, duration / 2), fadeOutSec: Math.min(clip.edit.fadeOutSec, duration / 2) };
    onEdit({ edit });
  };
  const fade = clip.edit.fadeInSec > 0 || clip.edit.fadeOutSec > 0;
  return <li data-testid="generated-video-segment" className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-3">
    <h3 className="break-words text-sm font-bold">{index + 1}. {clip.name}</h3>
    {url && <video src={url} controls muted playsInline preload="metadata" aria-label={`${index + 1}${t("studio.videoEdit.originalPreview", "번 원본 영상 미리보기")}`} className="max-h-56 w-full rounded-xl bg-black object-contain" />}
    <p className="text-xs text-fg-2">{t("studio.videoEdit.originalPreviewNotice", "위 재생기는 원본입니다. 편집 설정은 출력 파일에 적용됩니다.")} {clip.source.durationSec.toFixed(2)}{t("studio.videoEdit.seconds", "초")} · {clip.source.width}×{clip.source.height}</p>
    <div className="grid min-w-0 grid-cols-3 gap-2">
      <label htmlFor={`${id}-start`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.start", "시작 (초)")}</span><input id={`${id}-start`} className={FIELD} type="number" min={0} step={0.01} value={start} disabled={busy} onChange={(event) => setStart(event.target.value)} /></label>
      <label htmlFor={`${id}-end`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.end", "끝 (초)")}</span><input id={`${id}-end`} className={FIELD} type="number" min={0} step={0.01} value={end} disabled={busy} onChange={(event) => setEnd(event.target.value)} /></label>
      <label htmlFor={`${id}-speed`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.speed", "속도 (배)")}</span><input id={`${id}-speed`} className={FIELD} type="number" min={0.25} max={4} step={0.25} value={speed} disabled={busy} onChange={(event) => setSpeed(event.target.value)} /></label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={busy} onClick={apply}>{t("studio.videoEdit.applyRange", "구간·속도 적용")}</button>
      <button type="button" className={BUTTON} disabled={busy} aria-pressed={clip.edit.reverse} onClick={() => onEdit({ edit: { ...clip.edit, reverse: !clip.edit.reverse } })}>{t("studio.videoEdit.reverse", "역재생")}</button>
      <button type="button" className={BUTTON} disabled={busy} aria-pressed={fade} onClick={() => { const seconds = fade ? 0 : Math.min(0.3, generatedVideoDuration(clip.edit) / 2); onEdit({ edit: { ...clip.edit, fadeInSec: seconds, fadeOutSec: seconds } }); }}>{t("studio.videoEdit.fade", "처음·끝 페이드")}</button>
    </div>
    <p className="text-xs text-fg-2">{t("studio.videoEdit.applied", "적용된 구간")}: {clip.edit.startSec.toFixed(2)}–{clip.edit.endSec.toFixed(2)}{t("studio.videoEdit.seconds", "초")} · {clip.edit.speed}× · {clip.edit.reverse ? t("studio.videoEdit.reverse", "역재생") : t("studio.videoEdit.forward", "정방향")} · {generatedVideoDuration(clip.edit).toFixed(2)}{t("studio.videoEdit.seconds", "초")}</p>
    <label htmlFor={`${id}-caption`} className="block space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.caption", "자막 (최대 100자)")}</span><input id={`${id}-caption`} className={FIELD} value={clip.caption} maxLength={100} disabled={busy} onChange={(event) => onEdit({ caption: event.target.value })} /></label>
    <div className="flex flex-wrap items-end gap-2">
      <label htmlFor={`${id}-split`} className="min-w-0 max-w-40 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.splitAt", "분할 지점 (출력 초)")}</span><input id={`${id}-split`} className={FIELD} type="number" step={0.01} value={splitAt} disabled={busy || !canSplit} onChange={(event) => setSplitAt(event.target.value)} /></label>
      <button type="button" className={BUTTON} disabled={busy || !canSplit} onClick={() => onSplit(Number(splitAt))}>{t("studio.videoEdit.split", "구간 나누기")}</button>
      <button type="button" className={BUTTON} disabled={busy || !canJoin} onClick={onJoin}>{t("studio.videoEdit.join", "다음 구간과 합치기")}</button>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={busy || index === 0} onClick={() => onMove(-1)}>{t("studio.videoEdit.moveUp", "앞으로")}</button>
      <button type="button" className={BUTTON} disabled={busy || !canMoveDown} onClick={() => onMove(1)}>{t("studio.videoEdit.moveDown", "뒤로")}</button>
      <button type="button" className={BUTTON} disabled={busy} onClick={onRemove}>{t("studio.videoEdit.remove", "구간 제거")}</button>
      {url && <a className={BUTTON} href={url} download={clip.name}>{t("studio.videoEdit.originalDownload", "원본 다운로드")}</a>}
    </div>
  </li>;
}
