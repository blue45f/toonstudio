// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AtelierPageVisualHero } from "./AtelierPageVisualHero";

describe("AtelierPageVisualHero", () => {
  it("renders a 16:9 framed visual, headline, subtitle, and at most 3 data chips", () => {
    render(
      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-team-workspace.webp"
        imageAlt="따뜻한 자연광이 드는 팀 웹툰 작업실 일러스트"
        eyebrow="협업 작업실"
        title="함께 마감하는 팀 작업실"
        subtitle="역할·초대·진행 상태를 한 화면에서 확인해요."
        chips={[
          { label: "모드", value: "실시간" },
          { label: "저장", value: "로컬 우선" },
          { label: "권한", value: "4단계" },
          { label: "숨김", value: "초과분" },
        ]}
      />,
    );

    const img = screen.getByRole("img", { name: "따뜻한 자연광이 드는 팀 웹툰 작업실 일러스트" });
    expect(img.getAttribute("src")).toBe("/brand/atelier-page-heroes/hero-team-workspace.webp");
    expect(screen.getByRole("heading", { name: "함께 마감하는 팀 작업실" })).toBeTruthy();
    expect(screen.getByText("역할·초대·진행 상태를 한 화면에서 확인해요.")).toBeTruthy();
    expect(screen.queryByText("초과분")).toBeNull();
  });

  it("keeps optional prose inside a collapsed details disclosure until opened", () => {
    render(
      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-webtoon-process.webp"
        imageAlt="웹툰 제작 6단계 작업대 일러스트"
        title="콘티부터 출고까지"
        subtitle="핵심 제작 단계를 차례로 따라가요."
        disclosureLabel="자세한 안내 보기"
        disclosureCount={2}
      >
        <p>세부 설명 본문</p>
      </AtelierPageVisualHero>,
    );

    const summary = screen.getByText("자세한 안내 보기").closest("summary");
    expect(summary).toBeTruthy();
    const details = summary?.closest("details");
    expect(details?.open).toBe(false);
    if (summary) fireEvent.click(summary);
    expect(details?.open).toBe(true);
    expect(screen.getByText("세부 설명 본문")).toBeTruthy();
  });
});
