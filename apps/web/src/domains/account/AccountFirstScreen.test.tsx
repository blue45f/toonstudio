// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_CREATOR_ROLE_PROFILE } from "@/shared/lib/creator-role-contract";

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
  Container: ({ children }: { children: ReactNode }) => <main>{children}</main>,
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
});
