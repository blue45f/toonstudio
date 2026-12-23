// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CollaborationList } from "@toonstudio/contracts/collaboration";

import { CollaborationBoardPage } from "./CollaborationBoardPage";
import {
  COLLABORATION_ADVANCED_SUITES,
  COLLABORATION_QUICK_MATCH_SCENARIOS,
  applyQuickMatchToSearchParams,
  clearCollaborationQuickMatchParams,
  hasActiveCollaborationFilters,
  resolveActiveQuickMatchScenario,
} from "./collaboration-quick-match";

const list = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<CollaborationList>>());

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { list, save: vi.fn(async () => undefined) },
}));

// 하단 묶음 시험은 진입 구조만 본다. 광장 패널은 가짜로 바꿔 끼운다.
vi.mock("./hiring/MmorpgRecruitmentPlazaPanel", () => ({
  MmorpgRecruitmentPlazaPanel: () => <div data-testid="plaza-spatial-floor-canvas" />,
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="collab-location">{location.pathname}{location.search}</output>;
}

function renderBoard(initialEntry = "/collaborate") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CollaborationBoardPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  list.mockReset();
  list.mockResolvedValue({ items: [], nextCursor: null, hasMore: false, canModerate: false });
});

afterEach(() => {
  cleanup();
});

describe("collaboration-quick-match pure model", () => {
  it("4가지 긴급 협업 시나리오가 정확한 필터·작성 템플릿·3줄 체크포인트를 제공한다", () => {
    expect(COLLABORATION_QUICK_MATCH_SCENARIOS).toHaveLength(4);

    expect(
      COLLABORATION_QUICK_MATCH_SCENARIOS.map((item) => ({
        titleKo: item.titleKo,
        type: item.filterType,
        role: item.filterRole,
        template: item.template,
        href: item.composeHref,
        checkpointCount: item.checkpoints.length,
      })),
    ).toEqual([
      {
        titleKo: "마감 임박 선화·채색 보조",
        type: "commission",
        role: "ink",
        template: "ink",
        href: "/collaborate/new?template=ink",
        checkpointCount: 3,
      },
      {
        titleKo: "3D·배경 컷 외주",
        type: "commission",
        role: "background",
        template: "background",
        href: "/collaborate/new?template=background",
        checkpointCount: 3,
      },
      {
        titleKo: "장기 연재 파트너 구함",
        type: "team",
        role: "story",
        template: "team",
        href: "/collaborate/new?template=team",
        checkpointCount: 3,
      },
      {
        titleKo: "내 포트폴리오·가능 일정 홍보",
        type: "available",
        role: "all",
        template: "ink",
        href: "/collaborate/new?template=ink",
        checkpointCount: 3,
      },
    ]);
  });

  it("시나리오 선택 시 type과 role을 동시 적용하고 cursor를 제거하며, 재선택 시 해제한다", () => {
    const [inkScenario, , , portfolioScenario] = COLLABORATION_QUICK_MATCH_SCENARIOS;
    expect(inkScenario).toBeDefined();
    expect(portfolioScenario).toBeDefined();
    if (!inkScenario || !portfolioScenario) return;

    const applied = applyQuickMatchToSearchParams(
      new URLSearchParams("cursor=next-page&q=판타지"),
      inkScenario,
    );
    expect(applied.get("cursor")).toBeNull();
    expect(applied.get("type")).toBe("commission");
    expect(applied.get("role")).toBe("ink");
    expect(applied.get("q")).toBe("판타지");
    expect(resolveActiveQuickMatchScenario(applied)?.id).toBe("deadline-ink-assist");
    expect(hasActiveCollaborationFilters(applied)).toBe(true);

    const toggledOff = applyQuickMatchToSearchParams(applied, inkScenario);
    expect(toggledOff.get("type")).toBeNull();
    expect(toggledOff.get("role")).toBeNull();
    expect(resolveActiveQuickMatchScenario(toggledOff)).toBeNull();

    const availableApplied = applyQuickMatchToSearchParams(applied, portfolioScenario);
    expect(availableApplied.get("type")).toBe("available");
    expect(availableApplied.get("role")).toBeNull();
    expect(resolveActiveQuickMatchScenario(availableApplied)?.id).toBe("portfolio-availability");

    const cleared = clearCollaborationQuickMatchParams(
      new URLSearchParams("view=saved&type=commission&role=ink&q=판타지"),
    );
    expect(cleared.toString()).toBe("view=saved");
  });
});

describe("CollaborationQuickMatchStrip + CollaborationBoardPage integration", () => {
  it("1탭으로 type+role 필터를 동시 적용하고 예시 공고 작성·초기화를 제공한다", async () => {
    renderBoard();

    // 상황 카드는 필터를 펼치면 바로 보인다.
    expect(screen.queryByTestId("collaboration-quick-match-strip")).toBeNull();
    fireEvent.click(screen.getByTestId("collab-filter-toggle"));
    const strip = screen.getByTestId("collaboration-quick-match-strip");
    expect(screen.queryByTestId("collaboration-quick-match-active-guide")).toBeNull();

    fireEvent.click(within(strip).getByRole("button", { name: /마감 임박 선화·채색 보조/u }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { type: "commission", role: "ink" },
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByTestId("collab-location").textContent).toBe(
      "/collaborate?type=commission&role=ink",
    );

    const guide = screen.getByTestId("collaboration-quick-match-active-guide");
    expect(within(guide).getAllByRole("listitem")).toHaveLength(3);
    // 거래 전에 정할 셋은 카드 안 카드가 아니라 1→2→3으로 이어진 단계 도식이다(장식 번호 "01" 대신 순서 번호).
    expect(guide.querySelectorAll(".collab-qm-step-chip")).toHaveLength(3);
    expect([...guide.querySelectorAll(".collab-qm-step-chip")].map((chip) => chip.textContent)).toEqual(["1", "2", "3"]);
    expect(guide.querySelectorAll(".collab-qm-step-link")).toHaveLength(2);
    expect(guide.querySelector("li[class*='rounded']")).toBeNull();
    // 상황 카드는 한 줄 레일에 있고, 묶음은 바깥 카드가 아니다.
    expect(strip.querySelector(".collab-qm-rail")?.children).toHaveLength(4);
    expect(
      screen.getByTestId("collaboration-quick-match-compose-cta").getAttribute("href"),
    ).toBe("/collaborate/new?template=ink");

    fireEvent.click(within(strip).getByRole("button", { name: /3D·배경 컷 외주/u }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { type: "commission", role: "background" },
        expect.any(AbortSignal),
      ),
    );
    expect(
      screen.getByTestId("collaboration-quick-match-compose-cta").getAttribute("href"),
    ).toBe("/collaborate/new?template=background");

    fireEvent.click(within(strip).getByRole("button", { name: /장기 연재 파트너 구함/u }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { type: "team", role: "story" },
        expect.any(AbortSignal),
      ),
    );
    expect(
      screen.getByTestId("collaboration-quick-match-compose-cta").getAttribute("href"),
    ).toBe("/collaborate/new?template=team");

    fireEvent.click(within(strip).getByRole("button", { name: /내 포트폴리오·가능 일정 홍보/u }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { type: "available" },
        expect.any(AbortSignal),
      ),
    );

    fireEvent.click(screen.getByTestId("collaboration-quick-match-reset"));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({}, expect.any(AbortSignal)),
    );
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate");
    expect(screen.queryByTestId("collaboration-quick-match-active-guide")).toBeNull();
  });

  it("하단 협업 도구는 넷을 접어 두고, 구인 광장은 같은 모양의 한 줄 단추로 광장 보기를 연다", () => {
    renderBoard();

    // 데이터 5개는 그대로다. 광장만 접힘 상자 대신 보기로 데려가는 단추가 된다.
    expect(COLLABORATION_ADVANCED_SUITES).toHaveLength(5);
    const hub = screen.getByTestId("collaboration-advanced-suites-hub");
    const crewDetails = screen.getByTestId("collab-suite-disclosure-crew-planner") as HTMLDetailsElement;
    const quoteDetails = screen.getByTestId("collab-suite-disclosure-instant-quote") as HTMLDetailsElement;
    const huddleDetails = screen.getByTestId("collab-suite-disclosure-topic-huddle") as HTMLDetailsElement;
    const rbacDetails = screen.getByTestId("collab-suite-disclosure-security-rbac") as HTMLDetailsElement;
    expect(hub.querySelectorAll("details.collab-suite-disclosure")).toHaveLength(4);
    expect(screen.queryByTestId("collab-suite-disclosure-recruitment-plaza")).toBeNull();

    expect(crewDetails.open).toBe(false);
    expect(quoteDetails.open).toBe(false);
    expect(huddleDetails.open).toBe(false);
    expect(rbacDetails.open).toBe(false);
    // 접힌 상자 안에서라도 광장을 미리 마운트하지 않는다.
    expect(screen.queryByTestId("plaza-spatial-floor-canvas")).toBeNull();

    // 한 줄 단추는 묶음 안 원래 자리(회차별 대화방과 역할별 권한 사이)에 있다.
    const plazaRow = screen.getByTestId("collab-suite-jump-recruitment-plaza");
    expect(plazaRow.tagName).toBe("BUTTON");
    expect(plazaRow.textContent).toContain("구인 광장");
    expect(plazaRow.textContent).toContain("급한 대타와 팀 빈자리 찾기");
    expect(plazaRow.previousElementSibling).toBe(huddleDetails);
    expect(plazaRow.nextElementSibling).toBe(rbacDetails);
    expect(screen.getAllByTestId("collab-suite-jump-recruitment-plaza")).toHaveLength(1);

    fireEvent.click(screen.getByTestId("collab-suite-jump-instant-quote"));
    expect(quoteDetails.open).toBe(true);
    fireEvent.click(screen.getByTestId("collab-suite-jump-security-rbac"));
    expect(rbacDetails.open).toBe(true);

    fireEvent.click(plazaRow);
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?view=plaza");
    expect(document.querySelector("#collab-view-switch button")?.textContent).toBe("구인 광장");
    expect(screen.getAllByTestId("plaza-spatial-floor-canvas")).toHaveLength(1);
    expect(screen.queryByTestId("collaboration-quick-match-strip")).toBeNull();
  });

  it("협업 도구는 펼침 목록 하나만 두고(같은 항목의 칩 줄 없음), 광장 줄은 걸어 둔 필터를 그대로 둔 채 광장 보기로 바꾼다", () => {
    renderBoard("/collaborate?type=commission&role=ink");

    // 칩 줄은 아래 펼침 목록과 같은 항목이라 두 번째 진입이다 — 펼침 목록만 남긴다.
    expect(screen.queryByRole("navigation", { name: "협업 고급 도구 빠른 이동" })).toBeNull();
    expect(screen.queryByTestId("collab-suite-nav-recruitment-plaza")).toBeNull();
    expect(screen.queryByText(/구인 광장은 광장 보기로 열려요/u)).toBeNull();
    fireEvent.click(screen.getByTestId("collab-suite-jump-recruitment-plaza"));
    expect(screen.getByTestId("collab-location").textContent).toBe("/collaborate?type=commission&role=ink&view=plaza");
    expect(screen.getAllByTestId("plaza-spatial-floor-canvas")).toHaveLength(1);
    expect(screen.queryByTestId("collab-suite-disclosure-recruitment-plaza")).toBeNull();
  });

  it("신규 TSX/CSS 소스에 하드코딩 HEX·금지 모션·any가 0건이고 reduced-motion을 포함한다", () => {
    const dir = resolve(process.cwd(), "apps/web/src/domains/collaboration");
    const tsx = readFileSync(resolve(dir, "CollaborationQuickMatchStrip.tsx"), "utf8");
    const model = readFileSync(resolve(dir, "collaboration-quick-match.ts"), "utf8");
    const css = readFileSync(resolve(dir, "collaboration-quick-match.css"), "utf8");

    for (const source of [tsx, model, css]) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source).not.toMatch(/\b(?:transition-all|animate-bounce|animate-ping|animate-spin|animate-pulse)\b/u);
      expect(source).not.toMatch(/@ts-nocheck/u);
    }
    expect(css).toContain("prefers-reduced-motion: reduce");
    // 카드 위쪽 색 줄(inset 그림자) 무늬와 상황 묶음의 바깥 카드 면을 쓰지 않는다.
    expect(css).not.toMatch(/inset\s+0\s+2px/u);
    const shellRule = /\.collab-qm-shell\s*\{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(shellRule).not.toMatch(/background|border-radius|box-shadow/u);
    expect(shellRule).toContain("border-top");
    const board = readFileSync(resolve(dir, "CollaborationBoardPage.tsx"), "utf8");
    expect(board).not.toMatch(/inset_0_2px/u);
    expect(tsx).toContain("min-h-11");
    expect(tsx).toContain("[word-break:keep-all]");
    expect(tsx).toContain("tabular-nums");
  });
});
