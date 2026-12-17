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

/** 재연결 replay가 닿는 최근 이벤트 보관 상한. */
export const STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT = 100;

@Injectable()
export class StudioEcosystemEventsService {
  private readonly emitter = new EventEmitter();
  private readonly recentEvents: StudioEcosystemRealtimeEvent[] = [];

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

  listRecent(limit = 20): readonly StudioEcosystemRealtimeEvent[] {
    return this.recentEvents.slice(
      0,
      Math.max(1, Math.min(STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT, limit)),
    );
  }

  /**
   * SSE 재연결 replay용: `eventId` 뒤에 쌓인 이벤트를 발생 순서대로 돌려준다.
   * 기준 이벤트가 보관 범위 밖(밀려남·서버 재시작)이면 null이라, 호출자가
   * 보관 중인 최근 이벤트 전체를 다시 보내는 쪽으로 판단할 수 있다.
   */
  listAfter(eventId: string): readonly StudioEcosystemRealtimeEvent[] | null {
    const index = this.recentEvents.findIndex((event) => event.id === eventId);
    if (index < 0) {
      return null;
    }
    return this.recentEvents.slice(0, index).reverse();
  }
}
