// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CollabNotificationInbox } from "./CollabNotificationInbox";
import type { CollabInboxItem } from "./collab-notification-model";

afterEach(cleanup);

function item(index: number): CollabInboxItem {
  return {
    id: `item-${index}`,
    category: "mention",
    kind: "comment-mention",
    title: `알림 ${index}`,
    detail: null,
    actorName: "민지",
    createdAt: "2026-12-17T00:00:00.000Z",
    urgent: false,
    read: true,
    closed: false,
    closedByKind: null,
    flowKey: null,
    target: { surface: "landing", href: "/production" },
  };
}

describe("CollabNotificationInbox", () => {
  it("알림이 쌓여도 처음에는 상한까지만 그리고 더 보기로 늘린다", () => {
    const items = Array.from({ length: 35 }, (_, index) => item(index));
    render(<CollabNotificationInbox items={items} now={new Date("2026-12-17T01:00:00.000Z")} />);

    expect(screen.getByText("알림 29")).toBeTruthy();
    expect(screen.queryByText("알림 30")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /알림 더 보기 \(30\/35\)/u }));

    expect(screen.getByText("알림 34")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /알림 더 보기/u })).toBeNull();
  });
});
