// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ApiKeyVaultVisualHud } from "./ApiKeyVaultVisualHud";

const SAMPLE_SLOTS = [
  { id: "ai", shortLabel: "AI", connected: true },
  { id: "unsplash", shortLabel: "Unsplash", connected: false },
  { id: "resend", shortLabel: "Resend", connected: true },
  { id: "fal", shortLabel: "fal.ai", connected: false },
] as const;

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("ApiKeyVaultVisualHud", () => {
  it("4개 키 보관 슬롯 SVG 매트릭스와 로컬 격리 오디오 브리핑을 렌더링한다", () => {
    const { container } = render(<ApiKeyVaultVisualHud slots={SAMPLE_SLOTS} />);

    expect(screen.getByTestId("api-key-vault-visual-hud")).toBeTruthy();
    expect(screen.getByText("서버 미저장 · 로컬 브라우저 격리")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 36'] g")).toHaveLength(4);

    const btn = screen.getByTestId("api-key-vault-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 격리 배지와 슬롯을 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<ApiKeyVaultVisualHud slots={SAMPLE_SLOTS} />);

    expect(screen.getByText("Zero server storage · Browser-isolated")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
