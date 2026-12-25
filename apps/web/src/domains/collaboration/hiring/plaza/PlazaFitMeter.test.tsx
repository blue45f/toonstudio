// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaFitMeter } from "./PlazaFitMeter";
import type { PlazaFit } from "./plaza-types";

const FIT: PlazaFit = { role: "fits", genre: "unknown", tools: "partly", budget: "no", invitable: true, reasons: [], rank: 0 };

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("PlazaFitMeter", () => {
  it("받은 축만 그리고 sr 문장도 그 축만 읽는다", () => {
    const { container } = render(<PlazaFitMeter fit={FIT} axes={["role", "tools", "budget"]} />);
    const cells = container.querySelector("[data-plaza-meter-cells]");
    expect(cells?.getAttribute("aria-hidden")).toBe("true");
    expect(cells?.querySelectorAll("svg")).toHaveLength(3);
    const sr = container.querySelector(".sr-only")?.textContent ?? "";
    expect(sr).toBe("직군 맞음, 도구 조금 맞음, 예산 안 맞음");
    expect(sr).not.toContain("장르");
    expect(container.querySelector("[data-plaza-fit-meter]")?.getAttribute("title")).toBe(sr);
  });

  it("단계마다 다른 모양을 그린다", () => {
    const { container } = render(<PlazaFitMeter fit={FIT} axes={["role", "genre", "tools", "budget"]} />);
    const levels = [...container.querySelectorAll("[data-plaza-meter-level]")].map((n) => n.getAttribute("data-plaza-meter-level"));
    expect(levels).toEqual(["fits", "unknown", "partly", "no"]);
  });

  it("영어 모드에서는 한글이 없다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<PlazaFitMeter fit={FIT} axes={["role", "genre"]} />);
    expect(container.textContent).toBe("Role fits, Genre unknown");
    expect(/[가-힣]/.test(container.innerHTML)).toBe(false);
  });

  it("맞는 축 수에 따라 의미 색(good/accent/warn)을 채우고 '점'을 쓰지 않는다", () => {
    const threeFits: PlazaFit = { role: "fits", genre: "fits", tools: "fits", budget: "partly", invitable: true, reasons: [], rank: 0 };
    const twoFits: PlazaFit = { role: "fits", genre: "unknown", tools: "fits", budget: "partly", invitable: true, reasons: [], rank: 0 };
    const oneFit: PlazaFit = { role: "fits", genre: "no", tools: "partly", budget: "no", invitable: true, reasons: [], rank: 0 };

    const a = render(<PlazaFitMeter fit={threeFits} axes={["role", "genre", "tools", "budget"]} />);
    expect((a.container.querySelector("[data-plaza-meter-level='fits'] rect") as SVGRectElement | null)?.style.fill).toBe("var(--color-good)");
    expect(a.container.textContent).not.toContain("점");
    a.unmount();

    const b = render(<PlazaFitMeter fit={twoFits} axes={["role", "tools", "budget"]} />);
    expect((b.container.querySelector("[data-plaza-meter-level='fits'] rect") as SVGRectElement | null)?.style.fill).toBe("var(--color-accent)");
    expect(b.container.textContent).not.toContain("점");
    b.unmount();

    const c = render(<PlazaFitMeter fit={oneFit} axes={["role", "genre", "tools", "budget"]} />);
    expect((c.container.querySelector("[data-plaza-meter-level='fits'] rect") as SVGRectElement | null)?.style.fill).toBe("var(--color-warn)");
    expect(c.container.textContent).not.toContain("점");
  });

  it("축이 없으면 아무것도 그리지 않는다", () => {
    const { container } = render(<PlazaFitMeter fit={FIT} axes={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
