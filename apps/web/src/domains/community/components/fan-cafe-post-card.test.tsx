// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FanCafePost } from "@/shared/lib/types";

import FanPostCard from "./fan-cafe-post-card";

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null; sessionToken: string | null }) => unknown) =>
    selector({ userId: "author-1", sessionToken: "token-1" }),
}));
vi.mock("./fan-cafe-reply-section", () => ({
  FanPostReplySection: () => <div data-testid="fan-post-reply-section" />,
}));
vi.mock("./member-block-button", () => ({
  MemberBlockButton: () => null,
}));
vi.mock("../attachments/CommunityPostAttachments", () => ({
  CommunityPostAttachments: () => null,
}));

const SAMPLE_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2XcAAAAASUVORK5CYII=";

const SAMPLE_POST: FanCafePost = {
  id: "post-1",
  scope: "title",
  targetId: "title-1",
  targetLabel: "별빛 기록",
  kind: "fanart",
  title: "첫 화 팬아트 정리",
  text: "주인공 선화 연습을 올려요.",
  author: { id: "author-1", name: "연필작가", avatar: "" },
  tags: ["팬아트", "선화"],
  images: [SAMPLE_PNG],
  replyCount: 12,
  createdAt: "2026-12-20T09:00:00.000Z",
};

afterEach(cleanup);

describe("FanPostCard 헤어라인·고정폭 수치·44px 타깃", () => {
  it("아바타와 썸네일에 라이트/다크 명시 헤어라인을 적용하고 수치·인터랙티브 계약을 지킨다", () => {
    const { container } = render(
      <MemoryRouter>
        <FanPostCard post={SAMPLE_POST} compact />
      </MemoryRouter>,
    );

    const avatar = screen.getByTestId("fan-post-card-avatar");
    expect(avatar.className).toContain("outline-1");
    expect(avatar.className).toContain("-outline-offset-1");
    expect(avatar.className).toContain("outline-black/10");
    expect(avatar.className).toContain("dark:outline-white/10");
    expect(avatar.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(avatar.className).toContain("[[data-theme=dark]_&]:outline-white/10");
    expect(avatar.className).not.toContain("border-line");

    const thumb = screen.getByTestId("fan-post-card-thumbnail");
    expect(thumb.className).toContain("outline-1");
    expect(thumb.className).toContain("[[data-theme=light]_&]:outline-black/10");
    expect(thumb.className).toContain("[[data-theme=dark]_&]:outline-white/10");
    expect(thumb.className).toContain("[&>figure]:border-0");

    const time = container.querySelector("time");
    expect(time?.className).toContain("tabular-nums");

    const titleLink = screen.getByRole("link", { name: SAMPLE_POST.title });
    expect(titleLink.className).toContain("min-h-11");
    expect(titleLink.className).toContain("[word-break:keep-all]");
    expect(titleLink.className).toContain("motion-reduce:transition-none");

    const replyButton = screen.getByRole("button", { name: /댓글 12/u });
    expect(replyButton.className).toContain("min-h-11");
    expect(replyButton.className).toContain("tabular-nums");
    expect(replyButton.className).toContain("motion-reduce:transition-none");

    const deleteButton = screen.getByRole("button", { name: "내 글 삭제" });
    expect(deleteButton.className).toContain("min-h-11");
    expect(deleteButton.className).toContain("motion-reduce:transition-none");

    fireEvent.click(replyButton);
    expect(replyButton.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("fan-post-reply-section")).toBeTruthy();
  });

  it("유효하지 않은 이미지 주소만 있으면 썸네일 래퍼를 만들지 않는다", () => {
    render(
      <MemoryRouter>
        <FanPostCard post={{ ...SAMPLE_POST, images: ["https://example.invalid/raw.png"] }} />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId("fan-post-card-thumbnail")).toBeNull();
  });
});
