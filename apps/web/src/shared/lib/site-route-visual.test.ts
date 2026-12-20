import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  SITE_ROUTE_VISUAL_KINDS,
  resolveSiteRouteVisual,
  resolveSiteRouteVisualKind,
} from "./site-route-visual";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../../../public");

const EXPECTED = [
  ["/", "workflow"],
  ["/discover", "discover"],
  ["/studio/new", "create"],
  ["/story-lab", "planning"],
  ["/studio/bg3d", "spatial"],
  ["/market/browse", "assets"],
  ["/production/projects/demo/schedule", "production"],
  ["/production/projects/demo/review", "review"],
  ["/studio/p/demo/story", "planning"],
  ["/studio/p/demo/production", "production"],
  ["/studio/p/demo/assets", "assets"],
  ["/studio/p/demo/review", "review"],
  ["/studio/p/demo/export", "publish"],
  ["/studio/publish", "publish"],
  ["/studio/manual/getting-started", "learn"],
  ["/learn/studio", "learn"],
  ["/community/cafes", "connect"],
  ["/settings", "manage"],
  ["/accessibility", "trust"],
  ["/fortune", "play"],
] as const;

describe("site route visual grammar", () => {
  it.each(EXPECTED)("maps %s to %s", (path, kind) => {
    expect(resolveSiteRouteVisualKind(path)).toBe(kind);
    expect(resolveSiteRouteVisual(path).kind).toBe(kind);
  });

  it("gives every visual kind a complete image and three-step story", () => {
    const profiles = SITE_ROUTE_VISUAL_KINDS.map((kind) => resolveSiteRouteVisual(
      EXPECTED.find(([, expected]) => expected === kind)?.[0] ?? "/discover",
    ));
    expect(new Set(profiles.map((profile) => profile.kind))).toEqual(new Set(SITE_ROUTE_VISUAL_KINDS));
    for (const profile of profiles) {
      expect(profile.image).toMatch(/^\//u);
      expect(profile.layers).toHaveLength(3);
      expect(profile.layers.every((layer) => layer.ko.length > 0 && layer.en.length > 0)).toBe(true);
    }
  });

  it("uses Remotion-rendered chapter loops only as progressive enhancement with a poster image", () => {
    for (const path of ["/studio/new", "/story-lab", "/read/spatial", "/production", "/reviews", "/showcase", "/play"]) {
      const profile = resolveSiteRouteVisual(path);
      expect(profile.video?.src).toMatch(/\.mp4$/u);
      expect(profile.video?.portraitSrc).toMatch(/-portrait\.mp4$/u);
      expect(profile.video?.endSeconds).toBeGreaterThan(profile.video?.startSeconds ?? 24);
      expect(profile.video?.endSeconds).toBeLessThanOrEqual(24);
      expect(profile.image).toBeTruthy();
    }
  });

  it("provides cohesive living motion backdrops and existing desktop/portrait media assets for all 14 visual kinds", () => {
    const profiles = SITE_ROUTE_VISUAL_KINDS.map((kind) => resolveSiteRouteVisual(
      EXPECTED.find(([, expected]) => expected === kind)?.[0] ?? "/discover",
    ));
    for (const profile of profiles) {
      expect(profile.image).toBe(`/brand/route-ambient/${profile.kind}-portrait.webp`);
      expect(profile.backdrop?.src).toBe(`/brand/route-ambient/${profile.kind}.mp4`);
      expect(profile.backdrop?.portraitSrc).toBe(`/brand/route-ambient/${profile.kind}-portrait.mp4`);
      expect(profile.backdrop?.portraitPoster).toBe(`/brand/route-ambient/${profile.kind}-portrait.webp`);
      expect(profile.backdrop?.poster).toMatch(/^\/brand\/atelier-editorial\/[^/]+\.webp$/u);
      expect(profile.backdrop?.caption.ko.length).toBeGreaterThan(0);
      expect(profile.backdrop?.caption.en.length).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, profile.backdrop!.src.slice(1)))).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, profile.backdrop!.poster.slice(1)))).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, profile.backdrop!.portraitSrc!.slice(1)))).toBe(true);
      expect(fs.existsSync(path.join(PUBLIC_ROOT, profile.backdrop!.portraitPoster!.slice(1)))).toBe(true);
    }
    expect(resolveSiteRouteVisual("/offline").backdrop).toBeUndefined();
  });
});
