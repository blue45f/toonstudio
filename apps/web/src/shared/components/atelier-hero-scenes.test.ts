import { describe, expect, it } from "vitest";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-domain-page-heroes";
import { ATELIER_ECOSYSTEM_PAGE_HEROES_24 } from "@/shared/audio/atelier-ecosystem-page-heroes";
import { ATELIER_HORIZON_PAGE_HEROES_24 } from "@/shared/audio/atelier-horizon-page-heroes";

import { ATELIER_HERO_SCENES, sceneForHeroPicture } from "./atelier-hero-scenes";

describe("소개 카드의 장면", () => {
  it("이름 앞뒤에 hero가 붙은 그림 주소에서 같은 장면을 찾는다", () => {
    expect(sceneForHeroPicture("/brand/atelier-page-heroes/hero-brush-lab.webp")).toBe(ATELIER_HERO_SCENES["brush-lab"]);
    expect(sceneForHeroPicture("/brand/atelier-page-heroes/community-events-hero.webp")).toBe(ATELIER_HERO_SCENES["community-events"]);
  });

  it("모르는 그림에는 장면을 지어내지 않는다", () => {
    expect(sceneForHeroPicture("/brand/gemini-ultra-studio-craft/craft-market-fit-atelier.webp")).toBeUndefined();
    expect(sceneForHeroPicture("/brand/atelier-page-heroes/hero-constructor.webp")).toBeUndefined();
  });

  it("그림 목록에 적힌 소개 그림마다 장면이 있다", () => {
    const catalog = {
      ...ATELIER_DOMAIN_PAGE_HEROES_24,
      ...ATELIER_ECOSYSTEM_PAGE_HEROES_24,
      ...ATELIER_HORIZON_PAGE_HEROES_24,
    };
    for (const key of Object.keys(catalog)) {
      expect(sceneForHeroPicture(`/brand/atelier-page-heroes/${key}-hero.webp`), key).toBeDefined();
    }
  });
});
