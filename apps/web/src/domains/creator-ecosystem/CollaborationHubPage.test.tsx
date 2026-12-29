// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { CollaborationHubPage } from "./CollaborationHubPage";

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

const CREATOR = {
  userId: "u9",
  name: "별작가",
  avatar: null,
  acceptedTypes: ["goods"],
  acceptUnverified: true,
  note: "굿즈 협업 환영합니다.",
};

function mockApiSuccess() {
  mocks.apiGet.mockImplementation(async (url: string) => {
    if (url === "/creator-ecosystem/collaboration/creators") return { items: [CREATOR] };
    if (url.endsWith("/me/preferences")) {
      return { item: { discoverable: true, acceptedTypes: ["goods"], acceptUnverified: false, note: "" } };
    }
    if (url.endsWith("/me/business-profile")) return { item: null };
    if (url.endsWith("/me/inbox") || url.endsWith("/me/sent")) return { items: [] };
    throw new Error(`unexpected url: ${url}`);
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/ecosystem/collaboration"]}>
      <CollaborationHubPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  mocks.userId = null;
  mockApiSuccess();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.unstubAllGlobals();
});

function chooseScreen(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /협업 작업$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("협업 허브 페이지", () => {
  it("게스트에게 로그인 안내와 공개 작가 목록을 보여준다", async () => {
    renderPage();
    expect(await screen.findByText("별작가")).toBeTruthy();
    expect(
      screen.getByText(/작가 제안 설정, 기업 인증, 제안 송수신은 로그인 후 사용할 수 있어요/),
    ).toBeTruthy();
    // 비공개 설정 API는 로그인 전에는 호출하지 않는다
    expect(mocks.apiGet).toHaveBeenCalledTimes(1);
    expect(mocks.apiGet).toHaveBeenCalledWith("/creator-ecosystem/collaboration/creators");
  });

  it("로그인하면 개인 설정까지 불러온다", async () => {
    mocks.userId = "me";
    renderPage();
    expect(await screen.findByText("별작가")).toBeTruthy();
    expect(mocks.apiGet).toHaveBeenCalledWith("/creator-ecosystem/collaboration/me/preferences");
    expect(mocks.apiGet).toHaveBeenCalledWith("/creator-ecosystem/collaboration/me/inbox");
  });

  it("제안 목적 화면에서 입력한 내용을 다른 화면 왕복 후 보존한다", async () => {
    mocks.userId = "me";
    renderPage();
    const creator = await screen.findByRole("button", { name: /별작가/ });
    fireEvent.click(creator);
    const title = screen.getByPlaceholderText("제안 제목");
    fireEvent.change(title, { target: { value: "미저장 협업 제안" } });
    chooseScreen("받은 제안");
    expect(screen.getByRole("heading", { level: 2, name: "받은 제안" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "보낸 제안" })).toBeNull();
    chooseScreen("제안 작성");
    expect(screen.getByPlaceholderText("제안 제목")).toBe(title);
    expect(title).toHaveProperty("value", "미저장 협업 제안");
  });

  it("작가 목록을 불러오지 못하면 오류를 알린다", async () => {
    mocks.apiGet.mockRejectedValue(new Error("network down"));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("협업 가능한 작가를 불러오지 못했어요.");
  });

  it("작가 목록이 첫 화면에 오고 타일마다 아트 밴드가 붙는다", async () => {
    renderPage();
    const directoryHeading = await screen.findByRole("heading", { name: "협업 가능한 작가" });
    expect(screen.queryByRole("heading", { name: "실시간 공동 캔버스" })).toBeNull();
    const canvasHeading = screen.getByRole("heading", { name: "실시간 공동 캔버스", hidden: true });
    // 디렉터리 섹션이 캔버스 섹션보다 문서 순서상 앞에 있다.
    expect(
      directoryHeading.compareDocumentPosition(canvasHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const tile = screen.getByRole("button", { name: /별작가/ });
    // 아바타가 없는 작가는 이름 타이포 커버 밴드(장식 영역)를 단다.
    expect(tile.querySelector("[aria-hidden='true']")).toBeTruthy();
    chooseScreen("공동 캔버스");
    expect(screen.getByRole("heading", { name: "실시간 공동 캔버스" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "협업 가능한 작가" })).toBeNull();
  });

  it("간편↔전문가 표시 밀도 전환 시 텔레메트리 공시를 리마운트 없이 동기화하고 포털 이탈·중첩 details를 막는다", async () => {
    mocks.userId = "me";
    renderPage();
    const creator = await screen.findByRole("button", { name: /별작가/ });
    const root = screen.getByTestId("collaboration-hub-root");
    const disclosure = screen.getByTestId("collaboration-hub-telemetry-disclosure") as HTMLDetailsElement;
    const summary = disclosure.querySelector("summary");
    const hud = screen.getByTestId("collaboration-hub-telemetry-hud");

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(disclosure.className).toContain("group/collab-telemetry");
    expect(disclosure.contains(hud)).toBe(true);
    expect(disclosure.querySelector("[data-surface-telemetry-fold]")).toBeNull();
    expect(root.querySelectorAll("details details")).toHaveLength(0);
    expect(summary?.className).toContain("min-h-11");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("group-open/collab-telemetry:rotate-180");
    expect(summary?.querySelector("svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");
    expect(creator.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(creator);
    const titleInput = screen.getByPlaceholderText("제안 제목");
    fireEvent.change(titleInput, { target: { value: "밀도 전환 보존 테스트" } });

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("expert");
    expect(screen.getByTestId("collaboration-hub-telemetry-disclosure")).toBe(disclosure);
    expect(screen.getByTestId("collaboration-hub-telemetry-hud")).toBe(hud);
    expect(disclosure.open).toBe(true);
    expect(disclosure.contains(hud)).toBe(true);
    expect(screen.getByPlaceholderText("제안 제목")).toBe(titleInput);
    expect(titleInput).toHaveProperty("value", "밀도 전환 보존 테스트");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(root.getAttribute("data-ui-experience")).toBe("simple");
    expect(disclosure.open).toBe(false);
    expect(screen.getByTestId("collaboration-hub-telemetry-hud")).toBe(hud);
    expect(disclosure.contains(hud)).toBe(true);
  });

  it("텔레메트리 공시를 접거나 간편 밀도로 전환하면 진행 중인 음성 브리핑을 즉시 중지한다", async () => {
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
    await screen.findByText("별작가");
    const disclosure = screen.getByTestId("collaboration-hub-telemetry-disclosure") as HTMLDetailsElement;
    const btn = screen.getByTestId("collaboration-hub-audio-btn");

    // 닫힌 상태(active=false)에서는 재생되지 않는다.
    fireEvent.click(btn);
    expect(speak).not.toHaveBeenCalled();

    // 1) 직접 공시를 열어 브리핑 실행 후 접는 경로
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
    expect(btn.textContent).toContain("현황 읽어주기");

    // 2) 전문가 밀도에서 실행 후 간편 밀도로 전환하는 경로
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
    expect(btn.textContent).toContain("현황 읽어주기");
  });

  it("공동 캔버스 링크와 빈 상태 화면 전환 버튼은 소프트 스타일을 써 활성 화면당 채워진 주요 CTA를 최대 1개로 유지한다", async () => {
    mocks.userId = "me";
    mocks.apiGet.mockImplementation(async (url: string) => {
      if (url === "/creator-ecosystem/collaboration/creators") return { items: [] };
      if (url.endsWith("/me/preferences")) {
        return { item: { discoverable: false, acceptedTypes: [], acceptUnverified: false, note: "" } };
      }
      if (url.endsWith("/me/business-profile")) return { item: null };
      if (url.endsWith("/me/inbox") || url.endsWith("/me/sent")) return { items: [] };
      throw new Error(`unexpected url: ${url}`);
    });

    renderPage();
    const publishBtn = await screen.findByRole("button", { name: "프로필 공개 설정하기" });
    expect(publishBtn.className).not.toContain("bg-accent text-on-accent");
    expect(publishBtn.className).toContain("bg-accent-soft");

    chooseScreen("공동 캔버스");
    const canvasLink = screen.getByRole("link", { name: "공동 캔버스 열기" });
    expect(canvasLink.className).not.toContain("bg-accent text-on-accent");
    expect(canvasLink.className).toContain("bg-accent-soft");

    chooseScreen("제안 작성");
    const browseBtn = screen.getByRole("button", { name: "작가 목록 보기" });
    expect(browseBtn.className).not.toContain("bg-accent text-on-accent");
    expect(browseBtn.className).toContain("bg-accent-soft");

    chooseScreen("수신 설정");
    const saveSettingsBtn = screen.getByRole("button", { name: "수신 설정 저장" });
    expect(saveSettingsBtn.className).toContain("bg-accent text-on-accent");
  });
});
