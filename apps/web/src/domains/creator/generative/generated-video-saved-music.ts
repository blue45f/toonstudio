import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { assertLipSyncActive } from "../animation/lip-sync-audio";
import type { readMusicTrack } from "../music/studio-music-library";
import { withStudioMediaSourceHash } from "../media-provenance/studio-media-provenance";
import { readGeneratedVideoAudio, type GeneratedVideoAudioTrack } from "./generated-video-audio";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.savedMusic", ko, en);
export async function loadGeneratedVideoSavedMusic(ownerId: string, id: string, startSec: number, signal: AbortSignal,
  dependencies: { readonly read?: typeof readMusicTrack; readonly decode?: typeof readGeneratedVideoAudio } = {},
): Promise<GeneratedVideoAudioTrack> {
  assertLipSyncActive(signal);
  if (!/^[a-zA-Z0-9_-]{1,160}$/u.test(ownerId) || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(id) || !Number.isFinite(startSec) || startSec < 0 || startSec >= 240) throw new Error(t("현재 계정의 음악과 올바른 영상 시작 위치를 선택해 주세요.", "Choose music from the current account and a valid position in the video."));
  const read = dependencies.read ?? (await import("../music/studio-music-library")).readMusicTrack;
  assertLipSyncActive(signal); const saved = await read(ownerId, id); assertLipSyncActive(signal);
  if (!saved || saved.ownerId !== ownerId || saved.metadata.id !== id.toLowerCase()) throw new Error(t("선택한 음악이 현재 계정의 보관함에 없어요. 목록을 다시 읽어 주세요.", "The selected music is no longer in this account's library. Reload the list."));
  const sourceHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await saved.audio.arrayBuffer())), (byte) => byte.toString(16).padStart(2, "0")).join(""); assertLipSyncActive(signal);
  if (saved.metadata.sha256 && saved.metadata.sha256 !== sourceHash) throw new Error(t("음악 원본이 저장된 해시와 달라 추가하지 않았어요. 보관함의 원본은 그대로 두었어요.", "The music differs from its saved hash and was not added. The library original was retained."));
  const file = new File([saved.audio], saved.metadata.brief.title + (saved.audio.type === "audio/wav" ? ".wav" : ".mp3"), { type: saved.audio.type });
  const track = await (dependencies.decode ?? readGeneratedVideoAudio)(file, signal); assertLipSyncActive(signal);
  const provenance = withStudioMediaSourceHash(saved.metadata.source === "imported" ? undefined : { schemaVersion: 1, origin: "ai-generated", provider: saved.metadata.provider, model: saved.metadata.model }, sourceHash);
  return { ...track, timelineStartSec: startSec, provenance };
}
