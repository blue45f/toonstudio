import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ATELIER_SCREENTONE_SWATCHES_8,
  FLOW_SOCIAL_HOOKS_10,
  GEMINI_ULTRA_COMMUNITY_4,
  GEMINI_ULTRA_PROCESS_STEPS_5,
  GEMINI_VEO_STUDIES_5,
  GOOGLE_ULTRA_MEDIA_PACK_TOTALS,
  NOTEBOOKLM_AUDIO_GUIDES_6,
  NOTEBOOKLM_COMICS_AND_SLIDES_7,
  NOTEBOOKLM_INFOGRAPHICS_6,
  NOTEBOOKLM_VIDEO_GUIDES_6,
} from "./google-ultra-media-packs";

const PUBLIC_ROOT = new URL("../../../public", import.meta.url);

function assertPublicAsset(publicSrc: string) {
  expect(publicSrc.startsWith("/")).toBe(true);
  const fullPath = fileURLToPath(new URL(`../../../public${publicSrc}`, import.meta.url));
  expect(existsSync(fullPath), `Missing public asset: ${publicSrc} (${fullPath})`).toBe(true);
  expect(statSync(fullPath).size, `Empty public asset: ${publicSrc}`).toBeGreaterThan(1024);
}

describe("google-ultra-media-packs 정본 카탈로그 및 실물 파일 계약", () => {
  it("4대 팩 개수 합계와 고유 ID·경로 계약을 만족한다", () => {
    expect(PUBLIC_ROOT).toBeTruthy();
    expect(GOOGLE_ULTRA_MEDIA_PACK_TOTALS).toEqual({
      socialHooks: 10,
      veoStudies: 5,
      audioGuides: 6,
      videoGuides: 6,
      processSteps: 5,
      communityShowcases: 4,
      infographics: 6,
      comicsAndSlides: 7,
      screentoneSwatches: 8,
    });
    expect(new Set(FLOW_SOCIAL_HOOKS_10.map((i) => i.id)).size).toBe(10);
    expect(new Set(GEMINI_VEO_STUDIES_5.map((i) => i.id)).size).toBe(5);
    expect(new Set(NOTEBOOKLM_AUDIO_GUIDES_6.map((i) => i.id)).size).toBe(6);
    expect(new Set(NOTEBOOKLM_VIDEO_GUIDES_6.map((i) => i.id)).size).toBe(6);
    expect(new Set(GEMINI_ULTRA_PROCESS_STEPS_5.map((i) => i.id)).size).toBe(5);
    expect(new Set(GEMINI_ULTRA_COMMUNITY_4.map((i) => i.id)).size).toBe(4);
    expect(new Set(NOTEBOOKLM_INFOGRAPHICS_6.map((i) => i.id)).size).toBe(6);
    expect(new Set(NOTEBOOKLM_COMICS_AND_SLIDES_7.map((i) => i.id)).size).toBe(7);
    expect(new Set(ATELIER_SCREENTONE_SWATCHES_8.map((i) => i.id)).size).toBe(8);
  });

  it("모든 9:16 훅 MP4·포스터, 16:9 스터디 MP4·포스터, 오디오 가이드 MP3·VTT·커버, 영상 가이드 MP4·포스터, 공정 WebP, 스크린톤 WebP가 디스크에 존재한다", () => {
    for (const hook of FLOW_SOCIAL_HOOKS_10) {
      assertPublicAsset(hook.src);
      assertPublicAsset(hook.poster);
    }
    for (const study of GEMINI_VEO_STUDIES_5) {
      assertPublicAsset(study.src);
      assertPublicAsset(study.poster);
    }
    for (const guide of NOTEBOOKLM_AUDIO_GUIDES_6) {
      assertPublicAsset(guide.src);
      assertPublicAsset(guide.cover);
      const vttPath = fileURLToPath(new URL(`../../../public${guide.captionsSrc}`, import.meta.url));
      expect(existsSync(vttPath), `Missing captions VTT: ${guide.captionsSrc}`).toBe(true);
    }
    for (const vg of NOTEBOOKLM_VIDEO_GUIDES_6) {
      assertPublicAsset(vg.videoSrc);
      assertPublicAsset(vg.posterSrc);
    }
    for (const ps of GEMINI_ULTRA_PROCESS_STEPS_5) {
      assertPublicAsset(ps.src);
    }
    for (const cs of GEMINI_ULTRA_COMMUNITY_4) {
      assertPublicAsset(cs.src);
    }
    for (const info of NOTEBOOKLM_INFOGRAPHICS_6) {
      assertPublicAsset(info.src);
    }
    for (const sheet of NOTEBOOKLM_COMICS_AND_SLIDES_7) {
      assertPublicAsset(sheet.src);
    }
    for (const swatch of ATELIER_SCREENTONE_SWATCHES_8) {
      assertPublicAsset(swatch.src);
    }
  });

  it("영문 라벨에 한글 문자가 섞이지 않는다", () => {
    const hasHangul = (s: string) => /[\uAC00-\uD7A3]/u.test(s);
    for (const hook of FLOW_SOCIAL_HOOKS_10) {
      expect(hasHangul(hook.titleEn)).toBe(false);
      expect(hasHangul(hook.genreEn)).toBe(false);
    }
    for (const study of GEMINI_VEO_STUDIES_5) {
      expect(hasHangul(study.titleEn)).toBe(false);
      expect(hasHangul(study.noteEn)).toBe(false);
    }
    for (const guide of NOTEBOOKLM_AUDIO_GUIDES_6) {
      expect(hasHangul(guide.titleEn)).toBe(false);
      expect(hasHangul(guide.badgeEn)).toBe(false);
      expect(hasHangul(guide.summaryEn)).toBe(false);
      for (const hl of guide.highlightsEn) expect(hasHangul(hl)).toBe(false);
    }
    for (const cs of GEMINI_ULTRA_COMMUNITY_4) {
      expect(hasHangul(cs.titleEn)).toBe(false);
    }
    for (const info of NOTEBOOKLM_INFOGRAPHICS_6) {
      expect(hasHangul(info.titleEn)).toBe(false);
      expect(hasHangul(info.badgeEn)).toBe(false);
    }
    for (const sheet of NOTEBOOKLM_COMICS_AND_SLIDES_7) {
      expect(hasHangul(sheet.titleEn)).toBe(false);
      expect(hasHangul(sheet.badgeEn)).toBe(false);
    }
    for (const swatch of ATELIER_SCREENTONE_SWATCHES_8) {
      expect(hasHangul(swatch.titleEn)).toBe(false);
      expect(hasHangul(swatch.categoryEn)).toBe(false);
      expect(hasHangul(swatch.usageEn)).toBe(false);
    }
  });
});
