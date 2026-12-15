import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { startWebCodecsVideoExport, type WebCodecsVideoExportDeps } from "../../export/studio-webcodecs-video-export";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../../timeline/webcodecs-capability";
import { planConstantRateTimeline } from "../../studio-webcodecs-timeline";
import { generatedVideoDelay, probeGeneratedVideo } from "../generated-video-media";
import type { CreativeArtifact } from "./creative-provider-schema";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.clay", ko, en);
export const CLAY_SIZE = 768;
const FPS = 24;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

export function planClayRotation(seconds: number) {
  if (![3, 5, 8].includes(seconds)) throw new RangeError(t("회전 시간은 3초, 5초, 8초 중에서 선택해 주세요.", "Choose a 3, 5 or 8 second rotation."));
  const timeline = planConstantRateTimeline({ fps: FPS, frameCount: seconds * FPS });
  // 첫 프레임이 다음 반복의 마지막 자세이므로 360도 프레임을 중복하지 않는다.
  return { timeline, angles: timeline.frames.map(({ index }) => 360 * index / timeline.frames.length) };
}

function untilCancelled<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    promise.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    }, (cause: unknown) => {
      signal.removeEventListener("abort", abort);
      reject(cause);
    });
    if (signal.aborted) abort();
  });
}

export async function exportClayRotation(
  draw: (angle: number) => HTMLCanvasElement,
  seconds: number,
  signal: AbortSignal,
  onProgress: (ratio: number) => void,
): Promise<CreativeArtifact> {
  signal.throwIfAborted();
  const { timeline, angles } = planClayRotation(seconds);
  const work = new AbortController();
  const dimensions = { width: CLAY_SIZE, height: CLAY_SIZE };
  let encoder: VideoEncoder | undefined;
  let cancel: (() => void) | undefined;
  let bytes = 0;
  let timeout = false;
  const stop = () => {
    work.abort();
    cancel?.();
    if (encoder && encoder.state !== "closed") encoder.close();
  };
  const timer = setTimeout(() => { timeout = true; stop(); }, 60_000);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const codec = await untilCancelled(selectStudioVideoCodec({
      ...dimensions, fps: FPS, codecIds: ["vp9", "vp8"], bitrate: 3_500_000,
    }, defaultVideoEncoderProbe()), work.signal);
    work.signal.throwIfAborted();
    if (!codec || typeof VideoFrame === "undefined") {
      throw new Error(t("이 브라우저에서 회전 영상을 인코딩할 수 없어요. 현재 구도는 PNG로 저장할 수 있어요.", "Video encoding is unavailable here. You can still save a PNG of the current view."));
    }
    const remaining = new Map(timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
    const deps: WebCodecsVideoExportDeps = {
      createEncoder: (handlers) => {
        encoder = new VideoEncoder({
          output: (chunk, metadata) => {
            if (work.signal.aborted) return;
            const duration = remaining.get(chunk.timestamp);
            bytes += chunk.byteLength;
            if (!duration || !chunk.byteLength || bytes > MAX_OUTPUT_BYTES ||
              (metadata?.decoderConfig?.description?.byteLength ?? 0) > 65536) {
              handlers.error(new Error(t("영상 프레임의 시간과 용량을 확인해 주세요.", "Check the encoded frame timestamps and size.")));
              return;
            }
            remaining.delete(chunk.timestamp);
            handlers.output({
              type: chunk.type, timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength,
              copyTo: (target) => chunk.copyTo(target),
            }, metadata);
          },
          error: handlers.error,
        });
        return encoder;
      },
      createFrame: async ({ index, timestampUs, durationUs }) => {
        if (index % 4 === 0) await generatedVideoDelay(0, work.signal);
        work.signal.throwIfAborted();
        const surface = draw(angles[index]);
        return new VideoFrame(surface, { timestamp: timestampUs, duration: durationUs });
      },
      yieldToUi: () => generatedVideoDelay(0, work.signal),
    };
    const handle = startWebCodecsVideoExport({
      timeline, deps, maxQueueSize: 2, timestampScaleNs: 1_000,
      webmCodecId: codec.webmCodecId, codecString: codec.codecString,
      config: {
        ...dimensions, codec: codec.codecString, bitrate: codec.bitrate, framerate: FPS,
        hardwareAcceleration: codec.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference",
        bitrateMode: "variable", latencyMode: "quality", contentHint: "detail",
      },
      onProgress: ({ ratio }) => {
        work.signal.throwIfAborted();
        onProgress(ratio * 0.95);
      },
    });
    cancel = () => handle.cancel();
    const result = await untilCancelled(handle.done, work.signal);
    work.signal.throwIfAborted();
    if (remaining.size || result.frameCount !== timeline.frames.length || result.hasAudioTrack ||
      !result.bytes.byteLength || result.bytes.byteLength > MAX_OUTPUT_BYTES) {
      throw new Error(t("영상 프레임을 모두 담지 못했어요. 더 짧은 회전 시간을 선택해 주세요.", "Some frames could not be saved. Try a shorter rotation."));
    }
    const blob = new Blob([Uint8Array.from(result.bytes).buffer], { type: "video/webm" });
    const verified = await probeGeneratedVideo(blob, work.signal);
    work.signal.throwIfAborted();
    if (verified.width !== CLAY_SIZE || verified.height !== CLAY_SIZE || Math.abs(verified.durationSec - seconds) > 0.05) {
      throw new Error(t("출력 영상의 크기나 길이가 설정과 달라요. 다시 시도해 주세요.", "The output dimensions or duration differ from your settings. Please try again."));
    }
    onProgress(1);
    return { blob, name: "clay-turntable.webm", kind: "video" };
  } catch (cause) {
    if (timeout) throw new Error(t("영상 처리 시간이 60초를 넘었어요. 더 단순한 모델을 사용해 주세요.", "Rendering exceeded 60 seconds. Use a simpler model."), { cause });
    throw cause;
  } finally {
    signal.removeEventListener("abort", stop);
    clearTimeout(timer);
    stop();
  }
}
