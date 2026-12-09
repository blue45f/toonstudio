import { LIP_SYNC_MAX_AUDIO_BYTES, LIP_SYNC_MAX_DURATION_SEC, lipSyncText as t, validateLipSyncAudio, type LipSyncAudio } from "./lip-sync-model";

export function assertLipSyncActive(signal?: AbortSignal): void { if (signal?.aborted) throw new DOMException("Aborted", "AbortError"); }

/** 압축 오디오를 디코딩하기 전에 미디어 메타데이터로 재생 길이를 제한한다. */
async function probeDuration(file: Blob, signal?: AbortSignal): Promise<number> {
  assertLipSyncActive(signal);
  const url = URL.createObjectURL(file); const audio = document.createElement("audio"); audio.preload = "metadata";
  try {
    return await new Promise<number>((resolve, reject) => {
      const cleanup = () => { clearTimeout(timeout); signal?.removeEventListener("abort", abort); audio.onloadedmetadata = null; audio.onerror = null; };
      const fail = (message: string) => { cleanup(); reject(new Error(message)); };
      const abort = () => { cleanup(); reject(new DOMException("Aborted", "AbortError")); };
      const timeout = setTimeout(() => fail(t("오디오 길이를 읽는 시간이 초과됐어요.", "Reading the audio duration timed out.")), 15_000);
      audio.onloadedmetadata = () => { const duration = audio.duration; if (!Number.isFinite(duration) || duration <= 0 || duration > LIP_SYNC_MAX_DURATION_SEC + 0.05) fail(t("180초 이하의 오디오를 선택해 주세요.", "Choose audio no longer than 180 seconds.")); else { cleanup(); resolve(duration); } };
      audio.onerror = () => fail(t("브라우저가 이 오디오 파일을 읽지 못했어요. WAV 또는 MP3 파일을 확인해 주세요.", "This browser could not read the audio. Check the WAV or MP3 file."));
      signal?.addEventListener("abort", abort, { once: true }); audio.src = url;
    });
  } finally { audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(url); }
}

export async function readLipSyncAudio(file: File, signal?: AbortSignal): Promise<LipSyncAudio> {
  assertLipSyncActive(signal);
  if (!file.size || file.size > LIP_SYNC_MAX_AUDIO_BYTES || (!file.type.startsWith("audio/") && !/\.(wav|mp3|m4a|ogg|webm|flac)$/iu.test(file.name))) throw new Error(t("최대 24MiB의 오디오 파일을 선택해 주세요.", "Choose an audio file no larger than 24 MiB."));
  await probeDuration(file, signal); assertLipSyncActive(signal);
  const context = new AudioContext();
  try {
    const bytes = await file.arrayBuffer(); assertLipSyncActive(signal);
    const buffer = await context.decodeAudioData(bytes); assertLipSyncActive(signal);
    const audio: LipSyncAudio = { name: file.name, blob: file, sampleRate: buffer.sampleRate, channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), durationSec: buffer.duration };
    validateLipSyncAudio(audio); return audio;
  } catch (cause) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    throw new Error(cause instanceof Error ? cause.message : t("오디오를 해독하지 못했어요.", "Could not decode the audio."), { cause });
  } finally { if (context.state !== "closed") await context.close(); }
}
