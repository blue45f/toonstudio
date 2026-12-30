// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EMPTY_STUDIO_LIVE_CONTEXT, StudioLiveCollaborationContext } from "../live/studio-live-collaboration-context";
import { StudioLiveRoom, type StudioLiveLock } from "../live/studio-live-collaboration-room";
import { studioLiveElementResource } from "../live/studio-live-mutation-guard";
import { createLayerGroup } from "./layers";
import { StudioLayerNavigator, type StudioLayerNavigatorProps } from "./StudioLayerNavigator";

const frame = { id: "frame", label: "1컷", type: "frame", zIndex: 0 };
const ink = { id: "ink", label: "인물 선화", type: "draw", zIndex: 1 };
const paint = { id: "paint", label: "인물 채색", type: "image", zIndex: 2 };

function setup(patch: Partial<StudioLayerNavigatorProps> = {}, locks: StudioLiveLock[] = []) {
  const onAction = vi.fn();
  const props: StudioLayerNavigatorProps = {
    items: [frame, ink, paint], groups: [], selectedIds: [frame.id, ink.id, paint.id],
    pageKey: "page", livePageId: "page", localHiddenIds: new Set(), onToggleLocalHidden: vi.fn(),
    onSelectionChange: vi.fn(), ...patch, onAction,
  };
  const room = locks.length ? new StudioLiveRoom({
    workId: "work", participant: { sessionId: "self", displayName: "나", role: "owner" },
  }) : null;
  render(
    <StudioLiveCollaborationContext.Provider value={{ ...EMPTY_STUDIO_LIVE_CONTEXT, room, locks }}>
      <StudioLayerNavigator {...props} />
    </StudioLiveCollaborationContext.Provider>,
  );
  return { onAction, search: screen.getByRole<HTMLInputElement>("searchbox", { name: /레이어 이름/u }) };
}

function openFrameFolder() {
  fireEvent.click(screen.getByRole("button", { name: "1컷 레이어 작업" }));
  return within(screen.getByRole("dialog", { name: "1컷 레이어 작업" }))
    .getByRole<HTMLButtonElement>("button", { name: /컷 폴더로 묶기/u });
}

afterEach(cleanup);

describe("레이어 검색 중 컷 폴더에 묶을 범위", () => {
  it.each(["검색창", "종류 필터"])("%s으로 컷만 남기면 묶기를 막고, 초기화하면 컷을 제외한 선택만 보낸다", (method) => {
    const { onAction, search } = setup();
    if (method === "검색창") {
      fireEvent.change(search, { target: { value: "1컷" } });
    } else {
      fireEvent.click(screen.getByRole("button", { name: "필터" }));
      const panel = within(screen.getByRole("dialog", { name: "레이어 필터" }));
      fireEvent.click(panel.getByRole("button", { name: "컷" }));
      fireEvent.click(panel.getByRole("button", { name: "레이어 필터 닫기" }));
    }
    expect(screen.queryByRole("treeitem", { name: /인물 선화/u })).toBeNull();
    const blocked = openFrameFolder();
    expect(blocked.disabled).toBe(true);
    expect(blocked.title).toContain("검색·필터를 지운 뒤");
    fireEvent.click(blocked);
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "레이어 작업 닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "모두 지우기" }));
    fireEvent.click(openFrameFolder());
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith({ type: "create-frame-folder", frameId: frame.id, seedIds: [ink.id, paint.id] });
  });

  it.each([
    { name: "잠긴 컷", patch: { items: [{ ...frame, locked: true }, ink, paint] } },
    { name: "잠긴 선택", patch: { items: [frame, { ...ink, locked: true }, paint] } },
    { name: "숨긴 선택", patch: { items: [frame, ink, { ...paint, hidden: true }] } },
    { name: "내 화면에서만 숨긴 선택", patch: { localHiddenIds: new Set([ink.id]) } },
    { name: "잠긴 그룹의 선택", patch: {
      groups: [{ ...createLayerGroup("group", "원화"), locked: true }],
      items: [frame, { ...ink, groupId: "group" }, paint],
    } },
    { name: "사라진 선택", patch: { items: [frame, ink] } },
    { name: "컷만 선택", patch: { selectedIds: [frame.id] } },
  ])("$name 상태에서는 일부만 묶거나 범위 밖 선택을 보내지 않는다", ({ patch }) => {
    const { onAction } = setup(patch);
    const button = openFrameFolder();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-label")).toContain("사용 불가");
    fireEvent.click(button);
    expect(onAction).not.toHaveBeenCalled();
  });

  it.each([frame.id, ink.id])("다른 사람이 편집 중인 %s 레이어가 대상이면 묶기를 막는다", (id) => {
    const { onAction } = setup({ selectedIds: [ink.id] }, [{
      resource: studioLiveElementResource("page", id), claimId: "claim", leaseUntil: Date.now() + 60_000,
      owner: { sessionId: "peer", displayName: "동료", role: "editor" },
    }]);
    const button = openFrameFolder();
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("레이어 검색창 한글 조합", () => {
  it.each([{ isComposing: true }, { keyCode: 229 }])("조합 중 Enter와 Escape는 검색창에서 처리하지 않는다 (%j)", (ime) => {
    const { search } = setup();
    search.focus();
    fireEvent.change(search, { target: { value: "인물 선화" } });
    expect(fireEvent.keyDown(search, { key: "Enter", ...ime })).toBe(true);
    expect(document.activeElement).toBe(search);
    expect(fireEvent.keyDown(search, { key: "Escape", ...ime })).toBe(true);
    expect(search.value).toBe("인물 선화");
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(document.activeElement).toBe(screen.getByRole("treeitem", { name: /인물 선화/u }));
    search.focus();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
  });
});
