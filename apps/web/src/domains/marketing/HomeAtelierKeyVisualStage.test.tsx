// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { HomeAtelierKeyVisualStage } from "./HomeAtelierKeyVisualStage";
import { HomeVisualJourneyStrip } from "./HomeVisualJourneyStrip";

const initialLanguage = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
  vi.restoreAllMocks();
});

describe("HomeAtelierKeyVisualStage — 4계층 아틀리에 무대 3모드 전환 및 Split-Wipe", () => {
  it("원고 작화 Split-Wipe 슬라이더와 3D 구도·작품·협업 모드 전환이 접근성 계약을 지키며 동작한다", () => {
    const toggle = vi.fn();
    render(
      <HomeAtelierKeyVisualStage
        running={true}
        motionAllowed={true}
        paused={false}
        onToggleMotion={toggle}
      />,
    );

    const figure = screen.getByRole("figure", { name: "선화에서 완성작으로 이어지는 브랜드 예시 원고" });
    expect(figure.getAttribute("data-atelier-stage-mode")).toBe("artwork");
    // 장식 레이어는 aria-hidden이므로 접근성 이미지 수는 1개를 유지한다.
    expect(within(figure).getAllByRole("img")).toHaveLength(1);
    expect(figure.querySelector("figcaption")?.textContent).toBe("ToonStudio 브랜드 아트");

    const wipe = within(figure).getByRole("slider", { name: "선화와 채색 비교 커튼 위치" });
    fireEvent.change(wipe, { target: { value: "68" } });
    expect((wipe as HTMLInputElement).value).toBe("68");

    fireEvent.click(within(figure).getByRole("button", { name: "3D 구도" }));
    expect(figure.getAttribute("data-atelier-stage-mode")).toBe("framing");
    expect(within(figure).getByRole("button", { name: "도심 옥상" })).toBeTruthy();

    fireEvent.click(within(figure).getByRole("button", { name: "작품·협업" }));
    expect(figure.getAttribute("data-atelier-stage-mode")).toBe("worlds");
    expect(within(figure).getAllByRole("img")).toHaveLength(1);

    fireEvent.click(within(figure).getByRole("button", { name: "모션 릴" }));
    expect(figure.getAttribute("data-atelier-stage-mode")).toBe("reel");
    expect(figure.querySelector("video")?.getAttribute("src")).toBe("/brand/brand-clips/brand-1-dawn-studio.mp4");
    fireEvent.click(within(figure).getByRole("button", { name: "펜선과 잉크 결" }));
    expect(figure.querySelector("video")?.getAttribute("src")).toBe("/brand/brand-clips/brand-2-pen-particles.mp4");

    fireEvent.click(within(figure).getByRole("button", { name: "움직임 멈추기" }));
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("motionAllowed=false일 때 움직임 제어 버튼을 숨긴다", () => {
    render(
      <HomeAtelierKeyVisualStage
        running={false}
        motionAllowed={false}
        paused={true}
        onToggleMotion={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /움직임/u })).toBeNull();
  });
});

describe("HomeVisualJourneyStrip — 4단계 시각 제작 순서 가이드", () => {
  it("4개 제작 단계를 전환하며 실제 작업실 1클릭 동선과 영문 무누출을 보장한다", () => {
    render(
      <MemoryRouter>
        <HomeVisualJourneyStrip />
      </MemoryRouter>,
    );

    const section = screen.getByRole("region", {
      name: "어디서부터 눌러야 할지 헷갈리지 않게, 웹툰 한 화 순서를 그대로 담았어요",
    });
    const stepList = within(section).getByRole("list", { name: "웹툰 한 화 제작 4단계 선택" });
    expect(within(section).getByRole("link", { name: "3D 배경 열어보기" }).getAttribute("href")).toBe("/studio/bg3d");

    fireEvent.click(within(stepList).getByRole("button", { name: /G펜 선화 뽑기/u }));
    expect(within(section).getByRole("link", { name: "선화 캔버스 열기" }).getAttribute("href")).toBe("/studio/canvas");

    fireEvent.click(within(stepList).getByRole("button", { name: /색·빛 입히기/u }));
    expect(within(section).getByRole("link", { name: "새 원고에서 채색해 보기" }).getAttribute("href")).toBe("/studio/new?lane=blank");

    fireEvent.click(within(stepList).getByRole("button", { name: /말풍선·발행/u }));
    expect(within(section).getByRole("link", { name: "말풍선·원고 편집 열기" }).getAttribute("href")).toBe("/studio/comic");

    fireEvent.click(within(section).getByRole("button", { name: /다음 단계: 3D 배경 깔기/u }));
    expect(within(section).getByRole("link", { name: "3D 배경 열어보기" }).getAttribute("href")).toBe("/studio/bg3d");

    cleanup();
    useI18n.setState({ lang: "en" });
    render(
      <MemoryRouter>
        <HomeVisualJourneyStrip />
      </MemoryRouter>,
    );
    expect(document.body.textContent).not.toMatch(/[가-힣]/u);
  });

  it("내 역할 선택 나침반 5종이 역할별 첫 작업실·가이드 링크와 4단계 순서를 즉시 맞춘다", () => {
    render(
      <MemoryRouter>
        <HomeVisualJourneyStrip />
      </MemoryRouter>,
    );

    const roleGroup = screen.getByRole("group", { name: "창작 역할별 맞춤 첫 화면 선택" });
    expect(within(roleGroup).getAllByRole("button")).toHaveLength(5);

    fireEvent.click(within(roleGroup).getByRole("button", { name: "글·스토리" }));
    expect(screen.getByRole("link", { name: "이야기·대사 먼저 잡기" }).getAttribute("href")).toBe("/create?intent=my-story");
    expect(screen.getByRole("link", { name: "AI·MCP 연동 보기" }).getAttribute("href")).toBe("/integrations");

    fireEvent.click(within(roleGroup).getByRole("button", { name: "선화·채색" }));
    expect(screen.getByRole("link", { name: "선화·채색 캔버스 열기" }).getAttribute("href")).toBe("/studio/canvas");
    expect(screen.getByRole("link", { name: "보조 기기·단축키 허브" }).getAttribute("href")).toBe("/devices");

    fireEvent.click(within(roleGroup).getByRole("button", { name: "3D 배경" }));
    expect(screen.getByRole("link", { name: "3D 배경 스튜디오 열기" }).getAttribute("href")).toBe("/studio/bg3d");
    expect(screen.getByRole("link", { name: "3D·브러시 벤치마크" }).getAttribute("href")).toBe("/about/technology/benchmarks");

    fireEvent.click(within(roleGroup).getByRole("button", { name: "PD" }));
    expect(screen.getByRole("link", { name: "제작 관리·검수 열기" }).getAttribute("href")).toBe("/production");
  });
});
