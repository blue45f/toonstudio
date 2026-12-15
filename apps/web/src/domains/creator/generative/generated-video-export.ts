import { studioMediaProvenanceSchema } from "../media-provenance/studio-media-provenance";
import {
  GENERATED_VIDEO_LIMITS, defaultGeneratedVideoEdit,
  type EditableGeneratedClip, type GeneratedClip,
} from "./generated-video-edit";
import {
  assertGeneratedVideoActive, generatedVideoDelay, probeGeneratedVideo,
} from "./generated-video-media";
import { defaultVideoEncoderProbe, selectStudioVideoCodec } from "../timeline/webcodecs-capability";
import { planConstantRateTimeline } from "../studio-webcodecs-timeline";
import { startWebCodecsVideoExport, type WebCodecsVideoExportDeps } from "../export/studio-webcodecs-video-export";
import { probeAvc1EncoderConfig, startWebCodecsMp4Export } from "../export/studio-webcodecs-mp4-export";
import { mixGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { encodeGeneratedVideoOpus } from "./generated-video-opus";
import { encodeGeneratedVideoAac } from "./generated-video-aac";
import { validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";
import { createGeneratedVideoComposition, createGeneratedVideoCompositionRenderer } from "./generated-video-composition";
import { generatedVideoSourceAudioPcmBytes, mixGeneratedVideoSourceAudio, readGeneratedVideoSourceAudio, type GeneratedVideoSourceAudio } from "./generated-video-source-audio";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { GENERATED_VIDEO_OUTPUT_LIMITS, assertGeneratedVideoExportBudget, generatedVideoOutputFrame, generatedVideoRgbaBudget, normalizeGeneratedVideoOutput, type GeneratedVideoOutputSettings } from "./generated-video-output";

export type { GeneratedClip } from "./generated-video-edit";
const t = (ko: string, en: string) => translateBilingualPair("studio.generative.export", ko, en);
export interface GeneratedVideoExportOptions {
  readonly format?: "webm" | "mp4";
  readonly outputSettings?: GeneratedVideoOutputSettings;
  readonly includeAudio?: boolean;
  readonly includeSourceAudio?: boolean;
  readonly sourceAudioVolumes?: Readonly<Record<string, number>>;
  readonly sourceAudio?: ReadonlyMap<Blob, GeneratedVideoSourceAudio>;
  /** PCM은 사용자가 선택한 ToonBridge 변환에 전달할 중간 MP4에만 사용한다. */
  readonly mp4AudioEncoding?: "aac" | "pcm";
  readonly audioTracks?: readonly GeneratedVideoAudioTrack[];
  readonly captions?: readonly GeneratedVideoCaption[];
  readonly onAudioMixed?: (clippedSampleCount: number) => void;
}

/** 실제 원본 프레임을 seek하고 기존 WebCodecs·WebM 경로에 명시적 시간을 전달한다. */
export async function exportGeneratedClips(clips: readonly GeneratedClip[], signal: AbortSignal, onProgress: (value: number) => void, options: GeneratedVideoExportOptions = {}): Promise<Blob> {
  assertGeneratedVideoActive(signal);
  if (!clips.length || clips.length > GENERATED_VIDEO_LIMITS.maxClips) throw new RangeError("1~8개 영상 구간을 선택해 주세요.");
  const format = options.format ?? "webm";
  const outputSettings = normalizeGeneratedVideoOutput(options.outputSettings);
  const outputFrame = generatedVideoOutputFrame(outputSettings);
  generatedVideoRgbaBudget(outputFrame, GENERATED_VIDEO_OUTPUT_LIMITS.maxEncoderQueue);
  const snapshots = clips.map((clip) => ({ ...clip, edit: clip.edit ? { ...clip.edit } : undefined, ...(clip.provenance ? { provenance: studioMediaProvenanceSchema.parse(clip.provenance) } : {}) }));
  const audioTracks = options.audioTracks?.map((track) => ({ ...track, ...(track.provenance ? { provenance: studioMediaProvenanceSchema.parse(track.provenance) } : {}) })) ?? [];
  const volumes = { ...options.sourceAudioVolumes };
  const captions = options.captions?.map((cue) => ({ ...cue })) ?? [];
  if (format !== "webm" && format !== "mp4") throw new Error(t("지원하지 않는 영상 출력 형식이에요.", "This video output format is not supported."));
  if (options.mp4AudioEncoding !== undefined && options.mp4AudioEncoding !== "aac" && options.mp4AudioEncoding !== "pcm") throw new Error(t("지원하지 않는 MP4 오디오 형식이에요.", "This MP4 audio encoding is not supported."));
  if (options.includeAudio && !audioTracks.length) throw new Error(t("오디오 포함을 켰어요. WAV·MP3를 배치하거나 무음 출력을 직접 선택해 주세요.", "Audio is enabled. Place a WAV or MP3, or explicitly choose silent output."));
  const { width, height, bitrate } = outputFrame;
  const fps = GENERATED_VIDEO_LIMITS.framesPerSecond;
  const probe = defaultVideoEncoderProbe();
  const codec = format === "webm" ? await selectStudioVideoCodec({ width, height, fps, bitrate, codecIds: ["vp9", "vp8"] }, probe) : null;
  const mp4Codec = format === "mp4" && probe ? await probeAvc1EncoderConfig({ width, height, fps, bitrate }, probe) : null;
  assertGeneratedVideoActive(signal);
  if ((!codec && !mp4Codec) || typeof VideoFrame === "undefined") throw new Error(t(`이 브라우저는 프레임 단위 ${format === "mp4" ? "H.264 MP4" : "WebM"} 출력을 지원하지 않아요. 영상 가져오기·편집·원본 다운로드는 계속 사용할 수 있어요.`, `This browser does not support frame-accurate ${format === "mp4" ? "H.264 MP4" : "WebM"} export. Importing, editing, and downloading originals remain available.`));
  const sources = new Map<Blob, Awaited<ReturnType<typeof probeGeneratedVideo>>>();
  const sequence: EditableGeneratedClip[] = [];
  for (const [index, clip] of snapshots.entries()) {
    let source = sources.get(clip.blob);
    if (!source) { source = await probeGeneratedVideo(clip.blob, signal); sources.set(clip.blob, source); }
    assertGeneratedVideoActive(signal);
    sequence.push({ ...clip,
      id: "id" in clip && typeof clip.id === "string" ? clip.id : `clip-${index}`,
      name: "name" in clip && typeof clip.name === "string" ? clip.name : `${index + 1}번 영상`,
      source, edit: clip.edit ?? defaultGeneratedVideoEdit(source.durationSec) });
  }
  const composition = createGeneratedVideoComposition(sequence, outputSettings);
  const timeline = planConstantRateTimeline({ frameCount: composition.frameCount, fps });
  const outputSec = timeline.durationUs / 1_000_000;
  validateGeneratedVideoCaptions(captions, outputSec);
  const includedTracks = options.includeAudio ? audioTracks : [];
  const sourceAudio = new Map<Blob, GeneratedVideoSourceAudio>();
  if (options.includeSourceAudio) {
    for (const clip of sequence) {
      if ((volumes[clip.id] ?? 1) <= 0 || sourceAudio.has(clip.blob)) continue;
      const source = options.sourceAudio?.get(clip.blob) ?? await readGeneratedVideoSourceAudio(clip.blob, signal);
      assertGeneratedVideoActive(signal);
      const next = new Map(sourceAudio).set(clip.blob, source);
      generatedVideoSourceAudioPcmBytes(next, audioTracks);
      sourceAudio.set(clip.blob, source);
    }
  }
  const originalBytes = [...new Set([...snapshots.map((clip) => clip.blob), ...audioTracks.map((track) => track.blob)])].reduce((sum, blob) => sum + blob.size, 0);
  const decodedAudioBytes = generatedVideoSourceAudioPcmBytes(sourceAudio, audioTracks);
  const expectedMixBytes = options.includeSourceAudio || options.includeAudio ? Math.ceil(outputSec * 48000 - 0.000001) * 4 : 0;
  assertGeneratedVideoExportBudget(outputFrame, { originalBytes, decodedAudioBytes, mixedAudioBytes: expectedMixBytes, encodedAudioBytes: 0 });
  const mix = options.includeSourceAudio
    ? await mixGeneratedVideoSourceAudio(composition, sourceAudio, { audioTracks: includedTracks, volumes, signal })
    : options.includeAudio ? await mixGeneratedVideoAudio(includedTracks, outputSec, signal) : null;
  assertGeneratedVideoActive(signal);
  if (mix) options.onAudioMixed?.(mix.clippedSampleCount);
  const opus = mix && format === "webm" ? await encodeGeneratedVideoOpus(mix, signal) : null;
  const aac = mix && format === "mp4" && options.mp4AudioEncoding !== "pcm" ? await encodeGeneratedVideoAac(mix, signal) : null;
  assertGeneratedVideoActive(signal);
  const encodedAudioBytes = opus ? opus.frames.reduce((sum, frame) => sum + frame.data.byteLength, opus.track.codecPrivate?.byteLength ?? 0)
    : aac ? aac.samples.reduce((sum, frame) => sum + frame.data.byteLength, aac.codecPrivate.byteLength)
      : mix && format === "mp4" ? mix.pcmS16Le.byteLength : 0;
  const buffers = { originalBytes, decodedAudioBytes, mixedAudioBytes: mix?.pcmS16Le.byteLength ?? 0, encodedAudioBytes };
  assertGeneratedVideoExportBudget(outputFrame, buffers);
  const frameDurations = new Map(timeline.frames.map((frame) => [frame.timestampUs, frame.durationUs]));
  const encodedTimes = new Set<number>();
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const renderer = createGeneratedVideoCompositionRenderer(canvas, composition, { captions, audioProvenance: includedTracks.flatMap((track) => track.volume > 0 && track.provenance ? [track.provenance] : []), signal });
  let byteCount = 0; let budgetFailure: Error | null = null;
  const deps: WebCodecsVideoExportDeps = {
      createEncoder: (handlers) => new VideoEncoder({
        output: (chunk, metadata) => {
          if (signal.aborted || budgetFailure) return;
          try {
            const descriptionBytes = metadata?.decoderConfig?.description?.byteLength ?? 0;
            if (!Number.isSafeInteger(chunk.byteLength) || chunk.byteLength < 1 || descriptionBytes > GENERATED_VIDEO_OUTPUT_LIMITS.maxCodecDescriptionBytes) throw new RangeError(t("인코더 출력 크기를 안전하게 확인할 수 없어요.", "The encoder output size cannot be safely verified."));
            assertGeneratedVideoExportBudget(outputFrame, buffers, byteCount + chunk.byteLength);
            byteCount += chunk.byteLength;
          } catch (cause) {
            budgetFailure = cause instanceof Error ? cause : new Error(t("출력 버퍼 한도를 넘었어요.", "The output buffer budget was exceeded."));
            handlers.error(budgetFailure); return;
          }
          {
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
        await renderer.render(frame.timestampUs / 1_000_000, signal);
        assertGeneratedVideoActive(signal);
        return new VideoFrame(canvas, { timestamp: frame.timestampUs, duration: frame.durationUs });
      },
      yieldToUi: () => generatedVideoDelay(0, signal),
  };
  const common = { timeline, maxQueueSize: GENERATED_VIDEO_OUTPUT_LIMITS.maxEncoderQueue, deps, onProgress: (progress: { ratio: number }) => { assertGeneratedVideoActive(signal); onProgress(progress.ratio); } };
  let cancel: (() => void) | undefined;
  try {
  onProgress(0);
  const handle = codec ? startWebCodecsVideoExport({ ...common,
    config: { codec: codec.codecString, width, height, framerate: fps, bitrate, bitrateMode: "variable", latencyMode: "quality", contentHint: "detail", hardwareAcceleration: codec.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference" },
    webmCodecId: codec.webmCodecId, codecString: codec.codecString, audioTrack: opus?.track, audioFrames: opus?.frames, timestampScaleNs: opus ? 100000 : undefined,
  }) : mp4Codec ? startWebCodecsMp4Export({ ...common, config: mp4Codec.config, codecString: mp4Codec.codecString,
    audioTrack: aac ?? (mix ? { pcmS16Le: mix.pcmS16Le, sampleRate: mix.sampleRate, channels: mix.channels } : null),
  }) : null;
  if (!handle) { canvas.width = 0; canvas.height = 0; throw new Error(t("사용할 영상 인코더가 없어요.", "No video encoder is available.")); }
  cancel = () => handle.cancel(); signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) handle.cancel();
    const result = await handle.done;
    assertGeneratedVideoActive(signal);
    if (result.frameCount !== timeline.frames.length) throw new Error("일부 영상 프레임이 출력되지 않았어요. 원본을 보존한 채 다시 시도해 주세요.");
    if (result.hasAudioTrack !== Boolean(mix)) throw new Error(t("요청한 오디오 트랙이 파일에 담기지 않았어요. 다운로드를 중단했어요.", "The requested audio track was not included. The download was stopped."));
    if (!result.bytes.byteLength || result.bytes.byteLength > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new Error("출력 영상 파일이 안전 용량 범위를 벗어났어요.");
    onProgress(1);
    return new Blob([Uint8Array.from(result.bytes).buffer], { type: format === "mp4" ? "video/mp4" : "video/webm" });
  } catch (cause) {
    assertGeneratedVideoActive(signal);
    throw budgetFailure ?? cause;
  } finally {
    if (cancel) signal.removeEventListener("abort", cancel);
    renderer.dispose(); canvas.width = 0; canvas.height = 0;
  }
}
