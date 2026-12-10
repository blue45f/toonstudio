// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InkBarMultiples } from "@/shared/components/manuscript/chart/InkBarMultiples";
import { SpectrumSplitBar } from "@/shared/components/manuscript/chart/SpectrumSplitBar";

import { DistributionBars, GenreSpectrum, MeterBar } from "./spectrum-bar";

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PLATE_LINE = /(stroke|color|border(-\w+)?-color|outline-color)\s*[:=]\s*["']?var\(--print-(plate|sketch)/u;

describe("GenreSpectrum — 장르 띠", () => {
  it("장르가 없으면 아무것도 그리지 않는다(지어낸 장르 0)", () => {
    const { container } = render(<GenreSpectrum genres={[]} height={8} />);
    expect(container.innerHTML).toBe("");
    const blank = render(<GenreSpectrum genres={["  "]} interactive label="장르" />);
    expect(blank.container.innerHTML).toBe("");
  });

  it("6px 이상이면 칸 안에 구간 이름이 찍히고 값(지어낸 몫)은 싣지 않는다", () => {
    const { container } = render(<GenreSpectrum genres={["판타지", "로맨스"]} height={8} />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("aria-label")).toBe("장르: 판타지, 로맨스");
    expect(container.textContent).toContain("판타지");
    expect(container.textContent).not.toMatch(/\d/u);
  });

  it("가는 띠는 장르 수만큼 구간(먹 · 판 · 옅은 판)", () => {
    const { container } = render(<GenreSpectrum genres={["판타지", "로맨스", "액션", "개그"]} height={3} />);
    expect([...container.querySelectorAll(".ink-tape > i")].map((n) => n.getAttribute("data-fill"))).toEqual(["ink", "plate", "tint", "ink"]);
  });

  it("interactive 슬라이더: 화살표·End 로 구간을 옮기면 값 글자가 바뀐다", () => {
    render(<GenreSpectrum genres={["판타지", "로맨스", "액션"]} interactive label="장르 띠" />);
    const slider = screen.getByRole("slider", { name: "장르 띠" });
    expect(slider.getAttribute("aria-valuetext")).toBe("판타지");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider.getAttribute("aria-valuetext")).toBe("로맨스");
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuenow")).toBe("2");
    expect(slider.textContent).toContain("액션");
  });
});

describe("DistributionBars — 도표 판 안의 작은 배수 막대", () => {
  it("figure 판(article 아님) · 표 대안의 값 = 그림의 값 · raw 색 0", () => {
    const { container } = render(<DistributionBars dist={[2, 3, 15, 40, 40]} stamp="estimate" />);
    expect(container.querySelector("article")).toBeNull();
    expect(container.querySelector("figure.ms-sheet")).not.toBeNull();
    const drawn = [...container.querySelectorAll(".ink-bars__val")].map((n) => n.textContent);
    const tabled = [...container.querySelectorAll(".ink-chart__table tbody tr")].map((tr) => tr.querySelector("td")?.textContent);
    expect(drawn).toEqual(["40%", "40%", "15%", "3%", "2%"]);
    expect(tabled).toEqual(drawn);
    expect([...container.querySelectorAll(".ink-chart__table tbody th")].map((n) => n.textContent)).toEqual(["5", "4", "3", "2", "1"]);
    expect(container.innerHTML).not.toContain("oklch(");
    expect(container.textContent).toContain("추정");
  });

  it("표로 보기는 <details> 없이 단추(aria-expanded) + hidden 표 — 소비 화면의 details 안에서도 중첩 0", () => {
    const { container } = render(
      <details open>
        <summary>관련</summary>
        <DistributionBars dist={[2, 3, 15, 40, 40]} />
      </details>,
    );
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    const toggle = screen.getByRole("button", { name: "표로 보기" });
    const table = container.querySelector(".ink-chart__table table");
    expect(toggle.getAttribute("aria-controls")).toBe(table?.id);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(table?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(table?.hasAttribute("hidden")).toBe(false);
    expect(screen.getByRole("table")).toBe(table);
  });

  it("가장 많은 점수 하나만 판 망점, 나머지는 먹 · 판 색 선 0", () => {
    const { container } = render(<DistributionBars dist={[1, 1, 1, 6, 2]} />);
    const bars = [...container.querySelectorAll(".ink-bars__bar")];
    const plated = bars.filter((bar) => /url\(#.*-p4\)/u.test(bar.getAttribute("fill") ?? ""));
    expect(plated).toHaveLength(1);
    expect(plated[0]?.getAttribute("data-strong")).toBe("true");
    expect(bars.filter((bar) => bar.getAttribute("fill") === "currentColor")).toHaveLength(4);
    expect(container.innerHTML).not.toMatch(PLATE_LINE);
  });

  it("마크 12개 이하면 막대마다 초점(tabindex 0)", () => {
    const { container } = render(<DistributionBars dist={[0, 0, 0, 0, 0]} />);
    expect(container.querySelectorAll('.ink-bars__mark[tabindex="0"]')).toHaveLength(5);
    // 합이 0 이면 막대 없이 0% 만, 강조 없음.
    expect(container.querySelectorAll(".ink-bars__bar")).toHaveLength(0);
    expect([...container.querySelectorAll(".ink-bars__val")].every((n) => n.textContent === "0%")).toBe(true);
  });
});

describe("InkBarMultiples — 예/아니오 줄과 초점 한도", () => {
  const categories = [{ ko: "가", en: "A" }, { ko: "나", en: "B" }, { ko: "다", en: "C" }, { ko: "라", en: "D" }];
  const metric = (key: string) => ({ key, label: { ko: key, en: key }, values: [1, 2, 3, 4], format: String });

  it("값은 모양으로 갈린다(✓ 먹 선 / – 빈 칸)", () => {
    const { container } = render(
      <InkBarMultiples metrics={[metric("m")]} categories={categories} emphasisIndex={1} booleans={[{ label: { ko: "판매", en: "Sell" }, values: [false, true, true, false] }]} />,
    );
    expect(container.querySelectorAll('[data-mark="yes"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-mark="no"]')).toHaveLength(2);
    expect(container.querySelectorAll(".ink-bars__underline")).toHaveLength(1);
  });

  it("마크가 12개를 넘으면 낱낱이 초점을 주지 않고 그림 하나(role=img)로 읽힌다", () => {
    const { container } = render(<InkBarMultiples metrics={[metric("a"), metric("b"), metric("c"), metric("d")]} categories={categories} />);
    expect(container.querySelectorAll("[tabindex]")).toHaveLength(0);
    expect(container.querySelector("svg")?.getAttribute("role")).toBe("img");
  });
});

describe("SpectrumSplitBar — 분할 경계", () => {
  it("구간 칠은 먹 → 판 70% → 판 30%, 판 면에는 먹 윤곽만, 도장", () => {
    const { container } = render(
      <SpectrumSplitBar rows={[{ label: { ko: "종류", en: "Kind" }, unit: { ko: "편", en: "" }, parts: [{ label: { ko: "웹툰", en: "Webtoon" }, value: 50 }, { label: { ko: "웹소설", en: "Novel" }, value: 40 }, { label: { ko: "기타", en: "Other" }, value: 10 }], stampOn: 1 }]} />,
    );
    const faces = [...container.querySelectorAll(".ink-split__face")].map((n) => n.getAttribute("fill") ?? "");
    expect(faces[0]).toBe("currentColor");
    expect(faces[1]).toMatch(/-p4\)$/u);
    expect(faces[2]).toMatch(/-p2\)$/u);
    expect(container.innerHTML).not.toMatch(PLATE_LINE);
    expect(container.querySelector(".ink-split__stamp")?.textContent).toBe("추정");
  });
});

describe("MeterBar", () => {
  it("값 0 은 빈 트랙(최소 2% 강제 없음)", () => {
    const { container } = render(<MeterBar value={0} label="완독률" suffix="%" />);
    expect(container.querySelector('[style*="width"]')).toBeNull();
  });

  it("값은 0~100% 로 자른다", () => {
    const { container } = render(<MeterBar value={150} />);
    expect((container.querySelector('[style*="width"]') as HTMLElement | null)?.style.width).toBe("100%");
  });
});
