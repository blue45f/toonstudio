import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { creatorSub2StatusText } from "../status-i18n/studio-sub-extended-status-i18n";

import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { downloadBlob } from "../export/studio-export";
import { createStudioAnimaticSqlitePersistence } from "../timeline/animatic-sqlite-persistence";
import { planStudioAnimaticPreview, type StudioAnimaticPageLike, type StudioAnimaticPreviewSample } from "../timeline/animatic-timeline";
import { StudioAnimaticTimelinePanel } from "../StudioAnimaticTimelinePanel";
import { scheduleStudioAnimaticAudio, studioAnimaticWaveform } from "./studio-animatic-audio";
import { exportStudioAnimaticVideo } from "./studio-animatic-video-export";
import { ANIMATIC_WORKSPACE_LIMITS, createStudioAnimaticWorkspace, validateStudioAnimaticWorkspace, type StudioAnimaticWorkspaceDocument } from "./studio-animatic-workspace";
import { createStudioAnimaticWorkspaceRepository } from "./studio-animatic-workspace-persistence";
import { StudioAnimaticCanvas } from "./StudioAnimaticCanvas";
import { StudioAnimaticWorkspaceControls } from "./StudioAnimaticWorkspaceControls";
import { decodeStudioAnimaticAudio, useStudioAnimaticMedia } from "./use-studio-animatic-media";
import { StudioDirectingKitSection } from "../directing-kit/StudioDirectingKitSection";

export interface StudioAnimaticWorkspacePanelProps {
  workScope: string;
  pages: readonly StudioAnimaticPageLike[];
  workspace: StudioAnimaticWorkspaceDocument | null;
  persistenceStatus: { busy: boolean; error: string | null };
  onHydrate: (workspace: StudioAnimaticWorkspaceDocument) => void;
  onCommit: (before: StudioAnimaticWorkspaceDocument, after: StudioAnimaticWorkspaceDocument) => boolean;
  capturePages: (indices: number[]) => Promise<HTMLCanvasElement[]>;
  reducedMotion?: boolean;
  onClose?: () => void;
  className?: string;
  previewOverlay?: (ctx: { readonly timeMs: number }) => ReactNode;
  bridgeExtras?: ReactNode;
  externalSeekRequest?: { readonly timeMs: number; readonly token: number };
  onPlayheadSample?: (sample: StudioAnimaticPreviewSample) => void;
}

export function StudioAnimaticWorkspacePanel({ workScope, pages, workspace, persistenceStatus, onHydrate, onCommit, capturePages, reducedMotion, onClose, className, previewOverlay, bridgeExtras, externalSeekRequest, onPlayheadSample }: StudioAnimaticWorkspacePanelProps) {
  const [repository] = useState(createStudioAnimaticWorkspaceRepository);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [selectedShot, setSelectedShot] = useState("");
  const [seekRequest, setSeekRequest] = useState<{ timeMs: number; token: number }>();
  const [playback, setPlayback] = useState({ playing: false, timeMs: 0 });
  const playhead = useRef(0);
  const seekTokenRef = useRef(0);
  const exportAbort = useRef<AbortController | null>(null);
  const onHydrateRef = useRef(onHydrate);
  useLayoutEffect(() => {
    onHydrateRef.current = onHydrate;
  }, [onHydrate]);
  const current = workspace?.workScope === workScope ? workspace : null;
  const media = useStudioAnimaticMedia(current, repository);
  const plan = useMemo(
    () => (current ? planStudioAnimaticPreview(current.timeline, false) : null),
    [current],
  );
  const totalDuration = plan?.ok ? plan.plan.totalDurationMs : 0;
  const audioTracks = current?.audio;

  useEffect(() => {
    if (current) return;
    let active = true;
    void (async () => {
      const saved = await repository.load(workScope);
      if (!active) return;
      if (saved) { onHydrateRef.current(saved); return; }
      const previous = await createStudioAnimaticSqlitePersistence().load(workScope);
      if (!active) return;
      if (previous.status === "invalid" || previous.status === "unavailable") throw new Error(previous.error);
      onHydrateRef.current(createStudioAnimaticWorkspace(pages, workScope, previous.document ?? undefined));
    })().catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [current, pages, repository, workScope]);
  useEffect(() => () => { exportAbort.current?.abort(); }, []);
  useEffect(() => {
    if (!playback.playing || !audioTracks?.length || media.busy || media.error) return;
    let active = true;
    let stop: (() => void) | null = null;
    const context = new AudioContext();
    void context.resume().then(() => {
      if (!active) return;
      stop = scheduleStudioAnimaticAudio(context, context.destination, audioTracks, media.audio, playhead.current, totalDuration);
    }).catch((reason: unknown) => {
      if (active) { setPlayback((value) => ({ ...value, playing: false })); setError(reason instanceof Error ? reason.message : String(reason)); }
    });
    return () => { active = false; stop?.(); void context.close().catch(() => undefined); };
  }, [audioTracks, media.audio, media.busy, media.error, playback, totalDuration]);

  function commit(next: StudioAnimaticWorkspaceDocument): void {
    if (!current) return;
    validateStudioAnimaticWorkspace(next);
    // Product edits already create immutable paths. Retain their structural sharing in the
    // document Undo journal; the importer alone needs the validator's canonical cloned result.
    if (!onCommit(current, next)) throw new Error(creatorSub2StatusText("studio.creatorSub2.status.animatic.workspacePanel.changed", "원고가 바뀌어 적용하지 못했어요. 현재 스토리보드에서 다시 시도하세요."));
  }
  function applyEdit(next: StudioAnimaticWorkspaceDocument): void {
    // Synchronous text/slider edits must preserve focus and pointer capture. The
    // asynchronous busy state is reserved for capturing, decoding and exporting media.
    setError(null);
    try { commit(next); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  async function run(operation: () => Promise<void> | void) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await operation(); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); setProgress(null); }
  }
  function observe(sample: StudioAnimaticPreviewSample) {
    if (playback.playing && sample.timeMs < playhead.current) setPlayback({ playing: true, timeMs: sample.timeMs });
    playhead.current = sample.timeMs;
  }
  async function captureArtwork() {
    if (!current) return;
    const artwork = [...current.artwork];
    const pageIds = [...new Set(current.timeline.segments.map((segment) => segment.pageId))];
    for (const [position, pageId] of pageIds.entries()) {
      const index = pages.findIndex((page) => page.id === pageId);
      if (index < 0) throw new Error("원고에서 삭제된 페이지예요. 타임라인의 컷을 먼저 정리하세요.");
      const canvases = await capturePages([index]);
      const canvas = canvases[0];
      if (!canvas) throw new Error(creatorSub2StatusText("studio.creatorSub2.status.animatic.workspacePanel.captureFailed", "원고 캡처를 완료하지 못했어요."));
      try {
        if (canvas.width * canvas.height * 4 > ANIMATIC_WORKSPACE_LIMITS.assetBytes) throw new Error("캡처한 원고가 미리보기 메모리 한도를 넘었어요.");
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error(creatorSub2StatusText("studio.creatorSub2.status.animatic.workspacePanel.pngFailed", "원고 PNG를 만들지 못했어요."))), "image/png"));
        const asset = await repository.putAsset(new Uint8Array(await blob.arrayBuffer()), "image/png");
        const entry = { pageId, asset, width: canvas.width, height: canvas.height, documentWidth: studioPageCanvasWidth(pages[index]), documentHeight: pages[index]!.canvasH ?? 1280 };
        const previous = artwork.findIndex((item) => item.pageId === pageId);
        if (previous < 0) artwork.push(entry); else artwork[previous] = entry;
      } finally { for (const surface of canvases) { surface.width = 1; surface.height = 1; } }
      setProgress((position + 1) / pageIds.length);
    }
    commit({ ...current, artwork });
  }
  async function importAudio(file: File) {
    if (!current) return;
    if (current.audio.length >= ANIMATIC_WORKSPACE_LIMITS.audioTracks) throw new Error("오디오는 최대 8트랙까지 추가할 수 있어요.");
    if (file.size === 0 || file.size > ANIMATIC_WORKSPACE_LIMITS.audioFileBytes) throw new Error("오디오 파일은 32MB 이하여야 해요.");
    const buffer = await decodeStudioAnimaticAudio(file);
    const asset = await repository.putAsset(new Uint8Array(await file.arrayBuffer()), file.type.startsWith("audio/") ? file.type : "application/octet-stream");
    const waveform = studioAnimaticWaveform(Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index)));
    commit({ ...current, audio: [...current.audio, { id: crypto.randomUUID(), name: file.name.slice(0, 200), asset, durationMs: buffer.duration * 1000, startMs: playhead.current, trimStartMs: 0, trimEndMs: buffer.duration * 1000, volume: 1, muted: false, waveform }] });
  }
  if (!current) return <section className="p-4" role={error ? "alert" : "status"}>{error ?? creatorSub2StatusText("studio.creatorSub2.status.animatic.workspacePanel.loading", "스토리보드 작업을 불러오는 중…")}</section>;
  return <StudioAnimaticTimelinePanel workScope={workScope} pages={pages} persistence={null}
    externalDocument={current.timeline} reducedMotion={reducedMotion} onClose={onClose} className={className}
    workspaceStatus={{ busy: busy || persistenceStatus.busy || media.busy, error: error ?? media.error ?? persistenceStatus.error }}
    onDocumentChange={(timeline) => {
      const segmentIds = new Set(timeline.segments.map((segment) => segment.id));
      applyEdit({
        ...current,
        timeline,
        shots: current.shots.filter((shot) => segmentIds.has(shot.segmentId)),
      });
    }}
    onSelectedSegmentChange={setSelectedShot}
    onPreviewSample={(sample) => { observe(sample); onPlayheadSample?.(sample); }}
    seekRequest={externalSeekRequest ?? seekRequest}
    previewOverlay={previewOverlay}
    onPlaybackChange={(playing, timeMs) => setPlayback((previous) => previous.playing === playing ? previous : { playing, timeMs })}
    previewOwnsTransform
    renderPreview={(sample, _segment, previewPlan) => <StudioAnimaticCanvas snapshot={current} images={media.images} sample={sample} plan={previewPlan} />}
    renderShotThumbnail={(segment, previewPlan) => <StudioAnimaticCanvas snapshot={current} images={media.images} thumbnail label={`${segment.label} 원고 미리보기`} plan={previewPlan} timeMs={previewPlan.segments.find((item) => item.segmentId === segment.id)?.transitionEndMs ?? 0} />}
    workspaceControls={<StudioAnimaticWorkspaceControls workspace={current} images={media.images} selectedShot={selectedShot}
      busy={busy || media.busy} progress={progress} currentTime={() => playhead.current} totalDuration={totalDuration}
      onCommit={applyEdit} onSeek={(timeMs) => setSeekRequest({ timeMs, token: ++seekTokenRef.current })}
      onCapture={() => { void run(captureArtwork); }} onAudioFile={(file) => { void run(() => importAudio(file)); }}
      onExportArchive={() => { void run(async () => downloadBlob(await repository.exportArchive(current), "storyboard-workspace.zip")); }}
      onImportArchive={(file) => { void run(async () => {
        if (file.size > ANIMATIC_WORKSPACE_LIMITS.archiveBytes) throw new Error("작업 ZIP 파일이 크기 한도를 넘었어요.");
        commit(await repository.importArchive(new Uint8Array(await file.arrayBuffer()), workScope));
      }); }}
      onExportVideo={() => { void run(async () => {
        const controller = new AbortController(); exportAbort.current = controller;
        setExportingVideo(true);
        setProgress(0);
        try { const blob = await exportStudioAnimaticVideo({ snapshot: current, images: media.images, audioBuffers: media.audio, signal: controller.signal, onProgress: setProgress }); downloadBlob(blob, "storyboard-animatic.webm"); }
        finally { setExportingVideo(false); if (exportAbort.current === controller) exportAbort.current = null; }
      }); }} onCancel={exportingVideo ? () => exportAbort.current?.abort() : undefined} />}
    timelineExtras={
      <div className="space-y-2.5">
        <StudioDirectingKitSection
          variant="animatic"
          basePageId={pages[0]?.id ?? "page-1"}
          existingSegmentIds={current.timeline.segments.map((item) => item.id)}
          onApplyMontageToAnimatic={(segments) => {
            if (segments.length === 0) return;
            applyEdit({
              ...current,
              timeline: {
                ...current.timeline,
                segments: [...current.timeline.segments, ...segments],
              },
            });
          }}
        />
        {bridgeExtras}
      </div>
    }
  />;
}
