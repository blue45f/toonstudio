/**
 * Studio WebCodecs — WebM(Matroska) 컨테이너 muxer(순수 바이트 조립).
 *
 * VideoEncoder가 뱉는 EncodedVideoChunk 바이트와 선택적 오디오 프레임(Track #2)을
 * 재생 가능한 .webm/.mkv 호환 EBML 컨테이너로 감싼다. DOM·WebCodecs·시계에 전혀 의존하지 않는
 * 순수 함수라 node(vitest)에서 바이트 단위로 검증할 수 있다.
 * 기술 지원 여부와 구현 배포 상태는 studio-codec-legal-profile에서 별도로 검증하며, 이는
 * 로열티·특허·상표·라이선스 판단이나 공식 인증을 의미하지 않는다.
 */

import {
  studioWebmCodecLegalProfile,
  type StudioWebmCodecId,
} from "./workspace/codec-legal-profile";

// ── EBML 요소 ID(마커 비트 포함 정식 바이트열) ────────────────────────────

export const EBML_ID = {
  ebml: 0x1a45dfa3,
  ebmlVersion: 0x4286,
  ebmlReadVersion: 0x42f7,
  ebmlMaxIdLength: 0x42f2,
  ebmlMaxSizeLength: 0x42f3,
  docType: 0x4282,
  docTypeVersion: 0x4287,
  docTypeReadVersion: 0x4285,

  segment: 0x18538067,
  seekHead: 0x114d9b74,
  seek: 0x4dbb,
  seekId: 0x53ab,
  seekPosition: 0x53ac,

  info: 0x1549a966,
  timestampScale: 0x2ad7b1,
  muxingApp: 0x4d80,
  writingApp: 0x5741,
  duration: 0x4489,

  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  trackNumber: 0xd7,
  trackUid: 0x73c5,
  trackType: 0x83,
  flagLacing: 0x9c,
  codecId: 0x86,
  codecPrivate: 0x63a2,
  codecDelay: 0x56aa,
  seekPreRoll: 0x56bb,
  defaultDuration: 0x23e383,
  video: 0xe0,
  pixelWidth: 0xb0,
  pixelHeight: 0xba,
  colour: 0x55b0,
  matrixCoefficients: 0x55b1,
  colourRange: 0x55b9,
  transferCharacteristics: 0x55ba,
  colourPrimaries: 0x55bb,
  audio: 0xe1,
  samplingFrequency: 0xb5,
  channels: 0x9f,
  bitDepth: 0x6264,

  cluster: 0x1f43b675,
  timestamp: 0xe7,
  simpleBlock: 0xa3,
  blockGroup: 0xa0,
  block: 0xa1,
  discardPadding: 0x75a2,

  cues: 0x1c53bb6b,
  cuePoint: 0xbb,
  cueTime: 0xb3,
  cueTrackPositions: 0xb7,
  cueTrack: 0xf7,
  cueClusterPosition: 0xf1,
} as const;

export type WebmVideoCodecId = StudioWebmCodecId;
export type WebmAudioCodecId = "A_OPUS" | "A_PCM/INT/LIT";

export const WEBM_VIDEO_TRACK_NUMBER = 1;
export const WEBM_VIDEO_TRACK_UID = 1;
export const WEBM_AUDIO_TRACK_NUMBER = 2;
export const WEBM_AUDIO_TRACK_UID = 2;
export const WEBM_DEFAULT_TIMESTAMP_SCALE_NS = 1_000_000;
export const WEBM_MAX_BLOCK_RELATIVE_TICKS = 32_767;
export const WEBM_DEFAULT_MAX_CLUSTER_MS = 5_000;
export const WEBM_WRITING_APP = "ToonStudio Studio";

const SEEK_POSITION_BYTES = 8;
const TRACK_TYPE_VIDEO = 1;
const TRACK_TYPE_AUDIO = 2;

// ── EBML 기본 인코딩(전부 순수) ───────────────────────────────────────────

export function ebmlIdBytes(id: number): Uint8Array {
  if (!Number.isInteger(id) || id <= 0) throw new Error(`잘못된 EBML ID: ${id}`);
  const length = id > 0xff_ff_ff ? 4 : id > 0xff_ff ? 3 : id > 0xff ? 2 : 1;
  const bytes = new Uint8Array(length);
  for (let i = length - 1; i >= 0; i -= 1) {
    bytes[i] = (id >>> ((length - 1 - i) * 8)) & 0xff;
  }
  return bytes;
}

export function vintLength(value: number): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`잘못된 vint 값: ${value}`);
  for (let length = 1; length <= 7; length += 1) {
    if (value < 2 ** (7 * length) - 1) return length;
  }
  throw new Error(`vint로 표현할 수 없는 값: ${value}`);
}

export function encodeVint(value: number, length = vintLength(value)): Uint8Array {
  const bytes = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  bytes[0]! |= 1 << (8 - length);
  return bytes;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function ebmlElement(id: number, payload: Uint8Array): Uint8Array {
  const idBytes = ebmlIdBytes(id);
  const sizeBytes = encodeVint(payload.length);
  return concatBytes([idBytes, sizeBytes, payload]);
}

export function ebmlUintBytes(value: number, fixedLength?: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0) throw new Error(`잘못된 EBML uint: ${value}`);
  let minLength = 1;
  let probe = value;
  while (probe > 0xff) {
    probe = Math.floor(probe / 256);
    minLength += 1;
  }
  const length = Math.max(minLength, fixedLength ?? 1);
  const bytes = new Uint8Array(length);
  let rest = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return bytes;
}

function ebmlUint(id: number, value: number, fixedLength?: number): Uint8Array {
  return ebmlElement(id, ebmlUintBytes(value, fixedLength));
}

export function ebmlFloat64Bytes(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, false);
  return bytes;
}

function ebmlFloat64(id: number, value: number): Uint8Array {
  return ebmlElement(id, ebmlFloat64Bytes(value));
}

function ebmlString(id: number, value: string): Uint8Array {
  return ebmlElement(id, new TextEncoder().encode(value));
}

// ── muxer 입력 ────────────────────────────────────────────────────────────

export interface WebmVideoTrackSpec {
  codecId: WebmVideoCodecId;
  width: number;
  height: number;
  codecPrivate?: Uint8Array | null;
  defaultDurationNs?: number | null;
  /** Actual encoded color space, not the RGB input canvas color space. */
  colorSpace?: VideoColorSpaceInit | null;
}

export interface WebmAudioTrackSpec {
  readonly codecId: WebmAudioCodecId;
  readonly sampleRate: number;
  readonly channels: number;
  readonly bitDepth?: number;
  readonly codecPrivate?: Uint8Array | null;
  /** OpusHead의 pre-skip을 48kHz 기준 나노초로 바꾼 값이다. */
  readonly codecDelayNs?: number;
  readonly seekPreRollNs?: number;
}

export interface WebmFrameInput {
  data: Uint8Array;
  timestampUs: number;
  durationUs?: number;
  keyFrame: boolean;
}

export interface WebmAudioFrameInput {
  readonly data: Uint8Array;
  readonly timestampUs: number;
  readonly durationUs?: number;
  /** 마지막 Opus 패킷 뒤의 인코더 패딩만 제거한다. 원본 PCM을 자르는 용도가 아니다. */
  readonly discardPaddingNs?: number;
}

export interface WebmMuxOptions {
  track: WebmVideoTrackSpec;
  frames: readonly WebmFrameInput[];
  audioTrack?: WebmAudioTrackSpec | null;
  audioFrames?: readonly WebmAudioFrameInput[];
  timestampScaleNs?: number;
  maxClusterMs?: number;
  writingApp?: string;
}

export interface WebmMuxResult {
  bytes: Uint8Array;
  clusterCount: number;
  durationTicks: number;
  hasAudioTrack: boolean;
}

// ── 내부 조립 ─────────────────────────────────────────────────────────────

function ebmlHeaderBytes(versionFour = false): Uint8Array {
  return ebmlElement(
    EBML_ID.ebml,
    concatBytes([
      ebmlUint(EBML_ID.ebmlVersion, 1),
      ebmlUint(EBML_ID.ebmlReadVersion, 1),
      ebmlUint(EBML_ID.ebmlMaxIdLength, 4),
      ebmlUint(EBML_ID.ebmlMaxSizeLength, 8),
      ebmlString(EBML_ID.docType, "webm"),
      ebmlUint(EBML_ID.docTypeVersion, versionFour ? 4 : 2),
      ebmlUint(EBML_ID.docTypeReadVersion, 2),
    ])
  );
}

function infoBytes(timestampScaleNs: number, durationTicks: number, writingApp: string): Uint8Array {
  return ebmlElement(
    EBML_ID.info,
    concatBytes([
      ebmlUint(EBML_ID.timestampScale, timestampScaleNs),
      ebmlString(EBML_ID.muxingApp, writingApp),
      ebmlString(EBML_ID.writingApp, writingApp),
      ebmlFloat64(EBML_ID.duration, durationTicks),
    ])
  );
}

// Matroska Colour codes follow ITU-T H.273 (WebCodecs color space enums).
const MATRIX_COEFFICIENTS = new Map<string, number>([["rgb", 0], ["bt709", 1], ["bt470bg", 5], ["smpte170m", 6], ["bt2020-ncl", 9]]);
const TRANSFER_CHARACTERISTICS = new Map<string, number>([["bt709", 1], ["smpte170m", 6], ["linear", 8], ["iec61966-2-1", 13], ["pq", 16], ["hlg", 18]]);
const COLOUR_PRIMARIES = new Map<string, number>([["bt709", 1], ["bt470bg", 5], ["smpte170m", 6], ["bt2020", 9], ["smpte432", 12]]);

function videoColourBytes(color: VideoColorSpaceInit | null | undefined): Uint8Array {
  const entries: readonly [number, number | undefined][] = [
    [EBML_ID.matrixCoefficients, MATRIX_COEFFICIENTS.get(color?.matrix ?? "")],
    [EBML_ID.colourRange, typeof color?.fullRange === "boolean" ? (color.fullRange ? 2 : 1) : undefined],
    [EBML_ID.transferCharacteristics, TRANSFER_CHARACTERISTICS.get(color?.transfer ?? "")],
    [EBML_ID.colourPrimaries, COLOUR_PRIMARIES.get(color?.primaries ?? "")],
  ];
  const parts = entries.flatMap(([id, value]) => value === undefined ? [] : [ebmlUint(id, value)]);
  return parts.length ? ebmlElement(EBML_ID.colour, concatBytes(parts)) : new Uint8Array(0);
}

function tracksBytes(track: WebmVideoTrackSpec, audioTrack: WebmAudioTrackSpec | null | undefined, colour: Uint8Array): Uint8Array {
  const videoParts: Uint8Array[] = [
    ebmlUint(EBML_ID.trackNumber, WEBM_VIDEO_TRACK_NUMBER),
    ebmlUint(EBML_ID.trackUid, WEBM_VIDEO_TRACK_UID),
    ebmlUint(EBML_ID.trackType, TRACK_TYPE_VIDEO),
    ebmlUint(EBML_ID.flagLacing, 0),
    ebmlString(EBML_ID.codecId, track.codecId),
  ];
  if (track.codecPrivate && track.codecPrivate.length > 0) {
    videoParts.push(ebmlElement(EBML_ID.codecPrivate, track.codecPrivate));
  }
  if (track.defaultDurationNs && track.defaultDurationNs > 0) {
    videoParts.push(ebmlUint(EBML_ID.defaultDuration, Math.round(track.defaultDurationNs)));
  }
  videoParts.push(
    ebmlElement(
      EBML_ID.video,
      concatBytes([
        ebmlUint(EBML_ID.pixelWidth, Math.max(1, Math.round(track.width))),
        ebmlUint(EBML_ID.pixelHeight, Math.max(1, Math.round(track.height))),
        colour,
      ])
    )
  );
  const trackEntries: Uint8Array[] = [ebmlElement(EBML_ID.trackEntry, concatBytes(videoParts))];

  if (audioTrack) {
    const audioMetaParts: Uint8Array[] = [
      ebmlFloat64(EBML_ID.samplingFrequency, Math.max(8000, audioTrack.sampleRate)),
      ebmlUint(EBML_ID.channels, Math.max(1, Math.round(audioTrack.channels))),
    ];
    if (audioTrack.bitDepth && audioTrack.bitDepth > 0) {
      audioMetaParts.push(ebmlUint(EBML_ID.bitDepth, Math.round(audioTrack.bitDepth)));
    }
    const audioParts: Uint8Array[] = [
      ebmlUint(EBML_ID.trackNumber, WEBM_AUDIO_TRACK_NUMBER),
      ebmlUint(EBML_ID.trackUid, WEBM_AUDIO_TRACK_UID),
      ebmlUint(EBML_ID.trackType, TRACK_TYPE_AUDIO),
      ebmlUint(EBML_ID.flagLacing, 0),
      ebmlString(EBML_ID.codecId, audioTrack.codecId),
    ];
    if (audioTrack.codecPrivate && audioTrack.codecPrivate.length > 0) {
      audioParts.push(ebmlElement(EBML_ID.codecPrivate, audioTrack.codecPrivate));
    }
    for (const [id, value] of [[EBML_ID.codecDelay, audioTrack.codecDelayNs], [EBML_ID.seekPreRoll, audioTrack.seekPreRollNs]]) {
      if (value === undefined) continue;
      if (!Number.isSafeInteger(value) || value < 0 || id === undefined) throw new Error("Opus 지연 시간은 0 이상 정수 나노초여야 해요.");
      audioParts.push(ebmlUint(id, value));
    }
    audioParts.push(ebmlElement(EBML_ID.audio, concatBytes(audioMetaParts)));
    trackEntries.push(ebmlElement(EBML_ID.trackEntry, concatBytes(audioParts)));
  }

  return ebmlElement(EBML_ID.tracks, concatBytes(trackEntries));
}

export function simpleBlockBytes(
  trackNumber: number,
  relativeTicks: number,
  keyFrame: boolean,
  data: Uint8Array
): Uint8Array {
  if (relativeTicks < -32_768 || relativeTicks > WEBM_MAX_BLOCK_RELATIVE_TICKS) {
    throw new Error(`SimpleBlock 상대 타임스탬프 범위를 벗어났어요: ${relativeTicks}`);
  }
  const header = new Uint8Array(3);
  new DataView(header.buffer).setInt16(0, relativeTicks, false);
  header[2] = keyFrame ? 0x80 : 0x00;
  return ebmlElement(
    EBML_ID.simpleBlock,
    concatBytes([encodeVint(trackNumber), header, data])
  );
}

interface ClusterBlockEntry {
  trackNumber: number;
  relativeTicks: number;
  keyFrame: boolean;
  data: Uint8Array;
  discardPaddingNs?: number;
}

interface ClusterPlanEntry {
  startTicks: number;
  frames: ClusterBlockEntry[];
}

export function planWebmClusters(
  frameTicks: readonly { ticks: number; keyFrame: boolean; data: Uint8Array }[],
  maxClusterTicks: number
): ClusterPlanEntry[] {
  const clusters: ClusterPlanEntry[] = [];
  let current: ClusterPlanEntry | null = null;
  for (const frame of frameTicks) {
    const relative = current ? frame.ticks - current.startTicks : 0;
    const overflow =
      current !== null &&
      (relative > Math.min(maxClusterTicks, WEBM_MAX_BLOCK_RELATIVE_TICKS) ||
        (frame.keyFrame && current.frames.length > 0));
    if (current === null || overflow) {
      current = { startTicks: frame.ticks, frames: [] };
      clusters.push(current);
    }
    current.frames.push({
      trackNumber: WEBM_VIDEO_TRACK_NUMBER,
      relativeTicks: frame.ticks - current.startTicks,
      keyFrame: frame.keyFrame,
      data: frame.data,
    });
  }
  return clusters;
}

function interleaveAudioIntoClusters(
  clusters: ClusterPlanEntry[],
  audioTicked: readonly { ticks: number; data: Uint8Array; discardPaddingNs?: number }[],
  strictTiming = false,
): void {
  if (clusters.length === 0 || audioTicked.length === 0) return;
  for (const audio of audioTicked) {
    let targetIdx = clusters.length - 1;
    for (let c = 0; c < clusters.length - 1; c += 1) {
      if (audio.ticks < clusters[c + 1]!.startTicks) {
        targetIdx = c;
        break;
      }
    }
    const cluster = clusters[targetIdx]!;
    const rawRel = audio.ticks - cluster.startTicks;
    if (strictTiming && (rawRel < -32_768 || rawRel > WEBM_MAX_BLOCK_RELATIVE_TICKS)) throw new Error("Opus 패킷 시간이 클러스터 범위를 벗어났어요.");
    const clampedRel = Math.max(-32_768, Math.min(WEBM_MAX_BLOCK_RELATIVE_TICKS, rawRel));
    cluster.frames.push({
      trackNumber: WEBM_AUDIO_TRACK_NUMBER,
      relativeTicks: clampedRel,
      keyFrame: true,
      data: audio.data,
      discardPaddingNs: audio.discardPaddingNs,
    });
  }
  for (const cluster of clusters) {
    cluster.frames.sort((a, b) =>
      a.relativeTicks !== b.relativeTicks
        ? a.relativeTicks - b.relativeTicks
        : a.trackNumber - b.trackNumber,
    );
  }
}

function clusterBytes(cluster: ClusterPlanEntry): Uint8Array {
  const parts: Uint8Array[] = [ebmlUint(EBML_ID.timestamp, cluster.startTicks)];
  for (const frame of cluster.frames) {
    if (frame.discardPaddingNs !== undefined) {
      // DiscardPadding은 signed EBML 정수다. 양수 끝 패딩도 부호 비트를 예약한다.
      let length = 1;
      while (frame.discardPaddingNs >= 2 ** (8 * length - 1)) length++;
      const header = new Uint8Array(3);
      new DataView(header.buffer).setInt16(0, frame.relativeTicks, false);
      parts.push(ebmlElement(EBML_ID.blockGroup, concatBytes([
        ebmlElement(EBML_ID.block, concatBytes([encodeVint(frame.trackNumber), header, frame.data])),
        ebmlElement(EBML_ID.discardPadding, ebmlUintBytes(frame.discardPaddingNs, length)),
      ])));
      continue;
    }
    parts.push(
      simpleBlockBytes(
        frame.trackNumber ?? WEBM_VIDEO_TRACK_NUMBER,
        frame.relativeTicks,
        frame.keyFrame,
        frame.data,
      )
    );
  }
  return ebmlElement(EBML_ID.cluster, concatBytes(parts));
}

function cuesBytes(cuePoints: readonly { timeTicks: number; clusterPosition: number }[]): Uint8Array {
  const points = cuePoints.map((point) =>
    ebmlElement(
      EBML_ID.cuePoint,
      concatBytes([
        ebmlUint(EBML_ID.cueTime, point.timeTicks),
        ebmlElement(
          EBML_ID.cueTrackPositions,
          concatBytes([
            ebmlUint(EBML_ID.cueTrack, WEBM_VIDEO_TRACK_NUMBER),
            ebmlUint(EBML_ID.cueClusterPosition, point.clusterPosition),
          ])
        ),
      ])
    )
  );
  return ebmlElement(EBML_ID.cues, concatBytes(points));
}

function seekEntryBytes(targetId: number, position: number): Uint8Array {
  return ebmlElement(
    EBML_ID.seek,
    concatBytes([
      ebmlElement(EBML_ID.seekId, ebmlIdBytes(targetId)),
      ebmlElement(EBML_ID.seekPosition, ebmlUintBytes(position, SEEK_POSITION_BYTES)),
    ])
  );
}

function seekHeadBytes(infoPos: number, tracksPos: number, cuesPos: number): Uint8Array {
  return ebmlElement(
    EBML_ID.seekHead,
    concatBytes([
      seekEntryBytes(EBML_ID.info, infoPos),
      seekEntryBytes(EBML_ID.tracks, tracksPos),
      seekEntryBytes(EBML_ID.cues, cuesPos),
    ])
  );
}

export const WEBM_SEEK_HEAD_BYTES = seekHeadBytes(0, 0, 0).length;

// ── 공개 API ──────────────────────────────────────────────────────────────

export function ticksFromMicroseconds(timestampUs: number, timestampScaleNs: number): number {
  return Math.round((timestampUs * 1000) / timestampScaleNs);
}

export function muxWebm(options: WebmMuxOptions): WebmMuxResult {
  const { track, frames } = options;
  studioWebmCodecLegalProfile(track.codecId);
  if (frames.length === 0) throw new Error("WebM으로 묶을 프레임이 없어요.");
  if (!frames[0]!.keyFrame) throw new Error("첫 프레임은 키프레임이어야 해요.");
  const timestampScaleNs = Math.max(1, Math.round(options.timestampScaleNs ?? WEBM_DEFAULT_TIMESTAMP_SCALE_NS));
  const maxClusterTicks = Math.max(
    1,
    ticksFromMicroseconds((options.maxClusterMs ?? WEBM_DEFAULT_MAX_CLUSTER_MS) * 1000, timestampScaleNs)
  );
  const writingApp = options.writingApp ?? WEBM_WRITING_APP;

  const ticked = frames.map((frame, index) => {
    if (frame.timestampUs < 0) throw new Error("음수 타임스탬프는 담을 수 없어요.");
    if (index > 0 && frame.timestampUs < frames[index - 1]!.timestampUs) {
      throw new Error("프레임 타임스탬프가 오름차순이 아니에요.");
    }
    return {
      ticks: ticksFromMicroseconds(frame.timestampUs, timestampScaleNs),
      keyFrame: frame.keyFrame,
      data: frame.data,
    };
  });

  const hasAudioTrack = Boolean(
    options.audioTrack && options.audioFrames && options.audioFrames.length > 0,
  );
  const opusTiming = hasAudioTrack && (options.audioTrack?.codecDelayNs !== undefined || options.audioTrack?.seekPreRollNs !== undefined || options.audioFrames?.some((frame) => frame.discardPaddingNs !== undefined) === true);
  const audioTicked =
    hasAudioTrack && options.audioFrames
      ? options.audioFrames.map((af, index) => {
          if (opusTiming && (!Number.isFinite(af.timestampUs) || af.timestampUs < 0 || af.timestampUs < (options.audioFrames?.[index - 1]?.timestampUs ?? 0))) throw new Error("Opus 패킷 시간은 먼저 공통 기준으로 정규화해야 해요.");
          if (af.discardPaddingNs !== undefined && (!Number.isSafeInteger(af.discardPaddingNs) || af.discardPaddingNs < 0 || index !== (options.audioFrames?.length ?? 0) - 1 || (af.durationUs !== undefined && af.discardPaddingNs > af.durationUs * 1000))) throw new Error("Opus 끝 패딩은 마지막 패킷 길이 안의 정수 나노초여야 해요.");
          return { ticks: ticksFromMicroseconds(Math.max(0, af.timestampUs), timestampScaleNs), data: af.data, discardPaddingNs: af.discardPaddingNs };
        })
      : [];

  const lastFrame = frames[frames.length - 1]!;
  const durationTicks = ticksFromMicroseconds(
    lastFrame.timestampUs + Math.max(0, lastFrame.durationUs ?? 0),
    timestampScaleNs
  );

  const clusters = planWebmClusters(ticked, maxClusterTicks);
  if (hasAudioTrack) {
    interleaveAudioIntoClusters(clusters, audioTicked, opusTiming);
  }
  const clusterChunks = clusters.map((cluster) => clusterBytes(cluster));

  const info = infoBytes(timestampScaleNs, durationTicks, writingApp);
  const colour = videoColourBytes(track.colorSpace);
  const tracks = tracksBytes(track, hasAudioTrack ? options.audioTrack : null, colour);

  const infoPos = WEBM_SEEK_HEAD_BYTES;
  const tracksPos = infoPos + info.length;
  const clustersPos = tracksPos + tracks.length;
  const cuePoints: { timeTicks: number; clusterPosition: number }[] = [];
  let cursor = clustersPos;
  clusters.forEach((cluster, index) => {
    cuePoints.push({ timeTicks: cluster.startTicks, clusterPosition: cursor });
    cursor += clusterChunks[index]!.length;
  });
  const cues = cuesBytes(cuePoints);
  const seekHead = seekHeadBytes(infoPos, tracksPos, cursor);

  const segmentPayload = concatBytes([seekHead, info, tracks, ...clusterChunks, cues]);
  const bytes = concatBytes([ebmlHeaderBytes(opusTiming || colour.length > 0), ebmlElement(EBML_ID.segment, segmentPayload)]);
  return { bytes, clusterCount: clusters.length, durationTicks, hasAudioTrack };
}

export function webmMimeType(codecString?: string): string {
  return codecString ? `video/webm; codecs="${codecString}"` : "video/webm";
}
