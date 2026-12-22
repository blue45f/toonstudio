import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  ATELIER_ECOSYSTEM_SHOWCASE_8,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2,
  NOTEBOOKLM_ECOSYSTEM_SLIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "./atelier-ecosystem-media-packs";

const PUBLIC_DIR = existsSync(resolve(process.cwd(), "apps/web/public"))
  ? resolve(process.cwd(), "apps/web/public")
  : resolve(process.cwd(), "public");

const HANGUL_RE = /[가-힣]/u;
const BANNED_SLOP_RE = /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한 워크플로우|가능하게 합니다|경험을 제공합니다|완벽/u;

function resolvePublic(urlPath: string): string {
  return resolve(PUBLIC_DIR, urlPath.replace(/^\/+/u, ""));
}

describe("atelier-ecosystem-media-packs static catalog integrity", () => {
  it("exposes exact expected counts and unique URLs across all ecosystem media families", () => {
    const heroes = Object.values(ATELIER_ECOSYSTEM_PAGE_HEROES_24);
    expect(heroes).toHaveLength(24);
    expect(new Set(heroes.map((h) => h.route)).size).toBe(24);
    expect(new Set(heroes.map((h) => h.src)).size).toBe(24);

    expect(ATELIER_ECOSYSTEM_SHOWCASE_8).toHaveLength(8);
    expect(new Set(ATELIER_ECOSYSTEM_SHOWCASE_8.map((c) => c.src)).size).toBe(8);
    expect(NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5).toHaveLength(5);
    expect(NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4).toHaveLength(4);
    expect(NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2).toHaveLength(2);
    expect(NOTEBOOKLM_ECOSYSTEM_SLIDES_4).toHaveLength(4);
  });

  it("verifies every referenced hero, showcase, video, poster, audio, infographic, and slide exists on disk", () => {
    for (const hero of Object.values(ATELIER_ECOSYSTEM_PAGE_HEROES_24)) {
      const fullPath = resolvePublic(hero.src);
      expect(existsSync(fullPath), `missing hero: ${hero.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const img of [
      ...ATELIER_ECOSYSTEM_SHOWCASE_8,
      ...NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2,
      ...NOTEBOOKLM_ECOSYSTEM_SLIDES_4,
    ]) {
      const fullPath = resolvePublic(img.src);
      expect(existsSync(fullPath), `missing image: ${img.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const vid of NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5) {
      for (const p of [vid.videoSrc, vid.posterSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing video asset: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(2000);
      }
    }

    for (const guide of NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4) {
      for (const p of [guide.cover, guide.src, guide.captionsSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing guide file: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(200);
      }
    }
  });

  it("contains zero Hangul in English fields and zero banned AI-slop terms", () => {
    for (const hero of Object.values(ATELIER_ECOSYSTEM_PAGE_HEROES_24)) {
      const chipEn = hero.chips.map((c) => `${c.labelEn} ${c.valueEn}`).join(" ");
      const chipKo = hero.chips.map((c) => `${c.labelKo} ${c.valueKo}`).join(" ");
      expect(HANGUL_RE.test(`${hero.altEn} ${hero.eyebrowEn} ${hero.titleEn} ${hero.subtitleEn} ${chipEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${hero.altKo} ${hero.eyebrowKo} ${hero.titleKo} ${hero.subtitleKo} ${chipKo}`)).toBe(false);
    }
    for (const card of ATELIER_ECOSYSTEM_SHOWCASE_8) {
      expect(HANGUL_RE.test(`${card.titleEn} ${card.tagEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${card.titleKo} ${card.tagKo}`)).toBe(false);
    }
    for (const vid of NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5) {
      expect(HANGUL_RE.test(`${vid.titleEn} ${vid.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${vid.titleKo} ${vid.badgeKo}`)).toBe(false);
    }
    for (const guide of NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4) {
      expect(HANGUL_RE.test(`${guide.titleEn} ${guide.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${guide.titleKo} ${guide.badgeKo}`)).toBe(false);
    }
    for (const info of NOTEBOOKLM_ECOSYSTEM_INFOGRAPHICS_2) {
      expect(HANGUL_RE.test(info.titleEn)).toBe(false);
      expect(BANNED_SLOP_RE.test(info.titleKo)).toBe(false);
    }
    for (const slide of NOTEBOOKLM_ECOSYSTEM_SLIDES_4) {
      expect(HANGUL_RE.test(`${slide.titleEn} ${slide.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${slide.titleKo} ${slide.badgeKo}`)).toBe(false);
    }
  });
});
