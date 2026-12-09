import { generatedVideoAudioWave, mixGeneratedVideoAudio } from "../generative/generated-video-audio";
import { prepareNeuralLipSyncInput, type NeuralLipSyncInput } from "./neural-lip-sync-input";

export const NEURAL_TEST_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
export function neuralTestInput(): NeuralLipSyncInput {
  const channels = [Float32Array.from({ length: 4800 }, (_, index) => Math.sin(index * Math.PI / 48) * 0.4)];
  const blob = generatedVideoAudioWave({ pcmS16Le: new Uint8Array(4800 * 4), sampleFrames: 4800, sampleRate: 48000, channels: 2, durationSec: 0.1, clippedSampleCount: 0 });
  return { image: { dataUrl: NEURAL_TEST_IMAGE, width: 1, height: 1 }, audio: { name: "원본 대사.wav", blob, sampleRate: 48000, channels, durationSec: 0.1 }, prompt: "차분하게 말한다", costConfirmed: true };
}
export function prepareNeuralTestInput(input = neuralTestInput()) {
  return prepareNeuralLipSyncInput(input, undefined, { decodeImage: async () => ({ width: 1, height: 1 }), readAudio: async () => input.audio, mixAudio: mixGeneratedVideoAudio });
}
export function neuralTestVideo() { return new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: "video/webm" }); }
export function neuralTestGate<T>() {
  let resolve: (value: T) => void = () => { throw new Error("대기 fixture를 준비하지 않았어요."); };
  const promise = new Promise<T>((accept) => { resolve = accept; }); return { promise, resolve };
}
