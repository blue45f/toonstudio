// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAssetPointsStore, type AssetPointEvent } from "@/domains/account/public/asset-points";
import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { LearnPage } from "./LearnPage";
import { CLASS_ENROLLMENT_STORAGE_KEY, classEnrollmentStorageKey } from "./learning-classes";

const mocks = vi.hoisted(() => ({
  ensureAccount: vi.fn((_action: string) => true),
  session: {
    data: null as null | { user: { id: string } },
    status: "unauthenticated",
  },
}));

vi.mock("@/domains/auth/public/account-gate", () => ({
  useAccountGate: () => ({ ensureAccount: mocks.ensureAccount }),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: mocks.session.data,
    status: mocks.session.status,
    ready: true,
    update: async () => null,
  }),
}));

function renderClasses() {
  return render(
    <MemoryRouter initialEntries={["/learn/classes"]}>
      <Routes>
        <Route path="/learn/*" element={<LearnPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function login() {
  mocks.session.data = { user: { id: "user-1" } };
  mocks.session.status = "authenticated";
}

/** 지갑 스토어에 포인트를 심는다 (일원화 이후 원장의 정본은 스토어 상태다). */
function seedPoints(amount: number) {
  const now = new Date();
  const events: AssetPointEvent[] = [
    {
      id: "ape_000001",
      kind: "earn",
      amount,
      activityKey: "cuts.clip.published",
      sourceRef: "seed",
      occurredAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ];
  useAssetPointsStore.setState({ events, nextSeq: 2 });
}

function storedPointEvents(): readonly AssetPointEvent[] {
  return useAssetPointsStore.getState().events;
}

function storedEnrollments(): Record<string, { status: string; pointPricePaid?: number }> {
  // 등록 기록은 계정 스코프 키에 저장된다(테스트 세션 user-1).
  const raw = window.localStorage.getItem(classEnrollmentStorageKey("user-1"));
  if (!raw) return {};
  const parsed = JSON.parse(raw) as { enrollments?: Record<string, { status: string }> };
  return parsed.enrollments ?? {};
}

beforeEach(() => {
  mocks.ensureAccount.mockReset();
  mocks.ensureAccount.mockReturnValue(true);
  mocks.session.data = null;
  mocks.session.status = "unauthenticated";
  useAssetPointsStore.getState().resetForTests();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  useI18n.setState({ lang: "ko" });
  vi.unstubAllGlobals();
});

describe("클래스 페이지", () => {
  it("포인트 가격과 무료 클래스, 커리큘럼과 연결 강좌 진도를 보여준다", () => {
    renderClasses();
    expect(screen.getByRole("heading", { level: 1, name: "클래스" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "첫 회차 완성 마스터클래스" })).toBeTruthy();
    expect(screen.getByText("990P")).toBeTruthy();
    expect(screen.getAllByText("활동 포인트로 등록")).toHaveLength(7);
    expect(screen.getByText("무료")).toBeTruthy();
    expect(screen.getByText("포인트 없이 바로 등록")).toBeTruthy();
    expect(screen.queryByText(/99,000원/u)).toBeNull();
    expect(screen.queryByText(/사전 신청/u)).toBeNull();
    expect(screen.queryByText(/청구/u)).toBeNull();
    expect(screen.getByText(/포인트는 활동으로 모아요/u)).toBeTruthy();
    expect(screen.getByText(/내 포인트/u)).toBeTruthy();
    // 클래스가 8개로 늘면서 같은 강좌가 여러 클래스의 커리큘럼에 함께 나온다. 어디에 나오든 같은 강좌로 가야 한다.
    const storyBoardLinks = screen.getAllByRole("link", { name: /한 문장에서 세 컷의 이야기로/u });
    expect(storyBoardLinks.length).toBeGreaterThan(0);
    for (const link of storyBoardLinks) expect(link.getAttribute("href")).toBe("/learn/lessons/story-board");
    expect(screen.getAllByText(/연결 강좌 0\/5 완료/u)).toHaveLength(2);
  });

  it("게스트가 등록하면 일반 계정 게이트가 막고 등록·차감은 일어나지 않는다", () => {
    mocks.ensureAccount.mockReturnValue(false);
    seedPoints(2_000);
    renderClasses();
    fireEvent.click(screen.getAllByRole("button", { name: "수강 등록하기" })[0]);
    expect(mocks.ensureAccount).toHaveBeenCalledWith("save");
    expect(mocks.ensureAccount).not.toHaveBeenCalledWith("payment");
    expect(screen.queryByRole("button", { name: "포인트 사용하고 등록" })).toBeNull();
    expect(window.localStorage.getItem(CLASS_ENROLLMENT_STORAGE_KEY)).toBeNull();
    expect(storedPointEvents().filter((event) => event.kind === "spend")).toHaveLength(0);
  });

  it("포인트가 부족하면 차감 없이 부족분과 포인트 모으는 법을 안내한다", () => {
    login();
    seedPoints(100);
    renderClasses();
    fireEvent.click(screen.getAllByRole("button", { name: "수강 등록하기" })[0]);

    const guide = screen.getByRole("group", { name: /포인트 부족 안내/u });
    expect(guide.textContent).toContain("890P");
    expect(guide.textContent).toContain("990P");
    expect(guide.textContent).toContain("100P");
    expect(guide.textContent).toContain("하루 첫 로그인 10P");
    expect(guide.textContent).toContain("현금으로 살 수 없");
    expect(storedEnrollments()["first-episode-masterclass"]).toBeUndefined();
    expect(storedPointEvents().filter((event) => event.kind === "spend")).toHaveLength(0);
  });

  it("포인트가 충분하면 확인 단계를 거쳐 차감하고 등록하며, 취소하면 환불된다", async () => {
    login();
    seedPoints(2_000);
    renderClasses();

    fireEvent.click(screen.getAllByRole("button", { name: "수강 등록하기" })[0]);
    const confirm = screen.getByRole("group", { name: /등록 확인/u });
    expect(confirm.textContent).toContain("2,000P");
    expect(confirm.textContent).toContain("1,010P");
    fireEvent.click(screen.getByRole("button", { name: "포인트 사용하고 등록" }));

    expect(await screen.findByText(/수강 중/u)).toBeTruthy();
    expect(screen.getByText(/990P를 사용해 수강 등록이 완료됐어요/u)).toBeTruthy();
    expect(storedEnrollments()["first-episode-masterclass"]?.status).toBe("enrolled");
    expect(storedEnrollments()["first-episode-masterclass"]?.pointPricePaid).toBe(990);
    const spends = storedPointEvents().filter((event) => event.kind === "spend");
    expect(spends).toHaveLength(1);
    expect(spends[0].resourceId).toBe("class:first-episode-masterclass");
    expect(screen.getByText(/내 수강 클래스 1건/u)).toBeTruthy();
    expect(screen.getByText("1,010P")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "수강 취소" }));
    expect(await screen.findByText(/수강을 취소하고 990P를 돌려받았어요/u)).toBeTruthy();
    expect(storedEnrollments()["first-episode-masterclass"]?.status).toBe("cancelled");
    expect(storedPointEvents().filter((event) => event.kind === "spend_refund")).toHaveLength(1);
    expect(screen.getByText("2,000P")).toBeTruthy();
  });

  it("무료 클래스는 확인 단계 없이 바로 등록되고 포인트는 차감되지 않는다", async () => {
    login();
    renderClasses();

    fireEvent.click(screen.getAllByRole("button", { name: "수강 등록하기" })[1]);

    expect(await screen.findByText(/무료로 수강 등록이 완료됐어요/u)).toBeTruthy();
    expect(storedEnrollments()["visual-finish-class"]?.status).toBe("enrolled");
    expect(storedEnrollments()["visual-finish-class"]?.pointPricePaid).toBe(0);
    expect(storedPointEvents()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "포인트 사용하고 등록" })).toBeNull();
  });

  it("간편↔전문가 밀도 전환 시 텔레메트리 공시가 리마운트 없이 동기화되고 포털 이탈·중첩 details가 없다", () => {
    const { container } = renderClasses();
    const root = screen.getByTestId("learning-classes-root");
    const disclosure = screen.getByTestId("learning-classes-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("learning-classes-telemetry-hud");

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.contains(hud)).toBe(true);
    expect(summary?.className).toContain("min-h-11");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/classes-telemetry:rotate-180");
    expect(disclosure.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(root.querySelectorAll("details details")).toHaveLength(0);

    // 클래스 카드 목록 뒤에 텔레메트리 공시와 시각 히어로 앵커가 위치한다.
    const grid = container.querySelector(".learn-class-grid")!;
    expect(grid.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("learning-classes-telemetry-disclosure")).toBe(disclosure);
    expect(disclosure.open).toBe(true);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
  });

  it("오디오·영상 미디어 토글 활성 시 보조 소프트 스타일을 쓰고 주 CTA와 경쟁하지 않는다", () => {
    const { container } = renderClasses();
    const audioToggle = screen.getByTestId("learning-classes-guide-audio-toggle");
    const videoToggle = screen.getByTestId("learning-classes-overview-video-toggle");

    fireEvent.click(audioToggle);
    fireEvent.click(videoToggle);

    for (const toggle of [audioToggle, videoToggle]) {
      expect(toggle.getAttribute("aria-pressed")).toBe("true");
      expect(toggle.className).toContain("border-accent/60");
      expect(toggle.className).toContain("bg-accent-soft");
      expect(toggle.className).toContain("text-accent");
      expect(toggle.className).not.toContain("text-on-accent");
    }

    const videoEl = container.querySelector("video");
    expect(videoEl?.className).toContain("outline-1");
    expect(videoEl?.className).toContain("-outline-offset-1");
    expect(container.querySelectorAll('[data-tone="fill"]')).toHaveLength(1);
  });

  it("텔레메트리 공시를 접거나 간편 밀도로 전환하면 음성 브리핑을 즉시 중지하고 영문 모드에서 한글이 남지 않는다", () => {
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

    renderClasses();
    const disclosure = screen.getByTestId("learning-classes-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("learning-classes-audio-btn");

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

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(disclosure.textContent).toContain("Class breakdown & audio summary");
    expect(disclosure.textContent).not.toMatch(/[가-힣]/u);
  });
});
