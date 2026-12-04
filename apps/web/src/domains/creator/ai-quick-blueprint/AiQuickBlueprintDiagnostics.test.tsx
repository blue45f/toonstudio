// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AiQuickBlueprintComposer } from "./AiQuickBlueprintComposer";
import {
  analyzeBlueprintScrollConti,
  applyBeatTemplateToBlueprint,
  buildAiQuickBlueprint,
  convertCutToShowDontTell,
  extractBlueprintElements,
  moveBlueprintCut,
  removeBlueprintCut,
  splitBlueprintCut,
  splitOverlongBlueprintDialogues,
} from "./ai-quick-blueprint-engine";

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("ai-quick-blueprint-diagnostics 엔진 및 시각 콘티 바", () => {
  it("소재 문장에서 인물·소품·무대 연속성 요소를 추출하고 375px 스크롤 지표를 계산한다", () => {
    const bp = buildAiQuickBlueprint({
      idea: "비 오는 날 헌책방에서 내일의 일기장을 주웠다",
      formatId: "webtoon-6",
      toneId: "mystery",
      locale: "ko",
    });

    const elements = extractBlueprintElements(bp);
    expect(elements.some((el) => el.kind === "character")).toBe(true);
    expect(elements.some((el) => el.kind === "prop" && el.label.includes("일기장"))).toBe(true);
    expect(elements.some((el) => el.kind === "location" && el.label.includes("헌책방"))).toBe(true);

    const audit = analyzeBlueprintScrollConti(bp);
    expect(audit.cuts).toHaveLength(6);
    expect(audit.totalEstimatedHeightPx).toBeGreaterThan(3_000);
    expect(audit.estimatedReadSeconds).toBeGreaterThanOrEqual(8);
  });

  it("비트 구조 템플릿 전환·컷 순서 이동·2컷 분할·삭제·행동 묘사 전환이 불변성을 지켜 동작한다", () => {
    const base = buildAiQuickBlueprint({
      idea: "은퇴한 헌터가 던전 입구에 에스프레소 바를 열었다",
      formatId: "instatoon-4",
      toneId: "action",
      locale: "ko",
    });

    const hooked = applyBeatTemplateToBlueprint(base, "hook-first-cliffhanger");
    expect(hooked.cuts[0]?.beatLabel).toContain("오프닝 훅");
    expect(hooked.cuts[3]?.beatLabel).toContain("절단신공");

    const moved = moveBlueprintCut(hooked, "cut-2", "up");
    expect(moved.cuts[0]?.scene).toBe(hooked.cuts[1]?.scene);
    expect(moved.cuts.map((c) => c.index)).toEqual([1, 2, 3, 4]);

    const split = splitBlueprintCut(moved, "cut-1");
    expect(split.cuts).toHaveLength(5);
    expect(split.cuts[1]?.beatLabel).toContain("호흡 분할");

    const shown = convertCutToShowDontTell(split, "cut-1");
    expect(shown.cuts[0]?.scene).toContain("행동으로 보여준다");

    const removed = removeBlueprintCut(shown, "cut-5");
    expect(removed.cuts).toHaveLength(4);
  });

  it("모바일 45자 초과 말풍선을 감지하고 1클릭 자동 분할로 해소한다", () => {
    const base = buildAiQuickBlueprint({
      idea: "옥상 타임루프 미스터리",
      formatId: "instatoon-4",
      toneId: "mystery",
      locale: "ko",
    });
    const overlong = {
      ...base,
      cuts: base.cuts.map((cut, idx) =>
        idx === 0
          ? {
              ...cut,
              dialogue:
                "지금 이 옥상 문을 열면 오늘 아침 여덟 시로 다시 되감기는데도 정말로 끝까지 따라올 생각이야? 돌이킬 수 없어!",
            }
          : cut,
      ),
    };
    const beforeAudit = analyzeBlueprintScrollConti(overlong);
    expect(beforeAudit.overlongCutIds).toContain("cut-1");

    const fixed = splitOverlongBlueprintDialogues(overlong);
    expect(fixed.cuts.length).toBe(5);
    const afterAudit = analyzeBlueprintScrollConti(fixed);
    expect(afterAudit.overlongCutIds).toHaveLength(0);
  });

  it("컴포저 UI에서 비트 구조 프리셋, 행동 묘사 리믹스, 컷 분할 및 영어 로케일 무결성이 동작한다", () => {
    render(
      <MemoryRouter initialEntries={["/create"]}>
        <AiQuickBlueprintComposer initialIdea="비 오는 날 헌책방에서 내일의 일기장을 주웠다" />
      </MemoryRouter>,
    );

    const visualBar = screen.getByTestId("ai-blueprint-visual-conti-bar");
    expect(visualBar.textContent).toContain("일기장");
    expect(visualBar.textContent).toContain("헌책방");

    fireEvent.click(within(visualBar).getByRole("button", { name: "첫 컷 훅·절단신공" }));
    expect(screen.getByText(/1컷 · 강렬한 오프닝 훅/u)).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: "행동 묘사로" })[0]!);
    expect(screen.getAllByRole("textbox", { name: /말풍선 대사/u })[0]).toHaveProperty("value", "…….");

    fireEvent.click(screen.getByRole("button", { name: "1컷 둘로 나누기" }));
    const list = screen.getByRole("list", { name: "생성된 컷 콘티 목록" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);

    useI18n.setState({ lang: "en" });
    cleanup();
    render(
      <MemoryRouter initialEntries={["/create"]}>
        <AiQuickBlueprintComposer initialIdea="Midnight cafe right outside a dungeon gate" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("ai-quick-blueprint-composer").textContent).not.toMatch(/[가-힣]/u);
  });
});
