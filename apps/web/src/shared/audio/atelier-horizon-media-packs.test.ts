import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ATELIER_HORIZON_PAGE_HEROES_24,
  ATELIER_HORIZON_SHOWCASE_8,
  FLOW_ATELIER_STORYCARDS_11,
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
  NOTEBOOKLM_HORIZON_INFOGRAPHICS_3,
  NOTEBOOKLM_HORIZON_SLIDES_4,
  NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4,
  resolveAtelierHorizonHeroLocale,
} from "./atelier-horizon-media-packs";

const PUBLIC_DIR = existsSync(resolve(process.cwd(), "apps/web/public"))
  ? resolve(process.cwd(), "apps/web/public")
  : resolve(process.cwd(), "public");

const HANGUL_RE = /[가-힣]/u;
const BANNED_SLOP_RE = /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한 워크플로우|가능하게 합니다|경험을 제공합니다|완벽/u;

function resolvePublic(urlPath: string): string {
  return resolve(PUBLIC_DIR, urlPath.replace(/^\/+/u, ""));
}

describe("atelier-horizon-media-packs static catalog integrity", () => {
  it("exposes exact expected counts and unique URLs across all horizon media families", () => {
    const heroes = Object.values(ATELIER_HORIZON_PAGE_HEROES_24);
    expect(heroes).toHaveLength(24);
    expect(new Set(heroes.map((h) => h.route)).size).toBe(24);
    expect(new Set(heroes.map((h) => h.src)).size).toBe(24);

    expect(FLOW_ATELIER_STORYCARDS_11).toHaveLength(11);
    expect(new Set(FLOW_ATELIER_STORYCARDS_11.map((c) => c.src)).size).toBe(11);
    expect(ATELIER_HORIZON_SHOWCASE_8).toHaveLength(8);
    expect(new Set(ATELIER_HORIZON_SHOWCASE_8.map((c) => c.src)).size).toBe(8);
    expect(NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4).toHaveLength(4);
    expect(NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4).toHaveLength(4);
    expect(NOTEBOOKLM_HORIZON_INFOGRAPHICS_3).toHaveLength(3);
    expect(NOTEBOOKLM_HORIZON_SLIDES_4).toHaveLength(4);
  });

  it("verifies every referenced hero, storycard, showcase, video, poster, audio, infographic, and slide exists on disk", () => {
    for (const hero of Object.values(ATELIER_HORIZON_PAGE_HEROES_24)) {
      const fullPath = resolvePublic(hero.src);
      expect(existsSync(fullPath), `missing hero: ${hero.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const img of [
      ...FLOW_ATELIER_STORYCARDS_11,
      ...ATELIER_HORIZON_SHOWCASE_8,
      ...NOTEBOOKLM_HORIZON_INFOGRAPHICS_3,
      ...NOTEBOOKLM_HORIZON_SLIDES_4,
    ]) {
      const fullPath = resolvePublic(img.src);
      expect(existsSync(fullPath), `missing image: ${img.src}`).toBe(true);
      expect(statSync(fullPath).size).toBeGreaterThan(2000);
    }

    for (const vid of NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4) {
      for (const p of [vid.videoSrc, vid.posterSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing video asset: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(2000);
      }
    }

    for (const guide of NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4) {
      for (const p of [guide.cover, guide.src, guide.captionsSrc]) {
        const fullPath = resolvePublic(p);
        expect(existsSync(fullPath), `missing guide file: ${p}`).toBe(true);
        expect(statSync(fullPath).size).toBeGreaterThan(200);
      }
    }
  });

  it("contains zero Hangul in English fields, zero banned AI-slop terms, and protects SettingsPage heading contract", () => {
    expect(ATELIER_HORIZON_PAGE_HEROES_24["account-settings"].titleKo).not.toMatch(/데이터|소리/u);

    for (const hero of Object.values(ATELIER_HORIZON_PAGE_HEROES_24)) {
      const chipEn = hero.chips.map((c) => `${c.labelEn} ${c.valueEn}`).join(" ");
      const chipKo = hero.chips.map((c) => `${c.labelKo} ${c.valueKo}`).join(" ");
      expect(HANGUL_RE.test(`${hero.altEn} ${hero.eyebrowEn} ${hero.titleEn} ${hero.subtitleEn} ${hero.disclosureLabelEn} ${chipEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${hero.altKo} ${hero.eyebrowKo} ${hero.titleKo} ${hero.subtitleKo} ${hero.disclosureLabelKo} ${chipKo}`)).toBe(false);
    }

    const branchingEn = resolveAtelierHorizonHeroLocale("branching-cuttoon", "en");
    const branchingJa = resolveAtelierHorizonHeroLocale("branching-cuttoon", "ja");
    for (const copy of [branchingEn, branchingJa]) {
      const all = `${copy.imageAlt} ${copy.eyebrow} ${copy.title} ${copy.subtitle} ${copy.disclosureLabel} ${copy.chips.map((c) => `${c.label} ${c.value}`).join(" ")}`;
      expect(HANGUL_RE.test(all)).toBe(false);
    }

    for (const card of [...FLOW_ATELIER_STORYCARDS_11, ...ATELIER_HORIZON_SHOWCASE_8]) {
      expect(HANGUL_RE.test(`${card.titleEn} ${card.tagEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${card.titleKo} ${card.tagKo}`)).toBe(false);
    }
    for (const vid of NOTEBOOKLM_HORIZON_VIDEO_OVERVIEWS_4) {
      expect(HANGUL_RE.test(`${vid.titleEn} ${vid.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${vid.titleKo} ${vid.badgeKo}`)).toBe(false);
    }
    for (const guide of NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4) {
      expect(HANGUL_RE.test(`${guide.titleEn} ${guide.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${guide.titleKo} ${guide.badgeKo}`)).toBe(false);
    }
    for (const info of NOTEBOOKLM_HORIZON_INFOGRAPHICS_3) {
      expect(HANGUL_RE.test(info.titleEn)).toBe(false);
      expect(BANNED_SLOP_RE.test(info.titleKo)).toBe(false);
    }
    for (const slide of NOTEBOOKLM_HORIZON_SLIDES_4) {
      expect(HANGUL_RE.test(`${slide.titleEn} ${slide.badgeEn}`)).toBe(false);
      expect(BANNED_SLOP_RE.test(`${slide.titleKo} ${slide.badgeKo}`)).toBe(false);
    }
  });
});
