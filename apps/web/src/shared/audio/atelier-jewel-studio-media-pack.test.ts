import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  ATELIER_JEWEL_ICONS_12,
  ATELIER_JEWEL_ICONS_24,
  ATELIER_JEWEL_PAGE_HEROES_12,
  ATELIER_JEWEL_PAGE_HEROES_24,
  FLOW_JEWEL_STUDIO_REELS_10,
  FLOW_JEWEL_STUDIO_REELS_11,
  FLOW_MUSIC_JEWEL_BGM_7,
  NOTEBOOKLM_JEWEL_GUIDES_2,
  NOTEBOOKLM_JEWEL_GUIDES_4,
  NOTEBOOKLM_JEWEL_VIDEOS_2,
  NOTEBOOKLM_JEWEL_VIDEOS_4,
} from "./atelier-jewel-studio-media-pack";

const PUBLIC_ROOT = path.resolve(__dirname, "../../../public");

function resolvePublic(src: string): string {
  return path.join(PUBLIC_ROOT, src.replace(/^\//, ""));
}

describe("atelier-jewel-studio-media-pack contract", () => {
  it("exposes 24 jewel icons, 24 heroes, 11 Flow reels, 7 Flow Music BGM, and 4 NotebookLM suites", () => {
    expect(ATELIER_JEWEL_ICONS_12).toHaveLength(12);
    expect(ATELIER_JEWEL_ICONS_24).toHaveLength(24);
    expect(ATELIER_JEWEL_PAGE_HEROES_12).toHaveLength(12);
    expect(ATELIER_JEWEL_PAGE_HEROES_24).toHaveLength(24);
    expect(FLOW_JEWEL_STUDIO_REELS_10).toHaveLength(10);
    expect(FLOW_JEWEL_STUDIO_REELS_11).toHaveLength(11);
    expect(FLOW_MUSIC_JEWEL_BGM_7).toHaveLength(7);
    expect(NOTEBOOKLM_JEWEL_GUIDES_2).toHaveLength(2);
    expect(NOTEBOOKLM_JEWEL_GUIDES_4).toHaveLength(4);
    expect(NOTEBOOKLM_JEWEL_VIDEOS_2).toHaveLength(2);
    expect(NOTEBOOKLM_JEWEL_VIDEOS_4).toHaveLength(4);
  });

  it("maps every catalog asset to an existing non-empty public file within size budgets", () => {
    for (const icon of ATELIER_JEWEL_ICONS_24) {
      const size = fs.statSync(resolvePublic(icon.src)).size;
      expect(size).toBeGreaterThan(4_000);
      expect(size).toBeLessThan(80 * 1024);
    }
    for (const hero of ATELIER_JEWEL_PAGE_HEROES_24) {
      const size = fs.statSync(resolvePublic(hero.src)).size;
      expect(size).toBeGreaterThan(10_000);
      expect(size).toBeLessThan(150 * 1024);
    }
    for (const reel of FLOW_JEWEL_STUDIO_REELS_11) {
      expect(fs.statSync(resolvePublic(reel.videoSrc)).size).toBeGreaterThan(50_000);
      expect(fs.statSync(resolvePublic(reel.posterSrc)).size).toBeLessThan(150 * 1024);
    }
    for (const bgm of FLOW_MUSIC_JEWEL_BGM_7) {
      expect(fs.statSync(resolvePublic(bgm.src)).size).toBeGreaterThan(200_000);
    }
    for (const guide of NOTEBOOKLM_JEWEL_GUIDES_4) {
      expect(fs.statSync(resolvePublic(guide.src)).size).toBeGreaterThan(200_000);
      expect(fs.readFileSync(resolvePublic(guide.captionsSrc), "utf8")).toContain("WEBVTT");
    }
    for (const video of NOTEBOOKLM_JEWEL_VIDEOS_4) {
      expect(fs.statSync(resolvePublic(video.videoSrc)).size).toBeGreaterThan(200_000);
      expect(fs.statSync(resolvePublic(video.posterSrc)).size).toBeLessThan(150 * 1024);
      expect(video.captionsSrc).toBeTruthy();
      expect(fs.readFileSync(resolvePublic(video.captionsSrc!), "utf8")).toContain("WEBVTT");
    }
  });

  it("assigns every single jewel asset to at least one hero entry (zero orphans)", () => {
    const usedIcons = new Set(ATELIER_JEWEL_PAGE_HEROES_24.map((h) => h.iconId));
    expect(usedIcons.size).toBe(24);
    const usedReels = new Set(ATELIER_JEWEL_PAGE_HEROES_24.map((h) => h.reelId).filter(Boolean));
    expect(usedReels.size).toBe(11);
    const usedBgm = new Set(ATELIER_JEWEL_PAGE_HEROES_24.map((h) => h.bgmId).filter(Boolean));
    expect(usedBgm.size).toBe(7);
    const usedGuides = new Set(ATELIER_JEWEL_PAGE_HEROES_24.map((h) => h.guideId).filter(Boolean));
    expect(usedGuides.size).toBe(4);
    const usedVideos = new Set(ATELIER_JEWEL_PAGE_HEROES_24.map((h) => h.videoId).filter(Boolean));
    expect(usedVideos.size).toBe(4);
  });
});
