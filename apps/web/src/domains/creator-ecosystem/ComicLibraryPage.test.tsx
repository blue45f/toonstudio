// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { ComicLibraryPage } from "./ComicLibraryPage";

const mocks = vi.hoisted(() => ({
  userId: null as string | null,
  apiGet: vi.fn(),
}));

vi.mock("@/platform/api", () => ({
  api: {
    get: mocks.apiGet,
    put: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: mocks.userId }),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/ecosystem/library"]}>
      <ComicLibraryPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  mocks.userId = null;
  mocks.apiGet.mockImplementation(async (url: string) => {
    if (url === "/creator-ecosystem/library/me") return { items: [] };
    throw new Error(`unexpected url: ${url}`);
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.unstubAllGlobals();
});

describe("만화 라이브러리 페이지", () => {
  it("게스트에게는 로그인 후 저장할 수 있다고 안내한다", () => {
    renderPage();
    expect(screen.getByText("내 책장 저장은 로그인 후 사용할 수 있어요.")).toBeTruthy();
    expect(mocks.apiGet).not.toHaveBeenCalled();
  });

  it("로그인했고 책장이 비었으면 빈 상태와 다음 행동을 보여준다", async () => {
    mocks.userId = "me";
    renderPage();
    expect(await screen.findByText("저장한 만화·단행본이 없어요")).toBeTruthy();
    expect(screen.getByRole("link", { name: /도서 검색하러 가기/ })).toBeTruthy();
  });

  it("책장을 불러오지 못하면 오류를 알린다", async () => {
    mocks.userId = "me";
    mocks.apiGet.mockRejectedValue(new Error("network down"));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("내 책장을 불러오지 못했어요.");
  });

  it("책장 행은 표지 타일 위에 소장·읽음 상태 배지를 겹쳐 보여준다", async () => {
    mocks.userId = "me";
    mocks.apiGet.mockImplementation(async (url: string) => {
      if (url === "/creator-ecosystem/library/me") {
        return {
          items: [{
            id: "c1", isbn13: "9784088820118", title: "책장 속 만화", creator: "작가", publisher: "출판사",
            volumeLabel: "1권", coverUrl: "", ownershipStatus: "owned", readStatus: "reading",
            editionType: "standard", lentTo: "", notes: "", sourceProvider: "kakao",
            sourceUrl: "https://example.com/book", createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
          }],
        };
      }
      throw new Error(`unexpected url: ${url}`);
    });
    renderPage();
    const card = (await screen.findByRole("heading", { name: "책장 속 만화" })).closest("article");
    expect(card).toBeTruthy();
    // 상태 배지(소장/읽는 중)는 select 옵션과 별개로 표지 위에 겹쳐 보인다.
    const badges = [...(card?.querySelectorAll("span") ?? [])].filter((span) => span.className.includes("bg-scrim/70"));
    expect(badges.map((span) => span.textContent)).toEqual(["소장", "읽는 중"]);
    // 표지가 없으면 "표지 없음" 박스 대신 타이포 커버(장식 영역)가 붙는다.
    expect(card?.textContent).not.toContain("표지 없음");
    const cover = card?.querySelector("[aria-hidden='true']");
    expect(cover).toBeTruthy();
    expect(cover?.getAttribute("class")).toContain("outline-1");
    expect(cover?.getAttribute("class")).toContain("-outline-offset-1");
    expect(cover?.getAttribute("class")).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(cover?.getAttribute("class")).toContain("[[data-theme=dark]_&]:outline-white/10");

    // 상세 편집 공시는 named group/comic-detail + 비박스 헤어라인 + 모션 가드를 따른다.
    const detailFold = card?.querySelector("details");
    expect(detailFold?.className).toContain("group/comic-detail");
    expect(detailFold?.className).toContain("border-t");
    expect(detailFold?.className).not.toContain("rounded-xl");
    expect(detailFold?.querySelector("summary")?.className).toContain("min-h-11");
    expect(detailFold?.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/comic-detail:rotate-180");
    expect(detailFold?.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
  });

  it("간편↔전문가 표시 밀도 전환 시 텔레메트리 공시를 리마운트 없이 동기화하고 포털 이탈·중첩 details를 막는다", async () => {
    mocks.userId = "me";
    renderPage();
    await screen.findByText("저장한 만화·단행본이 없어요");
    const root = screen.getByTestId("comic-library-root");
    const disclosure = screen.getByTestId("comic-library-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("comic-library-telemetry-hud");
    const searchInput = screen.getByRole("searchbox", { name: "도서 검색어" });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.className).toContain("group/comic-telemetry");
    expect(disclosure.contains(hud)).toBe(true);
    expect(disclosure.querySelector("[data-surface-telemetry-fold]")).toBeNull();
    expect(root.querySelectorAll("details details")).toHaveLength(0);
    expect(summary?.className).toContain("min-h-11");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("group-open/comic-telemetry:rotate-180");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(searchInput.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // 빈 책장의 내부 앵커 링크는 검색 주요 CTA와 채움 경쟁을 하지 않는다.
    const jumpLink = screen.getByRole("link", { name: /도서 검색하러 가기/ });
    expect(jumpLink.className).not.toContain("bg-accent text-on-accent");

    fireEvent.change(searchInput, { target: { value: "슬램덩크" } });

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("comic-library-telemetry-disclosure")).toBe(disclosure);
    expect(screen.getByTestId("comic-library-telemetry-hud")).toBe(hud);
    expect(disclosure.open).toBe(true);
    expect(disclosure.contains(hud)).toBe(true);
    expect(searchInput).toHaveProperty("value", "슬램덩크");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(screen.getByTestId("comic-library-telemetry-hud")).toBe(hud);
    expect(disclosure.contains(hud)).toBe(true);
  });

  it("텔레메트리 공시를 접거나 간편 밀도로 전환하면 음성 브리핑을 중지하고 버튼 상태를 초기화한다", async () => {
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
    const disclosure = screen.getByTestId("comic-library-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("comic-library-audio-btn");

    fireEvent.click(btn);
    expect(speak).not.toHaveBeenCalled();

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
