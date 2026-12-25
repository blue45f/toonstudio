import { startWebCodecsVideoExport } from "../export/studio-webcodecs-video-export";
import { encodeGeneratedVideoOpus } from "../generative/generated-video-opus";
import { planConstantRateTimeline } from "../studio-webcodecs-timeline";
import { drawPromoFrame, loadPromoImages, promoFrameIsStaticEnding, releasePromoTextCache } from "./promo-canvas";
import { PROMO_FPS, promoFrameCount, promoSize, type PromoProject } from "./promo-model";
import { schedulePromoRecordingGains } from "./promo-recording-audio";
import type { PromoRecordingOptions } from "./promo-media";

const SAMPLE_RATE = 48_000;
const MAX_VIDEO_BYTES = 150_000_000;
const OPUS_CONFIG: AudioEncoderConfig = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128000, opus: { format: "opus", frameDuration: 20000 } };

function ensureActive(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("취소했어요.", "AbortError");
  if (document.hidden) throw new Error("다른 탭으로 이동해 녹화를 취소했어요. 정확한 영상 저장을 위해 이 탭을 유지해 주세요.");
}

/** 미리보기·기존 녹화와 같은 오디오 gain schedule으로 정확히 영상 길이만큼 렌더링한다. */
async function renderPromoAudio(project: PromoProject, signal: AbortSignal) {
  if (!project.audio && !project.voiceover) return null;
  const sampleFrames = project.seconds * SAMPLE_RATE;
  const context = new OfflineAudioContext(2, sampleFrames, SAMPLE_RATE);
  const decode = async (src: string) => {
    const data = await (await fetch(src, { signal })).arrayBuffer();
    ensureActive(signal);
    const buffer = await context.decodeAudioData(data);
    ensureActive(signal);
    if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 180) throw new Error("음원은 3분 이하의 오디오를 사용해 주세요.");
    return buffer;
  };
  const connect = (buffer: AudioBuffer, loop: boolean) => {
    const source = context.createBufferSource();
    source.buffer = buffer; source.loop = loop;
    const gain = context.createGain(); gain.gain.value = 0;
    source.connect(gain); gain.connect(context.destination);
    return { source, gain };
  };
  const music = project.audio ? connect(await decode(project.audio.src), true) : null;
  const narration = project.voiceover;
  const voice = narration ? connect(await decode(narration.src), false) : null;
  if (voice && narration && Math.abs((voice.source.buffer?.duration ?? 0) - narration.durationSec) > 0.1) throw new Error("내레이션 길이 정보가 일치하지 않아요. 음원을 다시 추가해 주세요.");
  schedulePromoRecordingGains(project, music?.gain.gain ?? null, voice?.gain.gain ?? null, 0);
  if (music) { music.source.start(0); music.source.stop(project.seconds); }
  if (voice && narration && narration.startSec < project.seconds) { voice.source.start(narration.startSec); voice.source.stop(project.seconds); }
  const rendered = await context.startRendering();
  ensureActive(signal);
  const pcmS16Le = new Uint8Array(sampleFrames * 4);
  const pcm = new DataView(pcmS16Le.buffer);
  const left = rendered.getChannelData(0), right = rendered.getChannelData(1);
  let clippedSampleCount = 0;
  for (let index = 0; index < sampleFrames; index += 1) {
    const l = left[index] ?? 0, r = right[index] ?? 0;
    if (Math.abs(l) > 1) clippedSampleCount += 1;
    if (Math.abs(r) > 1) clippedSampleCount += 1;
    pcm.setInt16(index * 4, Math.round(Math.max(-1, Math.min(1, l)) * (l < 0 ? 32768 : 32767)), true);
    pcm.setInt16(index * 4 + 2, Math.round(Math.max(-1, Math.min(1, r)) * (r < 0 ? 32768 : 32767)), true);
  }
  return encodeGeneratedVideoOpus({ pcmS16Le, sampleRate: SAMPLE_RATE, channels: 2, sampleFrames, durationSec: project.seconds, clippedSampleCount }, signal);
}

/** 지원되는 브라우저는 벽시계 캡처 대신 원본 프레임 시간을 명시한다. 미지원일 때만 기존 녹화로 돌아간다. */
export async function exportPromoFrames(project: PromoProject, { signal, onProgress, shortSide = 720 }: PromoRecordingOptions): Promise<Blob | null> {
  ensureActive(signal);
  const { width, height } = promoSize(project.ratio, shortSide);
  const config: VideoEncoderConfig = { codec: "vp8", width, height, framerate: PROMO_FPS, bitrate: shortSide === 1080 ? 10_000_000 : 5_000_000, latencyMode: "realtime" };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) return null;
  if ((project.audio || project.voiceover) && (typeof OfflineAudioContext === "undefined" || typeof AudioEncoder === "undefined" || typeof AudioData === "undefined" || !(await AudioEncoder.isConfigSupported(OPUS_CONFIG)).supported)) return null;
  ensureActive(signal);
  const timeline = planConstantRateTimeline({ frameCount: promoFrameCount(project), fps: PROMO_FPS });
  const durations = new Map(timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
  const encoded = new Set<number>();
  const images = await loadPromoImages(project, signal);
  const audio = await renderPromoAudio(project, signal);
  ensureActive(signal);
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("영상 캔버스를 만들지 못했어요.");
  let bytes = audio?.frames.reduce((sum, frame) => sum + frame.data.byteLength, 0) ?? 0;
  let lastProgress = -Infinity;
  const frameCache: { staticEnding: VideoFrame | null } = { staticEnding: null };
  const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  let cancel: (() => void) | undefined;
  const visibility = () => { if (document.hidden) cancel?.(); };
  document.addEventListener("visibilitychange", visibility);
  try {
    const handle = startWebCodecsVideoExport({ timeline, config, webmCodecId: "V_VP8", maxQueueSize: 4,
      audioTrack: audio?.track, audioFrames: audio?.frames, timestampScaleNs: audio ? 100000 : undefined,
      deps: {
        createEncoder: (handlers) => new VideoEncoder({ output: (chunk, metadata) => {
          if (signal.aborted) return;
          const duration = durations.get(chunk.timestamp);
          bytes += chunk.byteLength;
          if (duration === undefined || encoded.has(chunk.timestamp) || chunk.byteLength < 1 || bytes > MAX_VIDEO_BYTES) {
            handlers.error(new Error("인코더 출력이 원본 프레임 또는 저장 한도와 일치하지 않아요.")); return;
          }
          encoded.add(chunk.timestamp);
          handlers.output({ type: chunk.type, timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength, copyTo: (destination) => chunk.copyTo(destination) }, metadata);
        }, error: handlers.error }),
        createFrame: async (frame) => {
          if (frame.index % 4 === 0) await yieldToUi();
          ensureActive(signal);
          const timing = { timestamp: frame.timestampUs, duration: frame.durationUs };
          if (frameCache.staticEnding) return new VideoFrame(frameCache.staticEnding, timing);
          drawPromoFrame(ctx, project, images, frame.index, width, height);
          const rendered = new VideoFrame(canvas, timing);
          // 고정 종료 카드의 RGBA를 재사용하되 모든 30fps 프레임을 실제로 인코딩한다.
          if (promoFrameIsStaticEnding(project, frame.index)) frameCache.staticEnding = rendered.clone();
          return rendered;
        }, yieldToUi,
      }, onProgress: ({ ratio }) => {
        ensureActive(signal);
        const now = performance.now();
        if (now - lastProgress >= 200) { lastProgress = now; onProgress(Math.min(0.99, ratio)); }
      },
    });
    cancel = handle.cancel;
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted || document.hidden) cancel();
    const result = await handle.done;
    ensureActive(signal);
    if (result.frameCount !== timeline.frames.length || encoded.size !== timeline.frames.length || result.hasAudioTrack !== Boolean(audio) || !result.bytes.byteLength || result.bytes.byteLength > MAX_VIDEO_BYTES) throw new Error("영상 또는 오디오 프레임이 모두 저장되지 않았어요. 원본은 그대로 유지했어요.");
    onProgress(1);
    return new Blob([Uint8Array.from(result.bytes)], { type: "video/webm" });
  } finally {
    if (cancel) signal.removeEventListener("abort", cancel);
    document.removeEventListener("visibilitychange", visibility);
    frameCache.staticEnding?.close();
    releasePromoTextCache(ctx); canvas.width = 0; canvas.height = 0;
  }
}
