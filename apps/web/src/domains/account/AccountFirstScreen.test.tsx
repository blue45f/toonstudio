// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { HTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_CREATOR_ROLE_PROFILE } from "@/shared/lib/creator-role-contract";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { AccountPage } from "./AccountPage";

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  listWorks: vi.fn(),
  save: vi.fn(),
  reads: { a: "reading", b: "done", c: "want" } as Record<string, string>,
  reviews: { a: { titleId: "a", rating: 4.5, text: "재미있어요", createdAt: "2026-10-01" } },
  collections: [{ id: "col-1", name: "좋아하는 작품", titleIds: ["a"] }],
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  formatI18nTemplate: (template: string) => template,
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_scope: string, ko: string) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, text: string) => text,
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
  registerI18nLocaleEntries: () => undefined,
  registerI18nEnglishSourceEntries: () => undefined,
}));
vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { reads: typeof mocks.reads; reviews: typeof mocks.reviews; collections: typeof mocks.collections }) => unknown) =>
    selector({ reads: mocks.reads, reviews: mocks.reviews, collections: mocks.collections }),
  useHydrated: () => true,
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    status: "authenticated",
    data: { user: { id: "writer-1", name: "작가 하나", email: "" } },
  }),
  signOut: vi.fn(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSession: () => ({
    user: { id: "writer-1", name: "작가 하나", email: "" },
  }),
  listeners: new Set(),
}));
vi.mock("@/domains/auth/public/account-auth-modal", () => ({ AuthModal: () => null }));
vi.mock("@/shared/components/my-space-module-chrome", () => ({ MySpaceModuleChrome: () => null }));
vi.mock("@/shared/components/avatar-uploader", () => ({ AvatarUploader: () => null }));
vi.mock("@/shared/components/cover-image", () => ({ CoverImage: () => null }));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLElement>) => (
    <main {...rest}>{children}</main>
  ),
}));
vi.mock("@/platform/creator-client", () => ({
  listWorks: mocks.listWorks,
  getCurrentUserId: () => "writer-1",
}));
vi.mock("@/platform/me-client", () => ({
  deleteMyAccount: vi.fn(),
  getMyProfileForEditing: mocks.getProfile,
  updateMyProfile: mocks.save,
}));
vi.mock("./CreatorRoleProfileEditor", () => ({ CreatorRoleProfileEditor: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  sessionStorage.clear();
  mocks.listWorks.mockResolvedValue(
    [1, 2, 3, 4, 5].map((num) => ({
      id: `work-${num}`,
      title: `공개 작품 ${num}`,
      createdAt: "2026-10-10",
      views: num * 10,
      likes: num,
      comments: 1,
      cover: "",
      liked: false,
    })),
  );
  mocks.getProfile.mockResolvedValue({
    name: "작가 하나",
    bio: "한 줄 소개",
    image: null,
    creatorRoleProfile: { ...EMPTY_CREATOR_ROLE_PROFILE, secondaryRoles: [], specialties: [] },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.restoreAllMocks();
});

describe("내 계정(/me) 첫 화면 예산 계약", () => {
  it("주 CTA 1개와 공개 작품 3개 이하만 첫 화면에 두고 소개·BGM·나머지 작품은 닫힌 단일 깊이 details로 접는다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/me"]}>
        <AccountPage />
      </MemoryRouter>,
    );

    await screen.findByRole("heading", { level: 3, name: "공개 작품 1" });
    expect(container.querySelectorAll('[data-account-primary-cta="true"]')).toHaveLength(1);
    const intro = container.querySelector<HTMLDetailsElement>('[data-account-intro-disclosure="true"]');
    expect(intro?.open).toBe(false);

    const primaryGrid = container.querySelector('[data-account-works-primary-grid="true"]');
    expect(primaryGrid?.querySelectorAll(".account-post")).toHaveLength(3);
    const moreWorks = container.querySelector<HTMLDetailsElement>('[data-account-more-works="true"]');
    expect(moreWorks?.open).toBe(false);
    expect(container.querySelectorAll("details details")).toHaveLength(0);
  });

  it("활동 탭과 프로필 편집 탭에서도 3카드 이하·보조 도구 닫힌 details 계약을 지킨다", async () => {
    const activityView = render(
      <MemoryRouter initialEntries={["/me?tab=activity"]}>
        <AccountPage />
      </MemoryRouter>,
    );
    const primaryStats = activityView.container.querySelector('[data-account-activity-primary-stats="true"]');
    expect(primaryStats?.querySelectorAll(".account-stat")).toHaveLength(3);
    expect(activityView.container.querySelector<HTMLDetailsElement>('[data-account-activity-details="true"]')?.open).toBe(false);
    expect(activityView.container.querySelectorAll("details details")).toHaveLength(0);
    activityView.unmount();

    const profileView = render(
      <MemoryRouter initialEntries={["/me?tab=profile"]}>
        <AccountPage />
      </MemoryRouter>,
    );
    await screen.findByDisplayValue("작가 하나");
    expect(profileView.container.querySelector<HTMLDetailsElement>('[data-account-profile-tools="true"]')?.open).toBe(false);
    expect(profileView.container.querySelector<HTMLDetailsElement>('[data-account-3d-card-disclosure="true"]')?.open).toBe(false);
    expect(profileView.container.querySelectorAll("details details")).toHaveLength(0);
    // 바깥 details는 외곽 카드 테두리 없이 평면 헤어라인으로 렌더링한다(중첩 카드 0).
    for (const details of profileView.container.querySelectorAll("details[data-account-intro-disclosure], details[data-account-profile-tools], details[data-account-3d-card-disclosure]")) {
      expect(details.classList.contains("bg-card")).toBe(false);
      expect(details.classList.contains("border")).toBe(false);
      expect(details.className).not.toMatch(/\brounded-/u);
    }
    const css = readFileSync(resolve(import.meta.dirname, "account-workspace.css"), "utf8");
    expect(css).not.toContain(".account-header-actions > :first-child");
  });

  it("간편↔전문가 표시 밀도 전환 시 보조 공시가 리마운트 없이 동기화되고 작성 중인 프로필 입력을 보존한다", async () => {
    const postsView = render(
      <MemoryRouter initialEntries={["/me"]}>
        <AccountPage />
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { level: 3, name: "공개 작품 1" });

    const introPosts = postsView.container.querySelector<HTMLDetailsElement>('[data-account-intro-disclosure="true"]')!;
    const moreWorks = postsView.container.querySelector<HTMLDetailsElement>('[data-account-more-works="true"]')!;
    expect(introPosts.open).toBe(false);
    expect(moreWorks.open).toBe(false);
    expect(postsView.container.querySelector("main")?.getAttribute("data-ui-experience")).toBe("simple");

    // 작품 썸네일에 테마 강제 대응 1px 안쪽 선과 카운트 tabular-nums를 적용한다.
    const thumbFrame = postsView.container.querySelector(".account-post > div");
    expect(thumbFrame?.className).toContain("outline-1");
    expect(thumbFrame?.className).toContain("-outline-offset-1");
    expect(thumbFrame?.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(thumbFrame?.className).toContain("[[data-theme=dark]_&]:outline-white/10");

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(postsView.container.querySelector("main")?.getAttribute("data-ui-experience")).toBe("expert");
    expect(postsView.container.querySelector('[data-account-intro-disclosure="true"]')).toBe(introPosts);
    expect(postsView.container.querySelector('[data-account-more-works="true"]')).toBe(moreWorks);
    expect(introPosts.open).toBe(true);
    expect(moreWorks.open).toBe(true);
    expect(mocks.listWorks).toHaveBeenCalledTimes(1);
    expect(postsView.container.querySelectorAll("details details")).toHaveLength(0);
    postsView.unmount();

    setStudioUiExperienceLevel("simple");
    const activityView = render(
      <MemoryRouter initialEntries={["/me?tab=activity"]}>
        <AccountPage />
      </MemoryRouter>,
    );
    const activityDetails = activityView.container.querySelector<HTMLDetailsElement>('[data-account-activity-details="true"]')!;
    expect(activityDetails.open).toBe(false);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(activityDetails.open).toBe(true);
    expect(activityView.container.querySelectorAll("details details")).toHaveLength(0);
    activityView.unmount();

    setStudioUiExperienceLevel("simple");
    const profileView = render(
      <MemoryRouter initialEntries={["/me?tab=profile"]}>
        <AccountPage />
      </MemoryRouter>,
    );
    const nameInput = (await screen.findByDisplayValue("작가 하나")) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "임시 편집 작가" } });

    const introProfile = profileView.container.querySelector<HTMLDetailsElement>('[data-account-intro-disclosure="true"]')!;
    const profileTools = profileView.container.querySelector<HTMLDetailsElement>('[data-account-profile-tools="true"]')!;
    const card3d = profileView.container.querySelector<HTMLDetailsElement>('[data-account-3d-card-disclosure="true"]')!;
    const profileRole = profileView.container.querySelector<HTMLDetailsElement>("#profile-role")!;
    expect(introProfile.open).toBe(false);
    expect(profileTools.open).toBe(false);
    expect(card3d.open).toBe(false);
    expect(profileRole.open).toBe(false);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(introProfile.open).toBe(true);
    expect(profileTools.open).toBe(true);
    expect(card3d.open).toBe(true);
    expect(profileRole.open).toBe(true);
    expect(screen.getByDisplayValue("임시 편집 작가")).toBe(nameInput);
    expect(profileView.container.querySelectorAll("details details")).toHaveLength(0);

    // 프로필 미리보기 아바타에 1px 안쪽 선과 named group 회전 가드가 적용되어 있다.
    const previewAvatar = profileView.container.querySelector(".account-preview-card span[aria-hidden]");
    expect(previewAvatar?.className).toContain("outline-1");
    expect(previewAvatar?.className).toContain("[[data-theme=dark]_&]:outline-white/10");
    expect(introProfile.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/account-intro:rotate-180");
    expect(profileTools.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/account-profile-tools:rotate-180");
    expect(card3d.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/account-3d-card:rotate-180");
    expect(profileRole.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/profile-role:rotate-180");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(introProfile.open).toBe(false);
    expect(profileTools.open).toBe(false);
    expect(card3d.open).toBe(false);
    expect(profileRole.open).toBe(false);
    expect(nameInput.value).toBe("임시 편집 작가");
  });
});
