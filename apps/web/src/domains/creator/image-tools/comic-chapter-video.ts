import { studioAiComicDirectorCandidateDigest, type StudioAiComicDirectorSessionDocument as Session } from "../ai/studio-ai-comic-director-session";
import { sanitizeStudioDownloadFileStem } from "../export/studio-download-package";
import { startWebCodecsVideoExport, type WebCodecsVideoExportDeps } from "../export/studio-webcodecs-video-export";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../timeline/webcodecs-capability";
import { planResampledTimeline } from "../studio-webcodecs-timeline";
import { comicChapterPages, inspectComicChapter } from "./comic-chapter-export";

const size = { width: 720, height: 1280 };
const fps = 2;
const maxBytes = 64 * 1024 * 1024;

/** 한 컷씩 그려 이전 페이지의 픽셀과 원고 전체 비트맵을 메모리에 남기지 않는다. */
export async function exportComicChapterVideo(
  session: Session, seconds: number, abort: AbortSignal, onProgress: (percent: number) => void,
) {
  abort.throwIfAborted();
  if (![2, 3, 5].includes(seconds)) throw new RangeError("컷당 시간을 확인해 주세요.");
  const panels = comicChapterPages(session).flatMap(page => page.panels);
  const version = studioAiComicDirectorCandidateDigest(session.scenes);
  const timeline = planResampledTimeline({ durationsMs: panels.map(() => seconds * 1000), fps, keyFrameIntervalSec: seconds });
  const work = new AbortController();
  const signal = work.signal;
  const stop = () => work.abort();
  const timer = setTimeout(stop, 180_000);
  abort.addEventListener("abort", stop, { once: true });
  const cancelled = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  let canvas: HTMLCanvasElement | undefined;
  let encoder: VideoEncoder | undefined;
  let cancel: (() => void) | undefined;
  try {
    const codec = await Promise.race([selectStudioVideoCodec({
      ...size, fps, codecIds: ["vp9", "vp8"], bitrate: 1_500_000,
    }, defaultVideoEncoderProbe()), cancelled]);
    signal.throwIfAborted();
    if (!codec || typeof VideoFrame === "undefined") throw new DOMException("WebM", "NotSupportedError");
    const { drawComicPanel } = await Promise.race([import("./comic-chapter-render"), cancelled]);
    signal.throwIfAborted();
    const surface = document.createElement("canvas");
    canvas = surface;
    Object.assign(surface, size);
    const ctx = surface.getContext("2d");
    if (!ctx) throw Error("영상 캔버스를 열 수 없어요.");
    let lastPanel = -1;
    let bytes = 0;
    const remaining = new Map(timeline.frames.map(f => [f.timestampUs, f.durationUs]));
    const deps: WebCodecsVideoExportDeps = {
      createEncoder(handlers) {
        encoder = new VideoEncoder({
          error: handlers.error,
          output(chunk, metadata) {
            if (signal.aborted) return;
            const duration = remaining.get(chunk.timestamp);
            bytes += chunk.byteLength;
            if (!duration || !chunk.byteLength || bytes > maxBytes || (metadata?.decoderConfig?.description?.byteLength ?? 0) > 65536) {
              handlers.error(Error("영상 길이나 용량을 확인해 주세요."));
              return;
            }
            remaining.delete(chunk.timestamp);
            handlers.output({
              timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength,
              type: chunk.type, copyTo: target => chunk.copyTo(target),
            }, metadata);
          },
        });
        return encoder;
      },
      async createFrame({ sourceIndex, timestampUs, durationUs }) {
        signal.throwIfAborted();
        if (sourceIndex !== lastPanel) {
          const panel = panels[sourceIndex];
          const { x, y, width, height } = panel.frame;
          const scale = Math.min(size.width / width, size.height / height);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, size.width, size.height);
          ctx.save();
          try {
            ctx.translate((size.width - width * scale) / 2, (size.height - height * scale) / 2);
            ctx.scale(scale, scale);
            ctx.translate(-x, -y);
            await drawComicPanel(ctx, panel, signal);
          } finally { ctx.restore(); }
          lastPanel = sourceIndex;
        }
        signal.throwIfAborted();
        return new VideoFrame(surface, { timestamp: timestampUs, duration: durationUs });
      },
      yieldToUi: () => new Promise(resolve => setTimeout(resolve, 0)),
    };
    const handle = startWebCodecsVideoExport({
      timeline, deps, maxQueueSize: 2, webmCodecId: codec.webmCodecId, codecString: codec.codecString,
      config: { ...size, codec: codec.codecString, framerate: fps, bitrate: codec.bitrate, latencyMode: "quality", contentHint: "detail" },
      onProgress: ({ ratio }) => { if (!signal.aborted) onProgress(Math.floor(ratio * 99)); },
    });
    cancel = handle.cancel;
    const result = await Promise.race([handle.done, cancelled]);
    signal.throwIfAborted();
    if (remaining.size || result.frameCount !== timeline.frames.length || !result.bytes.length || result.bytes.length > maxBytes
      || !inspectComicChapter(session).ready || version !== studioAiComicDirectorCandidateDigest(session.scenes)) {
      throw Error("원고와 영상의 모든 컷을 다시 확인해 주세요.");
    }
    return { fileName: sanitizeStudioDownloadFileStem(session.title) + ".webm",
      blob: new Blob([Uint8Array.from(result.bytes)], { type: "video/webm" }) };
  } finally {
    clearTimeout(timer);
    abort.removeEventListener("abort", stop);
    cancel?.();
    if (encoder && encoder.state !== "closed") encoder.close();
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}
