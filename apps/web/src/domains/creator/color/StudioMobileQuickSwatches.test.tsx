// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioMobileQuickSwatches } from "./StudioMobileQuickSwatches";
import { WEBTOON_SWATCH_SECTIONS } from "./webtoon-swatch-sections";

const history = vi.hoisted(() => ({ colors: [] as string[], rememberColor: vi.fn() }));
vi.mock("./useStudioSharedColorHistory", () => ({ useStudioSharedColorHistory: () => history }));

beforeEach(() => { history.colors = []; history.rememberColor.mockClear(); });
afterEach(cleanup);

describe("폰 색 창의 바로 고르는 색", () => {
  it("넓은 화면과 같은 자료에서 18색을 보이고, 한 번 누르면 색을 바꾸고 최근 색에 남긴다", () => {
    const onPick = vi.fn();
    render(<StudioMobileQuickSwatches color="#111111" onPick={onPick} />);
    const shared = WEBTOON_SWATCH_SECTIONS.flatMap((section) => [...section.swatches] as string[]);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(18);
    for (const button of buttons) expect(shared).toContain(/#[0-9a-f]{6}/u.exec(button.getAttribute("aria-label") ?? "")?.[0]);
    expect(screen.getByRole("button", { pressed: true }).getAttribute("aria-label")).toBe("색상 #111111 선택");
    fireEvent.click(screen.getByRole("button", { name: "색상 #e11d48 선택" }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("#e11d48");
    expect(history.rememberColor).toHaveBeenCalledExactlyOnceWith("#e11d48");
  });

  it("최근 쓴 색은 맨 앞 줄에 두되, 아래에 이미 있는 색은 되풀이하지 않는다", () => {
    history.colors = ["#E11D48", "#123456", "#123456", "#abcdef"];
    render(<StudioMobileQuickSwatches color="#123456" onPick={vi.fn()} />);
    const rows = screen.getAllByRole("group");
    expect(rows[0]?.getAttribute("aria-label")).toBe("최근 쓴 색");
    expect(within(rows[0] as HTMLElement).getAllByRole("button").map((button) => button.getAttribute("aria-label")))
      .toEqual(["색상 #123456 선택", "색상 #abcdef 선택"]);
  });
});
