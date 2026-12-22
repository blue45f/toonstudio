// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  approveReaderGoodsProposalByCreator,
  calculateReaderGoodsProposalSettlement,
  createReaderGoodsProposal,
  READER_GOODS_PROPOSAL_PRESETS,
  voteReaderGoodsProposal,
} from "./reader-goods-proposal";
import { StudioIpMarketAndInteractiveGuideHub } from "./StudioIpMarketAndInteractiveGuideHub";

import { useI18n } from "@/shared/lib/i18n";

beforeEach(() => act(() => useI18n.setState({ lang: "ko" })));
afterEach(() => {
  cleanup();
});

const REQUIRED_SPRITE_FILES = [
  "emblem-guide-map.webp",
  "emblem-market.webp",
  "emblem-community.webp",
  "tech-remotion.webp",
  "tool-bg3d.webp",
] as const;

const field = (name: string | RegExp) => screen.getByLabelText(name) as HTMLInputElement;
const type = (name: string | RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
const openMoneyTab = () => fireEvent.click(screen.getByRole("tab", { name: /수익 나누기·굿즈 점검/u }));

describe("독자 굿즈 제안 예시", () => {
  it("독자 역제안 굿즈(ReaderGoodsProposal) 팬 투표 목표 달성 → 작가 1클릭 승인 → 로열티 100% 정산을 검증한다", () => {
    const created = createReaderGoodsProposal({
      id: "rgp-custom-keyring",
      proposerHandle: "@webtoon_collector",
      episodeNumber: 18,
      cutReference: "EP.18 #44 빗속 질주 명장면 컷",
      productKind: "keyring",
      titleKo: "빗속 질주 투명 아크릴 키링",
      mockupNoteKo: "투명 아크릴 양면 인쇄 + 3mm 칼선 여백",
      voteGoal: 50,
      unitPriceKrw: 14_000,
      estimatedOrderQty: 300,
      proposerRoyaltyPercent: 4,
    });
    expect(created.status).toBe("voting");

    const earlyAttempt = approveReaderGoodsProposalByCreator(created, "2026-11-23T12:25:00Z");
    expect(earlyAttempt.approved).toBe(false);

    const reached = voteReaderGoodsProposal(created, 49);
    expect(reached.voteCount).toBe(50);
    expect(reached.status).toBe("goal-reached");

    const approved = approveReaderGoodsProposalByCreator(reached, "2026-11-23T12:26:00Z");
    expect(approved.approved).toBe(true);
    expect(approved.proposal.status).toBe("creator-approved");
    expect(approved.proposal.creatorApprovedAtIso).toBe("2026-11-23T12:26:00Z");

    const settlement = calculateReaderGoodsProposalSettlement(approved.proposal);
    expect(settlement.invariantVerified).toBe(true);
    expect(settlement.proposerRoyaltyKrw).toBeGreaterThan(0);
    expect(settlement.totalAllocatedNetKrw).toBe(settlement.netProfitKrw);
    expect(READER_GOODS_PROPOSAL_PRESETS.length).toBeGreaterThanOrEqual(3);
  });

  it("예제에서 승인해도 실제 제작이나 정산이 시작된 것처럼 말하지 않는다", () => {
    const proposal = { ...READER_GOODS_PROPOSAL_PRESETS[0]!, voteCount: 1_000, voteGoal: 10 };
    const { reasonKo } = approveReaderGoodsProposalByCreator(proposal, "2026-11-23T12:26:00Z");
    expect(reasonKo).toContain("예제");
    expect(reasonKo).toContain("시작되지 않아요");
    expect(reasonKo).not.toMatch(/예약됐|완료되어/u);
  });
});

describe("대본·수익·굿즈 도구 화면", () => {
  it("필수 생성 스프라이트 5종이 실제 디스크에 유효한 WebP 파일로 존재한다", () => {
    const baseDir = resolve(process.cwd(), "apps/web/public/assets/studio/vibrant-sprites");
    for (const fileName of REQUIRED_SPRITE_FILES) {
      const bytes = readFileSync(resolve(baseDir, fileName));
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
    }
  });

  it("대본을 붙여 넣기 전에는 결과를 꾸미지 않고, 붙여 넣으면 그 대본으로 게임 대사 파일을 만든다", () => {
    render(<StudioIpMarketAndInteractiveGuideHub projectTitle="옥상 이야기" />);
    expect(screen.queryByTestId("game-dialogue-preview")).toBeNull();
    type("대본", "민지: 안녕?\n나레이션: 그날 밤.");
    const preview = screen.getByTestId("game-dialogue-preview").textContent!;
    expect(preview).toContain("# 옥상 이야기");
    expect(preview).toContain("c1 \"안녕?\"");
  });

  it("판매 금액과 사람을 적으면 수수료를 빼고 나누며, 적기 전에는 금액을 보여 주지 않는다", () => {
    render(<StudioIpMarketAndInteractiveGuideHub />);
    openMoneyTab();
    const card = screen.getByTestId("revenue-split-card");
    expect(card.textContent).not.toContain("₩");

    type("판매 금액 (원)", "100000");
    type("판매처 수수료 (%)", "10");
    type("1번째 사람 이름", "민지");
    type("1번째 사람 비중", "55");
    type("2번째 사람 이름", "도윤");
    type("2번째 사람 비중", "45");
    const rows = within(card).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual(["민지55% · ₩49,500", "도윤45% · ₩40,500"]);
    expect(card.textContent).toContain("수수료 ₩10,000을 뺀 ₩90,000을 나눴어요");
  });

  it("사람을 더하고 뺄 수 있고, 이름이나 비중이 빈 사람은 셈에 넣지 않는다", () => {
    render(<StudioIpMarketAndInteractiveGuideHub />);
    openMoneyTab();
    const card = screen.getByTestId("revenue-split-card");
    type("판매 금액 (원)", "9000");
    type("1번째 사람 이름", "민지");
    type("1번째 사람 비중", "1");
    type("2번째 사람 비중", "1");
    expect(within(card).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["민지100% · ₩9,000"]);

    fireEvent.click(screen.getByRole("button", { name: "사람 더하기" }));
    expect(document.activeElement).toBe(field("3번째 사람 이름"));
    type("3번째 사람 이름", "하윤");
    type("3번째 사람 비중", "2");
    expect(within(card).getAllByRole("listitem")[1]!.textContent).toBe("하윤66.67% · ₩6,000");

    fireEvent.click(screen.getByRole("button", { name: "1번째 사람 빼기" }));
    expect(within(card).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["하윤100% · ₩9,000"]);
  });

  it("굿즈는 작가가 적은 크기와 픽셀로 점검하고, 적지 않은 항목은 확인하라고 한다", () => {
    render(<StudioIpMarketAndInteractiveGuideHub />);
    openMoneyTab();
    const card = screen.getByTestId("goods-print-card");
    expect(within(card).queryAllByRole("listitem")).toHaveLength(0);

    type("완성 가로 (mm)", "100");
    type("완성 세로 (mm)", "148");
    type("재단 여백 (mm)", "3");
    expect(card.textContent).toContain("1,252×1,819px");
    expect(card.textContent).not.toMatch(/통과|출고/u);
    type("그림 가로 (px)", "626");
    type("그림 세로 (px)", "910");
    const rows = within(card).getAllByRole("listitem").map((row) => row.textContent!);
    expect(rows[0]).toMatch(/^고쳐 주세요.*150 DPI/u);
    expect(rows[1]).toMatch(/^괜찮아요/u);
    expect(rows[2]).toMatch(/^확인해 주세요/u);
    expect(within(card).queryByLabelText(/칼선/u)).toBeNull();
    fireEvent.click(screen.getByLabelText(/모양대로 잘라요/u));
    expect(within(card).getByLabelText(/칼선/u)).toBeTruthy();
  });

  it("하지 않는 결제와 후원, 자동 변환을 약속하지 않고, 사용법은 사용 설명서에 맡긴다", () => {
    const onStatusNotice = vi.fn();
    render(<StudioIpMarketAndInteractiveGuideHub onStatusNotice={onStatusNotice} />);
    const hub = screen.getByTestId("studio-ip-market-guide-hub");
    const promises = /구매|잠금|시착|바운티|후원|참여했|자동화 \d|절감|BOM|LOD|미션|가이드|단축키/u;
    expect(hub.textContent).not.toMatch(promises);
    openMoneyTab();
    expect(hub.textContent).not.toMatch(promises);
    expect(screen.getAllByRole("tab")).toHaveLength(2);

    const example = screen.getByTestId("reader-proposal-rgp-rooftop-acrylic");
    fireEvent.click(within(example).getByRole("button", { name: "승인 흐름 체험" }));
    expect(within(example).getByText("예제 승인 흐름 완료")).toBeTruthy();
    expect(onStatusNotice).toHaveBeenCalledWith(expect.stringContaining("시작되지 않아요"));
  });

  it("탭은 방향키로 옮기고, 옮긴 탭에 초점이 간다", () => {
    render(<StudioIpMarketAndInteractiveGuideHub />);
    const [first, second] = screen.getAllByRole("tab");
    first!.focus();
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(second!.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(second);
  });

  it("영어 화면에서는 새 도구에 한국어가 남지 않는다", () => {
    act(() => useI18n.setState({ lang: "en" }));
    render(<StudioIpMarketAndInteractiveGuideHub />);
    for (const part of [screen.getByRole("heading", { level: 2 }).parentElement!, screen.getByRole("tablist"), screen.getByTestId("game-dialogue-panel")]) {
      expect(part.textContent).not.toMatch(/[가-힣]/u);
    }
    fireEvent.click(screen.getAllByRole("tab")[1]!);
    fireEvent.change(screen.getByLabelText("Finished width (mm)"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("Finished height (mm)"), { target: { value: "148" } });
    for (const id of ["revenue-split-card", "goods-print-card"]) expect(screen.getByTestId(id).textContent).not.toMatch(/[가-힣]/u);
  });

  it("신규 폴더 내 TSX 원시 색상 및 브라우저 저장소 직접 호출이 0건이고 전 파일 600줄 이하를 지킨다", () => {
    const dir = resolve(process.cwd(), "apps/web/src/domains/creator/ip-market-guide");
    const tsxFiles = [
      "StudioIpMarketAndInteractiveGuideHub.tsx",
      "GameDialogueTabPanel.tsx",
      "RevenueSplitCard.tsx",
      "GoodsPrintCheckCard.tsx",
      "ReaderGoodsProposalCard.tsx",
    ];
    const allFiles = [
      ...tsxFiles,
      "goods-print-check.ts",
      "read-amount.ts",
      "reader-goods-proposal.ts",
      "revenue-split.ts",
      "ip-market-guide-hub.css",
      "index.ts",
    ];

    for (const file of tsxFiles) {
      const source = readFileSync(resolve(dir, file), "utf8");
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(source).not.toMatch(/\brgba?\(/u);
    }

    for (const file of allFiles) {
      const source = readFileSync(resolve(dir, file), "utf8");
      const lines = source.split("\n").length;
      expect(lines).toBeLessThanOrEqual(600);
      expect(source).not.toMatch(/\b(localStorage|sessionStorage|indexedDB)\b/u);
    }
  });
});
