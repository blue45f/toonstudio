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
import { SiteConnectionNotice } from "./SiteConnectionNotice";
import {
  clearGlobalNoticeDismissal,
  dismissGlobalNotice,
  GLOBAL_NOTICE_PRIORITY,
  isGlobalNoticeDismissed,
  resetGlobalNoticeBudgetForTest,
  selectGlobalNoticeWinner,
  syncExternalGlobalNotices,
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

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSiteBetaNoticeForTest();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  resetSiteBetaNoticeForTest();
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: initialLanguage });
  vi.restoreAllMocks();
});

describe("global-notice-budget pure priority and storage", () => {
  it("우선순위(오프라인 > 연결 오류 > 중요 작업 > 베타 > 모션)와 등록 순서 동점 규칙을 지킨다", () => {
    expect(selectGlobalNoticeWinner([])).toBeNull();
    expect(
      selectGlobalNoticeWinner([
        { id: "motion", priority: GLOBAL_NOTICE_PRIORITY.motionGuide, order: 1 },
        { id: "beta", priority: GLOBAL_NOTICE_PRIORITY.betaFirstVisit, order: 2 },
        { id: "task", priority: GLOBAL_NOTICE_PRIORITY.importantTask, order: 3 },
        { id: "degraded", priority: GLOBAL_NOTICE_PRIORITY.connectionError, order: 4 },
        { id: "offline", priority: GLOBAL_NOTICE_PRIORITY.offline, order: 5 },
      ])?.id,
    ).toBe("offline");
    expect(
      selectGlobalNoticeWinner([
        { id: "first", priority: GLOBAL_NOTICE_PRIORITY.importantTask, order: 1 },
        { id: "second", priority: GLOBAL_NOTICE_PRIORITY.importantTask, order: 2 },
      ])?.id,
    ).toBe("first");
    expect(
      selectGlobalNoticeWinner([
        { id: "offline", priority: GLOBAL_NOTICE_PRIORITY.offline, order: 1 },
        { id: "pwa-offline", priority: GLOBAL_NOTICE_PRIORITY.pwaOffline, order: 2 },
      ])?.id,
    ).toBe("pwa-offline");
  });

  it("세션·로컬 저장소 닫기 기억과 개정 번호 재노출, 차단 시 메모리 폴백을 안전하게 처리한다", () => {
    dismissGlobalNotice("offline-check", { scope: "session" });
    expect(isGlobalNoticeDismissed("offline-check", { scope: "session" })).toBe(true);
    clearGlobalNoticeDismissal("offline-check", { scope: "session" });
    expect(isGlobalNoticeDismissed("offline-check", { scope: "session" })).toBe(false);

    dismissGlobalNotice("guide-check", { scope: "local", revision: "rev-a" });
    expect(isGlobalNoticeDismissed("guide-check", { scope: "local", revision: "rev-a" })).toBe(true);
    expect(isGlobalNoticeDismissed("guide-check", { scope: "local", revision: "rev-b" })).toBe(false);

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    dismissGlobalNotice("blocked-check", { scope: "local" });
    expect(isGlobalNoticeDismissed("blocked-check", { scope: "local" })).toBe(true);

    resetGlobalNoticeBudgetForTest();
    expect(isGlobalNoticeDismissed("blocked-check", { scope: "local" })).toBe(false);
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

    // 오프라인 상태가 유지되는 동안 재마운트해도 닫은 오프라인·모션 안내는 다시 뜨지 않는다.
    const remounted = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteConnectionNotice />
        <PageMotionExplainerBanner {...MOTION_GUIDE_PROPS} />
      </MemoryRouter>,
    );
    expect(countVisibleBanners(remounted.container)).toBe(0);

    // 온라인 복귀 시 오프라인 닫기 기억을 비워 다음 단절에는 다시 알린다.
    online.mockReturnValue(true);
    act(() => window.dispatchEvent(new Event("online")));
    online.mockReturnValue(false);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(screen.getByText(/인터넷 연결이 끊겼어요/u)).toBeTruthy();
  });

  it("중요 작업 안내와 연결 오류(외부 동기화)는 베타·모션 안내보다 우선한다", () => {
    const view = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <SiteBetaNoticeHost />
        <PageMotionExplainerBanner {...MOTION_GUIDE_PROPS} />
      </MemoryRouter>,
    );

    act(() => {
      offerFirstVisitSiteBetaNotice(() => {});
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    act(() => {
      syncExternalGlobalNotices([
        { id: "external:important-task", priority: GLOBAL_NOTICE_PRIORITY.importantTask },
      ]);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();

    // 사용자가 직접 연 베타 안내도 오프라인/중요 작업 중에는 양보하고, 해제되면 즉시 표시된다.
    act(() => {
      requestSiteBetaNotice(null);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).toBeNull();

    act(() => {
      syncExternalGlobalNotices([]);
    });
    expect(document.querySelector('[data-site-beta-notice="true"]')).not.toBeNull();
    expect(view.container.querySelector('[data-page-motion-explainer="true"]')).toBeNull();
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
