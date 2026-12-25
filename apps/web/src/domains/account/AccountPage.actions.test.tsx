// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_CREATOR_ROLE_PROFILE } from "@/shared/lib/creator-role-contract";

import { AccountPage } from "./AccountPage";
import { buildAccountProfileSnapshotCsv } from "./account-csv";

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  listWorks: vi.fn(),
  translate: (key: string) => key,
  save: vi.fn(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  formatI18nTemplate: (template: string) => template,
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_scope: string, ko: string) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, text: string) => text,
  useBilingual: () => (ko: string) => ko,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => mocks.translate,
  registerI18nLocaleEntries: () => undefined,
  registerI18nEnglishSourceEntries: () => undefined,
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: () => null,
  useHydrated: () => true,
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    status: "authenticated",
    data: { user: { id: "writer-9", name: "원본작가", email: "w@toonstudio.cloud" } },
  }),
  signOut: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSession: () => ({
    user: { id: "writer-9", name: "원본작가", email: "w@toonstudio.cloud" },
  }),
  listeners: new Set(),
}));

vi.mock("@/domains/auth/public/account-auth-modal", () => ({ AuthModal: () => null }));
vi.mock("@/shared/components/my-space-module-chrome", () => ({ MySpaceModuleChrome: () => null }));
vi.mock("@/shared/components/avatar-uploader", () => ({ AvatarUploader: () => null }));
vi.mock("@/shared/components/cover-image", () => ({ CoverImage: () => null }));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/platform/creator-client", () => ({
  listWorks: mocks.listWorks,
  getCurrentUserId: () => "writer-9",
}));
vi.mock("@/platform/me-client", () => ({
  deleteMyAccount: vi.fn(),
  getMyProfileForEditing: mocks.getProfile,
  updateMyProfile: mocks.save,
}));
vi.mock("./CreatorRoleProfileEditor", () => ({ CreatorRoleProfileEditor: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listWorks.mockResolvedValue([]);
  sessionStorage.clear();
  mocks.getProfile.mockResolvedValue({
    name: "원본작가",
    bio: "판타지 연재 중",
    image: null,
    creatorRoleProfile: { ...EMPTY_CREATOR_ROLE_PROFILE, secondaryRoles: [], specialties: [] },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AccountPage public URL copy, unsaved reset & profile snapshot CSV", () => {
  it("copies public profile URL, resets dirty edits in one click, and builds UTF-8 BOM CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/me?tab=profile"]}>
        <AccountPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("account-copy-public-url"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/u/writer-9");

    const nameInput = (await screen.findByDisplayValue("원본작가")) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "임시변경이름" } });
    expect(nameInput.value).toBe("임시변경이름");

    fireEvent.click(screen.getByTestId("account-reset-unsaved"));
    expect(nameInput.value).toBe("원본작가");

    const csv = buildAccountProfileSnapshotCsv({
      userId: "writer-9",
      name: "원본작가",
      bio: "판타지 연재 중",
      roleProfile: { ...EMPTY_CREATOR_ROLE_PROFILE, primaryRole: "story", secondaryRoles: [], specialties: [] },
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("public_url,/u/writer-9");
    expect(csv).toContain("primary_role,story");
  });

  it("미리보기를 확인한 뒤 편집하던 칸으로 돌아가고 저장과 직무 변경은 사용자가 선택한다", async () => {
    render(<MemoryRouter initialEntries={["/me?tab=profile"]}><AccountPage /></MemoryRouter>);
    const bio = await screen.findByDisplayValue<HTMLTextAreaElement>("판타지 연재 중");
    bio.focus();
    fireEvent.change(bio, { target: { value: "새 소개글" } });
    fireEvent.click(screen.getByRole("button", { name: "공개 모습 확인" }));
    expect(document.activeElement?.id).toBe("profile-preview-title");
    expect(screen.getByRole("region", { name: "공개 프로필 미리보기" }).textContent).toContain("새 소개글");
    fireEvent.click(screen.getByRole("button", { name: "편집으로 돌아가기" }));
    expect(document.activeElement).toBe(bio);
    expect(bio.value).toBe("새 소개글");
    const role = document.getElementById("profile-role");
    if (!(role instanceof HTMLDetailsElement)) throw new Error("직무·협업 정보 영역을 찾을 수 없습니다.");
    expect(role.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "직무·협업" }));
    expect(role.open).toBe(true);
    expect(document.activeElement).toBe(role.querySelector("summary"));
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("클립보드를 지원하지 않는 환경에서는 성공을 알리지 않고 공개 링크를 안내한다", async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    try {
      render(<MemoryRouter initialEntries={["/me?tab=profile"]}><AccountPage /></MemoryRouter>);
      await screen.findByDisplayValue("원본작가");
      fireEvent.click(screen.getByTestId("account-copy-public-url"));
      expect(await screen.findByText(/복사할 수 없어요/u)).toBeTruthy();
      expect(screen.queryByText("프로필 주소 복사됨")).toBeNull();
      expect(screen.getByRole("link", { name: "내 공개 프로필" }).getAttribute("href")).toBe("/u/writer-9");
    } finally {
      if (previous) Object.defineProperty(navigator, "clipboard", previous);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("서버 목록을 다시 읽거나 바꾸지 않고 작품명, 시리즈, 태그로 검색하고 정렬한다", async () => {
    const defaults = { createdAt: "2026-10-11", comments: 3, likes: 8, cover: "", liked: false };
    const works = Object.freeze([
      { ...defaults, id: "a", title: "나의 10화", views: 1, tags: ["판타지"] },
      { ...defaults, id: "b", title: "나의 2화", views: 5, tags: ["드라마"], seriesTitle: "달의 기록" },
    ]);
    mocks.listWorks.mockResolvedValue(works);
    render(<MemoryRouter initialEntries={["/me"]}><AccountPage /></MemoryRouter>);
    const search = await screen.findByRole("searchbox", { name: "내 공개 작품 검색" });
    const sort = screen.getByRole("combobox", { name: "내 작품 정렬" });
    const titles = () => screen.getAllByRole("heading", { level: 3 }).map((title) => title.textContent);
    expect(titles()).toEqual(["나의 10화", "나의 2화"]);
    fireEvent.change(sort, { target: { value: "views" } });
    expect(titles()).toEqual(["나의 2화", "나의 10화"]);
    fireEvent.change(search, { target: { value: "달의기록" } });
    expect(titles()).toEqual(["나의 2화"]);
    fireEvent.change(search, { target: { value: "판타지" } });
    expect(titles()).toEqual(["나의 10화"]);
    fireEvent.change(search, { target: { value: "나의２" } });
    expect(titles()).toEqual(["나의 2화"]);
    fireEvent.change(search, { target: { value: "미등록" } });
    fireEvent.click(screen.getByRole("button", { name: "모든 작품 보기" }));
    expect(document.activeElement).toBe(search);
    expect(titles()).toEqual(["나의 2화", "나의 10화"]);
    fireEvent.change(sort, { target: { value: "original" } });
    expect(titles()).toEqual(["나의 10화", "나의 2화"]);
    expect(mocks.listWorks).toHaveBeenCalledTimes(1);
  });
});
