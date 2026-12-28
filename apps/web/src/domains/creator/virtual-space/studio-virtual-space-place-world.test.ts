import { describe, expect, it } from "vitest";

import { studioOfficeEnvironment } from "./studio-virtual-space-office-environments";
import { TOON_HQ_PLACE_ID } from "./office2d/hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest } from "./office2d/hq/toon-hq-manifest";
import { STUDIO_VIRTUAL_PLACES } from "./studio-virtual-space-place-catalog";
import {
  DEFAULT_STUDIO_VIRTUAL_PLACE_ID,
  readStudioVirtualPlaceId,
  studioVirtualPlaceIdFromPortalHref,
  studioVirtualPlaceSearch,
  studioVirtualPlaceTileAssetUrl,
  studioVirtualPlaceWorldManifest,
  studioVirtualPlaceWorldScope,
} from "./studio-virtual-space-place-world";
import { validateStudioWorldManifest } from "./studio-virtual-space-world-manifest";
import { studioNpcInteraction } from "./studio-virtual-space-npc-director";

describe("Virtual Studio independent place worlds", () => {
  it("기본 장소는 웹툰 스튜디오 본사이며 전용 manifest로 해석된다", () => {
    expect(DEFAULT_STUDIO_VIRTUAL_PLACE_ID).toBe(TOON_HQ_PLACE_ID);
    expect(readStudioVirtualPlaceId("", false)).toBe(TOON_HQ_PLACE_ID);
    const manifest = studioVirtualPlaceWorldManifest(TOON_HQ_PLACE_ID);
    expect(manifest).toBe(studioVirtualToonHqManifest(false));
    expect(validateStudioWorldManifest(manifest)).toEqual([]);
    expect(studioVirtualPlaceWorldScope(TOON_HQ_PLACE_ID)).toMatch(/^[a-f0-9]{64}$/u);
    expect(studioVirtualPlaceWorldManifest("creator-cafe").version).toBeGreaterThanOrEqual(200);
  });

  it("builds one valid, tiled and portal-connected world per place", () => {
    const ids = new Set<string>();
    const scopes = new Set<string>([studioVirtualPlaceWorldScope(TOON_HQ_PLACE_ID)]);
    // 본사와 원본 아트 사무실은 전용 장면·통로 계약을 각각 별도 테스트에서 검증한다.
    for (const place of STUDIO_VIRTUAL_PLACES.filter((candidate) => candidate.id !== TOON_HQ_PLACE_ID && !studioOfficeEnvironment(candidate.id))) {
      const manifest = studioVirtualPlaceWorldManifest(place.id);
      const scope = studioVirtualPlaceWorldScope(place.id);
      expect(scope).toMatch(/^[a-f0-9]{64}$/u);
      expect(scopes.has(scope)).toBe(false);
      scopes.add(scope);
      expect(validateStudioWorldManifest(manifest), place.id).toEqual([]);
      expect(manifest.tilemap?.layers).toHaveLength(3);
      expect(manifest.rooms.map((room) => room.id)).toEqual([place.id]);
      expect(manifest.portals).toHaveLength(3);
      expect(studioNpcInteraction(manifest, manifest.npcs[0]!)).not.toBeNull();
      expect(manifest.npcs).toHaveLength(3);
      // 앰비언트 2명은 메인 뒤에 붙고, 장소마다 다른 절차형 얼굴을 쓴다.
      const [main, ambientA, ambientB] = manifest.npcs;
      expect(main!.activityAnchorIds?.length).toBeGreaterThan(0);
      for (const ambient of [ambientA!, ambientB!]) {
        expect(ambient.activityAnchorIds).toBeUndefined();
        expect(ambient.behavior).toBe("patrol");
        expect(ambient.patrol).toHaveLength(3);
      }
      expect(ambientA!.skinKey).not.toBe(ambientB!.skinKey);
      expect(new Set(manifest.npcs.map((npc) => npc.id)).size).toBe(3);
      expect(manifest.props.length).toBeGreaterThanOrEqual(5);
      expect(ids.has(manifest.id)).toBe(false);
      ids.add(manifest.id);
    }
  });

  it("keeps project-only places out of personal-space query selection", () => {
    expect(readStudioVirtualPlaceId("?place=production-control", true))
      .toBe(DEFAULT_STUDIO_VIRTUAL_PLACE_ID);
    expect(readStudioVirtualPlaceId("?place=production-control", false))
      .toBe("production-control");
  });

  it("builds a personal portal cycle that never exposes project-only places", () => {
    const personalPlaces = STUDIO_VIRTUAL_PLACES.filter((place) => !place.projectOnly);
    for (const place of personalPlaces) {
      const manifest = studioVirtualPlaceWorldManifest(place.id, true);
      const portalTargets = manifest.portals
        .map((portal) => studioVirtualPlaceIdFromPortalHref(portal.href))
        .filter((target): target is string => Boolean(target));
      expect(portalTargets).not.toContain("team-meeting");
      expect(portalTargets).not.toContain("production-control");
      expect(validateStudioWorldManifest(manifest), place.id).toEqual([]);
    }
    const cafe = studioVirtualPlaceWorldManifest("creator-cafe", true);
    expect(cafe.portals.map((portal) => studioVirtualPlaceIdFromPortalHref(portal.href)))
      .toContain("tree-library");
    const projectCafe = studioVirtualPlaceWorldManifest("creator-cafe", false);
    expect(projectCafe.portals.map((portal) => studioVirtualPlaceIdFromPortalHref(portal.href)))
      .toContain("team-meeting");
  });

  it("preserves unrelated query state while switching places", () => {
    const search = studioVirtualPlaceSearch(
      "?activity=sessions&place=skyport&worldEdit=1",
      "review-gallery",
    );
    const params = new URLSearchParams(search);
    expect(params.get("place")).toBe("review-gallery");
    expect(params.get("activity")).toBe("sessions");
    expect(params.has("worldEdit")).toBe(false);
  });

  it("recognizes safe place portal hrefs and resolves themed assets", () => {
    expect(studioVirtualPlaceIdFromPortalHref("/studio/space?place=creator-cafe"))
      .toBe("creator-cafe");
    expect(studioVirtualPlaceIdFromPortalHref(
      "https://outside.invalid/studio/space?place=creator-cafe",
    )).toBeNull();
    expect(studioVirtualPlaceTileAssetUrl(
      "/assets/virtual-studio/living-town-v6/{style}/terrain-tile-atlas.webp",
      "neon",
    )).toContain("/neon/terrain-tile-atlas.webp");
  });
});

describe("캠퍼스 하위 맵 포털", () => {
  it("하위 맵의 좌우 포털은 다른 하위 맵으로, 아래 포털은 캠퍼스 로비로 이어진다", () => {
    const hrefs = (placeId: string, personal: boolean) => Object.fromEntries(
      studioVirtualPlaceWorldManifest(placeId, personal).portals.map((portal) => [portal.id, studioVirtualPlaceIdFromPortalHref(portal.href)]),
    );
    const garden = hrefs("garden", true);
    expect(garden["portal-home"]).toBe("skyport");
    expect(["tree-library", "observatory"]).toContain(garden["portal-previous"]);
    expect(["tree-library", "observatory"]).toContain(garden["portal-next"]);
    const control = hrefs("production-control", false);
    expect(["tree-library", "observatory", "garden"]).toContain(control["portal-next"]);
    expect(hrefs("observatory", true)["portal-next"]).not.toBe("production-control");
  });
});
