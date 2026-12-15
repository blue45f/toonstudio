// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readStudioProjectLibrary } from "../project/project-library-store";

import { AiCreativeDirectorPanel } from "./AiCreativeDirectorPanel";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("../workspace/server-ai-client", () => ({
  getStudioServerAiStatus: mocks.status,
  completeStudioServerText: mocks.complete,
  studioServerAiProviderLabel: (provider: string) => `label:${provider}`,
  studioTextKeyOrder: () => "none",
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="luna-route">{`${loc.pathname}${loc.search}`}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("AiCreativeDirectorPanel 오프라인 로컬 스마트 코치 및 콘티 핸드오프", () => {
  it("서버 AI가 오프라인일 때 클라우드 요청은 막되 ₩0 로컬 스마트 코치로 초안을 만들고 6컷 콘티 프로젝트로 연다", async () => {
    mocks.status.mockRejectedValue(new Error("offline"));
    render(
      <MemoryRouter initialEntries={["/studio/ai-lab"]}>
        <AiCreativeDirectorPanel />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("지금은 AI 연결이 준비되지 않아 요청을 보낼 수 없어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "루나에게 요청" })).toHaveProperty("disabled", true);

    fireEvent.change(screen.getByLabelText(/요청 내용/u), {
      target: { value: "비 오는 날 우산 아래에서 마주친 비밀 요원" },
    });
    fireEvent.click(screen.getByTestId("luna-local-smart-coach-btn"));

    const coachCard = await screen.findByTestId("luna-local-coach-result");
    expect(coachCard.textContent).toContain("로컬 스마트 코치");
    expect(mocks.complete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("luna-local-handoff-conti-studio-btn"));
    expect(screen.getByTestId("luna-route").textContent).toMatch(/^\/studio\/p\/[^/]+\/story\?view=script&uiMode=simple$/u);
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(1);
  });
});
