import type { MessageEvent } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS,
  StudioEcosystemController,
} from "./studio-ecosystem.controller";
import {
  STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR,
  StudioEcosystemEventsService,
} from "./studio-ecosystem-events.service";
import { StudioEcosystemService } from "./studio-ecosystem.service";

function makeController(events: StudioEcosystemEventsService) {
  return new StudioEcosystemController(new StudioEcosystemService(), events);
}

function collect(controller: StudioEcosystemController, lastEventId?: string) {
  const messages: MessageEvent[] = [];
  const subscription = controller
    .streamEvents("user-1", lastEventId)
    .subscribe((message) => messages.push(message));
  return { messages, subscription };
}

function dataEventIds(messages: readonly MessageEvent[]): string[] {
  return messages
    .filter((message) => message.type === undefined)
    .map((message) => (message.data as { id: string }).id);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("StudioEcosystemEventsService.listAfterForActor", () => {
  it("기준 이벤트 뒤의 이벤트를 발생 순서대로 돌려준다", () => {
    const events = new StudioEcosystemEventsService();
    const first = events.emit("plaza.message_posted", { partyId: null, text: "첫째" });
    const second = events.emit("plaza.message_posted", { partyId: null, text: "둘째" });
    const third = events.emit("plaza.emote_triggered", { emoteId: "wave" });

    expect(events.listAfterForActor("user-1", first.id)?.map((event) => event.id)).toEqual([
      second.id,
      third.id,
    ]);
    expect(events.listAfterForActor("user-1", third.id)).toEqual([]);
    expect(events.listAfterForActor("user-1", "evt-없는-기준점")).toBeNull();
  });
});

describe("StudioEcosystemEventsService.trySubscribe", () => {
  it("사용자별 구독 상한을 넘으면 새 구독을 거절하고, 해제하면 다시 받는다", () => {
    const events = new StudioEcosystemEventsService();
    const unsubscribes: Array<() => void> = [];
    for (let index = 0; index < STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR; index += 1) {
      const unsubscribe = events.trySubscribe("user-1", () => undefined);
      expect(unsubscribe).not.toBeNull();
      unsubscribes.push(unsubscribe!);
    }
    expect(events.trySubscribe("user-1", () => undefined)).toBeNull();
    // 다른 사용자는 자기 상한 안에서 구독할 수 있다.
    const other = events.trySubscribe("user-2", () => undefined);
    expect(other).not.toBeNull();
    other?.();

    unsubscribes[0]?.();
    // 같은 해제를 반복해도 상한 계산이 음수로 가지 않는다.
    unsubscribes[0]?.();
    const again = events.trySubscribe("user-1", () => undefined);
    expect(again).not.toBeNull();
    again?.();
    for (const unsubscribe of unsubscribes.slice(1)) unsubscribe();
  });
});

describe("StudioEcosystemController.streamEvents", () => {
  it("프레임 id를 실어 보내고, 첫 연결에서는 과거 이벤트를 replay하지 않는다", () => {
    const events = new StudioEcosystemEventsService();
    events.emit("plaza.message_posted", { partyId: null, text: "연결 전" });
    const { messages, subscription } = collect(makeController(events));

    expect(dataEventIds(messages)).toEqual([]);
    expect(messages.map((message) => message.type)).toEqual(["heartbeat"]);

    const live = events.emit("plaza.message_posted", { partyId: null, text: "라이브" });
    const frame = messages.find((message) => message.type === undefined);
    expect(frame?.id).toBe(live.id);
    expect(dataEventIds(messages)).toEqual([live.id]);

    subscription.unsubscribe();
  });

  it("Last-Event-ID 뒤에 놓친 이벤트를 replay한 뒤 라이브로 잇는다", () => {
    const events = new StudioEcosystemEventsService();
    const seen = events.emit("plaza.message_posted", { partyId: null, text: "본 것" });
    const missedFirst = events.emit("plaza.message_posted", { partyId: null, text: "놓친 1" });
    const missedSecond = events.emit("plaza.emote_triggered", { emoteId: "bow" });

    const { messages, subscription } = collect(makeController(events), seen.id);
    expect(dataEventIds(messages)).toEqual([missedFirst.id, missedSecond.id]);
    expect(messages.at(-1)?.type).toBe("heartbeat");

    const live = events.emit("plaza.presence_updated", { nickname: "선화" });
    expect(dataEventIds(messages)).toEqual([
      missedFirst.id,
      missedSecond.id,
      live.id,
    ]);

    subscription.unsubscribe();
    events.emit("plaza.message_posted", { partyId: null, text: "끊은 뒤" });
    expect(dataEventIds(messages)).toEqual([
      missedFirst.id,
      missedSecond.id,
      live.id,
    ]);
  });

  it("기준점이 보관 범위 밖이면 최근 이벤트 전체를 발생 순서대로 다시 보낸다", () => {
    const events = new StudioEcosystemEventsService();
    const first = events.emit("plaza.message_posted", { partyId: null, text: "첫째" });
    const second = events.emit("plaza.message_posted", { partyId: null, text: "둘째" });

    const { messages, subscription } = collect(
      makeController(events),
      "evt-밀려난-기준점",
    );
    expect(dataEventIds(messages)).toEqual([first.id, second.id]);

    subscription.unsubscribe();
  });

  it("다른 계정의 비공개 이벤트는 라이브·재연결·최근 목록에 전달하지 않는다", () => {
    const events = new StudioEcosystemEventsService();
    const controller = makeController(events);
    const publicActivity = events.emit("plaza.presence_updated", { nickname: "공개 상태" });
    const otherAssignment = events.emit("rbac.role_assigned", { targetUserId: "user-2", scopeId: "other-scope" });
    const ownAssignment = events.emit("rbac.role_assigned", { targetUserId: "user-1", scopeId: "own-scope" });
    events.emit("plaza.preflight_checked", { fileName: "비공개 원고" });
    events.emit("plaza.slot_assigned", { partyId: "팀", handoffReviewPath: "비공개 인계" });
    const { messages, subscription } = collect(controller, "evt-만료된-기준");
    try {
      expect(dataEventIds(messages)).toEqual([publicActivity.id, ownAssignment.id]);
      const live = events.emit("plaza.presence_updated", { nickname: "라이브 공개 상태" });
      events.emit("academy.classroom_created", { classroomId: "권한 없는 수업" });
      events.emit("rbac.role_assigned", { targetUserId: "user-2", scopeId: "another-scope" });
      expect(dataEventIds(messages)).toEqual([publicActivity.id, ownAssignment.id, live.id]);
      expect(controller.listRecentEvents("user-1").items.map((event) => event.id))
        .toEqual([live.id, ownAssignment.id, publicActivity.id]);
      const resumed = collect(controller, otherAssignment.id);
      try {
        expect(dataEventIds(resumed.messages)).toEqual([publicActivity.id, ownAssignment.id, live.id]);
      } finally {
        resumed.subscription.unsubscribe();
      }
    } finally {
      subscription.unsubscribe();
    }
  });

  it("주기적으로 heartbeat를 보내고 구독을 끊으면 멈춘다", () => {
    vi.useFakeTimers();
    const events = new StudioEcosystemEventsService();
    const { messages, subscription } = collect(makeController(events));
    const heartbeats = () =>
      messages.filter((message) => message.type === "heartbeat");

    expect(heartbeats()).toHaveLength(1);
    expect(heartbeats()[0]?.id).toBeUndefined();

    vi.advanceTimersByTime(STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS);
    expect(heartbeats()).toHaveLength(2);

    subscription.unsubscribe();
    vi.advanceTimersByTime(STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS * 3);
    expect(heartbeats()).toHaveLength(2);
  });
});
