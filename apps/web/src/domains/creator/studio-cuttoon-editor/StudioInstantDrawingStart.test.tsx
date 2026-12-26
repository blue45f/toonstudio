// @vitest-environment jsdom
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionContext } from "@/domains/auth/public/session/auth-session-store";
import { EMPTY_STUDIO_LIVE_CONTEXT, StudioLiveCollaborationContext, type StudioLiveAvailability } from "../live/studio-live-collaboration-context";
import { useStudioLiveTransportActivation, useStudioLiveTransportAuth } from "../live/use-studio-live-transport-auth";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import type { StudioInstantDrawingSession } from "./StudioInstantDrawingStart";
import StudioShareAndInviteDialog from "./StudioShareAndInviteDialog";

const ownerRoom = "work-instant-canvas-abc1";
const layout: StudioDocumentLayoutRuntime = {
  documentKey: "draft", projectId: null, documentId: null, draftId: null, documentWorkspace: null,
  draftSessionEpoch: 0, instantWorkId: ownerRoom, liveRoomParam: ownerRoom, liveInviteRoleParam: null,
  remixId: null, workId: null,
};
const owner: StudioInstantDrawingSession = {
  workId: null, remixId: null, effectiveWorkId: ownerRoom, studioLiveJam: true, joinedStudioLiveJam: false,
  studioLiveParticipant: { displayName: "익명 게스트", role: "editor" }, studioAuthUserId: null, loggedIn: false,
  expectsSharedDocument: false, collaborationReadOnly: false, collaborationDocumentLocked: false,
  collaborationDocumentUnavailable: false, activeSurfaceReviewLocked: false, pageEditLocked: false,
  draftCollaboration: null, sharedDocument: null, pages: [{ elements: [] }], master: { elements: [] }, elements: [],
};
const localCut = { bg3dScene: { pinnedVersionedCut: { source: { linkedVrm: {} } } } };
const startName = "함께 그리기 시작";

function drawDialog({
  session = {}, route = {}, authReady = true, availability = "idle",
}: {
  session?: Partial<StudioInstantDrawingSession>;
  route?: Partial<StudioDocumentLayoutRuntime>;
  authReady?: boolean;
  availability?: StudioLiveAvailability;
} = {}) {
  const onClose = vi.fn();
  const team = vi.fn();
  render(
    <MemoryRouter>
      <SessionContext.Provider value={{ data: null, ready: authReady, status: "unauthenticated", update: async () => null }}>
        <StudioDocumentLayoutContext.Provider value={{ ...layout, ...route }}>
          <StudioLiveCollaborationContext.Provider value={{ ...EMPTY_STUDIO_LIVE_CONTEXT, availability }}>
            <StudioShareAndInviteDialog
              documentTitle="작업 중인 원고" instantDrawingSession={{ ...owner, ...session }} openCommentCount={0}
              onClose={onClose} onOpenTeamPanel={team} onOpenExport={vi.fn()} onOpenComments={vi.fn()}
            />
          </StudioLiveCollaborationContext.Provider>
        </StudioDocumentLayoutContext.Provider>
      </SessionContext.Provider>
    </MemoryRouter>,
  );
  return { onClose, team };
}

afterEach(cleanup);

describe("단독 즉석 원고의 명시적 협업 시작", () => {
  it("창만 열면 연결하지 않고 소유자가 시작을 누를 때 기존 지연 전송을 한 번만 연다", () => {
    const transport = vi.fn(() => { throw new Error("실제 통신은 테스트에서 열지 않습니다."); });
    const createServerFactory = vi.fn(() => transport);
    const createGuestCredential = vi.fn(() => "guest");
    const hook = renderHook(() => {
      const active = useStudioLiveTransportActivation(false);
      return useStudioLiveTransportAuth({ authReady: active, userId: null }, { createGuestCredential, createServerFactory });
    });
    const { onClose, team } = drawDialog();
    expect(hook.result.current).toBeUndefined();
    expect(createGuestCredential).not.toHaveBeenCalled();
    expect(createServerFactory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: startName }));
    expect(hook.result.current).toBe(transport);
    expect(createServerFactory).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(team).not.toHaveBeenCalled();
  });

  it.each(["공유·초대 창 닫기", "팀원과 권한 관리", "핀 댓글 열기", "출고 규격 열기"])("%s 동작에는 연결하지 않는다", (name) => {
    const hook = renderHook(() => useStudioLiveTransportActivation(false));
    drawDialog();
    fireEvent.click(screen.getByRole("button", { name }));
    expect(hook.result.current).toBe(false);
  });

  const restricted: ReadonlyArray<[string, Parameters<typeof drawDialog>[0]]> = [
    ["인증 확인 중", { authReady: false }],
    ["인증된 작업자", { session: { studioAuthUserId: "actor", loggedIn: true } }],
    ["저장한 원고", { session: { workId: "saved" } }],
    ["리믹스", { route: { remixId: "source" } }],
    ["공유 원고", { session: { expectsSharedDocument: true } }],
    ["참여 탭", { route: { instantWorkId: "work-instant-guest-1234" } }],
    ["주소 변경", { session: { effectiveWorkId: "work-instant-other-1234" } }],
    ["초대 제한", { route: { liveInviteRoleParam: "viewer" } }],
    ["댓글 전용", { session: { studioLiveParticipant: { displayName: "게스트", role: "commenter" } } }],
    ["읽기 전용", { session: { collaborationReadOnly: true } }],
    ["문서 잠금", { session: { collaborationDocumentLocked: true } }],
    ["참여 거절", { availability: "error" }],
    ["연결 중", { availability: "connecting" }],
    ["이미 연결됨", { availability: "ready" }],
    ["현재 페이지에 기기 컷", { session: { elements: [localCut] } }],
    ["다른 페이지에 기기 컷", { session: { pages: [{ elements: [] }, { elements: [localCut] }] } }],
    ["마스터에 기기 컷", { session: { master: { elements: [localCut] } } }],
  ];
  it.each(restricted)("%s 상태에서 시작 동작을 노출하지 않는다", (_name, input) => {
    drawDialog(input);
    expect(screen.queryByRole("button", { name: startName })).toBeNull();
    expect(screen.getByRole("button", { name: "팀원과 권한 관리" })).toBeTruthy();
  });
});
