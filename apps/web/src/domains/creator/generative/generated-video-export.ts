import {
  GENERATED_VIDEO_LIMITS, defaultGeneratedVideoEdit, generatedVideoDuration,
  generatedVideoOpacity, generatedVideoSourceTime, validateGeneratedVideoSequence,
  type EditableGeneratedClip, type GeneratedClip,
} from "./generated-video-edit";
import {
  assertGeneratedVideoActive, generatedVideoDelay, openGeneratedVideo,
  probeGeneratedVideo, seekGeneratedVideoFrame, type OpenGeneratedVideo,
} from "./generated-video-media";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../studio-webcodecs-capability";
import { planConstantRateTimeline } from "../studio-webcodecs-timeline";
import { startWebCodecsVideoExport, type WebCodecsVideoExportDeps } from "../export/studio-webcodecs-video-export";
import { probeAvc1EncoderConfig, startWebCodecsMp4Export } from "../export/studio-webcodecs-mp4-export";
import { mixGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { encodeGeneratedVideoOpus } from "./generated-video-opus";
import { generatedVideoCaptionAt, paintGeneratedVideoCaptions, validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type { GeneratedClip } from "./generated-video-edit";
const t = (ko: string, en: string) => translateBilingualPair("studio.generative.export", ko, en);
export interface GeneratedVideoExportOptions {
  readonly format?: "webm" | "mp4";
  readonly includeAudio?: boolean;
  readonly audioTracks?: readonly GeneratedVideoAudioTrack[];
  readonly captions?: readonly GeneratedVideoCaption[];
  readonly onAudioMixed?: (clippedSampleCount: number) => void;
}

function paintFrame(context: CanvasRenderingContext2D, video: HTMLVideoElement, clip: EditableGeneratedClip, localSec: number, timedCaption: string): void {
  const { width, height } = GENERATED_VIDEO_LIMITS;
  context.fillStyle = "#10151f"; context.fillRect(0, 0, width, height);
  const fit = Math.min(width / video.videoWidth, height / video.videoHeight);
  context.save(); context.globalAlpha = generatedVideoOpacity(clip.edit, localSec);
  context.drawImage(video, (width - video.videoWidth * fit) / 2, (height - video.videoHeight * fit) / 2, video.videoWidth * fit, video.videoHeight * fit);
  context.restore();
  paintGeneratedVideoCaptions(context, width, height, clip.caption, timedCaption);
}

/** 실제 원본 프레임을 seek하고 기존 WebCodecs·WebM 경로에 명시적 시간을 전달한다. */
export async function exportGeneratedClips(clips: readonly GeneratedClip[], signal: AbortSignal, onProgress: (value: number) => void, options: GeneratedVideoExportOptions = {}): Promise<Blob> {
  assertGeneratedVideoActive(signal);
  if (!clips.length || clips.length > GENERATED_VIDEO_LIMITS.maxClips) throw new RangeError("1~8개 영상 구간을 선택해 주세요.");
  const format = options.format ?? "webm";
  const snapshots = clips.map((clip) => ({ ...clip, edit: clip.edit ? { ...clip.edit } : undefined }));
  const audioTracks = options.audioTracks?.map((track) => ({ ...track })) ?? [];
  const captions = options.captions?.map((cue) => ({ ...cue })) ?? [];
  if (format !== "webm" && format !== "mp4") throw new Error(t("지원하지 않는 영상 출력 형식이에요.", "This video output format is not supported."));
  if (options.includeAudio && !audioTracks.length) throw new Error(t("오디오 포함을 켰어요. WAV·MP3를 배치하거나 무음 출력을 직접 선택해 주세요.", "Audio is enabled. Place a WAV or MP3, or explicitly choose silent output."));
  const { width, height, framesPerSecond: fps } = GENERATED_VIDEO_LIMITS;
  const probe = defaultVideoEncoderProbe();
  const codec = format === "webm" ? await selectStudioVideoCodec({ width, height, fps, bitrate: 6_000_000, codecIds: ["vp9", "vp8"] }, probe) : null;
  const mp4Codec = format === "mp4" && probe ? await probeAvc1EncoderConfig({ width, height, fps, bitrate: 6_000_000 }, probe) : null;
  assertGeneratedVideoActive(signal);
  if ((!codec && !mp4Codec) || typeof VideoFrame === "undefined") throw new Error(t(`이 브라우저는 프레임 단위 ${format === "mp4" ? "H.264 MP4" : "WebM"} 출력을 지원하지 않아요. 영상 가져오기·편집·원본 다운로드는 계속 사용할 수 있어요.`, `This browser does not support frame-accurate ${format === "mp4" ? "H.264 MP4" : "WebM"} export. Importing, editing, and downloading originals remain available.`));
  if (mp4Codec && options.includeAudio && !document.createElement("video").canPlayType(`video/mp4; codecs="${mp4Codec.codecString},sowt"`)) throw new Error(t("이 브라우저는 MP4의 PCM(sowt) 오디오 재생을 지원한다고 응답하지 않았어요. 오디오 WebM 또는 무음 MP4를 직접 선택해 주세요. 원본은 그대로 있어요.", "This browser does not report support for PCM (sowt) audio in MP4. Explicitly choose WebM with audio or silent MP4. Your originals are preserved."));
  const sources = new Map<Blob, Awaited<ReturnType<typeof probeGeneratedVideo>>>();
  const sequence: EditableGeneratedClip[] = [];
  for (const [index, clip] of snapshots.entries()) {
    let source = sources.get(clip.blob);
    if (!source) { source = await probeGeneratedVideo(clip.blob, signal); sources.set(clip.blob, source); }
    assertGeneratedVideoActive(signal);
    sequence.push({ ...clip, id: `clip-${index}`, name: `${index + 1}번 영상`, source, edit: clip.edit ?? defaultGeneratedVideoEdit(source.durationSec) });
  }
  const total = validateGeneratedVideoSequence(sequence);
  const timeline = planConstantRateTimeline({ frameCount: Math.ceil(total * fps - 0.000001), fps });
  const outputSec = timeline.durationUs / 1_000_000;
  validateGeneratedVideoCaptions(captions, outputSec);
  const mix = options.includeAudio ? await mixGeneratedVideoAudio(audioTracks, outputSec, signal) : null;
  assertGeneratedVideoActive(signal);
  if (mix) options.onAudioMixed?.(mix.clippedSampleCount);
  const opus = mix && format === "webm" ? await encodeGeneratedVideoOpus(mix, signal) : null;
  assertGeneratedVideoActive(signal);
  const frameDurations = new Map(timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
  const encodedTimes = new Set<number>();
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("이 브라우저는 영상 프레임 합성을 지원하지 않아요.");
  let opened: OpenGeneratedVideo | undefined;
  let currentBlob: Blob | undefined;
  let byteCount = 0;
  onProgress(0);
  const deps: WebCodecsVideoExportDeps = {
      createEncoder: (handlers) => new VideoEncoder({
        output: (chunk, metadata) => {
          byteCount += chunk.byteLength;
          if (byteCount > GENERATED_VIDEO_LIMITS.maxOutputBytes) handlers.error(new Error("출력 영상이 256 MiB 한도를 넘었어요."));
          else {
            const duration = frameDurations.get(chunk.timestamp);
            if (duration === undefined || encodedTimes.has(chunk.timestamp)) {
              handlers.error(new Error("인코더가 원본 편집 시간과 다른 프레임을 반환했어요."));
              return;
            }
            encodedTimes.add(chunk.timestamp);
            // 일부 코덱은 chunk.duration을 생략한다. 명시적으로 보낸 프레임 시간을 보존한다.
            handlers.output({ type: chunk.type, timestamp: chunk.timestamp, duration, byteLength: chunk.byteLength, copyTo: (destination) => chunk.copyTo(destination) }, metadata);
          }
        },
        error: handlers.error,
      }),
      createFrame: async (frame) => {
        assertGeneratedVideoActive(signal);
        const atSec = frame.timestampUs / 1_000_000;
        let elapsed = 0;
        let selected = sequence.at(-1);
        for (const candidate of sequence) {
          const duration = generatedVideoDuration(candidate.edit);
          selected = candidate;
          if (atSec < elapsed + duration - 0.000001) break;
          elapsed += duration;
        }
        if (!selected) throw new Error("출력할 영상 구간이 없어요.");
        const localSec = Math.max(0, Math.min(generatedVideoDuration(selected.edit) - 0.000001, atSec - elapsed));
        if (currentBlob !== selected.blob) { opened?.dispose(); opened = await openGeneratedVideo(selected.blob, signal); currentBlob = selected.blob; }
        if (!opened) throw new Error("출력할 원본 영상이 없어요.");
        await seekGeneratedVideoFrame(opened.video, generatedVideoSourceTime(selected.edit, localSec), signal);
        paintFrame(context, opened.video, selected, localSec, generatedVideoCaptionAt(captions, atSec));
        assertGeneratedVideoActive(signal);
        return new VideoFrame(canvas, { timestamp: frame.timestampUs, duration: frame.durationUs });
      },
      yieldToUi: () => generatedVideoDelay(0, signal),
  };
  const common = { timeline, maxQueueSize: 4, deps, onProgress: (progress: { ratio: number }) => { assertGeneratedVideoActive(signal); onProgress(progress.ratio); } };
  const handle = codec ? startWebCodecsVideoExport({ ...common,
    config: { codec: codec.codecString, width, height, framerate: fps, bitrate: 6_000_000, bitrateMode: "variable", latencyMode: "quality", contentHint: "detail", hardwareAcceleration: codec.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference" },
    webmCodecId: codec.webmCodecId, codecString: codec.codecString, audioTrack: opus?.track, audioFrames: opus?.frames, timestampScaleNs: opus ? 100000 : undefined,
  }) : mp4Codec ? startWebCodecsMp4Export({ ...common, config: mp4Codec.config, codecString: mp4Codec.codecString,
    audioTrack: mix ? { pcmS16Le: mix.pcmS16Le, sampleRate: mix.sampleRate, channels: mix.channels } : null,
  }) : null;
  if (!handle) { canvas.width = 0; canvas.height = 0; throw new Error(t("사용할 영상 인코더가 없어요.", "No video encoder is available.")); }
  const cancel = () => handle.cancel(); signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await handle.done;
    assertGeneratedVideoActive(signal);
    if (result.frameCount !== timeline.frames.length) throw new Error("일부 영상 프레임이 출력되지 않았어요. 원본을 보존한 채 다시 시도해 주세요.");
    if (result.hasAudioTrack !== Boolean(mix)) throw new Error(t("요청한 오디오 트랙이 파일에 담기지 않았어요. 다운로드를 중단했어요.", "The requested audio track was not included. The download was stopped."));
    if (!result.bytes.byteLength || result.bytes.byteLength > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new Error("출력 영상 파일이 안전 용량 범위를 벗어났어요.");
    onProgress(1);
    return new Blob([Uint8Array.from(result.bytes).buffer], { type: format === "mp4" ? "video/mp4" : "video/webm" });
  } finally {
    signal.removeEventListener("abort", cancel);
    opened?.dispose(); canvas.width = 0; canvas.height = 0;
  }
}
