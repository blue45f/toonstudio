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
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  formatI18nTemplate: (template: string) => template,
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_scope: string, ko: string) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, text: string) => text,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useT: () => (key: string) => key,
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
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/platform/creator-client", () => ({
  listWorks: vi.fn().mockResolvedValue([]),
  getCurrentUserId: () => "writer-9",
}));
vi.mock("@/platform/me-client", () => ({
  deleteMyAccount: vi.fn(),
  getMyProfileForEditing: mocks.getProfile,
  updateMyProfile: vi.fn(),
}));
vi.mock("./CreatorRoleProfileEditor", () => ({ CreatorRoleProfileEditor: () => null }));

beforeEach(() => {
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
});
