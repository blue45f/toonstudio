export interface MotionDialoguePcm {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}

export const MAX_MOTION_DIALOGUE_WAVE_BYTES = 44 + 60 * 24_000 * 2;

/** 기존 cloud timeline 인코더가 만든 mono PCM16 WAV만 읽는다. 외부 파일 업로드 디코더가 아니다. */
export function decodeMotionDialogueWave(bytes: Uint8Array): MotionDialoguePcm {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, length: number) => new TextDecoder().decode(bytes.subarray(start, start + length));
  if (bytes.byteLength < 46 || bytes.byteLength > MAX_MOTION_DIALOGUE_WAVE_BYTES ||
    ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE" || ascii(12, 4) !== "fmt " || ascii(36, 4) !== "data" ||
    view.getUint32(4, true) !== bytes.byteLength - 8 || view.getUint32(16, true) !== 16 ||
    view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 || view.getUint32(24, true) !== 24_000 ||
    view.getUint32(28, true) !== 48_000 || view.getUint16(32, true) !== 2 || view.getUint16(34, true) !== 16 ||
    view.getUint32(40, true) !== bytes.byteLength - 44 || (bytes.byteLength - 44) % 2 !== 0) throw new TypeError("Invalid dialogue WAV");
  const samples = new Float32Array((bytes.byteLength - 44) / 2);
  for (let index = 0; index < samples.length; index += 1) samples[index] = view.getInt16(44 + index * 2, true) / 32768;
  return { samples, sampleRate: 24_000 };
}

export function sampleMotionDialogueAudio(audio: MotionDialoguePcm, outputFrame: number, outputSampleRate: number): number {
  const at = outputFrame * audio.sampleRate / outputSampleRate;
  const low = Math.floor(at);
  if (low >= audio.samples.length) return 0;
  const first = audio.samples[low] ?? 0;
  const second = audio.samples[Math.min(low + 1, audio.samples.length - 1)] ?? first;
  return first + (second - first) * (at - low);
}
