import { describe, expect, it } from "vitest";

import { FLOW_MUSIC_16_CUES } from "./flow-music-cue-catalog";
import {
  FLOW_FOCUS_RADIO_8,
  FLOW_FOCUS_RADIO_BASE_PATH,
  FLOW_MUSIC_SUITE_TOTALS,
  FLOW_STEM_DIALOGUE_DUCK_DB,
  FLOW_STEM_PACKS_4,
  FLOW_STEM_ROLE_META,
  FLOW_STEM_ROLES,
  FLOW_STEMS_BASE_PATH,
  FLOW_STINGERS_12,
  FLOW_STINGERS_BASE_PATH,
  FLOW_VEO_MUSIC_VIDEOS_8,
  FLOW_VEO_MUSIC_VIDEOS_BASE_PATH,
  FLOW_VOCAL_OST_12,
  FLOW_VOCAL_OST_BASE_PATH,
  getFlowAmbienceForReferenceCategory,
  getFlowAudioPreviewForBgmMood,
  getFlowFocusRadioById,
  getFlowStemPackById,
  getFlowStingerById,
  getFlowVeoMusicVideoById,
  getFlowVocalOstById,
  listFlowStingersByKind,
  type FlowReferenceAudioCategory,
} from "./flow-music-suite-catalog";

const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;
const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"],
    ["압도", "적"],
    ["혁신", "적"],
    ["차세", "대"],
    ["초격", "차"],
    ["독보", "적"],
    ["패러", "다임"],
    ["원활한\\s+", "워크플로우"],
    ["하는 것을 ", "가능하게"],
    ["직관적인 ", "경험을 제공"],
  ]
    .map((parts) => parts.join(""))
    .join("|"),
  "u",
);

describe("flow-music-suite-catalog", () => {
  it("contains exact pack counts (12 vocal, 4x4 stems, 12 stingers/ambience, 8 radio, 8 veo MV) and matching totals", () => {
    expect(Object.isFrozen(FLOW_VOCAL_OST_12)).toBe(true);
    expect(Object.isFrozen(FLOW_STEM_PACKS_4)).toBe(true);
    expect(Object.isFrozen(FLOW_STEM_ROLE_META)).toBe(true);
    expect(Object.isFrozen(FLOW_STINGERS_12)).toBe(true);
    expect(Object.isFrozen(FLOW_FOCUS_RADIO_8)).toBe(true);
    expect(Object.isFrozen(FLOW_VEO_MUSIC_VIDEOS_8)).toBe(true);
    expect(Object.isFrozen(FLOW_MUSIC_SUITE_TOTALS)).toBe(true);

    expect(FLOW_VOCAL_OST_12).toHaveLength(12);
    expect(FLOW_STEM_PACKS_4).toHaveLength(4);
    expect(FLOW_STEM_ROLES).toEqual(["drums", "bass", "harmony", "lead"]);
    expect(FLOW_STINGERS_12).toHaveLength(12);
    expect(listFlowStingersByKind("stinger")).toHaveLength(6);
    expect(listFlowStingersByKind("ambience")).toHaveLength(6);
    expect(FLOW_FOCUS_RADIO_8).toHaveLength(8);
    expect(FLOW_VEO_MUSIC_VIDEOS_8).toHaveLength(8);

    expect(FLOW_MUSIC_SUITE_TOTALS).toEqual({
      cues: FLOW_MUSIC_16_CUES.length,
      vocalOst: 12,
      stemPacks: 4,
      stemTracks: 16,
      stingersAndAmbience: 12,
      focusRadio: 8,
      veoMusicVideos: 8,
    });
  });

  it("enforces unique IDs, unique static paths, exact pack prefixes, and zero /audio/original/ references", () => {
    const allIds = [
      ...FLOW_VOCAL_OST_12.map((item) => item.id),
      ...FLOW_STEM_PACKS_4.map((item) => item.id),
      ...FLOW_STINGERS_12.map((item) => item.id),
      ...FLOW_FOCUS_RADIO_8.map((item) => item.id),
      ...FLOW_VEO_MUSIC_VIDEOS_8.map((item) => item.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);

    const allPaths: string[] = [];

    for (const track of FLOW_VOCAL_OST_12) {
      expect(track.src).toBe(`${FLOW_VOCAL_OST_BASE_PATH}/${track.id}.mp3`);
      expect(track.durationSec).toBe(45);
      expect(track.lufsTarget).toBe(-14);
      expect(track.bpm).toMatch(/^\d+$/u);
      allPaths.push(track.src);
    }

    for (const pack of FLOW_STEM_PACKS_4) {
      expect(pack.durationSec).toBe(24);
      expect(pack.bpm).toMatch(/^\d+$/u);
      for (const role of FLOW_STEM_ROLES) {
        const stemSrc = pack.stems[role];
        expect(stemSrc).toBe(`${FLOW_STEMS_BASE_PATH}/${pack.id}/${role}.mp3`);
        allPaths.push(stemSrc);
      }
    }

    for (const item of FLOW_STINGERS_12) {
      expect(item.src).toBe(`${FLOW_STINGERS_BASE_PATH}/${item.id}.mp3`);
      expect(item.lufsTarget).toBe(-14);
      if (item.kind === "stinger") {
        expect(item.durationSec).toBe(10);
        expect(item.moodTag).toBeTruthy();
        expect(item.referenceCategory).toBeUndefined();
      } else {
        expect(item.durationSec).toBe(22);
        expect(item.referenceCategory).toBeTruthy();
        expect(item.moodTag).toBeUndefined();
      }
      allPaths.push(item.src);
    }

    for (const track of FLOW_FOCUS_RADIO_8) {
      expect(track.src).toBe(`${FLOW_FOCUS_RADIO_BASE_PATH}/${track.id}.mp3`);
      expect(track.durationSec).toBe(45);
      expect(track.lufsTarget).toBe(-14);
      expect(track.bpm).toMatch(/^\d+$/u);
      allPaths.push(track.src);
    }

    for (const video of FLOW_VEO_MUSIC_VIDEOS_8) {
      expect(video.videoSrc).toBe(`${FLOW_VEO_MUSIC_VIDEOS_BASE_PATH}/${video.id}.mp4`);
      expect(video.posterSrc).toBe(`${FLOW_VEO_MUSIC_VIDEOS_BASE_PATH}/${video.id}-poster.webp`);
      expect(video.durationSec).toBe(14);
      allPaths.push(video.videoSrc, video.posterSrc);
    }

    // 12 vocal + 16 stems + 12 stingers/ambience + 8 focus radio + 8*2 videos/posters = 64
    expect(allPaths).toHaveLength(64);
    expect(new Set(allPaths).size).toBe(allPaths.length);

    for (const assetPath of allPaths) {
      expect(assetPath).not.toContain("/audio/original/");
      expect(assetPath.startsWith("/")).toBe(true);
    }
  });

  it("configures dialogue ducking metadata cleanly on harmony and lead stems (-9 dB)", () => {
    expect(FLOW_STEM_DIALOGUE_DUCK_DB).toBe(-9);
    expect(FLOW_STEM_ROLE_META.drums.duckWithDialogue).toBe(false);
    expect(FLOW_STEM_ROLE_META.drums.dialogueDuckDb).toBe(0);
    expect(FLOW_STEM_ROLE_META.bass.duckWithDialogue).toBe(false);
    expect(FLOW_STEM_ROLE_META.bass.dialogueDuckDb).toBe(0);
    expect(FLOW_STEM_ROLE_META.harmony.duckWithDialogue).toBe(true);
    expect(FLOW_STEM_ROLE_META.harmony.dialogueDuckDb).toBe(-9);
    expect(FLOW_STEM_ROLE_META.lead.duckWithDialogue).toBe(true);
    expect(FLOW_STEM_ROLE_META.lead.dialogueDuckDb).toBe(-9);
  });

  it("maps every /research/assets reference category to a matching ambience track", () => {
    const categories: readonly FlowReferenceAudioCategory[] = [
      "hanok",
      "cafe",
      "bridge",
      "greenhouse-coast",
    ];
    const resolvedIds = new Set<string>();

    for (const category of categories) {
      const ambience = getFlowAmbienceForReferenceCategory(category);
      expect(ambience.kind).toBe("ambience");
      expect(ambience.referenceCategory).toBe(category);
      expect(ambience.durationSec).toBe(22);
      resolvedIds.add(ambience.id);
    }

    expect(resolvedIds.size).toBe(4);
    expect(getFlowAmbienceForReferenceCategory("hanok").id).toBe("bukchon-hanok-windchimes");
    expect(getFlowAmbienceForReferenceCategory("cafe").id).toBe("seongsu-wood-cafe-murmur");
    expect(getFlowAmbienceForReferenceCategory("bridge").id).toBe("han-river-night-breeze");
    expect(getFlowAmbienceForReferenceCategory("greenhouse-coast").id).toBe(
      "coastal-glasshouse-waves",
    );
  });

  it("resolves BGM mood previews cleanly across workspace moods, page moods, FX presets, direct IDs, and unknown fallbacks", () => {
    const knownMoods = [
      "calm",
      "romance",
      "tense",
      "sad",
      "epic",
      "mystery",
      "cheerful",
      "home",
      "studio",
      "draw",
      "virtual",
      "pricing",
      "material",
      "pop",
      "battle",
      "citypop",
      "royal_waltz",
      "mystery_noir",
      "worldbuilding",
    ];

    for (const moodId of knownMoods) {
      const preview = getFlowAudioPreviewForBgmMood(moodId);
      expect(preview.track.src.startsWith("/audio/")).toBe(true);
      expect(preview.track.src).not.toContain("/audio/original/");
      expect(preview.stinger.kind).toBe("stinger");
      expect(preview.stinger.src).toBe(`${FLOW_STINGERS_BASE_PATH}/${preview.stinger.id}.mp3`);
    }

    expect(getFlowAudioPreviewForBgmMood("romance").track.id).toBe("rofan-starlight-ed");
    expect(getFlowAudioPreviewForBgmMood("romance").stinger.id).toBe("heart-flutter-chime");
    expect(getFlowAudioPreviewForBgmMood("tense").stinger.id).toBe("cliffhanger-impact");
    expect(getFlowAudioPreviewForBgmMood("mystery").stinger.id).toBe("mystery-chill-stinger");
    expect(getFlowAudioPreviewForBgmMood("cheerful").stinger.id).toBe("comic-pizzicato-pop");
    expect(getFlowAudioPreviewForBgmMood("epic").stinger.id).toBe("quest-clear-fanfare");

    // Direct track ID lookup
    expect(getFlowAudioPreviewForBgmMood("murim-moonblade-theme").track.id).toBe(
      "murim-moonblade-theme",
    );
    expect(getFlowAudioPreviewForBgmMood("deep-focus-cello-drone").track.id).toBe(
      "deep-focus-cello-drone",
    );

    // Safe fallback on unknown or blank input
    const fallback = getFlowAudioPreviewForBgmMood("unknown-bgm-mood");
    expect(fallback.track.id).toBe("atelier-focus");
    expect(fallback.stinger.id).toBe("flashback-harp-ripple");
    expect(getFlowAudioPreviewForBgmMood("")).toEqual(fallback);
  });

  it("resolves direct ID lookup helpers with safe first-item fallbacks", () => {
    expect(getFlowVocalOstById("tokyo-twilight-op").id).toBe("tokyo-twilight-op");
    expect(getFlowVocalOstById("missing")).toBe(FLOW_VOCAL_OST_12[0]);

    expect(getFlowStemPackById("murim-moonblade-stems").id).toBe("murim-moonblade-stems");
    expect(getFlowStemPackById(null)).toBe(FLOW_STEM_PACKS_4[0]);

    expect(getFlowStingerById("quest-clear-fanfare").id).toBe("quest-clear-fanfare");
    expect(getFlowStingerById(undefined)).toBe(FLOW_STINGERS_12[0]);

    expect(getFlowFocusRadioById("hanok-courtyard-gayageum").id).toBe("hanok-courtyard-gayageum");
    expect(getFlowFocusRadioById("")).toBe(FLOW_FOCUS_RADIO_8[0]);

    expect(getFlowVeoMusicVideoById("palace-dawn-mv").id).toBe("palace-dawn-mv");
    expect(getFlowVeoMusicVideoById("missing")).toBe(FLOW_VEO_MUSIC_VIDEOS_8[0]);
  });

  it("keeps zero Hangul in English labels and zero banned AI-hype Korean words across all packs", () => {
    const englishTexts: string[] = [
      ...FLOW_VOCAL_OST_12.flatMap((t) => [t.labelEn, t.roleEn, t.langTag]),
      ...FLOW_STEM_PACKS_4.flatMap((p) => [p.labelEn, p.genreEn]),
      ...FLOW_STEM_ROLES.map((r) => FLOW_STEM_ROLE_META[r].labelEn),
      ...FLOW_STINGERS_12.map((s) => s.labelEn),
      ...FLOW_FOCUS_RADIO_8.flatMap((r) => [r.labelEn, r.taskEn]),
      ...FLOW_VEO_MUSIC_VIDEOS_8.flatMap((v) => [v.labelEn, v.genreEn]),
    ];

    for (const enText of englishTexts) {
      expect(enText.trim().length).toBeGreaterThan(0);
      expect(enText).not.toMatch(HANGUL_RE);
    }

    const allTexts: string[] = [
      ...englishTexts,
      ...FLOW_VOCAL_OST_12.flatMap((t) => [t.labelKo, t.roleKo]),
      ...FLOW_STEM_PACKS_4.flatMap((p) => [p.labelKo, p.genreKo]),
      ...FLOW_STEM_ROLES.map((r) => FLOW_STEM_ROLE_META[r].labelKo),
      ...FLOW_STINGERS_12.map((s) => s.labelKo),
      ...FLOW_FOCUS_RADIO_8.flatMap((r) => [r.labelKo, r.taskKo]),
      ...FLOW_VEO_MUSIC_VIDEOS_8.flatMap((v) => [v.labelKo, v.genreKo]),
    ];

    for (const text of allTexts) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).not.toMatch(BANNED_HYPE_RE);
    }
  });
});
