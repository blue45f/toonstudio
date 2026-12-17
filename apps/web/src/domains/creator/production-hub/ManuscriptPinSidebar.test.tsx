// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ManuscriptPinSidebar } from "./ManuscriptPinSidebar";
import type { ManuscriptPinFeedbackPin } from "./manuscript-pin-feedback-model";

afterEach(cleanup);

function pin(index: number): ManuscriptPinFeedbackPin {
  return {
    id: `pin-${index}`,
    x: 0.5,
    y: 0.5,
    status: "open",
    authorId: null,
    authorName: "민지",
    createdAt: "2026-12-17T00:00:00.000Z",
    threadId: null,
    replyCount: 0,
    number: index + 1,
    body: `핀 본문 ${index}`,
    replies: [],
    mentions: [],
  };
}

describe("ManuscriptPinSidebar", () => {
  it("핀이 많아도 처음에는 상한까지만 그리고 더 보기로 늘린다", () => {
    const pins = Array.from({ length: 60 }, (_, index) => pin(index));
    render(
      <ManuscriptPinSidebar
        pins={pins}
        openCount={60}
        selectedId={null}
        filter="all"
        onFilterChange={() => undefined}
        onSelectPin={() => undefined}
      />,
    );

    expect(screen.getByText("핀 본문 49")).toBeTruthy();
    expect(screen.queryByText("핀 본문 50")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /핀 더 보기 \(50\/60\)/u }));

    expect(screen.getByText("핀 본문 59")).toBeTruthy();
  });

  it("상한 밖 핀이 선택되면 그 핀까지 자동으로 넓힌다", () => {
    const pins = Array.from({ length: 60 }, (_, index) => pin(index));
    render(
      <ManuscriptPinSidebar
        pins={pins}
        openCount={60}
        selectedId="pin-55"
        filter="all"
        onFilterChange={() => undefined}
        onSelectPin={() => undefined}
      />,
    );

    expect(screen.getByText("핀 본문 55")).toBeTruthy();
    expect(screen.queryByText("핀 본문 56")).toBeNull();
  });
});
