// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RatingInline, Stars } from "./stars";

afterEach(cleanup);

describe("Stars", () => {
  it("별점 4.2를 별 5개와 숫자로 보여준다", () => {
    const { container } = render(<Stars value={4.2} />);
    expect(container.querySelectorAll("svg")).toHaveLength(10);
    expect(container.firstElementChild?.getAttribute("aria-label")).toBe("별점 4.2 / 5");
  });
});

describe("RatingInline", () => {
  it("실수집 별점은 별과 숫자와 평가 수를 보여준다", () => {
    const { container } = render(<RatingInline value={4.7} count={1820} />);
    expect(container.querySelectorAll("svg")).toHaveLength(10);
    expect(screen.getByText("4.7")).toBeTruthy();
    expect(screen.getByText("(1,820)")).toBeTruthy();
  });

  it("합성 지표(estimated)면 별을 보여주지 않고 별점 정보 없음을 표기한다", () => {
    const { container } = render(<RatingInline value={4.2} count={300} estimated />);
    expect(container.querySelectorAll("svg")).toHaveLength(0);
    expect(screen.getByText("별점 정보가 없어요")).toBeTruthy();
    expect(screen.queryByText("4.2")).toBeNull();
    expect(screen.queryByText(/300/)).toBeNull();
  });
});
