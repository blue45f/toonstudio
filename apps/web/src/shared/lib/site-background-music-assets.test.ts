import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseSiteBgmManifest } from "./site-background-music";

const AUDIO_DIRECTORY = new URL("../../../public/audio/", import.meta.url);

function hasMp3Signature(bytes: Uint8Array): boolean {
  return (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)
    || (bytes[0] === 0xff && (bytes[1] ?? 0) >= 0xe0);
}

function hasOggSignature(bytes: Uint8Array): boolean {
  return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
}

function hasWavSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
}

function hasM4aSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 8
    && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

function hasSupportedAudioSignature(filename: string, bytes: Uint8Array): boolean {
  if (filename.endsWith(".mp3")) return hasMp3Signature(bytes);
  if (filename.endsWith(".ogg")) return hasOggSignature(bytes);
  if (filename.endsWith(".wav")) return hasWavSignature(bytes);
  if (filename.endsWith(".m4a")) return hasM4aSignature(bytes);
  return false;
}

describe("site background music assets", () => {
  it("publishes fifteen approved originals including the six Prism Awakening masters", () => {
    const manifest = JSON.parse(readFileSync(new URL("playlist.json", AUDIO_DIRECTORY), "utf8")) as {
      version?: unknown;
      publishedAt?: unknown;
      tracks?: unknown;
    };

    expect(manifest.version).toBe(3);
    expect(typeof manifest.publishedAt).toBe("string");
    const tracks = parseSiteBgmManifest(manifest);
    expect(tracks).toHaveLength(15);
    const ids = new Set(tracks.map((track) => track.id));
    for (const id of ["spectrum-breaker-vocal", "wings-of-the-unwritten-vocal", "oath-of-a-thousand-lights-vocal", "where-the-stars-return-vocal", "atlas-of-starlight-instrumental", "dawnfall-protocol-instrumental"]) {
      expect(ids.has(id)).toBe(true);
    }
    expect(parseSiteBgmManifest({ version: 2, publishedAt: null, tracks: [] })).toEqual([]);
  });

  it("validates every explicitly published entry against its same-origin media file", () => {
    const manifest = JSON.parse(readFileSync(new URL("playlist.json", AUDIO_DIRECTORY), "utf8")) as unknown;
    const tracks = parseSiteBgmManifest(manifest);

    expect(new Set(tracks.map((track) => track.title)).size).toBe(tracks.length);

    for (const track of tracks) {
      const filename = track.src.replace(/^\/audio\//u, "");
      const fileUrl = new URL(filename, AUDIO_DIRECTORY);
      const bytes = readFileSync(fileUrl);
      const size = statSync(fileUrl).size;

      expect(filename).toMatch(/\.(?:mp3|ogg|wav|m4a)$/u);
      expect(size).toBeGreaterThan(16_000);
      expect(size).toBeLessThan(10_000_000);
      expect(hasSupportedAudioSignature(filename, bytes)).toBe(true);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(track.sha256);
    }
  });

  it("validates magic-byte signatures across all supported audio extensions", () => {
    expect(hasSupportedAudioSignature("a.mp3", Uint8Array.of(0x49, 0x44, 0x33))).toBe(true);
    expect(hasSupportedAudioSignature("b.mp3", Uint8Array.of(0xff, 0xfb))).toBe(true);
    expect(hasSupportedAudioSignature("c.ogg", Uint8Array.of(0x4f, 0x67, 0x67, 0x53))).toBe(true);
    expect(hasSupportedAudioSignature("d.wav", Uint8Array.of(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45))).toBe(true);
    expect(hasSupportedAudioSignature("e.m4a", Uint8Array.of(0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70))).toBe(true);
    expect(hasSupportedAudioSignature("bad.ogg", Uint8Array.of(0x49, 0x44, 0x33, 0))).toBe(false);
    expect(hasSupportedAudioSignature("bad.wav", Uint8Array.of(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20))).toBe(false);
    expect(hasSupportedAudioSignature("bad.m4a", Uint8Array.of(0, 0, 0, 0x20, 0x6d, 0x64, 0x61, 0x74))).toBe(false);
  });

  it("accepts a deterministic approved-catalog metadata fixture without publishing fixture media", () => {
    const [track] = parseSiteBgmManifest({
      tracks: [{
        id: "approved-metadata-fixture",
        src: "/audio/original/approved-metadata-fixture.mp3",
        title: "Approved metadata fixture",
        artist: "ToonStudio test fixture",
        role: "opening",
        origin: "original",
        vocalMode: "vocal",
        language: "ko",
        summary: "Deterministic fixture for the approved manifest path.",
        license: "Test fixture only; no media is published by this test.",
        creditUrl: "https://example.invalid/toonstudio-ost-fixture",
        profiles: ["animation"],
        intensity: "normal",
        durationMs: 210_000,
        bpm: 128,
        provider: "elevenlabs",
        model: "music_v2_5",
        sha256: "a".repeat(64),
        generatedAt: "2026-09-18T00:00:00.000Z",
        provenance: "c2pa-requested",
        c2paRequested: true,
        status: "published",
      }],
    });

    expect(track).toMatchObject({
      id: "approved-metadata-fixture",
      src: "/audio/original/approved-metadata-fixture.mp3",
      origin: "original",
      status: "published",
    });
  });
});
