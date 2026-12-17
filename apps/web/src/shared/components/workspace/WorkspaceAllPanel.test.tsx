// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { WorkspaceAllPanel } from "./WorkspaceAllPanel";

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => cleanup());

function openAt(pathname: string) {
  render(<MemoryRouter initialEntries={[pathname]}><WorkspaceAllPanel current={false} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "전체" }));
  return screen.getByRole("dialog", { name: "전체" });
}

describe("레일 아래 '전체'", () => {
  it("예전 제작·작업실 바로가기 목적지를 그림 칸 다섯으로 담고, 모든 기능·도움말·베타 안내에 닿는다", () => {
    const dialog = openAt("/home");
    const tiles = within(dialog).getByRole("group", { name: "만들기" });
    expect(within(tiles).getAllByRole("link").map((link) => [link.textContent?.trim(), link.getAttribute("href")])).toEqual([
      ["작품 시작", "/create"],
      ["배경·3D", "/studio/bg3d"],
      ["캐릭터", "/studio/assets/characters/new"],
      ["가상 스튜디오", "/studio/space"],
      ["검수·내보내기", "/studio/publish"],
    ]);
    expect(within(dialog).getByRole("link", { name: "모든 기능" }).getAttribute("href")).toBe("/sitemap");
    expect(within(dialog).getByRole("link", { name: "도움말" }).getAttribute("href")).toBe("/help");
    expect(within(dialog).getByRole("button", { name: "베타 안내" })).toBeTruthy();
  });

  it("지금 작품 맥락(?project=)을 배경·3D와 캐릭터로 넘긴다", () => {
    const dialog = openAt("/studio/p/project%201/space");
    expect(within(dialog).getByRole("link", { name: "배경·3D" }).getAttribute("href")).toBe("/studio/bg3d?project=project+1");
    expect(within(dialog).getByRole("link", { name: "캐릭터" }).getAttribute("href")).toBe("/studio/assets/characters/new?project=project+1");
  });

  it("그림 칸을 고르면 판을 닫는다", () => {
    const dialog = openAt("/home");
    fireEvent.click(within(dialog).getByRole("link", { name: "작품 시작" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
