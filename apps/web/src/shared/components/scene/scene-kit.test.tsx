// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("쪽 그림은 보이면 한 번만 움직이고 쉰다. 5초 안에 멈추므로 단추를 달지 않는다", async () => {
    const seen: Array<(entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (typeof seen)[number]) { seen.push(callback); }
      observe() {}
      disconnect() {}
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = render(<ScenePanel scene="chase" />);
    act(() => { for (const report of seen) report([{ isIntersecting: true, intersectionRatio: 1 }]); });
    const video = container.querySelector("video");
    if (!video) throw new Error("영상 자리가 없다");
    await waitFor(() => expect(container.querySelector('[data-running="true"]')).not.toBeNull());
    expect(screen.queryByRole("button")).toBeNull();
    const started = play.mock.calls.length;
    fireEvent.ended(video);
    expect(container.querySelector('[data-running="false"]')).not.toBeNull();
    expect(play.mock.calls.length).toBe(started);
    const frame = container.querySelector(".scene-panel__frame");
    if (!frame) throw new Error("그림 틀이 없다");
    fireEvent.pointerEnter(frame);
    await waitFor(() => expect(play.mock.calls.length).toBeGreaterThan(started));
    vi.unstubAllGlobals();
  });

  it("정지로 두면 영상 자리도 단추도 만들지 않는다", () => {
    const { container } = render(<ScenePanel scene="chase" playback="still" />);
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("가리키면 작은 영상이 붙고, 링크 안에는 단추를 넣지 않는다", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    render(<MemoryRouter><PictureTile to="/learn" scene="brush" label="붓" /></MemoryRouter>);
    const tile = screen.getByRole("link", { name: "붓" });
    expect(tile.querySelector("video")).toBeNull();
    fireEvent.pointerEnter(tile);
    expect(tile.querySelector("video")?.getAttribute("src")).toBe(SCENES.brush.clip?.small);
    expect(tile.querySelector("button")).toBeNull();
  });

  it("손가락으로 넘기다 닿은 타일은 영상을 받지 않고, 초점이 오면 받는다", () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    render(<MemoryRouter><PictureTile to="/learn" scene="brush" label="붓" /></MemoryRouter>);
    const tile = screen.getByRole("link", { name: "붓" });
    const touch = new Event("pointerenter");
    Object.defineProperty(touch, "pointerType", { value: "touch" });
    act(() => { tile.dispatchEvent(touch); });
    expect(tile.querySelector("video")).toBeNull();
    act(() => tile.focus());
    expect(tile.querySelector("video")).not.toBeNull();
  });

  it.each([
    [512, 1, "small"],
    [512, 2, "wide"],
    [1100, 1, "wide"],
  ] as const)("너비 %ipx 자리를 %i배 화면에서 보면 %s 영상을 받는다", (width, ratio, file) => {
    const seen: Array<(entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void> = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (typeof seen)[number]) { seen.push(callback); }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("devicePixelRatio", ratio);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = render(<ScenePanel scene="chase" ratio="photo" />);
    act(() => { for (const report of seen) report([{ isIntersecting: true, intersectionRatio: 1 }]); });
    expect(container.querySelector("video")?.getAttribute("src")).toBe(SCENES.chase.clip?.[file]);
    expect(container.querySelector("img")?.getAttribute("sizes")).toMatch(/^auto, /u);
    vi.unstubAllGlobals();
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

  it("폰의 얕은 머리말에는 가로 원화를 쓰고 별도 설명은 작업 아래에 둔다", () => {
    media(["max-width: 47.99rem"]);
    const { container } = render(<MemoryRouter><SceneHead scene="lesson" size="strip" title="배우기" /></MemoryRouter>);
    const header = container.querySelector('header[data-layout="split"]');
    expect(header?.querySelector('[data-ratio="banner"] img')?.getAttribute("src")).toBe(SCENES.lesson.wide.src);
    expect(header?.lastElementChild?.classList.contains("page-extras__panel")).toBe(true);
  });

  it("편집 중에는 원화 요청 없이 제목, 추가 작업, 주 동작, 더보기를 남긴다", () => {
    const { container } = render(
      <MemoryRouter>
        <SceneHead scene="lesson" size="compact" title="편집" action={{ label: "적용", onSelect: vi.fn() }}
          more={[{ label: "주소 복사", onSelect: vi.fn() }]}>
          <button type="button">그림 선택</button>
        </SceneHead>
      </MemoryRouter>,
    );
    expect(container.querySelector("img, video")).toBeNull();
    expect(screen.getByRole("heading", { name: "편집" })).toBeTruthy();
    for (const name of ["그림 선택", "적용", "더보기"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("곁에 둔 것은 한 묶음이고, 없으면 빈 묶음도 없다", () => {
    const view = render(<MemoryRouter><SceneHead scene="lesson" title="기능"><input aria-label="찾기" /></SceneHead></MemoryRouter>);
    const aside = screen.getByLabelText("찾기").parentElement;
    expect(aside?.className).toBe("scene-head__aside");
    expect(aside?.parentElement?.className).toBe("scene-head__bar");
    view.rerender(<MemoryRouter><SceneHead scene="lesson" title="기능">{null}</SceneHead></MemoryRouter>);
    expect(document.querySelector(".scene-head__aside")).toBeNull();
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

  it("폰 메뉴는 제목을 보여 주고 닫기 단추로 취소하면 원래 자리에 초점이 돌아간다", async () => {
    media(["max-width: 47.99rem"]);
    const choose = vi.fn();
    render(<MemoryRouter><MoreMenu label="학습 메뉴" items={[{ label: "실습", onSelect: choose }]} /></MemoryRouter>);
    const trigger = screen.getByRole("button", { name: "학습 메뉴" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole("heading", { name: "학습 메뉴" }).className).not.toContain("sr-only");
    fireEvent.click(screen.getByRole("button", { name: "메뉴 닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(choose).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("넓은 화면에서는 키보드로 열고 고른다", () => {
    const copy = vi.fn();
    render(<MemoryRouter><MoreMenu label="더보기" items={[{ label: "주소 복사", onSelect: copy }]} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "주소 복사" }));
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("같은 쪽 안으로 가는 항목은 닫힌 뒤 도착한 칸에 초점을 준다", async () => {
    media(["max-width: 47.99rem"]);
    render(
      <>
        <MoreMenu label="더보기" items={[{ label: "결과로", href: "#results" }]} />
        <section id="results" tabIndex={-1}>결과</section>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "더보기" }));
    fireEvent.click(await screen.findByText("결과로"));
    await waitFor(() => expect(document.activeElement?.id).toBe("results"));
  });

  it("켜고 끄는 항목은 켜진 상태를 화면 읽기에 알린다", () => {
    render(<MemoryRouter><MoreMenu label="더보기" items={[{ label: "집중 보기", active: true, onSelect: () => undefined }]} /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitemcheckbox", { name: "집중 보기" }).getAttribute("aria-checked")).toBe("true");
  });

  it("항목 절반 이상에 그림이 있으면 그림판으로 열리고, 그림 없는 항목은 이름만 남는다", () => {
    render(<MemoryRouter><MoreMenu label="공고 종류" text="전체" defaultOpen items={[
      { label: "전체", active: true, onSelect: () => undefined },
      { label: "팀원 모집", scene: "crew", onSelect: () => undefined },
      { label: "작업 의뢰", scene: "baton", active: false, onSelect: () => undefined },
    ]} /></MemoryRouter>);
    expect(screen.getByRole("menu").getAttribute("data-pictures")).toBe("true");
    const picture = screen.getByRole("menuitem", { name: "팀원 모집" }).querySelector("img");
    expect(picture?.getAttribute("src")).toBe(sceneMedia("crew").wide.small);
    expect(picture?.closest("[aria-hidden='true']")).not.toBeNull();
    expect(screen.getByRole("menuitemcheckbox", { name: "전체" }).querySelector("img")).toBeNull();
  });

  it("그림이 하나뿐이면 그림을 빼고 한 줄 목록으로 연다", () => {
    render(<MemoryRouter><MoreMenu label="더보기" defaultOpen items={[
      { label: "카페", scene: "crew", to: "/community/cafes" }, { label: "주소 복사", onSelect: () => undefined },
    ]} /></MemoryRouter>);
    expect(screen.getByRole("menu").hasAttribute("data-pictures")).toBe(false);
    expect(screen.getByRole("menu").querySelector("img")).toBeNull();
  });

  it("그림판에서는 화살표가 눈에 보이는 방향의 칸으로 간다", () => {
    const names = ["가", "나", "다", "라", "마", "바"];
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function place(this: HTMLElement) {
      const at = Math.max(0, names.indexOf(this.textContent ?? ""));
      const left = (at % 3) * 100; const top = Math.floor(at / 3) * 80;
      return { left, top, right: left + 96, bottom: top + 76, width: 96, height: 76, x: left, y: top, toJSON: () => ({}) };
    });
    const scenes = ["crew", "baton", "brushes", "shelf", "cabinet", "wall"] as const satisfies readonly SceneId[];
    render(<MemoryRouter><MoreMenu label="고르기" defaultOpen items={names.map((label, index) => ({ label, scene: scenes[index] ?? "crew", onSelect: () => undefined }))} /></MemoryRouter>);
    const press = (key: string) => { fireEvent.keyDown(document.activeElement ?? document.body, { key }); return document.activeElement?.textContent; };
    act(() => screen.getByRole("menuitem", { name: "가" }).focus());
    expect(press("ArrowRight")).toBe("나");
    expect(press("ArrowDown")).toBe("마");
    expect(press("ArrowLeft")).toBe("라");
    expect(press("ArrowUp")).toBe("가");
  });

  it("폰 그림판에서도 화살표로 칸을 옮기고, 첫 화살표는 지금 고른 칸으로 들어간다", () => {
    media(["max-width: 47.99rem"]);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function place(this: HTMLElement) {
      const at = [...document.querySelectorAll(".more-menu__item")].indexOf(this);
      return new DOMRect((at % 2) * 100, Math.floor(at / 2) * 80, 90, 70);
    });
    render(<MemoryRouter><MoreMenu label="갈 곳" items={[
      { label: "가", to: "/a", scene: "draw" }, { label: "나", to: "/b", scene: "story", active: true },
      { label: "다", scene: "desk", disabled: true, onSelect: vi.fn() }, { label: "라", to: "/d", scene: "shelf" },
    ]} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "갈 곳" }));
    const sheet = screen.getByRole("dialog", { name: "갈 곳" });
    act(() => sheet.focus());
    const press = (key: string) => { fireEvent.keyDown(document.activeElement ?? document.body, { key }); return document.activeElement?.textContent; };
    expect(press("ArrowDown")).toBe("나");
    expect(press("ArrowDown")).toBe("라");
    expect(press("ArrowLeft")).toBe("라");
    expect(press("ArrowUp")).toBe("나");
    expect(press("ArrowLeft")).toBe("가");
  });

  it("그림 없는 항목은 그림판 맨 아래로 모이고, 켜지면 체크와 눌림 상태를 함께 가진다", () => {
    const items = [
      { label: "자동 갱신", active: true, onSelect: vi.fn() }, { label: "그림", scene: "draw" as const, active: false, onSelect: vi.fn() },
      { label: "글", scene: "story" as const, active: false, onSelect: vi.fn() }, { label: "내 글만", active: false, onSelect: vi.fn() },
    ];
    media(["max-width: 47.99rem"]);
    render(<MoreMenu label="갈래" items={items} />);
    fireEvent.click(screen.getByRole("button", { name: "갈래" }));
    const rows = [...document.querySelectorAll(".more-menu__item")];
    expect(rows.map((row) => row.textContent)).toEqual(["그림", "글", "자동 갱신", "내 글만"]);
    expect(rows.map((row) => row.getAttribute("aria-pressed"))).toEqual(["false", "false", "true", "false"]);
    expect(rows.map((row) => Boolean(row.querySelector(".more-menu__check")))).toEqual([false, false, true, false]);
  });

  it("한 줄 목록은 하는 일이 다른 묶음 사이에만 선을 긋는다", () => {
    const items = ["가", "가", "나", "나", "다"].map((group, index) => ({ id: `${index}`, label: `${group}${index}`, group, onSelect: vi.fn() }));
    const { unmount } = render(<MoreMenu label="도구" items={items} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "도구" }), { button: 0, pointerType: "mouse" });
    expect(screen.getAllByRole("separator")).toHaveLength(2);
    unmount();
    media(["max-width: 47.99rem"]);
    render(<MoreMenu label="도구" items={items} />);
    fireEvent.click(screen.getByRole("button", { name: "도구" }));
    expect([...document.querySelectorAll("li")].map((row) => row.hasAttribute("data-divided"))).toEqual([false, false, true, false, true]);
  });

  it("담을 것이 없으면 단추도 없다", () => {
    const { container } = render(<MoreMenu label="더보기" items={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it.each([false, true])("창을 여는 항목은 메뉴가 닫힌 뒤에 열고 초점을 돌려받지 않는다 (narrow=%s)", async (narrow) => {
    if (narrow) media(["max-width: 47.99rem"]);
    const field = document.createElement("input");
    document.body.append(field);
    // 새 창은 열릴 때의 초점을 기억했다가 닫을 때 돌려준다. 그 자리는 사라진 항목이 아니라 단추여야 한다.
    let focusedBeforeOpen: Element | null = null;
    const openPanel = vi.fn(() => { focusedBeforeOpen = document.activeElement; field.focus(); });
    render(<MemoryRouter><MoreMenu label="더보기" defaultOpen items={[{ label: "배경 음악", opensPanel: true, onSelect: openPanel }]} /></MemoryRouter>);
    fireEvent.click(narrow ? screen.getByRole("button", { name: "배경 음악" }) : screen.getByRole("menuitem", { name: "배경 음악" }));
    expect(openPanel).not.toHaveBeenCalled();
    await waitFor(() => expect(openPanel).toHaveBeenCalledOnce());
    expect(screen.queryByRole(narrow ? "dialog" : "menu")).toBeNull();
    expect(focusedBeforeOpen).toBe(screen.getByRole("button", { name: "더보기" }));
    expect(document.activeElement).toBe(field);
    field.remove();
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
