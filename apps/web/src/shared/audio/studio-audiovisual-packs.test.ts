import { existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  GEMINI_ULTRA_AUDIOVISUAL_8,
  NOTEBOOKLM_COMIC_CRDT_COLLAB,
  NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  findStudioAudiovisualArtwork,
} from "./studio-audiovisual-packs";

function assertPublicAsset(publicSrc: string) {
  expect(publicSrc.startsWith("/")).toBe(true);
  const fullPath = fileURLToPath(new URL(`../../../public${publicSrc}`, import.meta.url));
  expect(existsSync(fullPath), `Missing public asset: ${publicSrc} (${fullPath})`).toBe(true);
  expect(statSync(fullPath).size, `Empty public asset: ${publicSrc}`).toBeGreaterThan(1024);
}

describe("studio-audiovisual-packs 정본 카탈로그 및 실물 파일 계약", () => {
  it("8종 연출 원화, 6종 프리셋, 3종 스튜디오 시청각 인포그래픽과 CRDT 만화 표지가 고유 ID로 존재한다", () => {
    expect(GEMINI_ULTRA_AUDIOVISUAL_8).toHaveLength(8);
    expect(STUDIO_AUDIOVISUAL_PRESETS_6).toHaveLength(6);
    expect(NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3).toHaveLength(3);
    expect(new Set(GEMINI_ULTRA_AUDIOVISUAL_8.map((a) => a.id)).size).toBe(8);
    expect(new Set(STUDIO_AUDIOVISUAL_PRESETS_6.map((p) => p.id)).size).toBe(6);
    expect(new Set(NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3.map((i) => i.id)).size).toBe(3);

    for (const art of GEMINI_ULTRA_AUDIOVISUAL_8) {
      assertPublicAsset(art.src);
      expect(findStudioAudiovisualArtwork(art.id).id).toBe(art.id);
    }
    for (const preset of STUDIO_AUDIOVISUAL_PRESETS_6) {
      assertPublicAsset(preset.audioSrc);
      if (preset.videoSrc) assertPublicAsset(preset.videoSrc);
      if (preset.videoPoster) assertPublicAsset(preset.videoPoster);
    }
    for (const info of NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3) {
      assertPublicAsset(info.src);
    }
    assertPublicAsset(NOTEBOOKLM_COMIC_CRDT_COLLAB.src);
  });

  it("모든 영문 라벨과 설명에 한글이 섞이지 않는다", () => {
    const hasHangul = (s: string) => /[\uAC00-\uD7A3]/u.test(s);
    for (const art of GEMINI_ULTRA_AUDIOVISUAL_8) {
      expect(hasHangul(art.titleEn)).toBe(false);
      expect(hasHangul(art.tagEn)).toBe(false);
      expect(hasHangul(art.captionEn)).toBe(false);
    }
    for (const preset of STUDIO_AUDIOVISUAL_PRESETS_6) {
      expect(hasHangul(preset.titleEn)).toBe(false);
      expect(hasHangul(preset.badgeEn)).toBe(false);
      expect(hasHangul(preset.audioLabelEn)).toBe(false);
    }
    for (const info of NOTEBOOKLM_STUDIO_AV_INFOGRAPHICS_3) {
      expect(hasHangul(info.titleEn)).toBe(false);
      expect(hasHangul(info.badgeEn)).toBe(false);
    }
    expect(hasHangul(NOTEBOOKLM_COMIC_CRDT_COLLAB.titleEn)).toBe(false);
    expect(hasHangul(NOTEBOOKLM_COMIC_CRDT_COLLAB.badgeEn)).toBe(false);
  });
});
