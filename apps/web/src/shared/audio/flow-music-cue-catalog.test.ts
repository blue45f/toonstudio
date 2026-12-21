import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  FLOW_MUSIC_16_CUES,
  FLOW_MUSIC_CUE_BASE_PATH,
  getFlowMusicCueById,
  listPromoFlowMusicCues,
} from "./flow-music-cue-catalog";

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

/**
 * shared -> domains 직접 import 경계(`webSharedToDomain: 0`)를 지키면서
 * `google-ultra-ecosystem-hub.ts`의 정본 `FLOW_MUSIC_16_MOODS` ID 순서를 직접 대조한다.
 */
function readCanonicalFlowMusicMoodIds(): string[] {
  const hubSource = readFileSync(
    new URL("../../domains/integrations/google-ultra-ecosystem-hub.ts", import.meta.url),
    "utf8",
  );
  const blockMatch = /export const FLOW_MUSIC_16_MOODS\b[\s\S]*?Object\.freeze\(\[([\s\S]*?)\]\)/u.exec(hubSource);
  if (!blockMatch?.[1]) {
    throw new Error("FLOW_MUSIC_16_MOODS block not found in google-ultra-ecosystem-hub.ts");
  }
  return Array.from(blockMatch[1].matchAll(/\{\s*id:\s*"([^"]+)"/gu), (match) => match[1]!);
}

describe("flow-music-cue-catalog", () => {
  it("contains exactly 16 unique cues matching FLOW_MUSIC_16_MOODS in order", () => {
    const canonicalMoodIds = readCanonicalFlowMusicMoodIds();
    const cueIds = FLOW_MUSIC_16_CUES.map((cue) => cue.id);

    expect(Object.isFrozen(FLOW_MUSIC_16_CUES)).toBe(true);
    expect(FLOW_MUSIC_16_CUES).toHaveLength(16);
    expect(new Set(cueIds).size).toBe(16);
    expect(canonicalMoodIds).toHaveLength(16);
    expect(cueIds).toEqual(canonicalMoodIds);
  });

  it("enforces /audio/flow-cues/<id>.mp3 paths, -14 LUFS target, and clean KO/EN fields with zero Hangul in EN", () => {
    expect(FLOW_MUSIC_CUE_BASE_PATH).toBe("/audio/flow-cues");

    for (const cue of FLOW_MUSIC_16_CUES) {
      expect(cue.src).toBe(`/audio/flow-cues/${cue.id}.mp3`);
      expect(cue.lufsTarget).toBe(-14);
      expect(cue.durationSec).toBeGreaterThan(0);
      expect(cue.bpm).toMatch(/^\d+-\d+$/u);

      expect(cue.labelKo.trim().length).toBeGreaterThan(0);
      expect(cue.labelEn.trim().length).toBeGreaterThan(0);
      expect(cue.genreKo.trim().length).toBeGreaterThan(0);
      expect(cue.genreEn.trim().length).toBeGreaterThan(0);
      expect(cue.instrumentsKo.trim().length).toBeGreaterThan(0);
      expect(cue.instrumentsEn.trim().length).toBeGreaterThan(0);
      expect(cue.moodEn.trim().length).toBeGreaterThan(0);

      expect(cue.labelEn).not.toMatch(HANGUL_RE);
      expect(cue.genreEn).not.toMatch(HANGUL_RE);
      expect(cue.instrumentsEn).not.toMatch(HANGUL_RE);
      expect(cue.moodEn).not.toMatch(HANGUL_RE);
    }
  });

  it("resolves cues cleanly with getFlowMusicCueById and falls back to the first cue on unknown inputs", () => {
    for (const cue of FLOW_MUSIC_16_CUES) {
      expect(getFlowMusicCueById(cue.id)).toBe(cue);
    }

    const fallback = FLOW_MUSIC_16_CUES[0]!;
    expect(getFlowMusicCueById(null)).toBe(fallback);
    expect(getFlowMusicCueById(undefined)).toBe(fallback);
    expect(getFlowMusicCueById("")).toBe(fallback);
    expect(getFlowMusicCueById("unknown-cue-id")).toBe(fallback);
  });

  it("filters promo-friendly cues cleanly via listPromoFlowMusicCues", () => {
    const promoCues = listPromoFlowMusicCues();
    const expected = FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly);

    expect(promoCues.length).toBeGreaterThan(0);
    expect(promoCues).toEqual(expected);
    for (const cue of promoCues) {
      expect(cue.promoFriendly).toBe(true);
    }
  });

  it("contains zero banned AI-hype Korean words across labels, genres, and instruments", () => {
    for (const cue of FLOW_MUSIC_16_CUES) {
      const fields = [
        cue.labelKo,
        cue.labelEn,
        cue.genreKo,
        cue.genreEn,
        cue.instrumentsKo,
        cue.instrumentsEn,
        cue.moodEn,
      ];
      for (const text of fields) {
        expect(text).not.toMatch(BANNED_HYPE_RE);
      }
    }
  });
});
