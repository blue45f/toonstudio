// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { MySpaceHubPage } from "./MySpaceHubPage";
import { MY_SPACE_DESTINATIONS, MY_SPACE_TILES } from "./my-space-destinations";

import type { PropsWithChildren } from "react";

const fixtures = vi.hoisted(() => ({
  continuity: {
    version: 1 as const,
    recent: [] as Array<{ id: "studio" | "ranking"; href: string; visitedAt: number }>,
    plan: null,
  },
  app: {
    reads: {} as Record<string, string>,
    ratings: {} as Record<string, number>,
    collections: [] as unknown[],
  },
  session: { status: "unauthenticated" as "unauthenticated" | "authenticated" },
  label: "창작 스튜디오",
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, value: string) => value,
  useBilingual: () => (ko: string) => ko,
  useBilingualI18nRevision: () => undefined,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

vi.mock("@/shared/lib/creator-continuity", () => ({
  subscribeCreatorContinuity: () => () => undefined,
  getCreatorContinuitySnapshot: () => fixtures.continuity,
  getCreatorContinuityServerSnapshot: () => fixtures.continuity,
  creatorDestinationLabel: () => fixtures.label,
}));

vi.mock("@/shared/lib/store", () => ({
  useHydrated: () => true,
  useApp: (selector: (state: typeof fixtures.app) => unknown) => selector(fixtures.app),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => fixtures.session,
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function MySpaceRouteProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="my-space-route">{location.pathname}{location.search}{location.hash}</output>
      <output data-testid="my-space-state">{JSON.stringify(location.state)}</output>
      <button type="button" onClick={() => navigate(-1)}>테스트 뒤로</button>
      <button type="button" onClick={() => navigate(1)}>테스트 앞으로</button>
    </>
  );
}

function renderPage(initialEntry: string | { pathname: string; search: string; hash: string; state: unknown } = "/my") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <MySpaceHubPage />
      <MySpaceRouteProbe />
    </MemoryRouter>,
  );
}

/** 폰 폭으로 맞춰 더보기가 시트로 열리게 한다. */
function phone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width: 47.99rem"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function openMore() {
  fireEvent.click(screen.getByRole("button", { name: "더보기" }));
  return screen.getByRole("dialog");
}

beforeEach(() => {
  phone();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  fixtures.continuity.recent = [];
  fixtures.app.reads = {};
  fixtures.app.ratings = {};
  fixtures.app.collections = [];
  fixtures.session.status = "unauthenticated";
  fixtures.label = "창작 스튜디오";
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.unstubAllGlobals();
});

describe("내 공간 첫 화면", () => {
  it("이어 갈 작업이 없으면 할 일은 작품 시작 하나이고, 가져오기·샘플은 더보기에 있다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "내 공간" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "작품 시작" }).getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("link", { name: "이어 하기" })).toBeNull();
    const sheet = openMore();
    expect(within(sheet).getByRole("link", { name: "파일 가져오기" }).getAttribute("href")).toBe("/studio/import");
    expect(within(sheet).getByRole("link", { name: "샘플 보기" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
  });

  it("최근 작업이 있으면 이어 하기 하나만 채운 단추로 두고 같은 주소의 두 번째 문은 없다", () => {
    const resumeHref = "/studio/p/project-1/d/document-1?resume=latest";
    fixtures.continuity.recent = [{ id: "studio", href: resumeHref, visitedAt: Date.parse("2026-09-26T01:00:00.000Z") }];
    renderPage();
    const root = screen.getByTestId("my-space-hub-root");
    expect(screen.getByRole("link", { name: "이어 하기" }).getAttribute("href")).toBe(resumeHref);
    expect(screen.getByTestId("my-space-recent-title").textContent).toBe("창작 스튜디오");
    expect([...root.querySelectorAll("a")].filter((link) => link.getAttribute("href") === resumeHref)).toHaveLength(1);
    expect(root.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("최근 화면 이름이 비면 대신 이름을 쓰고, 잘못된 주소와 시각은 건너뛴다", () => {
    fixtures.label = "  ";
    fixtures.continuity.recent = [
      { id: "ranking", href: "https://evil.example", visitedAt: Number.NaN },
      { id: "studio", href: "/studio", visitedAt: Number.NaN },
    ];
    renderPage();
    expect(screen.getByTestId("my-space-recent-title").textContent).toBe("최근 화면");
    expect(screen.getByRole("link", { name: "이어 하기" }).getAttribute("href")).toBe("/studio");
    expect(screen.getByTestId("my-space-recent").querySelectorAll("span")).toHaveLength(0);
  });

  it("그림 타일 여섯 칸이 이름표만 달고 각 목적지로 간다", () => {
    renderPage();
    const tiles = within(screen.getByRole("group", { name: "바로가기" })).getAllByRole("link");
    expect(tiles.map((tile) => tile.getAttribute("href"))).toEqual(MY_SPACE_TILES.map((tile) => tile.href));
    expect(tiles.map((tile) => tile.textContent)).toEqual(["작품 목록", "내 서재", "내 소재", "알림", "메시지", "설정"]);
    expect(screen.queryByText("이 묶음만 보기")).toBeNull();
  });

  it("모든 목적지는 타일이나 더보기에서 두 번 안에 닿는다", () => {
    renderPage();
    const tileHrefs = within(screen.getByRole("group", { name: "바로가기" })).getAllByRole("link").map((link) => link.getAttribute("href"));
    const sheet = openMore();
    const moreHrefs = within(sheet).getAllByRole("link").map((link) => link.getAttribute("href"));
    for (const entry of MY_SPACE_DESTINATIONS) {
      expect([...tileHrefs, ...moreHrefs], entry.href).toContain(entry.href);
    }
  });
});

describe("내 기록", () => {
  it("기록 수만큼 점을 채우고 설명 문장은 두지 않는다", () => {
    fixtures.app.reads = { a: "reading", b: "done", c: "done" };
    fixtures.app.ratings = { a: 4 };
    renderPage();
    const reads = screen.getByTestId("my-space-record-reads");
    expect(reads.getAttribute("data-count")).toBe("3");
    expect(reads.querySelectorAll('i[data-on="true"]')).toHaveLength(3);
    expect(screen.getByTestId("my-space-record-ratings").querySelectorAll('i[data-on="true"]')).toHaveLength(1);
    expect(screen.getByTestId("my-space-record-collections").querySelectorAll('i[data-on="true"]')).toHaveLength(0);
    expect(screen.getByTestId("my-space-records").textContent).not.toMatch(/아직|기록이 없어요/u);
  });

  it("점이 넘치면 막대로 바꿔 가장 많은 기록에 맞춰 채운다", () => {
    fixtures.app.reads = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`w${index}`, "done"]));
    renderPage();
    const reads = screen.getByTestId("my-space-record-reads");
    expect(reads.querySelector(".my-record__dots")).toBeNull();
    expect((reads.querySelector(".my-record__bar > i") as HTMLElement).style.inlineSize).toBe("100%");
  });

  it("로그인 전에는 이 기기에만 저장된다는 사실과 로그인 길을 둔다", () => {
    renderPage();
    const note = screen.getByTestId("my-space-local-note");
    expect(note.textContent).toContain("이 기기에만 저장");
    expect(within(note).getByRole("link", { name: "로그인" }).getAttribute("href")).toBe("/auth/login?next=%2Fmy");
    cleanup();
    fixtures.session.status = "authenticated";
    renderPage();
    expect(screen.queryByTestId("my-space-local-note")).toBeNull();
  });
});

describe("바로가기 찾기", () => {
  it("처음에는 닫혀 있고 더보기의 찾기로 열면 입력칸에 바로 쓴다", async () => {
    renderPage();
    expect(screen.queryByTestId("my-space-finder")).toBeNull();
    fireEvent.click(within(openMore()).getByRole("button", { name: "찾기" }));
    const input = screen.getByTestId("my-space-destination-search");
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(within(screen.getByTestId("my-space-finder-results")).getAllByRole("link")).toHaveLength(MY_SPACE_DESTINATIONS.length);
  });

  it("공유한 주소의 q로 열리고 같은 결과를 보여 준다", () => {
    renderPage("/my?q=AI");
    expect(screen.getByTestId("my-space-route").textContent).toBe("/my?q=AI");
    const results = within(screen.getByTestId("my-space-finder-results")).getAllByRole("link");
    expect(results.map((link) => link.getAttribute("href"))).toEqual(["/settings/ai"]);
  });

  it("묶음 단추가 역할을 좁히고 다시 전체로 돌린다", () => {
    renderPage("/my?role=all&q=");
    fireEvent.click(within(openMore()).getByRole("button", { name: "찾기" }));
    fireEvent.click(screen.getByTestId("my-space-role-filter-reader"));
    expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
    const reader = within(screen.getByTestId("my-space-finder-results")).getAllByRole("link");
    expect(reader.length).toBe(MY_SPACE_DESTINATIONS.filter((entry) => entry.group === "reader").length);
    expect(reader.some((link) => link.getAttribute("href") === "/library")).toBe(true);
    expect(reader.some((link) => link.getAttribute("href") === "/studio")).toBe(false);
    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-reader"), { key: "Home" });
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-all"));
  });

  it("role·q를 주소 단일 출처로 쓰고 다른 query·fragment·state와 뒤로/앞으로를 지킨다", () => {
    renderPage({ pathname: "/my", search: "?role=reader&q=%EC%84%9C%EC%9E%AC&x=1&x=2", hash: "#records", state: { source: "continuity" } });
    expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("my-space-role-filter-account"));
    fireEvent.change(screen.getByTestId("my-space-destination-search"), { target: { value: "AI" } });
    expect(screen.getByTestId("my-space-route").textContent).toBe("/my?role=account&q=AI&x=1&x=2#records");
    expect(screen.getByTestId("my-space-state").textContent).toBe('{"source":"continuity"}');
    expect(within(screen.getByTestId("my-space-finder-results")).getByRole("link", { name: "AI 연결" }).getAttribute("href")).toBe("/settings/ai");
    fireEvent.click(screen.getByRole("button", { name: "테스트 뒤로" }));
    expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByTestId("my-space-destination-search") as HTMLInputElement).value).toBe("서재");
    fireEvent.click(screen.getByRole("button", { name: "테스트 앞으로" }));
    expect(screen.getByTestId("my-space-role-filter-account").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByTestId("my-space-destination-search") as HTMLInputElement).value).toBe("AI");
  });

  it("결과가 없으면 0과 전체 보기 단추를 두고, Escape로 닫으면 주소의 role·q도 지운다", () => {
    renderPage("/my?q=zzzz-none");
    expect(screen.getByTestId("my-space-filter-empty").textContent).toContain("0");
    fireEvent.click(screen.getByTestId("my-space-filter-reset"));
    expect(screen.getByTestId("my-space-route").textContent).toBe("/my?role=all");
    expect(screen.queryByTestId("my-space-filter-empty")).toBeNull();
    fireEvent.keyDown(screen.getByTestId("my-space-destination-search"), { key: "Escape" });
    expect(screen.queryByTestId("my-space-finder")).toBeNull();
    expect(screen.getByTestId("my-space-route").textContent).toBe("/my");
  });
});

describe("표시 밀도 연동 및 텔레메트리·오디오 단순화", () => {
  it("간편 모드에서는 활동 분포 공시가 닫혀 있고 전문가 전환 시 리마운트 없이 동기화된다", () => {
    renderPage();
    const root = screen.getByTestId("my-space-hub-root");
    const disclosure = screen.getByTestId("my-space-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("my-space-telemetry-hud");

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.contains(hud)).toBe(true);
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/myspace-telemetry:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("my-space-telemetry-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
  });

  it("오디오 가이드 토글 활성 시 보조 칩 스타일을 쓰고 주 CTA 채움 단추와 경쟁하지 않는다", () => {
    renderPage();
    const root = screen.getByTestId("my-space-hub-root");
    const toggle = screen.getByTestId("my-space-guide-audio-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.className).toContain("border-accent/60");
    expect(toggle.className).toContain("bg-accent-soft");
    expect(toggle.className).toContain("text-accent");
    expect(toggle.className).not.toContain("text-on-accent");
    expect(screen.getByTestId("my-space-guide-audio-player")).toBeTruthy();
    expect(root.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("오디오 요약 공시를 접거나 간편 밀도로 전환하면 음성 브리핑을 중지하고 버튼 상태를 초기화한다", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        text: string;
        lang = "";
        rate = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    renderPage();
    const disclosure = screen.getByTestId("my-space-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("my-space-telemetry-audio-btn");

    // 1) 직접 공시를 열어 브리핑 실행 후 닫는 경로
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(speak).toHaveBeenCalledTimes(1);
    cancel.mockClear();

    disclosure.open = false;
    fireEvent(disclosure, new Event("toggle"));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");

    // 2) 전문가 밀도에서 실행 후 간편 밀도로 바꾸는 경로
    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(disclosure.open).toBe(true);
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    cancel.mockClear();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(disclosure.open).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.textContent).toContain("음성 브리핑");
  });
});
