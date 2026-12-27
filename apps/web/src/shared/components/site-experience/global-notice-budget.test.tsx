// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  PageMotionExplainerBanner,
  type PageMotionExplainerBannerProps,
} from "../PageMotionExplainerBanner";
import { SiteBetaNoticeHost } from "../site-header-beta-notice";
import {
  offerFirstVisitSiteBetaNotice,
  requestSiteBetaNotice,
  resetSiteBetaNoticeForTest,
} from "../site-header-beta-notice-store";
import { GlobalNoticeBudgetBridge } from "./GlobalNoticeBudgetBridge";
import { SiteConnectionNotice } from "./SiteConnectionNotice";
import {
  clearGlobalNoticeDismissal,
  GLOBAL_NOTICE_PRIORITY,
  resetGlobalNoticeBudgetForTest,
  syncExternalGlobalNotices,
  useGlobalNoticeBudget,
} from "./global-notice-budget";

const MOTION_GUIDE_PROPS: PageMotionExplainerBannerProps = {
  id: "budget-guide",
  locale: "ko",
  domain: "3d",
  heading: "단계별 안내 배너",
  summary: "전역 배너 우선순위 경합을 확인하는 안내입니다.",
  steps: [
    { id: "step-1", label: "준비", detail: "첫 단계 설명", previewTimeSec: 0 },
    { id: "step-2", label: "작업", detail: "둘째 단계 설명", previewTimeSec: 1.4 },
    { id: "step-3", label: "확인", detail: "셋째 단계 설명", previewTimeSec: 2.8 },
  ],
  cta: { label: "안내 보기", href: "/integrations" },
  videoSrc: "/brand/page-guides/integrations-mcp.mp4",
  posterSrc: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
  posterAlt: "안내 미리보기",
};

function BudgetProbe({
  id,
  priority,
  storageKey,
  storageScope = "session",
  revision,
}: {
  readonly id: string;
  readonly priority: number;
  readonly storageKey?: string;
  readonly storageScope?: "session" | "local" | "memory";
  readonly revision?: string;
}) {
  const budget = useGlobalNoticeBudget({
    id,
    priority,
    active: true,
    storageKey,
    storageScope,
    revision,
  });
  return (
    <div data-testid={`probe-${id}`} data-winner={String(budget.isWinner)} data-dismissed={String(budget.dismissed)}>
      {budget.isWinner ? (
        <button type="button" onClick={budget.dismiss}>
          close-{id}
        </button>
      ) : null}
    </div>
  );
}

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSiteBetaNoticeForTest();
  resetGlobalNoticeBudgetForTest();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  resetSiteBetaNoticeForTest();
  resetGlobalNoticeBudgetForTest();
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: initialLanguage });
  vi.restoreAllMocks();
});

describe("global-notice-budget priority and dismissal memory", () => {
  it("useGlobalNoticeBudget가 우선순위(오프라인 > 연결 오류 > 중요 작업 > 베타 > 모션)와 동점 선점 규칙을 지킨다", () => {
    const view = render(
      <>
        <BudgetProbe id="motion" priority={GLOBAL_NOTICE_PRIORITY.motionGuide} />
        <BudgetProbe id="beta" priority={GLOBAL_NOTICE_PRIORITY.betaFirstVisit} />
        <BudgetProbe id="task" priority={GLOBAL_NOTICE_PRIORITY.importantTask} />
        <BudgetProbe id="degraded" priority={GLOBAL_NOTICE_PRIORITY.connectionError} />
        <BudgetProbe id="offline" priority={GLOBAL_NOTICE_PRIORITY.offline} />
      </>,
    );
    expect(screen.getByTestId("probe-offline").getAttribute("data-winner")).toBe("true");
    for (const id of ["motion", "beta", "task", "degraded"]) {
      expect(screen.getByTestId(`probe-${id}`).getAttribute("data-winner")).toBe("false");
    }
    view.unmount();

    const tie = render(
      <>
        <BudgetProbe id="first" priority={GLOBAL_NOTICE_PRIORITY.importantTask} />
        <BudgetProbe id="second" priority={GLOBAL_NOTICE_PRIORITY.importantTask} />
      </>,
    );
    expect(screen.getByTestId("probe-first").getAttribute("data-winner")).toBe("true");
    expect(screen.getByTestId("probe-second").getAttribute("data-winner")).toBe("false");
    tie.unmount();

    render(
      <>
        <BudgetProbe id="site-offline" priority={GLOBAL_NOTICE_PRIORITY.offline} />
        <BudgetProbe id="pwa-offline" priority={GLOBAL_NOTICE_PRIORITY.pwaOffline} />
      </>,
    );
    expect(screen.getByTestId("probe-pwa-offline").getAttribute("data-winner")).toBe("true");
    expect(screen.getByTestId("probe-site-offline").getAttribute("data-winner")).toBe("false");
  });

  it("세션·로컬 저장소 닫기 기억과 개정 번호 재노출, 차단 시 메모리 폴백을 안전하게 처리한다", () => {
    const sessionView = render(
      <BudgetProbe id="s1" priority={GLOBAL_NOTICE_PRIORITY.offline} storageKey="offline-check" storageScope="session" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "close-s1" }));
    expect(screen.getByTestId("probe-s1").getAttribute("data-dismissed")).toBe("true");
    sessionView.unmount();

    const remounted = render(
      <BudgetProbe id="s1" priority={GLOBAL_NOTICE_PRIORITY.offline} storageKey="offline-check" storageScope="session" />,
    );
    expect(screen.getByTestId("probe-s1").getAttribute("data-dismissed")).toBe("true");
    act(() => clearGlobalNoticeDismissal("offline-check", { scope: "session" }));
    expect(screen.getByTestId("probe-s1").getAttribute("data-dismissed")).toBe("false");
    remounted.unmount();

    const revA = render(
      <BudgetProbe id="g1" priority={GLOBAL_NOTICE_PRIORITY.motionGuide} storageKey="guide-check" storageScope="local" revision="rev-a" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "close-g1" }));
    revA.unmount();

    const revARemount = render(
      <BudgetProbe id="g1" priority={GLOBAL_NOTICE_PRIORITY.motionGuide} storageKey="guide-check" storageScope="local" revision="rev-a" />,
    );
    expect(screen.getByTestId("probe-g1").getAttribute("data-dismissed")).toBe("true");
    revARemount.unmount();

    const revB = render(
      <BudgetProbe id="g1" priority={GLOBAL_NOTICE_PRIORITY.motionGuide} storageKey="guide-check" storageScope="local" revision="rev-b" />,
    );
    expect(screen.getByTestId("probe-g1").getAttribute("data-dismissed")).toBe("false");
    revB.unmount();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    render(
      <BudgetProbe id="m1" priority={GLOBAL_NOTICE_PRIORITY.motionGuide} storageKey="blocked-check" storageScope="local" />,
    );
    fireEvent.click(screen.getByRole("button", { name: "close-m1" }));
    expect(screen.getByTestId("probe-m1").getAttribute("data-dismissed")).toBe("true");
    act(() => resetGlobalNoticeBudgetForTest());
    expect(screen.getByTestId("probe-m1").getAttribute("data-dismissed")).toBe("false");
  });
});

describe("화면당 전역 안내 배너 최대 1개 상한 통합", () => {
  const countVisibleBanners = (container: HTMLElement) => {
    let count = 0;
    if ((container.querySelector(".site-connection-status")?.textContent ?? "").trim().length > 0) count += 1;
    if (document.querySelector('[data-site-beta-notice="true"]') !== null) count += 1;
    if (container.querySelector('[data-page-motion-explainer="true"]') !== null) count += 1;
    return count;
  };

  it("오프라인·베타·모션 안내가 동시에 조건을 만족해도 오프라인 1개만 보이고, 순서대로 이어받는다", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const acknowledge = vi.fn();

    const view = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteConnectionNotice />
        <SiteBetaNoticeHost />
        <PageMotionExplainerBanner {...MOTION_GUIDE_PROPS} />
      </MemoryRouter>,
    );

    act(() => {
      offerFirstVisitSiteBetaNotice(acknowledge);
    });

    expect(countVisibleBanners(view.container)).toBe(1);
    expect(screen.getByText(/인터넷 연결이 끊겼어요/u)).toBeTruthy();
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    const dismissOffline = screen.getByRole("button", { name: "연결 안내 닫기" });
    expect(dismissOffline.className).toContain("min-h-11");
    fireEvent.click(dismissOffline);

    expect(countVisibleBanners(view.container)).toBe(1);
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "확인" }));
    expect(acknowledge).toHaveBeenCalledOnce();
    expect(countVisibleBanners(view.container)).toBe(1);
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).not.toBeNull();

    const dismissGuide = screen.getByRole("button", { name: "안내 닫기" });
    expect(dismissGuide.className).toContain("min-h-11");
    fireEvent.click(dismissGuide);
    expect(countVisibleBanners(view.container)).toBe(0);

    view.unmount();

    const remounted = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteConnectionNotice />
        <PageMotionExplainerBanner {...MOTION_GUIDE_PROPS} />
      </MemoryRouter>,
    );
    expect(countVisibleBanners(remounted.container)).toBe(0);

    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    online.mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByText(/인터넷 연결이 끊겼어요/u)).toBeTruthy();
  });

  it("작업공간 빈 레일은 오탐하지 않고 고정 파일 열기 안내와 외부 중요 작업 안내만 억제한다", async () => {
    const view = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <GlobalNoticeBudgetBridge />
        <aside className="workspace-activity">
          <a href="/studio/import">기존 파일 가져오기</a>
        </aside>
        <SiteBetaNoticeHost />
        <PageMotionExplainerBanner {...MOTION_GUIDE_PROPS} />
      </MemoryRouter>,
    );

    act(() => {
      offerFirstVisitSiteBetaNotice(() => {});
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    const fixedNotice = document.createElement("aside");
    fixedNotice.className = "fixed inset-x-3 top-3 z-[92]";
    const importLink = document.createElement("a");
    importLink.href = "/studio/import";
    importLink.textContent = "Studio에서 파일 선택";
    fixedNotice.appendChild(importLink);
    await act(async () => {
      document.body.appendChild(fixedNotice);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    await act(async () => {
      fixedNotice.remove();
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();

    act(() => {
      syncExternalGlobalNotices([
        { id: "external:important-task", priority: GLOBAL_NOTICE_PRIORITY.importantTask },
      ]);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();

    act(() => {
      requestSiteBetaNotice(null);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();

    act(() => {
      syncExternalGlobalNotices([]);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();
  });

  it("영어 화면에서 새로 추가된 닫기 버튼에 한글이 섞이지 않는다", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    useI18n.setState({ lang: "en" });
    const offlineView = render(<SiteConnectionNotice />);
    expect(offlineView.container.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("button", { name: "Dismiss connection notice" })).toBeTruthy();
    offlineView.unmount();

    const guideView = render(
      <MemoryRouter>
        <PageMotionExplainerBanner
          {...MOTION_GUIDE_PROPS}
          locale="en"
          heading="Step guide"
          summary="Preview each step cleanly."
          steps={[
            { id: "s1", label: "Ready", detail: "First step", previewTimeSec: 0 },
            { id: "s2", label: "Work", detail: "Second step", previewTimeSec: 1.4 },
            { id: "s3", label: "Check", detail: "Third step", previewTimeSec: 2.8 },
          ]}
          cta={{ label: "Open guide", href: "/integrations" }}
          posterAlt="Guide preview"
        />
      </MemoryRouter>,
    );
    expect(guideView.container.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("button", { name: "Hide guide" })).toBeTruthy();
  });
});
