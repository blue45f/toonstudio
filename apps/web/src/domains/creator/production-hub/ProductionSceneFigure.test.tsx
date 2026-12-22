// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionEpisodeShelf } from "./ProductionEpisodeShelf";
import { ProductionSceneFigure } from "./ProductionSceneFigure";

afterEach(cleanup);

describe("자료가 없는 제작 화면의 그림", () => {
  it("장면 이름에 맞는 그림과 읽을 수 있는 설명을 단다", () => {
    render(<ProductionSceneFigure scene="planboard">남은 작업이 없어요</ProductionSceneFigure>);
    expect(screen.getByRole("img", { name: "긴 탁자에서 계획을 짜는 작가" }).getAttribute("src")).toContain("/planboard.webp");
    expect(screen.getByText("남은 작업이 없어요")).toBeTruthy();
  });

  it("회차가 하나도 없으면 회차 선반 자리에 그림이 선다", () => {
    render(<ProductionEpisodeShelf rows={[]} onOpen={vi.fn()} />);
    expect(screen.getByRole("img").getAttribute("src")).toContain("/compartment.webp");
    expect(screen.getByRole("status").textContent).toContain("여기에 맞는 회차가 없어요");
  });
});
