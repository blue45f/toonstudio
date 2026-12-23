import type {
  StudioHokusaiMaterialProfileId,
  StudioHokusaiNaturalMediaPresetId,
} from "./studio-hokusai-natural-media-contract";

export const STUDIO_HOKUSAI_LIVE_BRUSH_PROTOCOL_VERSION = 2 as const;
export const STUDIO_HOKUSAI_LIVE_SAMPLE_STRIDE = 6 as const;
export const STUDIO_HOKUSAI_LIVE_MAX_BATCH_SAMPLES = 4_096 as const;
// Hokusai's spatial slow-tracking filter becomes geometry-destructive when a
// mouse/legacy path has no sensor clock (or reports sub-millisecond batches).
// A deterministic 100 Hz floor preserves sparse authored curves while staying
// within the Studio pointer sampler's professional 120 Hz response class.
export const STUDIO_HOKUSAI_LIVE_MIN_SAMPLE_INTERVAL_MS = 10 as const;
export const STUDIO_HOKUSAI_LIVE_ADAPTER_VERSION =
  "0.3.0-packed-dirty-live-adapter.3-profile-routing" as const;

export interface StudioHokusaiLiveBrushConfig {
  /** Logical document extent is informational and may be much larger than the WASM surface. */
  readonly documentWidth: number;
  readonly documentHeight: number;
  /** Bounded stroke-local surface; never allocate a full vertical-webtoon document. */
  readonly surfaceWidth: number;
  readonly surfaceHeight: number;
  readonly logicalOriginX: number;
  readonly logicalOriginY: number;
  readonly segmentIndex: number;
  readonly presetId: StudioHokusaiNaturalMediaPresetId;
  readonly materialProfileId: StudioHokusaiMaterialProfileId;
  readonly color: `#${string}`;
  readonly opacity: number;
  readonly radiusPixels: number;
  readonly seed: number;
}

export interface StudioHokusaiLiveSampleLike {
  readonly x: number;
  readonly y: number;
  readonly pressure?: number;
  readonly tiltX?: number;
  readonly tiltY?: number;
  readonly timeMilliseconds?: number;
}

export interface StudioHokusaiLiveMessageIdentity {
  readonly version: typeof STUDIO_HOKUSAI_LIVE_BRUSH_PROTOCOL_VERSION;
  readonly requestId: number;
  readonly engineEpoch: number;
  readonly strokeId: string;
}

export interface StudioHokusaiLiveBeginMessage
  extends StudioHokusaiLiveMessageIdentity {
  readonly type: "studio-hokusai-live/begin";
  readonly config: StudioHokusaiLiveBrushConfig;
}

export interface StudioHokusaiLiveAppendMessage
  extends StudioHokusaiLiveMessageIdentity {
  readonly type: "studio-hokusai-live/append";
  readonly sequence: number;
  readonly sampleCount: number;
  readonly sampleStride: typeof STUDIO_HOKUSAI_LIVE_SAMPLE_STRIDE;
  readonly samples: ArrayBuffer;
}

export interface StudioHokusaiLiveFinishMessage
  extends StudioHokusaiLiveMessageIdentity {
  readonly type: "studio-hokusai-live/finish";
  readonly finalSequence: number;
}

export interface StudioHokusaiLiveFrameAckMessage
  extends StudioHokusaiLiveMessageIdentity {
  readonly type: "studio-hokusai-live/frame-ack";
  readonly sequence: number;
}

export interface StudioHokusaiLiveCancelMessage
  extends StudioHokusaiLiveMessageIdentity {
  readonly type: "studio-hokusai-live/cancel";
  readonly reason: "abort" | "epoch-replaced" | "user-cancelled";
}

export type StudioHokusaiLiveWorkerInboundMessage =
  | StudioHokusaiLiveBeginMessage
  | StudioHokusaiLiveAppendMessage
  | StudioHokusaiLiveFinishMessage
  | StudioHokusaiLiveFrameAckMessage
  | StudioHokusaiLiveCancelMessage;
const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/u;

export interface StudioHokusaiLivePackedSamples {
  readonly buffer: ArrayBuffer;
  readonly lastTimeMilliseconds: number;
}

export function packStudioHokusaiLiveSamples(
  samples: readonly StudioHokusaiLiveSampleLike[],
  previousBatchTimeMilliseconds: number | null = null,
): StudioHokusaiLivePackedSamples {
  if (
    samples.length === 0
    || samples.length > STUDIO_HOKUSAI_LIVE_MAX_BATCH_SAMPLES
  ) throw new Error("Hokusai live sample batch is empty or over budget.");
  if (
    previousBatchTimeMilliseconds !== null
    && (
      !Number.isFinite(previousBatchTimeMilliseconds)
      || previousBatchTimeMilliseconds < 0
    )
  ) throw new Error("Hokusai live sample clock is invalid.");
  const packed = new Float32Array(samples.length * STUDIO_HOKUSAI_LIVE_SAMPLE_STRIDE);
  let previousTime = previousBatchTimeMilliseconds
    ?? -STUDIO_HOKUSAI_LIVE_MIN_SAMPLE_INTERVAL_MS;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]!;
    const minimumTime = previousTime + STUDIO_HOKUSAI_LIVE_MIN_SAMPLE_INTERVAL_MS;
    const time = Math.max(
      0,
      minimumTime,
      sample.timeMilliseconds ?? minimumTime,
    );
    const values = [
      sample.x,
      sample.y,
      sample.pressure ?? 0.5,
      sample.tiltX ?? 0,
      sample.tiltY ?? 0,
      time,
    ];
    if (!values.every(Number.isFinite)) throw new Error("Hokusai live sample is not finite.");
    const offset = index * STUDIO_HOKUSAI_LIVE_SAMPLE_STRIDE;
    packed[offset] = sample.x;
    packed[offset + 1] = sample.y;
    packed[offset + 2] = Math.min(1, Math.max(0, sample.pressure ?? 0.5));
    packed[offset + 3] = Math.min(1, Math.max(-1, (sample.tiltX ?? 0) / 90));
    packed[offset + 4] = Math.min(1, Math.max(-1, (sample.tiltY ?? 0) / 90));
    packed[offset + 5] = time;
    previousTime = time;
  }
  return Object.freeze({
    buffer: packed.buffer,
    lastTimeMilliseconds: previousTime,
  });
}

export function studioHokusaiLiveInboundTransfers(
  message: StudioHokusaiLiveWorkerInboundMessage,
): readonly Transferable[] {
  return message.type === "studio-hokusai-live/append" ? [message.samples] : [];
}

export function isStudioHokusaiLiveSha256(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && HASH_PATTERN.test(value);
}
