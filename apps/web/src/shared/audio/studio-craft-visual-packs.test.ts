import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  NOTEBOOKLM_WAVE8_INFOGRAPHICS_2,
  NOTEBOOKLM_WAVE8_SLIDES_3,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "./studio-craft-visual-packs";

const PUBLIC_DIR = existsSync(resolve(process.cwd(), "apps/web/public"))
  ? resolve(process.cwd(), "apps/web/public")
  : resolve(process.cwd(), "public");

const HANGUL_RE = /[가-힣]/u;

function resolvePublic(urlPath: string): string {
  return resolve(PUBLIC_DIR, urlPath.replace(/^\/+/u, ""));
}

describe("studio-craft-visual-packs static catalog integrity", () => {
  it("exposes exact expected counts with unique IDs", () => {
    expect(GEMINI_ULTRA_STUDIO_CRAFT_8).toHaveLength(8);
    expect(new Set(GEMINI_ULTRA_STUDIO_CRAFT_8.map((item) => item.id)).size).toBe(8);
    expect(NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6).toHaveLength(6);
    expect(new Set(NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.map((item) => item.id)).size).toBe(6);
    expect(NOTEBOOKLM_WAVE8_INFOGRAPHICS_2).toHaveLength(2);
    expect(NOTEBOOKLM_WAVE8_SLIDES_3).toHaveLength(3);
    expect(STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6).toHaveLength(6);
  });

  it("verifies every referenced artwork, infographic, slide cover, audio MP3, and VTT caption exists on disk", () => {
    const artworkIds = new Set(GEMINI_ULTRA_STUDIO_CRAFT_8.map((item) => item.id));

    for (const item of [
      ...GEMINI_ULTRA_STUDIO_CRAFT_8,
      ...NOTEBOOKLM_WAVE8_INFOGRAPHICS_2,
      ...NOTEBOOKLM_WAVE8_SLIDES_3,
    ]) {
      const fullPath = resolvePublic(item.src);
      expect(existsSync(fullPath), `missing image: ${item.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(1000);
    }

    for (const guide of NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6) {
      for (const pathItem of [guide.cover, guide.src, guide.captionsSrc]) {
        const fullPath = resolvePublic(pathItem);
        expect(existsSync(fullPath), `missing guide file: ${pathItem}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(200);
      }
    }

    for (const preset of STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6) {
      expect(artworkIds.has(preset.artworkId)).toBe(true);
      const audioPath = resolvePublic(preset.audioSrc);
      expect(existsSync(audioPath), `missing audio: ${preset.audioSrc}`).toBe(true);
      expect(statSync(audioPath).size).toBeGreaterThan(1000);
      if (preset.captionsSrc) {
        const capPath = resolvePublic(preset.captionsSrc);
        expect(existsSync(capPath), `missing vtt: ${preset.captionsSrc}`).toBe(true);
      }
    }
  });

  it("contains zero Hangul characters in English copy fields", () => {
    for (const art of GEMINI_ULTRA_STUDIO_CRAFT_8) {
      expect(HANGUL_RE.test(`${art.titleEn} ${art.tagEn} ${art.captionEn}`)).toBe(false);
    }
    for (const guide of NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6) {
      expect(HANGUL_RE.test(`${guide.titleEn} ${guide.badgeEn}`)).toBe(false);
    }
    for (const info of NOTEBOOKLM_WAVE8_INFOGRAPHICS_2) {
      expect(HANGUL_RE.test(info.titleEn)).toBe(false);
    }
    for (const slide of NOTEBOOKLM_WAVE8_SLIDES_3) {
      expect(HANGUL_RE.test(`${slide.titleEn} ${slide.badgeEn}`)).toBe(false);
    }
    for (const preset of STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6) {
      expect(HANGUL_RE.test(`${preset.titleEn} ${preset.badgeEn} ${preset.audioLabelEn}`)).toBe(false);
    }
  });
});
