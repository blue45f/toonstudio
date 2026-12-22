// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Play } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MoreMenu } from "./MoreMenu";
import { PictureGrid, PictureTile } from "./PictureTile";
import { SceneHead } from "./SceneHead";
import { ScenePanel } from "./ScenePanel";
import { SceneSwitch } from "./SceneSwitch";
import { SCENES, sceneMedia } from "./scene-media";
import type { SceneId } from "./scene-media";

const PUBLIC_DIR = ["apps/web/public", "public"].map((path) => resolve(process.cwd(), path)).find((path) => existsSync(path)) ?? "public";

function media(matching: readonly string[]) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matching.some((part) => query.includes(part)),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => media([]));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("장면 목록", () => {
  it("모든 장면이 한국어·영어 설명과 실제 크기를 가진다", () => {
    for (const id of Object.keys(SCENES) as SceneId[]) {
      const scene = sceneMedia(id);
      expect(scene.ko.length, id).toBeGreaterThan(3);
      expect(scene.en, id).not.toMatch(/\p{Script=Hangul}/u);
      expect(scene.wide.width * scene.wide.height, id).toBeGreaterThan(0);
    }
  });

  it("목록에 적힌 그림과 영상이 모두 공개 폴더에 있고, 두 장면이 한 그림을 나눠 쓰지 않는다", () => {
    const owners = new Map<string, string>();
    for (const id of Object.keys(SCENES) as SceneId[]) {
      const { wide, tall, clip } = sceneMedia(id);
      const files = [wide.src, wide.small, tall?.src, tall?.small, clip?.small, clip?.wide, clip?.tall];
      for (const file of files.filter((entry): entry is string => Boolean(entry))) {
        expect(existsSync(join(PUBLIC_DIR, file)), `${id}: ${file}`).toBe(true);
      }
      expect(owners.get(wide.src), `${id}: ${wide.src}`).toBeUndefined();
      owners.set(wide.src, id);
    }
  });
});

describe("ScenePanel", () => {
  it("기능 소개의 새 삽화는 해상도별 정지 이미지로만 표시한다", () => {
    const { container } = render(<ScenePanel scene="feature-atelier" />);
    const image = screen.getByRole("img", { name: SCENES["feature-atelier"].ko }).querySelector("img");
    expect(image?.getAttribute("src")).toContain("/feature-atelier.webp");
    expect(image?.getAttribute("srcset")).toContain("/feature-atelier-small.webp");
    expect(container.querySelector("video, button")).toBeNull();
  });

  it("그림을 이름과 함께 보여 주고, 곁에 이름표가 있으면 화면 읽기에서 건너뛴다", () => {
    const { rerender, container } = render(<ScenePanel scene="draw" />);
    expect(screen.getByRole("img", { name: SCENES.draw.ko })).toBeTruthy();
    rerender(<ScenePanel scene="draw" decorative />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.querySelector(".scene-panel__still")?.getAttribute("src")).toBe(SCENES.draw.wide.src);
  });

  it("정지로 두면 영상 자리도 멈춤 단추도 만들지 않는다", () => {
    const { container } = render(<ScenePanel scene="chase" playback="still" />);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("가리키면 작은 영상이 붙고, 링크 안에는 멈춤 단추를 넣지 않는다", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    render(<MemoryRouter><PictureTile to="/learn" scene="brush" label="붓" /></MemoryRouter>);
    const tile = screen.getByRole("link", { name: "붓" });
    expect(tile.querySelector("video")).toBeNull();
    fireEvent.pointerEnter(tile);
    expect(tile.querySelector("video")?.getAttribute("src")).toBe(SCENES.brush.clip?.small);
    expect(tile.querySelector("button")).toBeNull();
  });

  it("play()가 약속을 돌려주지 않거나 바로 던져도 터지지 않고 정지 그림이 남는다", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockReturnValue(undefined as unknown as Promise<void>);
    render(<MemoryRouter><PictureTile to="/learn" scene="brush" label="붓" /></MemoryRouter>);
    const tile = screen.getByRole("link", { name: "붓" });
    expect(() => fireEvent.pointerEnter(tile)).not.toThrow();
    await Promise.resolve();
    expect(play).toHaveBeenCalled();
    expect(tile.querySelector("img")?.getAttribute("src")).toBe(SCENES.brush.wide.src);

    play.mockClear();
    play.mockImplementation(() => { throw new Error("NotAllowedError"); });
    fireEvent.pointerLeave(tile);
    expect(() => fireEvent.pointerEnter(tile)).not.toThrow();
    await Promise.resolve();
    expect(play).toHaveBeenCalled();
    expect(tile.querySelector("img")?.getAttribute("src")).toBe(SCENES.brush.wide.src);
  });

  it("움직임을 줄인 환경에서는 가리켜도 정지 그림만 보인다", () => {
    media(["prefers-reduced-motion"]);
    render(<MemoryRouter><PictureTile to="/learn" scene="brush" label="붓" /></MemoryRouter>);
    const tile = screen.getByRole("link", { name: "붓" });
    fireEvent.pointerEnter(tile);
    expect(tile.querySelector("video")).toBeNull();
  });
});

describe("SceneHead", () => {
  it("제목 하나와 할 일 하나만 바로 보이고 나머지는 더보기에 있다", () => {
    const copy = vi.fn();
    render(
      <MemoryRouter>
        <SceneHead scene="lesson" title="배우기" action={{ label: "시작", to: "/learn/first", icon: Play }}
          more={[{ label: "주소 복사", onSelect: copy }]} moreLabel="더보기" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "배우기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "시작" }).getAttribute("href")).toBe("/learn/first");
    expect(screen.queryByText("주소 복사")).toBeNull();
    expect(screen.getByRole("button", { name: "더보기" })).toBeTruthy();
  });
});

describe("MoreMenu", () => {
  it("폰에서는 시트로 열리고, 고르면 실행하고 닫힌다", () => {
    media(["max-width: 47.99rem"]);
    const copy = vi.fn();
    render(<MemoryRouter><MoreMenu label="더보기" items={[{ label: "주소 복사", onSelect: copy }, { label: "설정", to: "/settings" }]} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "더보기" }));
    expect(screen.getByRole("link", { name: "설정" }).getAttribute("href")).toBe("/settings");
    fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "설정" })).toBeNull();
  });

  it("넓은 화면에서는 키보드로 열고 고른다", () => {
    const copy = vi.fn();
    render(<MemoryRouter><MoreMenu label="더보기" items={[{ label: "주소 복사", onSelect: copy }]} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("켜고 끄는 항목은 켜진 상태를 화면 읽기에 알린다", () => {
    render(<MemoryRouter><MoreMenu label="더보기" items={[{ label: "집중 보기", active: true, onSelect: () => undefined }]} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "집중 보기" }).getAttribute("aria-checked")).toBe("true");
  });

  it("담을 것이 없으면 단추도 없다", () => {
    const { container } = render(<MoreMenu label="더보기" items={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it.each([false, true])("빈 메뉴가 다시 나타나도 닫힌 상태를 유지한다 (narrow=%s)", (narrow) => {
    if (narrow) media(["max-width: 47.99rem"]);
    const items = [{ label: "주소 복사" }];
    const { rerender } = render(<MemoryRouter><MoreMenu label="더보기" defaultOpen items={items} /></MemoryRouter>);
    const role = narrow ? "dialog" : "menu";
    expect(screen.getByRole(role)).toBeTruthy();
    rerender(<MemoryRouter><MoreMenu label="더보기" defaultOpen items={[]} /></MemoryRouter>);
    expect(screen.queryByRole(role)).toBeNull();
    rerender(<MemoryRouter><MoreMenu label="더보기" defaultOpen items={items} /></MemoryRouter>);
    expect(screen.queryByRole(role)).toBeNull();
    expect(screen.getByRole("button", { name: "더보기" })).toBeTruthy();
  });

  it("defaultOpen 으로 연 뒤 닫고 좁은 폭으로 바뀌어도 시트가 저절로 열리지 않는다", () => {
    const copy = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <MoreMenu label="더보기" defaultOpen items={[{ label: "주소 복사", onSelect: copy }]} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();

    media(["max-width: 47.99rem"]);
    rerender(
      <MemoryRouter>
        <MoreMenu label="더보기" defaultOpen items={[{ label: "주소 복사", onSelect: copy }]} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog", { name: "더보기" })).toBeNull();
    expect(screen.getByRole("button", { name: "더보기" })).toBeTruthy();
  });
});

describe("PictureTile", () => {
  it("이동하는 타일은 링크, 고르는 타일은 눌림 상태를 가진 단추다", () => {
    const pick = vi.fn();
    render(
      <MemoryRouter>
        <PictureGrid label="형식">
          <PictureTile to="/market/brushes" scene="brush" label="브러시" />
          <PictureTile onSelect={pick} selected art={<svg aria-hidden="true" />} label="세로 웹툰" />
        </PictureGrid>
      </MemoryRouter>,
    );
    expect(screen.getByRole("group", { name: "형식" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "브러시" })).toBeTruthy();
    const tile = screen.getByRole("button", { name: "세로 웹툰" });
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tile);
    expect(pick).toHaveBeenCalledTimes(1);
  });
});

describe("SceneSwitch", () => {
  const places = [{ label: "대화", to: "/community" }, { label: "카페", to: "/community/cafes", active: true }];

  it("지금 화면의 이름만 보이고, 열면 이웃 화면이 나온다", () => {
    media(["max-width: 47.99rem"]);
    render(<MemoryRouter><SceneSwitch label="커뮤니티" items={places} /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "카페, 커뮤니티" });
    expect(trigger.textContent).toBe("카페");
    expect(screen.queryByRole("link", { name: "대화" })).toBeNull();
    fireEvent.click(trigger);
    expect(screen.getByRole("link", { name: "대화" }).getAttribute("href")).toBe("/community");
    expect(screen.getByRole("link", { name: "카페" }).getAttribute("aria-current")).toBe("page");
  });

  it("건너갈 곳이 없으면 이름표도 없다", () => {
    const { container } = render(<MemoryRouter><SceneSwitch label="커뮤니티" items={places.slice(0, 1)} /></MemoryRouter>);
    expect(container.innerHTML).toBe("");
  });
});
