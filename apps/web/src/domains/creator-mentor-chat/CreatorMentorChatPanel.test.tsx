// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CreatorMentorChatPanel } from "./CreatorMentorChatPanel";

const mockUseUserAi = vi.fn();

vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => mockUseUserAi(),
}));

afterEach(() => {
  cleanup();
  mockUseUserAi.mockReset();
});

describe("CreatorMentorChatPanel", () => {
  it("renders 5 mentor personas, tuning controls, and honest /settings/ai guidance when unconfigured", () => {
    mockUseUserAi.mockReturnValue({ configuration: { connections: [] } });

    render(
      <MemoryRouter>
        <CreatorMentorChatPanel />
      </MemoryRouter>,
    );

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(screen.getByTestId("creator-mentor-unconfigured-notice")).toBeTruthy();
    const settingsLink = screen.getByRole("link", { name: /AI 연결 설정 열기/ });
    expect(settingsLink.getAttribute("href")).toBe("/settings/ai");

    fireEvent.click(screen.getByRole("tab", { name: /연출 코치/ }));
    expect(screen.getByText(/장면 목적별 컷 수 가이드/)).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "난이도" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "답변 길이" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "창의성" })).toBeTruthy();
  });
});
