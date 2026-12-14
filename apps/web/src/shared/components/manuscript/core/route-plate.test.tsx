// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { SITE_NAVIGATION_GROUPS } from "@/shared/components/site-navigation";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";

import type { PlateId } from "./print-types";
import { GROUP_PLATE_DOMAIN, OUTSIDE_GROUP_PLATES, plateForPath, useRoutePlate } from "./route-plate";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MENU_SOURCE = path.resolve(HERE, "../../SiteMenuDestinations.tsx");

/** 5축 × 5안료 단일 정본 기준 화면 → 판. 404 는 그룹에도 그룹 밖 표에도 없어 주홍. */
const ZONE_TABLE: Readonly<Record<PlateId, readonly string[]>> = {
  vermilion: ["/create", "/studio", "/studio/new", "/studio/assets", "/login", "/home", "/features", "/about", "/about/studio", "/product-tour", "/about/workflow"],
  blue: ["/learn", "/learn/process", "/help", "/studio/manual", "/studio/bg3d", "/studio/space", "/pricing"],
  green: ["/market", "/market/materials", "/research"],
  amber: ["/discover", "/explore", "/ranking", "/title/some-slug", "/library"],
  teal: ["/community", "/collaborate", "/team", "/showcase", "/production", "/studio/publish", "/studio/growth", "/play", "/fortune"],
};

const startsWithin = (pathname: string, href: string) => {
  const target = canonicalSitePath(href);
  const current = canonicalSitePath(pathname);
  return target === "/" ? current === "/" : current === target || current.startsWith(`${target}/`);
};

describe("경로 → 판", () => {
  it("그룹 → 도메인 사본이 SiteMenuDestinations 원본과 같다", () => {
    const source = readFileSync(MENU_SOURCE, "utf8");
    const block = /GROUP_SPECTRUM_DOMAINS[^{]*\{([\s\S]*?)\}/u.exec(source)?.[1] ?? "";
    const original = Object.fromEntries([...block.matchAll(/(\w+)\s*:\s*"([\w-]+)"/gu)].map((match) => [match[1], match[2]]));
    expect(Object.keys(original).length).toBeGreaterThan(0);
    expect(GROUP_PLATE_DOMAIN).toEqual(original);
    expect(Object.keys(GROUP_PLATE_DOMAIN).sort()).toEqual(SITE_NAVIGATION_GROUPS.map((group) => group.id).sort());
  });

  it("구역 표의 모든 화면은 메뉴의 실제 href 이거나 그룹 밖 표에 있고, 그 판으로 풀린다", () => {
    const hrefs = SITE_NAVIGATION_GROUPS.flatMap((group) => group.items.map((item) => item.href));
    for (const [plate, paths] of Object.entries(ZONE_TABLE)) {
      for (const pathname of paths) {
        const known = hrefs.some((href) => startsWithin(pathname, href)) || Object.keys(OUTSIDE_GROUP_PLATES).some((href) => startsWithin(pathname, href));
        expect(known, pathname).toBe(true);
        expect(plateForPath(pathname), pathname).toBe(plate);
      }
    }
  });

  it("메뉴에도 그룹 밖 표에도 없는 경로(404)는 주홍", () => {
    expect(plateForPath("/no-such-page")).toBe("vermilion");
    expect(plateForPath("/studio-like-but-not")).toBe("vermilion");
  });

  it("useRoutePlate: 라우터 안이면 경로의 판, 밖이면 주홍", () => {
    const at = (entry: string) => ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>;
    expect(renderHook(() => useRoutePlate(), { wrapper: at("/pricing") }).result.current).toBe("blue");
    expect(renderHook(() => useRoutePlate(), { wrapper: at("/discover") }).result.current).toBe("amber");
    expect(renderHook(() => useRoutePlate(), { wrapper: at("/studio/publish") }).result.current).toBe("teal");
    expect(renderHook(() => useRoutePlate()).result.current).toBe("vermilion");
  });
});
