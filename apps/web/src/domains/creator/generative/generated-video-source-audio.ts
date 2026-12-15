import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { readMp4AacAudioSpecificConfig } from "../timeline/webcodecs-mp4";
import { generatedVideoAudioPcmBudget, validateGeneratedVideoAudioTracks, type GeneratedVideoAudioMix, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { createGeneratedVideoComposition, generatedVideoCompositionGain, type GeneratedVideoComposition } from "./generated-video-composition";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";
import { assertGeneratedVideoActive, generatedVideoDelay, probeGeneratedVideo } from "./generated-video-media";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.sourceAudio", ko, en);
const RATE = 48000;
const EPSILON = 0.000001;
const MAX_SOURCE_PCM_BYTES = 128 * 1024 * 1024;
const CHUNK_FRAMES = 32768;

export interface GeneratedVideoSourceAudio {
  readonly blob: Blob;
  readonly sampleRate: number;
  readonly channels: readonly Float32Array[];
  /** 원본 영상의 0초를 기준으로 한 오디오의 실제 시작 위치다. */
  readonly timelineStartSec: number;
  readonly durationSec: number;
}
export interface GeneratedVideoSourceAudioTiming {
  readonly timelineStartSec: number;
  readonly durationSec: number;
  readonly channels: number;
  readonly sampleRate: number;
  readonly codec: "aac" | "pcm" | "opus";
  readonly toleranceSec: number;
}

function timingError(): Error {
  return new Error(t("원본 영상의 오디오 시간을 안전하게 읽을 수 없어요. 단일 오디오가 연속된 MP4 또는 Opus WebM을 사용하거나 별도 WAV·MP3를 배치해 주세요. 원본은 유지돼요.", "The source audio timing cannot be read safely. Use an MP4 or Opus WebM with one continuous audio track, or place a separate WAV/MP3. The original is preserved."));
}
interface MediaBox { readonly type: string; readonly body: number; readonly end: number }
function mp4Boxes(bytes: Uint8Array, start: number, end: number): MediaBox[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const result: MediaBox[] = [];
  for (let at = start; at < end;) {
    if (at + 8 > end || result.length > 10000) throw timingError();
    const size = view.getUint32(at); let header = 8; let length = size;
    if (size === 1) { if (at + 16 > end) throw timingError(); const large = view.getBigUint64(at + 8); if (large > BigInt(bytes.length)) throw timingError(); length = Number(large); header = 16; }
    if (size === 0) length = end - at;
    if (length < header || at + length > end) throw timingError();
    result.push({ type: new TextDecoder().decode(bytes.subarray(at + 4, at + 8)), body: at + header, end: at + length }); at += length;
  }
  return result;
}
function child(bytes: Uint8Array, box: MediaBox, type: string): MediaBox {
  const found = mp4Boxes(bytes, box.body, box.end).find((entry) => entry.type === type);
  if (!found) throw timingError(); return found;
}
function mp4Clock(bytes: Uint8Array, box: MediaBox): { scale: number; duration: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const version = bytes[box.body];
  if (version !== 0 && version !== 1) throw timingError();
  const scaleAt = box.body + (version ? 20 : 12); const needed = version ? 12 : 8;
  if (scaleAt + needed > box.end) throw timingError();
  const duration = version ? Number(view.getBigUint64(scaleAt + 4)) : view.getUint32(scaleAt + 4); const scale = view.getUint32(scaleAt);
  if (!Number.isSafeInteger(duration) || !duration || !scale) throw timingError(); return { scale, duration };
}
interface AacDescriptor { readonly tag: number; readonly body: number; readonly end: number }
function aacDescriptor(bytes: Uint8Array, start: number, end: number): AacDescriptor {
  const tag = bytes[start]; if (tag === undefined || start >= end) throw timingError(); let size = 0; let at = start + 1;
  for (let count = 0; count < 4; count++) {
    const next = bytes[at++]; if (next === undefined || at > end) throw timingError(); size = size * 128 + (next & 127);
    if (!(next & 128)) { if (at + size > end) throw timingError(); return { tag, body: at, end: at + size }; }
  }
  throw timingError();
}
function mp4AacConfig(bytes: Uint8Array, entry: MediaBox): { sampleRate: number; channels: 1 | 2 } {
  const esds = mp4Boxes(bytes, entry.body + 28, entry.end).find((box) => box.type === "esds"); if (!esds) throw timingError();
  const es = aacDescriptor(bytes, esds.body + 4, esds.end); if (es.tag !== 3 || es.body + 3 > es.end) throw timingError();
  const flags = bytes[es.body + 2] ?? 0; let at = es.body + 3;
  if (flags & 128) at += 2; if (flags & 64) { const length = bytes[at]; if (length === undefined) throw timingError(); at += 1 + length; } if (flags & 32) at += 2;
  const decoder = aacDescriptor(bytes, at, es.end);
  if (decoder.tag !== 4 || decoder.body + 13 > decoder.end || bytes[decoder.body] !== 0x40 || ((bytes[decoder.body + 1] ?? 0) >> 2) !== 5) throw timingError();
  const specific = aacDescriptor(bytes, decoder.body + 13, decoder.end); if (specific.tag !== 5) throw timingError();
  return readMp4AacAudioSpecificConfig(bytes.subarray(specific.body, specific.end));
}
function inspectMp4(bytes: Uint8Array, maxDurationSec: number): GeneratedVideoSourceAudioTiming {
  const top = mp4Boxes(bytes, 0, bytes.length); if (top.some((box) => box.type === "moof")) throw timingError();
  const moov = top.find((box) => box.type === "moov"); if (!moov) throw timingError();
  const movie = mp4Clock(bytes, child(bytes, moov, "mvhd")); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tracks = mp4Boxes(bytes, moov.body, moov.end).filter((box) => box.type === "trak").filter((track) => {
    const handler = child(bytes, child(bytes, track, "mdia"), "hdlr");
    if (handler.body + 12 > handler.end) throw timingError();
    return new TextDecoder().decode(bytes.subarray(handler.body + 8, handler.body + 12)) === "soun";
  });
  if (tracks.length !== 1) throw timingError(); const track = tracks[0]; if (!track) throw timingError();
  const media = child(bytes, track, "mdia"); const clock = mp4Clock(bytes, child(bytes, media, "mdhd"));
  if (clock.duration / clock.scale > maxDurationSec + .2) throw timingError();
  const stbl = child(bytes, child(bytes, media, "minf"), "stbl"); const stsd = child(bytes, stbl, "stsd");
  if (stsd.body + 8 > stsd.end || view.getUint32(stsd.body + 4) !== 1) throw timingError();
  const entries = mp4Boxes(bytes, stsd.body + 8, stsd.end); const entry = entries[0];
  if (entries.length !== 1 || !entry || !["mp4a", "sowt"].includes(entry.type) || entry.body + 28 > entry.end || view.getUint16(entry.body + 8) !== 0) throw timingError();
  const channels = view.getUint16(entry.body + 16); if (channels < 1 || channels > 2) throw timingError();
  const codec = entry.type === "mp4a" ? "aac" : "pcm";
  const audioConfig = codec === "aac" ? mp4AacConfig(bytes, entry) : { channels, sampleRate: view.getUint32(entry.body + 24) / 65536 };
  if (audioConfig.channels !== channels || !Number.isSafeInteger(audioConfig.sampleRate) || audioConfig.sampleRate < 8000 || audioConfig.sampleRate > 96000) throw timingError();
  const ctts = mp4Boxes(bytes, stbl.body, stbl.end).find((box) => box.type === "ctts");
  if (ctts) {
    if (ctts.body + 8 > ctts.end) throw timingError(); const count = view.getUint32(ctts.body + 4);
    if (count > 10000 || ctts.body + 8 + count * 8 !== ctts.end) throw timingError();
    for (let i = 0; i < count; i++) if (view.getInt32(ctts.body + 12 + i * 8) !== 0) throw timingError();
  }
  let timelineStartSec = 0; let durationSec = clock.duration / clock.scale;
  const edts = mp4Boxes(bytes, track.body, track.end).find((box) => box.type === "edts");
  if (edts) {
    const elst = child(bytes, edts, "elst"); const version = bytes[elst.body];
    if ((version !== 0 && version !== 1) || elst.body + 8 > elst.end) throw timingError();
    const count = view.getUint32(elst.body + 4); const size = version ? 20 : 12;
    if (count < 1 || count > 2 || elst.body + 8 + count * size !== elst.end) throw timingError();
    for (let i = 0; i < count; i++) {
      const at = elst.body + 8 + i * size;
      const duration = version ? Number(view.getBigUint64(at)) : view.getUint32(at);
      const mediaTime = version ? Number(view.getBigInt64(at + 8)) : view.getInt32(at + 4);
      if (!Number.isSafeInteger(duration) || !Number.isSafeInteger(mediaTime) || duration <= 0 || view.getInt16(at + size - 4) !== 1 || view.getInt16(at + size - 2) !== 0) throw timingError();
      if (mediaTime === -1 && i === 0 && count === 2) timelineStartSec = duration / movie.scale;
      else if (mediaTime >= 0 && i === count - 1 && mediaTime < clock.duration) durationSec = duration / movie.scale;
      else throw timingError();
    }
  }
  return { timelineStartSec, durationSec, channels, sampleRate: audioConfig.sampleRate, codec, toleranceSec: Math.max(0.002, 1 / movie.scale) };
}

interface EbmlElement { readonly id: number; readonly body: number; readonly end: number }
function vint(bytes: Uint8Array, at: number, end: number, retainMarker = false): { value: number; length: number; unknown: boolean } {
  const first = bytes[at]; if (first === undefined || first === 0) throw timingError();
  let length = 1; let marker = 128; while (!(first & marker)) { marker >>= 1; length++; }
  if (at + length > end || length > (retainMarker ? 4 : 8)) throw timingError();
  let value = BigInt(retainMarker ? first : first & (marker - 1)); let unknown = !retainMarker && (first & (marker - 1)) === marker - 1;
  for (let i = 1; i < length; i++) { const next = bytes[at + i]; if (next === undefined) throw timingError(); value = value * BigInt(256) + BigInt(next); unknown = unknown && next === 255; }
  if (!unknown && value > BigInt(Number.MAX_SAFE_INTEGER)) throw timingError(); return { value: unknown ? 0 : Number(value), length, unknown };
}
function ebmlChildren(bytes: Uint8Array, start: number, end: number): EbmlElement[] {
  const result: EbmlElement[] = [];
  for (let at = start; at < end;) {
    if (result.length > 30000) throw timingError(); const id = vint(bytes, at, end, true); const size = vint(bytes, at + id.length, end);
    const body = at + id.length + size.length; const next = size.unknown ? end : body + size.value;
    if (next > end || next < body || (size.unknown && id.value !== 0x18538067 && id.value !== 0x1f43b675)) throw timingError();
    result.push({ id: id.value, body, end: next }); at = next;
  }
  return result;
}
function ebmlInteger(bytes: Uint8Array, element: EbmlElement, signed = false): number {
  const length = element.end - element.body; if (length < 1 || length > 8) throw timingError();
  let value = BigInt(0); for (let i = element.body; i < element.end; i++) value = value * BigInt(256) + BigInt(bytes[i] ?? 0);
  if (signed && ((bytes[element.body] ?? 0) & 128)) value -= BigInt(1) << BigInt(length * 8);
  const number = Number(value); if (!Number.isSafeInteger(number)) throw timingError(); return number;
}
function opusFrames(data: Uint8Array): number {
  const toc = data[0]; if (toc === undefined) throw timingError(); const code = toc & 3;
  const count = code === 0 ? 1 : code === 3 ? (data[1] ?? 0) & 63 : 2; const shift = (toc >> 3) & 3;
  const perFrame = toc & 128 ? (RATE << shift) / 400 : (toc & 96) === 96 ? (toc & 8 ? 960 : 480) : shift === 3 ? 2880 : (RATE << shift) / 100;
  if (!count || count * perFrame > 5760) throw timingError(); return count * perFrame;
}
function inspectWebm(bytes: Uint8Array): GeneratedVideoSourceAudioTiming {
  const segment = ebmlChildren(bytes, 0, bytes.length).find((entry) => entry.id === 0x18538067); if (!segment) throw timingError();
  const children = ebmlChildren(bytes, segment.body, segment.end); const tracks = children.find((entry) => entry.id === 0x1654ae6b); if (!tracks) throw timingError();
  const audioTracks = ebmlChildren(bytes, tracks.body, tracks.end).filter((entry) => entry.id === 0xae).map((entry) => ebmlChildren(bytes, entry.body, entry.end)).filter((entries) => entries.some((entry) => entry.id === 0x83 && ebmlInteger(bytes, entry) === 2));
  if (audioTracks.length !== 1) throw timingError(); const audio = audioTracks[0]; if (!audio) throw timingError();
  const track = audio.find((entry) => entry.id === 0xd7); const codec = audio.find((entry) => entry.id === 0x86); const config = audio.find((entry) => entry.id === 0xe1);
  if (!track || !codec || !config || new TextDecoder().decode(bytes.subarray(codec.body, codec.end)) !== "A_OPUS") throw timingError();
  const channel = ebmlChildren(bytes, config.body, config.end).find((entry) => entry.id === 0x9f); const channels = channel ? ebmlInteger(bytes, channel) : 1;
  if (channels < 1 || channels > 2) throw timingError(); const trackNumber = ebmlInteger(bytes, track);
  const delay = audio.find((entry) => entry.id === 0x56aa); const delaySec = delay ? ebmlInteger(bytes, delay) / 1e9 : 0;
  if (delaySec < 0 || delaySec > 0.2) throw timingError();
  const info = children.find((entry) => entry.id === 0x1549a966); const scale = info ? ebmlChildren(bytes, info.body, info.end).find((entry) => entry.id === 0x2ad7b1) : undefined;
  const tickSec = (scale ? ebmlInteger(bytes, scale) : 1000000) / 1e9; if (tickSec <= 0 || tickSec > 0.01) throw timingError();
  let firstSec: number | undefined; let endSec = 0; let lastPadding = 0;
  const visitCluster = (cluster: EbmlElement, depth: number): void => {
    if (depth > 8) throw timingError(); const items = ebmlChildren(bytes, cluster.body, cluster.end); const time = items.find((entry) => entry.id === 0xe7); if (!time) throw timingError(); const base = ebmlInteger(bytes, time);
    for (const item of items) {
      if (item.id === 0x1f43b675) { visitCluster(item, depth + 1); continue; }
      const group = item.id === 0xa0 ? ebmlChildren(bytes, item.body, item.end) : [];
      const block = item.id === 0xa3 ? item : group.find((entry) => entry.id === 0xa1); if (!block) continue;
      const number = vint(bytes, block.body, block.end); if (number.unknown || number.value !== trackNumber) continue;
      const offset = block.body + number.length; if (offset + 3 >= block.end || ((bytes[offset + 2] ?? 0) & 6) !== 0) throw timingError();
      const relative = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt16(offset); const startSec = (base + relative) * tickSec - delaySec;
      const padding = group.find((entry) => entry.id === 0x75a2); const discardSec = padding ? ebmlInteger(bytes, padding, true) / 1e9 : 0;
      const duration = opusFrames(bytes.subarray(offset + 3, block.end)) / RATE;
      if (discardSec < 0 || discardSec >= duration || lastPadding > 0 || (firstSec !== undefined && Math.abs(startSec - endSec) > tickSec * 1.1 + 1 / RATE)) throw timingError();
      firstSec ??= startSec; endSec = startSec + duration; lastPadding = discardSec;
    }
  };
  for (const cluster of children.filter((entry) => entry.id === 0x1f43b675)) visitCluster(cluster, 0);
  if (firstSec === undefined) throw timingError(); const timelineStartSec = Math.max(0, firstSec); const durationSec = endSec - lastPadding - timelineStartSec;
  return { timelineStartSec, durationSec, channels, sampleRate: RATE, codec: "opus", toleranceSec: Math.max(0.002, tickSec * 2) };
}

/** 시간 정보만 읽는다. 다중 트랙·불연속·지원 밖 컨테이너를 추측해 무음으로 바꾸지 않는다. */
export function inspectGeneratedVideoSourceAudio(bytes: Uint8Array, mimeType: "video/mp4" | "video/webm", limits: { readonly maxBytes?: number; readonly maxDurationSec?: number } = {}): GeneratedVideoSourceAudioTiming {
  const maxBytes = limits.maxBytes ?? GENERATED_VIDEO_LIMITS.maxSourceBytes; const maxDurationSec = limits.maxDurationSec ?? GENERATED_VIDEO_LIMITS.maxSourceSeconds;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > GENERATED_VIDEO_LIMITS.maxOutputBytes || !Number.isFinite(maxDurationSec) || maxDurationSec <= 0 || maxDurationSec > GENERATED_VIDEO_LIMITS.maxOutputSeconds || !bytes.length || bytes.length > maxBytes) throw timingError();
  const timing = mimeType === "video/mp4" ? inspectMp4(bytes, maxDurationSec) : inspectWebm(bytes);
  if (!Number.isFinite(timing.timelineStartSec) || timing.timelineStartSec < 0 || !Number.isFinite(timing.durationSec) || timing.durationSec <= 0 || timing.timelineStartSec + timing.durationSec > maxDurationSec + 0.05) throw timingError();
  return timing;
}
function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  assertGeneratedVideoActive(signal);
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal?.removeEventListener("abort", abort); reject(new DOMException("Aborted", "AbortError")); };
    signal?.addEventListener("abort", abort, { once: true });
    promise.then((value) => { signal?.removeEventListener("abort", abort); if (signal?.aborted) abort(); else resolve(value); }, (error: unknown) => { signal?.removeEventListener("abort", abort); reject(error); });
  });
}
/** 실제 브라우저 컨테이너 디코더를 사용한다. 원본 Blob과 실패 이전 캐시는 바꾸지 않는다. */
export async function readGeneratedVideoSourceAudio(blob: Blob, signal?: AbortSignal): Promise<GeneratedVideoSourceAudio> {
  assertGeneratedVideoActive(signal);
  const video = await probeGeneratedVideo(blob, signal); const bytes = await abortable(blob.arrayBuffer(), signal); assertGeneratedVideoActive(signal);
  const timing = inspectGeneratedVideoSourceAudio(new Uint8Array(bytes), video.mimeType);
  if (timing.timelineStartSec + timing.durationSec > video.durationSec + timing.toleranceSec) throw timingError();
  if (typeof AudioContext === "undefined") throw new Error(t("이 브라우저는 원본 영상 오디오 해독을 지원하지 않아요.", "This browser does not support decoding source video audio."));
  const context = new AudioContext({ sampleRate: RATE });
  try {
    const buffer = await abortable(context.decodeAudioData(bytes), signal); assertGeneratedVideoActive(signal);
    if (buffer.sampleRate !== RATE || buffer.numberOfChannels !== timing.channels || buffer.length < 1 || buffer.length > Math.ceil((GENERATED_VIDEO_LIMITS.maxSourceSeconds + 0.05) * RATE) || Math.abs(buffer.duration - timing.durationSec) > timing.toleranceSec) throw timingError();
    const channels: Float32Array[] = [];
    for (let index = 0; index < buffer.numberOfChannels; index++) {
      const channel = buffer.getChannelData(index).slice(); channels.push(channel);
      for (let start = 0; start < channel.length; start += CHUNK_FRAMES) {
        for (let at = start; at < Math.min(channel.length, start + CHUNK_FRAMES); at++) if (!Number.isFinite(channel[at])) throw timingError();
        await generatedVideoDelay(0, signal);
      }
    }
    assertGeneratedVideoActive(signal);
    return { blob, sampleRate: buffer.sampleRate, channels, durationSec: buffer.length / buffer.sampleRate, timelineStartSec: timing.timelineStartSec };
  } catch (error) {
    assertGeneratedVideoActive(signal);
    if (error instanceof DOMException && error.name === "EncodingError") throw new Error(t("브라우저가 원본 영상의 소리를 해독하지 못했어요. 별도 WAV·MP3를 배치할 수 있으며 원본은 유지돼요.", "The browser could not decode the video's audio. You can place a separate WAV/MP3; the original is preserved."), { cause: error });
    throw error;
  } finally { if (context.state !== "closed") await context.close(); }
}

export function generatedVideoSourceAudioPcmBytes(sources: ReadonlyMap<Blob, GeneratedVideoSourceAudio>, tracks: readonly GeneratedVideoAudioTrack[] = []): number {
  const buffers = new Set<ArrayBufferLike>(); let bytes = 0;
  for (const source of [...sources.values(), ...tracks]) for (const channel of source.channels) {
    if (!(channel instanceof Float32Array)) throw timingError();
    if (!buffers.has(channel.buffer)) { buffers.add(channel.buffer); bytes += channel.buffer.byteLength; }
  }
  if (bytes > MAX_SOURCE_PCM_BYTES) throw new RangeError(t("원본 영상 소리와 별도 오디오의 해독 PCM 합계는 128MiB 이하여야 해요.", "Decoded source-video and attached audio PCM must total at most 128 MiB."));
  return bytes;
}
function validateDecoded(source: GeneratedVideoSourceAudio, blob: Blob): void {
  const first = source.channels[0];
  if (source.blob !== blob || !Number.isFinite(source.timelineStartSec) || source.timelineStartSec < 0 || !Number.isSafeInteger(source.sampleRate) || source.sampleRate < 8000 || source.sampleRate > 96000 || !Number.isFinite(source.durationSec) || source.durationSec <= 0 || source.timelineStartSec + source.durationSec > 30.05 || source.channels.length < 1 || source.channels.length > 2 || !first || source.channels.some((channel) => !(channel instanceof Float32Array) || channel.length !== first.length) || Math.abs(first.length / source.sampleRate - source.durationSec) > 1 / source.sampleRate) throw timingError();
}
function valueAt(channel: Float32Array, position: number, first: number, last: number): number {
  const at = Math.max(first, Math.min(last, position));
  if (at < 0 || at >= channel.length) return 0;
  const index = Math.floor(at); const fraction = at - index; const a = channel[index]; const b = channel[Math.min(channel.length - 1, last, index + 1)];
  if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) throw timingError(); return a + (b - a) * fraction;
}
export interface GeneratedVideoSourceAudioMixOptions {
  readonly audioTracks?: readonly GeneratedVideoAudioTrack[];
  readonly volumes?: Readonly<Record<string, number>>;
  readonly signal?: AbortSignal;
}
/** 원본·외부 오디오를 동일 Float 누산기에서 합산하고 마지막에 한 번만 PCM16으로 포화한다. */
export async function mixGeneratedVideoSourceAudio(composition: GeneratedVideoComposition, sources: ReadonlyMap<Blob, GeneratedVideoSourceAudio>, options: GeneratedVideoSourceAudioMixOptions = {}): Promise<GeneratedVideoAudioMix> {
  const { signal } = options; assertGeneratedVideoActive(signal);
  const plan = createGeneratedVideoComposition(composition.segments.map((segment) => segment.clip));
  const tracks = options.audioTracks?.map((track) => ({ ...track })) ?? []; const volumes = { ...options.volumes };
  validateGeneratedVideoAudioTracks(tracks, plan.outputDurationSec);
  const budget = generatedVideoAudioPcmBudget(generatedVideoSourceAudioPcmBytes(sources, tracks), plan.outputDurationSec);
  const prepared = plan.segments.map((segment) => {
    const volume = volumes[segment.clip.id] ?? 1; if (!Number.isFinite(volume) || volume < 0 || volume > 2) throw new RangeError(t("원본 소리 음량은 0~2배여야 해요.", "Source audio volume must be between zero and two times."));
    const audio = sources.get(segment.clip.blob);
    if (!audio && volume > 0) throw new Error(t("사용할 원본 소리를 먼저 읽어 주세요. 소리가 없는 구간은 원본 음량을 0으로 지정할 수 있어요.", "Read the source audio first. Set source volume to zero for a clip without audio."));
    if (audio) validateDecoded(audio, segment.clip.blob);
    return { segment, audio, volume };
  });
  const external = tracks.map((track) => ({ track, first: Math.ceil(track.sourceStartSec * track.sampleRate - EPSILON), last: Math.ceil(track.sourceEndSec * track.sampleRate - EPSILON) - 1, start: Math.ceil(track.timelineStartSec * RATE - EPSILON), end: Math.ceil((track.timelineStartSec + track.sourceEndSec - track.sourceStartSec) * RATE - EPSILON) }));
  await generatedVideoDelay(0, signal);
  const pcmS16Le = new Uint8Array(new ArrayBuffer(budget.outputPcmBytes)); const view = new DataView(pcmS16Le.buffer); let clippedSampleCount = 0;
  for (let block = 0; block < budget.sampleFrames; block += CHUNK_FRAMES) {
    assertGeneratedVideoActive(signal);
    for (let frame = block; frame < Math.min(budget.sampleFrames, block + CHUNK_FRAMES); frame++) {
      const time = frame / RATE; let left = 0; let right = 0;
      for (const { segment, audio, volume } of prepared) {
        if (!audio || !volume || time < segment.startSec || time >= segment.endSec) continue;
        const first = Math.ceil((segment.clip.edit.startSec - audio.timelineStartSec) * audio.sampleRate - EPSILON);
        const last = Math.ceil((segment.clip.edit.endSec - audio.timelineStartSec) * audio.sampleRate - EPSILON) - 1;
        const travel = (time - segment.startSec) * segment.clip.edit.speed * audio.sampleRate;
        const position = segment.clip.edit.reverse ? last - travel : (segment.clip.edit.startSec - audio.timelineStartSec) * audio.sampleRate + travel;
        const gain = generatedVideoCompositionGain(segment, time) * volume; const a = audio.channels[0]; if (!a) throw timingError();
        left += valueAt(a, position, first, last) * gain; right += valueAt(audio.channels[1] ?? a, position, first, last) * gain;
      }
      for (const { track, first, last, start, end } of external) {
        if (!track.volume || frame < start || frame >= end) continue; const a = track.channels[0]; if (!a) throw timingError();
        const position = (track.sourceStartSec + time - track.timelineStartSec) * track.sampleRate;
        left += valueAt(a, position, first, last) * track.volume; right += valueAt(track.channels[1] ?? a, position, first, last) * track.volume;
      }
      if (Math.abs(left) > 1) clippedSampleCount++; if (Math.abs(right) > 1) clippedSampleCount++;
      left = Math.max(-1, Math.min(1, left)); right = Math.max(-1, Math.min(1, right));
      view.setInt16(frame * 4, Math.round(left * (left < 0 ? 32768 : 32767)), true); view.setInt16(frame * 4 + 2, Math.round(right * (right < 0 ? 32768 : 32767)), true);
    }
    if (block + CHUNK_FRAMES < budget.sampleFrames) await generatedVideoDelay(0, signal);
  }
  assertGeneratedVideoActive(signal); return { pcmS16Le, sampleRate: RATE, channels: 2, durationSec: budget.sampleFrames / RATE, sampleFrames: budget.sampleFrames, clippedSampleCount };
}
