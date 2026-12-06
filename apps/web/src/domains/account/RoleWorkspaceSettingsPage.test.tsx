// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMyProfile, updateMyProfile, type MeProfile } from "@/platform/me-client";
import { normalizeCreatorRoleProfile } from "@/shared/lib/creator-role-contract";
import { useApp } from "@/shared/lib/store";

import { RoleWorkspaceSettingsPage } from "./RoleWorkspaceSettingsPage";

vi.mock("@/platform/me-client", () => ({
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
}));

vi.mock("./CreatorRoleProfileEditor", () => ({
  CreatorRoleProfileEditor: ({
    value,
    onChange,
  }: {
    value: { primaryRole: string };
    onChange: (next: { primaryRole: string }) => void;
  }) => (
    <div data-testid="role-editor">
      <span>{value.primaryRole}</span>
      <button type="button" onClick={() => onChange({ ...value, primaryRole: "color" })}>
        직군 바꾸기
      </button>
    </div>
  ),
}));

vi.mock("@/domains/creator/public/role-personalization", () => ({
  StudioLibraryPersonalizePanels: () => <div data-testid="personalize-panels" />,
}));

const profile: MeProfile = {
  id: "user-1",
  name: "테스트",
  bio: "",
  image: null,
  avatar: null,
  email: null,
  regionSettings: null,
  creatorRoleProfile: normalizeCreatorRoleProfile({ primaryRole: "story" }),
};

function LocationProbe() {
  const { search } = useLocation();
  return <output data-testid="role-location">{search}</output>;
}

function renderPage(entry = "/settings/role") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RoleWorkspaceSettingsPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(getMyProfile).mockReset();
  vi.mocked(updateMyProfile).mockReset();
  useApp.setState({ userId: null });
});

afterEach(cleanup);

describe("내 직군 · 작업환경 설정 (R-3)", () => {
  it("로그인하지 않으면 직군을 저장할 수 없다는 안내와 로그인 링크를 보인다", () => {
    renderPage();
    expect(screen.getByText("로그인이 필요해요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "로그인하기" }).getAttribute("href")).toBe("/auth/login");
    expect(screen.queryByTestId("role-workspace-rea-ergonomics-bar")).toBeNull();
    expect(screen.queryByText(/Affinity|Procreate|CSP·Krita/u)).toBeNull();
    expect(screen.getByRole("link", { name: "스튜디오 캔버스 열기" }).getAttribute("href")).toBe("/studio/canvas");
    expect(getMyProfile).not.toHaveBeenCalled();
  });

  it("직군 탭에서 서버 프로필을 불러와 편집하고 저장한다", async () => {
    useApp.setState({ userId: "user-1" });
    vi.mocked(getMyProfile).mockResolvedValue(profile);
    vi.mocked(updateMyProfile).mockResolvedValue({
      ...profile,
      creatorRoleProfile: { ...profile.creatorRoleProfile, primaryRole: "color" },
    });

    renderPage();
    expect((await screen.findByTestId("role-editor")).closest("[data-own-control-size]")).toBeNull();
    expect(screen.getByText("story")).toBeTruthy();

    const saveButton = screen.getByRole("button", { name: /직군 프로필 저장/u });
    expect((saveButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "직군 바꾸기" }));
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(saveButton);
    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledTimes(1));
    expect(vi.mocked(updateMyProfile).mock.calls[0]?.[0]).toEqual({
      creatorRoleProfile: { ...profile.creatorRoleProfile, primaryRole: "color" },
    });
    expect(await screen.findByRole("button", { name: /저장됨/u })).toBeTruthy();
  });

  it("프로필을 불러오지 못하면 오류와 다시 시도 버튼을 보인다", async () => {
    useApp.setState({ userId: "user-1" });
    vi.mocked(getMyProfile).mockRejectedValue(new Error("offline"));

    renderPage();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
  });

  it("작업환경 탭(?tab=workspace)에서는 개인화 패널을 불러온다", async () => {
    useApp.setState({ userId: "user-1" });
    renderPage("/settings/role?tab=workspace");
    expect((await screen.findByTestId("personalize-panels")).closest("[data-own-control-size]")).toBeNull();
    expect(screen.queryByTestId("role-editor")).toBeNull();
  });

  it("탭을 누르면 주소에 남고 활성 탭 대비·44px 타깃·포커스 표시 계약을 유지한다", async () => {
    useApp.setState({ userId: "user-1" });
    vi.mocked(getMyProfile).mockResolvedValue(profile);
    renderPage();

    const tablist = screen.getByRole("tablist", { name: "직군·작업환경 설정" });
    expect(tablist.closest("[data-own-control-size]")).toBeTruthy();

    const profileTab = screen.getByRole("tab", { name: "내 직군" });
    const workspaceTab = screen.getByRole("tab", { name: "작업환경" });
    expect(profileTab.className).toContain("text-accent");
    expect(profileTab.className).not.toContain("text-white");
    expect(profileTab.className).toContain("min-h-11");
    expect(profileTab.className).toContain("focus-visible:ring-2");

    const canvasLink = screen.getByRole("link", { name: /스튜디오 캔버스 열기/ });
    expect(canvasLink.className).toContain("min-h-11");
    expect(canvasLink.className).toContain("focus-visible:outline-2");

    fireEvent.click(workspaceTab);
    expect(await screen.findByTestId("personalize-panels")).toBeTruthy();
    expect(workspaceTab.getAttribute("aria-selected")).toBe("true");
    expect(workspaceTab.className).toContain("text-accent");
    expect(workspaceTab.className).not.toContain("text-white");
  });

  it("방향키로 탭을 이동해도 저장하지 않은 직군을 유지한다", async () => {
    useApp.setState({ userId: "user-1" });
    vi.mocked(getMyProfile).mockResolvedValue(profile);
    renderPage("/settings/role?source=settings");

    const profileTab = screen.getByRole("tab", { name: "내 직군" });
    const workspaceTab = screen.getByRole("tab", { name: "작업환경" });
    await screen.findByTestId("role-editor");
    fireEvent.click(screen.getByRole("button", { name: "직군 바꾸기" }));

    profileTab.focus();
    fireEvent.keyDown(profileTab, { key: "ArrowRight" });
    expect(document.activeElement).toBe(workspaceTab);
    expect(workspaceTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("role-location").textContent).toBe("?source=settings&tab=workspace");
    expect(await screen.findByTestId("personalize-panels")).toBeTruthy();

    fireEvent.keyDown(workspaceTab, { key: "Home" });
    expect(document.activeElement).toBe(profileTab);
    expect(screen.getByTestId("role-location").textContent).toBe("?source=settings");
    expect(within(screen.getByRole("tabpanel")).getByText("color")).toBeTruthy();
    expect(screen.getByText("저장 전 변경 사항이 있어요")).toBeTruthy();
    expect(getMyProfile).toHaveBeenCalledTimes(1);
    expect(updateMyProfile).not.toHaveBeenCalled();
  });

  it("계정이 바뀌면 이전 계정의 늦은 저장 결과를 표시하지 않는다", async () => {
    useApp.setState({ userId: "user-1" });
    const pending = Promise.withResolvers<MeProfile>();
    vi.mocked(getMyProfile).mockResolvedValueOnce(profile).mockResolvedValueOnce({
      ...profile,
      id: "user-2",
      name: "다른 계정",
    });
    vi.mocked(updateMyProfile).mockReturnValueOnce(pending.promise);
    renderPage();
    expect(await screen.findByText("story")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "직군 바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "직군 프로필 저장" }));
    await waitFor(() => expect(updateMyProfile).toHaveBeenCalledTimes(1));

    act(() => useApp.setState({ userId: "user-2" }));
    await waitFor(() => expect(getMyProfile).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("story")).toBeTruthy();
    await act(async () => pending.resolve({
      ...profile,
      creatorRoleProfile: { ...profile.creatorRoleProfile, primaryRole: "color" },
    }));
    expect(screen.queryByText("color")).toBeNull();
    expect(screen.getByText("story")).toBeTruthy();
  });
});
