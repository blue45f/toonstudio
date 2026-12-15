import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { decodeStoryOriginalRaster } from "../planning/story-beats/story-source-archive";
import { decodeStoryImage } from "../planning/story-beats/story-image-raster";
import { generatedVideoAudioWave, mixGeneratedVideoAudio } from "../generative/generated-video-audio";
import { assertLipSyncActive, readLipSyncAudio } from "./lip-sync-audio";
import type { LipSyncAudio, LipSyncRaster } from "./lip-sync-model";

export const neuralLipSyncText = (ko: string, en: string) => translateBilingualPair("studio.lipSync.neural", ko, en);
export const NEURAL_LIP_SYNC_MODEL = "fal-ai/kling-video/ai-avatar/v2/standard";
export const NEURAL_LIP_SYNC_DOCS = "https://fal.ai/models/" + NEURAL_LIP_SYNC_MODEL + "/api";
export const NEURAL_LIP_SYNC_LIMITS = Object.freeze({ maxSeconds: 20, imageBytes: 8 * 1024 * 1024, audioBytes: 24 * 1024 * 1024, resultBytes: 64 * 1024 * 1024, retainedBytes: 512 * 1024 * 1024, jobs: 32 });
export interface NeuralLipSyncInput {
  readonly image: LipSyncRaster; readonly audio: LipSyncAudio; readonly prompt: string; readonly costConfirmed: boolean;
}
export interface NeuralLipSyncPrepared {
  readonly image: Blob; readonly originalAudio: Blob; readonly submittedAudio: Blob;
  readonly imageDataUrl: string; readonly audioDataUrl: string; readonly durationSec: number;
  readonly prompt: string; readonly imageHash: string; readonly originalAudioHash: string;
  readonly submittedAudioHash: string; readonly fingerprint: string; readonly audioName: string;
}
export interface NeuralLipSyncInputDependencies {
  readonly decodeImage: typeof decodeStoryImage; readonly readAudio: typeof readLipSyncAudio;
  readonly mixAudio: typeof mixGeneratedVideoAudio;
}
const defaults: NeuralLipSyncInputDependencies = { decodeImage: decodeStoryImage, readAudio: readLipSyncAudio, mixAudio: mixGeneratedVideoAudio };
const hash = (bytes: Uint8Array) => "sha256:" + sha256HexPortable(bytes);

export async function neuralLipSyncBlobDataUrl(blob: Blob, signal?: AbortSignal): Promise<string> {
  assertLipSyncActive(signal);
  const bytes = new Uint8Array(await blob.arrayBuffer()); assertLipSyncActive(signal);
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  return "data:" + blob.type + ";base64," + btoa(parts.join(""));
}

/** 공급자 접수 전에 원본을 다시 해독하고 실제 PCM으로 48kHz WAV를 만든다. 입력 파일은 바꾸지 않는다. */
export async function prepareNeuralLipSyncInput(input: NeuralLipSyncInput, signal?: AbortSignal, deps = defaults): Promise<NeuralLipSyncPrepared> {
  const t = neuralLipSyncText;
  assertLipSyncActive(signal);
  if (input.costConfirmed !== true) throw new Error(t("본인의 fal 계정에 청구될 수 있음을 확인해 주세요.", "Confirm that your fal account may be billed."));
  if (typeof input.prompt !== "string" || input.prompt.length > 2000) throw new Error(t("움직임 설명은 2,000자 이하여야 해요.", "The motion description must be no longer than 2,000 characters."));
  if (!input.audio.blob.size || input.audio.blob.size > NEURAL_LIP_SYNC_LIMITS.audioBytes || !Number.isFinite(input.audio.durationSec) || input.audio.durationSec <= 0 || input.audio.durationSec > NEURAL_LIP_SYNC_LIMITS.maxSeconds) throw new Error(t("AI 립싱크는 20초·24MiB 이하 음성을 지원해요.", "AI lip sync supports audio up to 20 seconds and 24 MiB."));
  const original = decodeStoryOriginalRaster(input.image.dataUrl);
  if (original.bytes.byteLength > NEURAL_LIP_SYNC_LIMITS.imageBytes) throw new Error(t("기준 이미지는 8MiB 이하로 준비해 주세요.", "Prepare a reference image no larger than 8 MiB."));
  const dimensions = await deps.decodeImage(input.image.dataUrl, signal); assertLipSyncActive(signal);
  if (dimensions.width !== input.image.width || dimensions.height !== input.image.height) throw new Error(t("기준 이미지의 실제 크기가 바뀌었어요. 원본을 다시 선택해 주세요.", "The reference image dimensions changed. Select the original again."));
  const sourceAudio = await deps.readAudio(new File([input.audio.blob], input.audio.name || "dialogue.wav", { type: input.audio.blob.type }), signal);
  assertLipSyncActive(signal);
  if (sourceAudio.durationSec > NEURAL_LIP_SYNC_LIMITS.maxSeconds || Math.abs(sourceAudio.durationSec - input.audio.durationSec) > 1 / sourceAudio.sampleRate) throw new Error(t("실제 음성 길이가 입력 기록과 다르거나 20초를 넘어요.", "The actual audio duration differs from the input record or exceeds 20 seconds."));
  const mix = await deps.mixAudio([{ ...sourceAudio, id: "dialogue", timelineStartSec: 0, sourceStartSec: 0, sourceEndSec: sourceAudio.durationSec, volume: 1 }], sourceAudio.durationSec, signal);
  assertLipSyncActive(signal);
  const submittedAudio = generatedVideoAudioWave(mix);
  const image = new Blob([Uint8Array.from(original.bytes).buffer], { type: original.mimeType });
  const [sourceBytes, waveBytes] = await Promise.all([input.audio.blob.arrayBuffer(), submittedAudio.arrayBuffer()]); assertLipSyncActive(signal);
  const imageHash = hash(original.bytes); const originalAudioHash = hash(new Uint8Array(sourceBytes)); const submittedAudioHash = hash(new Uint8Array(waveBytes));
  const prompt = input.prompt.trim() || ".";
  const fingerprint = sha256HexPortable(new TextEncoder().encode(JSON.stringify([NEURAL_LIP_SYNC_MODEL, prompt, imageHash, originalAudioHash, submittedAudioHash, mix.durationSec])));
  const audioDataUrl = await neuralLipSyncBlobDataUrl(submittedAudio, signal);
  return { image, originalAudio: input.audio.blob, submittedAudio, imageDataUrl: input.image.dataUrl, audioDataUrl, prompt, imageHash, originalAudioHash, submittedAudioHash, fingerprint, durationSec: mix.durationSec, audioName: sourceAudio.name.slice(0, 240) || "dialogue.wav" };
}
