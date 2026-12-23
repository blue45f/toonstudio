// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchExamples } from "./SearchExamples";

function Harness({ onSubmit = () => undefined, onPick = () => undefined }: { onSubmit?: (q: string) => void; onPick?: (q: string) => void }) {
  const [q, setQ] = useState("");
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSubmit(q); }}>
      <SearchExamples filled={q.trim().length > 0} submitLabel="찾기"
        examples={["달", "화성", "성운"].map((label) => ({ label, onPick: () => { setQ(label); onPick(label); } }))}>
        <input type="search" aria-label="자료 검색" value={q} onChange={(event) => setQ(event.target.value)} />
      </SearchExamples>
      <button type="button">바깥</button>
    </form>
  );
}
const list = () => screen.queryByRole("group", { name: "추천 검색어" });
const example = (name: string) => screen.getByRole("button", { name });

afterEach(cleanup);

describe("SearchExamples", () => {
  it("예시는 빈 칸에 초점이 있을 때만, 찾기는 글이 있을 때만 보인다", () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    const input = screen.getByRole("searchbox");
    expect(list()).toBeNull();
    expect(screen.queryByRole("button", { name: "찾기" })).toBeNull();

    fireEvent.focus(input);
    expect(list()).toBeTruthy();
    fireEvent.change(input, { target: { value: "토성" } });
    expect(list()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "찾기" }));
    expect(onSubmit).toHaveBeenCalledWith("토성");

    fireEvent.change(input, { target: { value: "" } });
    expect(list()).toBeTruthy();
    fireEvent.blur(input, { relatedTarget: screen.getByRole("button", { name: "바깥" }) });
    expect(list()).toBeNull();
  });

  it("아래 화살표로 들어가 돌고, 위 화살표와 Esc로 칸에 돌아온다", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const input = screen.getByRole("searchbox");
    act(() => input.focus());
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(document.activeElement).toBe(example("달"));
    fireEvent.keyDown(example("달"), { key: "End" });
    expect(document.activeElement).toBe(example("성운"));
    fireEvent.keyDown(example("성운"), { key: "ArrowDown" });
    fireEvent.keyDown(example("달"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: "Escape" });
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(list()).toBeTruthy();

    fireEvent.click(example("화성"));
    expect(onPick).toHaveBeenCalledWith("화성");
    expect(input).toHaveProperty("value", "화성");
    expect(document.activeElement).toBe(input);
    expect(list()).toBeNull();
  });

  it("손가락 화면에서는 눌러 고를 때만 자판을 내리고, 키보드로 고르면 초점이 칸에 남는다", () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)" })) as typeof window.matchMedia;
    try {
      render(<Harness />);
      const input = screen.getByRole("searchbox");
      act(() => input.focus());
      fireEvent.keyDown(input, { key: "ArrowDown" });
      // 단추에서 Enter를 치면 브라우저는 detail이 0인 click을 낸다.
      fireEvent.click(example("달"), { detail: 0 });
      expect(input).toHaveProperty("value", "달");
      expect(document.activeElement).toBe(input);

      fireEvent.change(input, { target: { value: "" } });
      fireEvent.keyDown(input, { key: "ArrowDown" });
      fireEvent.click(example("화성"), { detail: 1 });
      expect(input).toHaveProperty("value", "화성");
      expect(document.activeElement).not.toBe(input);
    } finally {
      window.matchMedia = original;
    }
  });
});
