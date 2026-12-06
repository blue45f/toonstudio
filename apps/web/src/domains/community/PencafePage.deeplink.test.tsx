// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PencafePage } from "./PencafePage";

vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: () => <div data-testid="fan-cafe-panel" />,
}));

vi.mock("@/shared/components/share-page-button", () => ({
  SharePageButton: () => <output data-testid="share-probe" />,
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="pencafe-location">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("PencafePage 워치파티·등급 딥링크 동기화 및 초대문 복사", () => {
  it("?tier=&live= 쿼리를 복원하고 영어 로케일 한글 누수 없이 링크·초대문 복사를 동작시킨다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community/pencafe?tier=patron-inner-circle&live=live-sketch-ama"]}>
        <Routes>
          <Route path="/community/pencafe" element={<><PencafePage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("pencafe-rea-tier-patron-inner-circle").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("pencafe-rea-live-live-sketch-ama").getAttribute("aria-pressed")).toBe("true");

    const inviteBtn = screen.getByTestId("pencafe-copy-invite-btn");
    const linkBtn = screen.getByTestId("pencafe-copy-deeplink-btn");
    expect(inviteBtn.className).toContain("min-h-11");
    expect(linkBtn.className).toContain("min-h-11");

    fireEvent.click(inviteBtn);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0]?.[0]).toContain("후원 멤버십 이너서클");
    expect(writeText.mock.calls[0]?.[0]).toContain("tier=patron-inner-circle&live=live-sketch-ama");

    // 영어 로케일 전환 시 워크벤치 내부 한글 누수 0건 검증
    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByTestId("pencafe-rea-watchparty-bar").textContent).not.toMatch(/[가-힣]/u);

    fireEvent.click(screen.getByTestId("pencafe-rea-tier-rookie-reader"));
    expect(screen.getByTestId("pencafe-location").textContent).toBe("/community/pencafe?live=live-sketch-ama");
  });
});
