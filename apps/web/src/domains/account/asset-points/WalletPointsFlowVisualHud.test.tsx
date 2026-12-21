// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { WalletPointsFlowVisualHud } from "./WalletPointsFlowVisualHud";
import { useI18n } from "@/shared/lib/i18n-core";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("WalletPointsFlowVisualHud", () => {
  it("여유 잔액·만료 예정·교환 완료 3단 누적 막대와 지갑 잔액 브리핑 토글을 렌더링한다", () => {
    const { container } = render(
      <WalletPointsFlowVisualHud
        balance={180}
        lifetimeEarned={300}
        lifetimeSpent={120}
        expiringSoon={40}
        ownedCount={3}
      />,
    );

    expect(screen.getByTestId("wallet-points-flow-visual-hud")).toBeTruthy();
    expect(screen.getByText("적립·소진 흐름 (300P)")).toBeTruthy();
    expect(screen.getByText("140P")).toBeTruthy();
    expect(screen.getByText("40P")).toBeTruthy();
    expect(screen.getByText("120P")).toBeTruthy();
    expect(container.querySelectorAll("svg rect")).toHaveLength(3);

    const btn = screen.getByTestId("wallet-points-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 포인트 흐름 지표를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <WalletPointsFlowVisualHud
        balance={100}
        lifetimeEarned={100}
        lifetimeSpent={0}
        expiringSoon={0}
        ownedCount={0}
      />,
    );
    expect(screen.getByText("Points flow (100P)")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
