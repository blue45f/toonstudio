// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtelierPageVisualHero } from "../AtelierPageVisualHero";
import { MoreMenu } from "./MoreMenu";
import { PageExtra, PageExtrasDock } from "./PageExtras";
import { openPageExtras, pageExtrasItem } from "./page-extras.test-support";
import { SceneHead } from "./SceneHead";
import { usePageExtrasMenu } from "./use-page-extras-menu";

const TRIGGER = { name: "소개·소리·숫자" };

function panels(container: ParentNode = document) {
  return Array.from(container.querySelectorAll<HTMLElement>("[data-page-extras-panel]"));
}

function Card({ testId = "card" }: { readonly testId?: string }) {
  return (
    <AtelierPageVisualHero
      testId={testId} imageSrc="/brand/atelier-page-heroes/hero-brush-lab.webp" imageAlt="" title="브러시 시험" subtitle="획을 그어 봐요."
    />
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("그림 귀퉁이 단추", () => {
  it("담긴 것이 없으면 단추도 없다", () => {
    render(<SceneHead scene="podium" title="랭킹" />);
    expect(screen.queryByRole("button", TRIGGER)).toBeNull();
  });

  it("누르면 열리고 다시 누르면 닫히며 소리도 멈춘다", () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(
      <>
        <SceneHead scene="podium" title="랭킹" />
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <PageExtra><audio data-testid="guide" /></PageExtra>
      </>,
    );
    const [panel] = panels();
    const trigger = screen.getByRole("button", TRIGGER);
    expect(within(panel).getByTestId("guide")).toBeTruthy();
    expect(trigger.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.dataset.open).toBe("false");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.dataset.open).toBe("true");
    expect(pause).not.toHaveBeenCalled();

    fireEvent.click(trigger);
    expect(panel.dataset.open).toBe("false");
    expect(pause).toHaveBeenCalledTimes(1);
    expect(within(panel).getByTestId("guide")).toBeTruthy();
  });

  it("모을 곳이 없으면 제자리 모양으로 보이고, 그림 머리가 나중에 나타나면 그때 모인다", () => {
    const extra = <PageExtra key="extra" inline={<span>접힌 숫자</span>}><span>숫자</span></PageExtra>;
    const { rerender } = render(<div>{extra}</div>);
    expect(screen.getByText("접힌 숫자")).toBeTruthy();

    rerender(<div>{extra}<SceneHead scene="podium" title="랭킹" /></div>);
    expect(screen.queryByText("접힌 숫자")).toBeNull();
    expect(within(panels()[0]).getByText("숫자")).toBeTruthy();

    rerender(<div>{extra}</div>);
    expect(screen.getByText("접힌 숫자")).toBeTruthy();
  });

  it("대화창 안의 내용은 뒤 화면의 단추로 넘어가지 않는다", () => {
    render(
      <>
        <SceneHead scene="podium" title="랭킹" />
        <div role="dialog" aria-label="작품"><PageExtra><span>작품 숫자</span></PageExtra></div>
      </>,
    );
    expect(within(screen.getByRole("dialog")).getByText("작품 숫자")).toBeTruthy();
    expect(screen.queryByRole("button", TRIGGER)).toBeNull();
  });
});

describe("더보기가 있는 머리", () => {
  const more = [{ label: "주소 복사", onSelect: () => undefined }, { label: "인쇄", onSelect: () => undefined }];
  const CLOSE = { name: "소개·소리·숫자 닫기" };

  it("단추를 따로 두지 않고 더보기의 맨 끝 항목이 된다. 담긴 것이 늦게 오면 그때 생긴다", () => {
    const view = (extra: boolean) => (
      <><SceneHead scene="podium" title="랭킹" more={more} />{extra ? <PageExtra><span>숫자</span></PageExtra> : null}</>
    );
    const { rerender } = render(view(false));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["주소 복사", "인쇄"]);

    rerender(view(true));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["주소 복사", "인쇄", "소개·소리·숫자"]);
    expect(document.querySelector(".page-extras__trigger")).toBeNull();
  });

  it("고르면 판이 열려 닫기 단추로 초점이 가고, 닫거나 Esc를 누르면 소리를 멈추고 더보기로 돌아온다", async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(
      <>
        <SceneHead scene="podium" title="랭킹" more={more} />
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <PageExtra><audio /></PageExtra>
      </>,
    );
    const trigger = screen.getByRole("button", { name: "더보기" });
    const leave = [
      () => { fireEvent.click(screen.getByRole("button", CLOSE)); },
      () => { fireEvent.keyDown(screen.getByRole("button", CLOSE), { key: "Escape" }); },
    ];
    for (const [index, act] of leave.entries()) {
      const panel = await openPageExtras();
      const close = screen.getByRole("button", CLOSE);
      expect(document.activeElement).toBe(close);
      expect(close.getAttribute("aria-controls")).toBe(panel.id);
      act();
      expect(panel.dataset.open).toBe("false");
      expect(screen.queryByRole("button", CLOSE)).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(pause).toHaveBeenCalledTimes(index + 1);
    }
  });

  it("담긴 것이 사라지면 항목도 사라진다", () => {
    const view = (extra: boolean) => (
      <><SceneHead scene="podium" title="랭킹" more={more} />{extra ? <PageExtra><span>숫자</span></PageExtra> : null}</>
    );
    const { rerender } = render(view(true));
    expect(pageExtrasItem()).toBeTruthy();
    rerender(view(false));
    expect(screen.queryByRole("menuitem", TRIGGER)).toBeNull();
  });

  it("모바일 더보기에서 닫기 단추를 제거한 뒤 초점을 복원한다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 47.99rem"), media: query,
      addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    render(<><SceneHead scene="podium" title="랭킹" more={more} /><PageExtra><span>숫자</span></PageExtra></>);
    const trigger = screen.getByRole("button", { name: "더보기" });
    fireEvent.click(trigger);
    fireEvent.click(within(screen.getByRole("dialog", { name: "더보기" })).getByRole("button", TRIGGER));
    const close = await screen.findByRole("button", CLOSE);
    close.focus();
    const focus = trigger.focus.bind(trigger);
    // A pending focus scope may reject a focus transfer while the closing control is still mounted.
    const transfer = vi.spyOn(trigger, "focus").mockImplementation((options) => {
      if (!close.isConnected) focus(options);
    });
    fireEvent.click(close);
    expect(close.isConnected).toBe(false);
    expect(transfer).toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it("닫을 때 이미 다른 화면 요소가 초점을 얻었으면 다시 빼앗지 않는다", async () => {
    render(<><SceneHead scene="podium" title="랭킹" more={more} /><PageExtra><span>숫자</span></PageExtra><button type="button">다른 작업</button></>);
    await openPageExtras();
    const outside = screen.getByRole("button", { name: "다른 작업" });
    outside.focus();
    fireEvent.click(screen.getByRole("button", CLOSE));
    expect(screen.queryByRole("button", CLOSE)).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it("모바일 시트에서 연 뒤 닫기 단추가 커밋되자마자 눌러도 초점이 더보기로 돌아온다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width: 47.99rem"), media: query,
      addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    render(
      <>
        <SceneHead scene="podium" title="랭킹" more={more} />
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <PageExtra><audio /></PageExtra>
      </>,
    );
    const moreButton = screen.getByRole("button", { name: "더보기" });
    fireEvent.click(moreButton);
    fireEvent.click(within(screen.getByRole("dialog", { name: "더보기" })).getByRole("button", TRIGGER));
    const close = await screen.findByRole("button", CLOSE);
    fireEvent.click(close);
    expect(screen.queryByRole("button", CLOSE)).toBeNull();
    expect(document.activeElement).toBe(moreButton);
  });

  it("이름표 메뉴와 더보기가 함께 있을 때 열기 단추가 교체되어도 더보기로 초점이 돌아온다", async () => {
    function HeaderWithFilterAndMore({ triggerKey }: { readonly triggerKey: string }) {
      const extras = usePageExtrasMenu();
      return (
        <header>
          <MoreMenu key={`filter-${triggerKey}`} label="거르기" text="거르기" items={[{ label: "전체", onSelect: () => undefined }]} />
          <MoreMenu key={`more-${triggerKey}`} label="더보기" items={extras.append(more)} />
          <PageExtrasDock control={extras.control} inMenu />
        </header>
      );
    }
    const view = (triggerKey: string) => (
      <>
        <HeaderWithFilterAndMore triggerKey={triggerKey} />
        <PageExtra><span>숫자</span></PageExtra>
      </>
    );
    const { rerender } = render(view("a"));
    const opener = screen.getByRole("button", { name: "더보기" });
    opener.focus();
    fireEvent.keyDown(opener, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", TRIGGER));
    await screen.findByRole("button", CLOSE);
    // 열기 당시 트리거를 DOM에서 교체해 폴백 경로를 강제한다.
    rerender(view("b"));
    const replacedMore = screen.getByRole("button", { name: "더보기" });
    fireEvent.click(screen.getByRole("button", CLOSE));
    expect(document.activeElement).toBe(replacedMore);
  });
});

describe("소개 카드와 단추", () => {
  it("머리 없는 화면에서는 카드가 장면이 되고, 딸린 내용이 카드의 단추로 모인다", () => {
    render(<><Card /><PageExtra><span>미리듣기</span></PageExtra></>);
    const card = screen.getByTestId("card");
    expect(screen.getAllByRole("button", TRIGGER)).toHaveLength(1);
    expect(within(panels(card)[0]).getByText("미리듣기")).toBeTruthy();
  });

  it("쪽 머리가 있으면 카드와 딸린 내용이 모두 머리의 단추 하나로 모인다", () => {
    render(<><Card /><PageExtra><span>미리듣기</span></PageExtra><SceneHead scene="brushes" title="브러시" /></>);
    expect(screen.getAllByRole("button", TRIGGER)).toHaveLength(1);
    const [panel] = panels();
    expect(within(panel).getByTestId("card")).toBeTruthy();
    expect(within(panel).getByText("미리듣기")).toBeTruthy();
    expect(document.querySelectorAll(".scene-panel")).toHaveLength(1);
  });

  it("카드를 감싼 내용이 단추 안에 들어가면 카드는 그림 없이 글만 남긴다", () => {
    render(<><SceneHead scene="brushes" title="브러시" /><PageExtra headOnly><Card /></PageExtra></>);
    expect(within(panels()[0]).getByRole("heading", { name: "브러시 시험" })).toBeTruthy();
    expect(document.querySelectorAll(".scene-panel")).toHaveLength(1);
  });

  it("카드가 둘이면 저마다 장면이 되고, 서로의 단추로 들어가지 않는다", () => {
    render(<><Card testId="first" /><Card testId="second" /></>);
    for (const id of ["first", "second"]) {
      expect(within(screen.getByTestId(id)).getByRole("heading", { name: "브러시 시험" })).toBeTruthy();
    }
    expect(screen.getAllByRole("button", TRIGGER)).toHaveLength(2);
  });
});
