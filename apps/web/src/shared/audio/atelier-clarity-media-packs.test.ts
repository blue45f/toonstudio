import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ATELIER_CLARITY_PAGE_HEROES_24,
  FLOW_CLARITY_BGM_7,
  FLOW_SIMPLICITY_VIDEO_CLIPS_10,
  GEMINI_CLARITY_QUICK_CARDS_8,
  NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4,
  NOTEBOOKLM_CLARITY_INFOGRAPHICS_2,
  NOTEBOOKLM_CLARITY_SLIDES_4,
  NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4,
  resolveAtelierClarityHeroLocale,
  type AtelierClarityHeroKey,
} from "./atelier-clarity-media-packs";

const PUBLIC_ROOT = path.resolve(process.cwd(), "apps/web/public");
const HANGUL_RE = /[\u3131-\u318E\uAC00-\uD7A3]/u;
const BANNED_SLOP_RE =
  /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한 워크플로우|가능하게 합니다|경험을 제공합니다|완벽/u;

function assertPublicAssetExists(publicUrl: string) {
  expect(publicUrl.startsWith("/")).toBe(true);
  const abs = path.join(PUBLIC_ROOT, publicUrl.slice(1));
  expect(fs.existsSync(abs), `Missing public asset: ${publicUrl}`).toBe(true);
  expect(fs.statSync(abs).size, `Empty public asset: ${publicUrl}`).toBeGreaterThan(0);
}

describe("atelier-clarity-media-packs", () => {
  it("backs all 24 clarity page heroes with unique non-empty WebPs and clean bilingual copy", () => {
    const entries = Object.entries(ATELIER_CLARITY_PAGE_HEROES_24);
    expect(entries).toHaveLength(24);
    const srcs = new Set<string>();

    for (const [key, hero] of entries) {
      expect(hero.key).toBe(key);
      assertPublicAssetExists(hero.src);
      expect(hero.jewelIconSrc).toMatch(/^\/brand\/toonstudio-premium-icons\/[a-z0-9-]+\.webp$/u);
      assertPublicAssetExists(hero.jewelIconSrc);
      srcs.add(hero.src);

      const ko = resolveAtelierClarityHeroLocale(key as AtelierClarityHeroKey, "ko");
      const en = resolveAtelierClarityHeroLocale(key as AtelierClarityHeroKey, "en");
      expect(ko.jewelIconSrc).toBe(hero.jewelIconSrc);
      expect(en.jewelIconSrc).toBe(hero.jewelIconSrc);
      expect(ko.chips).toHaveLength(3);
      expect(en.chips).toHaveLength(3);

      for (const text of [ko.imageAlt, ko.eyebrow, ko.title, ko.subtitle, ko.disclosureLabel, ...ko.chips.flatMap((c) => [c.label, c.value])]) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(BANNED_SLOP_RE.test(text), `AI slop in ko hero ${key}: ${text}`).toBe(false);
      }
      for (const text of [en.imageAlt, en.eyebrow, en.title, en.subtitle, en.disclosureLabel, ...en.chips.flatMap((c) => [c.label, c.value])]) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(HANGUL_RE.test(text), `Hangul leaked in en hero ${key}: ${text}`).toBe(false);
      }
    }
    expect(srcs.size).toBe(24);
  });

  it("backs all Flow clips, Flow Music BGM, NotebookLM ULTRA packs, and Gemini quick cards on disk", () => {
    expect(FLOW_SIMPLICITY_VIDEO_CLIPS_10).toHaveLength(10);
    expect(FLOW_CLARITY_BGM_7).toHaveLength(7);
    expect(NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4).toHaveLength(4);
    expect(NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4).toHaveLength(4);
    expect(NOTEBOOKLM_CLARITY_INFOGRAPHICS_2).toHaveLength(2);
    expect(NOTEBOOKLM_CLARITY_SLIDES_4).toHaveLength(4);
    expect(GEMINI_CLARITY_QUICK_CARDS_8).toHaveLength(8);

    const allIds = new Set<string>();
    const checkCopy = (id: string, koFields: string[], enFields: string[]) => {
      expect(allIds.has(id), `Duplicate ID: ${id}`).toBe(false);
      allIds.add(id);
      for (const s of koFields) expect(BANNED_SLOP_RE.test(s), `AI slop in ${id}: ${s}`).toBe(false);
      for (const s of enFields) expect(HANGUL_RE.test(s), `Hangul in en ${id}: ${s}`).toBe(false);
    };

    for (const clip of FLOW_SIMPLICITY_VIDEO_CLIPS_10) {
      assertPublicAssetExists(clip.videoSrc);
      assertPublicAssetExists(clip.posterSrc);
      checkCopy(clip.id, [clip.titleKo, clip.badgeKo], [clip.titleEn, clip.badgeEn]);
    }
    for (const track of FLOW_CLARITY_BGM_7) {
      assertPublicAssetExists(track.src);
      checkCopy(track.id, [track.titleKo, track.moodKo], [track.titleEn, track.moodEn]);
    }
    for (const vid of NOTEBOOKLM_CLARITY_VIDEO_OVERVIEWS_4) {
      assertPublicAssetExists(vid.videoSrc);
      assertPublicAssetExists(vid.posterSrc);
      checkCopy(vid.id, [vid.titleKo, vid.badgeKo], [vid.titleEn, vid.badgeEn]);
    }
    for (const guide of NOTEBOOKLM_CLARITY_AUDIO_GUIDES_4) {
      assertPublicAssetExists(guide.cover);
      assertPublicAssetExists(guide.src);
      assertPublicAssetExists(guide.captionsSrc);
      checkCopy(guide.id, [guide.titleKo, guide.badgeKo], [guide.titleEn, guide.badgeEn]);
    }
    for (const inf of NOTEBOOKLM_CLARITY_INFOGRAPHICS_2) {
      assertPublicAssetExists(inf.src);
      checkCopy(inf.id, [inf.titleKo], [inf.titleEn]);
    }
    for (const slide of NOTEBOOKLM_CLARITY_SLIDES_4) {
      assertPublicAssetExists(slide.src);
      checkCopy(slide.id, [slide.titleKo, slide.badgeKo], [slide.titleEn, slide.badgeEn]);
    }
    for (const card of GEMINI_CLARITY_QUICK_CARDS_8) {
      assertPublicAssetExists(card.src);
      checkCopy(card.id, [card.titleKo, card.tagKo], [card.titleEn, card.tagEn]);
    }
    expect(allIds.size).toBe(39);
  });
});
