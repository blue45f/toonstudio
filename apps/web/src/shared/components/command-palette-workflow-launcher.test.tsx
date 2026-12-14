// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./command-palette";
import { useApp } from "@/shared/lib/store";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mockPush = vi.fn();
vi.mock("@/shared/navigation/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@toonstudio/core/fx", () => ({
  playSfx: vi.fn(),
  getAudioState: () => ({ sfxEnabled: true, bgmEnabled: false, muted: false, volume: 0.55, bgmVolume: 0.48 }),
  setSfxEnabled: vi.fn(),
  setBgmEnabled: vi.fn(),
}));

describe("⌘K Creative OS Launcher 2.0", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    mockPush.mockReset();
    window.sessionStorage.clear();
    useApp.setState({ userId: null, recentSearches: [], recentlyViewed: [] });
  });

  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("빈 상태에서 5단계 제작 공정 도메인 컬러 카드를 표시하고 최근 기록이 없으면 이어하기 카드를 생략한다", () => {
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);

    expect(screen.queryByTestId("command-palette-resume-card")).toBeNull();
    const stages = screen.getByTestId("command-palette-workflow-stages");
    expect(stages.querySelectorAll("button.atelier-chromatic-card")).toHaveLength(5);

    const step03 = screen.getByTestId("command-palette-stage-03");
    expect(step03.getAttribute("data-spectrum-domain")).toBe("draw");
    expect(step03.textContent).toContain("작화·채색");
    fireEvent.click(step03);
    expect(mockPush).toHaveBeenCalledWith("/studio/comic");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("이 탭에서 방금 연 원고 기록이 있으면 최상단에 1클릭 이어하기 카드를 표시한다", async () => {
    window.sessionStorage.setItem("toonstudio:tab-document:v1", JSON.stringify(["proj-1", "ep-01", "guest"]));
    const onOpenChange = vi.fn();
    render(<CommandPalette open onOpenChange={onOpenChange} />);

    const resumeCard = await screen.findByTestId("command-palette-resume-card");
    expect(resumeCard.getAttribute("data-spectrum-domain")).toBe("draw");
    expect(resumeCard.textContent).toContain("방금 연 원고 바로 이어하기");

    fireEvent.click(resumeCard);
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/studio/p/proj-1/d/ep-01");
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });
});
