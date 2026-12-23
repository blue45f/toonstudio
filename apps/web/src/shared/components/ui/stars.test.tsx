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

  it("목록용(xs)은 별 하나와 숫자로 줄이고 읽는 이름을 남긴다", () => {
    const { container } = render(<RatingInline value={4.7} size="xs" />);
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    expect(container.textContent).toBe("별점 4.7");
  });

  it("합성 지표(estimated)면 별도 숫자도 빈말도 그리지 않는다", () => {
    const { container } = render(<RatingInline value={4.2} count={300} estimated />);
    expect(container.childElementCount).toBe(0);
    expect(container.textContent).toBe("");
  });
});
