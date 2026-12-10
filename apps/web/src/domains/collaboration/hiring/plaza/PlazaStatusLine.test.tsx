// @vitest-environment jsdom
/**
 * 상태 줄 [⋯] 메뉴: 광장 명소 넷(바닥의 명소와 같은 일)이 키보드·낭독기 길로 들어 있고,
 * 열면 첫 항목에 초점, 위·아래 화살표로 옮기며, Escape는 여는 단추로 초점을 돌린다.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaStatusLine } from "./PlazaStatusLine";
import { resetPlazaStageStore, usePlazaStageStore } from "./avatar/plaza-stage-store";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";

function renderLine() {
  const onOpenClass = vi.fn();
  render(<PlazaStatusLine liveness="live" peopleCount={0} postsCount={0} asOfMs={null} onReload={vi.fn()} showExampleButton={false} onExampleOn={vi.fn()} onOpenClass={onOpenClass} />);
  return { onOpenClass, trigger: document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]') as HTMLButtonElement };
}

beforeEach(() => {
  resetPlazaStore();
  resetPlazaStageStore();
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("상태 줄 [⋯] 메뉴", () => {
  it("명소 넷과 수업 보드가 메뉴 항목이고, 면접실은 문서를 다시 불러오지 않는 링크다", () => {
    const { trigger } = renderLine();
    fireEvent.click(trigger);
    const names = screen.getAllByRole("menuitem").map((item) => item.textContent?.trim());
    expect(names).toEqual(["모집 보기", "광장 대화", "요청 팁", "면접실", "수업용 합평 보드"]);
    expect(screen.getByRole("menuitem", { name: "면접실" }).getAttribute("href")).toBe("/team/recruiting?panel=rooms");
  });

  it("열면 첫 항목에 초점, 아래·위 화살표로 옮기고, Escape는 여는 단추로 돌아간다", () => {
    const { trigger } = renderLine();
    fireEvent.click(trigger);
    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "ArrowUp" });
    fireEvent.keyDown(items[0], { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("모집 보기 → 모집 목록, 요청 팁 → 팁 카드(메뉴는 닫힌다)", () => {
    const { trigger } = renderLine();
    usePlazaStore.getState().setPaneTab("talk");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "모집 보기" }));
    expect(usePlazaStore.getState().paneTab).toBe("posts");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "요청 팁" }));
    expect(usePlazaStageStore.getState().tipOpen).toBe(true);
  });

  it("영어 모드에서 메뉴에 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { trigger } = renderLine();
    fireEvent.click(trigger);
    expect(screen.getByRole("menu").textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
