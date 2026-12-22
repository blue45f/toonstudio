import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ATELIER_DOMAIN_PAGE_HEROES_24,
  FLOW_ATELIER_BGM_6,
  FLOW_ATELIER_VIDEO_CLIPS_10,
  GEMINI_ULTRA_ATELIER_SHOWCASE_8,
  NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3,
  NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3,
  NOTEBOOKLM_DOMAIN_SLIDES_3,
  NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3,
} from "./atelier-saturation-media-packs";

const PUBLIC_DIR = existsSync(resolve(process.cwd(), "apps/web/public"))
  ? resolve(process.cwd(), "apps/web/public")
  : resolve(process.cwd(), "public");

const HANGUL_RE = /[가-힣]/u;

function resolvePublic(urlPath: string): string {
  return resolve(PUBLIC_DIR, urlPath.replace(/^\/+/u, ""));
}

describe("atelier-saturation-media-packs static catalog integrity", () => {
  it("exposes exact expected counts and unique IDs across all media families", () => {
    const heroes = Object.values(ATELIER_DOMAIN_PAGE_HEROES_24);
    expect(heroes).toHaveLength(24);
    expect(new Set(heroes.map((h) => h.route)).size).toBe(24);
    expect(new Set(heroes.map((h) => h.src)).size).toBe(24);

    expect(GEMINI_ULTRA_ATELIER_SHOWCASE_8).toHaveLength(8);
    expect(FLOW_ATELIER_BGM_6).toHaveLength(6);
    expect(NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3).toHaveLength(3);
    expect(FLOW_ATELIER_VIDEO_CLIPS_10).toHaveLength(10);
    expect(NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3).toHaveLength(3);
    expect(NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3).toHaveLength(3);
    expect(NOTEBOOKLM_DOMAIN_SLIDES_3).toHaveLength(3);
  });

  it("verifies every referenced hero, showcase, video, poster, audio, infographic, and slide exists on disk", () => {
    for (const hero of Object.values(ATELIER_DOMAIN_PAGE_HEROES_24)) {
      const fullPath = resolvePublic(hero.src);
      expect(existsSync(fullPath), `missing hero: ${hero.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const img of [
      ...GEMINI_ULTRA_ATELIER_SHOWCASE_8,
      ...NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3,
      ...NOTEBOOKLM_DOMAIN_SLIDES_3,
    ]) {
      const fullPath = resolvePublic(img.src);
      expect(existsSync(fullPath), `missing image: ${img.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const bgm of FLOW_ATELIER_BGM_6) {
      const fullPath = resolvePublic(bgm.src);
      expect(existsSync(fullPath), `missing bgm: ${bgm.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(100_000);
    }

    for (const vid of [...NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3, ...FLOW_ATELIER_VIDEO_CLIPS_10]) {
      for (const p of [vid.videoSrc, vid.posterSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing video asset: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(2000);
      }
    }

    for (const guide of NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3) {
      for (const p of [guide.cover, guide.src, guide.captionsSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing guide file: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(200);
      }
    }
  });

  it("contains zero Hangul characters in English copy fields", () => {
    for (const hero of Object.values(ATELIER_DOMAIN_PAGE_HEROES_24)) {
      const chipEn = hero.chips.map((c) => `${c.labelEn} ${c.valueEn}`).join(" ");
      expect(HANGUL_RE.test(`${hero.altEn} ${hero.eyebrowEn} ${hero.titleEn} ${hero.subtitleEn} ${chipEn}`)).toBe(false);
    }
    for (const card of GEMINI_ULTRA_ATELIER_SHOWCASE_8) {
      expect(HANGUL_RE.test(`${card.titleEn} ${card.tagEn}`)).toBe(false);
    }
    for (const bgm of FLOW_ATELIER_BGM_6) {
      expect(HANGUL_RE.test(`${bgm.titleEn} ${bgm.moodEn}`)).toBe(false);
    }
    for (const vid of [...NOTEBOOKLM_STUDIO_VIDEO_OVERVIEWS_3, ...FLOW_ATELIER_VIDEO_CLIPS_10]) {
      expect(HANGUL_RE.test(`${vid.titleEn} ${vid.badgeEn}`)).toBe(false);
    }
    for (const guide of NOTEBOOKLM_DOMAIN_AUDIO_GUIDES_3) {
      expect(HANGUL_RE.test(`${guide.titleEn} ${guide.badgeEn}`)).toBe(false);
    }
    for (const info of NOTEBOOKLM_DOMAIN_INFOGRAPHICS_3) {
      expect(HANGUL_RE.test(info.titleEn)).toBe(false);
    }
    for (const slide of NOTEBOOKLM_DOMAIN_SLIDES_3) {
      expect(HANGUL_RE.test(`${slide.titleEn} ${slide.badgeEn}`)).toBe(false);
    }
  });
});
