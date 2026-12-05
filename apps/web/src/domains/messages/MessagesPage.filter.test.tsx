// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  MessagingThreadDetail,
  MessagingThreadSummary,
} from "@/platform/messaging-client";
import { useI18n } from "@/shared/lib/i18n";

import { MessagesPage } from "./MessagesPage";

const mocks = vi.hoisted(() => ({
  listThreads: vi.fn(),
  getThread: vi.fn(),
  markRead: vi.fn(),
  blockUser: vi.fn(),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "me", name: "나" } },
    ready: true,
    status: "authenticated",
    update: async () => null,
  }),
}));

vi.mock("@/domains/auth/public/session/auth-modal-intent", () => ({
  requestAuthModalOpen: vi.fn(),
}));

vi.mock("@/platform/messaging-client", () => ({
  messagingClient: {
    listThreads: mocks.listThreads,
    getThread: mocks.getThread,
    sendMessage: vi.fn(),
    markRead: mocks.markRead,
    acceptRequest: vi.fn(),
    declineRequest: vi.fn(),
    archiveThread: vi.fn(),
    muteThread: vi.fn(),
    blockUser: mocks.blockUser,
    reportMessage: vi.fn(),
    getPreferences: vi.fn(async () => ({
      receiveFrom: "everyone",
      emailNotification: true,
      readReceipt: true,
      updatedAt: null,
    })),
    updatePreferences: vi.fn(),
    listBlocks: vi.fn(async () => ({ items: [] })),
    unblockUser: vi.fn(),
  },
}));

vi.mock("@/platform/api", () => ({
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

const UNREAD_THREAD: MessagingThreadSummary = {
  id: "t-unread",
  state: "active",
  category: "feedback",
  context: { type: "work", id: "w1", label: "별빛 연대기", href: null },
  otherUser: { id: "u-moon", name: "달빛작가", image: null, avatar: null },
  createdByMe: false,
  incomingRequest: false,
  canReply: true,
  blocked: false,
  archivedAt: null,
  mutedUntil: null,
  unreadCount: 3,
  lastMessage: {
    id: "m-unread",
    senderId: "u-moon",
    type: "text",
    body: "콘티 피드백 보내드려요",
    createdAt: "2026-11-01T00:00:00.000Z",
    deletedAt: null,
  },
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  lastMessageAt: "2026-11-01T00:00:00.000Z",
};

const READ_THREAD: MessagingThreadSummary = {
  ...UNREAD_THREAD,
  id: "t-read",
  context: { type: "work", id: "w2", label: "여름 스케치", href: null },
  otherUser: { id: "u-sun", name: "햇살편집자", image: null, avatar: null },
  unreadCount: 0,
  lastMessage: {
    id: "m-read",
    senderId: "me",
    type: "text",
    body: "확인했습니다",
    createdAt: "2026-10-30T00:00:00.000Z",
    deletedAt: null,
  },
};

const DETAIL: MessagingThreadDetail = {
  thread: READ_THREAD,
  messages: [
    {
      id: "m-read",
      threadId: "t-read",
      senderId: "me",
      type: "text",
      body: "확인했습니다",
      metadata: {},
      createdAt: "2026-10-30T00:00:00.000Z",
      deletedAt: null,
      mine: true,
      readByOther: true,
    },
  ],
  nextBefore: null,
};

function LocationProbe() {
  return <output data-testid="messages-url">{useLocation().search}</output>;
}

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  mocks.listThreads.mockResolvedValue({ items: [UNREAD_THREAD, READ_THREAD] });
  mocks.getThread.mockResolvedValue(DETAIL);
  mocks.markRead.mockResolvedValue({ threadId: "t-read", messageId: "m-read", readAt: "2026-11-01T00:00:00.000Z" });
  mocks.blockUser.mockResolvedValue({ blocked: true, userId: "u-sun" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MessagesPage URL thread search, unread toggle & accessible block modal", () => {
  it("filters threads by unread state and search query with URL sync", async () => {
    render(
      <MemoryRouter initialEntries={["/messages"]}>
        <Routes>
          <Route path="/messages" element={<><MessagesPage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("달빛작가")).toBeTruthy();
    expect(screen.getByText("햇살편집자")).toBeTruthy();

    fireEvent.click(screen.getByTestId("messages-unread-only-toggle"));
    expect(screen.getByTestId("messages-url").textContent).toBe("?unread=1");
    expect(screen.getByText("달빛작가")).toBeTruthy();
    expect(screen.queryByText("햇살편집자")).toBeNull();

    fireEvent.click(screen.getByTestId("messages-unread-only-toggle"));
    fireEvent.change(screen.getByTestId("messages-thread-search"), {
      target: { value: "여름 스케치" },
    });
    expect(screen.queryByText("달빛작가")).toBeNull();
    expect(screen.getByText("햇살편집자")).toBeTruthy();
  });

  it("opens an accessible block confirmation dialog instead of window.confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    render(
      <MemoryRouter initialEntries={["/messages/t-read"]}>
        <Routes>
          <Route path="/messages/:threadId" element={<MessagesPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const menuTrigger = await screen.findByRole("button", { name: "대화 메뉴" });
    menuTrigger.focus();
    fireEvent.keyDown(menuTrigger, { key: "ArrowDown" });
    const menu = await screen.findByRole("menu", { name: "대화 메뉴" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "회원 차단" }));

    expect(confirmSpy).not.toHaveBeenCalled();
    const dialog = await screen.findByTestId("messages-block-confirm-dialog");
    expect(dialog.textContent).toContain("햇살편집자");

    fireEvent.click(screen.getByTestId("messages-block-confirm"));
    await waitFor(() => expect(mocks.blockUser).toHaveBeenCalledWith("u-sun"));
  });
});
