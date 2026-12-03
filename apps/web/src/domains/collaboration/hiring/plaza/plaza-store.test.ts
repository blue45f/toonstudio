import { afterEach, describe, expect, it } from "vitest";

import { resetPlazaStore, usePlazaStore } from "./plaza-store";

afterEach(() => resetPlazaStore());

describe("plaza-store", () => {
  it("selectSlot 은 사람 탭으로 옮기고, null 이면 탭을 그대로 둔다", () => {
    usePlazaStore.getState().selectSlot("p1", "s1");
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "people", selectedPostId: "p1", selectedSlotId: "s1" });
    usePlazaStore.getState().setPaneTab("posts");
    usePlazaStore.getState().selectSlot("p1", null);
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "posts", selectedSlotId: null });
  });

  it("setTalkDraft 는 대화 탭으로 옮기고 매번 새 nonce 를 준다", () => {
    const { setTalkDraft } = usePlazaStore.getState();
    setTalkDraft({ text: "안녕하세요", targetId: "u1", targetProvenance: "server" });
    const first = usePlazaStore.getState().talkDraft;
    expect(usePlazaStore.getState().paneTab).toBe("talk");
    setTalkDraft({ text: "안녕하세요", targetId: "u1", targetProvenance: "server" });
    expect(usePlazaStore.getState().talkDraft?.nonce).toBeGreaterThan(first?.nonce ?? Infinity);
  });

  it("openComposer(zone) 는 composeZone 을 채우고, consume 뒤에는 null", () => {
    usePlazaStore.getState().openComposer("bg3d-rigging");
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "posts", postView: "compose", composeZone: "bg3d-rigging" });
    expect(usePlazaStore.getState().consumeComposeZone()).toBe("bg3d-rigging");
    expect(usePlazaStore.getState().composeZone).toBeNull();
    expect(usePlazaStore.getState().consumeComposeZone()).toBeNull();
  });

  it("openSheet('presence', zone) 도 composeZone 을 채운다", () => {
    usePlazaStore.getState().openSheet("presence", "coloring-vfx");
    expect(usePlazaStore.getState()).toMatchObject({ sheet: "presence", composeZone: "coloring-vfx" });
    usePlazaStore.getState().closeSheet();
    expect(usePlazaStore.getState().sheet).toBeNull();
  });

  it("자리에 넣기 확인 줄을 열고 닫는다", () => {
    usePlazaStore.getState().openAssignConfirm({ personId: "u1", postId: "p1", slotId: "s1" });
    expect(usePlazaStore.getState().assignConfirmFor).toEqual({ personId: "u1", postId: "p1", slotId: "s1" });
    usePlazaStore.getState().closeAssignConfirm();
    expect(usePlazaStore.getState().assignConfirmFor).toBeNull();
  });

  it("openPostDetail 은 다른 모집으로 가면 고른 자리를 비운다", () => {
    usePlazaStore.getState().selectSlot("p1", "s1");
    usePlazaStore.getState().openPostDetail("p1");
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "posts", postView: "detail", selectedSlotId: "s1" });
    usePlazaStore.getState().openPostDetail("p2");
    expect(usePlazaStore.getState().selectedSlotId).toBeNull();
  });

  it("분야 거르기·걷기 요청·알림·예시", () => {
    const s = usePlazaStore.getState();
    s.filterPeopleByZone("lettering-global");
    expect(usePlazaStore.getState()).toMatchObject({ paneTab: "people", peopleZone: "lettering-global" });
    s.requestWalkTo({ personId: "u9" });
    expect(usePlazaStore.getState().walkRequest).toMatchObject({ kind: "person", id: "u9" });
    s.requestWalkTo({ postId: "p9" });
    expect(usePlazaStore.getState().walkRequest).toMatchObject({ kind: "post", id: "p9" });
    s.announce("모집을 올렸어요.");
    expect(usePlazaStore.getState().announcement?.text).toBe("모집을 올렸어요.");
    s.setExampleMode(true);
    s.togglePerson("u1");
    expect(usePlazaStore.getState()).toMatchObject({ exampleMode: true, expandedPersonId: "u1" });
    s.togglePerson("u1");
    expect(usePlazaStore.getState().expandedPersonId).toBeNull();
  });

  it("resetPlazaStore 는 값만 되돌리고 액션은 남긴다", () => {
    usePlazaStore.getState().setExampleMode(true);
    resetPlazaStore();
    expect(usePlazaStore.getState().exampleMode).toBe(false);
    expect(typeof usePlazaStore.getState().setExampleMode).toBe("function");
  });
});
