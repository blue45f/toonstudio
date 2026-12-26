// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AtelierPageVisualHero } from "./AtelierPageVisualHero";
import { SceneHead } from "./scene/SceneHead";
import { SCENES } from "./scene/scene-media";

const PICTURE = {
  imageSrc: "/brand/atelier-page-heroes/hero-studio-manual.webp",
  imageAlt: "펼친 설명서 일러스트",
} as const;

afterEach(cleanup);

describe("AtelierPageVisualHero", () => {
  it("장면 한 장만 보이고, 제목·설명·숫자는 귀퉁이 단추 안에 있다", () => {
    render(
      <AtelierPageVisualHero
        {...PICTURE}
        eyebrow="협업 작업실"
        title="함께 마감하는 팀 작업실"
        subtitle="역할·초대·진행 상태를 한 화면에서 확인해요."
        chips={[
          { label: "모드", value: "실시간" },
          { label: "저장", value: "로컬 우선" },
          { label: "권한", value: "4단계" },
          { label: "숨김", value: "초과분" },
        ]}
      />,
    );

    const card = screen.getByTestId("atelier-page-visual-hero");
    const scene = within(card).getByRole("img", { name: SCENES.guide.ko });
    expect(scene.querySelector("img")?.getAttribute("src")).toBe("/brand/ink-tide/scenes/guide.webp");

    const panel = card.querySelector<HTMLElement>("[data-page-extras-panel]");
    expect(panel?.dataset.open).toBe("false");
    fireEvent.click(within(card).getByRole("button", { name: "소개·소리·숫자" }));
    expect(panel?.dataset.open).toBe("true");
    expect(panel?.contains(screen.getByRole("heading", { name: "함께 마감하는 팀 작업실" }))).toBe(true);
    expect(panel?.contains(screen.getByText("역할·초대·진행 상태를 한 화면에서 확인해요."))).toBe(true);
    expect(screen.queryByText("초과분")).toBeNull();
  });

  it("바로 할 일은 접지 않고, 딸린 일만 단추 안에 둔다", () => {
    render(
      <AtelierPageVisualHero
        {...PICTURE} title="사용량" subtitle="이번 달 쓴 만큼 보여요."
        primaryAction={<button type="button">로그인</button>}
        actions={<button type="button">링크 복사</button>}
      />,
    );
    const panel = document.querySelector("[data-page-extras-panel]");
    expect(panel?.contains(screen.getByRole("button", { name: "로그인" }))).toBe(false);
    expect(panel?.contains(screen.getByRole("button", { name: "링크 복사" }))).toBe(true);
  });

  it("쪽 머리가 있으면 그림을 되풀이하지 않고 그 단추 안으로 들어가되, 바로 할 일은 제자리에 남는다", () => {
    render(
      <>
        <SceneHead scene="shells" title="포인트" />
        <main>
          <AtelierPageVisualHero
            {...PICTURE} title="사용량" subtitle="이번 달 쓴 만큼 보여요."
            primaryAction={<button type="button">로그인</button>}
          />
        </main>
      </>,
    );
    expect(document.querySelectorAll(".scene-panel")).toHaveLength(1);
    expect(document.querySelector("[data-page-extras-panel]")?.contains(screen.getByTestId("atelier-page-visual-hero"))).toBe(true);
    expect(screen.getByRole("main").contains(screen.getByRole("button", { name: "로그인" }))).toBe(true);
  });

  it("짝지은 장면이 없는 그림은 받은 그대로 보인다", () => {
    render(<AtelierPageVisualHero imageSrc="/brand/seller-booth.webp" imageAlt="판매 좌판" title="판매" subtitle="올려 봐요." />);
    expect(screen.getByRole("img", { name: "판매 좌판" }).getAttribute("src")).toBe("/brand/seller-booth.webp");
  });

  it("긴 안내는 누르기 전까지 접혀 있다", () => {
    render(
      <AtelierPageVisualHero
        {...PICTURE} title="콘티부터 출고까지" subtitle="핵심 제작 단계를 차례로 따라가요."
        disclosureLabel="자세한 안내 보기" disclosureCount={2}
      >
        <p>세부 설명 본문</p>
      </AtelierPageVisualHero>,
    );

    const summary = screen.getByText("자세한 안내 보기").closest("summary");
    expect(summary).toBeTruthy();
    const details = summary?.closest("details");
    expect(details?.open).toBe(false);
    if (summary) fireEvent.click(summary);
    expect(details?.open).toBe(true);
    expect(screen.getByText("세부 설명 본문")).toBeTruthy();
  });

  it("미디어 안내를 접으면 숨은 재생을 멈춘다", () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    render(
      <AtelierPageVisualHero
        {...PICTURE} title="독자 흐름" subtitle="지표를 읽는 순서를 안내해요."
        disclosureLabel="지표 해석 순서 · 미디어 보기"
      >
        <audio data-testid="hero-disclosure-audio" controls src="/guide.mp3">
          <track kind="captions" src="/guide.vtt" srcLang="ko" label="한국어 자막" />
        </audio>
      </AtelierPageVisualHero>,
    );
    fireEvent.click(screen.getByRole("button", { name: "소개·소리·숫자" }));
    const summary = screen.getByText("지표 해석 순서 · 미디어 보기").closest("summary");
    const details = summary?.closest("details");
    if (!details || !summary) throw new Error("접이식 안내가 필요해요.");
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    details.open = false;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(false);
    expect(pause).toHaveBeenCalled();
    pause.mockRestore();
  });
});
