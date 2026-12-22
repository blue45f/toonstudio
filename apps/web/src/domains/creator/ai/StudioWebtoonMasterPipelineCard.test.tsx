// @vitest-environment jsdom
/** 콘티 카드는 참고 자료에서 고른 값을 아래 도구에 넘기고, 예시 글은 늘 지금 대본의 끝에 붙인다. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { StudioWebtoonMasterPipelineCard } from "./StudioWebtoonMasterPipelineCard";

import { useI18n } from "@/shared/lib/i18n";

const previousLanguage = useI18n.getState().lang;

function Workspace() {
  const [script, setScript] = useState("민지: 약속은 지켜.\n※ 비 오는 날로 하기");
  return (
    <MemoryRouter>
      <textarea aria-label="대본" value={script} onChange={(event) => setScript(event.target.value)} />
      <StudioWebtoonMasterPipelineCard
        scriptInput={script}
        storyGenre=""
        coreConflict=""
        creatorLevel="aspiring"
        targetLocale="ko"
        activeArtistStyle={null}
        onApplyScript={setScript}
      />
    </MemoryRouter>
  );
}

const reference = () => within(screen.getByTestId("studio-conti-reference"));
const script = () => screen.getByLabelText<HTMLTextAreaElement>("대본").value;

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("콘티 카드", () => {
  it("화면 언어로 이름을 보이고, 잰 적 없는 적합도나 등급을 붙이지 않는다", () => {
    render(<Workspace />);
    const card = screen.getByRole("region", { name: "웹툰 제작 보조 도구" });
    expect(card.firstElementChild?.textContent).toBe("웹툰 제작 보조 도구");
    cleanup();
    useI18n.setState({ lang: "en" });
    render(<Workspace />);
    expect(screen.getByRole("region", { name: "Webtoon production tools" })).toBeTruthy();
  });

  it("다른 회사 제품 이름이나 크레딧, 대본과 상관없는 가이드를 내세운 도구를 두지 않는다", () => {
    render(<Workspace />);
    const card = screen.getByTestId("studio-webtoon-master-pipeline-card");
    expect(card.textContent).not.toMatch(/네이버웹툰|클립스튜디오|미드저니|포토샵|필모라|캔바|크레딧|고증 가이드|일관성 가이드/u);
    expect(card.textContent).not.toMatch(/Wave\s+\d|REA Clean-Room|REA 역공학|Claude 멀티모델 추론/u);
  });

  it("참고 자료는 AI가 쓴 글이 아니라고 밝히고, 단추를 손가락으로 누를 만큼 크게 둔다", () => {
    render(<Workspace />);
    expect(screen.getByTestId("studio-conti-reference").textContent).toContain("AI가 쓴 글이 아니에요");
    for (const button of reference().getAllByRole("button")) expect(button.className).toContain("min-h-11");
  });

  it("예시 글을 잇달아 눌러도 그사이 고친 대본 끝에 차례로 붙는다", () => {
    render(<Workspace />);
    fireEvent.click(reference().getByRole("button", { name: "예시 대사를 대본 끝에 추가" }));
    const edited = `${script()}\n준호: 고친 대사.`;
    fireEvent.change(screen.getByLabelText("대본"), { target: { value: edited } });
    fireEvent.click(reference().getByRole("button", { name: "예시 대본을 끝에 추가" }));
    expect(script().startsWith("민지: 약속은 지켜.\n※ 비 오는 날로 하기\n")).toBe(true);
    expect(script().startsWith(`${edited}\n`)).toBe(true);
  });
});
