// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpaceInlineProfilePopover } from "./SpaceInlineProfilePopover";
import type { VirtualSpacePermissions, VirtualSpaceRoomControlState } from "../state/use-virtual-space-permissions";

afterEach(cleanup);

const OWNER_PERMISSIONS: VirtualSpacePermissions = {
  role: "owner",
  canMove: true,
  canVoice: true,
  canChat: true,
  canSit: true,
  canReact: true,
  canUseBoard: true,
  canEditSpace: true,
  canManageRoom: true,
  canKick: true,
  canSetPresenter: true,
  mutedByHost: false,
};

const ROOM_CONTROL: VirtualSpaceRoomControlState = {
  roomLocked: false,
  editLocked: false,
  presenterSessionId: null,
  mutedPeerIds: [],
  kickedPeerIds: [],
};

describe("SpaceInlineProfilePopover", () => {
  it("overflow-x 스크롤 줄(.space-top-tools-row) 안에서도 팝오버가 바깥(document.body)으로 포털되어 잘리지 않는다", () => {
    const onNicknameChange = vi.fn();
    const { container } = render(
      <div className="space-top-tools-row" style={{ overflowX: "auto" }}>
        <SpaceInlineProfilePopover
          nickname="테스터"
          onNicknameChange={onNicknameChange}
          permissions={OWNER_PERMISSIONS}
          roomControl={ROOM_CONTROL}
          onHostAction={vi.fn(() => true)}
          onOpenInvite={vi.fn()}
          onOpenAvatarCustomize={vi.fn()}
          peers={[{ sessionId: "peer-1", displayName: "어시스턴트" }]}
        />
      </div>,
    );

    const toolsRow = container.querySelector(".space-top-tools-row")!;
    const trigger = screen.getByTestId("space-inline-profile-btn");
    vi.spyOn(trigger.parentElement!, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 68, 130, 44));

    fireEvent.click(trigger);

    const popover = screen.getByTestId("space-inline-profile-popover");
    expect(toolsRow.contains(popover)).toBe(false);
    expect(popover.parentElement).toBe(document.body);
    expect(popover.getAttribute("data-space-interactive")).toBe("true");
    expect(popover.style.position).toBe("fixed");

    const nameInput = screen.getByLabelText("공개 닉네임") as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "수정한 닉네임" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(onNicknameChange).toHaveBeenCalledExactlyOnceWith("수정한 닉네임");
  });

  it("포털된 팝오버 안쪽을 누를 때는 유지되고 바깥이나 Escape를 누르면 닫힌다", () => {
    render(
      <div className="space-top-tools-row">
        <SpaceInlineProfilePopover
          nickname="테스터"
          onNicknameChange={vi.fn()}
          permissions={OWNER_PERMISSIONS}
          roomControl={ROOM_CONTROL}
          onHostAction={vi.fn(() => true)}
          onOpenInvite={vi.fn()}
          onOpenAvatarCustomize={vi.fn()}
          peers={[]}
        />
      </div>,
    );

    fireEvent.click(screen.getByTestId("space-inline-profile-btn"));
    const popover = screen.getByTestId("space-inline-profile-popover");
    fireEvent.pointerDown(popover);
    expect(screen.getByTestId("space-inline-profile-popover")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("space-inline-profile-popover")).toBeNull();
  });
});
