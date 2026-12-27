// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { IrPitchPage } from "./IrPitchPage";
import { resolveIrBriefSection } from "./ir-brief-navigation";
import { CHAPTER_JUMPS, IR_DECK_PDF, IR_DECK_PPTX, IR_DECK_UPDATED_AT, IR_FILM_SRC } from "./ir-pitch-data";
import { productTourChapterHref } from "./product-tour-content";

function Probe() {
  const location = useLocation(), navigate = useNavigate();
  return <><output data-testid="route">{location.pathname}{location.search}{location.hash}</output><button onClick={() => navigate(-1)}>검증용 뒤로</button></>;
}
function open(entry = "/ir") { return render(<MemoryRouter initialEntries={[entry]}><IrPitchPage /><Probe /></MemoryRouter>); }
beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(cleanup);
describe("투자 소개 목적별 페이지", () => {
  it("첫 화면은 세 목적을 보여주고 본문은 선택 후 하나씩 읽는다", () => {
    const { container } = open("/ir?from=meeting");
    expect(screen.getByRole("navigation", { name: "투자 소개 목적 고르기" }).querySelectorAll("a")).toHaveLength(3);
    expect(container.querySelectorAll("[data-ir-brief-section]")).toHaveLength(1);
    expect(container.querySelector('[data-ir-brief-section="problem"]')).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /제품과 문제/ }));
    expect(screen.getByTestId("route").textContent).toBe("/ir?from=meeting&brief=problem#ir-problem-title");
    expect(container.querySelectorAll("[data-ir-brief-section]")).toHaveLength(1);
    expect(document.activeElement).toBe(document.getElementById("ir-problem-title"));
    fireEvent.keyDown(screen.getByRole("button", { name: "창작자의 문제, 투자 소개 주제" }), { key: "Enter" });
    // 개요와 아홉 주제를 어디서든 바로 옮겨 다닌다.
    expect(screen.getAllByRole("menuitem")).toHaveLength(10);
    fireEvent.click(screen.getByRole("menuitem", { name: "경쟁 지형" }));
    expect(container.querySelector('[data-ir-brief-section="landscape"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검증용 뒤로" }));
    expect(container.querySelector('[data-ir-brief-section="problem"]')).not.toBeNull();
    expect(document.activeElement).toBe(document.getElementById("ir-problem-title"));
  });
  it("기존 hash 딥링크·자료 다운로드·별도 발표 플레이어를 보존한다", () => {
    const { container } = open("/ir#ir-downloads-title");
    expect(container.querySelector('[data-ir-brief-section="downloads"]')).not.toBeNull();
    expect(container.querySelector(`a[href="${IR_DECK_PDF}"]`)?.hasAttribute("download")).toBe(true);
    expect(container.querySelector(`a[href="${IR_DECK_PPTX}"]`)?.hasAttribute("download")).toBe(true);
    expect(screen.getByText(new RegExp(`${IR_DECK_UPDATED_AT} 검토본`))).toBeTruthy();
    expect(screen.getByRole("link", { name: "최신 웹 발표 보기" }).getAttribute("href")).toBe("/ir/present");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "전체 발표 · 24씬" }).getAttribute("href")).toBe("/ir/present");
    expect(resolveIrBriefSection("?brief=unknown", "#ir-market-title")).toBe("market");
    expect(resolveIrBriefSection("?brief=problem", "#ir-market-title")).toBe("problem");
  });
  it("영문 다운로드에도 검토본의 기준일과 최신 발표 경로를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    open("/ir?brief=downloads");
    expect(screen.getByText(new RegExp(`Review edition dated ${IR_DECK_UPDATED_AT}`))).toBeTruthy();
    expect(screen.getByRole("link", { name: "View the current web presentation" }).getAttribute("href")).toBe("/ir/present");
  });
  it("발표 overlay의 키보드 이동·종료와 원래 실행 버튼 포커스를 유지한다", () => {
    open();
    const trigger = screen.getByRole("button", { name: "발표 시작" });
    trigger.focus(); fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "IR 발표 모드" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByRole("dialog").textContent).toContain("2 / 10");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
  });
  it.each([{
    lang: "ko", summary: "서비스 설명과 실제 제품 영상", tour: /전체 제품 투어 · 한·영 자막/u,
    chapterGroup: "IR 발췌본 · 4:48 · 전체 제품 투어 챕터로 이동",
  }, {
    lang: "en", summary: "Service overview and product film", tour: /Full product tour · KO\/EN captions/u,
    chapterGroup: "IR excerpt · 4:48 · Jump to full-tour chapters",
  }] as const)("$lang 자막이 제공되는 전체 제품 투어를 IR 발췌본과 구분한다", ({ lang, summary, tour, chapterGroup }) => {
    useI18n.setState({ lang });
    const { container } = open();
    fireEvent.click(screen.getByText(summary));
    expect(screen.getByRole("link", { name: tour }).getAttribute("href")).toBe("/product-tour");
    expect(container.querySelector("video")?.getAttribute("src")).toBe(IR_FILM_SRC);
    const chapters = screen.getByText(chapterGroup).closest("figcaption");
    if (!chapters) throw new Error("제품 투어 챕터 안내가 없습니다.");
    for (const chapter of CHAPTER_JUMPS) {
      expect(within(chapters).getByRole("link", { name: chapter[lang] }).getAttribute("href"))
        .toBe(productTourChapterHref(chapter.start));
    }
  });
  it("각 목적 섹션에서 2026-11-22 실측 요약·분광 위젯·₩0 단위경제성·라이선스 카드·5대 Q&A를 제공한다", () => {
    open("/ir");
    expect(screen.getByText("PostgreSQL 17 스키마 원장")).toBeTruthy();
    cleanup();
    open("/ir?brief=difference");
    expect(screen.getByRole("slider", { name: "안료 혼색 비율 조절" })).toBeTruthy();
    cleanup();
    open("/ir?brief=model");
    expect(screen.getByText("₩0 / 월 (실측)")).toBeTruthy();
    expect(screen.getByTestId("unit-economics-output")).toBeTruthy();
    cleanup();
    open("/ir?brief=founder");
    expect(screen.getByText("1인 기업 상용 라이선스 무결성 & 크로스-LLM 배포 가드")).toBeTruthy();
    cleanup();
    open("/ir?brief=downloads");
    expect(screen.getByText("투자자·심사위원이 가장 먼저 묻는 5가지 질문")).toBeTruthy();
  });
  it("2026-11-25 웨이브 45~49 구현·보안 마일스톤과 /compare/studio 링크를 정직하게 동기화한다", () => {
    open("/ir");
    const milestones = screen.getByTestId("ir-wave-milestones");
    expect(milestones.textContent).toContain("현재 구현 · 2026-11-25 (핵심 엔진)");
    expect(milestones.textContent).toContain("매출·고객 목표와 분리");
    expect(milestones.textContent).toContain("spectrum-editorial-theme.css");
    expect(milestones.textContent).toContain("180° 카메라 앵글 리프레이밍");
    expect(milestones.textContent).toContain("USB HID 0x0D");
    expect(milestones.textContent).toContain("권한 적용 범위는 최종 SHA에서 다시 확인");
    expect(milestones.textContent).toContain("rustix 관련 패치");
    expect(milestones.textContent).toContain("운영 보안 감사 완료를 뜻하지 않습니다");
    expect(within(milestones).getByRole("link", { name: /제작 도구 비교 자료/ }).getAttribute("href")).toBe("/compare/studio");
    cleanup();
    open("/ir?brief=landscape");
    expect(screen.getByRole("link", { name: /제작 도구 비교 자료 보기/ }).getAttribute("href")).toBe("/compare/studio");
    cleanup();
    open("/ir?brief=product");
    expect(screen.getByTestId("ir-wave-milestones").textContent).toContain("120Hz 목표 프레임 예산 가드");
    cleanup();
    open("/ir?brief=founder");
    expect(screen.getByTestId("ir-security-governance-update").textContent).toContain("최종 SHA에서 다시 확인");
    cleanup();
    useI18n.setState({ lang: "en" });
    open("/ir");
    const enMilestones = screen.getByTestId("ir-wave-milestones");
    expect(enMilestones.textContent).toContain("Current Build · 2026-11-25");
    expect(enMilestones.textContent).not.toMatch(/[가-힣]/);
  });
  it.each(["ko", "en"] as const)("%s 마일스톤은 실제 연결·승인·저장을 검증 완료로 표현하지 않는다", (lang) => {
    useI18n.setState({ lang }); open("/ir");
    const text = screen.getByTestId("ir-wave-milestones").textContent ?? "";
    expect(text).toContain(lang === "ko" ? "계산 예제" : "calculation examples");
    expect(text).toContain(lang === "ko" ? "합성 입력" : "synthetic inputs");
    expect(text).toContain(lang === "ko" ? "실기기·운영 GPU 성능 미검증" : "Physical devices and production GPU performance are unverified");
    expect(text).not.toMatch(/106\/106|0 pnpm audit vulnerabilities|pnpm audit 취약점 0건/);
  });
  it("기본 개요 첫 화면에서 기존 AI 도구 대비 협업·승인 체험관과 비교 링크를 제공한다", () => {
    open("/ir");
    const proof = screen.getByTestId("ir-decision-proof-stage");
    expect(proof.querySelector('[data-testid="ai-collab-approval-compare-stage"]')).not.toBeNull();
    expect(within(proof).getByRole("link", { name: /전체 도구 비교표 보기/ }).getAttribute("href")).toBe(
      "/compare/studio#ai-collab-compare",
    );
  });

  it("?present=1에서 발표 모드를 닫은 뒤 다른 주제를 눌러도 발표 모드가 다시 열리지 않는다", () => {
    open("/ir?present=1");
    expect(screen.getByRole("dialog", { name: "IR 발표 모드" })).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "IR 발표 모드" })).toBeNull();
    expect(screen.getByTestId("route").textContent).toBe("/ir");

    fireEvent.click(screen.getByRole("link", { name: /제품과 문제/ }));
    expect(screen.getByTestId("route").textContent).toBe("/ir?brief=problem#ir-problem-title");
    expect(screen.queryByRole("dialog", { name: "IR 발표 모드" })).toBeNull();
  });

});
