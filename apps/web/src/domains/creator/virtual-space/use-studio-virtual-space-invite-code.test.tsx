// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { issueStudioSpaceEntryCode } from "./studio-virtual-space-access-client";
import {
  clearSessionInviteCodeCacheForTest,
  useStudioVirtualSpaceInviteCode,
} from "./use-studio-virtual-space-invite-code";

vi.mock("./studio-virtual-space-access-client", () => ({
  issueStudioSpaceEntryCode: vi.fn(),
}));

const mockedIssue = vi.mocked(issueStudioSpaceEntryCode);

beforeEach(() => {
  clearSessionInviteCodeCacheForTest();
  mockedIssue.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useStudioVirtualSpaceInviteCode", () => {
  it("호스트가 초대 시트를 열면 서버 입장코드를 1회 발급해 링크에 반영하고 세션 캐시한다", async () => {
    mockedIssue.mockResolvedValue({
      id: "code-id-1",
      code: "SRV249",
      spaceId: "proj-hosted-1",
      spaceName: "작화실",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });

    const notify = vi.fn();
    const { result, rerender } = renderHook(
      ({ open }: { readonly open: boolean }) =>
        useStudioVirtualSpaceInviteCode({
          projectId: "proj-hosted-1",
          spaceName: "작화실",
          personal: false,
          signedIn: true,
          isGuest: false,
          serverAvailable: true,
          inviteSurfaceOpen: open,
          spaceUrlBase: "https://toonstudio.cloud/studio/p/proj-hosted-1/space",
          notify,
        }),
      { initialProps: { open: true } },
    );

    await waitFor(() => {
      expect(result.current.status).toBe("server-live");
    });
    expect(result.current.inviteRecord.code).toBe("SRV249");
    expect(result.current.inviteLink).toBe(
      "https://toonstudio.cloud/studio/p/proj-hosted-1/space#code=SRV249",
    );
    expect(mockedIssue).toHaveBeenCalledTimes(1);
    expect(mockedIssue).toHaveBeenCalledWith("proj-hosted-1", { spaceName: "작화실" });

    // 닫았다 다시 열어도 세션 캐시를 재사용해 중복 발급하지 않는다.
    rerender({ open: false });
    rerender({ open: true });
    expect(mockedIssue).toHaveBeenCalledTimes(1);
  });

  it("서버 발급 실패 시 오프라인/로컬 폴백 상태와 정직한 안내를 표시하고 재발급을 지원한다", async () => {
    mockedIssue.mockRejectedValueOnce(new Error("network down"));
    const notify = vi.fn();

    const { result } = renderHook(() =>
      useStudioVirtualSpaceInviteCode({
        projectId: "proj-hosted-2",
        spaceName: "콘티실",
        personal: false,
        signedIn: true,
        isGuest: false,
        serverAvailable: true,
        inviteSurfaceOpen: true,
        spaceUrlBase: "https://toonstudio.cloud/studio/p/proj-hosted-2/space",
        notify,
      }),
    );

    await waitFor(() => {
      expect(result.current.status).toBe("local-fallback");
    });
    expect(notify).toHaveBeenCalledWith(
      expect.stringContaining("서버 입장코드를 발급하지 못해"),
      "warn",
    );

    mockedIssue.mockResolvedValueOnce({
      id: "code-id-2",
      code: "RTY678",
      spaceId: "proj-hosted-2",
      spaceName: "콘티실",
      expiresAt: "2030-01-01T00:00:00.000Z",
    });

    await act(async () => {
      await result.current.reissueInvite(true);
    });
    expect(result.current.status).toBe("server-live");
    expect(result.current.inviteRecord.code).toBe("RTY678");
  });

  it("개인 공간에서는 서버 입장코드를 호출하지 않는다", () => {
    const { result } = renderHook(() =>
      useStudioVirtualSpaceInviteCode({
        projectId: "personal-space",
        spaceName: "나의 스튜디오",
        personal: true,
        signedIn: true,
        isGuest: false,
        serverAvailable: true,
        inviteSurfaceOpen: true,
        spaceUrlBase: "https://toonstudio.cloud/studio/space",
      }),
    );

    expect(result.current.status).toBe("local-only");
    expect(result.current.hostedEligible).toBe(false);
    expect(mockedIssue).not.toHaveBeenCalled();
  });
});
