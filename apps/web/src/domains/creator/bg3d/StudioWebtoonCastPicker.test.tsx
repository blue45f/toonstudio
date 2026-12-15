// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioWebtoonCastPicker } from "./StudioWebtoonCastPicker";
import { isStudioBg3dReservedKeyEvent } from "./studio-bg3d-scene-keyboard";
import { WEBTOON_STAGE_CAST, webtoonStageModel, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";

import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function setup() {
  const change = vi.fn<(cast: WebtoonStageCast | null) => void>();
  function Managed() {
    const [cast, setCast] = useState<WebtoonStageCast | null>(null);
    return <StudioWebtoonCastPicker cast={cast} profile="mobile" busy={false}
      onChange={next => { setCast(next); change(next); }} />;
  }
  render(<Managed />);
  const toggle = screen.getByRole("button", { name: "출연 인물 바꾸기" });
  expect(document.querySelectorAll("img")).toHaveLength(0);
  fireEvent.click(toggle);
  return { change, toggle, row: screen.getByRole("toolbar"), search: screen.getByRole<HTMLInputElement>("searchbox") };
}

describe("웹툰 장면 배역 선택", () => {
  it("오른쪽 카드로 인물을 바꿔도 왼쪽 추천 상대는 겹치지 않고 두 선택 상자와 일치한다", () => {
    const { change, row, search } = setup();
    fireEvent.click(screen.getByRole("button", { name: "카드로 오른쪽 인물 고르기" }));
    expect(screen.getByRole("toolbar", { name: "오른쪽 인물 카드" })).toBe(row);
    fireEvent.change(search, { target: { value: "HÁJUN 184cm 제복" } });
    fireEvent.click(within(row).getByRole("button", { name: /하준 184 cm/u }));
    expect(change).toHaveBeenLastCalledWith(["miryeo", "hajun"]);
    expect(search.value).toBe("");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "왼쪽 인물" }).value).toBe("miryeo");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "오른쪽 인물" }).value).toBe("hajun");
    fireEvent.change(search, { target: { value: "미려" } });
    const occupied = within(row).getByRole("button", { name: /미려 169 cm 왼쪽/u });
    expect(occupied.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(occupied);
    expect(change).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "자리 바꾸기" }));
    expect(change).toHaveBeenLastCalledWith(["hajun", "miryeo"]);
    expect(search.value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "추천으로 복원" }));
    expect(change).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("toolbar", { name: "왼쪽 인물 카드" })).toBe(row);
  });

  it("검색어 입력 중에는 한글 조합을 존중하고 검색 해제와 접기를 구분한다", () => {
    const { change, search, toggle, row } = setup();
    fireEvent.change(search, { target: { value: "없는 배역" } });
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
    expect(within(row).getByText(/일치하는 인물이 없어요/u)).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape", isComposing: true });
    expect(search.value).toBe("없는 배역");
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "서 윤 cardigan 165" } });
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(change).not.toHaveBeenCalled();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(change).toHaveBeenLastCalledWith(["seoyun", "dojin"]);
    fireEvent.keyDown(search, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("한 줄씩 넘기면 모든 배역의 실제 얼굴, 이름, 키가 선택 상자 순서대로 한 번씩 보인다", () => {
    const { row, change } = setup();
    const next = screen.getByRole<HTMLButtonElement>("button", { name: "다음 인물 보기" });
    let offset = 0;
    while (offset < WEBTOON_STAGE_CAST.length) {
      const cards = within(row).getAllByRole("button");
      expect(document.querySelectorAll("img")).toHaveLength(cards.length);
      for (const card of cards) {
        const entry = webtoonStageModel(WEBTOON_STAGE_CAST[offset++], "mobile");
        expect(card.querySelector("img")?.getAttribute("src")).toBe(entry.thumbnailUrl);
        expect(card.textContent).toContain(entry.labelKo);
        expect(card.textContent).toContain(`${Math.round((entry.defaultHeightMeters ?? 0) * 100)} cm`);
      }
      expect(next.disabled).toBe(offset === WEBTOON_STAGE_CAST.length);
      if (!next.disabled) fireEvent.click(next);
    }
    expect(change).not.toHaveBeenCalled();
  });

  it("카드 조작 중 장면의 삭제 단축키를 막고 기본 선택 상자의 Esc를 존중한다", () => {
    const { row, toggle } = setup();
    const key = new KeyboardEvent("keydown", { key: "Delete", bubbles: true });
    fireEvent(within(row).getAllByRole("button")[0], key);
    expect(isStudioBg3dReservedKeyEvent(key)).toBe(true);
    const select = screen.getByRole("combobox", { name: "왼쪽 인물" });
    expect(fireEvent.keyDown(select, { key: "Escape" })).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(row, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("화살표와 처음·끝 이동은 배역을 확정하지 않고 보이는 카드에만 초점을 둔다", () => {
    const { change, row, search } = setup();
    const cards = () => within(row).getAllByRole("button");
    const focused = () => within(row).getAllByRole("button").filter(button => button.tabIndex === 0);
    expect(cards().length).toBeLessThan(WEBTOON_STAGE_CAST.length);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(cards()[0]);
    fireEvent.keyDown(cards()[0], { key: "End" });
    const last = WEBTOON_STAGE_CAST.at(-1);
    if (!last) throw new Error("배역 목록 누락");
    const end = cards().at(-1);
    expect(end?.textContent).toContain(webtoonStageModel(last, "mobile").labelKo);
    expect(document.activeElement).toBe(end);
    expect(focused()).toEqual([end]);
    fireEvent.keyDown(row, { key: "Home" });
    expect(document.activeElement).toBe(cards()[0]);
    fireEvent.keyDown(row, { key: "ArrowRight" });
    expect(document.activeElement).toBe(cards()[1]);
    fireEvent.keyDown(row, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(cards()[0]);
    expect(change).not.toHaveBeenCalled();
  });

  it("세로 스크롤과 두 손가락 조작을 가로 넘기기로 처리하지 않는다", () => {
    const { row, change } = setup();
    const swipe = (x: number, y: number, count = 1) => {
      fireEvent.touchStart(row, { touches: Array.from({ length: count }, () => ({ clientX: 180, clientY: 100 })) });
      fireEvent.touchEnd(row, { changedTouches: [{ clientX: x, clientY: y }] });
    };
    const first = row.textContent;
    swipe(105, 245);
    swipe(84, 105, 2);
    expect(row.textContent).toBe(first);
    swipe(72, 95);
    expect(row.textContent).not.toBe(first);
    swipe(252, 100);
    expect(row.textContent).toBe(first);
    expect(change).not.toHaveBeenCalled();
  });

  it("영어로 바꿔도 한글로 찾을 수 있고 사진 실패와 작업 잠금 중에도 인물 정보를 유지한다", () => {
    useI18n.getState().setLang("en");
    const change = vi.fn();
    const view = (busy: boolean) => <StudioWebtoonCastPicker cast={["seoyun", "dojin"]} profile="desktop" busy={busy} onChange={change} />;
    const { rerender } = render(view(false));
    fireEvent.click(screen.getByRole("button", { name: "Change cast" }));
    const search = screen.getByRole("searchbox", { name: "Search characters for a role" });
    fireEvent.change(search, { target: { value: "카디건 165" } });
    const row = screen.getByRole("toolbar", { name: "Left character cards" });
    const actor = within(row).getByRole("button", { name: /Seoyun 165 cm/u });
    const img = actor.querySelector("img");
    if (!img) throw new Error("배역 썸네일 누락");
    fireEvent.error(img);
    expect(actor.querySelector("img")).toBeNull();
    expect(actor.textContent).toContain("Seoyun");
    rerender(view(true));
    for (const control of [...screen.getAllByRole("button"), ...screen.getAllByRole("combobox"), search]) {
      expect(control.hasAttribute("disabled")).toBe(true);
    }
    expect(change).not.toHaveBeenCalled();
  });
});
