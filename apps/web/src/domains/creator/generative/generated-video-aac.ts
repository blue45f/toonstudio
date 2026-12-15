import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { readMp4AacAudioSpecificConfig, validateMp4AacAudioTrack, type Mp4AacAudioTrackInput } from "../timeline/webcodecs-mp4";
import type { GeneratedVideoAudioMix } from "./generated-video-audio";
import { assertGeneratedVideoActive, generatedVideoDelay } from "./generated-video-media";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.aac", ko, en);
const RATE = 48000;
const PACKET_FRAMES = 1024;
const MAX_DELAY_FRAMES = 4096;
const MAX_ENCODED_BYTES = 16 * 1024 * 1024;

export class GeneratedVideoAacUnavailableError extends Error {
  constructor(readonly code: "unsupported" | "unreported-delay") {
    super(code === "unsupported"
      ? t("이 브라우저는 AAC 오디오 인코딩을 지원하지 않아요. 오디오 포함 WebM을 사용하거나 연결된 로컬 변환기를 선택해 주세요. 원본은 유지돼요.", "This browser does not support AAC audio encoding. Use WebM with audio or a connected local converter. Originals are preserved.")
      : t("AAC 인코더가 실제 시작 지연을 알려 주지 않아 정확한 음성 MP4를 만들 수 없어요. 오디오 포함 WebM 또는 연결된 로컬 변환기를 사용해 주세요. 원본은 유지돼요.", "The AAC encoder does not report its actual initial delay, so an accurately timed MP4 cannot be made. Use WebM with audio or a connected local converter. Originals are preserved."));
    this.name = "GeneratedVideoAacUnavailableError";
  }
}

export interface GeneratedVideoAacPacket {
  readonly data: Uint8Array;
  readonly timestampUs: number;
}

/**
 * AAC ASC에는 priming 수가 없다. 실제 음수 시작 시각에서만 지연을 구하며,
 * 시작을 0으로 다시 쓰는 인코더에는 플랫폼별 추정값을 적용하지 않는다.
 * https://www.w3.org/TR/webcodecs-aac-codec-registration/
 */
export function prepareGeneratedVideoAacPackets(description: Uint8Array, packets: readonly GeneratedVideoAacPacket[], sampleFrames: number): Mp4AacAudioTrackInput {
  const config = readMp4AacAudioSpecificConfig(description);
  if (config.sampleRate !== RATE || config.channels !== 2 || !Number.isSafeInteger(sampleFrames) || sampleFrames < 1 || sampleFrames > RATE * 240) throw new Error(t("AAC 혼합 오디오 형식이 올바르지 않아요.", "The AAC mixed-audio format is invalid."));
  const first = packets[0]; if (!first) throw new Error(t("인코더가 AAC 패킷을 반환하지 않았어요.", "The encoder returned no AAC packets."));
  if (!Number.isSafeInteger(first.timestampUs)) throw new Error(t("AAC 시작 시각이 올바르지 않아요.", "The AAC start timestamp is invalid."));
  if (first.timestampUs >= 0) throw new GeneratedVideoAacUnavailableError("unreported-delay");
  const exactDelay = -first.timestampUs * RATE / 1_000_000; const encoderDelayFrames = Math.round(exactDelay);
  if (encoderDelayFrames < 1 || encoderDelayFrames > MAX_DELAY_FRAMES || Math.abs(exactDelay - encoderDelayFrames) > RATE / 1_000_000) throw new Error(t("AAC 인코더 지연을 정확한 표본 위치로 바꿀 수 없어요.", "The AAC encoder delay cannot be mapped to an exact sample position."));
  const requiredPackets = Math.ceil((sampleFrames + encoderDelayFrames) / PACKET_FRAMES);
  if (packets.length < requiredPackets || packets.length > Math.ceil(sampleFrames / PACKET_FRAMES) + 9) throw new Error(t("AAC 인코더가 필요한 끝 표본을 모두 반환하지 않았거나 너무 많은 패킷을 반환했어요.", "The AAC encoder omitted final samples or returned too many packets."));
  let bytes = 0;
  for (let index = 0; index < packets.length; index++) {
    const packet = packets[index]; if (!packet) throw new Error(t("AAC 패킷이 누락됐어요.", "An AAC packet is missing."));
    const expectedUs = first.timestampUs + index * PACKET_FRAMES * 1_000_000 / RATE;
    if (!Number.isSafeInteger(packet.timestampUs) || Math.abs(packet.timestampUs - expectedUs) > 1) throw new Error(t("AAC 패킷 사이에 누락되거나 겹친 시간이 있어요.", "The AAC packet timeline contains a gap or overlap."));
    bytes += packet.data.byteLength; if (bytes > MAX_ENCODED_BYTES) throw new Error(t("압축 AAC 오디오는 16MiB 이하여야 해요.", "Encoded AAC audio must be at most 16 MiB."));
  }
  const audio: Mp4AacAudioTrackInput = {
    codec: "aac", sampleRate: RATE, channels: 2, codecPrivate: Uint8Array.from(description),
    samples: packets.slice(0, requiredPackets).map((packet) => ({ data: Uint8Array.from(packet.data) })),
    encoderDelayFrames, sampleFrames,
  };
  validateMp4AacAudioTrack(audio); return audio;
}

function copyDescription(value: AllowSharedBufferSource): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value));
}

/** 실제 raw AAC와 실제 AudioSpecificConfig가 있을 때만 MP4용 트랙을 만든다. */
export async function encodeGeneratedVideoAac(mix: GeneratedVideoAudioMix, signal: AbortSignal): Promise<Mp4AacAudioTrackInput> {
  assertGeneratedVideoActive(signal);
  if (mix.sampleRate !== RATE || mix.channels !== 2 || !Number.isSafeInteger(mix.sampleFrames) || mix.sampleFrames < 1 || mix.sampleFrames > RATE * 240 || mix.pcmS16Le.byteLength !== mix.sampleFrames * 4) throw new Error(t("AAC로 출력할 혼합 오디오 형식이 올바르지 않아요.", "The mixed audio format for AAC output is invalid."));
  if (typeof AudioEncoder === "undefined" || typeof AudioData === "undefined") throw new GeneratedVideoAacUnavailableError("unsupported");
  const config: AudioEncoderConfig = { codec: "mp4a.40.2", sampleRate: RATE, numberOfChannels: 2, bitrate: 192000, aac: { format: "aac" } };
  const support = await AudioEncoder.isConfigSupported(config); assertGeneratedVideoActive(signal);
  if (!support.supported) throw new GeneratedVideoAacUnavailableError("unsupported");
  const packets: GeneratedVideoAacPacket[] = []; let header: Uint8Array<ArrayBuffer> | undefined; let failure: unknown; let bytes = 0;
  const encoder = new AudioEncoder({
    output: (chunk, metadata) => {
      if (signal.aborted || failure) return;
      if (!packets.length && chunk.timestamp >= 0) { failure = new GeneratedVideoAacUnavailableError("unreported-delay"); return; }
      if (chunk.type !== "key") { failure = new Error(t("AAC 인코더가 잘못된 access unit 형식을 반환했어요.", "The AAC encoder returned an invalid access-unit type.")); return; }
      const description = metadata?.decoderConfig?.description;
      if (description) {
        const next = copyDescription(description);
        if (header && (header.length !== next.length || next.some((value, index) => value !== header?.[index]))) { failure = new Error(t("AAC 인코딩 도중 초기화 정보가 바뀌었어요.", "AAC initialization data changed during encoding.")); return; }
        header = next;
      }
      bytes += chunk.byteLength;
      if (bytes > MAX_ENCODED_BYTES || packets.length >= Math.ceil(mix.sampleFrames / PACKET_FRAMES) + 9) { failure = new Error(t("AAC 인코더 출력이 허용 크기나 패킷 수를 넘었어요.", "AAC encoder output exceeds the permitted size or packet count.")); return; }
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); packets.push({ data, timestampUs: chunk.timestamp });
    },
    error: (error) => { failure = error; },
  });
  const abort = () => { if (encoder.state !== "closed") encoder.close(); }; signal.addEventListener("abort", abort, { once: true });
  try {
    encoder.configure(config); const view = new DataView(mix.pcmS16Le.buffer, mix.pcmS16Le.byteOffset, mix.pcmS16Le.byteLength);
    // 원본 끝을 모두 밀어낸 뒤 실제 지연·원본 표본 수로 padding을 제거한다.
    const paddedFrames = Math.ceil(mix.sampleFrames / PACKET_FRAMES) * PACKET_FRAMES + MAX_DELAY_FRAMES;
    for (let start = 0; start < paddedFrames; start += PACKET_FRAMES) {
      assertGeneratedVideoActive(signal); if (failure) throw failure;
      const pcm = new Float32Array(PACKET_FRAMES * 2);
      for (let i = 0; i < PACKET_FRAMES && start + i < mix.sampleFrames; i++) {
        pcm[i] = view.getInt16((start + i) * 4, true) / 32768;
        pcm[PACKET_FRAMES + i] = view.getInt16((start + i) * 4 + 2, true) / 32768;
      }
      const frame = new AudioData({ format: "f32-planar", sampleRate: RATE, numberOfFrames: PACKET_FRAMES, numberOfChannels: 2, timestamp: Math.round(start * 1_000_000 / RATE), data: pcm });
      try { encoder.encode(frame); } finally { frame.close(); }
      while (encoder.encodeQueueSize > 8) { await generatedVideoDelay(0, signal); if (failure) throw failure; }
      if (start % (PACKET_FRAMES * 50) === 0) await generatedVideoDelay(0, signal);
    }
    await encoder.flush(); assertGeneratedVideoActive(signal); if (failure) throw failure;
    if (!header) throw new Error(t("AAC 인코더가 실제 AudioSpecificConfig를 반환하지 않았어요.", "The AAC encoder returned no actual AudioSpecificConfig."));
    return prepareGeneratedVideoAacPackets(header, packets, mix.sampleFrames);
  } finally { signal.removeEventListener("abort", abort); if (encoder.state !== "closed") encoder.close(); }
}
