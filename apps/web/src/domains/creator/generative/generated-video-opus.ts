import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { WebmAudioFrameInput, WebmAudioTrackSpec } from "../studio-webcodecs-webm";
import type { GeneratedVideoAudioMix } from "./generated-video-audio";
import { assertGeneratedVideoActive, generatedVideoDelay } from "./generated-video-media";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.opus", ko, en);
const SAMPLE_RATE = 48000;
const PACKET_FRAMES = 960;
const MAX_ENCODED_BYTES = 16 * 1024 * 1024;

export interface GeneratedVideoOpusPacket {
  readonly data: Uint8Array;
  readonly timestampUs: number;
}
export interface GeneratedVideoOpusAudio {
  readonly track: WebmAudioTrackSpec;
  readonly frames: readonly WebmAudioFrameInput[];
  readonly preSkipSamples: number;
  readonly discardedEndSamples: number;
}

function readHeader(header: Uint8Array): { preSkip: number; channels: number } {
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (header.length !== 19 || new TextDecoder().decode(header.subarray(0, 8)) !== "OpusHead" || header[8] !== 1 || header[9] !== 2 || header[18] !== 0 || view.getUint32(12, true) !== SAMPLE_RATE || view.getInt16(16, true) !== 0) {
    throw new Error(t("이 브라우저가 반환한 Opus 초기화 정보를 지원하지 않아요. 원본 오디오는 그대로 있어요.", "This browser returned unsupported Opus initialization data. Your original audio is preserved."));
  }
  const preSkip = view.getUint16(10, true);
  if (preSkip > PACKET_FRAMES) throw new Error(t("Opus 인코더의 초기 지연이 지원 범위를 넘어요.", "The Opus encoder's initial delay exceeds the supported range."));
  return { preSkip, channels: 2 };
}

/** RFC 6716의 TOC로 실제 패킷 표본 수를 읽는다. chunk.duration의 생략/부분 길이에 의존하지 않는다. */
function packetSampleFrames(data: Uint8Array): number {
  const toc = data[0];
  if (toc === undefined) throw new Error(t("빈 Opus 패킷을 출력할 수 없어요.", "An empty Opus packet cannot be exported."));
  const code = toc & 3;
  const count = code === 0 ? 1 : code === 3 ? (data[1] ?? 0) & 63 : 2;
  const shift = (toc >> 3) & 3;
  const perFrame = toc & 128 ? (SAMPLE_RATE << shift) / 400 : (toc & 96) === 96 ? (toc & 8 ? 960 : 480) : shift === 3 ? 2880 : (SAMPLE_RATE << shift) / 100;
  const frames = count * perFrame;
  if (!count || frames !== PACKET_FRAMES) throw new Error(t("Opus 패킷 길이가 요청한 20ms와 달라요.", "The Opus packet length differs from the requested 20 ms."));
  return frames;
}

/**
 * 첫 패킷의 공통 오프셋만 제거하고 모든 간격을 보존한다. CodecDelay와 마지막
 * DiscardPadding은 실제 OpusHead/pre-skip 및 원본 표본 수에서 계산한다.
 * 기준: https://www.matroska.org/technical/codec_specs.html#a_opus
 */
export function prepareGeneratedVideoOpusPackets(header: Uint8Array, packets: readonly GeneratedVideoOpusPacket[], sampleFrames: number): GeneratedVideoOpusAudio {
  const { preSkip, channels } = readHeader(header);
  if (!Number.isSafeInteger(sampleFrames) || sampleFrames < 1 || sampleFrames > SAMPLE_RATE * 240 || !packets.length) throw new Error(t("Opus 원본 길이나 패킷이 올바르지 않아요.", "The Opus source length or packets are invalid."));
  const first = packets[0];
  if (!first) throw new Error(t("출력할 Opus 패킷이 없어요.", "There are no Opus packets to export."));
  const delayUs = preSkip * 1_000_000 / SAMPLE_RATE;
  if (!Number.isFinite(first.timestampUs) || (Math.abs(first.timestampUs) > 1 && Math.abs(first.timestampUs + delayUs) > 1)) throw new Error(t("Opus 시작 시각을 원본 시간과 맞출 수 없어요.", "The Opus start timestamp cannot be aligned with the source."));
  const frames: WebmAudioFrameInput[] = [];
  let decodedFrames = 0; let encodedBytes = 0;
  const requiredFrames = sampleFrames + preSkip;
  for (const packet of packets) {
    const samples = packetSampleFrames(packet.data);
    const expectedUs = decodedFrames * 1_000_000 / SAMPLE_RATE;
    if (!Number.isFinite(packet.timestampUs) || Math.abs(packet.timestampUs - first.timestampUs - expectedUs) > 1) throw new Error(t("Opus 패킷 사이에 누락되거나 겹친 시간이 있어요.", "The Opus packet timeline contains a gap or overlap."));
    encodedBytes += packet.data.byteLength;
    if (encodedBytes > MAX_ENCODED_BYTES) throw new Error(t("압축 오디오가 16MiB 한도를 넘어요.", "Encoded audio exceeds the 16 MiB limit."));
    if (decodedFrames < requiredFrames) frames.push({ data: packet.data, timestampUs: Math.round(expectedUs), durationUs: samples * 1_000_000 / SAMPLE_RATE });
    decodedFrames += samples;
  }
  if (decodedFrames < requiredFrames) throw new Error(t("인코더가 오디오 끝 표본을 모두 반환하지 않았어요. 무음으로 바꾸지 않고 출력을 중단했어요.", "The encoder did not return the final audio samples. Export stopped without switching to silence."));
  const last = frames.at(-1);
  if (!last) throw new Error(t("출력할 Opus 패킷이 없어요.", "There are no Opus packets to export."));
  const discardedEndSamples = frames.length * PACKET_FRAMES - requiredFrames;
  frames[frames.length - 1] = { ...last, discardPaddingNs: Math.round(discardedEndSamples * 1_000_000_000 / SAMPLE_RATE) };
  return {
    track: { codecId: "A_OPUS", sampleRate: SAMPLE_RATE, channels, codecPrivate: Uint8Array.from(header), codecDelayNs: Math.round(preSkip * 1_000_000_000 / SAMPLE_RATE), seekPreRollNs: 80_000_000 },
    frames, preSkipSamples: preSkip, discardedEndSamples,
  };
}

function copyDescription(value: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value));
}

/** 실제 WebCodecs Opus 인코더만 사용한다. 미지원·초기화 정보 누락은 명시적 실패다. */
export async function encodeGeneratedVideoOpus(mix: GeneratedVideoAudioMix, signal: AbortSignal): Promise<GeneratedVideoOpusAudio> {
  assertGeneratedVideoActive(signal);
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") throw new Error(t("이 브라우저는 Opus 오디오 출력을 지원하지 않아요. 오디오를 보존하고 무음 출력을 직접 선택할 수 있어요.", "This browser does not support Opus audio export. Your audio is preserved; you may explicitly choose silent output."));
  if (mix.sampleRate !== SAMPLE_RATE || mix.channels !== 2 || !Number.isSafeInteger(mix.sampleFrames) || mix.sampleFrames < 1 || mix.sampleFrames > SAMPLE_RATE * 240 || mix.pcmS16Le.byteLength !== mix.sampleFrames * 4) throw new Error(t("혼합 오디오 형식이 올바르지 않아요.", "The mixed audio format is invalid."));
  // WebM에는 raw Opus 패킷을 넣는다. 컨테이너 초기화 정보는 실제 출력 metadata에서만 받는다.
  const config: AudioEncoderConfig = { codec: "opus", sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: 128000, opus: { format: "opus", frameDuration: 20000 } };
  const support = await AudioEncoder.isConfigSupported(config);
  assertGeneratedVideoActive(signal);
  if (!support.supported) throw new Error(t("이 브라우저는 요청한 Opus 오디오 출력을 지원하지 않아요. 자동으로 무음으로 바꾸지 않았어요.", "This browser does not support the requested Opus audio export. It has not been changed to silent output."));
  const packets: GeneratedVideoOpusPacket[] = [];
  let header: Uint8Array<ArrayBuffer> | undefined; let failure: unknown; let bytes = 0;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      if (signal.aborted || failure) return;
      const description = metadata?.decoderConfig?.description;
      if (description) {
        const next = copyDescription(description);
        if (header && (next.length !== header.length || next.some((value, index) => value !== header?.[index]))) { failure = new Error(t("인코딩 도중 Opus 초기화 정보가 바뀌었어요.", "Opus initialization data changed during encoding.")); return; }
        header = next;
      }
      bytes += chunk.byteLength;
      if (bytes > MAX_ENCODED_BYTES) { failure = new Error(t("압축 오디오가 16MiB 한도를 넘어요.", "Encoded audio exceeds the 16 MiB limit.")); return; }
      if (packets.length >= Math.ceil(mix.sampleFrames / PACKET_FRAMES) + 3) { failure = new Error(t("Opus 인코더가 요청 길이보다 많은 패킷을 반환했어요.", "The Opus encoder returned more packets than the requested duration permits.")); return; }
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      packets.push({ data, timestampUs: chunk.timestamp });
    },
    error: (error) => { failure = error; },
  });
  const abort = () => { if (encoder.state !== "closed") encoder.close(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    encoder.configure(config);
    const view = new DataView(mix.pcmS16Le.buffer, mix.pcmS16Le.byteOffset, mix.pcmS16Le.byteLength);
    // 마지막 원본 표본이 인코더 지연에 묻히지 않도록 최대 한 패킷을 추가한다.
    // 실제 파일에서는 pre-skip/DiscardPadding 계산으로 이 무음만 제거한다.
    const paddedFrames = Math.ceil(mix.sampleFrames / PACKET_FRAMES) * PACKET_FRAMES + PACKET_FRAMES;
    for (let start = 0; start < paddedFrames; start += PACKET_FRAMES) {
      assertGeneratedVideoActive(signal); if (failure) throw failure;
      const pcm = new Float32Array(PACKET_FRAMES * 2);
      for (let sample = 0; sample < PACKET_FRAMES && start + sample < mix.sampleFrames; sample++) {
        pcm[sample] = view.getInt16((start + sample) * 4, true) / 32768;
        pcm[PACKET_FRAMES + sample] = view.getInt16((start + sample) * 4 + 2, true) / 32768;
      }
      const frame = new AudioData({ format: "f32-planar", sampleRate: SAMPLE_RATE, numberOfFrames: PACKET_FRAMES, numberOfChannels: 2, timestamp: Math.round(start * 1_000_000 / SAMPLE_RATE), data: pcm });
      try { encoder.encode(frame); } finally { frame.close(); }
      while (encoder.encodeQueueSize > 8) { await generatedVideoDelay(0, signal); if (failure) throw failure; }
      if (start % (PACKET_FRAMES * 50) === 0) await generatedVideoDelay(0, signal);
    }
    await encoder.flush(); assertGeneratedVideoActive(signal); if (failure) throw failure;
    if (!header) throw new Error(t("Opus 인코더가 pre-skip 정보를 반환하지 않아 오디오 시간을 보장할 수 없어요.", "The Opus encoder returned no pre-skip information, so audio timing cannot be guaranteed."));
    return prepareGeneratedVideoOpusPackets(header, packets, mix.sampleFrames);
  } finally {
    signal.removeEventListener("abort", abort);
    if (encoder.state !== "closed") encoder.close();
  }
}
