import "../ai/studio-story-i18n";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { bindStudioMediaOriginal, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";
import type { GeneratedVideoDisclosure } from "./generated-video-disclosure";
import type { GeneratedVideoFrameOutput } from "./generated-video-frame";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import {
  GENERATED_VIDEO_LIMITS, canJoinGeneratedVideoClips, defaultGeneratedVideoEdit,
  generatedVideoDuration, joinGeneratedVideoClips, splitGeneratedVideoClip,
  validateGeneratedVideoSequence, type EditableGeneratedClip, type GeneratedVideoEdit,
} from "./generated-video-edit";
import { GeneratedClipAudioEditor } from "./GeneratedClipAudioEditor";
import { GeneratedClipCaptionEditor } from "./GeneratedClipCaptionEditor";
import { GeneratedVideoOutputPreview } from "./GeneratedVideoOutputPreview";
import { GeneratedVideoOutputControls } from "./GeneratedVideoOutputControls";
import { DEFAULT_GENERATED_VIDEO_OUTPUT, normalizeGeneratedVideoOutput, type GeneratedVideoOutputSettings } from "./generated-video-output";
import { GeneratedVideoTimeline } from "./GeneratedVideoTimeline";
import { GeneratedVideoGapControls } from "./GeneratedVideoGapControls";
import { GeneratedVideoTimelinePreview } from "./GeneratedVideoTimelinePreview";
import { GeneratedVideoProjectControls } from "./GeneratedVideoProjectControls";
import { GeneratedVideoSourceAudioControls } from "./GeneratedVideoSourceAudioControls";
import { GeneratedVideoAudioLibrary } from "./GeneratedVideoAudioLibrary";
import { useGeneratedVideoProject } from "./use-generated-video-project";
import { useGeneratedVideoWorkAuthority } from "./use-generated-video-work-authority";
import { useGeneratedVideoPreviewAudio } from "./use-generated-video-preview-audio";
import type { GeneratedVideoProject, GeneratedVideoProjectScope } from "./generated-video-project";
import { loadGeneratedVideoLibraryAudio, type GeneratedVideoLibraryRequest } from "./generated-video-audio-library";
import { generatedVideoAudioPcmBudget, generatedVideoAudioSourcePcmBytes, generatedVideoAudioWave, mixGeneratedVideoAudio, readGeneratedVideoAudio, validateGeneratedVideoAudioTracks, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";

const StudioPersonalCloudBackupPanel = lazyRetry(
  () =>
    import("../save-first/StudioPersonalCloudBackupPanel").then((module) => ({ default: module.StudioPersonalCloudBackupPanel })),
  "StudioPersonalCloudBackupPanel",
);
const currentOwner = () => getAuthUserId() ?? "local";
const subscribeOwner = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export interface IncomingGeneratedVideo {
  readonly id: string;
  readonly blob: Blob;
  readonly name: string;
  readonly provenance?: StudioMediaProvenance;
}

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function downloadVideo(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename;
  document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 30_000); }
}

interface GeneratedClipEditorProps {
  readonly incoming?: IncomingGeneratedVideo;
  readonly onExportProgress?: (value: number | null) => void;
  readonly scope?: GeneratedVideoProjectScope;
}

export function GeneratedClipEditor(props: GeneratedClipEditorProps) {
  const ownerId = useSyncExternalStore(subscribeOwner, currentOwner, () => "local");
  const bt = useBilingual("studio.generative.clipEditor");
  if (props.scope && props.scope.ownerId !== ownerId) return <p role="status" className="text-sm text-fg">{bt("계정이 바뀌었어요. 현재 계정의 프로젝트를 다시 열어 주세요.", "The account changed. Reopen a project for the current account.")}</p>;
  return <GeneratedClipEditorSession key={JSON.stringify([ownerId, props.scope?.projectId ?? "local"])} {...props} />;
}

function GeneratedClipEditorSession({ incoming, onExportProgress, scope }: GeneratedClipEditorProps) {
  const t = useT();
  const bt = useBilingual("studio.generative.clipEditor");
  const input = useRef<HTMLInputElement>(null);
  const work = useRef<AbortController | null>(null);
  const seenIncoming = useRef<string | null>(null);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [clips, setClips] = useState<readonly EditableGeneratedClip[]>([]);
  const [loading, setLoading] = useState<"import" | "export" | "frame-export" | "audio-import" | "audio-mix" | null>(null);
  const [audioTracks, setAudioTracks] = useState<readonly GeneratedVideoAudioTrack[]>([]);
  const [includeAudio, setIncludeAudio] = useState(false);
  const [includeSourceAudio, setIncludeSourceAudio] = useState(false);
  const [sourceAudioVolumes, setSourceAudioVolumes] = useState<Readonly<Record<string, number>>>({});
  const [outputSettings, setOutputSettings] = useState<GeneratedVideoOutputSettings>(DEFAULT_GENERATED_VIDEO_OUTPUT);
  const [mp4Encoder, setMp4Encoder] = useState<"browser" | "toonbridge">("browser");
  const [playheadSec, setPlayheadSec] = useState(0);
  const [seekRequest, setSeekRequest] = useState({ revision: 0, timeSec: 0 });
  const [audioPreview, setAudioPreview] = useState<Blob | null>(null);
  const [captions, setCaptions] = useState<readonly GeneratedVideoCaption[]>([]);
  const [output, setOutput] = useState<{ blob: Blob; format: "webm" | "mp4"; hasAudio: boolean; captions: readonly GeneratedVideoCaption[]; disclosure: GeneratedVideoDisclosure } | null>(null);
  const [frameOutput, setFrameOutput] = useState<GeneratedVideoFrameOutput | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const includedAudioProvenance = useMemo(() => includeAudio ? audioTracks.flatMap((track) => track.volume > 0 && track.provenance ? [track.provenance] : []) : [], [includeAudio, audioTracks]);
  const project = useMemo(() => ({ clips, audioTracks, captions, includeAudio, includeSourceAudio, sourceAudioVolumes, outputSettings }), [clips, audioTracks, captions, includeAudio, includeSourceAudio, sourceAudioVolumes, outputSettings]);
  const restoreProject = useCallback((value: GeneratedVideoProject) => {
    setClips(value.clips); setAudioTracks(value.audioTracks); setCaptions(value.captions); setIncludeAudio(value.includeAudio);
    setIncludeSourceAudio(value.includeSourceAudio); setSourceAudioVolumes(value.sourceAudioVolumes ?? {});
    setOutputSettings(normalizeGeneratedVideoOutput(value.outputSettings));
    setAudioPreview(null); setOutput(null); setFrameOutput(null); setError(""); setNotice(""); setPlayheadSec(0);
    setSeekRequest((previous) => ({ revision: previous.revision + 1, timeSec: 0 }));
  }, []);
  const persistence = useGeneratedVideoProject({ scope: scope ?? null, value: project, onRestore: restoreProject, disabled: loading !== null });
  const busy = loading !== null || cloudBusy || Boolean(scope && !persistence.canEdit);
  const timelineAudio = useGeneratedVideoPreviewAudio({ clips, tracks: audioTracks, includeAudio, includeSourceAudio, volumes: sourceAudioVolumes });
  let sequenceValidation = ""; let totalSec = 0;
  try { if (clips.length) totalSec = validateGeneratedVideoSequence(clips); }
  catch (cause) { sequenceValidation = cause instanceof Error ? cause.message : bt("구간과 전환을 확인해 주세요.", "Check the clips and transitions."); }
  const outputSec = Math.round(Math.ceil(totalSec * 24 - 0.000001) * 1_000_000 / 24) / 1_000_000;
  let audioValidation = "";
  if (audioTracks.length) {
    try { validateGeneratedVideoAudioTracks(audioTracks, outputSec); }
    catch (cause) { audioValidation = cause instanceof Error ? cause.message : t("studio.videoEdit.audioInvalid", "오디오 배치를 확인해 주세요."); }
  }
  const captureAuthority = useGeneratedVideoWorkAuthority(scope, work, (controller) => {
    if (work.current === controller) { work.current = null; setLoading(null); onExportProgress?.(null); }
  });

  const importSources = useCallback(async (sources: readonly Pick<IncomingGeneratedVideo, "blob" | "name" | "provenance">[]) => {
    if (!sources.length || busy) return;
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
        const provenance = await bindStudioMediaOriginal(source.blob, source.provenance, controller.signal);
        if (work.current !== controller || controller.signal.aborted) return;
        added.push({ id: crypto.randomUUID(), blob: source.blob, name: source.name, provenance, caption: "", source: metadata, edit: defaultGeneratedVideoEdit(metadata.durationSec) });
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
  }, [busy, clips, t]);

  useEffect(() => {
    if (!incoming || busy || incoming.id === seenIncoming.current) return;
    seenIncoming.current = incoming.id;
    void importSources([incoming]);
  }, [incoming, busy, importSources]);

  const replaceClips = (next: readonly EditableGeneratedClip[]) => {
    if (busy) return;
    try { if (next.length) validateGeneratedVideoSequence(next); setClips(next);
      setSourceAudioVolumes((previous) => Object.keys(previous).every((id) => next.some((clip) => clip.id === id)) ? previous : Object.fromEntries(Object.entries(previous).filter(([id]) => next.some((clip) => clip.id === id))));
      setAudioPreview(null); setOutput(null); setError(""); setNotice(""); }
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
      if (sourceAudioVolumes[clip.id] !== undefined) setSourceAudioVolumes((previous) => ({ ...previous, [pieces[1].id]: sourceAudioVolumes[clip.id] ?? 1 }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("studio.videoEdit.splitFailed", "구간을 나누지 못했어요.")); }
  };
  const join = (index: number) => {
    try {
      const first = clips[index]; const second = clips[index + 1]; if (!first || !second) return;
      if ((sourceAudioVolumes[first.id] ?? 1) !== (sourceAudioVolumes[second.id] ?? 1)) throw new Error(bt("두 구간의 원본 음량을 같게 맞춘 뒤 합쳐 주세요.", "Match the source volume of both clips before joining them."));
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
  const addLibraryAudio = async (request: GeneratedVideoLibraryRequest) => {
    if (busy || !clips.length || audioTracks.length >= 4) return;
    if (request.kind === "cc0" && request.startSec + request.durationSec > outputSec) { setError(bt("추가할 효과음이 영상 범위를 벗어나요. 위치나 길이를 줄여 주세요.", "The sound would extend beyond the video. Reduce its position or length.")); return; }
    const controller = new AbortController(); work.current = controller; setLoading("audio-import"); setError(""); setNotice("");
    const isCurrent = captureAuthority(controller);
    try {
      if (!isCurrent()) return;
      if (!isCurrent()) return;
      const track = await loadGeneratedVideoLibraryAudio(request, scope ?? { ownerId: currentOwner(), projectId: "local" }, controller.signal, { isCurrent });
      if (!isCurrent()) return;
      const next = [...audioTracks, track]; generatedVideoAudioPcmBudget(generatedVideoAudioSourcePcmBytes(next), outputSec);
      setAudioTracks(next); setAudioPreview(null); setOutput(null);
      setNotice(bt("실제 오디오 원본을 추가했어요. 배치를 확인하고 첨부 오디오 포함을 켜 주세요.", "The original audio was added. Check its placement and enable attached audio."));
    } catch (cause) { if (isCurrent()) setError(cause instanceof Error ? cause.message : bt("오디오를 추가하지 못했어요.", "Could not add the audio.")); }
    finally { if (work.current === controller) { work.current = null; setLoading(null); } }
  };
  const previewAudio = async () => {
    if (busy || !audioTracks.length) return;
    const controller = new AbortController(); work.current = controller;
    setLoading("audio-mix"); setError(""); setNotice(""); setAudioPreview(null);
    try {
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
        const progressValue = format === "mp4" && mp4Encoder === "toonbridge" && (includeAudio || includeSourceAudio) ? value * 0.7 : value;
        if (work.current === controller && !controller.signal.aborted) { setProgress(progressValue); onExportProgress?.(progressValue); }
      }, { format, outputSettings, includeAudio, includeSourceAudio, sourceAudioVolumes, sourceAudio: timelineAudio.sources, audioTracks, captions, mp4AudioEncoding: mp4Encoder === "toonbridge" ? "pcm" : "aac", onAudioMixed: (count) => { clipped = count; } });
      if (work.current !== controller || controller.signal.aborted) return;
      const hasAudio = includeAudio || includeSourceAudio;
      const finalBlob = format === "mp4" && mp4Encoder === "toonbridge" && hasAudio
        ? await (await import("./generated-video-toonbridge")).transcodeGeneratedVideoToonBridge(blob, scope?.projectId ?? "local", controller.signal, (value) => {
          if (work.current === controller && !controller.signal.aborted) { setProgress(0.7 + value * 0.3); onExportProgress?.(0.7 + value * 0.3); }
        }) : blob;
      if (work.current !== controller || controller.signal.aborted) return;
      const { createGeneratedVideoDisclosure } = await import("./generated-video-disclosure");
      const disclosure = await createGeneratedVideoDisclosure(project, finalBlob, controller.signal);
      if (work.current !== controller || controller.signal.aborted) return;
      downloadVideo(finalBlob, `toonstudio-edited-video.${format}`);
      setOutput({ blob: finalBlob, format, hasAudio, captions, disclosure });
      setNotice(`${t("studio.videoEdit.downloadStarted", "편집 영상 다운로드를 시작했어요.")} ${format.toUpperCase()} · ${hasAudio ? bt("선택한 오디오 포함", "Selected audio included") : t("studio.videoEdit.silent", "무음")}${clipped ? ` · ${t("studio.videoEdit.clippedAudio", "겹친 오디오가 최대 음량을 넘어 일부 표본이 포화됐어요. 음량을 낮춰 다시 혼합할 수 있어요.")}` : ""}`);
    } catch (cause) {
      if (work.current === controller && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : t("studio.videoEdit.exportFailed", "영상 파일을 출력하지 못했어요. 원본은 그대로 있어요."));
    } finally {
      if (work.current === controller) { work.current = null; setLoading(null); onExportProgress?.(null); }
    }
  };
  const exportFrame = async () => {
    if (busy || !clips.length) return;
    const controller = new AbortController(); work.current = controller;
    const isCurrent = captureAuthority(controller);
    setLoading("frame-export"); setError(""); setNotice("");
    try {
      const { exportGeneratedVideoFrame } = await import("./generated-video-frame");
      if (!isCurrent()) return;
      const result = await exportGeneratedVideoFrame(project, playheadSec, controller.signal);
      if (!isCurrent()) return;
      downloadVideo(result.blob, `toonstudio-frame-${result.disclosure.composition.timeSec.toFixed(3)}s.png`);
      setFrameOutput(result);
      setNotice(`${bt("현재 합성 프레임 PNG 다운로드를 시작했어요.", "The current composed frame PNG download has started.")} ${result.disclosure.composition.timeSec.toFixed(3)}${t("studio.videoEdit.seconds", "초")}`);
    } catch (cause) { if (isCurrent()) setError(cause instanceof Error ? cause.message : bt("현재 프레임을 저장하지 못했어요. 편집 내용은 그대로 있어요.", "Could not save the current frame. Your edits are preserved.")); }
    finally { if (work.current === controller) { work.current = null; setLoading(null); } }
  };
  const cancel = () => { work.current?.abort(); work.current = null; setLoading(null); onExportProgress?.(null); setNotice(t("studio.videoEdit.canceled", "작업을 취소했어요. 원본과 편집 구간은 그대로 있어요.")); };

  return (
    <section data-testid="generated-clip-editor" aria-label={t("studio.videoEdit.title", "영상 편집")} className="min-w-0 space-y-4 rounded-3xl border border-line bg-panel p-4 text-fg [word-break:keep-all] sm:p-6">
      <h2 className="text-xl font-bold">{t("studio.videoEdit.title", "영상 편집")}</h2>
      <p className="text-sm leading-6 text-fg-2">{t("studio.videoEdit.intro", "MP4·WebM 원본을 가져와 자르고 나누고 순서를 바꿉니다. 파일당 최대 30초·64 MiB, 최대 8개 구간, 편집 후 전체 길이 4분까지 지원해요.")}</p>
      <p className="text-sm leading-6 text-fg-2">{bt("선택한 크기·24fps로 출력하며 원본 비율은 여백으로 보존합니다. 교차 전환의 겹침과 1/24초 올림이 전체 길이에 반영됩니다. 기본은 무음이며 선택한 원본 오디오에는 구간·배속·역재생·페이드·전환을 함께 적용합니다. 출력 중에는 탭을 열어 두세요.", "Output uses the selected size at 24 fps, letterboxed to preserve the original aspect ratio. Total duration includes crossfade overlap and rounding up to a frame. Output is silent by default. Selected source audio follows trim, speed, reverse, fades and transitions. Keep this tab open during export.")}</p>
      {scope && <GeneratedVideoProjectControls project={persistence} disabled={loading !== null || cloudBusy} />}
      {scope && <button type="button" className={BUTTON} disabled={cloudBusy} onClick={() => setCloudOpen((open) => !open)} aria-expanded={cloudOpen}>{bt("개인 클라우드 백업·복원", "Personal cloud backup and restore")}</button>}
      {scope && cloudOpen && <Suspense fallback={<p role="status" className="text-sm text-fg">{bt("백업 도구 준비 중", "Preparing backup tools")}</p>}>
        <StudioPersonalCloudBackupPanel scope={scope} beforeBackup={persistence.flush} disabled={loading !== null || persistence.status === "loading"} onBusyChange={setCloudBusy} />
      </Suspense>}
      <GeneratedVideoOutputControls value={outputSettings} disabled={busy} onChange={(value) => { if (!busy) { setOutputSettings(normalizeGeneratedVideoOutput(value)); setOutput(null); setError(""); setNotice(""); } }} />
      <input ref={input} type="file" accept="video/mp4,video/webm,.mp4,.webm" multiple hidden aria-label={t("studio.videoEdit.fileInput", "편집할 영상 파일")} onChange={(event) => {
        const files = Array.from(event.target.files ?? []); event.target.value = "";
        void importSources(files.map((file) => ({ blob: file, name: file.name })));
      }} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy || clips.length >= 8} onClick={() => input.current?.click()}>{t("studio.videoEdit.import", "영상 파일 가져오기")}</button>
        <button type="button" className={BUTTON} disabled={busy || !clips.length || !!sequenceValidation || timelineAudio.preparing || !!timelineAudio.error} onClick={() => void exportVideo("webm")}>{t("studio.videoEdit.export", "편집 영상 WebM 내보내기")}</button>
        <button type="button" className={BUTTON} disabled={busy || !clips.length || !!sequenceValidation || timelineAudio.preparing || !!timelineAudio.error} onClick={() => void exportVideo("mp4")}>{t("studio.videoEdit.exportMp4", "편집 영상 MP4 내보내기")}</button>
        <button type="button" className={BUTTON} disabled={busy || !clips.length || !!sequenceValidation} onClick={() => void exportFrame()}>{bt("현재 프레임 PNG 저장", "Save current frame PNG")}</button>
        {loading !== null && <button type="button" className={BUTTON} onClick={cancel}>{t("studio.videoEdit.cancel", "영상 작업 취소")}</button>}
      </div>
      <label className="block max-w-lg space-y-1 text-sm text-fg-2"><span>{bt("오디오 포함 MP4 인코더", "MP4 audio encoder")}</span><select className={FIELD} value={mp4Encoder} disabled={busy} onChange={(event) => setMp4Encoder(event.target.value === "toonbridge" ? "toonbridge" : "browser")}><option value="browser">{bt("브라우저 AAC (지원하는 경우)", "Browser AAC (when supported)")}</option><option value="toonbridge">{bt("연결한 ToonBridge의 FFmpeg", "FFmpeg through connected ToonBridge")}</option></select></label>
      {mp4Encoder === "toonbridge" && <p className="text-sm leading-6 text-fg-2">{bt("내보내기를 누르면 연결해 둔 ToonBridge에 편집 영상·오디오를 보내 AAC MP4로 변환합니다. 제작 도구 설정에서 실행기와 FFmpeg를 먼저 연결해 주세요.", "Export sends the edited video and audio to your connected ToonBridge for AAC MP4 conversion. Connect the runner and FFmpeg in production tool settings first.")} <a href={scope?.projectId ? `/studio/engines?projectId=${encodeURIComponent(scope.projectId)}` : "/studio/engines"} className="inline-flex min-h-11 items-center underline">{bt("제작 도구 열기", "Open production tools")}</a></p>}
      <p className="text-sm text-fg-2">{clips.length}{t("studio.videoEdit.segmentCount", "개 구간")} · {outputSec.toFixed(3)}{t("studio.videoEdit.seconds", "초")}</p>
      <div role="status" aria-live="polite" className="min-h-6 text-sm text-fg-2">{loading === "import" ? t("studio.videoEdit.reading", "원본의 실제 길이와 프레임을 읽고 있어요.") : loading === "export" ? `${t("studio.videoEdit.exporting", "실제 프레임·오디오 출력 중")} ${Math.round(progress * 100)}%` : loading === "frame-export" ? bt("현재 시각의 전환·자막을 합성해 PNG로 저장하고 있어요.", "Saving a PNG with the transitions and captions at the current time.") : loading === "audio-import" ? t("studio.videoEdit.readingAudio", "실제 오디오를 해독하고 있어요.") : loading === "audio-mix" ? t("studio.videoEdit.mixingAudio", "배치한 오디오를 혼합하고 있어요.") : notice}</div>
      {error && <p role="alert" className="rounded-xl border border-line bg-card p-3 text-sm text-fg">{error}</p>}
      {sequenceValidation && <p role="alert" className="text-sm text-fg">{sequenceValidation}</p>}
      {timelineAudio.preparing && <p role="status" className="text-sm text-fg-2">{bt("현재 편집에 맞춰 실제 미리보기 오디오를 준비하고 있어요.", "Preparing audio for the current edit.")}</p>}
      {timelineAudio.error && <p role="alert" className="text-sm text-fg">{timelineAudio.error}</p>}
      {!clips.length && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">{t("studio.videoEdit.empty", "생성 서버에 연결하지 않아도 기기의 영상 파일을 가져와 편집할 수 있어요.")}</p>}
      {clips.length > 0 && <GeneratedVideoTimelinePreview clips={clips} captions={captions} outputSettings={outputSettings} audio={timelineAudio.audio} audioProvenance={includedAudioProvenance} busy={busy || timelineAudio.preparing || !!timelineAudio.error} seekRequest={seekRequest} onTimeChange={setPlayheadSec} />}
      <GeneratedVideoGapControls project={project} disabled={busy} onApply={restoreProject} />
      <GeneratedVideoTimeline clips={clips} busy={busy} onChange={replaceClips} playheadSec={playheadSec} onSeek={(timeSec) => setSeekRequest((previous) => ({ revision: previous.revision + 1, timeSec }))} />
      <GeneratedVideoSourceAudioControls clips={clips} enabled={includeSourceAudio} volumes={sourceAudioVolumes} busy={busy} error={timelineAudio.error} decodedSourceCount={timelineAudio.decodedSourceCount} onEnabledChange={(enabled) => { setIncludeSourceAudio(enabled); setOutput(null); }} onVolumeChange={(clipId, volume) => { setSourceAudioVolumes((previous) => ({ ...previous, [clipId]: volume })); setOutput(null); }} onRead={() => { if (!includeSourceAudio) setIncludeSourceAudio(true); else timelineAudio.retry(); }} />
      <GeneratedClipAudioEditor tracks={audioTracks} captions={captions} busy={busy} includeAudio={includeAudio} canPreview={!!clips.length && !!audioTracks.length && !audioValidation} preview={audioPreview} validationMessage={audioValidation} onImport={(files) => void importAudio(files)} onChange={changeAudio} onToggleAudio={() => { setIncludeAudio(!includeAudio); setOutput(null); }} onPreview={() => void previewAudio()} />
      <GeneratedVideoAudioLibrary scope={scope} disabled={busy || !clips.length || audioTracks.length >= 4} onAdd={(request) => void addLibraryAudio(request)} />
      <GeneratedClipCaptionEditor cues={captions} durationSec={outputSec} busy={busy} onChange={changeCaptions} />
      {frameOutput && <div className="space-y-2 rounded-xl border border-line bg-card p-3">
        <p className="text-sm text-fg-2">{bt("저장한 합성 프레임", "Saved composed frame")} · {frameOutput.disclosure.composition.timeSec.toFixed(3)}{t("studio.videoEdit.seconds", "초")} · {frameOutput.disclosure.output.width}×{frameOutput.disclosure.output.height}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} disabled={busy} onClick={() => downloadVideo(frameOutput.blob, `toonstudio-frame-${frameOutput.disclosure.composition.timeSec.toFixed(3)}s.png`)}>{bt("프레임 PNG 다시 저장", "Save frame PNG again")}</button>
          <button type="button" className={BUTTON} disabled={busy} onClick={() => downloadVideo(new Blob([JSON.stringify(frameOutput.disclosure, null, 2)], { type: "application/json" }), `toonstudio-frame-${frameOutput.disclosure.composition.timeSec.toFixed(3)}s-disclosure.json`)}>{bt("프레임 출처 JSON 저장", "Save frame provenance JSON")}</button>
        </div>
      </div>}
      {output && <GeneratedVideoOutputPreview output={output} />}
      <ol className="min-w-0 space-y-4">
        {clips.map((clip, index) => {
          const next = clips[index + 1];
          return <GeneratedClipRow key={`${clip.id}:${clip.edit.startSec}:${clip.edit.endSec}:${clip.edit.speed}`} clip={clip} index={index} busy={busy} canMoveDown={index < clips.length - 1} canSplit={clips.length < 8} canJoin={next ? canJoinGeneratedVideoClips(clip, next) && (sourceAudioVolumes[clip.id] ?? 1) === (sourceAudioVolumes[next.id] ?? 1) : false}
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
