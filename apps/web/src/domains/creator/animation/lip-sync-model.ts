import { analyzeAudioVisemeTrack, PRESTON_BLAIR_VISEMES, type AnalyzedVisemeTrack, type VisemeId } from "./studio-audio-scrub-lipsync-cycle";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioMediaProvenance } from "../media-provenance/studio-media-provenance";

export const lipSyncText = (ko: string, en: string): string => translateBilingualPair("studio.lipSync", ko, en);
export const LIP_SYNC_MAX_DURATION_SEC = 180;
export const LIP_SYNC_MAX_AUDIO_BYTES = 24 * 1024 * 1024;
export type LipSyncMouthShape = "closed" | "open" | "wide" | "round";
export interface LipSyncRaster { readonly dataUrl: string; readonly width: number; readonly height: number; readonly provenance?: StudioMediaProvenance }
export interface LipSyncAudio { readonly name: string; readonly blob: Blob; readonly sampleRate: number; readonly channels: readonly Float32Array[]; readonly durationSec: number }
export interface LipSyncMouthPlacement { readonly x: number; readonly y: number; readonly widthPercent: number; readonly rotationDeg: number }
export interface LipSyncCorrection { readonly startFrame: number; readonly endFrame: number; readonly viseme: VisemeId }
export interface LipSyncPlan {
  readonly fps: number; readonly durationSec: number; readonly track: AnalyzedVisemeTrack;
  readonly corrections: readonly LipSyncCorrection[];
}
export type LipSyncMouthImages = Readonly<Partial<Record<LipSyncMouthShape, LipSyncRaster>>>;
export const DEFAULT_LIP_SYNC_PLACEMENT: LipSyncMouthPlacement = { x: 50, y: 65, widthPercent: 18, rotationDeg: 0 };

export function validateLipSyncAudio(audio: Pick<LipSyncAudio, "channels" | "sampleRate" | "durationSec">): void {
  if (!Number.isInteger(audio.sampleRate) || audio.sampleRate < 8000 || audio.sampleRate > 192000 || !audio.channels.length || audio.channels.length > 2) throw new Error(lipSyncText("8–192kHz의 모노 또는 스테레오 오디오를 선택해 주세요.", "Choose mono or stereo audio at 8–192 kHz."));
  const length = audio.channels[0]?.length ?? 0;
  if (!length || audio.channels.some((channel) => channel.length !== length) || !Number.isFinite(audio.durationSec) || audio.durationSec <= 0 || audio.durationSec > LIP_SYNC_MAX_DURATION_SEC || Math.abs(length / audio.sampleRate - audio.durationSec) > 1 / audio.sampleRate) throw new Error(lipSyncText("최대 180초의 정상 오디오 파일을 선택해 주세요.", "Choose a valid audio file up to 180 seconds long."));
}

export function createLipSyncPlan(audio: LipSyncAudio, options: { fps?: number; silenceThreshold?: number } = {}): LipSyncPlan {
  validateLipSyncAudio(audio);
  const fps = options.fps ?? 24;
  if (fps !== 24 && fps !== 30) throw new Error(lipSyncText("립싱크 프레임레이트는 24 또는 30이어야 해요.", "Lip sync uses 24 or 30 frames per second."));
  const sourceLength = audio.channels[0]?.length ?? 0;
  const mono = new Float32Array(sourceLength);
  for (const channel of audio.channels) for (let i = 0; i < sourceLength; i++) {
    const value = channel[i] ?? 0; if (!Number.isFinite(value)) throw new Error(lipSyncText("오디오 샘플이 손상되었어요.", "The audio samples are damaged."));
    mono[i] = (mono[i] ?? 0) + value / audio.channels.length;
  }
  const track = analyzeAudioVisemeTrack(mono, { fps, sampleRate: audio.sampleRate, silenceRmsThreshold: options.silenceThreshold ?? 0.025, minHoldFrames: 2 });
  return { fps, durationSec: audio.durationSec, track, corrections: [] };
}

export function lipSyncMouthShape(viseme: VisemeId): LipSyncMouthShape {
  if (viseme === "rest" || viseme === "MBP") return "closed";
  if (viseme === "O" || viseme === "U") return "round";
  if (viseme === "E" || viseme === "I" || viseme === "FV") return "wide";
  return "open";
}
export function sampleLipSyncViseme(plan: LipSyncPlan, seconds: number): VisemeId {
  if (!Number.isFinite(seconds)) throw new Error(lipSyncText("재생 시간이 올바르지 않아요.", "Playback time is invalid."));
  const frame = Math.max(0, Math.min(plan.track.frameCount - 1, Math.floor(seconds * plan.fps)));
  const correction = plan.corrections.find((item) => frame >= item.startFrame && frame < item.endFrame);
  return correction?.viseme ?? plan.track.frames[frame]?.viseme ?? "rest";
}

/** 새 수정 구간 밖의 기존 수정은 분할해 남긴다. 프레임 끝은 포함하지 않는다. */
export function correctLipSyncRange(plan: LipSyncPlan, startSeconds: number, endSeconds: number, viseme: VisemeId): LipSyncPlan {
  if (!PRESTON_BLAIR_VISEMES.includes(viseme) || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || startSeconds < 0 || endSeconds <= startSeconds || endSeconds > plan.durationSec + 1e-6) throw new Error(lipSyncText("수정 구간은 오디오 범위 안에서 시작보다 끝이 늦어야 해요.", "Correction end must follow its start within the audio duration."));
  const startFrame = Math.floor(startSeconds * plan.fps + 1e-6);
  const endFrame = Math.min(plan.track.frameCount, Math.ceil(endSeconds * plan.fps - 1e-6));
  const corrections = plan.corrections.flatMap((existing) => {
    if (existing.endFrame <= startFrame || existing.startFrame >= endFrame) return [existing];
    return [...(existing.startFrame < startFrame ? [{ ...existing, endFrame: startFrame }] : []), ...(existing.endFrame > endFrame ? [{ ...existing, startFrame: endFrame }] : [])];
  });
  corrections.push({ startFrame, endFrame, viseme });
  if (corrections.length > 2000) throw new Error(lipSyncText("입모양 수정 구간이 2,000개를 넘었어요.", "There are more than 2,000 mouth correction ranges."));
  return { ...plan, corrections: corrections.sort((a, b) => a.startFrame - b.startFrame) };
}
export function validateLipSyncPlacement(placement: LipSyncMouthPlacement): void {
  if (![placement.x, placement.y, placement.widthPercent, placement.rotationDeg].every(Number.isFinite) || placement.x < 0 || placement.x > 100 || placement.y < 0 || placement.y > 100 || placement.widthPercent < 1 || placement.widthPercent > 100 || placement.rotationDeg < -180 || placement.rotationDeg > 180) throw new Error(lipSyncText("입모양 위치·크기·회전 값을 확인해 주세요.", "Check mouth position, size and rotation."));
}
export function lipSyncOutputSize(base: Pick<LipSyncRaster, "width" | "height">): { width: number; height: number } {
  if (!Number.isInteger(base.width) || !Number.isInteger(base.height) || base.width <= 0 || base.height <= 0 || base.width > 16384 || base.height > 16384) throw new Error(lipSyncText("기준 이미지 크기가 올바르지 않아요.", "The base image dimensions are invalid."));
  const scale = Math.min(1, 1280 / Math.max(base.width, base.height));
  return { width: Math.max(2, Math.round(base.width * scale / 2) * 2), height: Math.max(2, Math.round(base.height * scale / 2) * 2) };
}
