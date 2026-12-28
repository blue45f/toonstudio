// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StudioExportProjectList from "./StudioExportProjectList";

const state = vi.hoisted(() => ({
  user: null as string | null,
  guest: false,
  ready: true,
  error: null as string | null,
  read: vi.fn(),
  reload: vi.fn(),
  projects: [{ id: "page 1", title: "돌아온 봉투", lastOpenedAt: "2026-12-10T10:30:00Z" }],
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    ready: state.ready, status: state.user ? "authenticated" : "unauthenticated",
    data: state.user ? { user: { id: state.user } } : null,
  }),
}));
vi.mock("@/domains/auth/public/session/guest-session", () => ({ useGuestSession: () => ({ isGuest: state.guest }) }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../studio-shell/useStudioProjectLibrary", () => ({
  useStudioProjectLibrary: (language: string, status: string) => {
    state.read(language, status);
    return state;
  },
}));

function Picker() {
  return <MemoryRouter initialEntries={["/studio/publish?projectId=page%201"]}><StudioExportProjectList /></MemoryRouter>;
}

describe("게시 전에 원고 파일 받기", () => {
  beforeEach(() => {
    state.guest = false;
    state.ready = true;
    state.user = null;
    state.error = null;
    state.read.mockClear();
    state.reload.mockClear();
  });
  afterEach(cleanup);

  it("작업 홈을 열 수 있을 때만 기기의 작품 제목을 불러온다", () => {
    state.ready = false;
    const view = render(<Picker />);
    expect(screen.queryByRole("combobox")).toBeNull();
    state.ready = true;
    view.rerender(<Picker />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/home");
    expect(state.read).not.toHaveBeenCalled();
  });

  it("주소에서 작품을 추측하지 않고 직접 고른 작품의 규격 확인으로만 이동한다", () => {
    state.guest = true;
    const view = render(<Picker />);
    expect(state.read).toHaveBeenCalledWith(expect.any(String), "active");
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "page 1" } });
    expect(screen.getByRole("link").getAttribute("href")).toBe("/studio/p/page%201/export?view=preflight");
    state.user = "second";
    state.guest = false;
    view.rerender(<Picker />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("기기 저장소 오류에서 원고를 고르거나 게시하지 않고 다시 읽는다", () => {
    state.user = "owner";
    state.error = "blocked";
    render(<Picker />);
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  it("이 기기에서 작업 중인 작품이 없으면 콘티 수채 삽화와 새 작품 시작 버튼을 보여 준다", () => {
    state.guest = true;
    const saved = state.projects;
    state.projects = [];
    try {
      render(<Picker />);
      const empty = document.querySelector('[data-export-project-empty="true"]');
      const img = empty?.querySelector("img");
      expect(img?.getAttribute("src")).toBe("/brand/atelier-editorial/atelier-spot-empty-storyboard.webp");
      expect(img?.getAttribute("width")).toBe("1280");
      expect(img?.getAttribute("height")).toBe("720");
      const startLink = screen.getByRole("link", { name: "새 작품 시작하기" });
      expect(startLink.getAttribute("href")).toBe("/create");
      expect(startLink.className).toContain("min-h-11");
      fireEvent.error(img as HTMLImageElement);
      expect(empty?.querySelector("img")).toBeNull();
    } finally {
      state.projects = saved;
    }
  });
});
