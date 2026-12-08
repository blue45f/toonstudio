// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WebtoonPerspectiveGuidePreview } from "./WebtoonPerspectiveGuidePreview";
import { PERSPECTIVE_GUIDES } from "./webtoon-croquis-pose-guide";

afterEach(() => {
  cleanup();
});

describe("WebtoonPerspectiveGuidePreview", () => {
  it("renders a 1-point eye-level horizon, centered vanishing point, and readouts", () => {
    const { container } = render(
      <WebtoonPerspectiveGuidePreview guide={PERSPECTIVE_GUIDES["eye-level"]} />,
    );

    const svg = screen.getByRole("img", { name: "아이레벨 가이드 미리보기" });
    expect(svg.getAttribute("viewBox")).toBe("0 0 160 90");

    const rotatedGroup = svg.querySelector("g[transform]");
    expect(rotatedGroup?.getAttribute("transform")).toBe("rotate(0 80 45)");

    const circles = container.querySelectorAll("circle");
    expect(circles).toHaveLength(1);
    expect(circles[0]?.getAttribute("cx")).toBe("80");
    expect(circles[0]?.getAttribute("cy")).toBe("45");

    expect(screen.getByText("지평선 위치").nextElementSibling?.textContent).toBe("50%");
    expect(screen.getByText("화면 기울기").nextElementSibling?.textContent).toBe("0°");
    expect(screen.getByText("소실점").nextElementSibling?.textContent).toBe("1점");
  });

  it("renders a 2-point dutch-tilt rotation and dual horizontal vanishing points", () => {
    const { container } = render(
      <WebtoonPerspectiveGuidePreview guide={PERSPECTIVE_GUIDES["dutch-tilt"]} />,
    );

    const svg = screen.getByRole("img", { name: "더치 앵글 가이드 미리보기" });
    expect(svg.querySelector("g[transform]")?.getAttribute("transform")).toBe("rotate(-12 80 45)");

    const circles = [...container.querySelectorAll("circle")];
    expect(circles).toHaveLength(2);
    expect(circles.map((circle) => circle.getAttribute("cx"))).toEqual(["12", "148"]);
    expect(circles.map((circle) => circle.getAttribute("cy"))).toEqual(["45", "45"]);

    expect(screen.getByText("화면 기울기").nextElementSibling?.textContent).toBe("-12°");
    expect(screen.getByText("소실점").nextElementSibling?.textContent).toBe("2점");
  });

  it("places the 3rd vertical vanishing point opposite the horizon in 3-point low/high angles", () => {
    const { container, rerender } = render(
      <WebtoonPerspectiveGuidePreview guide={PERSPECTIVE_GUIDES["low-angle"]} />,
    );

    expect(screen.getByRole("img", { name: "로우앵글 가이드 미리보기" })).toBeTruthy();
    let circles = [...container.querySelectorAll("circle")];
    expect(circles).toHaveLength(3);
    expect(circles[2]?.getAttribute("cx")).toBe("80");
    expect(circles[2]?.getAttribute("cy")).toBe("4");
    expect(screen.getByText("지평선 위치").nextElementSibling?.textContent).toBe("80%");
    expect(screen.getByText("소실점").nextElementSibling?.textContent).toBe("3점");

    rerender(<WebtoonPerspectiveGuidePreview guide={PERSPECTIVE_GUIDES["high-angle"]} />);
    expect(screen.getByRole("img", { name: "하이앵글 부감 가이드 미리보기" })).toBeTruthy();
    circles = [...container.querySelectorAll("circle")];
    expect(circles).toHaveLength(3);
    expect(circles[2]?.getAttribute("cx")).toBe("80");
    expect(circles[2]?.getAttribute("cy")).toBe("86");
    expect(screen.getByText("지평선 위치").nextElementSibling?.textContent).toBe("20%");
  });
});
