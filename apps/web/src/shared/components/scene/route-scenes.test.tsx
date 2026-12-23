// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { canonicalSitePath } from "@/shared/lib/site-route-authority";

import { ROUTE_SCENES, routeScene } from "./route-scenes";
import { SCENES, sceneMedia } from "./scene-media";
import { SceneSwitch } from "./SceneSwitch";

beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
})));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const pictures = () => screen.getAllByRole("menuitem").map((item) => item.querySelector("img")?.getAttribute("src") ?? null);

function open(items: Parameters<typeof SceneSwitch>[0]["items"]) {
  render(<MemoryRouter><SceneSwitch label="이웃" items={items} /></MemoryRouter>);
  fireEvent.pointerDown(screen.getByRole("button"), { button: 0, pointerType: "mouse" });
}

describe("주소별 그림", () => {
  it("표의 주소는 정식 주소이고 그림은 모두 있는 그림이다", () => {
    for (const [path, scene] of Object.entries(ROUTE_SCENES)) {
      expect(canonicalSitePath(path)).toBe(path.split("?")[0]);
      expect(SCENES).toHaveProperty([scene]);
    }
  });

  it("물음표 뒤까지 표에 있으면 그 그림을, 없으면 화면의 그림을 찾는다", () => {
    expect(routeScene("/explore?sort=new#top")).toBe(ROUTE_SCENES["/explore"]);
    expect(routeScene("/library?tab=diary")).not.toBe(routeScene("/library"));
    expect(routeScene("/없는-화면")).toBeUndefined();
  });

  it("이웃 화면 목록은 갈 곳의 그림을 스스로 건다", () => {
    open([{ label: "작품 찾기", to: "/explore" }, { label: "순위", to: "/ranking" }]);
    expect(pictures()).toEqual(["/explore", "/ranking"].map((path) => sceneMedia(routeScene(path)!).wide.small));
  });

  it("한 목록에 같은 그림을 두 번 걸지 않는다", () => {
    open([{ label: "작품 찾기", to: "/explore" }, { label: "새 작품", to: "/explore?sort=new" }, { label: "순위", to: "/ranking" }]);
    expect(new Set(pictures().filter(Boolean)).size).toBe(2);
    // 그림이 빠진 항목은 줄 사이에 빈칸을 남기지 않게 맨 아래로 간다.
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["작품 찾기", "순위", "새 작품"]);
    expect(pictures()[2]).toBeNull();
  });
});
