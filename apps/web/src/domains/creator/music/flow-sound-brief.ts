import type { FlowMusicCueTrack } from "@/shared/audio/flow-music-cue-catalog";
import type { FlowMusicStingerTrack, FlowMusicVocalOstTrack } from "@/shared/audio/flow-music-suite-catalog";

import type { MusicBrief } from "@toonstudio/contracts/studio-music";

/** 내장 소리 가운데 개인 보관함에 담을 수 있는 것. */
export type FlowImportableItem =
  | { readonly kind: "cue"; readonly data: FlowMusicCueTrack }
  | { readonly kind: "vocal"; readonly data: FlowMusicVocalOstTrack }
  | { readonly kind: "stinger"; readonly data: FlowMusicStingerTrack };

const FLOW_CUE_MOOD_MAP: Readonly<Record<string, string>> = {
  "atelier-focus": "healing", "rofan-waltz": "royal", "murim-duel": "martial", "cyber-chase": "action",
  "school-breeze": "school", "noir-alley": "noir", "healing-cafe": "healing", "boss-climax": "epic",
  "sad-rain": "sad", "comedy-bounce": "comedy", "horror-corridor": "horror", "world-opening": "fantasy",
  "trailer-hook": "action", "ending-afterglow": "sad", "fantasy-library": "fantasy", "citypop-night": "office",
};

const FLOW_CUE_PURPOSE_MAP: Readonly<Record<string, string>> = {
  "trailer-hook": "trailer", "world-opening": "opening", "ending-afterglow": "ending",
};

const FLOW_VOCAL_MOOD_MAP: Readonly<Record<string, string>> = {
  "shonen-sky-op": "action", "rofan-starlight-ed": "royal", "tokyo-twilight-op": "youth",
  "cyber-overdrive-anthem": "action", "murim-moonblade-theme": "martial", "cafe-rainletter-song": "healing",
  "villain-throne-aria": "epic", "magical-ribbon-op": "fantasy", "seoul-midnight-citypop": "office",
  "dungeon-raid-guild-song": "hunter", "summer-coast-encore": "healing", "atelier-curtain-call": "sad",
};

const FLOW_STINGER_MOOD_MAP: Readonly<Record<string, string>> = {
  tension: "thriller", nostalgia: "sad", comedy: "comedy", mystery: "mystery", romance: "romance", triumph: "epic",
};

function parseCueMidpointBpm(bpmRange: string): number {
  const parts = bpmRange.split(/[^0-9]+/u).map((part) => Number.parseInt(part, 10)).filter(Number.isFinite);
  if (parts.length === 0) return 96;
  const average = Math.round(parts.reduce((sum, value) => sum + value, 0) / parts.length);
  return Math.max(60, Math.min(180, average));
}

export function buildFlowItemMusicBrief(item: FlowImportableItem, baseBrief: MusicBrief, ko: boolean): MusicBrief {
  const uniqueInstruments = Array.from(new Set(baseBrief.instruments)).slice(0, 4);
  const instruments = uniqueInstruments.length > 0 ? uniqueInstruments : ["piano", "strings"];
  const title = (ko ? item.data.labelKo : item.data.labelEn).trim().slice(0, 80);

  if (item.kind === "cue") {
    const cue = item.data;
    const defaultScene = ko ? `${cue.genreKo} · ${cue.instrumentsKo} (${cue.moodEn})` : `${cue.genreEn} · ${cue.instrumentsEn} (${cue.moodEn})`;
    return {
      ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
      mood: FLOW_CUE_MOOD_MAP[cue.id] ?? "healing", purpose: FLOW_CUE_PURPOSE_MAP[cue.id] ?? "bgm",
      seconds: 30, bpm: parseCueMidpointBpm(cue.bpm), instruments, vocals: false, lyrics: "", rightsConfirmed: true,
    };
  }
  if (item.kind === "vocal") {
    const vocal = item.data;
    const defaultScene = ko ? `${vocal.roleKo} · 보컬 OST (${vocal.langTag})` : `${vocal.roleEn} · Vocal OST (${vocal.langTag})`;
    const purpose = vocal.id.endsWith("-op")
      ? "opening"
      : vocal.id.endsWith("-ed") || vocal.id === "summer-coast-encore" || vocal.id === "atelier-curtain-call"
        ? "ending"
        : "ost";
    const lyricsLanguage = vocal.langTag.startsWith("JA") ? "ja" : vocal.langTag === "EN" ? "en" : "ko";
    const fallbackLyrics = ko ? `[보컬 OST] ${vocal.labelKo} (${vocal.langTag})` : `[Vocal OST] ${vocal.labelEn} (${vocal.langTag})`;
    return {
      ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
      mood: FLOW_VOCAL_MOOD_MAP[vocal.id] ?? "epic", purpose, seconds: 45,
      bpm: parseCueMidpointBpm(vocal.bpm), instruments, vocals: true,
      lyrics: (baseBrief.lyrics.trim() || fallbackLyrics).slice(0, 1200), lyricsLanguage, rightsConfirmed: true,
    };
  }
  const stinger = item.data;
  const defaultScene = ko
    ? `${stinger.kind === "stinger" ? "컷 전환 징글" : "공간 환경음"} · ${stinger.labelKo}`
    : `${stinger.kind === "stinger" ? "Cut Stinger" : "Spatial Ambience"} · ${stinger.labelEn}`;
  return {
    ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
    mood: stinger.moodTag ? (FLOW_STINGER_MOOD_MAP[stinger.moodTag] ?? "healing") : "healing",
    purpose: stinger.kind === "stinger" ? "trailer" : "bgm",
    seconds: stinger.kind === "stinger" ? 15 : 30, bpm: stinger.kind === "stinger" ? 110 : 80,
    instruments, vocals: false, lyrics: "", rightsConfirmed: true,
  };
}
