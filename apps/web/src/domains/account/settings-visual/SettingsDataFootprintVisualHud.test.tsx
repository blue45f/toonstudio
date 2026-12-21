// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SettingsDataFootprintVisualHud } from "./SettingsDataFootprintVisualHud";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("SettingsDataFootprintVisualHud", () => {
  it("보관 항목 5개 버킷 누적 막대와 오디오 요약 브리핑 토글을 렌더링한다", () => {
    const { container } = render(
      <SettingsDataFootprintVisualHud
        ratingsCount={3}
        readsCount={5}
        subscriptionsCount={2}
        reviewsCount={1}
        collectionsCount={1}
        recentCount={4}
      />,
    );

    expect(screen.getByTestId("settings-data-footprint-visual-hud")).toBeTruthy();
    expect(screen.getByText("보관 항목 16건")).toBeTruthy();
    expect(container.querySelectorAll("svg rect")).toHaveLength(5);

    const btn = screen.getByTestId("settings-data-footprint-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("보관 항목이 0건일 때 단일 트랙 막대를 표시하고 영문 로케일에서 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <SettingsDataFootprintVisualHud
        ratingsCount={0}
        readsCount={0}
        subscriptionsCount={0}
        reviewsCount={0}
        collectionsCount={0}
        recentCount={0}
      />,
    );

    expect(screen.getByText("0 stored items")).toBeTruthy();
    expect(container.querySelectorAll("svg rect")).toHaveLength(1);
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
