import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  GOOGLE_VIDS_LYRIA_TRACKS,
  GOOGLE_VIDS_URL,
  GOOGLE_VIDS_WALKTHROUGH_CLIPS,
} from "./google-vids-atelier-pack";

const PUBLIC_ROOT = path.resolve(__dirname, "../../../public");
const HANGUL_RE = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/u;

const MAX_MP4_BYTES = 921_600;
const MAX_WEBP_BYTES = 87_040;
const MAX_MP3_BYTES = 460_800;

function resolvePublic(publicSrc: string): string {
  expect(publicSrc.startsWith("/"), `Expected leading slash: ${publicSrc}`).toBe(true);
  return path.join(PUBLIC_ROOT, publicSrc.slice(1));
}

function sha256Of(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

describe("google-vids-atelier-pack 정본 카탈로그 및 28파일 계약", () => {
  const clips = Object.values(GOOGLE_VIDS_WALKTHROUGH_CLIPS);
  const tracks = Object.values(GOOGLE_VIDS_LYRIA_TRACKS);

  it("Google Vids 정본 URL과 6편 미리보기·4곡 Lyria 트랙 메타데이터를 노출한다", () => {
    expect(GOOGLE_VIDS_URL).toBe("https://vids.new");
    expect(clips).toHaveLength(6);
    expect(tracks).toHaveLength(4);

    for (const clip of clips) {
      expect(clip.width).toBe(960);
      expect(clip.height).toBe(540);
      expect(clip.durationSec).toBe(9.5);
    }
    for (const track of tracks) {
      expect(track.durationSec).toBe(30.7);
    }
  });

  it("28개 파일이 모두 디스크에 존재하고 용량 상한과 WEBVTT 헤더를 만족한다", () => {
    const verifiedPaths: string[] = [];

    for (const clip of clips) {
      const mp4Path = resolvePublic(clip.videoSrc);
      const webpPath = resolvePublic(clip.posterSrc);
      const koVttPath = resolvePublic(clip.captionsKoSrc);
      const enVttPath = resolvePublic(clip.captionsEnSrc);

      for (const filePath of [mp4Path, webpPath, koVttPath, enVttPath]) {
        expect(existsSync(filePath), `Missing file: ${filePath}`).toBe(true);
        verifiedPaths.push(filePath);
      }

      const mp4Size = statSync(mp4Path).size;
      const webpSize = statSync(webpPath).size;
      expect(mp4Size).toBeGreaterThan(0);
      expect(mp4Size).toBeLessThan(MAX_MP4_BYTES);
      expect(webpSize).toBeGreaterThan(0);
      expect(webpSize).toBeLessThan(MAX_WEBP_BYTES);

      expect(readFileSync(koVttPath, "utf8").startsWith("WEBVTT")).toBe(true);
      expect(readFileSync(enVttPath, "utf8").startsWith("WEBVTT")).toBe(true);
    }

    for (const track of tracks) {
      const mp3Path = resolvePublic(track.audioSrc);
      expect(existsSync(mp3Path), `Missing file: ${mp3Path}`).toBe(true);
      verifiedPaths.push(mp3Path);

      const mp3Size = statSync(mp3Path).size;
      expect(mp3Size).toBeGreaterThan(0);
      expect(mp3Size).toBeLessThan(MAX_MP3_BYTES);
    }

    expect(new Set(verifiedPaths).size).toBe(28);
  });

  it("16개 미디어 파일(MP4 6 + WebP 6 + MP3 4)이 모두 고유한 SHA-256 다이제스트를 가진다", () => {
    const mediaPaths = [
      ...clips.flatMap((clip) => [resolvePublic(clip.videoSrc), resolvePublic(clip.posterSrc)]),
      ...tracks.map((track) => resolvePublic(track.audioSrc)),
    ];
    expect(mediaPaths).toHaveLength(16);

    const digests = mediaPaths.map(sha256Of);
    expect(new Set(digests).size).toBe(16);
  });

  it("모든 영문 카탈로그 문자열과 6개 .en.vtt 자막 파일에 한글이 섞이지 않는다", () => {
    for (const clip of clips) {
      expect(HANGUL_RE.test(clip.titleEn), `Hangul in titleEn: ${clip.id}`).toBe(false);
      expect(HANGUL_RE.test(clip.summaryEn), `Hangul in summaryEn: ${clip.id}`).toBe(false);
      expect(HANGUL_RE.test(clip.altEn), `Hangul in altEn: ${clip.id}`).toBe(false);

      const enVttText = readFileSync(resolvePublic(clip.captionsEnSrc), "utf8");
      expect(HANGUL_RE.test(enVttText), `Hangul in .en.vtt: ${clip.id}`).toBe(false);
    }

    for (const track of tracks) {
      expect(HANGUL_RE.test(track.titleEn), `Hangul in titleEn: ${track.id}`).toBe(false);
      expect(HANGUL_RE.test(track.moodEn), `Hangul in moodEn: ${track.id}`).toBe(false);
    }
  });
});
