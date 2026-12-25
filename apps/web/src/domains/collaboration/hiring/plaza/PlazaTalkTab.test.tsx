// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PlazaTalkTab } from "./PlazaTalkTab";
import { openPlazaTalkInput, runPlazaLandmark } from "./avatar/plaza-stage-store";
import { fakePost } from "./plaza-shell.test-fixtures";
import { resetPlazaStore, usePlazaStore } from "./plaza-store";
import type { UsePlazaMessagesResult } from "./use-plaza-messages";

const usePlazaMessagesSpy = vi.fn<
  (options: { readonly partyId: string | null }) => UsePlazaMessagesResult
>(() => ({
  status: "ready",
  messages: [],
  atLimit: false,
  reload: vi.fn(),
  send: vi.fn(),
  resend: vi.fn(),
  discard: vi.fn(),
}));

vi.mock("./use-plaza-messages", () => ({
  usePlazaMessages: (options: { readonly partyId: string | null }) => usePlazaMessagesSpy(options),
}));
vi.mock("../CreatorMeetingDeviceTest", () => ({ DeviceTest: () => null }));

beforeEach(() => {
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
  usePlazaMessagesSpy.mockClear();
});

afterEach(() => {
  cleanup();
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
});

describe("PlazaTalkTab 범위 전환과 광장 대화 명소 연동", () => {
  it("모집 대화에서 광장 대화 명소(campfire-coffee)를 누르면 광장 전체 범위로 즉시 전환한다", () => {
    const post = fakePost({ postId: "post-server-1", provenance: "server", sync: "synced" });
    render(
      <PlazaTalkTab
        posts={[post]}
        selectedPostId={post.postId}
        actor={{ userId: "u-1", displayName: "하린" }}
        liveness="live"
        streamEvents={[]}
        primaryId={null}
        people={[]}
      />,
    );

    const tab = screen.getByTestId("plaza-talk-tab");
    expect(tab.getAttribute("data-plaza-talk-scope")).toBe("post");
    expect(usePlazaMessagesSpy).toHaveBeenLastCalledWith(expect.objectContaining({ partyId: "post-server-1" }));

    act(() => {
      runPlazaLandmark("campfire-coffee", null);
    });

    expect(usePlazaStore.getState().paneTab).toBe("talk");
    expect(usePlazaStore.getState().talkScopeRequest).toBeNull();
    expect(tab.getAttribute("data-plaza-talk-scope")).toBe("all");
    expect(usePlazaMessagesSpy).toHaveBeenLastCalledWith(expect.objectContaining({ partyId: null }));

    // 요청을 소비한 뒤 사용자가 다시 '이 모집'을 고르면 모집 대화로 돌아갈 수 있다.
    fireEvent.click(screen.getByRole("button", { name: "이 모집" }));
    expect(tab.getAttribute("data-plaza-talk-scope")).toBe("post");
  });

  it("다른 탭에서 openPlazaTalkInput으로 대화 탭을 처음 열 때도 StrictMode 안에서 광장 전체로 열린다", () => {
    const post = fakePost({ postId: "post-server-2", provenance: "server", sync: "synced" });
    usePlazaStore.getState().openPostDetail(post.postId);

    openPlazaTalkInput(null);
    expect(usePlazaStore.getState().paneTab).toBe("talk");
    expect(usePlazaStore.getState().talkScopeRequest?.scope).toBe("all");

    const { unmount } = render(
      <StrictMode>
        <PlazaTalkTab
          posts={[post]}
          selectedPostId={post.postId}
          actor={{ userId: "u-1", displayName: "하린" }}
          liveness="live"
          streamEvents={[]}
          primaryId={null}
          people={[]}
        />
      </StrictMode>,
    );

    expect(screen.getByTestId("plaza-talk-tab").getAttribute("data-plaza-talk-scope")).toBe("all");
    expect(usePlazaMessagesSpy).toHaveBeenLastCalledWith(expect.objectContaining({ partyId: null }));
    expect(usePlazaStore.getState().talkScopeRequest).toBeNull();

    // 다음 번에 일반 탭 전환으로 다시 열면 이전 요청이 남지 않아 기본 모집 범위로 돌아간다.
    unmount();
    render(
      <PlazaTalkTab
        posts={[post]}
        selectedPostId={post.postId}
        actor={{ userId: "u-1", displayName: "하린" }}
        liveness="live"
        streamEvents={[]}
        primaryId={null}
        people={[]}
      />,
    );
    expect(screen.getByTestId("plaza-talk-tab").getAttribute("data-plaza-talk-scope")).toBe("post");
  });
});
