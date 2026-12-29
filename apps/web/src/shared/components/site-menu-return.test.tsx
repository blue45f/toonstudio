// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StrictMode, useCallback, useEffect, useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";

import { rememberMenuItem, takeMenuReturn, useSiteMenuReturn } from "./site-menu-return";

const selected = { group: null, query: "포즈", expanded: true, itemId: "poser" };
const initial = { usr: { page: "works" }, key: "browse", idx: 3 };

function menuLink(query = selected.query) {
  window.history.replaceState(initial, "");
  const { getByRole } = render(
    <div data-site-menu-panel="true">
      <a href="/studio/poser" onClick={(event) => {
        rememberMenuItem(event, { ...selected, query });
        event.preventDefault();
      }}>포즈 잡기</a>
    </div>,
  );
  const link = getByRole("link");
  link.parentElement!.scrollTop = 122;
  return link;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "");
});

describe("메뉴에서 방문한 화면에서 돌아오기", () => {
  it("출발 주소와 라우터 상태를 바꾸지 않고 마지막 검색과 위치만 한 번 복구한다", () => {
    const link = menuLink();
    const url = window.location.href;
    fireEvent.click(link);
    expect(window.location.href).toBe(url);
    expect(takeMenuReturn()).toEqual({ ...selected, top: 122 });
    expect(takeMenuReturn()).toBeNull();
    expect(window.history.state).toEqual(initial);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])(
    "새 탭 등 다른 창으로 이동하면 돌아올 메뉴를 바꾸지 않는다 %o", (options) => {
      fireEvent.click(menuLink(), options);
      expect(window.history.state).toEqual(initial);
    },
  );

  it("지나치게 긴 검색어는 보관하지 않는다", () => {
    fireEvent.click(menuLink("가".repeat(101)));
    expect(window.history.state).toEqual(initial);
  });

  it.each([{ top: -1 }, { query: 3 }, { itemId: null }, { expanded: "on" }, { top: Infinity }])(
    "잘못된 복귀 정보는 버리고 현재 화면과 라우터 상태를 보존한다 %o", (override) => {
      window.history.replaceState({ ...initial, toonstudioMenuReturn: { ...selected, top: 0, ...override } }, "");
      expect(takeMenuReturn()).toBeNull();
      expect(window.history.state).toEqual(initial);
    },
  );

  it("이력 쓰기가 제한돼도 원래 링크를 사용할 수 있다", () => {
    const link = menuLink();
    vi.spyOn(window.history, "replaceState").mockImplementation(() => { throw new DOMException(); });
    expect(() => fireEvent.click(link)).not.toThrow();
    expect(takeMenuReturn()).toBeNull();
  });
});

function MenuHost() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  const show = useCallback(() => setOpen(true), []);
  const item = useSiteMenuReturn(open, show);
  return open
    ? <button type="button" onClick={() => setOpen(false)}>{item?.query}</button>
    : <button type="button" onClick={show}>메뉴 열기</button>;
}

it("작업실에서 전체 문서를 다시 여는 경우에도 돌아온 검색어를 한 번만 사용한다", async () => {
  fireEvent.click(menuLink());
  cleanup();
  render(<StrictMode><MemoryRouter><MenuHost /></MemoryRouter></StrictMode>);
  await waitFor(() => expect(screen.getByRole("button").textContent).toBe("포즈"));
  expect(takeMenuReturn()).toBeNull();
  fireEvent.click(screen.getByRole("button"));
  fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
  expect(screen.getByRole("button").textContent).toBe("");
});
