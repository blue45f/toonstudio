import { Injectable } from "@nestjs/common";
import { EventEmitter } from "node:events";

export type StudioEcosystemEventType =
  | "plaza.party_created"
  | "plaza.slot_assigned"
  | "plaza.message_posted"
  | "plaza.presence_updated"
  | "plaza.emote_triggered"
  | "plaza.trust_updated"
  | "plaza.starter_kit_updated"
  | "plaza.preflight_checked"
  | "academy.classroom_created"
  | "cafe.post_created"
  | "rbac.role_assigned"
  | "support.triage";

export interface StudioEcosystemRealtimeEvent {
  readonly id: string;
  readonly type: StudioEcosystemEventType;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

/** 인증만으로 안전하게 전달할 수 있는 공개 활동과 본인 배정만 보낸다. */
export function canReceiveStudioEcosystemEvent(event: StudioEcosystemRealtimeEvent, actorId: string): boolean {
  switch (event.type) {
    case "plaza.party_created":
    case "plaza.presence_updated":
    case "plaza.emote_triggered":
      return true;
    case "plaza.message_posted":
      return event.payload.partyId === null;
    case "rbac.role_assigned":
      return event.payload.targetUserId === actorId;
    default:
      // 다른 이벤트에는 검수 경로·원고명·카페 범위·기관 정보가 포함될 수 있다.
      // 수신 권한이 필요한 자료는 각 기능의 권한 검사가 있는 API에서 조회한다.
      return false;
  }
}

/** 재연결 replay가 닿는 최근 이벤트 보관 상한. */
export const STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT = 100;
/** SSE 구독 상한. 연결마다 heartbeat 타이머와 리스너가 붙으므로 무제한이면 자원 고갈 경로가 된다. */
export const STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS = 500;
export const STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR = 5;

@Injectable()
export class StudioEcosystemEventsService {
  private readonly emitter = new EventEmitter();
  private readonly recentEvents: StudioEcosystemRealtimeEvent[] = [];
  private readonly subscriberCountByActor = new Map<string, number>();
  private subscriberCount = 0;

  emit(
    type: StudioEcosystemEventType,
    payload: Readonly<Record<string, unknown>>,
  ): StudioEcosystemRealtimeEvent {
    const event: StudioEcosystemRealtimeEvent = {
      id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      payload,
      createdAt: new Date().toISOString(),
    };
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT) {
      this.recentEvents.length = STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT;
    }
    this.emitter.emit("event", event);
    return event;
  }

  subscribe(listener: (event: StudioEcosystemRealtimeEvent) => void): () => void {
    this.emitter.on("event", listener);
    return () => {
      this.emitter.off("event", listener);
    };
  }

  /**
   * 상한 안일 때만 구독을 건다. 전체·사용자별 상한을 넘으면 null을 돌려
   * 호출자가 연결을 거절하게 한다(기존 구독은 건드리지 않는다).
   */
  trySubscribe(
    actorId: string,
    listener: (event: StudioEcosystemRealtimeEvent) => void,
  ): (() => void) | null {
    const actorCount = this.subscriberCountByActor.get(actorId) ?? 0;
    if (
      this.subscriberCount >= STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS
      || actorCount >= STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR
    ) {
      return null;
    }
    this.subscriberCount += 1;
    this.subscriberCountByActor.set(actorId, actorCount + 1);
    const unsubscribe = this.subscribe(listener);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      unsubscribe();
      this.subscriberCount -= 1;
      const remaining = (this.subscriberCountByActor.get(actorId) ?? 1) - 1;
      if (remaining <= 0) this.subscriberCountByActor.delete(actorId);
      else this.subscriberCountByActor.set(actorId, remaining);
    };
  }

  listRecent(limit = 20): readonly StudioEcosystemRealtimeEvent[] {
    return this.recentEvents.slice(
      0,
      Math.max(1, Math.min(STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT, limit)),
    );
  }

  listRecentForActor(actorId: string, limit = 20): readonly StudioEcosystemRealtimeEvent[] {
    return this.recentEvents.filter((event) => canReceiveStudioEcosystemEvent(event, actorId))
      .slice(0, Math.max(1, Math.min(STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT, limit)));
  }

  /** 수신 권한이 확인된 이력에서만 재연결 기준점을 찾는다. */
  listAfterForActor(actorId: string, eventId: string): readonly StudioEcosystemRealtimeEvent[] | null {
    const readable = this.listRecentForActor(actorId, STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT);
    const index = readable.findIndex((event) => event.id === eventId);
    return index < 0 ? null : readable.slice(0, index).reverse();
  }
}
