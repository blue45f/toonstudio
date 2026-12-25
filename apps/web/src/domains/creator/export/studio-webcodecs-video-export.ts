/**
 * Studio WebCodecs — 하드웨어 가속 영상 내보내기 오케스트레이터.
 */

import {
  muxWebm,
  webmMimeType,
  type WebmAudioFrameInput,
  type WebmAudioTrackSpec,
  type WebmVideoCodecId,
} from "../studio-webcodecs-webm";

import type { StudioVideoTimeline, StudioVideoTimelineFrame } from "../studio-webcodecs-timeline";

// ── 주입 심(WebCodecs 최소 서브셋) ────────────────────────────────────────

export interface EncodedVideoChunkLike {
  readonly type: "delta" | "key";
  readonly timestamp: number;
  readonly duration: number | null;
  readonly byteLength: number;
  copyTo(destination: AllowSharedBufferSource): void;
}

export interface EncodedVideoChunkMetadataLike {
  decoderConfig?: { description?: AllowSharedBufferSource | null; colorSpace?: VideoColorSpaceInit | null } | null;
}

export interface VideoFrameLike {
  close(): void;
}

export interface VideoEncoderLike {
  readonly encodeQueueSize: number;
  configure(config: VideoEncoderConfig): void;
  encode(frame: VideoFrameLike, options?: { keyFrame?: boolean }): void;
  flush(): Promise<void>;
  close(): void;
}

export interface WebCodecsVideoExportDeps {
  createEncoder(handlers: {
    output(chunk: EncodedVideoChunkLike, metadata?: EncodedVideoChunkMetadataLike): void;
    error(error: unknown): void;
  }): VideoEncoderLike;
  createFrame(frame: StudioVideoTimelineFrame): Promise<VideoFrameLike> | VideoFrameLike;
  yieldToUi(): Promise<void>;
}

export function createDefaultWebCodecsYield(): () => Promise<void> {
  return () => new Promise<void>((resolve) => setTimeout(resolve, 0));
}

// ── 취소 규약 ─────────────────────────────────────────────────────────────

export class WebCodecsExportCancelledError extends Error {
  constructor() {
    super("영상 내보내기를 취소했어요.");
    this.name = "WebCodecsExportCancelledError";
  }
}

export function isWebCodecsExportCancelled(error: unknown): boolean {
  return error instanceof WebCodecsExportCancelledError;
}

// ── 요청/결과 ─────────────────────────────────────────────────────────────

export interface WebCodecsVideoExportProgress {
  phase: "encode" | "finalize" | "flush";
  encodedFrames: number;
  totalFrames: number;
  ratio: number;
}

export interface WebCodecsVideoExportRequest {
  timeline: StudioVideoTimeline;
  config: VideoEncoderConfig;
  webmCodecId: WebmVideoCodecId;
  codecString?: string;
  maxQueueSize?: number;
  audioTrack?: WebmAudioTrackSpec | null;
  audioFrames?: readonly WebmAudioFrameInput[];
  /** 생략하면 기존 1ms 눈금을 유지한다. Opus 초기 지연의 반올림을 줄일 때 지정한다. */
  timestampScaleNs?: number;
  onProgress?: (progress: WebCodecsVideoExportProgress) => void;
  deps: WebCodecsVideoExportDeps;
}

export interface WebCodecsVideoExportResult {
  bytes: Uint8Array;
  mimeType: string;
  durationSec: number;
  frameCount: number;
  keyFrameCount: number;
  clusterCount: number;
  codecString: string;
  hasAudioTrack: boolean;
}

export interface WebCodecsVideoExportHandle {
  done: Promise<WebCodecsVideoExportResult>;
  cancel(): void;
}

interface RunState {
  cancelled: boolean;
}

const DEFAULT_MAX_QUEUE_SIZE = 8;

export function startWebCodecsVideoExport(
  request: WebCodecsVideoExportRequest
): WebCodecsVideoExportHandle {
  const state: RunState = { cancelled: false };
  return {
    done: runWebCodecsVideoExport(request, state),
    cancel() {
      state.cancelled = true;
    },
  };
}

async function runWebCodecsVideoExport(
  request: WebCodecsVideoExportRequest,
  state: RunState
): Promise<WebCodecsVideoExportResult> {
  const { timeline, deps } = request;
  const total = timeline.frames.length;
  if (total === 0) throw new Error("내보낼 프레임이 없어요.");
  if (!timeline.frames[0]!.keyFrame) throw new Error("타임라인 첫 프레임이 키프레임이 아니에요.");

  const maxQueueSize = Math.max(1, Math.round(request.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE));
  const chunks: { data: Uint8Array; timestampUs: number; durationUs: number; keyFrame: boolean }[] = [];
  let codecPrivate: Uint8Array | null = null;
  const colorSpace: VideoColorSpaceInit = {};
  let encoderError: unknown = null;

  const encoder = deps.createEncoder({
    output(chunk, metadata) {
      const description = metadata?.decoderConfig?.description;
      if (description && !codecPrivate) codecPrivate = toBytes(description);
      const encodedColor = metadata?.decoderConfig?.colorSpace;
      // A single WebM track cannot describe contradictory color spaces. Missing
      // metadata is not a different color space; preserve every known field.
      if (encodedColor) {
        for (const key of ["matrix", "fullRange", "transfer", "primaries"] as const) {
          const value = encodedColor[key];
          if (value == null) continue;
          if (colorSpace[key] != null && colorSpace[key] !== value) {
            encoderError = new Error("내보내는 중 인코더 색 공간이 변경되었어요.");
            return;
          }
          Object.assign(colorSpace, { [key]: value });
        }
      }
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

      const spec = timeline.frames[index]!;
      const frame = await deps.createFrame(spec);
      try {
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

    request.onProgress?.({ phase: "finalize", encodedFrames: total, totalFrames: total, ratio: 1 });
    const muxed = muxWebm({
      track: {
        codecId: request.webmCodecId,
        width: request.config.width,
        height: request.config.height,
        codecPrivate,
        colorSpace,
        defaultDurationNs: timeline.defaultFrameDurationNs,
      },
      frames: chunks.map((chunk) => ({
        data: chunk.data,
        timestampUs: chunk.timestampUs,
        durationUs: chunk.durationUs,
        keyFrame: chunk.keyFrame,
      })),
      audioTrack: request.audioTrack,
      audioFrames: request.audioFrames,
      timestampScaleNs: request.timestampScaleNs,
    });
    const codecString = request.codecString ?? request.config.codec;
    return {
      bytes: muxed.bytes,
      mimeType: webmMimeType(codecString),
      durationSec: timeline.durationUs / 1_000_000,
      frameCount: chunks.length,
      keyFrameCount: chunks.filter((chunk) => chunk.keyFrame).length,
      clusterCount: muxed.clusterCount,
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

export function createWebCodecsVideoBlob(result: WebCodecsVideoExportResult): Blob {
  return new Blob([result.bytes as unknown as BlobPart], { type: result.mimeType });
}

export function webCodecsVideoFileName(title: string, suffix: string): string {
  return `${title.trim() || "toonstudio"}-${suffix}.webm`;
}
