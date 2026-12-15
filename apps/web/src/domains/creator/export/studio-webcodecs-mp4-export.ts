/**
 * Studio WebCodecs — H.264/MP4 내보내기 오케스트레이터.
 */

import { isMp4AacAudioTrack, mp4MimeType, muxMp4, validateMp4AacAudioTrack, type Mp4AudioTrackInput } from "../timeline/webcodecs-mp4";
import type { StudioVideoEncoderProbe } from "../timeline/webcodecs-capability";
import type { StudioVideoTimeline } from "../studio-webcodecs-timeline";

import {
  WebCodecsExportCancelledError,
  type WebCodecsVideoExportDeps,
  type WebCodecsVideoExportProgress,
} from "./studio-webcodecs-video-export";

// ── AVC 인코더 설정 ───────────────────────────────────────────────────

export interface Avc1VideoEncoderConfig extends VideoEncoderConfig {
  avc: { format: "avc" | "annexb" };
}

export const AVC1_CODEC_CANDIDATES: readonly string[] = [
  "avc1.640033",
  "avc1.640028",
  "avc1.4d0028",
  "avc1.42001f",
];

const AVC_BITS_PER_PIXEL = 0.12 * 1.3;
const MIN_BITRATE = 2_500_000;
const MAX_BITRATE = 16_000_000;

export function recommendAvc1Bitrate(width: number, height: number, fps: number): number {
  const raw = width * height * fps * AVC_BITS_PER_PIXEL;
  return Math.round(Math.min(MAX_BITRATE, Math.max(MIN_BITRATE, raw)));
}

export function evenDimension(value: number): number {
  const floored = Math.floor(value);
  return Math.max(2, floored - (floored % 2));
}

export interface Avc1EncoderConfigRequest {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly bitrate?: number;
  readonly codecString: string;
  readonly hardwareAcceleration?: HardwareAcceleration;
}

export function buildAvc1VideoEncoderConfig(request: Avc1EncoderConfigRequest): Avc1VideoEncoderConfig {
  const width = evenDimension(request.width);
  const height = evenDimension(request.height);
  const fps = Math.max(1, Math.round(request.fps));
  return {
    codec: request.codecString,
    width,
    height,
    framerate: fps,
    bitrate: request.bitrate ?? recommendAvc1Bitrate(width, height, fps),
    bitrateMode: "variable",
    hardwareAcceleration: request.hardwareAcceleration ?? "no-preference",
    latencyMode: "quality",
    contentHint: "detail",
    avc: { format: "avc" },
  };
}

export interface Avc1ProbeResult {
  readonly config: Avc1VideoEncoderConfig;
  readonly codecString: string;
  readonly hardwarePreferenceAccepted: boolean;
}

export async function probeAvc1EncoderConfig(
  request: Omit<Avc1EncoderConfigRequest, "codecString" | "hardwareAcceleration">,
  probe: StudioVideoEncoderProbe,
): Promise<Avc1ProbeResult | null> {
  for (const hardwareAcceleration of ["prefer-hardware", "no-preference"] as const) {
    for (const codecString of AVC1_CODEC_CANDIDATES) {
      const config = buildAvc1VideoEncoderConfig({ ...request, codecString, hardwareAcceleration });
      try {
        const support = await probe.isConfigSupported(config);
        if (support?.supported === true) {
          return { config, codecString, hardwarePreferenceAccepted: hardwareAcceleration === "prefer-hardware" };
        }
      } catch {
        // 미지원 코덱 문자열 예외 무시
      }
    }
  }
  return null;
}

// ── 내보내기 실행 ─────────────────────────────────────────────────────

export interface WebCodecsMp4ExportRequest {
  readonly timeline: StudioVideoTimeline;
  readonly config: Avc1VideoEncoderConfig;
  readonly codecString?: string;
  readonly maxQueueSize?: number;
  readonly audioTrack?: Mp4AudioTrackInput | null;
  readonly onProgress?: (progress: WebCodecsVideoExportProgress) => void;
  readonly deps: WebCodecsVideoExportDeps;
}

export interface WebCodecsMp4ExportResult {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly durationSec: number;
  readonly frameCount: number;
  readonly keyFrameCount: number;
  readonly codecString: string;
  readonly hasAudioTrack: boolean;
}

export interface WebCodecsMp4ExportHandle {
  readonly done: Promise<WebCodecsMp4ExportResult>;
  cancel(): void;
}

const DEFAULT_MAX_QUEUE_SIZE = 8;

export function startWebCodecsMp4Export(request: WebCodecsMp4ExportRequest): WebCodecsMp4ExportHandle {
  const state = { cancelled: false };
  return {
    done: runWebCodecsMp4Export(request, state),
    cancel() {
      state.cancelled = true;
    },
  };
}

async function runWebCodecsMp4Export(
  request: WebCodecsMp4ExportRequest,
  state: { cancelled: boolean },
): Promise<WebCodecsMp4ExportResult> {
  const { timeline, deps } = request;
  const total = timeline.frames.length;
  if (total === 0) throw new Error("내보낼 프레임이 없어요.");
  if (!timeline.frames[0]?.keyFrame) throw new Error("타임라인 첫 프레임이 키프레임이 아니에요.");
  const aacAudio = request.audioTrack && isMp4AacAudioTrack(request.audioTrack) ? request.audioTrack : null;
  if (aacAudio) validateMp4AacAudioTrack(aacAudio);

  const maxQueueSize = Math.max(1, Math.round(request.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE));
  const chunks: { data: Uint8Array; timestampUs: number; durationUs: number; keyFrame: boolean }[] = [];
  let codecPrivate: Uint8Array | null = null;
  let encoderError: unknown = null;

  const encoder = deps.createEncoder({
    output(chunk, metadata) {
      if (state.cancelled || encoderError) return;
      const description = metadata?.decoderConfig?.description;
      if (description && !codecPrivate) codecPrivate = toBytes(description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({
        data,
        timestampUs: chunk.timestamp,
        durationUs: chunk.duration ?? 0,
        keyFrame: chunk.type === "key",
      });
    },
    error(error) {
      encoderError = error;
    },
  });

  const throwIfBroken = (): void => {
    if (state.cancelled) throw new WebCodecsExportCancelledError();
    if (encoderError) throw new Error("영상 인코딩 중 오류가 발생했어요. 다시 시도해주세요.");
  };

  try {
    encoder.configure(request.config);
    for (let index = 0; index < total; index += 1) {
      throwIfBroken();
      let guard = 0;
      while (encoder.encodeQueueSize >= maxQueueSize && !state.cancelled && !encoderError) {
        await deps.yieldToUi();
        guard += 1;
        if (guard > 100_000) throw new Error("인코더 큐가 소진되지 않아요. 다시 시도해주세요.");
      }
      throwIfBroken();

      const spec = timeline.frames[index];
      if (!spec) throw new Error("내보낼 영상 프레임을 찾지 못했어요.");
      const frame = await deps.createFrame(spec);
      try {
        throwIfBroken();
        encoder.encode(frame, { keyFrame: spec.keyFrame });
      } finally {
        frame.close();
      }
      request.onProgress?.({
        phase: "encode",
        encodedFrames: index + 1,
        totalFrames: total,
        ratio: (index + 1) / (total + 1),
      });
    }

    throwIfBroken();
    request.onProgress?.({ phase: "flush", encodedFrames: total, totalFrames: total, ratio: 1 });
    await encoder.flush();
    throwIfBroken();
    if (chunks.length === 0) throw new Error("인코딩된 영상 데이터가 없어요. 다시 시도해주세요.");
    if (!codecPrivate) throw new Error("인코더가 avcC 코덱 정보를 주지 않아 MP4를 만들 수 없어요.");

    request.onProgress?.({ phase: "finalize", encodedFrames: total, totalFrames: total, ratio: 1 });
    const muxed = muxMp4({
      width: request.config.width,
      height: request.config.height,
      codecPrivate,
      samples: chunks,
      audioTrack: request.audioTrack,
    });
    const codecString = request.codecString ?? request.config.codec;
    return {
      bytes: muxed.bytes,
      mimeType: mp4MimeType(codecString, aacAudio ? "mp4a.40.2" : undefined),
      durationSec: timeline.durationUs / 1_000_000,
      frameCount: chunks.length,
      keyFrameCount: chunks.filter((chunk) => chunk.keyFrame).length,
      codecString,
      hasAudioTrack: muxed.hasAudioTrack,
    };
  } finally {
    try {
      encoder.close();
    } catch {
      // 이미 닫힌 인코더 무시
    }
  }
}

function toBytes(source: AllowSharedBufferSource): Uint8Array {
  if (source instanceof Uint8Array) return new Uint8Array(source);
  if (ArrayBuffer.isView(source)) {
    return new Uint8Array(source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength));
  }
  return new Uint8Array(source.slice(0));
}

export function createWebCodecsMp4Blob(result: WebCodecsMp4ExportResult): Blob {
  return new Blob([result.bytes as unknown as BlobPart], { type: result.mimeType });
}

export function webCodecsMp4FileName(title: string): string {
  return `${title.trim() || "toonstudio"}-motion.mp4`;
}
