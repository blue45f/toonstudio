// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RANK_AXES, type RankAxis, type RankPeriod } from "@/shared/lib/ranking";
import { RankingPeriodSelect, RankingPrimaryControls } from "./ranking-primary-controls";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);

function Controls({ initialAxis = "popular", filterCount = 0 }: { initialAxis?: RankAxis; filterCount?: number }) {
  const [axis, setAxis] = useState<RankAxis>(initialAxis);
  const [period, setPeriod] = useState<RankPeriod>("weekly");
  const [open, setOpen] = useState(false);
  return <>
    <RankingPrimaryControls axis={axis} onAxisChange={setAxis}
      filtersOpen={open} filterCount={filterCount} onToggleFilters={() => setOpen((value) => !value)} />
    {open ? <RankingPeriodSelect period={period} onPeriodChange={setPeriod} /> : null}
  </>;
}
const axisButton = () => screen.getByRole("button", { name: /랭킹 기준/u });
function openAxes() {
  fireEvent.keyDown(axisButton(), { key: "Enter" });
  return screen.getAllByRole("menuitemcheckbox");
}
const checked = (items: readonly HTMLElement[]) => items.filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);

describe("랭킹 1차 조건줄", () => {
  it("기준과 거르기 둘만 밖에 두고 여덟 기준은 그림판에서 고른다", () => {
    render(<Controls />);
    const controls = screen.getByRole("region", { name: "랭킹 조건" });
    expect(within(controls).getAllByRole("button")).toHaveLength(2);
    expect(within(controls).queryAllByRole("combobox")).toHaveLength(0);
    expect(axisButton().textContent).toBe("실시간 인기");
    const axes = openAxes();
    expect(axes.map((item) => item.textContent)).toEqual(RANK_AXES.map((entry) => entry.label));
    expect(checked(axes)).toEqual(["실시간 인기"]);
    const pictures = axes.map((item) => item.querySelector("img")?.getAttribute("src"));
    expect(pictures.every(Boolean)).toBe(true);
    expect(new Set(pictures).size).toBe(RANK_AXES.length);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "평점 명작" }));
    expect(axisButton().textContent).toBe("평점 명작");
    expect(checked(openAxes())).toEqual(["평점 명작"]);
  });

  it("주소로 들어온 뒤쪽 기준도 이름표에 적히고 다른 기준으로 바뀐다", () => {
    render(<Controls initialAxis="completed" />);
    const label = (key: RankAxis) => RANK_AXES.find((entry) => entry.key === key)?.label ?? "";
    expect(axisButton().textContent).toBe(label("completed"));
    openAxes();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: label("hidden") }));
    expect(axisButton().textContent).toBe(label("hidden"));
  });

  it("기간 선택과 거르기 반복 토글이 서로 보존되고, 고른 거르기가 있을 때만 개수가 나온다", () => {
    const view = render(<Controls />);
    const filter = screen.getByRole("button", { name: /거르기/u });
    expect(screen.queryByRole("combobox", { name: "랭킹 기간" })).toBeNull();
    fireEvent.click(filter);
    fireEvent.change(screen.getByRole("combobox", { name: "랭킹 기간" }), { target: { value: "monthly" } });
    fireEvent.click(filter);
    expect(filter.textContent).toBe("거르기");
    expect(filter.getAttribute("aria-controls")).toBe("ranking-client-filters");
    for (let index = 0; index < 3; index += 1) {
      fireEvent.click(filter); expect(filter.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(filter); expect(filter.getAttribute("aria-expanded")).toBe("false");
    }
    view.rerender(<Controls filterCount={2} />);
    expect(filter.textContent).toBe("거르기2");
    fireEvent.click(filter);
    const period = screen.getByRole("combobox", { name: "랭킹 기간" });
    expect(period instanceof HTMLSelectElement && period.value).toBe("monthly");
  });
});
