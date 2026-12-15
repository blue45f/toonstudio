// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { PlotrScriptHelperDrawer } from "./StoryBeatScriptHelperDrawer";
import { PlotrIdeaToWebtoonBar } from "./StoryPremiseToWebtoonBar";

afterEach(() => cleanup());

describe("대본 초안의 요청 설정과 실행 상태", () => {
  it("장르·독자·범위·실제 컷 수를 수정해 초안 요청에 전달한다", () => {
    const request = vi.fn();
    function Harness() {
      const [document, setDocument] = useState(() => createPlotrDocumentFromTemplate("helper", "rofan"));
      return <PlotrScriptHelperDrawer document={document} onUpdateDocument={setDocument} onGenerateDraft={() => request(document.helper)} onExtractCharacters={() => {}} />;
    }
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("장르"), { target: { value: "탐정극" } });
    fireEvent.change(screen.getByLabelText("대상 독자"), { target: { value: "성인 독자" } });
    fireEvent.change(screen.getByLabelText("이야기 범위"), { target: { value: "series-ep1" } });
    fireEvent.change(screen.getByLabelText("분량"), { target: { value: "long" } });
    expect(screen.getByRole("option", { name: "보통 (8컷)" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "길게 (16컷)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "대본 초안 쓰기" }));
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ genre: "탐정극", targetReader: "성인 독자", scope: "series-ep1", length: "long" }));
  });
  it("초안 생성 중 입력과 예시 버튼이 중복 요청하지 않으며 다음 제작 단계를 안내한다", () => {
    const request = vi.fn();
    render(<PlotrIdeaToWebtoonBar initialIdea="비 오는 날" cutCount={0} busy onGenerateFromIdea={request} />);
    fireEvent.click(screen.getByTestId("plotr-idea-generate-btn"));
    const preset = screen.getAllByTestId(/^plotr-idea-preset-/u)[0];
    if (!preset) throw new Error("예시 버튼이 없어요.");
    fireEvent.click(preset);
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByText("대본 초안 작성 중")).toBeTruthy();
    expect(screen.getByText("AI가 만든 대본을 검토해 적용한 뒤, 컷 이미지와 말풍선을 제작하세요.")).toBeTruthy();
  });
});
