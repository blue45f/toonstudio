// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY } from "./account-data-portability";

import type { SessionContextValue } from "@/domains/auth/public/session/auth-session-store";

import { endGuestSession, getGuestIdentity } from "@/domains/auth/public/session/guest-session";

import { AuthEntryPage } from "./AuthEntryPage";

const mocks = vi.hoisted(() => ({
  session: { data: null, ready: false, status: "unauthenticated", update: async () => null } as SessionContextValue,
}));

// 실제 인증 폼은 제공자 탐색·OAuth를 포함하므로, 이 화면이 폼을 "페이지 본문에 직접" 그리는지와
// 어떤 모드로 여는지만 본다. 폼 안 제목이 페이지의 h1이 되는 계약(페이지형)까지 흉내 낸다.
vi.mock("@/domains/auth/public/account-auth-form", () => ({
  AuthForm: ({ initialMode, variant }: { readonly initialMode?: "login" | "signup"; readonly variant?: string }) => (
    <div data-testid="auth-form" data-mode={initialMode ?? "login"} data-variant={variant ?? "dialog"}>
      <h1>{initialMode === "signup" ? "계정 만들기" : "다시 만나 반가워요"}</h1>
    </div>
  ),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => mocks.session,
}));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}{location.search}</output>;
}

function entry(mode: "login" | "signup") {
  return (
    <MemoryRouter initialEntries={[`/auth/${mode}`]}>
      <AuthEntryPage mode={mode} />
      <LocationProbe />
    </MemoryRouter>
  );
}

/** 이 기기에 저장된 작품 목록(스튜디오 작품 보관소)을 다른 도메인 내부 모듈 없이 읽는다. */
type StoredProject = { readonly kind?: string; readonly templateId?: string };
function storedProjects(): readonly StoredProject[] {
  const raw = window.localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY_FOR_PORTABILITY);
  return raw ? (JSON.parse(raw) as { readonly projects?: readonly StoredProject[] }).projects ?? [] : [];
}

/** 늦게 받는 생성 코드와 그 뒤의 화면 갱신이 끝날 때까지 기다린다. */
const settle = async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("AuthEntryPage", () => {
  it("shows a skeleton instead of the form until the session check finishes, then renders the form in the page body", () => {
    mocks.session = { data: null, ready: false, status: "unauthenticated", update: async () => null };
    const { rerender } = render(entry("login"));
    // 세션 확인 전에는 폼을 그리지 않는다(로그인된 사용자에게 폼이 잠깐 보이는 깜빡임 방지).
    expect(screen.queryByTestId("auth-form")).toBeNull();
    expect(screen.getByRole("status", { name: "세션을 확인하고 있어요" })).toBeTruthy();

    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    rerender(entry("login"));
    const form = screen.getByTestId("auth-form");
    expect(form.getAttribute("data-mode")).toBe("login");
    // 자동 대화상자가 아니라 페이지 본문 폼(page 변형)으로 그린다.
    expect(form.getAttribute("data-variant")).toBe("page");
    expect(screen.queryByRole("dialog")).toBeNull();
    // 폼 아래에는 강조된 "로그인 없이 그리기" 경로, 저장 위치 한 줄, 닫힌 단일 깊이 <details>, 약관 두 줄만 남는다.
    const aside = screen.getByRole("group", { name: "로그인 없이" });
    const quickDraw = within(aside).getByRole("link", { name: /로그인 없이 그리기/ });
    expect(quickDraw.getAttribute("href")).toBe("/create");
    expect(quickDraw.className).toContain("min-h-11");
    const disclosure = screen.getByTestId("auth-guest-options-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("details")).toBeNull();
    expect(within(disclosure).getByRole("link", { name: "둘러보기" }).getAttribute("href")).toBe("/home");
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    const legal = screen.getByRole("navigation", { name: "약관" });
    expect(within(legal).getByRole("link", { name: "이용약관" }).getAttribute("href")).toBe("/terms");
    expect(within(legal).getByRole("link", { name: "개인정보처리방침" }).getAttribute("href")).toBe("/privacy");
    // 저장 위치(데이터를 잃을 수 있는 정보)는 한 줄로 남긴다.
    expect(screen.getByText("로그인 전 작업은 이 브라우저에만 저장돼요")).toBeTruthy();
  });

  it("항구 원고 두 장은 입력 폼과 분리하고 그림을 못 받으면 선화로 바꾼다", () => {
    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    const { container } = render(entry("login"));
    const sheet = container.querySelector('.auth-manuscript[aria-hidden="true"]');
    const cuts = [...(sheet?.querySelectorAll("img") ?? [])];
    expect(cuts.map((image) => image.getAttribute("src"))).toEqual([
      "/brand/ink-tide/chase-small.jpg",
      "/brand/ink-tide/sunset-small.jpg",
    ]);
    expect(cuts.every((image) => image.alt === "" && image.getAttribute("loading") === "lazy")).toBe(true);
    const form = screen.getByTestId("auth-form");
    if (!cuts[0]) throw new Error("첫 컷이 필요합니다.");
    fireEvent.error(cuts[0]);
    expect(sheet?.querySelector("img")?.getAttribute("src")).toBe("/brand/manuscript-cards/start-tall.svg");
    expect(screen.getByTestId("auth-form")).toBe(form);
  });

  it("데이터 절약 설정에서는 처음부터 한 장의 선화만 쓴다", () => {
    vi.stubGlobal("navigator", { ...navigator, connection: { saveData: true } });
    const { container } = render(entry("signup"));
    expect(container.querySelectorAll(".auth-manuscript img")).toHaveLength(1);
    expect(container.querySelector(".auth-manuscript img")?.getAttribute("srcset")).toBeNull();
  });

  it("게스트 둘러보기는 닫힌 보조 안내 안에 하나로만 있고, 누르면 게스트 세션을 열고 작업 홈으로 간다", () => {
    window.localStorage.clear();
    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    render(entry("login"));
    const disclosure = screen.getByTestId("auth-guest-options-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    disclosure.open = true;
    const browse = within(disclosure).getByRole("link", { name: "둘러보기" });
    expect(screen.getAllByText("둘러보기")).toHaveLength(1);
    expect(getGuestIdentity()).toBeNull();
    fireEvent.click(browse);
    expect(getGuestIdentity()).not.toBeNull();
    expect(screen.getByLabelText("location").textContent).toBe("/home");
    endGuestSession();
  });

  it("\"로그인 없이 그리기\"는 홈과 같이 한 번에 새 웹툰 원고를 열고, 호버·포커스만으로는 만들지 않는다", async () => {
    window.localStorage.clear();
    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    render(entry("login"));
    const start = screen.getByRole("link", { name: /로그인 없이 그리기/ });
    fireEvent.mouseEnter(start);
    start.focus();
    await settle();
    expect(storedProjects()).toHaveLength(0);
    fireEvent.click(start);
    fireEvent.click(start);
    await settle();
    const projects = storedProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({ kind: "webtoon", templateId: "webtoon-vertical" });
    expect(screen.getByLabelText("location").textContent).toMatch(/\?workspace=comic&uiMode=basic&startTool=draw$/u);
  });

  it("저장하지 못하면 로그인 화면에 머물며 이유와 \"저장 없이 그려 보기\"를 알린다(영어도 같다)", async () => {
    window.localStorage.clear();
    useI18n.setState({ lang: "en" });
    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    render(entry("signup"));
    const start = screen.getByRole("link", { name: /Draw without signing in/ });
    fireEvent.click(start);
    await settle();
    expect(screen.getByLabelText("location").textContent).toBe("/auth/signup");
    const alert = screen.getByRole("alert");
    expect(start.getAttribute("aria-describedby")).toBe(alert.id);
    expect(within(alert).getByRole("link", { name: /Draw without saving/ }).getAttribute("href")).toBe("/studio/canvas");
    expect(alert.textContent).not.toMatch(/[가-힣]/u);
    expect(start.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("auth-guest-options-disclosure").textContent).not.toMatch(/[가-힣]/u);
  });

  it("uses the sign-up mode for the sign-up address", () => {
    mocks.session = { data: null, ready: true, status: "unauthenticated", update: async () => null };
    render(entry("signup"));
    const form = screen.getByTestId("auth-form");
    expect(form.getAttribute("data-mode")).toBe("signup");
    expect(form.getAttribute("data-variant")).toBe("page");
    expect(screen.getByRole("heading", { level: 1, name: "계정 만들기" })).toBeTruthy();
  });

  it("never renders the form for a signed-in account and offers the next places instead", () => {
    mocks.session = {
      data: { user: { id: "u1", name: "하린", email: "harin@example.com" } },
      ready: true,
      status: "authenticated",
      update: async () => null,
    } as SessionContextValue;
    render(entry("login"));
    expect(screen.queryByTestId("auth-form")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "이미 로그인되어 있어요" })).toBeTruthy();
    expect(screen.queryByText(/하린|harin@example.com/)).toBeNull();
    const studio = screen.getByRole("link", { name: "스튜디오 열기" });
    const next = within(screen.getByRole("navigation", { name: "로그인 후 이동" }));
    expect(next.getAllByRole("link")[0]).toBe(studio);
    expect(studio.getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("link", { name: "새 작품 만들기" }).getAttribute("href")).toBe("/studio/new");
    const my = next.getByRole("link", { name: "내 공간" });
    expect(my.getAttribute("href")).toBe("/my");
    fireEvent.click(my);
    expect(screen.getByLabelText("location").textContent).toBe("/my");
    expect(storedProjects()).toHaveLength(0);
  });

  it("does not infer a new signup from a pre-existing session or expose an email fallback", () => {
    useI18n.setState({ lang: "en" });
    mocks.session = {
      data: { user: { id: "returning", name: null, email: "private@example.test" } },
      ready: true,
      status: "authenticated",
      update: async () => null,
    } as SessionContextValue;
    render(entry("signup"));
    expect(screen.getByRole("heading", { level: 1, name: "You're already signed in" })).toBeTruthy();
    expect(screen.queryByText(/private@example.test|You're all signed up/u)).toBeNull();
    expect(screen.queryByTestId("auth-form")).toBeNull();
    const create = screen.getByRole("link", { name: "Create a new work" });
    expect(create.getAttribute("href")).toBe("/studio/new");
    // Links crossing into Studio intentionally use native document navigation.
    expect(screen.getByLabelText("location").textContent).toBe("/auth/signup");
    expect(storedProjects()).toHaveLength(0);
  });
});
