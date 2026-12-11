import { CREATIVE_INPUT_LIMITS, creativeReferenceBlob, readCreativeReference } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";
import { assertCreativeActive } from "./creative-provider-transport";

const SAMPLE_RATE = 24_000;
export const RECORDING_SECONDS = CREATIVE_INPUT_LIMITS.maxDurationSec - 5;

/** WebM/MP4의 음성 트랙을 브라우저에서 모노 PCM으로 믹스한다. 원본 영상은 전송하지 않는다. */
export function dubbingWave(buffer: Pick<AudioBuffer, "length" | "numberOfChannels" | "sampleRate" | "getChannelData">): ArrayBuffer {
  const { length, numberOfChannels, sampleRate } = buffer;
  if (sampleRate !== SAMPLE_RATE || !Number.isInteger(numberOfChannels) || numberOfChannels < 1 || numberOfChannels > 32
    || !Number.isInteger(length) || length < 1 || length > sampleRate * CREATIVE_INPUT_LIMITS.maxDurationSec) {
    throw new RangeError("Invalid audio dimensions");
  }
  const channels = Array.from({ length: numberOfChannels }, (_, index) => buffer.getChannelData(index));
  const wave = new ArrayBuffer(44 + length * 2);
  const view = new DataView(wave);
  const tag = (offset: number, value: string) => new Uint8Array(wave, offset, 4).set(new TextEncoder().encode(value));
  tag(0, "RIFF"); view.setUint32(4, wave.byteLength - 8, true); tag(8, "WAVE");
  tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, "data"); view.setUint32(40, length * 2, true);
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[index] ?? 0;
    const sample = Math.min(1, Math.max(-1, sum / numberOfChannels));
    view.setInt16(44 + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return wave;
}

async function waveReference(blob: Blob, name: string, signal: AbortSignal): Promise<CreativeReference> {
  assertCreativeActive(signal);
  const bytes = await blob.arrayBuffer();
  assertCreativeActive(signal);
  const audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(bytes);
  assertCreativeActive(signal);
  return readCreativeReference(new File([dubbingWave(audio)], name, { type: "audio/wav" }), "source", signal);
}

export function extractDubbingAudio(video: CreativeReference, signal: AbortSignal): Promise<CreativeReference> {
  assertCreativeActive(signal);
  if (video.kind !== "video") throw new TypeError("Video required");
  return waveReference(creativeReferenceBlob(video), "video-track.wav", signal);
}

/** 권한 창을 띄운 채 나가도 늦게 도착한 스트림을 즉시 닫는다. stop은 완료, abort는 폐기다. */
export function captureDubbingAudio(signal: AbortSignal, onStart: (stop: () => void) => void): Promise<Blob> {
  assertCreativeActive(signal);
  return new Promise((resolve, reject) => {
    const chunks: Blob[] = [];
    let size = 0;
    let stream: MediaStream | undefined;
    let recorder: MediaRecorder | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const release = () => {
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          try { recorder.stop(); } catch { /* 스트림 종료로 정리한다. */ }
        }
      }
      stream?.getTracks().forEach((track) => track.stop());
    };
    const fail = (error: unknown) => { release(); reject(error); };
    const cancel = () => fail(new DOMException("Cancelled", "AbortError"));
    const finish = () => {
      try {
        if (recorder?.state === "recording") recorder.stop();
      } catch (error) { fail(error); }
    };
    const capture = async () => {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed || signal.aborted) { release(); return; }
      recorder = new MediaRecorder(stream);
      recorder.onerror = () => fail(new Error("Recording failed"));
      recorder.ondataavailable = ({ data }) => {
        size += data.size;
        if (size > CREATIVE_INPUT_LIMITS.audioBytes) { fail(new RangeError("Recording too large")); return; }
        if (data.size) chunks.push(data);
      };
      recorder.onstop = () => {
        release();
        if (size === 0) reject(new Error("Empty recording"));
        else resolve(new Blob(chunks, { type: recorder?.mimeType || chunks[0]?.type || "" }));
      };
      recorder.start(1000);
      timer = setTimeout(finish, RECORDING_SECONDS * 1000);
      onStart(finish);
    };
    signal.addEventListener("abort", cancel, { once: true });
    void capture().catch(fail);
  });
}

export async function recordDubbingAudio(signal: AbortSignal, onStart: (stop: () => void) => void): Promise<CreativeReference> {
  const blob = await captureDubbingAudio(signal, onStart);
  return waveReference(blob, "microphone.wav", signal);
}
