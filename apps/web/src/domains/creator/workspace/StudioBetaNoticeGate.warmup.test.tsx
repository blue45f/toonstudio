// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteBetaNoticeHost } from "@/shared/components/site-header-beta-notice";
import { resetSiteBetaNoticeForTest } from "@/shared/components/site-header-beta-notice-store";
import { useI18n } from "@/shared/lib/i18n";

import { StudioBetaNoticeGate } from "../StudioBetaNoticeGate";

/** 게이트는 첫 방문 정책만 갖고, 말풍선은 머리(또는 작업공간 탐색)의 자리가 그린다. 실제 앱처럼 둘을 함께 둔다. */
function Shell({ pathname }: { readonly pathname: string }) {
  return (
    <MemoryRouter initialEntries={[pathname]}>
      <SiteBetaNoticeHost />
      <StudioBetaNoticeGate pathname={pathname} />
    </MemoryRouter>
  );
}

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
}));

vi.mock("@/platform/service-capability-state", () => ({
  useServiceCapabilityState: () => mocks.state,
}));

const baseState = {
  checking: false,
  report: null,
  lastError: null,
  nextProbeAt: null,
  recoveredAt: null,
};

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  mocks.state = { ...baseState, status: "degraded", warmingUp: true };
});

afterEach(() => {
  cleanup();
  resetSiteBetaNoticeForTest();
  window.localStorage.clear();
  useI18n.setState({ lang: initialLanguage });
});

describe("StudioBetaNoticeGate 서비스 웜업 순차 표시", () => {
  it("연결 준비(웜업) 칩이 떠 있는 동안에는 베타 안내를 열지 않는다", () => {
    render(<Shell pathname="/studio" />);

    expect(screen.queryByRole("region")).toBeNull();
    expect(document.querySelector("[data-site-beta-notice]")).toBeNull();
  });

  it("웜업이 끝나면 같은 방문에서도 베타 안내가 이어서 열린다", () => {
    const { rerender } = render(<Shell pathname="/studio" />);
    expect(screen.queryByRole("region")).toBeNull();

    mocks.state = { ...baseState, status: "available", warmingUp: false };
    rerender(<Shell pathname="/studio" />);

    expect(
      screen.getByRole("region", {
        name: "툰스튜디오는 현재 베타 테스트 중이에요",
      }),
    ).toBeTruthy();
  });

  it("웜업이 아닌 연결 저하에서는 안내를 미루지 않는다", () => {
    mocks.state = { ...baseState, status: "degraded", warmingUp: false };
    render(<Shell pathname="/create" />);

    expect(screen.getByRole("region")).toBeTruthy();
  });

  it("서비스 상태를 아직 모르는 동안에도 안내를 미루지 않는다", () => {
    mocks.state = { ...baseState, status: "unknown", warmingUp: true };
    render(<Shell pathname="/studio" />);

    expect(screen.getByRole("region")).toBeTruthy();
  });
});
