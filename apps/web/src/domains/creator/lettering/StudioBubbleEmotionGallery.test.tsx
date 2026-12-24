// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StudioBubbleEmotionGallery } from "./StudioBubbleEmotionGallery";

afterEach(cleanup);

describe("StudioBubbleEmotionGallery", () => {
  it("6가지 감정 카드를 렌더링한다", () => {
    render(<StudioBubbleEmotionGallery />);
    for (const label of ["분노", "놀람", "속삭임", "생각", "설렘", "중립"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("대사를 입력하기 전에는 본보기 대사로 보여 주고 그렇다고 알린다", async () => {
    render(<StudioBubbleEmotionGallery />);
    expect(screen.getByText(/^아직 대사가 없어요/u)).toBeTruthy();
    expect((await screen.findByRole("img", { name: "분노 말풍선 미리보기" })).textContent).toBe("그만해!!!");
  });

  it("대사를 입력하면 6개 미리보기 말풍선에 대사가 들어간다", async () => {
    render(<StudioBubbleEmotionGallery />);
    const textarea = screen.getByLabelText("내 대사로 미리보기");
    fireEvent.change(textarea, { target: { value: "거기 서!" } });

    expect(screen.queryByText(/^아직 대사가 없어요/u)).toBeNull();
    await waitFor(() => {
      const previews = screen.getAllByRole("img", { name: /말풍선 미리보기$/u });
      expect(previews.map((preview) => preview.textContent)).toEqual(Array.from({ length: 6 }, () => "거기 서!"));
    });
  });

  it("감정 강도 슬라이더가 있다", () => {
    render(<StudioBubbleEmotionGallery />);
    expect(screen.getByLabelText("감정 강도")).toBeTruthy();
  });
});
